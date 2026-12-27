import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile, mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { setTimeout } from "node:timers/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { DeviceControlApproval, DeviceControlOrigin, LlmImage } from "@openadminos/agent-sdk";
import { gatewayAudit } from "../origin.js";
import { permitsDesktopCapture } from "../desktop-policy.js";
import type { AuditLogEventSeed } from "../../audit-log.js";
import {
  DEVICE_CONTROL_DECISION_MS, DeviceControlInteraction, deviceControlIpcDecision, deviceControlIpcId, deviceControlIpcPhrase, validateDeviceControlIpc,
} from "../interaction.js";
import { eligibleDesktopMode } from "../policy.js";
import { DESKTOP_SESSION_ABSOLUTE_MS, DESKTOP_SESSION_ACTION_LIMIT, DESKTOP_SESSION_IDLE_MS } from "../session.js";
import type { SessionClock } from "../write-gate.js";
import { startFakeDesktopHelper } from "./helper.fixture.js";
import type { DesktopElement, DesktopEvent } from "./protocol.js";
import { deviceControlPermissionSettings } from "./permissions.js";
import { DesktopControlSession, desktopActionPhrase } from "./session.js";
import { DESKTOP_WAITING, desktopToolDefinitions } from "./tools.js";

class FakeClock implements SessionClock {
  private at = 0;
  private deadlines = new Map<() => void, number>();

  now = () => this.at;

  schedule(callback: () => void, delay: number): () => void {
    this.deadlines.set(callback, this.at + delay);
    return () => { this.deadlines.delete(callback); };
  }

  advance(ms = 1000): void {
    this.at += ms;
    for (const [callback, deadline] of this.deadlines) {
      if (deadline > this.at) continue;
      this.deadlines.delete(callback);
      callback();
    }
  }
}

async function until<T>(read: () => T | undefined): Promise<T> {
  const expiry = Date.now() + 5000;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    assert.ok(Date.now() < expiry, "Timed out waiting for the desktop fixture");
    await setTimeout(5);
  }
}

const hostedProvider = { kind: "hosted", name: "Fixture model", destination: "Hosted destination" } as const;

async function fixture(
  t: TestContext, mode: "read" | "write" = "write", provider: DeviceControlApproval["provider"] = hostedProvider, platform: "windows" | "macos" = "windows",
  origin: DeviceControlOrigin = { kind: "chat", conversationId: "fixture-chat" },
) {
  const appDataDir = await mkdtemp(join(tmpdir(), "oaos-desktop-session-"));
  const { helper, child } = await startFakeDesktopHelper("session", false, platform === "macos" ? "darwin" : "win32");
  const clock = new FakeClock();
  const interaction = new DeviceControlInteraction(() => {}, clock);
  const audit: AuditLogEventSeed[] = [];
  const sent: { name?: string; method?: string; args?: Record<string, unknown>; expectedImage?: string }[] = [];
  child.on("message", message => {
    if (message && typeof message === "object") sent.push(message as (typeof sent)[number]);
  });
  let focused = false;
  let eligible = true;
  let policyAllows = true;
  let stopped = false;
  const session = new DesktopControlSession({
    clock, appDataDir, interaction, origin, mode,
    provider, platform, captureAllowed: permitsDesktopCapture(provider, undefined, platform),
    startHelper: async () => helper, eligible: () => eligible, isAppFocused: () => focused,
    verifyPolicy: async () => policyAllows,
    audit: event => { audit.push(gatewayAudit(event, origin)); }, onStopped: () => { stopped = true; },
  });
  t.after(async () => {
    await session.stop("test-ended");
    await helper.stop();
    await rm(appDataDir, { recursive: true, force: true });
  });
  async function message(value: { event?: DesktopEvent; scenario?: object }): Promise<void> {
    if (value.event) {
      const handled = once(helper, "event");
      child.send(value);
      assert.deepEqual(await handled, [value.event]);
      return;
    }
    await new Promise<void>(resolve => {
      const receive = (response: { ack?: boolean }) => {
        if (response.ack) {
          child.off("message", receive);
          resolve();
        }
      };
      child.on("message", receive);
      child.send(value);
    });
  }
  async function snapshot(windowId = "company", allow = true) {
    clock.advance();
    const result = session.call("desktop_snapshot", { windowId });
    const guarded = result.catch(() => undefined);
    if (allow) {
      const approval = await until(() => interaction.approvals.list()[0]);
      interaction.approvals.decide(approval.id, true);
    }
    await guarded;
    return result;
  }
  return {
    session, interaction, clock, audit, sent, child, appDataDir, snapshot, message, helper,
    focus: (value: boolean) => { focused = value; }, invalidate: () => { eligible = false; },
    stopped: () => stopped ? true : undefined,
    blockByPolicy: () => { policyAllows = false; },
  };
}

test("desktop eligibility requires Windows, install, helper, policy and release verification", () => {
  const input = {
    installed: true, enabled: true, platform: "win32", helperExists: true, pilot: false,
    verified: ["windows"],
  } as const;
  assert.equal(eligibleDesktopMode(input), "write");
  for (const override of [
    { installed: false }, { enabled: false }, { platform: "darwin" }, { helperExists: false },
    { pilot: true }, { scoped: true }, { scheduled: true }, { voice: true }, { verified: [] },
  ] as const) assert.equal(eligibleDesktopMode({ ...input, ...override }), undefined);
  assert.equal(eligibleDesktopMode({ ...input, verified: [], capture: true }), "write");
  assert.equal(eligibleDesktopMode({ ...input, policy: { windowsMcp: { desktop: "off" } } }), undefined);
  const mode = eligibleDesktopMode({ ...input, policy: { windowsMcp: { desktop: "read" } } });
  assert.equal(mode, "read");
  assert.deepEqual(desktopToolDefinitions(mode!).map(tool => tool.name), [
    "mcp__windows__desktop_list_windows", "mcp__windows__desktop_list_displays", "mcp__windows__desktop_snapshot",
    "mcp__windows__desktop_find", "mcp__windows__desktop_wait", "mcp__windows__desktop_read",
    "mcp__windows__desktop_read_table", "mcp__windows__desktop_list_apps",
    "mcp__windows__desktop_list_processes", "mcp__windows__desktop_batch", "mcp__windows__desktop_file_dialog",
  ]);
  assert.equal(desktopToolDefinitions("write").length, 21);
  assert.ok(desktopToolDefinitions("write").every(tool => !tool.name.endsWith("capture")));
});

test("desktop list requires no Allow and target apps need individual Allow decisions", async t => {
  const f = await fixture(t);
  await f.session.call("desktop_list_windows", {});
  assert.deepEqual(f.interaction.approvals.list(), []);
  assert.equal(f.interaction.sessions()[0]?.target, null);
  f.clock.advance();
  const first = f.session.call("desktop_snapshot", { windowId: "company" });
  const approval = await until(() => f.interaction.approvals.list()[0]);
  assert.deepEqual(approval.target, { kind: "app", name: "Company Portal", image: "CompanyPortal.exe" });
  assert.equal(approval.organization, null);
  assert.equal(approval.provider.destination, "Hosted destination");
  f.interaction.approvals.decide(approval.id, true);
  await first;
  await f.snapshot("company-2", false);
  assert.deepEqual(f.interaction.approvals.list(), []);
  await until(() => f.sent.find(call => call.method === "notifications/oaos/overlay" && call.args?.windowId === "company-2"));

  for (const outcome of ["denied", "timeout"] as const) {
    f.clock.advance();
    const other = f.session.call("desktop_snapshot", { windowId: "explorer" });
    const refused = assert.rejects(other, { code: outcome === "denied" ? "allow-denied" : "allow-timeout" });
    const request = await until(() => f.interaction.approvals.list()[0]);
    assert.equal(request.target.name, "File Explorer");
    if (outcome === "denied") f.interaction.approvals.decide(request.id, false);
    else f.clock.advance(DEVICE_CONTROL_DECISION_MS);
    await refused;
    assert.ok(f.audit.some(event => event.details.outcome === outcome && event.details.scope === "This device"));
  }
});

