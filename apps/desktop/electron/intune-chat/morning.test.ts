import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { providerCatalog, SERVICE_PARTS, type AgentSummary, type GraphRequestInput, type RunGraphApi, type RunRecord } from "@openadminos/agent-sdk";
import { createTestAppStateStore } from "../../tests/app-state-store-fixture.js";
import { dailyBriefPrompt, investigateNowPrompt, morningIntent } from "../../src/shared/daily-brief.js";
import { ChatStepRecorder } from "./chat-steps.js";
import { morningAnswer } from "./morning.js";
import { IntelligenceSqliteStore } from "./sqlite-store.js";
import type { IntuneChatToolContext } from "./tools.js";
import type { ChatPersistedState } from "./service.js";

const tenant = { id: "org-a", displayName: "Example", username: "test@example.invalid", homeAccountId: "home",
  addedAt: "2025-01-01T10:00:00Z", connectionId: "current", grantedScopes: SERVICE_PARTS.flatMap(p => p.scopes.map(s => "graph:" + s.name)) };
const agent: AgentSummary = { id: "guest", name: "Guest cleanup", slug: "stale-guest-cleanup", mode: "write",
  installedAt: tenant.addedAt, version: "1.0.0", description: "Test", author: { name: "Test" },
  requiresEntraTier: "p1", category: "compliance", tier: "agent",
  scopes: ["User.Read.All", "AuditLog.Read.All"], settings: { inactiveDays: 180 } };
const at = "2026-12-27T13:00:00Z";
const now = Date.parse("2026-12-28T10:00:00Z");
function fixture() {
  const calls: GraphRequestInput[] = [];
  const grants = new Set([...agent.scopes, "Policy.Read.All"]);
  const responses: Record<string, unknown> = {
    "/auditLogs/signIns": { value: [
      { id: "a", createdDateTime: at, status: { errorCode: 53000 } },
      { id: "b", createdDateTime: "2025-01-01", status: { errorCode: 53000 } },
      { id: "a", createdDateTime: at, status: { errorCode: 53000 } },
    ], "@odata.nextLink": "do-not-follow" },
    "/auditLogs/directoryAudits": { value: [{ id: "c", activityDateTime: at, result: "failure" }] },
    "/users": { value: ["2025-10-01T00:00:00Z", "2026-09-10T00:00:00Z", null, "invalid"].map((lastSignInDateTime, i) =>
      ({ id: "opaque-" + i, userType: "Guest", accountEnabled: true, signInActivity: { lastSignInDateTime } })) },
  };
  const graph: RunGraphApi = {
    listManagedDevices: async () => assert.fail(),
    retireManagedDevice: async () => assert.fail(),
    request: async input => {
      calls.push(input);
      if (!responses[input.path]) throw Error("Raw Graph error with private content");
      return responses[input.path];
    },
  };
  const state: ChatPersistedState = { activeTenantId: tenant.id, tenants: [tenant], activeProviderId: "ollama", installedAgents: [agent], runs: [] };
  const ctx = { tenantId: tenant.id, grantedScopes: grants,
    graphForScopes: async () => graph,
    getDriftTimeline: async () => ({ tenantId: tenant.id, historyTruncated: true, entries: [
      { capturedAt: at, resource: "conditionalAccessPolicies", changeKind: "modified", timestampOnly: false },
      { capturedAt: at, resource: "conditionalAccessPolicies", changeKind: "modified", timestampOnly: true },
    ] }),
  } as unknown as IntuneChatToolContext;
  return { calls, grants, ctx, state, graph, responses,
    ask: (current: () => Promise<void> = async () => {}) => morningAnswer("investigate", state, ctx, new ChatStepRecorder(), now, current) };
}

test("restricts the morning flow to the declared scope and never queues a change", async () => {
  assert.equal(morningIntent(dailyBriefPrompt), "local");
  assert.equal(morningIntent(investigateNowPrompt), "investigate");
  for (const q of ["What changed since yesterday in Finance?", "Investigate anything unusual last week", "Investigate anything unusual and disable all guests"]) {
    assert.equal(morningIntent(q), undefined);
  }
  const f = fixture();
  const result = await f.ask();
  assert.match(result.content, /At least 1 recorded configuration difference /);
  assert.match(result.content, /coverage is incomplete/i);
  assert.match(result.content, /1 failure in 1 usable event\./);
  assert.match(result.content, /Guest review · 1 of 4.*180 days.*2 had insufficient/);
  assert.doesNotMatch(JSON.stringify(result), /do-not-follow|opaque-/);
  assert.deepEqual(result.agentSuggestions.map(s => s.agentSlug), [agent.slug]);
  assert.deepEqual(f.calls.map(c => [c.method, c.path, c.query?.$top]), Object.keys(f.responses).map(path => ["GET", path, "50"]));
  assert.deepEqual(f.state.runs, []);
  f.state.runs = [{ id: "pending", agentSlug: agent.slug, tenantId: tenant.id, status: "awaiting-confirmation",
    briefSource: { mode: "write", connectionId: tenant.connectionId, homeAccountId: tenant.homeAccountId } } as RunRecord];
  const pending = await f.ask();
  assert.deepEqual(pending.agentSuggestions, []);
  assert.match(pending.content, /Needs review · run pending/);
});

