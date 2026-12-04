import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import type { AuditLogEventSeed } from "../audit-log.js";
import { mergeManagedPolicy, parsePolicyFile } from "../managed-policy.js";
import { type CdpEvent, type CdpTransport, PipeCdpTransport } from "./cdp/transport.js";
import { createDeviceControl, type DeviceControlOptions } from "./index.js";
import { effectiveDesktopMode, effectivePortalMode, effectivePortals } from "./policy.js";
import { frameNavigationAllowed, hostMatches, navigationAllowed } from "./portals.js";
import { DeviceControlRefusal } from "./refusal.js";
import { captureScreenshot, pruneScreenshots, SCREENSHOT_RETENTION_DAYS } from "./screenshots.js";
import { DeviceControlSession, SESSION_ABSOLUTE_MS, SESSION_ACTION_LIMIT, SESSION_IDLE_MS } from "./session.js";
import { readSnapshot, secretLike, type AxNode } from "./snapshot.js";
import { backendTenantSignals, checkTenant, directoryTenantSignals, portalTenantSignals } from "./tenant-check.js";
import {
  HELD_WRITE_LIMIT, type PortalProposal, type PortalRuns, type SessionClock, type WriteDecision, type WriteOutcome,
  WRITE_REVIEW_TIMEOUT_MS, WriteGate,
} from "./write-gate.js";

const tenant = "00000000-0000-4000-8000-000000000001";
const foreignTenant = "00000000-0000-4000-8000-000000000002";
const organization = { id: "example", tenantId: tenant, verifiedDomains: ["example.test"] };
const verifiedPage = "https://intune.microsoft.com/";
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function ax(nodeId: number, role: string, name: string, extra?: Partial<AxNode>): AxNode {
  return { nodeId: String(nodeId), backendDOMNodeId: nodeId, role: { value: role }, name: { value: name }, ...extra };
}

const sampleTree: AxNode[] = [
  ax(1, "RootWebArea", "Example portal"),
  ax(2, "button", "Directory: example.test"),
  ax(3, "textbox", "Password", { value: { value: "private entered value" } }),
  ax(4, "textbox", "Code", { value: { value: "204544" } }),
  ax(5, "textbox", "Title", { properties: [{ name: "focused", value: { value: true } }] }),
  ax(6, "button", "Delete item"),
  ax(7, "button", "Save changes"),
  ax(8, "listbox", "List", { childIds: ["9"] }),
  ax(9, "option", "Example option"),
  ax(10, "link", "Overview"),
  ax(11, "table", "Results", { childIds: ["12"] }),
  ax(12, "row", "", { childIds: ["13"] }),
  ax(13, "cell", "Example row"),
  ax(14, "textbox", "Create", { value: { value: "new credential text" } }),
];

class FakeCdp implements CdpTransport {
  url = "about:blank";
  nodes = structuredClone(sampleTree);
  closed = false;
  calls: { method: string; params: Record<string, unknown>; sessionId?: string }[] = [];
  failSend?: (method: string, params: Record<string, unknown>, sessionId?: string) => Error | undefined;
  private listeners = new Set<(event: CdpEvent) => void>();