test("desktop snapshot diffs omit private paths and rich find forwards its scope", async t => {
  const f = await fixture(t);
  const first = f.session.call("desktop_snapshot", { windowId: "company", mode: "auto" });
  const approval = await until(() => f.interaction.approvals.list()[0]);
  f.interaction.approvals.decide(approval.id, true);
  assert.equal((await first as { snapshotId: string }).snapshotId, "snapshot-1");

  f.clock.advance();
  const diff = await f.session.call("desktop_snapshot", { windowId: "company", mode: "auto", baseSnapshotId: "snapshot-1" });
  assert.deepEqual(Object.keys(diff as object).sort(), ["diff", "snapshotId", "truncated", "windowId"]);
  assert.doesNotMatch(JSON.stringify(diff), /fixture-private-path|explorerNavigation|itemPath/);
  assert.match(JSON.stringify(diff), /"id":2/);

  f.clock.advance();
  const filter = { windowId: "company", parentElementId: 2, maxDepth: 3, text: "^Sync", match: "regex", timeoutMs: 1200 };
  await f.session.call("desktop_find", filter);
  assert.deepEqual((await until(() => f.sent.find(call => call.name === "desktop_find"))).args, filter);

  await f.message({ scenario: { diffWithoutElements: true } });
  f.clock.advance();
  await assert.rejects(f.session.call("desktop_snapshot", { windowId: "company", mode: "diff", baseSnapshotId: "snapshot-2" }),
    { code: "helper-protocol" });
});

test("desktop read mode refuses writes in the core", async t => {
  const f = await fixture(t, "read");
  await assert.rejects(f.session.call("desktop_focus", { windowId: "company" }), { code: "read-only" });
  await assert.rejects(f.session.call("desktop_select", { windowId: "company", elementId: 1 }), { code: "read-only" });
  assert.deepEqual(f.sent, []);
});

test("native table reads require a visible snapshot ID and return only cells", async t => {
  const f = await fixture(t, "read");
  await f.message({ scenario: { role: "table" } });
  await f.snapshot();
  f.clock.advance();
  assert.deepEqual(await f.session.call("desktop_read_table", { windowId: "company", elementId: 1 }),
    { rows: [["First", null]], truncated: false });
  f.clock.advance();
  await assert.rejects(f.session.call("desktop_read", { windowId: "company", parentElementId: 1 }), { code: "stale-snapshot" });
  const second = await f.snapshot("company", false) as { elements: { id: number }[] };
  f.clock.advance();
  assert.deepEqual(await f.session.call("desktop_read", { windowId: "company", parentElementId: second.elements[0]!.id, source: "article" }),
    { source: "article", text: "Sample text", truncated: false });
  f.clock.advance();
  await assert.rejects(f.session.call("desktop_read_table", { windowId: "company", elementId: second.elements[0]!.id }), { code: "stale-snapshot" });
});

test("OCR requires local Chat and returns text without image data", async t => {
  const hosted = await fixture(t, "read");
  await assert.rejects(hosted.session.call("desktop_read", { windowId: "company", source: "ocr" }), { code: "ocr-local-only" });
  assert.deepEqual(hosted.sent, []);

  const local = await fixture(t, "read", { kind: "local", name: "Fixture model" });
  const read = local.session.call("desktop_read", { windowId: "company", source: "ocr" });
  const approval = await until(() => local.interaction.approvals.list()[0]);
  local.interaction.approvals.decide(approval.id, true);
  assert.deepEqual(await read, { source: "ocr", text: "Sample text", truncated: false });
  assert.ok(local.audit.some(event => event.details.tool === "desktop_read" && event.details.source === "ocr"));
  assert.doesNotMatch(JSON.stringify(local.audit), /fixture-private-pixels|Sample text/);
  local.clock.advance();
  await assert.rejects(local.session.call("desktop_capture", { windowId: "company" }, undefined, () => {}), { code: "capture-rate" });
  const readSchema = (captures: boolean, localOcr: boolean) => desktopToolDefinitions("read", captures, "windows", localOcr)
    .find(tool => tool.name.endsWith("__desktop_read"))?.inputSchema;
  assert.doesNotMatch(JSON.stringify(readSchema(true, false)), /"ocr"/);
  assert.doesNotMatch(JSON.stringify(readSchema(false, true)), /"ocr"/);
  assert.match(JSON.stringify(readSchema(true, true)), /"ocr"/);
});

test("batch reads validate every view and redact nested window paths", async t => {
  const f = await fixture(t, "read");
  await assert.rejects(f.session.call("desktop_batch", { windowId: "company", reads: ["text", "text"] }), { code: "invalid-arguments" });
  await assert.rejects(f.session.call("desktop_batch", { windowId: "company", reads: ["text", "invoke"] }), { code: "invalid-arguments" });
  await assert.rejects(f.session.call("desktop_shortcut", { windowId: "company", action: "find" }), { code: "read-only" });
  await f.message({ scenario: { file: { itemPath: "fixture-private-path", explorerNavigation: true } } });
  const result = f.session.call("desktop_batch", { windowId: "company", reads: ["snapshot", "text", "dialog"] });
  const approval = await until(() => f.interaction.approvals.list()[0]);
  f.interaction.approvals.decide(approval.id, true);
  const batch = await result;
  assert.match(JSON.stringify(batch), /Sample text/);
  assert.doesNotMatch(JSON.stringify(batch), /itemPath|explorerNavigation|fixture-private-path/);
  f.clock.advance();
  assert.deepEqual(await f.session.call("desktop_file_dialog", { windowId: "company" }),
    { windowId: "company", dialog: { present: false, truncated: false } });
  f.clock.advance();
  assert.deepEqual(await f.session.call("desktop_list_processes", {}),
    { processes: [{ pid: 123, image: "CompanyPortal.exe", windowCount: 2 }] });
});

test("capture forwards complete region coordinates through the existing consent path", async t => {
  const f = await fixture(t, "read", { kind: "local", name: "Fixture model" });
  await assert.rejects(f.session.call("desktop_capture", { windowId: "company", x: 1 }, undefined, () => {}),
    { code: "invalid-arguments" });
  const result = await f.snapshot() as { elements: DesktopElement[] };
  f.clock.advance();
  const request = { windowId: "company", outline: result.elements[0]!.id, x: 0, y: 1, width: 10, height: 15 };
  const attached: LlmImage[] = [];
  await f.session.call("desktop_capture", request, undefined, image => attached.push(image));
  assert.deepEqual((await until(() => f.sent.find(call => call.name === "desktop_capture"))).args, request);
  assert.equal(attached.length, 1);
});

