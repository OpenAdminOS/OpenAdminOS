import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunRecord, TenantRecord, ProviderSummary, RunLlmApi, SendIntuneChatMessageInput } from "@openadminos/agent-sdk";
import { REDACTION_CATEGORIES, type RedactionCategories } from "@openadminos/agent-sdk";
import { HostedRedactionSession, listBuiltInRegistryAgents, withHostedRedaction } from "@openadminos/runtime";
import { boundedConversationMemory } from "../state-helpers.js";
import { IntelligenceSqliteStore } from "./sqlite-store.js";
import { IntuneChatService, type ChatServiceHost } from "./service.js";
import { selectDevices, parseRunSelection } from "./run-evidence.js";

function fixture(t: import("node:test").TestContext, hosted = false) {
  const dir = mkdtempSync(join(tmpdir(), "oa-run-evidence-"));
  const db = new IntelligenceSqliteStore(join(dir, "test.db"));
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const tenant: TenantRecord = { id: "org", displayName: "Contoso", addedAt: "2026-10-10", username: "admin", homeAccountId: "account", connectionId: "connection" };
  const time = new Date().toISOString();
  const chat = db.createConversation({ id: "chat", tenantId: tenant.id, now: time, title: "Test" });
  const result = {
    buckets: { retire: [{ id: "primary", deviceName: "WIN-01", managedDeviceOwnerType: "company", userPrincipalName: "private@example.org" }],
      stale: [{ id: "primary", deviceName: "duplicate" }], warn: [{ id: "other", deviceName: "never-sent" }] },
    thresholds: { retireDays: 180, warnDays: 30, staleDays: 90 }, llmSummary: "hidden report",
  };
  const run = { id: "run", agentSlug: "find-inactive-devices", queuedAt: time, finishedAt: time, status: "completed", tenantId: tenant.id,
    chatSource: { accountId: tenant.homeAccountId, connectionId: tenant.connectionId, requestId: "request", conversationId: chat.id, fingerprint: "stamp" },
    result, logs: [] } as unknown as RunRecord;
  db.ensureRunReceipt(run);
  const prompts: string[] = [];
  const provider: ProviderSummary = { id: hosted ? "openai" : "ollama", name: "Test", status: "connected", description: "", models: ["mock"], isLocal: !hosted };
  const llm: RunLlmApi = {
    available: true, async complete(input) { prompts.push(input.prompt); return { text: "One row.", model: "mock" }; },
    async *stream(input) {
      prompts.push(input.prompt);
      yield { accumulated: "Ordinary answer.", delta: "Ordinary answer.", done: true, model: "mock" };
    },
  };
  const state = { activeTenantId: tenant.id, activeProviderId: provider.id, activeModelByProviderId: { [provider.id]: "mock" },
    installedAgents: [], tenants: [tenant], runs: [run] };
  const host = { appVersion: "test", userDataPath: dir, intelligenceStore: db, graphFactory: undefined, read: async () => state, requireIntelligenceStore: () => db,
    resolveTenant: () => tenant, listProviders: async () => [provider], buildLlm: async () => llm,
    buildGraph: async () => { throw Error("No live reads allowed"); },
    getDriftTimeline: async () => { throw Error("No drift allowed"); }, startRun: async () => { throw Error("No agent allowed"); },
  } satisfies ChatServiceHost;
  return { db, chat, run, result, state, host, service: new IntuneChatService(host), prompts, tenant, provider };
}

test("a run preview binds one account, destination and immutable report with a bounded field list", async t => {
  const { service, tenant, state, run, result } = fixture(t);
  const preview = await service.previewRunEvidence("chat", run.id);
  assert.equal(preview.total, 2);
  assert.doesNotMatch(JSON.stringify(preview), /private@|hidden report|duplicate|primary/);
  const selection = { digest: preview.digest, runId: run.id, rowIds: ["r0"] };
  assert.throws(() => parseRunSelection({ ...selection, rowIds: ["r0", "r0"] }));
  assert.throws(() => selectDevices(preview, { ...selection, rowIds: ["r9"] }));
  await assert.rejects(service.previewRunEvidence("other", run.id));
  result.buckets.retire[0]!.deviceName = "changed";
  assert.throws(() => selectDevices({ ...preview, digest: "changed" }, selection));
  assert.notEqual((await service.previewRunEvidence("chat", run.id)).digest, selection.digest);
  tenant.connectionId = "reconnected";
  await assert.rejects(service.previewRunEvidence("chat", run.id));
  tenant.connectionId = "connection";
  tenant.grantedScopes = [];
  await assert.rejects(service.previewRunEvidence("chat", run.id));
  state.runs = [];
  await assert.rejects(service.previewRunEvidence("chat", run.id));
});

