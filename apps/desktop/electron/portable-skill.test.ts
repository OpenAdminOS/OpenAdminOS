import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { allowPowerShellIsolation, assertProviderTestGuardActive, createDirectHttpFixture } from "../../../tests/provider-test-guard.mjs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { DeviceHealthResult, ProviderSummary } from "@openadminos/agent-sdk";
import { bundledDeviceHealthSkill, checkPowerShellIsolation, loadAgentModule } from "@openadminos/runtime";
import { exportPortableSkill } from "./portable-skill.js";
import { createTestAppStateStore } from "../tests/app-state-store-fixture.js";
import { matchAgentsToQuestion } from "./intune-chat/planner.js";
import { checkOllama, ollamaModelIsOnDevice } from "./provider-detail.js";

assertProviderTestGuardActive();

const sample = "device-health-sample";
const live = "intune-device-health";
const model = "local-test:1b";
const question = "Which devices have not synced in 30 days?";
const choice = { providerId: "ollama", model, skillQuestion: question } as const;

async function fixture(t: TestContext, localModel = model) {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-skill-host-"));
  const filePath = join(dir, "state.json");
  await writeFile(filePath, JSON.stringify({
    activeProviderId: "ollama", tenants: [], installedAgents: [], runs: [],
    automaticNetworkRequestsEnabled: true, registryInstallCountsEnabled: true,
  }));
  const providers: ProviderSummary[] = [
    { id: "ollama", name: "Ollama", description: "", status: "connected", isLocal: true,
      models: [localModel, "cloud-alias"], remoteModels: ["cloud-alias"] },
    { id: "openai", name: "OpenAI", description: "", status: "connected", isLocal: false, models: ["hosted"] },
  ];
  const store = createTestAppStateStore({
    filePath, appVersion: "0.8.1", userDataPath: dir, statsApiUrl: "http://127.0.0.1:1",
    tokenStore: { read: async () => "", write: async () => undefined },
    providerListFactory: () => providers,
  });
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  return { dir, filePath, store };
}

test("the two installations share the verified bundle but never share permissions or registry updates", async t => {
  const { store, filePath } = await fixture(t);
  await store.installAgent(sample);
  await store.installAgent(live);
  const state = await store.installAgent(sample);
  assert.equal(state.installedAgents.length, 2);
  assert.ok(!store.listRegistryAgents().some(a => a.slug === live || a.slug === sample));
  const [offline, connected] = await store.listAgents();
  assert.deepEqual(offline!.services, []);
  assert.deepEqual(offline!.scopes, []);
  assert.deepEqual(offline!.graphOperations, []);
  assert.deepEqual(matchAgentsToQuestion("Check Intune device health", [offline!]), []);
  assert.equal(matchAgentsToQuestion("Check Intune device health", state.installedAgents)[0]?.agentSlug, live);
  assert.deepEqual(connected!.services, ["intune"]);
  assert.deepEqual(connected!.scopes, ["DeviceManagementManagedDevices.Read.All"]);
  assert.deepEqual(connected!.graphOperations, [{ method: "GET", path: "/deviceManagement/managedDevices",
    select: ["id", "deviceName", "lastSyncDateTime", "complianceState"] }]);
  for (const agent of [offline!, connected!]) {
    assert.equal(agent.provenance?.source, "bundled");
    assert.equal(agent.provenance?.skillSha256, bundledDeviceHealthSkill().digest);
    assert.equal((await loadAgentModule(agent)).mode, "read");
    await assert.rejects(loadAgentModule({ ...agent, scopes: ["Directory.Read.All"] }), /changed/);
    await assert.rejects(loadAgentModule({ ...agent, provenance: { ...agent.provenance!, skillSha256: "wrong" } }), /changed/);
    assert.equal(JSON.parse(await readFile(filePath, "utf8")).registryInstallCountYears?.[agent.slug], undefined);
  }
  assert.deepEqual((await store.uninstallAgent(sample)).installedAgents.map(a => a.slug), [live]);
});