test("clipboard reads stay in local Chat and clipboard replacement requires a typed phrase", async t => {
  const hosted = await fixture(t);
  await assert.rejects(hosted.session.call("desktop_clipboard", { windowId: "company", action: "read" }),
    { code: "clipboard-local-only" });
  assert.deepEqual(hosted.sent, []);
  const local = await fixture(t, "write", { kind: "local", name: "Fixture model" });
  await local.snapshot();
  local.clock.advance();
  const read = local.session.call("desktop_clipboard", { windowId: "company", action: "read" });
  const consent = await until(() => local.interaction.actions.list()[0]);
  assert.ok(!local.sent.some(call => call.name === "desktop_clipboard"));
  local.interaction.decideAction(consent.id, true);
  assert.deepEqual(await read, { text: "Fixture clipboard text", truncated: false });
  await until(() => local.sent.find(call => call.name === "desktop_clipboard"));
  const calls = local.sent.filter(call => call.name).map(call => call.name);
  assert.deepEqual(calls.slice(-3), ["desktop_focus", "desktop_snapshot", "desktop_clipboard"]);
  local.clock.advance();
  const request = { windowId: "company", action: "write", text: "Fixture replacement" };
  const write = local.session.call("desktop_clipboard", request);
  const confirmation = await until(() => local.interaction.actions.list()[0]);
  assert.equal(confirmation.typedPhrase, "REPLACE CLIPBOARD");
  local.interaction.decideAction(confirmation.id, true, "REPLACE CLIPBOARD");
  assert.deepEqual(await write, { ok: true });
  assert.doesNotMatch(JSON.stringify(local.audit), /Fixture clipboard text|Fixture replacement/);
});

test("a confirmed shortcut stops if the approved window cannot regain focus", async t => {
  const f = await fixture(t);
  await f.snapshot();
  await f.message({ scenario: { focusFails: true } });
  f.clock.advance();
  const shortcut = f.session.call("desktop_shortcut", { windowId: "company", action: "find" });
  const refused = assert.rejects(shortcut, { code: "focus-failed" });
  const action = await until(() => f.interaction.actions.list()[0]);
  assert.equal(action.name, "Find");
  f.interaction.decideAction(action.id, true);
  await refused;
  assert.ok(!f.sent.some(call => call.name === "desktop_shortcut"));
});

test("wait returns actionable fresh IDs and selection still requires a review", async t => {
  const f = await fixture(t);
  const query = { windowId: "company", text: "Choice", role: "list-item", timeoutMs: 1800 };
  await f.message({ scenario: { role: "list-item", name: "Choice" } });
  const wait = f.session.call("desktop_wait", query);
  const approval = await until(() => f.interaction.approvals.list()[0]);
  f.interaction.approvals.decide(approval.id, true);
  assert.equal((await wait as { elements: { id: number }[] }).elements[0]?.id, 1);
  assert.deepEqual((await until(() => f.sent.find(call => call.name === "desktop_wait"))).args, query);
  f.clock.advance();
  const select = f.session.call("desktop_select", { windowId: "company", elementId: 1 });
  const pending = await until(() => f.interaction.actions.list()[0]);
  assert.equal(pending.name, "Select Choice");
  assert.ok(!f.sent.some(call => call.name === "desktop_select"));
  f.interaction.decideAction(pending.id, true);
  assert.deepEqual(await select, { ok: true });
  assert.equal((await until(() => f.sent.find(call => call.name === "desktop_select"))).args?.elementId, 3);
  assert.ok(f.audit.some(event => event.details.tool === "desktop_select" && event.details.outcome === "confirmed"));
});

test("clearFirst asks for replacement and requires confirmation from the native helper", async t => {
  const f = await fixture(t);
  await f.message({ scenario: { role: "edit", replacementUnverified: true } });
  await f.snapshot();
  f.clock.advance();
  const type = f.session.call("desktop_type", { windowId: "company", elementId: 1, text: "Replacement", clearFirst: true });
  const refused = assert.rejects(type, { code: "replacement-unverified" });
  const action = await until(() => f.interaction.actions.list()[0]);
  assert.match(action.name ?? "", /replace existing text/);
  assert.ok(!f.sent.some(call => call.name === "desktop_type"));
  f.interaction.decideAction(action.id, true);
  await refused;
  assert.equal((await until(() => f.sent.find(call => call.name === "desktop_type"))).args?.clearFirst, true);
});

for (const outcome of ["confirm", "cancel", "timeout", "moved", "focus-failed"] as const) {
  test(`desktop confirmation ${outcome}`, async t => {
    const f = await fixture(t);
    await f.message({ scenario: { moveAfter: outcome === "moved" ? 3 : undefined, focusFails: outcome === "focus-failed" } });
    await f.snapshot();
    f.clock.advance();
    const waiting: string[] = [];
    const result = f.session.call("desktop_invoke", { windowId: "company", elementId: 1 }, message => waiting.push(message));
    const request = await until(() => f.interaction.actions.list()[0]);
    assert.equal(request.name, "Sync");
    assert.equal(request.role, "button");
    assert.equal(request.sessionId, f.session.id);
    assert.deepEqual(waiting, [DESKTOP_WAITING]);
    assert.match(request.screenshot ?? "", /^data:image\/png;base64,/);
    assert.deepEqual(request.screenshotFocus, { x: 0.5, y: 0.5 });
    const capture = await until(() => f.sent.find(call => call.name === "desktop_capture"));
    assert.deepEqual(capture.args, { windowId: "company", outline: 2 });
    assert.ok(!f.sent.some(call => call.name === "desktop_invoke"));
    const failure = {
      confirm: undefined, cancel: "confirmation-cancelled", timeout: "confirmation-expired",
      moved: "window-changed", "focus-failed": "focus-failed",
    }[outcome];
    const verified = failure ? assert.rejects(result, { code: failure }) : result;
    if (outcome === "timeout") f.clock.advance(DEVICE_CONTROL_DECISION_MS);
    else f.interaction.decideAction(request.id, outcome !== "cancel");
    await verified;
    if (outcome === "confirm") {
      await until(() => f.sent.find(call => call.name === "desktop_invoke"));
      assert.deepEqual(f.sent.map(call => call.name).filter(Boolean).slice(-3), ["desktop_focus", "desktop_snapshot", "desktop_invoke"]);
      assert.deepEqual(f.sent.find(call => call.name === "desktop_invoke")?.args, { windowId: "company", elementId: 3 });
    } else assert.ok(!f.sent.some(call => call.name === "desktop_invoke"));
    const review = f.audit.filter(event => event.type === "device-control.action-confirmation");
    const actors = { confirm: "confirmed", cancel: "cancelled", timeout: "timeout", moved: "confirmed", "focus-failed": "confirmed" };
    assert.deepEqual(review.map(event => event.details.outcome), ["requested", actors[outcome]]);
    assert.match(String(review[0]?.details.screenshotSha256), /^[a-f0-9]{64}$/);
    assert.equal(review[0]?.details.screenshotSha256, review[1]?.details.screenshotSha256);
    assert.equal((await readdir(join(f.appDataDir, "device-control", "screenshots", "1970-01-01"))).length, 1);
  });
}