test("in-result ownership filters require no model or new inventory and do not narrow the next query", async t => {
  const { db, service, prompts } = fixture(t);
  const preview = await service.previewRunEvidence("chat", "run");
  const input = { content: "Which of these are company-owned?", conversationId: "chat",
    runEvidence: { digest: preview.digest, runId: preview.runId, rowIds: ["r0", "r1"] } };
  const { assistantMessage } = await service.streamIntuneChatMessage(input, () => {});
  assert.equal(assistantMessage.status, "completed");
  assert.match(assistantMessage.content, /1 of 2.*unknown.*\n- WIN-01/);
  assert.match(assistantMessage.content, /Find inactive devices/);
  assert.equal(prompts.length, 0);
  assert.equal(db.listToolCalls("chat").length, 1);
  assert.equal(db.listMessages("chat").find(m => m.role === "user")?.resultQuestion, true);
  await assert.rejects(service.streamIntuneChatMessage({ ...input, content: "Retire all devices" }, () => {}));
});

test("hosted evidence needs the exact selected rows, includes no other report fields and is checked at send", async t => {
  const { host, db, service, provider, prompts, result } = fixture(t, true);
  result.buckets.retire[0]!.deviceName = "FINANCE-BOARD-LT12";
  const makeModel = host.buildLlm;
  host.buildLlm = async () => withHostedRedaction(await makeModel(), new HostedRedactionSession({
    categories: Object.fromEntries(REDACTION_CATEGORIES.map(c => [c, true])) as RedactionCategories,
    values: [], redactSecrets: text => text,
  }));
  const preview = await service.previewRunEvidence("chat", "run");
  const selection = { digest: preview.digest, runId: preview.runId, rowIds: ["r0"] };
  const input: SendIntuneChatMessageInput = { content: "Summarize these devices", conversationId: "chat", runEvidence: selection,
    hostedProviderConsent: { tenantId: "org", acknowledgedAt: new Date().toISOString(), providerId: provider.id, model: "mock" } };
  await assert.rejects(service.streamIntuneChatMessage(input, () => {}));
  const runEvidenceOfferId = await service.prepareRunEvidenceConsent("chat", input.content, selection);
  const consent = { runEvidenceOfferId, tenantId: "org", acknowledgedAt: new Date().toISOString(), providerId: provider.id, model: "mock", runEvidence: selection };
  await assert.rejects(service.streamIntuneChatMessage({ ...input, hostedProviderConsent: consent,
    runEvidence: { ...selection, rowIds: ["r1"] } }, () => {}));
  const send = () => service.streamIntuneChatMessage({ ...input, hostedProviderConsent: consent }, () => {});
  await assert.rejects(service.streamIntuneChatMessage({ ...input, hostedProviderConsent: consent, content: "Compare them" }, () => {}), /confirm/);
  await assert.rejects(service.streamIntuneChatMessage({ ...input, hostedProviderConsent: consent, runEvidence: undefined }, () => {}), /changed/);
  await assert.rejects(service.streamIntuneChatMessage({ ...input, hostedProviderConsent: { ...consent, runEvidenceOfferId: undefined } }, () => {}), /confirm/);
  const [reply] = await Promise.all([send(), assert.rejects(send, /confirm/)]);
  await assert.rejects(send, /confirm/);
  assert.equal(reply.assistantMessage.status, "completed", reply.assistantMessage.error);
  assert.equal(prompts.length, 1);
  assert.match(prompts[0]!, /^Summarize these devices\n\n/);
  assert.match(prompts[0]!, /DEVICE_1/);
  assert.doesNotMatch(prompts[0]!, /FINANCE|BOARD-LT12/);
  assert.match(db.listMessages("chat").at(-1)!.content, /^One row\.\n\nFind inactive devices/);
  assert.doesNotMatch(prompts[0]!, /hidden report|never-sent|private@|duplicate|primary/);
  consent.runEvidenceOfferId = await service.prepareRunEvidenceConsent("chat", input.content, selection);
  result.buckets.retire.length = 0;
  await assert.rejects(send);
  assert.equal(prompts.length, 1);
});

