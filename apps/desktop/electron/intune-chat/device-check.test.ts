import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { providerCatalog, servicePartById, qualifyScope, type AgentSummary, type RunRecord, type RunContext, type DeviceCheck } from "@openadminos/agent-sdk";
import { createTestAppStateStore } from "../../tests/app-state-store-fixture.js";
import { IntelligenceSqliteStore } from "./sqlite-store.js";
import { GRAPH_CACHE_RESOURCES } from "./planner.js";
import { parseAgentTemplate, runAgentTemplate } from "@openadminos/runtime";
import { compileDeviceCheck, repeatedChecks, reusableCheck } from "./device-check.js";
import { computeStructuredResult, structuredQueryForQuestion } from "./structured-question.js";

const tenant = { id: "one", homeAccountId: "account", connectionId: "original", username: "admin@example.invalid",
  displayName: "Example source", addedAt: new Date().toISOString(), grantedScopes: servicePartById("intune.devices")!.scopes.map(s => qualifyScope(s.name)) };
const question = "Which managed devices have not synced in the last 30 days?";
const devices = [
  ["old", "Desk", 31], ["kiosk", "KiOsK", 35], ["recent", null, 29], ["unknown", null, 0],
].map(([name, deviceCategoryDisplayName, days]) => ({
  id: "id-" + name, deviceName: "private-name-" + name, deviceCategoryDisplayName,
  operatingSystem: "Windows", complianceState: "compliant",
  lastSyncDateTime: days ? new Date(Date.now() - Number(days) * 86_400_000).toISOString() : null,
}));