test("typed phrases use the normalized destructive name and are compared exactly after trimming", async t => {
  const f = await fixture(t);
  await f.message({ scenario: { name: " ＵＮＩＮＳＴＡＬＬ  Company Portal " } });
  await f.snapshot();
  f.clock.advance();
  const result = f.session.call("desktop_invoke", { windowId: "company", elementId: 1 });
  const request = await until(() => f.interaction.actions.list()[0]);
  assert.equal(request.requiresTypedPhrase, true);
  assert.equal(request.typedPhrase, "UNINSTALL COMPANY PORTAL");
  assert.throws(() => f.interaction.decideAction(request.id, true, "uninstall company portal"), { code: "wrong-phrase" });
  assert.deepEqual(f.interaction.actions.list(), [request]);
  f.interaction.decideAction(request.id, true, " UNINSTALL COMPANY PORTAL ");
  assert.deepEqual(await result, { ok: true });
});

for (const [fileName, code] of [["setup.msi", undefined], ["setup.ps1", "script-blocked"], ["docs.lnk", "shortcut-blocked"], ["docs.cpl", "script-blocked"], ["README", "file-type-blocked"], ["example.unknown", "file-type-blocked"], ["suite.appinstaller", undefined], ["bundle.msixbundle", undefined], ["bundle.appxbundle", undefined]] as const) {
  test(`Explorer Enter checks ${fileName} in the core`, async t => {
    const f = await fixture(t);
    await f.message({ scenario: { name: "Setup", file: { fileName, itemType: "File" } } });
    await f.snapshot("explorer");
    f.clock.advance();
    const result = f.session.call("desktop_key", { windowId: "explorer", key: "Enter" });
    if (code) {
      await assert.rejects(result, { code });
      assert.deepEqual(f.interaction.actions.list(), []);
      assert.ok(!f.sent.some(call => call.name === "desktop_capture" || call.name === "desktop_key"));
      return;
    }
    const request = await until(() => f.interaction.actions.list()[0]);
    assert.equal(request.fileName, fileName);
    assert.equal(request.fileType, "File");
    assert.equal(request.key, "Enter");
    assert.equal(request.typedPhrase, `OPEN ${fileName.toUpperCase()}`);
    f.interaction.decideAction(request.id, true, request.typedPhrase);
    assert.deepEqual(await result, { ok: true });
  });
}

for (const key of ["Delete", "Backspace"] as const) {
  for (const moved of [false, true]) {
    test(`desktop ${key} confirms and ${moved ? "refuses a moved target" : "uses the rechecked target"}`, async t => {
      const f = await fixture(t);
      await f.message({ scenario: { moveAfter: moved ? 3 : undefined } });
      await f.snapshot();
      f.clock.advance();
      const result = f.session.call("desktop_key", { windowId: "company", key });
      const request = await until(() => f.interaction.actions.list()[0]);
      assert.equal(request.key, key);
      assert.equal(request.verb, "desktop_key");
      assert.equal(f.sent.some(call => call.name === "desktop_key"), false);
      const verified = moved ? assert.rejects(result, { code: "window-changed" }) : result;
      f.interaction.decideAction(request.id, true);
      const outcome = await verified;
      if (moved) {
        assert.equal(f.sent.some(call => call.name === "desktop_key"), false);
      } else {
        assert.deepEqual(outcome, { ok: true });
        await until(() => f.sent.find(call => call.name === "desktop_key"));
        assert.deepEqual(f.sent.map(call => call.name).filter(Boolean).slice(-3), ["desktop_focus", "desktop_snapshot", "desktop_key"]);
      }
    });
  }

  test(`Explorer refuses ${key} before review`, async t => {
    const f = await fixture(t);
    await assert.rejects(f.session.call("desktop_key", { windowId: "explorer", key }), {
      code: "not-allowed", message: "Use Delete and Backspace yourself in File Explorer.",
    });
    assert.deepEqual(f.interaction.approvals.list(), []);
    assert.deepEqual(f.interaction.actions.list(), []);
    assert.equal(f.sent.some(call => ["desktop_capture", "desktop_key"].includes(call.name ?? "")), false);
  });
}

test("type shows full text in the card, leaves it out of audit, and refuses secure fields", async t => {
  const f = await fixture(t);
  await f.snapshot();
  const text = "Full review text for the fixture";
  f.clock.advance();
  const result = f.session.call("desktop_type", { windowId: "company", elementId: 1, text });
  const request = await until(() => f.interaction.actions.list()[0]);
  assert.equal(request.text, text);
  f.interaction.decideAction(request.id, true);
  await result;
  assert.ok(!JSON.stringify(f.audit).includes(text));
  await f.message({ scenario: { secure: true } });
  await f.snapshot("company", false);
  f.clock.advance();
  await assert.rejects(f.session.call("desktop_type", { windowId: "company", elementId: 4, text }), { code: "secure-field" });
});

test("desktop launch confirms the app identity and has no window capture", async t => {
  const f = await fixture(t);
  const result = f.session.call("desktop_launch", { appId: "company-app" });
  const approval = await until(() => f.interaction.approvals.list()[0]);
  f.interaction.approvals.decide(approval.id, true);
  const action = await until(() => f.interaction.actions.list()[0]);
  assert.equal(action.target.image, "CompanyPortal.exe");
  assert.equal(action.screenshot, undefined);
  f.interaction.decideAction(action.id, true);
  await result;
  assert.equal((await until(() => f.sent.find(call => call.name === "desktop_launch"))).expectedImage, "CompanyPortal.exe");
  assert.ok(!f.sent.some(call => call.name === "desktop_capture"));
});

test("window close requires a typed review and revalidates the target", async t => {
  const f = await fixture(t);
  const result = f.session.call("desktop_window", { windowId: "company", action: "close" });
  const refusal = assert.rejects(result, { code: "window-changed" });
  const approval = await until(() => f.interaction.approvals.list()[0]);
  f.interaction.approvals.decide(approval.id, true);
  const action = await until(() => f.interaction.actions.list()[0]);
  assert.equal(action.name, "Close Synthetic window title");
  assert.equal(action.typedPhrase, "CLOSE WINDOW");
  assert.equal(f.sent.some(call => call.name === "desktop_window"), false);
  await f.message({ scenario: { title: "Different synthetic title" } });
  f.interaction.decideAction(action.id, true, "CLOSE WINDOW");
  await refusal;
  assert.equal(f.sent.some(call => call.name === "desktop_window"), false);
});