  async send<T>(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<T> {
    this.calls.push({ method, params, ...(sessionId !== undefined ? { sessionId } : {}) });
    const failure = this.failSend?.(method, params, sessionId);
    if (failure) throw failure;
    let result: unknown = {};
    switch (method) {
      case "Page.getFrameTree": result = { frameTree: { frame: { id: "top", url: this.url } } }; break;
      case "Page.navigate": this.navigate(String(params.url)); break;
      case "Accessibility.getFullAXTree": result = { nodes: this.nodes }; break;
      case "DOM.describeNode":
        result = { node: { attributes: params.backendNodeId === 4 ? ["autocomplete", "one-time-code"] :
          params.backendNodeId === 14 ? ["autocomplete", "new-password"] : [] } };
        break;
      case "DOM.getBoxModel": result = { model: { border: [0, 0, 20, 0, 20, 20, 0, 20] } }; break;
      case "DOM.getNodeForLocation": result = { backendNodeId: 7 }; break;
      case "Page.captureScreenshot": result = { data: png.toString("base64") }; break;
    }
    return result as T;
  }

  navigate(url: string) {
    this.emit({ method: "Page.frameStartedNavigating", params: { frameId: "top", url } });
    this.url = url;
    this.emit({ method: "Page.frameNavigated", params: { frame: { id: "top", url } } });
  }

  onEvent(listener: (event: CdpEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event: CdpEvent) {
    for (const listener of this.listeners) listener(event);
  }

  async close() {
    this.closed = true;
  }
}

class FakeClock implements SessionClock {
  time = 0;
  jobs = new Set<{ at: number; work: () => void }>();
  now = () => this.time;
  schedule(work: () => void, delay: number): () => void {
    const job = { at: this.time + delay, work };
    this.jobs.add(job);
    return () => this.jobs.delete(job);
  }
  advance(duration: number) {
    const end = this.time + duration;
    while (true) {
      const job = [...this.jobs].filter(({ at }) => at <= end).sort((a, b) => a.at - b.at)[0];
      if (!job) break;
      this.time = job.at;
      this.jobs.delete(job);
      job.work();
    }
    this.time = end;
  }
}

async function folder(t: TestContext) {
  const appDataDir = await mkdtemp(join(tmpdir(), "device-control-test-"));
  t.after(() => rm(appDataDir, { recursive: true, force: true }));
  return appDataDir;
}

async function fixture(t: TestContext, overrides: Partial<DeviceControlOptions> = {}) {
  const cdp = new FakeCdp();
  const clock = new FakeClock();
  const audit: AuditLogEventSeed[] = [];
  const appDataDir = await folder(t);
  const options: DeviceControlOptions = {
    platform: "windows", appDataDir, clock, activeOrganization: () => organization,
    audit: (event) => { audit.push(event); }, openBrowser: async () => cdp, approveSession: () => true,
    ...overrides,
  };
  const host = createDeviceControl(options);
  t.after(() => host.stop());
  return { host, cdp, clock, audit, options, appDataDir };
}

async function open(t: TestContext, overrides: Partial<DeviceControlOptions> = {}) {
  const setup = await fixture(t, overrides);
  await setup.host.callTool("portal_open", { portal: "intune" });
  setup.clock.advance(1000);
  await setup.host.callTool("portal_snapshot");
  setup.clock.advance(1000);
  return setup;
}

function code(expected: string) {
  return (error: unknown) => error instanceof DeviceControlRefusal && error.code === expected;
}

test("managed policy validates mode and narrows portals by built-in ID", () => {
  const file = parsePolicyFile("machine", "example.json", JSON.stringify({
    windowsMcp: { portal: "read", desktop: "wrong", blockedApps: ["example"], portals: ["intune", "invented"] },
    macosMcp: { portal: "off", desktop: "write", portals: [] },
  }), { providerIds: [], publicReferenceIds: [] });
  const result = mergeManagedPolicy([{ scope: "machine", path: "example.json", parsed: file }])!;
  assert.equal(effectivePortalMode("windows", result.values), "read");
  assert.equal(effectivePortalMode("macos", result.values), "off");
  assert.equal(effectivePortalMode("windows"), "write");
  assert.equal(effectiveDesktopMode("macos"), "write");
  assert.deepEqual(effectivePortals("windows", result.values), ["intune"]);
  assert.deepEqual(effectivePortals("macos", result.values), []);
  assert.equal(result.values.windowsMcp?.desktop, "off");
  assert.deepEqual(result.values.windowsMcp?.blockedApps, ["example"]);
  assert.equal(result.issues.length, 2);
});

test("host matching requires a full DNS label boundary and HTTPS", () => {
  assert.equal(hostMatches("intune.microsoft.com", ["intune.microsoft.com"]), true);
  assert.equal(hostMatches("example.intune.microsoft.com", ["intune.microsoft.com"]), true);
  for (const name of ["notintune.microsoft.com", "intune.microsoft.com.evil.example", "evil.example/ intune.microsoft.com"]) {
    assert.equal(hostMatches(name, ["intune.microsoft.com"]), false);
  }
  assert.equal(navigationAllowed("https://intune.microsoft.com.evil.example/", ["intune"]), false);
  assert.equal(navigationAllowed("http://intune.microsoft.com/", ["intune"]), false);
  assert.equal(navigationAllowed("https://intune.microsoft.com:8443/", ["intune"]), false);
  assert.equal(navigationAllowed("https://login.microsoftonline.com/", ["intune"]), true);
  assert.equal(navigationAllowed("https://main.iam.ad.ext.azure.com/", ["intune"]), false);
  assert.equal(frameNavigationAllowed("https://main.iam.ad.ext.azure.com/", ["intune"]), true);
  assert.equal(frameNavigationAllowed("https://ext.azure.com.evil.example/", ["intune"]), false);
});

test("both system and generic CDP operations are denied unless expressly permitted", async () => {
  const client = new PipeCdpTransport(new PassThrough(), new PassThrough(), () => {});
  for (const method of ["Network.getCookies", "Network.getAllCookies", "Storage.clearDataForOrigin",
    "Runtime.evaluate", "Runtime.callFunctionOn", "Runtime.enable", "Page.addScriptToEvaluateOnNewDocument", "DOM.setAttributeValue"]) {
    await assert.rejects(client.send(method), code("cdp-method"));
  }
  await assert.rejects(client.send("Browser.setDownloadBehavior", { behavior: "allow" }), code("cdp-method"));
  await assert.rejects(client.send("Fetch.continueRequest", { requestId: "1", method: "PATCH" }), code("cdp-method"));
  await assert.rejects(client.send("DOM.setFileInputFiles", { files: ["example"] }), code("cdp-method"));
  await client.close();
});

test("pipe reassembles NUL frames, including a split UTF-8 character, and projects out headers", async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const client = new PipeCdpTransport(input, output, () => {});
  const events: CdpEvent[] = [];
  client.onEvent((event) => events.push(event));
  const command = client.send("Page.getFrameTree", {}, "test");
  assert.match(String(input.read()), /"sessionId":"test"\}\u0000$/);
  const frame = Buffer.from('{"id":1,"result":{"title":"café"}}\0' +
    '{"method":"Fetch.requestPaused","params":{"requestId":"x","request":{"method":"POST","url":"https://example.test/","headers":{"Authorization":"example"}}}}\0');
  const split = frame.indexOf(195) + 1;
  output.write(frame.subarray(0, split));
  output.write(frame.subarray(split));
  assert.deepEqual(await command, { title: "café" });
  assert.equal(JSON.stringify(events).includes("Authorization"), false);
  assert.equal(events.length, 1);
  await client.close();
});