test("Chat → host-reviewed local draft → install → two explicit reads → durable schedule dismissal", async t => {
  const dir = await mkdtemp(join(tmpdir(), "reusable-check-"));
  const filePath = join(dir, "state.json");
  const userAgentsDir = join(dir, "agents");
  const model = "fixture";
  const other = { ...tenant, id: "two", homeAccountId: "other", grantedScopes: [] };
  await writeFile(filePath, JSON.stringify({
    activeTenantId: tenant.id, tenants: [tenant, other], activeProviderId: "lm-studio", activeModelByProviderId: { "lm-studio": model },
    installedAgents: [], runs: [], providerChosenByUser: true, automaticNetworkRequestsEnabled: false,
  }));
  const cache = new IntelligenceSqliteStore(join(dir, "openadminos.db"));
  cache.replaceGraphResources({ tenantId: tenant.id, resource: "managedDevices", label: "Devices", scopeSet: [],
    refreshedAt: new Date().toISOString(), rows: devices });
  cache.close();
  let reads = 0, probes = 0;
  const prompts: string[] = [];
  const open = () => createTestAppStateStore({
    filePath, userDataPath: dir, userAgentsDir, statsApiUrl: "", appVersion: "0.8.1",
    tokenStore: { read: async () => "", write: async () => {} },
    providerListFactory: () => {
      probes++;
      return providerCatalog.filter(p => p.id === "lm-studio").map(p => ({ ...p, status: "connected" as const, models: [model], defaultModel: model }));
    },
    graphFactory: ({ tenantId }) => ({
      async listManagedDevices() { assert.fail("Unexpected unfiltered inventory"); },
      async retireManagedDevice() { assert.fail("Read-only agent attempted a write"); },
      async request(request) {
        reads++;
        assert.equal(tenantId, tenant.id);
        assert.equal(request.method, "GET");
        assert.equal(request.path, "/deviceManagement/managedDevices");
        assert.equal(request.query?.$select, "deviceName,operatingSystem,complianceState,lastSyncDateTime,deviceCategoryDisplayName");
        return { value: devices };
      },
    }),
    llmFactory: () => ({
      available: true, defaultModel: model,
      async complete(options) { prompts.push(options.prompt); return { text: "One match.", model }; },
      async *stream(options) { prompts.push(options.prompt); yield { delta: "One match.", accumulated: "One match.", done: true, model }; },
    }),
  });
  let store = open();
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  const result = await store.streamIntuneChatMessage({ content: question, refreshIfStale: false }, () => {});
  assert.equal(result.assistantMessage.deviceCheck?.check.sync?.days, 30, result.assistantMessage.content);
  const request = { conversationId: result.conversation.id, messageId: result.assistantMessage.id, excludeKioskCategory: true };
  store.close();
  store = open();
  const prior = await store.reviewDeviceCheck({ ...request, excludeKioskCategory: false });
  const review = await store.reviewDeviceCheck(request);
  assert.match(review.name, /Kiosk/);
  assert.equal(review.organization, tenant.displayName);
  await assert.rejects(store.saveDeviceCheck(request, prior.fingerprint), /out of date/);
  await assert.rejects(store.saveDeviceCheck({ ...request, steps: ["write"] }, review.fingerprint), /review/);
  await store.setActiveTenant(other.id);
  await assert.rejects(store.saveDeviceCheck(request, review.fingerprint), /active account/);
  await store.setActiveTenant(tenant.id);
  const baseline = { reads, probes, prompts: prompts.length };
  await store.saveDeviceCheck(request, review.fingerprint);
  assert.deepEqual({ reads, probes, prompts: prompts.length }, baseline);
  assert.equal((await store.reviewDeviceCheck(request)).match?.exact, true);
  await assert.rejects(store.saveDeviceCheck(request, review.fingerprint), /out of date/);
  const source = await readFile(join(userAgentsDir, review.slug, "manifest.yaml"), "utf8");
  assert.doesNotMatch(source, /private-name|Example source|id-kiosk|admin@example|account|Which managed|original/);
  const before = await store.getAppState();
  assert.equal(before.installedAgents.length, 0);
  assert.equal(before.runs.length, 0);
  const state = await store.installAgent(review.slug);
  assert.equal(state.installedAgents[0]?.mode, "read");
  assert.equal(state.installedAgents[0]?.schedule, undefined);
  assert.equal((await store.reviewDeviceCheck(request)).match?.installed, true);
  const run = async () => {
    const started = await store.startRun(review.slug, { tenantId: tenant.id }, { activeOrganizationOnly: true });
    for (let i = 0; i < 200; i++) {
      const current = await store.getRun(started.id);
      if (current?.status === "failed") assert.fail(current.error ?? current.summary);
      if (current?.status === "completed") {
        assert.equal((current.result as { count: number }).count, 1);
        assert.doesNotMatch(prompts.at(-1)!, /private-name|id-kiosk/);
        return started.id;
      }
      await delay(25);
    }
    assert.fail("Device check never completed");
  };
  await run();
  assert.deepEqual((await store.getAppState()).scheduleSuggestionRunIds, []);
  const second = await run();
  assert.deepEqual((await store.getAppState()).scheduleSuggestionRunIds, [second]);
  await store.dismissScheduleSuggestion(second);
  store.close();
  store = open();
  await run();
  assert.deepEqual((await store.getAppState()).scheduleSuggestionRunIds, []);
  assert.equal(reads - baseline.reads, 3);
  await store.setActiveTenant(other.id);
  await assert.rejects(store.startRun(review.slug, { tenantId: tenant.id }, { activeOrganizationOnly: true }));
  await assert.rejects(store.startRun(review.slug, { tenantId: other.id }, { activeOrganizationOnly: true }));
  assert.equal(reads - baseline.reads, 3);
  await store.setActiveTenant(tenant.id);
  await store.deleteIntuneChatConversation(request.conversationId);
  await assert.rejects(store.reviewDeviceCheck(request), /active account/);
});