test("window bounds and restore dispatch only after review and record the operation", async t => {
  const f = await fixture(t);
  // The helper replies on stdout and records calls over a separate IPC channel.
  const windowCalls = () => f.sent.filter(call => call.name === "desktop_window");
  const bounds = { windowId: "company", action: "set-bounds", x: -120, y: 0, width: 900, height: 600 };
  const change = f.session.call("desktop_window", bounds);
  const approval = await until(() => f.interaction.approvals.list()[0]);
  f.interaction.approvals.decide(approval.id, true);
  const action = await until(() => f.interaction.actions.list()[0]);
  assert.match(action.name ?? "", /\(-120, 0\), 900 × 600/);
  assert.equal(action.requiresTypedPhrase, false);
  assert.equal(windowCalls().length, 0);
  f.interaction.decideAction(action.id, true);
  assert.deepEqual(await change, { ok: true });
  assert.deepEqual((await until(() => windowCalls()[0])).args, bounds);
  assert.ok(f.audit.some(event => event.details?.tool === "desktop_window" && event.details?.outcome === "confirmed" &&
    (event.details?.windowOperation as { action?: string } | undefined)?.action === "set-bounds"));

  await f.message({ scenario: { restorable: true } });
  f.clock.advance();
  const restore = f.session.call("desktop_window", { windowId: "company", action: "restore" });
  const restoreAction = await until(() => f.interaction.actions.list()[0]);
  assert.equal(windowCalls().length, 1);
  f.interaction.decideAction(restoreAction.id, true);
  assert.deepEqual(await restore, { ok: true });
  assert.deepEqual((await until(() => windowCalls()[1])).args, { windowId: "company", action: "restore" });
});

test("displays are available in read-only mode and session disconnect stops control", async t => {
  const f = await fixture(t, "read");
  await assert.rejects(f.session.call("desktop_window", { windowId: "company", action: "minimize" }), { code: "read-only" });
  assert.deepEqual(await f.session.call("desktop_list_displays", {}), { coordinateSpace: "pixels", displays: [] });
  await f.message({ event: { type: "session-disconnected" } });
  await until(f.stopped);
  assert.ok(f.audit.some(event => event.type === "device-control.session-stop" && event.details?.outcome === "session-disconnected"));
});

test("physical input stops a session unless OpenAdminOS is focused or a confirmation is pending", async t => {
  const f = await fixture(t);
  await f.snapshot();
  const event = { type: "real-input", device: "mouse" } as const;
  f.focus(true);
  await f.message({ event });
  assert.equal(f.interaction.sessions().length, 1);
  f.focus(false);
  f.clock.advance();
  const action = f.session.call("desktop_invoke", { windowId: "company", elementId: 1 });
  const refusal = assert.rejects(action, { code: "confirmation-cancelled" });
  const pending = await until(() => f.interaction.actions.list()[0]);
  await f.message({ event });
  assert.equal(f.interaction.sessions().length, 1);
  f.interaction.decideAction(pending.id, false);
  await refusal;
  await f.message({ event });
  await until(f.stopped);
  assert.equal(f.child.exitCode, 0);
  assert.equal(f.audit.find(event => event.type === "device-control.session-stop")?.details.outcome, "user-input");
});

for (const event of [{ type: "overlay-stop" }, { type: "session-locked" }, { type: "target-closed", windowId: "company" }] as const) {
  test(`desktop stop event ${event.type} closes the helper`, async t => {
    const f = await fixture(t);
    await f.snapshot();
    if (event.type === "target-closed") {
      await f.message({ event: { ...event, windowId: "different-window" } });
      assert.equal(f.interaction.sessions().length, 1);
    }
    await f.message({ event });
    await until(f.stopped);
    assert.equal(f.child.exitCode, 0);
    assert.equal(f.audit.find(entry => entry.type === "device-control.session-stop")?.details.outcome, event.type);
  });
}

for (const reason of ["idle", "absolute", "action-limit", "policy-changed", "app-quit", "stopped-by-admin"] as const) {
  test(`desktop ${reason} stops the session and closes the helper`, async t => {
    const f = await fixture(t);
    await f.session.call("desktop_list_windows", {});
    if (reason === "idle") f.clock.advance(DESKTOP_SESSION_IDLE_MS);
    if (reason === "absolute") {
      for (let elapsed = DESKTOP_SESSION_IDLE_MS - 1; elapsed < DESKTOP_SESSION_ABSOLUTE_MS; elapsed += DESKTOP_SESSION_IDLE_MS - 1) {
        f.clock.advance(DESKTOP_SESSION_IDLE_MS - 1);
        await f.session.call("desktop_list_windows", {});
      }
      f.clock.advance(DESKTOP_SESSION_ABSOLUTE_MS % (DESKTOP_SESSION_IDLE_MS - 1));
    }
    if (reason === "action-limit") {
      await assert.rejects(f.session.call("desktop_list_windows", {}), { code: "rate-limit" });
      for (let count = 1; count < DESKTOP_SESSION_ACTION_LIMIT; count++) {
        f.clock.advance();
        await f.session.call("desktop_list_windows", {});
      }
      f.clock.advance();
      await assert.rejects(f.session.call("desktop_list_windows", {}), { code: reason });
    }
    if (reason === "policy-changed") {
      f.invalidate();
      await assert.rejects(f.session.call("desktop_list_windows", {}), { code: reason });
    }
    if (reason === "app-quit") await f.interaction.stopCurrent("app-quit");
    if (reason === "stopped-by-admin") await f.interaction.stop(f.session.id);
    await until(f.stopped);
    assert.equal(f.child.exitCode, 0);
    assert.equal(f.audit.find(entry => entry.type === "device-control.session-stop")?.details.outcome, reason);
  });
}

test("a policy change closes the helper and cancels an open confirmation", async t => {
  const f = await fixture(t);
  await f.snapshot();
  f.clock.advance();
  const refused = assert.rejects(f.session.call("desktop_invoke", { windowId: "company", elementId: 1 }), { code: "session-ended" });
  await until(() => f.interaction.actions.list()[0]);
  f.blockByPolicy();
  f.clock.advance();
  await refused;
  await until(f.stopped);
  assert.deepEqual(f.interaction.actions.list(), []);
  assert.ok(!f.sent.some(call => call.name === "desktop_invoke"));
  assert.equal(f.audit.find(entry => entry.type === "device-control.session-stop")?.details.outcome, "policy-changed");
});

test("action confirmation IPC rejects malformed ids, decisions and phrases", () => {
  assert.throws(() => deviceControlIpcId("request"));
  assert.throws(() => deviceControlIpcDecision("accept", "confirm", "cancel"));
  for (const phrase of [{ text: "OPEN SETUP.MSI" }, null, "line\nfeed", "a".repeat(4097)]) {
    assert.throws(() => deviceControlIpcPhrase(phrase));
  }
  assert.equal(deviceControlIpcPhrase(undefined), undefined);
  assert.equal(deviceControlIpcPhrase("OPEN SETUP.MSI"), "OPEN SETUP.MSI");
});

test("hosted capture policy preserves local reads and rejects undisclosed destinations", () => {
  const policy = { windowsMcp: { hostedCaptures: "off" as const } };
  assert.equal(permitsDesktopCapture(hostedProvider, policy), false);
  assert.equal(permitsDesktopCapture(hostedProvider, undefined), true);
  assert.equal(permitsDesktopCapture({ ...hostedProvider, destination: undefined }, undefined), false);
  assert.equal(permitsDesktopCapture({ kind: "local", name: "Local model" }, policy), true);
  const tool = desktopToolDefinitions("read", true).find(tool => tool.name === "mcp__windows__desktop_capture");
  assert.deepEqual(Object.keys(tool?.inputSchema.properties ?? {}), ["windowId", "outline", "x", "y", "width", "height"]);
});