test("no approval callback means no managed browser opens", async (t) => {
  const { host, cdp, audit } = await fixture(t, { approveSession: undefined });
  await assert.rejects(host.callTool("portal_open", { portal: "intune" }), code("allow-unavailable"));
  assert.equal(cdp.calls.length, 0);
  assert.ok(audit.some((event) => event.details.outcome === "allow-unavailable"));
});

test("idle stop closes the browser and audits the deadline", async (t) => {
  const { cdp, clock, audit } = await open(t);
  clock.advance(SESSION_IDLE_MS - 1000);
  await setImmediate();
  assert.equal(cdp.closed, true);
  assert.ok(audit.some((event) => event.type === "device-control.session-stop" && event.details.outcome === "idle"));
});

test("absolute stop expires a session that stays active", async (t) => {
  const { options, cdp, clock, audit } = await fixture(t);
  const session = await DeviceControlSession.start({ ...options, organization, firstPortal: "intune", portals: ["intune"], mode: "write" });
  t.after(() => session.stop());
  for (let elapsed = 0; elapsed < SESSION_ABSOLUTE_MS; elapsed += SESSION_IDLE_MS / 2) {
    await session.runAction(async () => {});
    clock.advance(SESSION_IDLE_MS / 2);
  }
  await setImmediate();
  assert.equal(cdp.closed, true);
  assert.ok(audit.some((event) => event.details.outcome === "absolute"));
});

test("two calls per second and 300 calls per session", async (t) => {
  const { options, cdp, clock } = await fixture(t);
  const session = await DeviceControlSession.start({ ...options, organization, firstPortal: "intune", portals: ["intune"], mode: "write" });
  for (let i = 0; i < SESSION_ACTION_LIMIT; i++) {
    await session.runAction(async () => {});
    if (i === 1) await assert.rejects(session.runAction(async () => {}), code("rate-limit"));
    if (i % 2) clock.advance(1000);
  }
  await assert.rejects(session.runAction(async () => {}), code("action-limit"));
  assert.equal(cdp.closed, true);
});

test("secure controls, including autocomplete hints, never expose values", async () => {
  const transport = new FakeCdp();
  const snapshot = await readSnapshot({ transport }, "https://intune.microsoft.com/list?private=example#route");
  assert.equal(snapshot.page.url, "https://intune.microsoft.com/list");
  assert.equal(snapshot.page.title, "Example portal");
  assert.equal(snapshot.page.elements.filter((element) => element.secure).length, 3);
  assert.doesNotMatch(JSON.stringify(snapshot.page), /private entered value|204544|new credential text/);
});

test("snapshot returns fenced content and table output is bounded and fenced", async (t) => {
  const { host } = await open(t);
  assert.match(await host.callTool("portal_snapshot"), /third-party:managed-portal/);
  const table = await host.callTool("portal_read_table", { elementId: 10 });
  assert.match(table, /third-party:managed-portal/);
  assert.match(table, /Example row/);
});

test("tenant signals require a match and cannot override a mismatch", () => {
  assert.deepEqual(portalTenantSignals(new URL(`${verifiedPage}#@${tenant}/example`)), [tenant]);
  assert.deepEqual(backendTenantSignals(new URL(`https://graph.microsoft.com/beta/tenants/${foreignTenant}/example`)), [foreignTenant]);
  assert.deepEqual(directoryTenantSignals(["Directory: example.test"]), ["example.test"]);
  assert.equal(checkTenant(organization, [tenant, "example.test"]), "match");
  assert.equal(checkTenant(organization, [tenant, foreignTenant]), "mismatch");
  assert.equal(checkTenant(organization, []), "ambiguous");
});