test("review, manual execution and on-device inference are enforced outside the renderer", async t => {
  const { store } = await fixture(t);
  await store.installAgent(sample);
  for (const skillQuestion of [undefined, " ", "a".repeat(501)]) {
    await assert.rejects(store.startRun(sample, { ...choice, skillQuestion }), /question/);
  }
  await assert.rejects(store.startRun(sample, { ...choice, trigger: "schedule" }), /manual review/);
  await assert.rejects(store.startRun(sample, { ...choice, dryRun: true }), /manual review/);
  await assert.rejects(store.startRun(sample, { ...choice, tenantId: "another" }), /organization/i);
  await assert.rejects(store.updateAgentSchedule(sample, { enabled: true, intervalSeconds: 86400 }), /manually/);
  await assert.rejects(store.updateAgentTeamsDelivery(sample, { enabled: true, useDefaultTarget: true }), /stay on this device/);
  await assert.rejects(store.queueMultiTenantAgentBatch({ agentSlug: sample, tenantScope: { kind: "all" } }), /one organization/);
  await assert.rejects(store.startRun(sample, { ...choice, model: "cloud-alias" }), /on-device/);
  await assert.rejects(store.startRun(sample, { ...choice, providerId: "openai", model: "hosted" }), /on-device/);
  await assert.rejects(store.startRun(sample, { skillQuestion: question }), /on-device/);
  assert.deepEqual((await store.getAppState()).runs, []);
});

test("export includes only verified files, preserves edits and never overwrites a destination", async t => {
  const { dir } = await fixture(t);
  const { directoryPath } = await exportPortableSkill(dir);
  const files = bundledDeviceHealthSkill().files;
  const entries = await readdir(directoryPath, { recursive: true, withFileTypes: true });
  assert.deepEqual(entries.filter(f => f.isFile()).map(f => join(f.parentPath, f.name)
    .slice(directoryPath.length + 1).split(sep).join("/")).sort(), files.map(f => f.name).sort());
  for (const file of files) assert.equal(await readFile(join(directoryPath, file.name), "utf8"), file.content);
  const path = join(directoryPath, "SKILL.md");
  await writeFile(path, "Mine");
  await assert.rejects(exportPortableSkill(dir), /already exists/);
  assert.equal(await readFile(path, "utf8"), "Mine");
});

test("a real isolated sample run keeps protocol messages private, rejects redirects and never needs Graph", async t => {
  allowPowerShellIsolation();
  const isolation = await checkPowerShellIsolation();
  if (!isolation.ready) return t.skip(isolation.detail);
  const { store } = await fixture(t);
  const requests: string[] = [];
  let redirect = false;
  const server = createDirectHttpFixture((req, res) => {
    req.resume();
    requests.push(req.url!);
    if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: model }] }));
    if (req.url === "/api/show") return res.end(JSON.stringify({ capabilities: ["completion"] }));
    if (req.url !== "/api/chat") return res.writeHead(404).end();
    if (redirect) return res.writeHead(307, { location: "/refused" }).end();
    const content = requests.filter(url => url === "/api/chat").length === 1
      ? '{"tools":[{"name":"stale-sync","days":30}]}' : '{"id":"unknown-sync"}';
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.end(JSON.stringify({ model, done: true, message: { role: "assistant", content }, prompt_eval_count: 7, eval_count: 3 }) + "\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const previous = process.env.OPENAGENTS_OLLAMA_URL;
  const proxy = process.env.NODE_USE_ENV_PROXY;
  t.after(() => {
    if (proxy === undefined) delete process.env.NODE_USE_ENV_PROXY;
    else process.env.NODE_USE_ENV_PROXY = proxy;
    if (previous === undefined) delete process.env.OPENAGENTS_OLLAMA_URL;
    else process.env.OPENAGENTS_OLLAMA_URL = previous;
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  process.env.OPENAGENTS_OLLAMA_URL = "http://127.0.0.1:" + address.port;
  const globalFetch = t.mock.method(globalThis, "fetch", () => { throw new Error("Environment proxy"); });
  process.env.NODE_USE_ENV_PROXY = "1";
  assert.deepEqual((await checkOllama((await store.listProviders())[0]!)).models, [model]);
  // Even a custom global dispatcher without the flag cannot answer for a skill.
  delete process.env.NODE_USE_ENV_PROXY;
  await store.installAgent(live);
  await assert.rejects(store.startRun(live, choice), /organization|connect/i);
  await store.installAgent(sample);
  const run = async () => {
    const queued = await store.startRun(sample, choice);
    assert.equal(queued.requireOnDeviceModel, true);
    assert.equal(queued.tenantId, undefined);
    assert.deepEqual(queued.inputSettings, { question });
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      const current = await store.getRun(queued.id);
      assert.ok(current);
      assert.equal(current.liveSummary, undefined);
      assert.ok(current.steps.every(step => !step.thinking));
      if (current.status === "completed" || current.status === "failed") return current;
      await delay(20);
    }
    assert.fail("Sample run did not finish");
  };
  const finished = await run();
  assert.equal(finished.status, "completed", finished.error);
  assert.equal(finished.usage?.calls, 2);
  const result = finished.result as DeviceHealthResult;
  assert.equal(result.staleSync?.stale, 2);
  assert.match(result.interpretation, /unknown sync times/);
  assert.equal((await store.listAgents()).find(a => a.slug === sample)?.settings?.question, undefined);
  redirect = true;
  const blocked = await run();
  assert.equal(blocked.status, "failed");
  assert.ok(!requests.includes("/refused"));
  assert.ok(requests.filter(url => url === "/api/chat").length >= 3);
  assert.equal(globalFetch.mock.callCount(), 0);
});