for (const decision of ["send", "skip", "expiry"] as const) {
  test(`desktop capture consent handles ${decision}, stale decisions and private audit`, async t => {
    const f = await fixture(t, "read");
    const images: LlmImage[] = [];
    const result = f.session.call("desktop_capture", { windowId: "company" }, undefined, image => images.push(image));
    const guarded = result.catch(() => undefined);
    const approval = await until(() => f.interaction.approvals.list()[0]);
    f.interaction.approvals.decide(approval.id, true);
    const consent = await until(() => f.interaction.captures.list()[0]);
    assert.deepEqual(consent.provider, hostedProvider);
    assert.deepEqual(images, []);
    const capture = await until(() => f.sent.find(call => call.name === "desktop_capture"));
    assert.deepEqual(capture.args, { windowId: "company" });
    assert.throws(() => f.interaction.captures.decide(approval.id, true), /capture request expired/);
    await f.message({ event: { type: "real-input", device: "mouse" } });
    assert.equal(f.stopped(), undefined);
    if (decision === "expiry") f.clock.advance(DEVICE_CONTROL_DECISION_MS);
    else f.interaction.captures.decide(consent.id, deviceControlIpcDecision(decision, "send", "skip"));
    await guarded;
    assert.deepEqual(await result, { content: {
      send: "Capture of Company Portal attached.",
      skip: "The admin did not share this capture. Continue without it or ask the admin.",
      expiry: "The capture request expired. Ask the admin before trying again.",
    }[decision] });
    const base64 = consent.screenshot.slice("data:image/png;base64,".length);
    assert.deepEqual(images, decision === "send" ? [{ mimeType: "image/png", base64 }] : []);
    assert.throws(() => f.interaction.captures.decide(consent.id, true), /capture request expired/);
    const audit = f.audit.filter(entry => entry.type === "device-control.capture-consent");
    assert.deepEqual(audit.map(entry => entry.details?.outcome), ["requested", { send: "send", skip: "skip", expiry: "timeout" }[decision]]);
    const folder = join(f.appDataDir, "device-control", "screenshots", "1970-01-01");
    const files = await readdir(folder);
    assert.equal(files.length, 1);
    const saved = await readFile(join(folder, files[0]!));
    assert.deepEqual(saved, Buffer.from(base64, "base64"));
    for (const entry of audit) {
      assert.equal(entry.details?.screenshotSha256, createHash("sha256").update(saved).digest("hex"));
      assert.equal(entry.details?.provider, hostedProvider.name);
      assert.equal(entry.details?.destination, hostedProvider.destination);
    }
    assert.equal(JSON.stringify(f.audit).includes(base64), false);
  });
}

test("local captures need only Allow and respect both capture limits", async t => {
  const f = await fixture(t, "read", { kind: "local", name: "Fixture local model" });
  await f.snapshot();
  const images: LlmImage[] = [];
  const capture = () => f.session.call("desktop_capture", { windowId: "company" }, undefined, image => images.push(image));
  f.clock.advance();
  await assert.rejects(f.session.call("desktop_capture", { windowId: "company", outline: 2 }, undefined, () => undefined), { code: "stale-snapshot" });
  f.clock.advance();
  await capture();
  f.clock.advance(1000);
  await assert.rejects(capture(), /every 10 seconds/);
  for (let index = 1; index < 20; index++) {
    f.clock.advance(10_000);
    await capture();
  }
  f.clock.advance(10_000);
  await assert.rejects(capture(), /reached 20 window captures/);
  assert.equal(images.length, 20);
  assert.deepEqual(f.interaction.captures.list(), []);
});

test("capture decision IPC rejects invalid IDs and decisions", () => {
  assert.throws(() => deviceControlIpcId("other"), /request is invalid/);
  assert.throws(() => deviceControlIpcDecision("allow", "send", "skip"), /Choose one of the actions/);
});


test("macOS eligibility checks its version, install, helper, policy and release verification", () => {
  const input = {
    installed: true, enabled: true, platform: "darwin", macosVersion: "14.1",
    helperExists: true, pilot: false, verified: ["macos"],
  } as const;
  assert.equal(eligibleDesktopMode(input), "write");
  for (const override of [
    { installed: false }, { enabled: false }, { platform: "linux" }, { helperExists: false },
    { macosVersion: "13.6" }, { verified: ["windows"] }, { verified: undefined },
    { policy: { macosMcp: { desktop: "off" } } },
  ] as const) assert.equal(eligibleDesktopMode({ ...input, ...override }), undefined);
  assert.equal(eligibleDesktopMode({ ...input, verified: [], capture: true }), "write");
  assert.equal(eligibleDesktopMode({ ...input, verified: [], capture: true, macosVersion: "13.6" }), undefined);
  assert.equal(eligibleDesktopMode({ ...input, policy: { macosMcp: { desktop: "read" } } }), "read");
  assert.deepEqual(desktopToolDefinitions("read", true, "macos").map(tool => tool.name), [
    "mcp__macos__desktop_list_windows", "mcp__macos__desktop_list_displays", "mcp__macos__desktop_capture", "mcp__macos__desktop_snapshot",
    "mcp__macos__desktop_find", "mcp__macos__desktop_wait", "mcp__macos__desktop_read",
    "mcp__macos__desktop_read_table", "mcp__macos__desktop_list_apps",
    "mcp__macos__desktop_list_processes", "mcp__macos__desktop_batch", "mcp__macos__desktop_file_dialog",
  ]);
  assert.equal(permitsDesktopCapture(hostedProvider, { macosMcp: { hostedCaptures: "off" } }, "macos"), false);
  assert.equal(permitsDesktopCapture(hostedProvider, { windowsMcp: { hostedCaptures: "off" } }, "macos"), true);
});

test("Finder requires a phrase for installers and refuses scripts, aliases and symlinks", () => {
  const target = { kind: "app", name: "Finder", image: "com.apple.finder" } as const;
  const item: DesktopElement = {
    id: 1, name: "Setup", role: "list-item", states: { enabled: true, focused: true }, secure: false,
    bounds: { left: 0, top: 0, right: 25, bottom: 25 }, fileKind: "file",
  };
  for (const ext of ["app", "pkg", "mpkg", "dmg"]) {
    assert.equal(desktopActionPhrase(target, { ...item, fileName: `Setup.${ext}` }, "Enter", "macos"), `OPEN SETUP.${ext.toUpperCase()}`);
  }
  assert.throws(() => desktopActionPhrase(target, { ...item, fileName: "Setup.command" }, undefined, "macos"), { code: "script-blocked" });
  for (const fileKind of ["shortcut", "alias", "symlink"] as const) {
    assert.throws(() => desktopActionPhrase(target, { ...item, fileKind, fileName: "Setup.pkg" }, undefined, "macos"), { code: "shortcut-blocked" });
  }
});

test("Finder blocks Delete and Backspace before Allow, and re-matches file names after confirmation", async t => {
  const f = await fixture(t, "write", hostedProvider, "macos");
  for (const key of ["Delete", "Backspace"]) {
    await assert.rejects(f.session.call("desktop_key", { windowId: "explorer", key }), { code: "not-allowed" });
    assert.equal(f.interaction.approvals.list().length, 0);
    assert.equal(f.interaction.actions.list().length, 0);
    f.clock.advance();
  }
  await f.message({ scenario: {
    name: "Setup", file: { fileName: "Setup.pkg", fileKind: "file", itemType: "executable" }, renameAfter: 3,
  } });
  await f.snapshot("explorer");
  f.clock.advance();
  const result = f.session.call("desktop_key", { windowId: "explorer", key: "Enter" });
  const denied = assert.rejects(result, { code: "window-changed" });
  const action = await until(() => f.interaction.actions.list()[0]);
  assert.equal(action.typedPhrase, "OPEN SETUP.PKG");
  assert.equal(action.fileName, "Setup.pkg");
  assert.equal(action.fileType, "executable");
  f.interaction.decideAction(action.id, true, action.typedPhrase);
  await denied;
  assert.ok(f.sent.every(event => event.name !== "desktop_key"));
});