test("only guest plans from the current desktop account and connection suppress cleanup suggestions", async () => {
  const f = fixture();
  const source = { mode: "write" as const, homeAccountId: tenant.homeAccountId, connectionId: tenant.connectionId };
  const pending: RunRecord = { id: "blocked", agentSlug: agent.slug, tenantId: tenant.id, status: "awaiting-confirmation",
    queuedAt: at, steps: [], logs: [], briefSource: source };
  f.state.runs = [
    { ...pending, id: "earlier", briefSource: { ...source, connectionId: "previous" } },
    { ...pending, id: "another-admin", status: "running", briefSource: { ...source, homeAccountId: "different" } },
    { ...pending, id: "another-app", status: "queued", briefSource: { ...source, clientId: "different" } },
    { ...pending, id: "unbound", briefSource: undefined },
    { ...pending, id: "remote", executedOn: { kind: "sandbox", model: "fixture", sandboxId: "s", organizationId: "org-a", name: "Lab" } },
  ];
  const result = await f.ask();
  assert.deepEqual(result.agentSuggestions.map(s => s.agentSlug), [agent.slug]);
  assert.doesNotMatch(result.content, /Guest cleanup is already active|Needs review · run/);
  f.state.runs.push({ ...pending, status: "running" });
  const active = await f.ask();
  assert.deepEqual(active.agentSuggestions, []);
  assert.match(active.content, /Guest cleanup is already active/);
});

test("finds two real changes beneath 50 newer timestamp-only rows in the local SQLite timeline", async t => {
  const dir = await mkdtemp(join(tmpdir(), "oa-morning-drift-"));
  const filePath = join(dir, "state.json");
  const f = fixture();
  f.state.installedAgents = [{ ...agent, mode: "read", slug: "tenant-change-audit" }];
  await writeFile(filePath, JSON.stringify({ ...f.state, installedAgents: [], retrievalAutoInstall: false,
    automaticNetworkRequestsEnabled: false }));
  const store = createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "", tokenStore: { read: async () => "", write: async () => {} },
    graphFactory: () => assert.fail("Local drift must not query Graph."),
    llmFactory: () => assert.fail("Local drift must not use a model."),
  });
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  await store.getAppState();
  const db = new IntelligenceSqliteStore(join(dir, "openadminos.db"));
  const resource = "conditionalAccessPolicies";
  const seed = (hour: number, changed: number, modifiedDateTime: string) => db.replaceGraphResources({
    tenantId: tenant.id, resource, label: "Conditional Access", scopeSet: ["Policy.Read.All"],
    refreshedAt: new Date(now - hour * 3_600_000).toISOString(),
    rows: Array.from({ length: 50 }, (_, index) => ({
      id: "policy-" + index, state: index < changed ? "enabled" : "disabled", modifiedDateTime,
    })),
  });
  try {
    seed(3, 0, at);
    seed(2, 2, at);
    seed(1, 2, "2026-12-28T09:00:00Z");
  } finally { db.close(); }
  const ask = () => morningAnswer("local", f.state, f.ctx, new ChatStepRecorder(), now, async () => {});
  f.ctx.getDriftTimeline = async input => {
    assert.equal(input.limit, 5_000);
    const history = await store.getDriftTimeline(input);
    assert.equal(history.entries.length, 53);
    assert.ok(history.entries.slice(0, 50).every(entry => entry.timestampOnly));
    return history;
  };
  const result = await ask();
  assert.match(result.content, /Changes · 2 recorded configuration differences \(conditionalAccessPolicies 2\)/);
  assert.deepEqual(result.agentSuggestions.map(s => s.agentSlug), ["tenant-change-audit"]);
  f.ctx.getDriftTimeline = input => store.getDriftTimeline({ ...input, limit: 50 });
  const truncated = await ask();
  assert.match(truncated.content, /change count is inconclusive/);
  assert.doesNotMatch(truncated.content, /0 recorded configuration differences/);
  assert.deepEqual(truncated.agentSuggestions, []);
  assert.equal(f.calls.length, 0);
});