test("a tenant hint placed by portal_open alone cannot authorize control", async (t) => {
  const { host, cdp, audit } = await fixture(t);
  cdp.nodes = [ax(1, "RootWebArea", "Example portal")];
  await host.callTool("portal_open", { portal: "intune" });
  await assert.rejects(host.callTool("portal_snapshot"), code("tenant-unconfirmed"));
  assert.equal(cdp.closed, true);
  assert.ok(audit.some((event) => event.type === "device-control.session-stop" && event.details.outcome === "tenant-unconfirmed"));
});

test("a conflicting visible directory stops the session", async (t) => {
  const { host, cdp } = await open(t);
  cdp.nodes[1] = ax(2, "button", "Directory: other.example.test");
  cdp.navigate(`${verifiedPage}?tenantId=${tenant}`);
  await assert.rejects(host.callTool("portal_snapshot"), code("tenant-unconfirmed"));
  assert.equal(cdp.closed, true);
});

test("policies and organization are checked before opening a browser", async (t) => {
  const disabled = await fixture(t, { policy: { windowsMcp: { portal: "off" } } });
  await assert.rejects(disabled.host.callTool("portal_open", { portal: "intune" }), code("portal-policy"));
  const narrowed = await fixture(t, { policy: { windowsMcp: { portals: ["entra"] } } });
  await assert.rejects(narrowed.host.callTool("portal_open", { portal: "intune" }), code("portal-policy"));
  const noOrganization = await fixture(t, { activeOrganization: () => undefined });
  await assert.rejects(noOrganization.host.callTool("portal_open", { portal: "intune" }), code("organization"));
  const declined = await fixture(t, { approveSession: () => false });
  await assert.rejects(declined.host.callTool("portal_open", { portal: "intune" }), code("allow-denied"));
});

test("portal_open rejects absolute, scheme-relative and encoded path tricks", async (t) => {
  const { host, clock, cdp } = await fixture(t);
  for (const path of ["https://example.test/", "//example.test/", "/%2fexample.test", "/\\example.test", "/?next=example"]) {
    await assert.rejects(host.callTool("portal_open", { portal: "intune", path }), code("navigation"));
    clock.advance(1000);
  }
  assert.equal(cdp.calls.some(({ method }) => method === "Page.navigate"), false);
});

const signInTools: Record<string, unknown> = {
  portal_open: { portal: "intune" }, portal_find: { text: "example" }, portal_navigate: { elementId: 9 },
  portal_click: { elementId: 6 }, portal_scroll: { direction: "down" }, portal_wait_for: { text: "example" },
  portal_read_table: { elementId: 10 }, portal_highlight: { elementId: 6, note: "example" },
  portal_fill: { elementId: 4, value: "example" }, portal_choose: { elementId: 7, option: "Example option" },
  portal_submit: { elementId: 6 },
};

for (const [name, args] of Object.entries(signInTools)) {
  test(`${name} refuses on the sign-in host`, async (t) => {
    const { host, cdp } = await open(t);
    cdp.navigate("https://login.microsoftonline.com/example?code=example");
    await assert.rejects(host.callTool(name, args), code("sign-in"));
    assert.doesNotMatch(await host.callTool("portal_snapshot"), /code=|204544|private entered value/);
  });
}

for (const name of ["portal_fill", "portal_choose", "portal_submit"]) {
  test(`${name} refuses in read mode`, async (t) => {
    const { host } = await open(t, { policy: { windowsMcp: { portal: "read" } } });
    await assert.rejects(host.callTool(name, signInTools[name]), code("read-only"));
  });
}

test("secure input is refused and neither secure values nor arguments reach audit", async (t) => {
  const { host, cdp, audit } = await open(t);
  await assert.rejects(host.callTool("portal_fill", { elementId: 2, value: "application-input-example" }), code("secure-field"));
  await assert.rejects(host.callTool("portal_highlight", { elementId: 3, note: "example" }), code("secure-field"));
  assert.equal(cdp.calls.some(({ method }) => method === "Input.insertText"), false);
  const raw = JSON.stringify(audit);
  assert.doesNotMatch(raw, /private entered value|204544|application-input-example|Authorization/);
  assert.ok(audit.some((event) => event.details.elementName === "Secure field"));
});

test("fill refuses JWT, private key, client secret and long base64 shapes", async (t) => {
  const { host, clock } = await open(t);
  const secrets = [
    "eyJleGFtcGxl.example.example", "-----BEGIN PRIVATE KEY-----",
    "abc~abcdefghijklmnopqrstuvwxyz", "A".repeat(46),
  ];
  for (const value of secrets) {
    assert.equal(secretLike(value), true);
    await assert.rejects(host.callTool("portal_fill", { elementId: 4, value }), code("secret-value"));
    clock.advance(1000);
  }
});

test("destructive submit defaults to refusing before a mouse click", async (t) => {
  const { host, cdp } = await open(t);
  await assert.rejects(host.callTool("portal_submit", { elementId: 5 }), code("click-confirmation"));
  assert.ok(!cdp.calls.some(({ method }) => method === "Input.dispatchMouseEvent"));
});