test("a local device answer remains visible but cannot become a later hosted prompt", async t => {
  const { host, db, service, provider, prompts, result } = fixture(t, true);
  db.setChatInvestigationMode("always-deterministic", new Date().toISOString());
  result.buckets.retire[0]!.deviceName = "FINANCE-BOARD-LT12";
  const makeModel = host.buildLlm;
  host.buildLlm = async () => withHostedRedaction(await makeModel(), new HostedRedactionSession({
    categories: Object.fromEntries(REDACTION_CATEGORIES.map(c => [c, true])) as RedactionCategories,
    values: [], redactSecrets: text => text,
  }));
  const preview = await service.previewRunEvidence("chat", "run");
  const selection = { digest: preview.digest, runId: preview.runId, rowIds: ["r0"] };
  const question = "Which are company-owned?";
  const consent = { tenantId: "org", acknowledgedAt: new Date().toISOString(), providerId: provider.id, model: "mock" };
  const runEvidenceOfferId = await service.prepareRunEvidenceConsent("chat", question, selection);
  const local = await service.streamIntuneChatMessage({
    conversationId: "chat", content: question, runEvidence: selection,
    hostedProviderConsent: { ...consent, runEvidence: selection, runEvidenceOfferId },
  }, () => {});
  assert.match(local.assistantMessage.content, /FINANCE-BOARD-LT12/);
  assert.equal(prompts.length, 0);
  assert.deepEqual(db.listMessages("chat", true), []);
  assert.equal(boundedConversationMemory(db.listMessages("chat")), undefined);
  const normal = await service.streamIntuneChatMessage({
    conversationId: "chat", content: "How do I configure Autopilot?", refreshIfStale: false, hostedProviderConsent: consent,
  }, () => {});
  assert.equal(normal.assistantMessage.status, "completed", normal.assistantMessage.error);
  assert.ok(prompts.length > 0);
  assert.doesNotMatch(prompts.join(" "), /FINANCE-BOARD|company-owned|Saved result only/);
  assert.match(JSON.stringify(db.listMessages("chat")), /FINANCE-BOARD-LT12/);
  assert.match(boundedConversationMemory(db.listMessages("chat", true))!, /Autopilot/);
});

test("a fuzzy agent suggestion cannot end an unrelated investigation", async t => {
  const { db, service, state, prompts } = fixture(t);
  db.setChatInvestigationMode("always-deterministic", new Date().toISOString());
  Object.assign(state, { installedAgents: [
    { slug: "find-inactive-devices", name: "Find inactive devices", category: "devices", description: "Find devices", scopes: ["DeviceManagementManagedDevices.Read.All"], mode: "read" },
    { slug: "sign-in-failure-explainer", name: "Sign-in failure explainer", category: "policies", description: "Investigate sign-ins by app", scopes: ["AuditLog.Read.All"], mode: "read" },
  ] });
  for (const content of ["Diagnose why Autopilot enrollment fails for one device", "Investigate the Finance app deployment failure"]) {
    const before = prompts.length;
    const { assistantMessage } = await service.streamIntuneChatMessage({ content, refreshIfStale: false }, () => {});
    assert.equal(assistantMessage.status, "completed", assistantMessage.error);
    assert.doesNotMatch(assistantMessage.content, /installed agent covers/);
    assert.ok(prompts.length > before);
  }
  const before = prompts.length;
  const named = await service.streamIntuneChatMessage({ content: "Investigate with Find inactive devices" }, () => {});
  assert.match(named.assistantMessage.content, /review its settings/i);
  assert.equal(prompts.length, before);
});

test("a hosted endpoint changed while constructing the provider blocks the original request", async t => {
  const { host, service, provider, prompts } = fixture(t, true);
  let endpoint = "fixture-a";
  Object.assign(host, { providerTarget: async () => ({ endpoint, destination: endpoint }) });
  const preview = await service.previewRunEvidence("chat", "run");
  const selection = { digest: preview.digest, runId: preview.runId, rowIds: ["r0"] };
  const makeModel = host.buildLlm;
  host.buildLlm = async () => { endpoint = "fixture-b"; return makeModel(); };
  const runEvidenceOfferId = await service.prepareRunEvidenceConsent("chat", "Summarize these devices", selection);
  const send = () => service.streamIntuneChatMessage({
    content: "Summarize these devices", conversationId: "chat", runEvidence: selection,
    hostedProviderConsent: { runEvidenceOfferId, tenantId: "org", acknowledgedAt: new Date().toISOString(), providerId: provider.id, model: "mock", runEvidence: selection },
  }, () => {});
  assert.equal((await send()).assistantMessage.status, "failed");
  assert.equal(prompts.length, 0);
  await assert.rejects(send, /changed/i);
  assert.equal(prompts.length, 0);
});

