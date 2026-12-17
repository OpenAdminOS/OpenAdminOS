import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import type { CdpEvent, CdpTransport } from "./cdp/transport.js";
import { PORTAL_IDS, type PortalId } from "./portals.js";
import { checkTenant } from "./tenant-check.js";
import { WriteGate, type PortalProposal, type WriteDecision } from "./write-gate.js";

interface ReplayCase {
  name: string;
  event: CdpEvent;
  verdict: "pass" | "hold" | "fail" | "fail-session";
  audit?: string;
  refusal?: string;
  signInActive?: boolean;
  postDataBytes?: number;
}

const directory = new URL("./fixtures/portal-traffic/", import.meta.url);
const organization = {
  id: "sample",
  tenantId: "00000000-0000-4000-8000-000000000001",
  verifiedDomains: ["example.invalid"],
};

test("portal traffic fixtures cover every supported portal", async () => {
  const fixtures = (await readdir(directory)).filter((file) => file.endsWith(".json"));
  assert.deepEqual(fixtures.sort(), [...PORTAL_IDS, "edge-cases"].map((id) => id + ".json").sort());
});

async function replay(file: string, portal: PortalId) {
  const cases: ReplayCase[] = JSON.parse(await readFile(new URL(file + ".json", directory), "utf8"));
  assert.ok(cases.length > 0);
  const calls: { method: string; params: Record<string, unknown>; sessionId?: string }[] = [];
  const transport: CdpTransport = {
    async send<T>(method: string, params = {}, sessionId?: string): Promise<T> {
      calls.push({ method, params, sessionId });
      return {} as T;
    },
    onEvent: () => assert.fail("This replay drives the gate directly"),
    close: async () => {},
  };
  const proposals: PortalProposal[] = [];
  const failures: (string | undefined)[] = [];
  const audit: string[] = [];
  let signingIn = false;
  const gate = new WriteGate({
    page: { transport, sessionId: "page" },
    clock: { now: () => 0, schedule: () => () => {} },
    runs: {
      async park(proposal) {
        proposals.push(proposal);
        return {
          runId: String(proposals.length),
          decision: new Promise<WriteDecision>(() => {}),
          finish: async () => {},
        };
      },
    },
    tenantId: organization.tenantId,
    deviceSessionId: "replay",
    mcpId: "windows",
    mode: "write",
    portal: () => portal,
    topFrameId: () => "top",
    signInActive: () => signingIn,
    observeTenant: (signals) => checkTenant(organization, signals) !== "mismatch",
    canWrite: () => true,
    stillMayWrite: async () => true,
    audit: async (outcome) => { audit.push(outcome); },
    gateFailed: (error) => { failures.push(error?.code); },
  });
  await gate.enable();
  try {
    for (const fixture of cases) {
      const { event, name, verdict, postDataBytes } = fixture;
      signingIn = fixture.signInActive ?? false;
      if (postDataBytes !== undefined) {
        // Pad valid JSON to the declared byte count without storing a large fixture.
        const request = event.params.request as { postData: string };
        assert.ok(postDataBytes > Buffer.byteLength(request.postData));
        request.postData += " ".repeat(postDataBytes - Buffer.byteLength(request.postData));
      }
      const offsets = [calls.length, proposals.length, failures.length, audit.length] as const;
      await gate.handle(event);
      const fetch = event.method === "Fetch.requestPaused";
      const requestId = event.params.requestId;
      const expectedCalls = [];
      if (fetch && verdict === "pass") {
        expectedCalls.push({ method: "Fetch.continueRequest", params: { requestId }, sessionId: event.sessionId });
      }
      if (fetch && verdict === "fail") {
        expectedCalls.push({
          method: "Fetch.failRequest", params: { requestId, errorReason: "BlockedByClient" }, sessionId: event.sessionId,
        });
      }
      assert.deepEqual(calls.slice(offsets[0]), expectedCalls, name);
      assert.equal(proposals.length - offsets[1], verdict === "hold" ? 1 : 0, name);
      assert.deepEqual(failures.slice(offsets[2]), verdict === "fail-session" ? [fixture.refusal] : [], name);
      assert.deepEqual(audit.slice(offsets[3]), verdict === "hold" ? ["held"] : fixture.audit ? [fixture.audit] : [], name);
    }
  } finally {
    await gate.stop();
  }
}

for (const portal of PORTAL_IDS) {
  test(`replays ${portal} portal traffic`, () => replay(portal, portal));
}
test("malformed requests and redirects fail closed where the gate cannot review them", () => replay("edge-cases", "intune"));