test("invalid inputs, stale ids, wrong roles, missing options and wait deadline have recoveries", async (t) => {
  const { host, clock } = await open(t);
  const cases: [string, unknown, string][] = [
    ["portal_snapshot", { extra: true }, "input"], ["portal_click", { elementId: 150 }, "element"],
    ["portal_navigate", { elementId: 6 }, "not-link"], ["portal_read_table", { elementId: 6 }, "not-table"],
    ["portal_submit", { elementId: 4 }, "element-type"],
    ["portal_choose", { elementId: 7, option: "Missing" }, "option"],
    ["portal_wait_for", { text: "Missing", timeoutMs: 20001 }, "input"],
  ];
  for (const [name, input, refusal] of cases) {
    await assert.rejects(host.callTool(name, input), code(refusal));
    clock.advance(1000);
  }
  const waiting = assert.rejects(host.callTool("portal_wait_for", { text: "Missing", timeoutMs: 1 }), code("wait-timeout"));
  await setImmediate();
  clock.advance(1);
  await waiting;
});

test("the session rechecks the active organization before tool input", async (t) => {
  let selected = organization;
  const { host, cdp } = await open(t, { activeOrganization: () => selected });
  selected = { ...organization, tenantId: foreignTenant };
  await assert.rejects(host.callTool("portal_click", { elementId: 6 }), code("session-ended"));
  await setImmediate();
  assert.equal(cdp.closed, true);
});

function paused(
  id: string, method: string, url: string, body?: unknown, resourceType = "XHR", sessionId?: string, frameId?: string,
): CdpEvent {
  return {
    method: "Fetch.requestPaused",
    ...(sessionId !== undefined ? { sessionId } : {}),
    params: {
      requestId: id,
      resourceType,
      ...(frameId !== undefined ? { frameId } : {}),
      request: {
        method, url, postData: body === undefined ? undefined : JSON.stringify(body),
        headers: { Authorization: "private example header", Cookie: "private example cookie" },
      },
    },
  };
}

function gateFixture(overrides: Partial<ConstructorParameters<typeof WriteGate>[0]> = {}) {
  const cdp = new FakeCdp();
  const clock = new FakeClock();
  const decisions = new Map<string, (decision: WriteDecision) => void>();
  const proposals: PortalProposal[] = [];
  const finished: { outcome: WriteOutcome; summary: string }[] = [];
  const audit: string[] = [];
  const runs: PortalRuns = {
    async park(input) {
      proposals.push(input);
      const runId = String(proposals.length);
      const decision = new Promise<WriteDecision>((resolve) => decisions.set(runId, resolve));
      return { runId, decision, finish: async (outcome, summary) => { finished.push({ outcome, summary }); } };
    },
  };
  const gate = new WriteGate({
    page: { transport: cdp }, clock, tenantId: tenant, deviceSessionId: "example",
    mcpId: "windows", mode: "write", runs, portal: () => "intune",
    signInActive: () => false, observeTenant: () => true, canWrite: () => true, stillMayWrite: async () => true,
    audit: async (outcome) => { audit.push(outcome); },
    gateFailed: () => assert.fail("unexpected write gate failure"),
    ...overrides,
  });
  return { gate, cdp, clock, decisions, proposals, finished, audit };
}

const graph = "https://graph.microsoft.com/beta";

test("gate passes GET, HEAD, all-read Graph batches and ARM Resource Graph queries", async () => {
  const { gate, cdp, proposals } = gateFixture({ portal: () => "azure" });
  await gate.enable();
  await gate.handle(paused("1", "GET", `${graph}/devices`));
  await gate.handle(paused("2", "HEAD", `${graph}/devices`));
  await gate.handle(paused("3", "POST", `${graph}/$batch`, { requests: [{ id: "1", method: "GET", url: "/devices" }] }));
  await gate.handle(paused("4", "POST", "https://management.azure.com/providers/Microsoft.ResourceGraph/resources?api-version=example", { query: "Resources | count" }));
  assert.deepEqual(cdp.calls.map(({ method }) => method), ["Fetch.enable", ...Array(4).fill("Fetch.continueRequest")]);
  assert.deepEqual(proposals, []);
});

for (const mode of ["read", "write"] as const) {
  test(`OPTIONS preflight to a backend host passes in ${mode} mode without parking a run`, async () => {
    const { gate, cdp, proposals } = gateFixture({ mode });
    await gate.enable();
    await gate.handle(paused("opt-1", "OPTIONS", `${graph}/devices`));
    assert.deepEqual(cdp.calls.map(({ method }) => method), ["Fetch.enable", "Fetch.continueRequest"]);
    assert.deepEqual(cdp.calls[1]?.params, { requestId: "opt-1" });
    assert.deepEqual(proposals, []);
  });
}