test("an unsupported or partial investigation cannot become a broader check", async t => {
  const dir = await mkdtemp(join(tmpdir(), "reusable-check-filter-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const db = new IntelligenceSqliteStore(join(dir, "cache.db"));
  try {
    const generatedAt = new Date().toISOString();
    db.replaceGraphResources({ tenantId: tenant.id, resource: "managedDevices", label: "Devices", scopeSet: [], refreshedAt: generatedAt, rows: devices });
    const query = structuredQueryForQuestion({ question, generatedAt })!;
    const answer = computeStructuredResult({ store: db, tenantId: tenant.id, query, generatedAt, cacheStatus: db.getGraphCacheStatus(tenant.id, [...GRAPH_CACHE_RESOURCES]) })!;
    assert.ok(reusableCheck(answer, tenant, generatedAt).deviceCheck);
    assert.deepEqual(reusableCheck({ ...answer, followUp: true }, tenant, generatedAt), {});
    assert.deepEqual(reusableCheck({ ...answer, snapshot: { rows: 4, partial: true } }, tenant, generatedAt), {});
    answer.context.shape!.filters.push({ field: "id", op: "eq", value: "private" });
    assert.deepEqual(reusableCheck(answer, tenant, generatedAt), { deviceCheckUnsupported: true });
  } finally { db.close(); }
});

test("only matching manual desktop checks on the active account count toward a suggestion", () => {
  const agent = { mode: "read", slug: "demo" } as AgentSummary;
  const run = { id: "1", status: "completed", tenantId: tenant.id, agentSlug: agent.slug, assessmentKey: "a",
    briefSource: { mode: "read", homeAccountId: tenant.homeAccountId, connectionId: tenant.connectionId } } as RunRecord;
  for (const override of [{ trigger: "schedule" }, { dryRun: true }, { assessmentKey: "b" }, { initiator: "gateway" },
    { briefSource: { ...run.briefSource, connectionId: "other" } }]) {
    assert.deepEqual(repeatedChecks([run, { ...run, id: "2", ...override } as RunRecord], [agent], tenant, () => "a"), []);
  }
});

test("template evaluation matches the platform predicate, rejects unknown filters and never skips the Kiosk check", async () => {
  const base: DeviceCheck = { excludeKioskCategory: false, list: false, breakdown: ["complianceState"] };
  const make = (check: DeviceCheck) => parseAgentTemplate(compileDeviceCheck(check).source);
  const rows = ["Windows", "Android Enterprise", "Android", "iOS", "iPadOS", "macOS", "Linux"].map(operatingSystem =>
    ({ operatingSystem, complianceState: "inGracePeriod", deviceName: "private-name" }));
  const ctx: RunContext = {
    agent: { id: "saved" } as RunContext["agent"], providerId: "ollama", realWrites: false,
    log: () => undefined, step: async (_label, _detail, run) => run(),
    graph: {
      async listManagedDevices() { assert.fail(); },
      async retireManagedDevice() { assert.fail(); },
      async request(request) {
        assert.doesNotMatch(String(request.query?.$select), /deviceName/);
        return { value: rows };
      },
    },
    llm: {
      available: true, defaultModel: "fixture",
      async complete({ prompt }) {
        assert.doesNotMatch(prompt, /private-name/);
        return { text: "Summary.", model: "fixture" };
      },
      async *stream() { assert.fail(); },
    },
  };
  for (const [platform, expected] of [["Windows", 1], ["iOS/iPadOS", 2], ["Android", 2], ["macOS", 1], ["Linux", 1]] as const) {
    const manifest = make({ ...base, platform });
    for (const step of manifest.skills) assert.match(step.id, /^[a-z0-9][a-z0-9_]*$/);
    const report = await runAgentTemplate(manifest, ctx);
    assert.deepEqual(report.result, { count: expected, complianceState: { inGracePeriod: expected } });
  }
  await assert.rejects(runAgentTemplate(make({ ...base, excludeKioskCategory: true }), ctx), /deviceCategoryDisplayName/);
  const valid = compileDeviceCheck({ ...base, platform: "Windows" }).source;
  assert.throws(() => parseAgentTemplate(valid.replace('"platform": "Windows"', '"platform": "Unknown"')), /inventory source and filters/);
  assert.throws(() => make({ ...base, sync: { operator: "lt", days: 0 } }), /unsupported filter/);
});
