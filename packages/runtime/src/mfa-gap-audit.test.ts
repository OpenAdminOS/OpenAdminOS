import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RunLlmApi } from "@openadminos/agent-sdk";
import { createGraphAdapter, createQueuedRun, executeRun, findRegistryAgentById, toInstalledAgent } from "./index.js";

const listing = findRegistryAgentById("mfa-gap-audit");
assert.ok(listing, "The MFA gap audit manifest must load through the registry");
const agent = toInstalledAgent(listing, new Date());
const registrations = "/beta/reports/authenticationMethods/userRegistrationDetails";
const policies = "/beta/identity/conditionalAccess/policies";

function page(value: unknown[], next?: string) {
  return Response.json({ value, ...(next ? { "@odata.nextLink": `https://graph.microsoft.com${next}` } : {}) });
}

async function runAudit(...responses: Response[]) {
  const requests: { path: string; query: Record<string, string> }[] = [];
  const prompts: string[] = [];
  const llm: RunLlmApi = {
    available: true,
    async complete() { throw new Error("Agent runs use the streaming boundary."); },
    async *stream({ system, prompt }) {
      prompts.push(`${system}\n${prompt}`);
      yield { model: "test", delta: "Audit summary", accumulated: "Audit summary", done: true };
    },
  };
  const run = await executeRun({
    run: createQueuedRun({ agent, providerId: "ollama" }),
    agent, providerId: "ollama", llm,
    createGraph: () => createGraphAdapter({
      tokenProvider: async () => "test",
      maxRetries: 0,
      async fetchImpl(input, init) {
        assert.equal(init?.method, "GET");
        const url = new URL(String(input));
        requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams) });
        const response = responses.shift();
        assert.ok(response, "Unexpected Graph request");
        return response;
      },
    }),
    onProgress() {},
  });
  return { run, requests, prompts, data: run.result as Record<string, unknown[]> };
}

