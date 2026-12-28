import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { providerCatalog, type ProviderSummary } from "@openadminos/agent-sdk";
import { createWindowsAiLlm, WINDOWS_AI_MODEL_ID } from "@openadminos/runtime";
import { writeNodeCliFixture } from "../../../tests/node-cli-fixture.mjs";
import { createTestAppStateStore } from "../tests/app-state-store-fixture.js";
import { buildModelScanChecks, runModelScan, scanOutcome } from "./model-scan.js";
import { checkWindowsAi, setupWindowsAi } from "./windows-ai.js";

const windows = providerCatalog.find(p => p.id === "windows-ai")!;
const ready: ProviderSummary = { ...windows, status: "connected", models: [WINDOWS_AI_MODEL_ID], defaultModel: WINDOWS_AI_MODEL_ID };

test("only Windows scans the helper, with no choice until the OS reports ready", async () => {
  for (const platform of ["darwin", "linux", "win32"] as const) {
    for (const provider of [ready, { ...windows, status: "error" as const, windowsAiSetup: "prepare" as const }]) {
      const checks = buildModelScanChecks({ platform, catalog: [windows], check: async () => provider });
      const probes = await runModelScan({ checks });
      if (platform !== "win32") assert.deepEqual(probes, []);
      else {
        assert.equal(probes[0]?.ready, provider === ready);
        assert.equal(probes[0]?.where, "local");
        assert.equal(probes[0]?.state, provider === ready ? "found" : "unavailable");
      }
    }
  }
  assert.equal(scanOutcome([ready], { activeProviderId: "ollama", providerChosenByUser: false }).kind, "local-selected");
});

test("Windows AI cannot launch or request setup on another OS", { skip: process.platform === "win32" }, async () => {
  const summary = await checkWindowsAi(windows);
  assert.match(summary.detail!, /Windows 11/);
  assert.deepEqual(summary.models, []);
  assert.equal(summary.windowsAiSetup, undefined);
  assert.deepEqual(await setupWindowsAi(windows, async () => assert.fail()), summary);
});

test("Chat and Test use only the selected Windows model, and a lost model cannot fall back to a hosted account", { skip: process.platform === "win32" }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "oaos-windows-ai-chat-"));
  const filePath = join(dir, "state.json");
  await writeFile(filePath, JSON.stringify({
    activeProviderId: "ollama", tenants: [], installedAgents: [], runs: [], automaticNetworkRequestsEnabled: false,
  }));
  const helper = await writeNodeCliFixture(dir, "helper", `
    const input = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    if (input.command !== "complete") process.exit(1);
    const text = input.prompt.includes("OPENADMINOS_PROVIDER_OK") ? "OPENADMINOS_PROVIDER_OK" :
      input.prompt.includes("Autopatch") ? "Autopatch rings are deployment groups." : "Missing prompt";
    console.log(JSON.stringify({ state: "Complete", text }));
  `);
  let provider = ready;
  const calls: string[] = [];
  const store = createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "",
    tokenStore: { read: async () => "", write: async () => undefined },
    graphFactory: () => assert.fail("no tenant calls"),
    providerListFactory: () => [provider, { ...providerCatalog.find(p => p.id === "openai")!, status: "connected", models: ["hosted"] }],
    llmFactory: (id, model) => {
      calls.push(id);
      return createWindowsAiLlm(async () => helper, model);
    },
  });
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  const selected = await store.setActiveProviderAndModel("windows-ai", WINDOWS_AI_MODEL_ID);
  assert.equal(selected.activeProviderId, "windows-ai");
  assert.equal((await store.testProvider("windows-ai")).ok, true);
  const input = { content: "Explain Windows Autopatch rings" };
  const chat = await store.streamIntuneChatMessage(input, () => {});
  assert.equal(chat.assistantMessage.status, "completed");
  assert.match(chat.assistantMessage.content, /deployment groups/);
  assert.equal(chat.assistantMessage.providerId, "windows-ai");
  assert.ok(calls.length >= 2);
  provider = { ...windows, status: "error", detail: "Windows AI disabled." };
  await assert.rejects(store.setActiveProviderAndModel("windows-ai", "unavailable"), /does not list/);
  assert.equal((await store.testProvider("windows-ai")).ok, false);
  assert.equal((await store.getAppState()).activeProviderId, "windows-ai");
  assert.deepEqual([...new Set(calls)], ["windows-ai"]);
});