test("OPTIONS preflight still enforces the backend tenant check", async () => {
  const { gate, cdp, proposals } = gateFixture({ observeTenant: () => false });
  await gate.enable();
  await gate.handle(paused("opt-foreign", "OPTIONS", `${graph}/tenants/${foreignTenant}/devices`));
  assert.deepEqual(cdp.calls.map(({ method }) => method), ["Fetch.enable", "Fetch.failRequest"]);
  assert.deepEqual(proposals, []);
});

test("iframe child targets get Fetch enabled before auto-attach and resume, and gate their writes", async (t) => {
  const decisions = new Map<string, (decision: WriteDecision) => void>();
  const proposals: PortalProposal[] = [];
  const finished: { outcome: WriteOutcome; summary: string }[] = [];
  const runs: PortalRuns = {
    async park(input) {
      proposals.push(input);
      const runId = String(proposals.length);
      const decision = new Promise<WriteDecision>((resolve) => decisions.set(runId, resolve));
      return { runId, decision, finish: async (outcome, summary) => { finished.push({ outcome, summary }); } };
    },
  };
  const { cdp } = await open(t, { runs });
  const before = cdp.calls.length;

  cdp.emit({
    method: "Target.attachedToTarget",
    params: { sessionId: "iframe-1", targetInfo: { targetId: "frame-target-1", type: "iframe", url: "https://main.iam.ad.ext.azure.com/" } },
  });
  await setImmediate();

  const childCalls = cdp.calls.slice(before).filter((call) => call.sessionId === "iframe-1");
  assert.deepEqual(childCalls.map(({ method }) => method), [
    "Fetch.enable",
    "Target.setAutoAttach",
    "Runtime.runIfWaitingForDebugger",
  ]);

  // Document load on an allowed portal frame host passes on the iframe session.
  const docBefore = cdp.calls.length;
  cdp.emit(paused("doc-1", "GET", "https://main.iam.ad.ext.azure.com/blade", undefined, "Document", "iframe-1"));
  await setImmediate();
  assert.equal(cdp.calls[docBefore]?.method, "Fetch.continueRequest");
  assert.equal(cdp.calls[docBefore]?.sessionId, "iframe-1");

  // Write from the iframe session is held, parked, and continued on the iframe session when confirmed.
  const writeBefore = cdp.calls.length;
  cdp.emit(paused("write-1", "POST", `${graph}/devices`, { displayName: "example" }, "XHR", "iframe-1"));
  await setImmediate();
  assert.equal(cdp.calls.length, writeBefore);
  assert.equal(proposals.length, 1);
  assert.equal(proposals[0]?.initiator, "device-control");

  decisions.get("1")!("confirm");
  await setImmediate();
  const continueCall = cdp.calls.slice(writeBefore).find((call) => call.method === "Fetch.continueRequest");
  assert.ok(continueCall);
  assert.equal(continueCall.sessionId, "iframe-1");
  assert.deepEqual(continueCall.params, { requestId: "write-1" });
  assert.equal(finished[0]?.outcome, "confirm");
});

test("failed child Fetch.enable leaves the child unresumed and stops the session", async (t) => {
  const { host, cdp, audit } = await open(t);
  cdp.failSend = (method, _params, sessionId) =>
    method === "Fetch.enable" && sessionId === "iframe-fail" ? new Error("enable failed") : undefined;

  cdp.emit({
    method: "Target.attachedToTarget",
    params: { sessionId: "iframe-fail", targetInfo: { targetId: "frame-target-fail", type: "iframe", url: "https://main.iam.ad.ext.azure.com/" } },
  });
  await setImmediate();

  assert.equal(cdp.calls.some((call) => call.method === "Runtime.runIfWaitingForDebugger" && call.sessionId === "iframe-fail"), false);
  assert.equal(cdp.closed, true);
  assert.ok(audit.some((event) => event.type === "device-control.session-stop" && event.details.outcome === "write-gate"));
  await assert.rejects(host.callTool("portal_snapshot"), code("no-session"));
});

test("popup page targets are closed rather than gated or resumed", async (t) => {
  const { cdp } = await open(t);
  const before = cdp.calls.length;

  cdp.emit({
    method: "Target.attachedToTarget",
    params: { sessionId: "popup-1", targetInfo: { targetId: "popup-target-1", type: "page", url: "https://intune.microsoft.com/popup" } },
  });
  await setImmediate();

  const added = cdp.calls.slice(before);
  assert.ok(added.some((call) => call.method === "Target.closeTarget" && call.params.targetId === "popup-target-1"));
  assert.equal(added.some((call) => call.method === "Fetch.enable" && call.sessionId === "popup-1"), false);
  assert.equal(added.some((call) => call.method === "Runtime.runIfWaitingForDebugger" && call.sessionId === "popup-1"), false);
});