describe("MFA gap audit", () => {
  it("reads only the required fields, follows report pages and keeps identities out of the model prompt", async () => {
    assert.equal(agent.mode, "read");
    assert.equal(agent.requiresEntraTier, "p1");
    assert.deepEqual(listing.services, ["entra"]);
    assert.deepEqual([...agent.scopes].sort(), ["AuditLog.Read.All", "Policy.Read.All"]);
    const guest = {
      id: "object-guest", userType: "guest", isAdmin: false,
      isMfaRegistered: false, isMfaCapable: false, lastUpdatedDateTime: "2026-09-10T00:00:00Z",
    };
    const member = { ...guest, id: "object-member", userType: "member" };
    const admin = { ...member, id: "object-admin", isAdmin: true, isMfaRegistered: true };
    const unknown = { ...guest, id: "object-unknown", isMfaRegistered: null };
    const { run, requests, prompts, data } = await runAudit(
      page([{ isMfaCapable: true }, { isMfaCapable: false }], `${registrations}?$skiptoken=overview`),
      page([{ isMfaCapable: false }, { isMfaCapable: false }, { isMfaCapable: false }, { isMfaCapable: null }]),
      page([guest, unknown], `${registrations}?$skiptoken=gaps`),
      page([admin, member]),
      page([{
        state: "enabledForReportingButNotEnforced",
        grantControls: { operator: "OR", builtInControls: ["compliantDevice", "mfa"] },
      }]),
      page([{ id: "policy-id", state: "enabledForReportingButNotEnforced" }]),
    );
    assert.equal(run.status, "completed", run.error);
    assert.deepEqual(requests, [
      { path: registrations, query: { $select: "isMfaCapable", $top: "999" } },
      { path: registrations, query: { $skiptoken: "overview" } },
      { path: registrations, query: {
        $filter: "isMfaCapable eq false", $top: "999",
        $select: "id,userType,isAdmin,isMfaRegistered,isMfaCapable,lastUpdatedDateTime",
      } },
      { path: registrations, query: { $skiptoken: "gaps" } },
      { path: policies, query: { $select: "state,grantControls" } },
      { path: policies, query: { $select: "id,state", $filter: "grantControls/builtInControls/any(c:c eq 'mfa')" } },
    ]);
    assert.deepEqual(data.overview, [{ reported: 6, capable: 1, notCapable: 4, capabilityUnknown: 1 }]);
    assert.deepEqual(data.gapBreakdown, [{ notRegistered: 2, registeredButNotCapable: 1, registrationUnknown: 1, admins: 1, guests: 2 }]);
    assert.deepEqual(data.usersWithoutUsableMfa, [admin, guest, unknown, member]);
    assert.deepEqual(data.policyOverview, [{
      policies: 1, enabled: 0, reportOnly: 1, disabled: 0,
      mfaStrengthsAllStates: 0, alternativeGrantsAllStates: 1,
    }]);
    assert.deepEqual(data.policiesWithBuiltInMfa, [{ enabled: 0, reportOnly: 1, disabled: 0 }]);
    assert.deepEqual(data.mfaGrantPolicies, [{ id: "policy-id", state: "enabledForReportingButNotEnforced" }]);
    assert.equal(prompts.length, 1);
    assert.doesNotMatch(prompts[0], /object-|policy-id|compliantDevice/);
    assert.match(prompts[0], /Policies accepting alternative grants across all states 1/);
    assert.match(run.summary ?? "", /Policies listing MFA as a built-in grant\*\* · 0 enabled · 1 report-only · 0 disabled/);
    assert.match(run.summary ?? "", /Audit summary/);
  });

  it("counts MFA strengths across states without exposing custom strength descriptions", async () => {
    const { run, data, prompts } = await runAudit(page([{ isMfaCapable: true }]), page([]), page([
      { state: "enabled", grantControls: { operator: "OR", builtInControls: ["compliantDevice"] } },
      { displayName: "Pilot", state: "disabled", grantControls: { authenticationStrength: { displayName: "private-label", requirementsSatisfied: "mfa" } } },
    ]), page([]));
    assert.equal(run.status, "completed", run.error);
    assert.deepEqual(data.policyOverview, [{
      policies: 2, enabled: 1, reportOnly: 0, disabled: 1,
      mfaStrengthsAllStates: 1, alternativeGrantsAllStates: 0,
    }]);
    assert.deepEqual(data.policiesWithBuiltInMfa, [{ enabled: 0, reportOnly: 0, disabled: 0 }]);
    assert.deepEqual(data.usersWithoutUsableMfa, []);
    assert.doesNotMatch(JSON.stringify([data, prompts]), /private-label/);
  });

  it("preserves zero counts and empty tables when Graph returns no records", async () => {
    const { run, data } = await runAudit(page([]), page([]), page([]), page([]));
    assert.equal(run.status, "completed", run.error);
    assert.deepEqual(data.overview, [{ reported: 0, capable: 0, notCapable: 0, capabilityUnknown: 0 }]);
    assert.deepEqual(data.gapBreakdown, [{ notRegistered: 0, registeredButNotCapable: 0, registrationUnknown: 0, admins: 0, guests: 0 }]);
    assert.deepEqual(data.usersWithoutUsableMfa, []);
    assert.deepEqual(data.mfaGrantPolicies, []);
  });

  it("keeps all matching policy IDs in the report while the model only receives counts", async () => {
    const matches = Array.from({ length: 150 }, (_, i) => ({ id: `policy-${i}`, state: "enabled" }));
    const grants = matches.map(({ state }) => ({ state, grantControls: { builtInControls: ["mfa"] } }));
    const { run, data, prompts } = await runAudit(page([]), page([]), page(grants), page(matches));
    assert.equal(run.status, "completed", run.error);
    assert.deepEqual(data.mfaGrantPolicies, matches);
    assert.match(prompts[0], /Enabled policies listing MFA as a built-in grant 150/);
    assert.doesNotMatch(prompts[0], /policy-\d|grantControls/);
  });

  it("fails on denied policy access even if the registration report has no gaps", async () => {
    const denied = Response.json({ error: { code: "Forbidden" } }, { status: 403 });
    const { run, prompts } = await runAudit(page([{ isMfaCapable: true }]), page([]), denied);
    assert.equal(run.status, "failed");
    assert.equal(run.accessDenial?.source, "microsoft-graph");
    assert.equal(run.result, undefined);
    assert.equal(prompts.length, 0);
  });
});