function recordGraphRequests(host: ChatServiceHost) {
  const calls: string[] = [];
  const graphFactory: ChatServiceHost["graphFactory"] = () => ({
    listManagedDevices: async () => { calls.push("listManagedDevices"); return assert.fail("Unexpected inventory refresh"); },
    retireManagedDevice: async () => { calls.push("retireManagedDevice"); return assert.fail("Unexpected mutation"); },
    request: async ({ method, path }) => {
      calls.push(method + " " + path);
      return { value: [] };
    },
  });
  Object.assign(host, { graphFactory });
  return calls;
}

test("an individual's sign-in after a group change stays in Chat", async t => {
  const { db, service, prompts } = fixture(t);
  db.setChatInvestigationMode("always-deterministic", new Date().toISOString());
  for (const content of [
    "Why did Alex's sign-in fail after being added to the Finance group?",
    "Why is alex@contoso.com blocked at sign-in after joining the MFA pilot group?",
    "Why is sign-in blocked on device WIN-123 after the deployment to the pilot group?",
    "Why did sign-ins fail for alex@contoso.com after the security group rollout?",
    "Why did sign-ins fail for alex@contoso.com after a change in group membership?",
    "Why is sign-in blocked on device WIN-123 after a change in group membership?",
    "Why did sign-ins fail for alex@contoso.com after changes in the Finance group?",
    "Why did sign-in fail for Alex after joining the Finance group?",
    "Why was Alex blocked at sign-in after joining the Finance group?",
    "Why is alex@contoso.com blocked at sign-in now that they joined the MFA group?",
    "Why did Alex's sign-in fail after becoming a member of the Finance group?",
    "Why was Alex's sign-in blocked even though they are in the MFA exclusion group?",
    "Why did Alex's sign-in fail after being placed in the Finance group?",
    "Why did Alex's sign-in fail after enrollment in the MFA group?",
    "Why did Alex's sign-in fail after moving from the Sales group to the Finance group?",
    "Why did sign-ins fail for alex@contoso.com while the pilot group was being updated?",
    "Why did sign-ins fail for Alex after they became members of the Finance group?",
    "Why did Alex's sign-in fail after we removed him from the Finance group?",
    "Why did Alex's sign-in fail? He was removed from the Finance group yesterday.",
    "Why did Alex's sign-in fail? We moved Alex from the Sales group to the Finance group.",
    "We removed Alex from the Finance group. Why did the sign-in fail?",
    "Why did Alex's sign-in fail within minutes of joining the Finance group?",
    "Why did sign-ins fail for Alex, a member of the Finance group?",
    "Why did sign-ins fail for Alex, who was removed from the Finance group?",
    "Why did sign-ins fail for Alex, who is a member of the Finance group?",
  ]) {
    const before = prompts.length;
    const { assistantMessage } = await service.streamIntuneChatMessage({ content, refreshIfStale: false }, () => {});
    assert.equal(assistantMessage.status, "completed", assistantMessage.error);
    assert.equal(assistantMessage.content, "Ordinary answer.", content);
    assert.equal(prompts.length, before + 1, content);
  }
});