for (const decision of ["confirm", "reject", "dry-run", "timeout", "session-stop"] as const) {
  test(`an unknown backend POST is held and settles with ${decision}`, async () => {
    const { gate, cdp, clock, decisions, proposals, finished, audit } = gateFixture();
    await gate.handle(paused("1", "POST", "https://intune.microsoft.com/unknown", { sample: true }));
    await setImmediate();
    assert.equal(cdp.calls.length, 0);
    assert.deepEqual(audit, ["held"]);
    assert.equal(proposals[0]?.initiator, "device-control");
    assert.deepEqual(proposals[0]?.plan.actions[0]?.metadata?.body, { sample: true });
    if (decision === "timeout") clock.advance(WRITE_REVIEW_TIMEOUT_MS);
    else if (decision === "session-stop") await gate.stop();
    else decisions.get("1")!(decision);
    await setImmediate();
    assert.equal(cdp.calls[0]?.method, decision === "confirm" ? "Fetch.continueRequest" : "Fetch.failRequest");
    assert.deepEqual(cdp.calls[0]?.params, decision === "confirm" ?
      { requestId: "1" } : { requestId: "1", errorReason: "BlockedByClient" });
    assert.equal(finished[0]?.outcome, decision);
    if (decision === "dry-run") assert.match(finished[0]!.summary, /would have sent/);
  });
}

test("a batch with PATCH is held and its headers do not reach the plan or audit", async () => {
  const { gate, cdp, decisions, proposals, audit } = gateFixture();
  const url = "/identity/conditionalAccess/policies/00000000-0000-4000-8000-000000000003";
  await gate.handle(paused("1", "POST", `${graph}/$batch`, { requests: [
    { id: "get", method: "GET", url: "/devices" },
    { id: "patch", method: "PATCH", url, headers: { Authorization: "private batch example" }, body: { state: "disabled" } },
  ] }));
  await setImmediate();
  assert.equal(cdp.calls.length, 0);
  assert.deepEqual(proposals[0]?.plan.actions[1]?.request, { method: "PATCH", path: url, body: { state: "disabled" } });
  assert.doesNotMatch(JSON.stringify({ proposals, audit }), /Authorization|private batch|private example|Cookie/);
  assert.ok(proposals[0]?.riskAssessment.status === "complete" && proposals[0].riskAssessment.flags.some((flag) => flag.severity === "danger"));
  decisions.get("1")!("confirm");
  await setImmediate();
  assert.equal(cdp.calls[0]?.method, "Fetch.continueRequest");
});

test("read mode, off-allowlist navigation and unknown destinations fail closed", async () => {
  const { gate, cdp, proposals } = gateFixture({ mode: "read" });
  await gate.handle(paused("1", "POST", `${graph}/devices`, { sample: true }));
  await gate.handle(paused("2", "GET", "https://intune.microsoft.com.evil.example/", undefined, "Document"));
  await gate.handle(paused("3", "PATCH", "https://example.test/", { sample: true }));
  assert.deepEqual(cdp.calls.map(({ method }) => method), Array(3).fill("Fetch.failRequest"));
  assert.equal(proposals.length, 0);
});

test("the gate fails the 21st concurrent request and fails every held request on stop", async () => {
  const { gate, cdp, proposals } = gateFixture();
  for (let i = 0; i <= HELD_WRITE_LIMIT; i++) {
    await gate.handle(paused(String(i), "POST", `${graph}/example`, { Number: i }));
  }
  assert.equal(cdp.calls.length, 1);
  assert.equal(cdp.calls[0]?.params.requestId, "20");
  await setImmediate();
  assert.equal(proposals.length, HELD_WRITE_LIMIT);
  await gate.stop();
  assert.equal(cdp.calls.filter(({ method }) => method === "Fetch.failRequest").length, HELD_WRITE_LIMIT + 1);
});