test("macOS permission notices are audited, survive Stop and clear after a successful recheck", async t => {
  const f = await fixture(t, "write", hostedProvider, "macos");
  assert.deepEqual(f.helper.initialPermissions, { accessibility: "granted", screenRecording: "granted" });
  await f.message({ scenario: { permissions: { accessibility: "denied", screenRecording: "denied" } } });
  await assert.rejects(f.session.call("desktop_list_apps", {}), {
    code: "accessibility-denied",
    message: "macOS MCP needs the Accessibility permission. The admin can turn it on from the notice in Chat. Ask the admin before trying again.",
  });
  const notice = f.interaction.permissionNotices()[0];
  assert.ok(notice);
  assert.equal(notice.kind, "permissions");
  assert.equal(notice.conversationId, "fixture-chat");
  assert.equal(f.interaction.actions.list().length, 0);
  assert.ok(f.audit.some(event => event.type === "device-control.permission-notice" && event.details?.outcome === "denied"));
  assert.equal(f.sent.some(event => event.name === "desktop_list_apps"), false);
  const rechecks: string[] = [];
  const audit = (result: { outcome: string }) => rechecks.push(result.outcome);
  await assert.rejects(f.interaction.recheckPermissions(notice.id, () => f.helper.recheckPermissions(), audit), { code: "permission-denied" });
  const permissions = { accessibility: "granted", screenRecording: "denied" } as const;
  await f.message({ scenario: { permissions } });
  const status = await f.helper.recheckPermissions();
  await f.message({ event: { type: "real-input", device: "keyboard" } });
  await until(f.stopped);
  assert.equal(f.interaction.permissionNotices().length, 1);
  await f.interaction.recheckPermissions(notice.id, async () => status, audit);
  assert.deepEqual(rechecks, ["denied", "granted"]);
  assert.deepEqual(f.interaction.permissionNotices(), []);
});

test("macOS action review works without Screen Recording and explicit capture shows a notice", async t => {
  const provider = { name: "Local model", kind: "local" } as const;
  const f = await fixture(t, "write", provider, "macos");
  await f.message({ scenario: { permissions: { accessibility: "granted", screenRecording: "denied" } } });
  await f.snapshot();
  f.clock.advance();
  const action = f.session.call("desktop_invoke", { windowId: "company", elementId: 1 });
  void action.catch(() => undefined);
  const pending = await until(() => f.interaction.actions.list()[0]);
  assert.equal(pending.target.image, "com.example.SampleNotes");
  assert.equal(pending.noCaptureReason, "screen-recording-denied");
  assert.equal(pending.screenshot, undefined);
  assert.deepEqual(f.interaction.permissionNotices(), []);
  f.interaction.decideAction(pending.id, true);
  assert.deepEqual(await action, { ok: true });
  assert.equal(f.sent.some(event => event.name === "desktop_capture"), false);
  f.clock.advance();
  await assert.rejects(f.session.call("desktop_capture", { windowId: "company" }, undefined, () => assert.fail()), {
    code: "screen-recording-denied",
  });
  assert.equal(f.interaction.permissionNotices()[0]?.permissions.screenRecording, "denied");
});

test("permission settings use fixed URLs and prompt for Accessibility once on click", async () => {
  const prompts: boolean[] = [];
  const urls: string[] = [];
  const settings = deviceControlPermissionSettings("darwin", prompt => {
    prompts.push(prompt);
    return false;
  }, async url => { urls.push(url); });
  assert.deepEqual(prompts, []);
  for (const invalid of [null, [], { permission: "accessibility" }, "https://example.test", "accessibility "]) {
    await assert.rejects(settings(invalid), /Choose a permission/);
  }
  await settings("screen-recording");
  assert.deepEqual(prompts, []);
  await settings("accessibility");
  await settings("accessibility");
  assert.deepEqual(prompts, [true]);
  assert.deepEqual(urls, [
    "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
  ]);
});

test("permission IPC requires the main frame, exact arity, and a notice UUID", () => {
  const mainFrame = {} as Electron.WebFrameMain;
  const sender = { mainFrame } as Electron.WebContents;
  const mainEvent = { sender, senderFrame: mainFrame };
  assert.doesNotThrow(() => validateDeviceControlIpc(mainEvent, sender, 0, 0));
  assert.doesNotThrow(() => validateDeviceControlIpc(mainEvent, sender, 1, 1));
  assert.throws(() => validateDeviceControlIpc(mainEvent, sender, 1, 0), /invalid/);
  assert.throws(() => validateDeviceControlIpc(mainEvent, sender, 0, 1), /invalid/);
  assert.throws(() => validateDeviceControlIpc(mainEvent, sender, 2, 1), /invalid/);
  assert.throws(() => validateDeviceControlIpc({ ...mainEvent, senderFrame: {} as Electron.WebFrameMain }, sender, 1, 1), /main window/);
  assert.throws(() => validateDeviceControlIpc(mainEvent, { mainFrame } as Electron.WebContents, 1, 1), /main window/);
  assert.throws(() => deviceControlIpcId({ id: "mac-permissions" }), /invalid/);
});

test("gateway discovery and window capture require local approval and audit the paired client", async t => {
  const origin = { kind: "gateway", clientId: "client_sample", clientName: "Sample Client" } as const;
  const provider = { name: origin.clientName, kind: "hosted", destination: "Sample Client (paired client)" } as const;
  const f = await fixture(t, "read", provider, "windows", origin);
  const discovery = f.session.call("desktop_list_windows", {});
  const allowDiscovery = await until(() => f.interaction.approvals.list()[0]);
  assert.deepEqual(allowDiscovery.origin, origin);
  assert.equal(allowDiscovery.conversationId, undefined);
  assert.equal(f.sent.some(event => event.name === "desktop_list_windows"), false);
  f.interaction.approvals.decide(allowDiscovery.id, true);
  await discovery;
  f.clock.advance();

  const images: LlmImage[] = [];
  const capture = () => f.session.call("desktop_capture", { windowId: "company" }, undefined, image => images.push(image));
  const pending = capture();
  const allowWindow = await until(() => f.interaction.approvals.list()[0]);
  f.interaction.approvals.decide(allowWindow.id, true);
  const consent = await until(() => f.interaction.captures.list()[0]);
  assert.deepEqual(consent.origin, origin);
  assert.deepEqual(consent.provider, provider);
  assert.equal(images.length, 0);
  f.interaction.captures.decide(consent.id, true);
  await pending;
  assert.equal(images[0]?.mimeType, "image/png");
  const base64 = images[0]?.base64;
  assert.ok(base64);
  await f.session.stop("stopped-by-admin");
  for (const event of f.audit) {
    assert.equal(event.source, "gateway");
    assert.equal(event.details.clientId, origin.clientId);
    assert.equal(event.details.clientName, origin.clientName);
  }
  assert.ok(f.audit.some(event => event.type === "device-control.capture-consent" && event.details.outcome === "send"));
  assert.ok(f.audit.some(event => event.type === "device-control.session-start"));
  assert.ok(f.audit.some(event => event.type === "device-control.session-stop"));
  assert.ok(!JSON.stringify(f.audit).includes(base64));
});