test("only requests configuration history available on admission and never counts a baseline as a change", async () => {
  const f = fixture();
  f.state.installedAgents = [{ ...agent, mode: "read", slug: "tenant-change-audit" }];
  const ask = () => morningAnswer("local", f.state, f.ctx, new ChatStepRecorder(), now, async () => {});
  const requests: string[][] = [];
  f.ctx.getDriftTimeline = async input => {
    requests.push(input.resources ?? []);
    const baseline = { id: "s:baseline", snapshotId: "s", capturedAt: at, resource: "conditionalAccessPolicies" as const,
      resourceLabel: "Conditional Access", changeKind: "baseline" as const, fieldChangeCount: 0, timestampOnly: false, rowCount: 7 };
    return { tenantId: tenant.id, limit: 50, hasMore: false, entries: [baseline,
      { ...baseline, id: "other", resource: "deviceConfigurations", changeKind: "added" }] };
  };
  const result = await ask();
  assert.ok(requests[0]?.includes("conditionalAccessPolicies"));
  assert.ok(!requests[0]?.includes("deviceConfigurations"));
  assert.match(result.content, /0 recorded configuration differences/);
  assert.doesNotMatch(result.content, /deviceConfigurations/);
  assert.deepEqual(result.agentSuggestions, []);
  f.grants.clear();
  assert.match((await ask()).content, /Local change history unavailable/);
  assert.equal(requests.length, 1, "an empty resource list would request every resource");
  assert.equal(f.calls.length, 0);
});

test("does not suggest cleanup from ambiguous or invalid sign-in dates", async () => {
  const f = fixture();
  f.responses["/users"] = { value: ["2026-02-31T12:00:00Z", "2026-01-01T10:00:00", "2027-01-01T00:00:00Z"].map((lastSignInDateTime, i) =>
    ({ id: String(i), userType: "Guest", accountEnabled: true, signInActivity: { lastSignInDateTime } })) };
  const result = await f.ask();
  assert.match(result.content, /3 had insufficient evidence/);
  assert.deepEqual(result.agentSuggestions, []);
});

test("respects incomplete grants, transport failures, lost authority and cancellation", async () => {
  const f = fixture();
  f.grants.clear();
  assert.match((await f.ask()).content, /Check User.Read.All and AuditLog.Read.All/);
  assert.equal(f.calls.length, 0);
  f.grants.add("AuditLog.Read.All");
  f.responses["/auditLogs/signIns"] = null;
  const partial = await f.ask();
  assert.match(partial.content, /Sign-ins unavailable/);
  assert.doesNotMatch(partial.content, /Raw Graph/);
  assert.equal(f.calls.length, 2);
  assert.deepEqual(partial.agentSuggestions, []);
  const g = fixture();
  let failed = false;
  await assert.rejects(g.ask(async () => {
    if (g.calls.length && !failed) { failed = true; throw Error("Lost connection"); }
  }), /Lost connection/);
  assert.equal(g.calls.length, 1);
  g.ctx.signal = AbortSignal.abort();
  await assert.rejects(g.ask(), /abort/i);
  assert.equal(g.calls.length, 1);
  const h = fixture();
  h.state.organizations = [];
  await assert.rejects(h.ask(), /single connected organization/);
  assert.equal(h.calls.length, 0);
});

for (const providerId of ["openai", "ollama"] as const) {
test(`desktop Chat briefs without a model, consent or later prompt reuse on ${providerId}`, async t => {
  const dir = await mkdtemp(join(tmpdir(), "oa-morning-"));
  const filePath = join(dir, "state.json");
  const f = fixture();
  await writeFile(filePath, JSON.stringify({ ...f.state, installedAgents: [], activeProviderId: providerId,
    providerChosenByUser: true, activeModelByProviderId: { [providerId]: "fixture" },
    retrievalAutoInstall: false, automaticNetworkRequestsEnabled: false }));
  const store = createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "", tokenStore: { read: async () => "", write: async () => {} },
    providerListFactory: () => providerCatalog.map(p => p.id === "openai"
      ? { ...p, status: "connected", models: ["fixture"], defaultModel: "fixture" }
      : { ...p, status: "not-installed", models: [] }),
    graphFactory: () => f.graph,
    llmFactory: () => assert.fail("A briefing must not use a model."),
  });
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  assert.equal((await store.getAppState()).activeProviderId, providerId);
  const ask = (id: string, content: string, conversationId?: string) =>
    store.startWindowChat(1, id, { content, conversationId }, () => {}, () => {});
  const brief = await ask("local", dailyBriefPrompt);
  assert.match(brief.assistantMessage.content, /Morning brief/);
  assert.equal(f.calls.length, 0);
  const live = await ask("live", investigateNowPrompt, brief.conversation.id);
  assert.match(live.assistantMessage.content, /Guest review/);
  assert.equal(f.calls.length, 3);
  const db = new IntelligenceSqliteStore(join(dir, "openadminos.db"));
  try {
    assert.equal(db.listMessages(brief.conversation.id).length, 4);
    assert.deepEqual(db.listMessages(brief.conversation.id, true), []);
    if (providerId === "openai") {
      await store.startWindowChat(1, "remembered", { content: dailyBriefPrompt, hostedProviderConsent: {
        tenantId: tenant.id, providerId, acknowledgedAt: new Date().toISOString(), remember: true,
      } }, () => {}, () => {});
      assert.deepEqual(db.listHostedProviderConsentAuditEvents(), []);
      await assert.rejects(ask("other", "What changed since yesterday in Finance?"), /Hosted provider confirmation is required/);
      assert.equal(f.calls.length, 3);
    }
  } finally { db.close(); }
});
}