test("explicit group filters ask for clarification before any Graph or model call", async t => {
  const { host, service, prompts, db } = fixture(t);
  db.setChatInvestigationMode("always-deterministic", new Date().toISOString());
  const calls = recordGraphRequests(host);
  for (const content of [
    "Why did Alex's sign-in fail in group Finance after the rollout?",
    "Investigate blocked sign-ins for group Finance over the last 7 days only for Alex",
    "Why did Alex's sign-in fail after the rollout in the Field Services group?",
    "Why did Alex's sign-in fail after the rollout within group Finance?",
    "Why did Alex's sign-in fail after the rollout in Finance group?",
    "Why did Alex's sign-in fail after the rollout in the Finance Team group?",
    "Investigate sign-in failures for the Finance, Marketing and HR groups in the last 7 days",
    "Investigate sign-in failures for every member of the Finance group in the last 7 days",
    "Investigate sign-in failures for Alex in the Field Services group. Last 7 days.",
    "Investigate sign-in failures for Alex in the J. Smith group. Last 7 days.",
    "Why did Alex's sign-in fail? Only in the Finance group.",
    "Why did Alex's sign-in fail? Restrict the check to the Finance group.",
  ]) {
    const { assistantMessage } = await service.streamIntuneChatMessage({ content }, () => {});
    assert.equal(assistantMessage.status, "completed", assistantMessage.error);
    assert.deepEqual(calls, [], content);
    assert.deepEqual(prompts, [], content);
    assert.match(assistantMessage.content, /Which exact Entra group/, content);
  }

  // Exercise both recorders on the same connection after the no-call checks.
  const ordinary = await service.streamIntuneChatMessage({
    content: "Why did Alex's sign-in fail?", refreshIfStale: false,
  }, () => {});
  assert.equal(ordinary.assistantMessage.content, "Ordinary answer.");
  assert.equal(prompts.length, 1);
  assert.deepEqual(calls, []);
  const scoped = await service.streamIntuneChatMessage({
    content: "Investigate sign-in failures for group Finance over the last 7 days",
  }, () => {});
  assert.match(scoped.assistantMessage.content, /one exact group/);
  assert.deepEqual(calls, ["GET /groups"]);
  assert.equal(prompts.length, 1);
});

test("explicit investigation defers to the installed workflow and never calls tools or a provider", async t => {
  const { service, state, prompts, db } = fixture(t);
  const content = 'Investigate sign-in failures for group "Finance" over the last 7 days after our device rollout';
  Object.assign(state, { installedAgents: [{ slug: "sign-in-failure-explainer", name: "Sign-in failure explainer",
    category: "policies", description: "Investigate sign-ins", scopes: ["AuditLog.Read.All"], mode: "read" }] });
  const ask = () => service.streamIntuneChatMessage({ conversationId: "chat", content }, () => {});
  const answer = (await ask()).assistantMessage;
  assert.equal(answer.status, "completed");
  assert.equal(answer.agentSuggestions?.[0]?.agentSlug, "sign-in-failure-explainer");
  assert.match(answer.content, /review its settings/i);
  state.installedAgents = [];
  const denied = (await ask()).assistantMessage;
  assert.match(denied.content, /AuditLog.Read.All|group connection/i);
  assert.equal(db.listToolCalls("chat").length, 1);
  assert.deepEqual(prompts, []);
});

test("a higher-ranked risky-user hint cannot hide the installed sign-in workflow", async t => {
  const { service, state, host, prompts, db } = fixture(t);
  const workflows = listBuiltInRegistryAgents()
    .filter(agent => ["risky-sign-in-triage", "sign-in-failure-explainer"].includes(agent.slug))
    .map(agent => ({ ...agent, installedAt: new Date().toISOString() }));
  assert.equal(workflows.length, 2);
  const reads = recordGraphRequests(host);
  const priorTools = db.listToolCalls("chat");
  const content = "Investigate blocked sign-ins for group Finance over the last 7 days";
  const ask = () => service.streamIntuneChatMessage({ conversationId: "chat", content }, () => {});
  for (const installedAgents of [workflows, [...workflows].reverse()]) {
    Object.assign(state, { installedAgents });
    const { assistantMessage } = await ask();
    assert.equal(assistantMessage.status, "completed", assistantMessage.error);
    assert.deepEqual(assistantMessage.agentSuggestions?.map(agent => agent.agentSlug), ["sign-in-failure-explainer"]);
    assert.match(assistantMessage.content, /review its settings/i);
    assert.deepEqual(reads, []);
    assert.deepEqual(prompts, []);
    assert.deepEqual(db.listToolCalls("chat"), priorTools);
  }
  Object.assign(state, { installedAgents: workflows.filter(agent => agent.slug === "risky-sign-in-triage") });
  const uncovered = (await ask()).assistantMessage;
  assert.match(uncovered.content, /one exact group/);
  assert.deepEqual(reads, ["GET /groups"]);
  assert.deepEqual(prompts, []);
});