for (const [scenario, phrase] of [
  [{ role: "edit", name: "Device name", extra: [{ role: "button", name: "Delete", states: { enabled: true, default: true } }] }, "DELETE"],
  [{ name: "Yes", title: "Delete 47 devices?" }, "DELETE YES"],
  [{ name: "Yes", extra: [{ name: "This will permanently delete the file." }] }, "PERMANENTLY DELETE YES"],
  [{ name: "Permanently remove this item" }, "PERMANENTLY REMOVE THIS ITEM"],
  [{ name: "続行", extra: [{ value: "保存しますか" }] }, "CONFIRM 続行"],
] as const) {
  test(`desktop review requires ${phrase}`, async t => {
    const f = await fixture(t);
    await f.message({ scenario });
    await f.snapshot();
    f.clock.advance();
    const result = "role" in scenario
      ? f.session.call("desktop_key", { windowId: "company", key: "Enter" })
      : f.session.call("desktop_invoke", { windowId: "company", elementId: 1 });
    const action = await until(() => f.interaction.actions.list()[0]);
    assert.equal(action.typedPhrase, phrase);
    f.interaction.decideAction(action.id, true, phrase);
    assert.deepEqual(await result, { ok: true });
  });
}

test("Explorer non-item invocation needs a navigation control", async t => {
  const f = await fixture(t);
  await f.message({ scenario: { role: "button", name: "New" } });
  await f.snapshot("explorer");
  f.clock.advance();
  await assert.rejects(f.session.call("desktop_invoke", { windowId: "explorer", elementId: 1 }), {
    code: "not-allowed", message: "Open files in File Explorer yourself, or ask Chat to select a single file.",
  });
  assert.equal(f.interaction.actions.list().length, 0);
  await f.message({ scenario: { role: "button", name: "Back", file: { explorerNavigation: true } } });
  await f.snapshot("explorer", false);
  f.clock.advance();
  const result = f.session.call("desktop_invoke", { windowId: "explorer", elementId: 3 });
  const action = await until(() => f.interaction.actions.list()[0]);
  assert.equal(action.requiresTypedPhrase, false);
  f.interaction.decideAction(action.id, true);
  assert.deepEqual(await result, { ok: true });
});

for (const platform of ["windows", "macos"] as const) {
  test(`${platform} stateful navigation keys require review and wheel fallback is refused`, async t => {
    const f = await fixture(t, "write", hostedProvider, platform);
    await f.message({ scenario: { role: "slider" } });
    await f.snapshot();
    f.clock.advance();
    await assert.rejects(f.session.call("desktop_scroll", { windowId: "company", elementId: 1, direction: "up" }), { code: "not-allowed" });
    f.clock.advance();
    const result = f.session.call("desktop_key", { windowId: "company", key: "Right" });
    const action = await until(() => f.interaction.actions.list()[0]);
    assert.equal(action.key, "Right");
    assert.equal(f.sent.some(call => call.name === "desktop_key"), false);
    f.interaction.decideAction(action.id, true, action.typedPhrase);
    assert.deepEqual(await result, { ok: true });
    const sent = await until(() => f.sent.find(call => call.name === "desktop_key"));
    assert.equal(sent.args?.confirmedElementId, 3);

    await f.message({ scenario: { role: "edit" } });
    f.clock.advance();
    assert.deepEqual(await f.session.call("desktop_key", { windowId: "company", key: "Right" }), { ok: true });
    assert.equal(f.interaction.actions.list().length, 0);
  });

  test(`${platform} refuses capture and prevents review images from a truncated snapshot`, async t => {
    const f = await fixture(t, "write", hostedProvider, platform);
    await f.message({ scenario: { truncated: true } });
    await f.snapshot();
    f.clock.advance();
    await assert.rejects(f.session.call("desktop_capture", { windowId: "company" }, undefined, () => assert.fail()), { code: "capture-truncated" });
    await f.snapshot("company", false);
    f.clock.advance();
    await assert.rejects(f.session.call("desktop_invoke", { windowId: "company", elementId: 3 }), { code: "capture-truncated" });
    assert.equal(f.sent.some(call => call.name === "desktop_capture"), false);
  });

  test(`${platform} refuses a capture when the accessibility snapshot contains a secure field`, async t => {
    const f = await fixture(t, "write", hostedProvider, platform);
    await f.message({ scenario: { extra: [{ role: "edit", secure: true }] } });
    await f.snapshot();
    f.clock.advance();
    await assert.rejects(f.session.call("desktop_capture", { windowId: "company" }, undefined, () => assert.fail()), { code: "secure-capture" });
    assert.equal(f.sent.some(call => call.name === "desktop_capture"), false);
  });

  test(`${platform} rejects an item path change after confirmation and keeps paths private`, async t => {
    const f = await fixture(t, "write", hostedProvider, platform);
    await f.message({ scenario: { file: { fileName: "Setup.pdf", fileKind: "file", itemPath: "first/Setup.pdf" }, pathChangesAfter: 3 } });
    const snapshot = await f.snapshot("explorer");
    assert.doesNotMatch(JSON.stringify(snapshot), /first\/Setup/);
    f.clock.advance();
    const result = f.session.call("desktop_invoke", { windowId: "explorer", elementId: 1 });
    const refused = assert.rejects(result, { code: "window-changed" });
    const action = await until(() => f.interaction.actions.list()[0]);
    assert.equal(action.requiresTypedPhrase, false);
    assert.doesNotMatch(JSON.stringify(action), /first\/Setup/);
    f.interaction.decideAction(action.id, true);
    await refused;
    assert.equal(f.sent.some(call => call.name === "desktop_invoke"), false);
  });
}

test("Start-menu entries carrying arguments are refused before approval", async t => {
  const f = await fixture(t);
  await f.message({ scenario: { shortcutArguments: true } });
  await assert.rejects(f.session.call("desktop_launch", { appId: "company-app" }), {
    code: "shortcut-arguments", message: "This Start entry passes extra options. Start it yourself.",
  });
  assert.equal(f.interaction.approvals.list().length, 0);
  assert.equal(f.sent.some(call => call.name === "desktop_launch"), false);
});

test("paired client Enter uses the same default-button confirmation", async t => {
  const origin = { kind: "gateway", clientId: "client_sample", clientName: "Sample Client" } as const;
  const f = await fixture(t, "write", hostedProvider, "windows", origin);
  await f.message({ scenario: { role: "edit", extra: [
    { role: "button", name: "Delete", states: { enabled: true, default: true } },
  ] } });
  await f.snapshot();
  f.clock.advance();
  const result = f.session.call("desktop_key", { windowId: "company", key: "Enter" });
  const action = await until(() => f.interaction.actions.list()[0]);
  assert.deepEqual(action.origin, origin);
  assert.equal(action.typedPhrase, "DELETE");
  f.interaction.decideAction(action.id, true, "DELETE");
  assert.deepEqual(await result, { ok: true });
});