test("Ollama's :local suffix cannot select a remote default tag for a device check", async t => {
  const local = "audit:local";
  const { store } = await fixture(t, local);
  let version: string | undefined = "0.12.11";
  let includeDefault = true;
  let remote = true;
  const chats: string[] = [];
  const server = createDirectHttpFixture((req, res) => {
    req.resume();
    if (req.url === "/api/version") return res.end(JSON.stringify({ version }));
    if (req.url === "/api/show") return res.end(JSON.stringify({ capabilities: ["completion"] }));
    if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [
      { name: local },
      ...(includeDefault ? [{ name: "audit:latest", ...(remote ? { remote_host: "https://example.invalid" } : {}) }] : []),
    ] }));
    if (req.url === "/api/chat") chats.push(req.url);
    res.writeHead(404).end();
  });
  const previous = process.env.OPENAGENTS_OLLAMA_URL;
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAGENTS_OLLAMA_URL;
    else process.env.OPENAGENTS_OLLAMA_URL = previous;
    server.close();
    server.closeAllConnections();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const endpoint = process.env.OPENAGENTS_OLLAMA_URL = "http://127.0.0.1:" + address.port;
  const provider = (await store.listProviders())[0]!;
  await store.installAgent(sample);
  assert.equal(await ollamaModelIsOnDevice(local, endpoint, true), true);
  assert.ok(!(await checkOllama(provider)).remoteModels?.includes(local));

  version = "0.40.16";
  assert.equal(await ollamaModelIsOnDevice(local, endpoint, true), false);
  assert.ok((await checkOllama(provider)).remoteModels?.includes(local));
  await assert.rejects(store.startRun(sample, { ...choice, model: local }), /could not verify/);
  version = "0.not-a-version";
  assert.equal(await ollamaModelIsOnDevice(local, endpoint, true), false);
  version = undefined;
  assert.equal(await ollamaModelIsOnDevice(local, endpoint, true), false);
  includeDefault = false;
  assert.equal(await ollamaModelIsOnDevice(local, endpoint, true), false);
  assert.ok(!(await checkOllama(provider)).models.includes(local));
  version = "0.40.16";
  includeDefault = true;
  remote = false;
  assert.equal(await ollamaModelIsOnDevice(local, endpoint, true), true);
  assert.deepEqual(chats, []);
});