test("write-capable input captures before and after screenshots without auditing text", async (t) => {
  const { host, cdp, clock, audit } = await open(t);
  cdp.nodes = sampleTree.filter(({ backendDOMNodeId }) => ![3, 4, 14].includes(backendDOMNodeId!));
  await host.callTool("portal_snapshot");
  clock.advance(1000);
  await host.callTool("portal_fill", { elementId: 2, value: "private application text" });
  const commands = cdp.calls.map(({ method }) => method);
  const pictures = commands.flatMap((method, index) => method === "Page.captureScreenshot" ? [index] : []);
  assert.equal(pictures.length, 2);
  assert.ok(pictures[0]! < commands.indexOf("Input.insertText") && pictures[1]! > commands.indexOf("Input.insertText"));
  assert.match(String(audit.filter((event) => event.details.tool === "portal_fill").at(-1)?.details.screenshotSha256), /^[\da-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(audit), /private application text/);
});

test("screenshots are hashed and pruning uses an exact 30-day age cutoff", async (t) => {
  const appDataDir = await folder(t);
  const now = Date.parse("2026-01-31T12:00:00Z");
  const checksum = await captureScreenshot({ transport: new FakeCdp() }, appDataDir, now);
  assert.equal(checksum, createHash("sha256").update(png).digest("hex"));
  const root = join(appDataDir, "device-control", "screenshots");
  const older = join(root, "2026-01-01");
  await mkdir(older);
  for (const [name, offset] of [["expired.png", -1000], ["retained.png", 1000]] as const) {
    const path = join(older, name);
    const age = new Date(now - SCREENSHOT_RETENTION_DAYS * 86_400_000 + offset);
    await writeFile(path, png);
    await utimes(path, age, age);
  }
  await pruneScreenshots(appDataDir, now);
  assert.deepEqual(await readdir(older), ["retained.png"]);
});

test("the normal typed confirmation path releases a portal decision without replaying it", async () => {
  const { RunService } = await import("../runs.js");
  type Persisted = import("../runs.js").RunPersistedState;
  let state = { runs: [], activeTenantId: tenant, installedAgents: [], tenants: [] } as unknown as Persisted;
  const service = new RunService({
    read: async () => state,
    write: async (next: Persisted) => { state = next; },
    serialize: async <T>(work: () => Promise<T>) => work(),
    emitStateChanged() {},
  } as unknown as import("../runs.js").RunServiceHost);
  const controller = new AbortController();
  const proposal: PortalProposal = {
    tenantId: tenant, sessionId: "example", mcpId: "windows", portal: "intune", initiator: "device-control",
    plan: { summary: "Review portal request.", confirmationPhrase: "APPLY 1 CHANGE",
      actions: [{ kind: "portal-request", id: "example", label: "Example request" }] },
    riskAssessment: { status: "complete", flags: [] }, requiredScopes: [],
  };
  const pending = await service.portalRuns.park(proposal, controller.signal);
  assert.equal(state.runs[0]?.status, "awaiting-confirmation");
  assert.equal(state.runs[0]?.deviceControl?.sessionId, "example");
  await assert.rejects(service.confirmRun(pending.runId, "WRONG"), /phrase does not match/i);
  state = { ...state, activeTenantId: foreignTenant };
  await assert.rejects(service.confirmRun(pending.runId, proposal.plan.confirmationPhrase), /organization/i);
  state = { ...state, activeTenantId: tenant };
  assert.equal((await service.confirmRun(pending.runId, proposal.plan.confirmationPhrase)).status, "running");
  assert.equal(await pending.decision, "confirm");
  await pending.finish("confirm", "Released the approved request.");
  assert.equal(state.runs[0]?.status, "completed");

  const expiredController = new AbortController();
  const expired = await service.portalRuns.park(proposal, expiredController.signal);
  expiredController.abort("timeout");
  await assert.rejects(service.confirmRun(expired.runId, proposal.plan.confirmationPhrase), code("review-expired"));
  await expired.finish("timeout", "The review expired.");
  assert.equal(state.runs[0]?.status, "failed");
});

test("recoverInterruptedRuns marks orphaned device-control runs failed after a restart", async () => {
  const { RunService } = await import("../runs.js");
  type Persisted = import("../runs.js").RunPersistedState;
  const now = new Date().toISOString();
  const makeDeviceRun = (id: string, status: "awaiting-confirmation" | "running" | "completed") => ({
    id,
    agentSlug: "device-control",
    origin: "device-control" as const,
    deviceControl: { sessionId: "example", mcpId: "windows" as const, portal: "intune" as const },
    tenantId: tenant,
    status,
    queuedAt: now,
    trigger: "manual" as const,
    initiator: "device-control" as const,
    summary: "Waiting for confirmation.",
    steps: [],
    logs: [],
  });
  let state = {
    runs: [
      makeDeviceRun("orphan-waiting", "awaiting-confirmation"),
      makeDeviceRun("orphan-running", "running"),
      makeDeviceRun("already-done", "completed"),
    ],
    activeTenantId: tenant,
    installedAgents: [],
    tenants: [],
  } as unknown as Persisted;
  const service = new RunService({
    read: async () => state,
    write: async (next: Persisted) => { state = next; },
    serialize: async <T>(work: () => Promise<T>) => work(),
    emitStateChanged() {},
  } as unknown as import("../runs.js").RunServiceHost);

  await service.recoverInterruptedRuns();

  const expectedCopy = "The held portal request expired. Re-open the portal and prepare a new plan.";
  assert.equal(state.runs[0]?.status, "failed");
  assert.equal(state.runs[0]?.summary, expectedCopy);
  assert.equal(state.runs[0]?.error, expectedCopy);
  assert.ok(state.runs[0]?.finishedAt);
  assert.equal(state.runs[1]?.status, "failed");
  assert.equal(state.runs[1]?.summary, expectedCopy);
  assert.equal(state.runs[1]?.error, expectedCopy);
  assert.ok(state.runs[1]?.finishedAt);
  assert.equal(state.runs[2]?.status, "completed");
});
