import assert from "node:assert/strict";
import { once } from "node:events";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, describe, it } from "node:test";

import { providerCatalog, resolveProviderDefaultModel, type ModelScanProbe, type ProviderId, type ProviderSummary } from "@openadminos/agent-sdk";

import {
  buildModelScanChecks,
  checkingProbe,
  runModelScan,
  lmStudioAppInstalled,
  runtimeLaunch,
  scanOutcome,
  startLocalRuntime,
  scanProbeFromProvider,
  type ModelScanCheck,
} from "./model-scan.js";
import { checkAzureOpenAI, checkCodex, checkLemonade, checkLmStudio, checkOllama, lemonadeStartHint } from "./provider-detail.js";
import { installedOnDisk, scanProviderCheck, runScanCheck } from "./model-scan.js";
import { AppStateStore } from "./state.js";
import { createTestAppStateStore } from "../tests/app-state-store-fixture.js";
import { writeNodeCliFixture } from "../../../tests/node-cli-fixture.mjs";
import { assertProviderTestGuardActive, stubLoopbackConnectionRefused, waitForProviderFixtureSpawn } from "../../../tests/provider-test-guard.mjs";
import { fakeCli, onlyScanProviders } from "../tests/provider-cli-fixtures.js";

assertProviderTestGuardActive();

const catalog = (id: string) => providerCatalog.find((provider) => provider.id === id)!;
const ollamaReady = (models: string[]): ProviderSummary => ({ ...catalog("ollama"), status: "connected", models, defaultModel: models[0] });
const claudeReady: ProviderSummary = { ...catalog("anthropic"), status: "connected", models: ["claude-sonnet-5-5"], cli: { state: "ready", version: "2.4.0" } };
const delayed = (ms: number, probe: ModelScanProbe): ModelScanCheck => ({
  providerId: probe.providerId,
  name: probe.name,
  where: probe.where,
  target: probe.target,
  run: () => new Promise((resolve) => setTimeout(() => resolve(probe), ms)),
});
const found = (providerId: "ollama" | "anthropic" | "openai", name: string): ModelScanProbe => ({
  ...checkingProbe({ providerId, name, where: providerId === "ollama" ? "local" : "hosted", target: "test" }),
  state: "found",
  summary: "Running",
});

describe("first-launch model scan", () => {
  it("runs every check in parallel and reports each as it resolves, after showing all as checking", async () => {
    const events: string[] = [];
    const started = Date.now();
    const probes = await runModelScan({
      checks: [delayed(300, found("ollama", "Ollama")), delayed(300, found("anthropic", "Claude Code")), delayed(300, found("openai", "Codex"))],
      onProbe: (probe) => events.push(`${probe.providerId}:${probe.state}`),
    });
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 600, `three 300 ms checks took ${elapsed} ms, so they did not run in parallel`);
    assert.deepEqual(events.slice(0, 3), ["ollama:checking", "anthropic:checking", "openai:checking"]);
    assert.deepEqual(new Set(events.slice(3)), new Set(["ollama:found", "anthropic:found", "openai:found"]));
    assert.ok(probes.every((probe) => typeof probe.durationMs === "number"));
  });

  it("turns a check that does not answer in time into a designed could-not-check state, without holding up the others", async () => {
    const started = Date.now();
    const probes = await runModelScan({
      checks: [
        { providerId: "copilot", name: "GitHub Copilot CLI", where: "hosted", target: "copilot sign-in status", run: () => new Promise(() => undefined) },
        { providerId: "gemini", name: "Gemini CLI", where: "hosted", target: "gemini --version", run: async () => { throw new Error("Gemini CLI could not start."); } },
        delayed(10, found("ollama", "Ollama")),
      ],
      timeoutMs: 120,
    });
    assert.ok(Date.now() - started < 400);
    const copilot = probes.find((probe) => probe.providerId === "copilot")!;
    assert.equal(copilot.state, "could-not-check");
    assert.equal(copilot.summary, "Could not check");
    assert.match(copilot.facts[0]!, /did not answer within 0\.1 seconds\. Retry to check again\./);
    const gemini = probes.find((probe) => probe.providerId === "gemini")!;
    assert.equal(gemini.state, "could-not-check");
    assert.deepEqual(gemini.facts, ["Gemini CLI could not start."]);
    assert.equal(probes.find((probe) => probe.providerId === "ollama")!.state, "found");
  });

  describe("stays on this device", () => {
    const originalFetch = globalThis.fetch;
    const originalOllama = process.env.OPENAGENTS_OLLAMA_URL;
    const originalLmStudio = process.env.OPENADMINOS_LM_STUDIO_URL;
    afterEach(() => {
      globalThis.fetch = originalFetch;
      if (originalOllama === undefined) delete process.env.OPENAGENTS_OLLAMA_URL;
      else process.env.OPENAGENTS_OLLAMA_URL = originalOllama;
      if (originalLmStudio === undefined) delete process.env.OPENADMINOS_LM_STUDIO_URL;
      else process.env.OPENADMINOS_LM_STUDIO_URL = originalLmStudio;
    });

    it("calls only loopback endpoints for the local runtimes", async () => {
      const urls: string[] = [];
      globalThis.fetch = (async (input: string | URL | Request) => {
        urls.push(String(input instanceof Request ? input.url : input));
        throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
      }) as typeof fetch;
      process.env.OPENAGENTS_OLLAMA_URL = "http://127.0.0.1:11434";
      process.env.OPENADMINOS_LM_STUDIO_URL = "http://127.0.0.1:1234/v1";
      const checks = buildModelScanChecks({
        catalog: providerCatalog.filter((provider) => provider.id === "ollama" || provider.id === "lm-studio"),
        check: (id) => (id === "ollama" ? checkOllama(catalog("ollama")) : checkLmStudio(catalog("lm-studio"))),
        onDisk: async () => false,
      });
      const probes = await runModelScan({ checks });
      assert.ok(urls.length > 0);
      for (const url of urls) assert.match(new URL(url).hostname, /^(127\.0\.0\.1|localhost|\[::1\])$/, url);
      assert.ok(probes.every((probe) => probe.state === "not-found"), JSON.stringify(probes));
    });

    it("does not contact an Ollama endpoint outside this device", async () => {
      let fetched = false;
      let checked = false;
      globalThis.fetch = (async () => {
        fetched = true;
        throw new Error("must not fetch");
      }) as typeof fetch;
      process.env.OPENAGENTS_OLLAMA_URL = "http://10.20.30.40:11434";
      const [probe] = await runModelScan({
        checks: buildModelScanChecks({
          catalog: [catalog("ollama")],
          check: async () => { checked = true; return catalog("ollama"); },
          platform: "linux",
        }),
      });
      assert.equal(fetched, false);
      assert.equal(checked, false);
      assert.equal(probe!.state, "could-not-check");
      assert.equal(probe!.summary, "Not checked");
      assert.equal(probe!.notContacted, true, "the closing line lists it as not contacted (Muse round 3, M3)");
      assert.match(probe!.facts[0]!, /The scan only checks this device\./);
    });
  });

  describe("result lines", () => {
    it("names OpenAdmin 8B when it is pulled, and an installed runtime that is not running", () => {
      const running = scanProbeFromProvider(ollamaReady(["openadminos/openadmin-8b:latest", "qwen3:8b"]));
      assert.equal(running.state, "found");
      assert.equal(running.ready, true);
      assert.equal(running.summary, "Ready");
      assert.equal(running.hasOpenAdmin8B, true);
      assert.equal(running.facts[0], "OpenAdmin 8B is on this device.");

      const stopped = scanProbeFromProvider({ ...catalog("ollama"), status: "not-installed", models: [] }, { installedOnDisk: true });
      assert.equal(stopped.state, "found");
      assert.equal(stopped.ready, false);
      assert.equal(stopped.summary, "Installed, not running");
      assert.deepEqual(stopped.facts, ["Start it with `ollama serve`, then scan again."]);

      assert.equal(scanProbeFromProvider({ ...catalog("ollama"), status: "not-installed", models: [] }).state, "not-found");
    });

    it("reads hosted CLIs from their sign-in status", () => {
      assert.deepEqual(
        { ...scanProbeFromProvider(claudeReady), durationMs: undefined },
        { providerId: "anthropic", name: "Claude Code", where: "hosted", target: "claude --version, claude auth status", models: ["claude-sonnet-5-5"], state: "found", ready: true, summary: "Ready", facts: ["Version 2.4.0"], durationMs: undefined },
      );
      const signedOut = scanProbeFromProvider({ ...catalog("openai"), status: "error", detail: "Run `codex login`.", models: [], cli: { state: "signed-out" } });
      assert.equal(signedOut.summary, "Installed, not signed in");
      assert.equal(signedOut.ready, false);
      assert.equal(scanProbeFromProvider({ ...catalog("copilot"), status: "not-installed", models: [], cli: { state: "not-installed" } }).state, "not-found");
    });
  });

  describe("outcome", () => {
    it("selects a ready local model, preferring OpenAdmin 8B, for an admin who never chose a provider", () => {
      assert.deepEqual(
        scanOutcome([ollamaReady(["qwen3:8b", "openadminos/openadmin-8b:latest"]), claudeReady], { activeProviderId: "ollama", providerChosenByUser: false }),
        { kind: "local-ready", providerId: "ollama", model: "openadminos/openadmin-8b:latest" },
      );
      const lmStudio: ProviderSummary = { ...catalog("lm-studio"), status: "connected", models: ["local-model"], defaultModel: "local-model" };
      assert.deepEqual(
        scanOutcome([{ ...catalog("ollama"), status: "not-installed", models: [] }, lmStudio], { activeProviderId: "ollama", providerChosenByUser: false }),
        { kind: "local-selected", providerId: "lm-studio", model: "local-model" },
      );
    });

    it("never selects a hosted provider: it is only offered", () => {
      assert.deepEqual(
        scanOutcome([{ ...catalog("ollama"), status: "not-installed", models: [] }, claudeReady], { activeProviderId: "ollama", providerChosenByUser: false }),
        { kind: "hosted-detected", providerIds: ["anthropic"] },
      );
    });

    it("does not switch an admin's own choice, and reports nothing when nothing is ready", () => {
      const lmStudio: ProviderSummary = { ...catalog("lm-studio"), status: "connected", models: ["m"], defaultModel: "m" };
      assert.deepEqual(scanOutcome([lmStudio], { activeProviderId: "anthropic", providerChosenByUser: true }), { kind: "local-available", providerId: "lm-studio", model: "m", selectedProviderId: "anthropic" });
      // An Ollama with only embedding models is not ready.
      assert.deepEqual(scanOutcome([{ ...catalog("ollama"), status: "error", models: [] }], { activeProviderId: "ollama", providerChosenByUser: false }), { kind: "nothing" });
    });
  });

  describe("in the app store", () => {
    it("is pending on a fresh install only, applies the local selection, and is cleared once completed", async () => {
      const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
      const lmStudio: ProviderSummary = { ...catalog("lm-studio"), status: "connected", models: ["local-model"], defaultModel: "local-model" };
      const providers = providerCatalog.map((provider) => (provider.id === "lm-studio" ? lmStudio : { ...provider, status: "not-installed" as const, models: [] }));
      const store = createTestAppStateStore({
        filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
        tokenStore: { read: async () => "", write: async () => undefined },
        providerListFactory: () => providers,
      });
      try {
        assert.equal((await store.getAppState()).firstRunScanPending, true);
        const progress: string[] = [];
        const result = await store.scanModels((probe) => progress.push(`${probe.providerId}:${probe.state}`));
        // App state skips provider detection while the scan is pending, so the scan selects the ready local provider.
        assert.deepEqual(result.outcome, { kind: "local-selected", providerId: "lm-studio", model: "local-model" });
        assert.ok(progress.includes("lm-studio:found"));
        assert.ok(progress.includes("anthropic:not-found"));
        const after = await store.completeFirstRunScan();
        assert.equal(after.firstRunScanPending, undefined);
        assert.equal(after.activeProviderId, "lm-studio");
      } finally {
        store.close();
        await rm(dir, { recursive: true, force: true });
      }

      const existing = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
      await writeFile(join(existing, "state.json"), JSON.stringify({ activeProviderId: "ollama", installedAgents: [], runs: [], tenants: [] }));
      const upgraded = createTestAppStateStore({
        filePath: join(existing, "state.json"), userDataPath: existing, statsApiUrl: "",
        tokenStore: { read: async () => "", write: async () => undefined },
        providerListFactory: () => providers,
      });
      try {
        assert.equal((await upgraded.getAppState()).firstRunScanPending, undefined);
      } finally {
        upgraded.close();
        await rm(existing, { recursive: true, force: true });
      }
    });

    it("records provider and model changes from the scan and Chat's model choice in the configuration audit (step 4)", async () => {
      const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
      const lmStudio: ProviderSummary = { ...catalog("lm-studio"), status: "connected", models: ["local-model"], defaultModel: "local-model" };
      const claude: ProviderSummary = { ...catalog("anthropic"), status: "connected", models: [] };
      const providers = providerCatalog.map((provider) => (provider.id === "lm-studio" ? lmStudio : provider.id === "anthropic" ? claude : { ...provider, status: "not-installed" as const, models: [] }));
      const statePath = join(dir, "state.json");
      const store = createTestAppStateStore({
        filePath: statePath, userDataPath: dir, statsApiUrl: "",
        tokenStore: { read: async () => "", write: async () => undefined },
        providerListFactory: () => providers,
      });
      const recorded = async () =>
        (JSON.parse(await readFile(statePath, "utf8")) as { configurationAudit?: Array<{ type: string; details: Record<string, unknown> }> }).configurationAudit ?? [];
      try {
        // The scan selects a ready local model by itself: recorded as not chosen by the admin.
        await store.getAppState();
        await store.scanModels();
        const afterScan = await recorded();
        const selected = afterScan.find((event) => event.type === "provider.changed");
        assert.ok(selected, "the scan's selection is recorded");
        assert.equal(selected.details.chosenByAdmin, false);
        // The scan's choice and Chat's model choice select a provider and model in one write.
        await store.completeFirstRunScan();
        await store.setActiveProviderAndModel("anthropic", "claude-sonnet-5-5");
        const events = (await recorded()).slice(afterScan.length);
        assert.deepEqual(events.map((event) => event.type), ["provider.changed", "model.changed"]);
        assert.deepEqual(events[0]!.details, { providerId: "anthropic", previousProviderId: "lm-studio", chosenByAdmin: true });
        assert.deepEqual(events[1]!.details, { providerId: "anthropic", model: "claude-sonnet-5-5", previousModel: "provider default" });
      } finally {
        store.close();
        await rm(dir, { recursive: true, force: true });
      }
    });

    it("keeps Connect Microsoft 365 pending across a provider setup detour and a restart, until it is left (PR #175 onboarding round review, 4)", async () => {
      const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
      const providers = providerCatalog.map((provider) => ({ ...provider, status: "not-installed" as const, models: [] }));
      const open = () => createTestAppStateStore({
        filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
        tokenStore: { read: async () => "", write: async () => undefined },
        providerListFactory: () => providers,
      });
      let store = open();
      try {
        assert.equal((await store.getAppState()).firstRunMicrosoftStepPending, undefined);
        const after = await store.completeFirstRunScan({ microsoftStepPending: true });
        assert.equal(after.firstRunScanPending, undefined);
        assert.equal(after.firstRunMicrosoftStepPending, true);
        store.close();
        // A later launch still owes the step.
        store = open();
        assert.equal((await store.getAppState()).firstRunMicrosoftStepPending, true);
        const left = await store.completeFirstRunMicrosoftStep();
        assert.equal(left.firstRunMicrosoftStepPending, undefined);
        store.close();
        store = open();
        assert.equal((await store.getAppState()).firstRunMicrosoftStepPending, undefined);
      } finally {
        store.close();
        await rm(dir, { recursive: true, force: true });
      }

      // Leaving the scan for Chat never defers the step: it follows the scan at once.
      const direct = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
      const other = createTestAppStateStore({
        filePath: join(direct, "state.json"), userDataPath: direct, statsApiUrl: "",
        tokenStore: { read: async () => "", write: async () => undefined },
        providerListFactory: () => providers,
      });
      try {
        assert.equal((await other.completeFirstRunScan()).firstRunMicrosoftStepPending, undefined);
      } finally {
        other.close();
        await rm(direct, { recursive: true, force: true });
      }
    });
  });
});

describe("starting a local runtime from the scan", () => {
  const present = (paths: string[]) => async (path: string) => paths.includes(path);

  it("uses the Ollama app on macOS, ollama serve elsewhere, and lms server start for LM Studio", async () => {
    assert.deepEqual(await runtimeLaunch("ollama", { PATH: "" }, "darwin", present(["/Applications/Ollama.app"])), { command: "open", args: ["-a", "Ollama"], display: "open -a Ollama" });
    const ollama = join("/opt/bin", "ollama");
    const lms = join("/home/a", ".lmstudio", "bin", "lms");
    assert.deepEqual(await runtimeLaunch("ollama", { PATH: "/opt/bin" }, "linux", present([ollama])), { command: ollama, args: ["serve"], display: "ollama serve" });
    assert.deepEqual(await runtimeLaunch("lm-studio", { PATH: "", HOME: "/home/a" }, "linux", present([lms])), { command: lms, args: ["server", "start"], display: "lms server start" });
    assert.equal(await runtimeLaunch("lm-studio", { PATH: "", HOME: "/home/a" }, "linux", present([])), undefined);
  });

  it("finds a Windows .exe before a .cmd launcher, and names a missing lms when only the app is installed (Muse round 2, O)", async () => {
    // The PATH entry has no drive colon, so the host's delimiter splits it the same on every platform.
    const win = { PATH: "winbin", LOCALAPPDATA: "Local", USERPROFILE: "Users" };
    const exe = join("winbin", "ollama.exe");
    const cmd = join("winbin", "ollama.cmd");
    assert.equal((await runtimeLaunch("ollama", win, "win32", present([cmd, exe])))?.command, exe);
    assert.equal((await runtimeLaunch("ollama", win, "win32", present([cmd])))?.command, cmd);
    const app = join("Local", "Programs", "LM Studio", "LM Studio.exe");
    assert.equal(await lmStudioAppInstalled(win, "win32", present([app])), true);
    assert.equal(await lmStudioAppInstalled({ HOME: "/home/a" }, "linux", present([])), false);
    const missing = await startLocalRuntime({ name: "LM Studio", manualCommand: "lms server start", launch: undefined, appWithoutCommand: true, spawn: async () => undefined, isUp: async () => true });
    assert.deepEqual(missing, { started: false, message: "LM Studio is installed, but its `lms` command was not found. Start the server in LM Studio, then scan again." });
  });

  it("waits for the loopback endpoint and reports success", async () => {
    let calls = 0;
    const spawned: string[] = [];
    const result = await startLocalRuntime({
      name: "Ollama", manualCommand: "ollama serve",
      launch: { command: "/opt/bin/ollama", args: ["serve"], display: "ollama serve" },
      spawn: async (launch) => { spawned.push(`${launch.command} ${launch.args.join(" ")}`); },
      isUp: async () => ++calls >= 3,
      intervalMs: 5,
    });
    assert.deepEqual(result, { started: true });
    assert.deepEqual(spawned, ["/opt/bin/ollama serve"]);
  });

  it("gives a designed failure that names the command to run by hand", async () => {
    const notFound = await startLocalRuntime({ name: "LM Studio", manualCommand: "lms server start", launch: undefined, spawn: async () => undefined, isUp: async () => true });
    assert.deepEqual(notFound, { started: false, message: "LM Studio was not found on this device. Start it yourself with `lms server start`, then scan again." });
    const failed = await startLocalRuntime({
      name: "Ollama", manualCommand: "ollama serve",
      launch: { command: "ollama", args: ["serve"], display: "ollama serve" },
      spawn: async () => { throw new Error("spawn EACCES"); },
      isUp: async () => true,
    });
    assert.equal(failed.started, false);
    assert.match((failed as { message: string }).message, /^Ollama did not start\. spawn EACCES\. Start it yourself with `ollama serve`, then scan again\.$/);
    const silent = await startLocalRuntime({
      name: "Ollama", manualCommand: "ollama serve",
      launch: { command: "ollama", args: ["serve"], display: "ollama serve" },
      spawn: async () => undefined,
      isUp: async () => false,
      timeoutMs: 100, intervalMs: 5,
      host: "127.0.0.1:11434",
    });
    // The loopback host is named, and no proxy is in the path (design and enterprise round).
    assert.equal((silent as { message: string }).message, "Ollama did not answer on 127.0.0.1:11434 within 0.1 seconds. It runs on this device, so no proxy is involved. Start it yourself with `ollama serve`, then scan again.");
  });
});

describe("review round 1 on PR #175", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = originalFetch; });

  it("keeps a remembered hosted choice and only offers the local model (finding 1)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    await writeFile(join(dir, "state.json"), JSON.stringify({ activeProviderId: "anthropic", providerChosenByUser: true, installedAgents: [], runs: [], tenants: [] }));
    const providers = providerCatalog.map((provider) =>
      provider.id === "ollama" ? ollamaReady(["openadminos/openadmin-8b:latest"]) : provider.id === "anthropic" ? claudeReady : { ...provider, status: "not-installed" as const, models: [] });
    const store = createTestAppStateStore({ filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "", tokenStore: { read: async () => "", write: async () => undefined }, providerListFactory: () => providers });
    try {
      const result = await store.scanModels();
      assert.deepEqual(result.outcome, { kind: "local-available", providerId: "ollama", model: "openadminos/openadmin-8b:latest", selectedProviderId: "anthropic" });
      assert.equal((await store.getAppState()).activeProviderId, "anthropic");
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("runs only each CLI's version and sign-in status, and never Copilot's model catalog (finding 2)", { skip: process.platform === "win32" }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-scan-cli-"));
    try {
      const binaries = {
        anthropic: await fakeCli(dir, "claude", 'echo "9.9.9 (Claude Code)"'),
        openai: await fakeCli(dir, "codex", 'echo "codex-cli 9.9.9"'),
        copilot: await fakeCli(dir, "copilot", 'echo "9.9.9"'),
        gemini: await fakeCli(dir, "gemini", 'echo "9.9.9"'),
      } as const;
      for (const [id, binaryPath] of Object.entries(binaries)) {
        await scanProviderCheck(catalog(id), { binaryPath });
      }
      const allowed: Record<string, string[]> = {
        claude: ["--version", "auth status --text"],
        codex: ["--version", "login status"],
        copilot: ["--version"],
        gemini: ["--version"],
      };
      for (const [name, args] of Object.entries(allowed)) {
        const calls = (await readFile(join(dir, `${name}.log`), "utf8")).trim().split("\n");
        for (const call of calls) assert.ok(args.includes(call), `${name} ran "${call}"`);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("loads app state without provider detection while the first-run scan is pending (finding 3)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    const original = process.env.OPENAGENTS_OLLAMA_URL;
    process.env.OPENAGENTS_OLLAMA_URL = "http://10.20.30.40:11434";
    const urls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => { urls.push(String(input)); throw new Error("must not fetch"); }) as typeof fetch;
    let listed = false;
    const store = createTestAppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      // A provider check that never answers must not hold up the first screen.
      providerListFactory: () => { listed = true; return new Promise<ProviderSummary[]>(() => undefined); },
    });
    try {
      const started = Date.now();
      const state = await store.getAppState();
      assert.equal(state.firstRunScanPending, true);
      assert.ok(Date.now() - started < 2_000);
      assert.equal(listed, false);
      assert.deepEqual(urls.filter((url) => !/^http:\/\/(127\.0\.0\.1|localhost)/.test(url)), []);
    } finally {
      if (original === undefined) delete process.env.OPENAGENTS_OLLAMA_URL;
      else process.env.OPENAGENTS_OLLAMA_URL = original;
      store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("does not contact an off-device Ollama even through the shared check (finding 3)", async () => {
    const original = process.env.OPENAGENTS_OLLAMA_URL;
    process.env.OPENAGENTS_OLLAMA_URL = "http://10.20.30.40:11434";
    let fetched = false;
    globalThis.fetch = (async () => { fetched = true; throw new Error("must not fetch"); }) as typeof fetch;
    try {
      const summary = await scanProviderCheck(catalog("ollama"));
      assert.equal(fetched, false);
      assert.equal(scanProbeFromProvider(summary).state, "could-not-check");
    } finally {
      if (original === undefined) delete process.env.OPENAGENTS_OLLAMA_URL;
      else process.env.OPENAGENTS_OLLAMA_URL = original;
    }
  });

  it("kills a CLI that does not answer when the check times out (finding 4)", { skip: process.platform === "win32" }, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-scan-hang-"));
    try {
      const binaryPath = await writeNodeCliFixture(dir, "claude", `
process.once("SIGTERM", () => process.exit(23));
process.stdout.write("ready\\n");
setInterval(() => {}, 1_000);
`, "@anthropic-ai/claude-code/bin/claude.exe");
      const spawn = waitForProviderFixtureSpawn(binaryPath);
      const timeoutMs = 1_500;
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const scan = runScanCheck({
        providerId: "anthropic",
        name: "Claude Code",
        where: "hosted",
        target: "claude --version",
        run: async (signal) => scanProbeFromProvider(await scanProviderCheck(catalog("anthropic"), { signal, binaryPath })),
      }, timeoutMs);
      const child = await Promise.race([
        spawn,
        scan.then(() => assert.fail("The scan finished before spawning the fixture")),
      ]);
      const exit = once(child, "exit");
      try {
        assert.ok(child.stdout);
        const [ready] = await Promise.race([
          once(child.stdout, "data"),
          exit.then(() => assert.fail("The fixture exited before reporting readiness")),
        ]);
        assert.equal(ready, "ready\n");
        t.mock.timers.tick(timeoutMs);
        const probe = await scan;
        assert.equal(probe.state, "could-not-check");
        assert.match(probe.facts[0] ?? "", /did not answer within 1\.5 seconds/);
      } finally {
        // If abort missed the child, teardown exits with the fixture's own code.
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
        await exit;
      }
      assert.deepEqual(await exit, [null, "SIGKILL"], "the scan must kill the hanging CLI before teardown");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("does not count LM Studio with no loaded model as ready (finding 5)", () => {
    const empty: ProviderSummary = { ...catalog("lm-studio"), status: "connected", models: [] };
    const line = scanProbeFromProvider(empty);
    assert.equal(line.ready, false);
    assert.equal(line.summary, "No model yet");
    assert.deepEqual(scanOutcome([empty], { activeProviderId: "ollama", providerChosenByUser: false }), { kind: "nothing" });
  });

  it("reports a failed check as could not check, not as a negative result (finding 7)", async () => {
    process.env.OPENAGENTS_OLLAMA_URL = "http://127.0.0.1:11434";
    globalThis.fetch = (async () => new Response("unavailable", { status: 503 })) as typeof fetch;
    const http = scanProbeFromProvider(await scanProviderCheck(catalog("ollama")));
    assert.equal(http.state, "could-not-check");
    const cli = scanProbeFromProvider({ ...catalog("anthropic"), status: "error", detail: "Claude Code could not be checked.", models: [], cli: { state: "request-failed" } });
    assert.equal(cli.state, "could-not-check");
    assert.deepEqual(cli.facts, ["Claude Code could not be checked."]);
    const signedOut = scanProbeFromProvider({ ...catalog("anthropic"), status: "error", models: [], cli: { state: "signed-out" } });
    assert.equal(signedOut.state, "found");
    assert.equal(signedOut.summary, "Installed, not signed in");
  });
});

describe("one scan at a time (review round 1, finding L)", () => {
  it("shares a scan that is already running instead of starting a second set of checks", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    let listed = 0;
    const store = createTestAppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      providerListFactory: async () => {
        listed += 1;
        await new Promise((resolve) => setTimeout(resolve, 30));
        return providerCatalog.map((provider) => ({ ...provider, status: "not-installed" as const, models: [] }));
      },
    });
    try {
      const [first, second] = await Promise.all([store.scanModels(), store.scanModels()]);
      assert.equal(first, second);
      const checks = first.probes.length;
      assert.equal(listed, checks, "each check ran once");
      await store.scanModels();
      assert.equal(listed, checks * 2, "a later scan runs again");
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("startup while the first-run scan is pending (review round 2, items 2 and A)", () => {
  it("runs no provider detection outside the scan: app state, Office, listing, model choice, tests and the Chat preview", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    let listed = 0;
    // Every check reads the injected list, and the local endpoints are pinned
    // to loopback, so neither the host's CLIs nor its environment decide
    // what the scan checks.
    const original = { ollama: process.env.OPENAGENTS_OLLAMA_URL, host: process.env.OLLAMA_HOST, lm: process.env.OPENADMINOS_LM_STUDIO_URL };
    stubLoopbackConnectionRefused();
    process.env.OPENAGENTS_OLLAMA_URL = "http://127.0.0.1:9";
    process.env.OPENADMINOS_LM_STUDIO_URL = "http://127.0.0.1:9/v1";
    // A pinned Gemini CLI spy: any spawn writes its arguments.
    let geminiLog: string | undefined;
    if (process.platform !== "win32") {
      geminiLog = join(dir, "gemini.log");
      process.env.OPENADMINOS_GEMINI_BINARY = await fakeCli(dir, "gemini", "echo 9.9.9");
    }
    let llmBuilt = 0;
    const store = createTestAppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      providerListFactory: () => { listed += 1; return providerCatalog.map((provider) => ({ ...provider, status: "connected" as const, models: ["m"] })); },
      llmFactory: () => {
        llmBuilt += 1;
        return { available: true, defaultModel: "m", async complete() { return { text: "ok", model: "m" }; }, async *stream() { yield { delta: "", accumulated: "", done: true, model: "m" }; } };
      },
    });
    try {
      const state = await store.getAppState();
      assert.equal(state.firstRunScanPending, true);
      // Never-checked providers are "not checked", never available (item C).
      assert.ok(state.providers.every((provider) => provider.status === "not-checked"));
      await store.tickOffice().catch(() => undefined);
      const providers = await store.listProviders();
      assert.ok(providers.every((provider) => provider.status === "not-checked"));
      await store.testProvider("ollama").catch(() => undefined);
      // Gemini is "not checked" here: no test prompt and no CLI spawn while the scan is pending (Muse round 3, M1).
      const gemini = await store.testProvider("gemini");
      assert.equal(gemini.ok, false);
      assert.match(gemini.message ?? "", /first-launch scan is still checking/);
      assert.equal(llmBuilt, 0, "no model was built for a test prompt");
      if (geminiLog) await assert.rejects(() => readFile(geminiLog, "utf8"), "the Gemini CLI was never started");
      await store.setActiveModel("ollama", null).catch(() => undefined);
      await store.previewIntuneChatSend({ content: "Explain Windows Autopatch rings" }).catch(() => undefined);
      assert.equal(listed, 0, "no caller ran provider detection while the scan is pending");

      // The scan itself checks, and listing then serves its results: what
      // the scan checked as it found it, the rest (Apple Intelligence off
      // macOS) still not checked. Listing runs no detection of its own.
      const result = await store.scanModels();
      const afterScan = listed;
      assert.ok(afterScan > 0);
      const checked = new Set(result.probes.map((probe) => probe.providerId));
      assert.deepEqual(
        [...checked].sort(),
        providerCatalog.map((provider) => provider.id).filter((id) => id !== "windows-ai" || process.platform === "win32").filter((id) => id !== "apple-foundation" || process.platform === "darwin").sort(),
      );
      for (const provider of await store.listProviders()) {
        assert.equal(provider.status, checked.has(provider.id) ? "connected" : "not-checked", provider.id);
      }
      assert.equal(listed, afterScan);
    } finally {
      for (const [key, value] of [["OPENAGENTS_OLLAMA_URL", original.ollama], ["OLLAMA_HOST", original.host], ["OPENADMINOS_LM_STUDIO_URL", original.lm]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  it("tests a provider only from a real ready status (Muse round 3, M1)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    await writeFile(join(dir, "state.json"), JSON.stringify({ installedAgents: [], runs: [], tenants: [] }));
    let built = 0;
    const statuses: Record<string, ProviderSummary["status"]> = {};
    let geminiLog: string | undefined;
    if (process.platform !== "win32") {
      geminiLog = join(dir, "gemini.log");
      process.env.OPENADMINOS_GEMINI_BINARY = await fakeCli(dir, "gemini", "echo 9.9.9");
    }
    const store = createTestAppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      providerListFactory: () => providerCatalog.map((provider) => ({
        ...provider, status: statuses[provider.id] ?? "connected", models: statuses[provider.id] === "not-installed" ? [] : ["m"],
      })),
      llmFactory: () => {
        built += 1;
        return { available: true, defaultModel: "m", async complete() { return { text: "ok", model: "m" }; }, async *stream() { yield { delta: "", accumulated: "", done: true, model: "m" }; } };
      },
    });
    try {
      for (const status of ["not-checked", "not-installed", "error"] as const) {
        statuses.ollama = status;
        assert.equal((await store.testProvider("ollama")).ok, false, status);
      }
      statuses.gemini = "not-checked";
      assert.equal((await store.testProvider("gemini")).ok, false, "a Gemini that was not checked is not tested");
      assert.equal(built, 0);
      if (geminiLog) await assert.rejects(() => readFile(geminiLog, "utf8"), "the Gemini CLI was never started");
      // An installed Gemini, also after a failed request, is tested: that is how its sign-in is confirmed.
      if (geminiLog) {
        statuses.gemini = "error";
        await store.testProvider("gemini");
        assert.ok((await readFile(geminiLog, "utf8")).split("\n").some((line) => line && line !== "--version"), "the test prompt reached the Gemini CLI");
      }
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
});

describe("the scan names the model Chat uses (review round 3, item 6)", () => {
  const ollama = { ...providerCatalog.find((provider) => provider.id === "ollama")!, status: "connected" as const, models: ["qwen3:8b", "openadminos/openadmin-8b:latest", "llama3.1:8b"], defaultModel: "qwen3:8b" };

  it("keeps the saved model for the active provider, also when OpenAdmin 8B is installed", () => {
    const outcome = scanOutcome([ollama], { activeProviderId: "ollama", providerChosenByUser: true, activeModelByProviderId: { ollama: "llama3.1:8b" } });
    assert.deepEqual(outcome, { kind: "local-ready", providerId: "ollama", model: "llama3.1:8b" });
  });

  it("names the provider default when the admin chose the provider but no model", () => {
    const outcome = scanOutcome([ollama], { activeProviderId: "ollama", providerChosenByUser: true });
    assert.deepEqual(outcome, { kind: "local-ready", providerId: "ollama", model: "qwen3:8b" });
  });

  it("prefers OpenAdmin 8B only when no model was chosen and the scan sets it", () => {
    assert.deepEqual(scanOutcome([ollama], { activeProviderId: "ollama", providerChosenByUser: false }), { kind: "local-ready", providerId: "ollama", model: "openadminos/openadmin-8b:latest" });
    assert.deepEqual(scanOutcome([ollama], { activeProviderId: "anthropic", providerChosenByUser: false }), { kind: "local-selected", providerId: "ollama", model: "openadminos/openadmin-8b:latest" });
  });

  it("falls back to the provider default when the saved model is gone, as Chat does", () => {
    const outcome = scanOutcome([ollama], { activeProviderId: "ollama", providerChosenByUser: true, activeModelByProviderId: { ollama: "removed:7b" } });
    assert.deepEqual(outcome, { kind: "local-ready", providerId: "ollama", model: "qwen3:8b" });
  });

  it("applies it in the store: the outcome and Chat name the same saved model", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    await writeFile(join(dir, "state.json"), JSON.stringify({
      activeProviderId: "ollama", providerChosenByUser: true, activeModelByProviderId: { ollama: "llama3.1:8b" },
      installedAgents: [], runs: [], tenants: [], firstRunScan: "pending",
    }));
    const store = createTestAppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      providerListFactory: () => providerCatalog.map((provider) => provider.id === "ollama" ? ollama : { ...provider, status: "not-installed" as const, models: [] }),
    });
    try {
      const result = await store.scanModels();
      assert.equal((result.outcome as { model?: string }).model, "llama3.1:8b");
      // Chat resolves its model the same way from app state.
      const state = await store.getAppState();
      assert.equal(resolveProviderDefaultModel(state.providers.find((provider) => provider.id === "ollama"), state.activeModelByProviderId).model, "llama3.1:8b");
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
});

describe("failed checks are could not check for every provider (review round 3, item 5)", () => {
  it("maps a failed check to could not check with its reason, before any provider-specific negative", () => {
    for (const provider of providerCatalog) {
      const probe = scanProbeFromProvider({ ...provider, status: "error", checkFailed: true, detail: `${provider.name} failed this check.`, models: [] }, { installedOnDisk: true });
      assert.equal(probe.state, "could-not-check", provider.id);
      assert.deepEqual(probe.facts, [`${provider.name} failed this check.`], provider.id);
    }
  });

  it("reports an Azure OpenAI endpoint that is not a URL as could not check, with its detail", () => {
    const azure = providerCatalog.find((provider) => provider.id === "azure-openai")!;
    const summary = checkAzureOpenAI(azure, { endpoint: "not a url", deployment: "gpt", apiVersion: "2024-10-21", hasKey: true });
    const probe = scanProbeFromProvider(summary);
    assert.equal(probe.state, "could-not-check");
    assert.match(probe.facts.join(" "), /not a valid URL/);
  });

  it("reports an Apple helper that fails as could not check, end to end through the scan", { skip: process.platform !== "darwin" }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-apple-"));
    process.env.OPENADMINOS_APPLE_FOUNDATION_HELPER = await fakeCli(dir, "helper", "/bin/cat >/dev/null\necho 'not json'\nexit 3");
    const store = new AppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      managedPolicy: onlyScanProviders("apple-foundation"),
    });
    try {
      const apple = (await store.scanModels()).probes.find((probe) => probe.providerId === "apple-foundation");
      assert.equal(apple?.state, "could-not-check", apple?.summary);
      assert.notEqual(apple?.summary, "Not available");
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
});

describe("a manual scan in a completed profile (review round 4, item 1)", () => {
  const completedProfile = async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    await writeFile(join(dir, "state.json"), JSON.stringify({ installedAgents: [], runs: [], tenants: [], activeProviderId: "anthropic", providerChosenByUser: true }));
    return dir;
  };

  it("serves the scan's results afterwards: no unrestricted listing until Refresh providers", async () => {
    const dir = await completedProfile();
    let listed = 0;
    const store = createTestAppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      providerListFactory: () => { listed += 1; return providerCatalog.map((provider) => ({ ...provider, status: "not-installed" as const, models: [] })); },
    });
    try {
      assert.equal((await store.getAppState()).firstRunScanPending, undefined, "the first run is complete");
      await store.scanModels();
      const afterScan = listed;
      await store.getAppState();
      await store.listProviders();
      await store.tickOffice().catch(() => undefined);
      assert.equal(listed, afterScan, "nothing listed providers in full after Scan again");
      await store.refreshProviders();
      await store.listProviders();
      assert.equal(listed, afterScan + 1);
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  it("never contacts an off-device endpoint the scan named not contacted, after Scan again", async () => {
    const dir = await completedProfile();
    const original = { ollama: process.env.OPENAGENTS_OLLAMA_URL, host: process.env.OLLAMA_HOST, lm: process.env.OPENADMINOS_LM_STUDIO_URL };
    process.env.OPENAGENTS_OLLAMA_URL = "http://10.255.255.1:11434";
    delete process.env.OLLAMA_HOST;
    process.env.OPENADMINOS_LM_STUDIO_URL = "http://10.255.255.1:1234/v1";
    const realFetch = globalThis.fetch;
    const contacted: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("10.255.255.1")) {
        contacted.push(url);
        throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
      }
      return realFetch(input, init);
    }) as typeof fetch;
    const store = new AppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      managedPolicy: onlyScanProviders("ollama", "lm-studio"),
    });
    try {
      const result = await store.scanModels();
      assert.equal(result.probes.length, 2);
      assert.ok(result.probes.every((probe) => probe.notContacted));
      await store.getAppState();
      await store.listProviders();
      assert.deepEqual(contacted, [], "no network probe reached the off-device endpoints");
    } finally {
      globalThis.fetch = realFetch;
      for (const [key, value] of [["OPENAGENTS_OLLAMA_URL", original.ollama], ["OLLAMA_HOST", original.host], ["OPENADMINOS_LM_STUDIO_URL", original.lm]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
});

describe("a check that times out is served as could not check (Muse round 5, B)", () => {
  it("lists a timed-out provider as a failed check with the scan row's reason, never as not checked", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    await writeFile(join(dir, "state.json"), JSON.stringify({ installedAgents: [], runs: [], tenants: [], firstRunScan: "pending" }));
    const store = createTestAppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      // Codex never answers; the others answer at once.
      providerListFactory: async () => {
        const list = providerCatalog.map((provider) => ({ ...provider, status: "not-installed" as const, models: [] }));
        return list;
      },
    });
    const originalChecks = (store as unknown as { modelScanChecks: (found: Map<ProviderId, ProviderSummary>) => Promise<ModelScanCheck[]> }).modelScanChecks.bind(store);
    Object.assign(store, {
      modelScanChecks: async (found: Map<ProviderId, ProviderSummary>) =>
        (await originalChecks(found)).map((check) => (check.providerId === "openai" ? { ...check, run: () => new Promise<never>(() => undefined) } : check)),
    });
    try {
      const result = await store.scanModels();
      const row = result.probes.find((probe) => probe.providerId === "openai")!;
      assert.equal(row.state, "could-not-check");
      const listed = (await store.listProviders()).find((provider) => provider.id === "openai")!;
      assert.notEqual(listed.status, "not-checked");
      assert.equal(listed.checkFailed, true);
      assert.equal(listed.detail, row.facts[0]);
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
});

describe("an endpoint the scan did not contact is served as not contacted (PR #204 review round 1)", () => {
  it("lists an off-device LM Studio as off the device and not contacted, and contacts nothing there, also after a Retry", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    await writeFile(join(dir, "state.json"), JSON.stringify({ installedAgents: [], runs: [], tenants: [], firstRunScan: "pending" }));
    const original = process.env.OPENADMINOS_LM_STUDIO_URL;
    process.env.OPENADMINOS_LM_STUDIO_URL = "http://10.255.255.1:1234/v1";
    const realFetch = globalThis.fetch;
    const contacted: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("10.255.255.1")) contacted.push(url);
      return realFetch(input, init);
    }) as typeof fetch;
    const store = createTestAppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      providerListFactory: async () => providerCatalog.map((provider) => ({ ...provider, status: "not-installed" as const, models: [] })),
    });
    try {
      const result = await store.scanModels();
      assert.equal(result.probes.find((probe) => probe.providerId === "lm-studio")!.notContacted, true);
      const listed = (await store.listProviders()).find((provider) => provider.id === "lm-studio")!;
      assert.equal(listed.notContacted, true);
      assert.equal(listed.isLocal, false);
      assert.equal(listed.checkFailed, true);
      // Settings reads the same summary: its description does not say prompts stay here (Sol round 4, P3).
      assert.match(listed.description, /outside this device\. Tenant prompts leave this device/);
      // Chat's Retry on another provider checks only that one: still nothing off the device (Sol rounds 2 and 3).
      await store.completeFirstRunScan({ microsoftStepPending: false });
      await store.recheckProvider("ollama");
      assert.equal((await store.listProviders()).find((provider) => provider.id === "lm-studio")!.notContacted, true);
      // A recheck of the refused endpoint itself is refused, not contacted.
      await assert.rejects(store.recheckProvider("lm-studio"), /outside this device|only checks this device/);
      assert.deepEqual(contacted, []);
    } finally {
      globalThis.fetch = realFetch;
      if (original === undefined) delete process.env.OPENADMINOS_LM_STUDIO_URL;
      else process.env.OPENADMINOS_LM_STUDIO_URL = original;
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
});

describe("an Ollama on this device that redirects its model list (PR #204 review round 5)", () => {
  it("is a failed check with the reason, and nothing reaches the redirect target", async () => {
    const { createServer } = await import("node:http");
    let hits = 0;
    const target = createServer((_request, response) => {
      hits += 1;
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ models: [{ name: "llama3" }] }));
    });
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
    const targetPort = (target.address() as { port: number }).port;
    const origin = createServer((request, response) => {
      response.writeHead(307, { location: `http://127.0.0.1:${targetPort}${request.url ?? "/"}` }).end();
    });
    await new Promise<void>((resolve) => origin.listen(0, "127.0.0.1", resolve));
    const original = { ollama: process.env.OPENAGENTS_OLLAMA_URL, host: process.env.OLLAMA_HOST };
    process.env.OPENAGENTS_OLLAMA_URL = `http://127.0.0.1:${(origin.address() as { port: number }).port}`;
    delete process.env.OLLAMA_HOST;
    try {
      const summary = await checkOllama(providerCatalog.find((provider) => provider.id === "ollama")!, { localOnly: true });
      assert.equal(summary.checkFailed, true);
      assert.deepEqual(summary.models, []);
      assert.match(summary.detail ?? "", /answered with a redirect to another address/);
      assert.equal(hits, 0);
    } finally {
      for (const [key, value] of [["OPENAGENTS_OLLAMA_URL", original.ollama], ["OLLAMA_HOST", original.host]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      await Promise.all([new Promise((resolve) => origin.close(resolve)), new Promise((resolve) => target.close(resolve))]);
    }
  });
});

describe("an Ollama whose capability read redirects, and Start against a redirecting runtime (PR #204 review round 6)", () => {
  async function servers(origin: (request: import("node:http").IncomingMessage, response: import("node:http").ServerResponse, target: string) => void) {
    const { createServer } = await import("node:http");
    let hits = 0;
    const target = createServer((_request, response) => {
      hits += 1;
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ capabilities: ["completion"], data: [] }));
    });
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
    const targetUrl = `http://127.0.0.1:${(target.address() as { port: number }).port}`;
    const front = createServer((request, response) => origin(request, response, targetUrl));
    await new Promise<void>((resolve) => front.listen(0, "127.0.0.1", resolve));
    return {
      url: `http://127.0.0.1:${(front.address() as { port: number }).port}`,
      hits: () => hits,
      close: () => Promise.all([new Promise((resolve) => front.close(resolve)), new Promise((resolve) => target.close(resolve))]),
    };
  }

  it("shows the redirect as the reason when the only model's capability read redirects", async () => {
    const pair = await servers((request, response, target) => {
      if (request.url === "/api/tags") {
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ models: [{ name: "redirected-model:1" }] }));
        return;
      }
      response.writeHead(307, { location: `${target}${request.url ?? "/"}` }).end();
    });
    const original = { ollama: process.env.OPENAGENTS_OLLAMA_URL, host: process.env.OLLAMA_HOST };
    process.env.OPENAGENTS_OLLAMA_URL = pair.url;
    delete process.env.OLLAMA_HOST;
    try {
      const summary = await checkOllama(providerCatalog.find((provider) => provider.id === "ollama")!, { localOnly: true });
      assert.equal(summary.checkFailed, true);
      assert.match(summary.detail ?? "", /answered with a redirect to another address/);
      assert.equal(pair.hits(), 0);
    } finally {
      for (const [key, value] of [["OPENAGENTS_OLLAMA_URL", original.ollama], ["OLLAMA_HOST", original.host]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      await pair.close();
    }
  });

  it("keeps the redirect reason when another model's capabilities were verified (Muse round 5)", async () => {
    const pair = await servers((request, response, target) => {
      if (request.url === "/api/tags") {
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ models: [{ name: "good-model:1" }, { name: "redirected-model:1" }] }));
        return;
      }
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        if (body.includes("good-model")) response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ capabilities: ["completion"] }));
        else response.writeHead(307, { location: `${target}/api/show` }).end();
      });
    });
    const original = { ollama: process.env.OPENAGENTS_OLLAMA_URL, host: process.env.OLLAMA_HOST };
    process.env.OPENAGENTS_OLLAMA_URL = pair.url;
    delete process.env.OLLAMA_HOST;
    try {
      const summary = await checkOllama(providerCatalog.find((provider) => provider.id === "ollama")!, { localOnly: true });
      assert.deepEqual(summary.models, ["good-model:1"]);
      assert.match(summary.detail ?? "", /answered with a redirect to another address/);
      const probe = scanProbeFromProvider(summary);
      assert.equal(probe.ready, true);
      assert.match(summary.capabilityWarning ?? "", /answered with a redirect to another address/);
      assert.equal(probe.warning, summary.capabilityWarning);
      assert.equal(pair.hits(), 0);
    } finally {
      for (const [key, value] of [["OPENAGENTS_OLLAMA_URL", original.ollama], ["OLLAMA_HOST", original.host]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      await pair.close();
    }
  });

  it("does not start or accept a runtime whose address answers with a redirect, and says why", async () => {
    const pair = await servers((request, response, target) => response.writeHead(307, { location: `${target}${request.url ?? "/"}` }).end());
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    await writeFile(join(dir, "state.json"), JSON.stringify({ installedAgents: [], runs: [], tenants: [] }));
    const original = process.env.OPENADMINOS_LM_STUDIO_URL;
    process.env.OPENADMINOS_LM_STUDIO_URL = `${pair.url}/v1`;
    const store = new AppStateStore({ filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "", tokenStore: { read: async () => "", write: async () => undefined } });
    try {
      const result = await store.startLocalRuntime("lm-studio");
      assert.equal(result.started, false);
      assert.match(result.message ?? "", /LM Studio at .* answered with a redirect to another address/);
      assert.equal(pair.hits(), 0);
    } finally {
      if (original === undefined) delete process.env.OPENADMINOS_LM_STUDIO_URL;
      else process.env.OPENADMINOS_LM_STUDIO_URL = original;
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      await pair.close();
    }
  });
});

describe("checking one provider again from Chat (PR #204 review round 3)", () => {
  it("checks a local runtime local only, so an endpoint set outside this device after the scan is not contacted (round 4, P1)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    await writeFile(join(dir, "state.json"), JSON.stringify({ installedAgents: [], runs: [], tenants: [], firstRunScan: "pending" }));
    const original = process.env.OPENADMINOS_LM_STUDIO_URL;
    // On this device at scan time, and nothing listens there.
    stubLoopbackConnectionRefused();
    process.env.OPENADMINOS_LM_STUDIO_URL = "http://127.0.0.1:9/v1";
    const realFetch = globalThis.fetch;
    const contacted: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("10.255.255.1")) {
        contacted.push(url);
        throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
      }
      return realFetch(input, init);
    }) as typeof fetch;
    const store = new AppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      managedPolicy: onlyScanProviders("lm-studio"),
    });
    try {
      await store.scanModels();
      await store.completeFirstRunScan({ microsoftStepPending: false });
      process.env.OPENADMINOS_LM_STUDIO_URL = "http://10.255.255.1:1234/v1";
      await store.recheckProvider("lm-studio");
      const listed = (await store.listProviders()).find((provider) => provider.id === "lm-studio")!;
      assert.equal(listed.notContacted, true);
      assert.equal(listed.isLocal, false);
      // Settings reads the same summary: it says prompts would leave this device (Muse round 4, P3-2).
      assert.match(listed.description, /outside this device\. Tenant prompts leave this device/);
      assert.deepEqual(contacted, []);
    } finally {
      globalThis.fetch = realFetch;
      if (original === undefined) delete process.env.OPENADMINOS_LM_STUDIO_URL;
      else process.env.OPENADMINOS_LM_STUDIO_URL = original;
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  it("keeps the other providers' results, such as a signed-in Copilot, and leaves the active provider alone", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    await writeFile(join(dir, "state.json"), JSON.stringify({ installedAgents: [], runs: [], tenants: [], activeProviderId: "anthropic", providerChosenByUser: true }));
    const checked: ProviderId[] = [];
    const store = createTestAppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      providerListFactory: async () => {
        const list = providerCatalog.map((provider) => ({ ...provider, status: "not-installed" as const, models: [] as string[] }));
        checked.push(...list.map((provider) => provider.id));
        return list;
      },
    });
    try {
      await store.scanModels();
      // Copilot's sign-in was confirmed after the scan, when the admin selected or tested it.
      const served = (store as unknown as { modelScanProviders: Map<ProviderId, ProviderSummary> }).modelScanProviders;
      const copilot: ProviderSummary = { ...providerCatalog.find((provider) => provider.id === "copilot")!, status: "connected", models: ["gpt-5"], cli: { state: "ready" } };
      served.set("copilot", copilot);
      await store.recheckProvider("lm-studio");
      const listed = await store.listProviders();
      assert.deepEqual(listed.find((provider) => provider.id === "copilot"), copilot);
      assert.equal(listed.find((provider) => provider.id === "lm-studio")!.status, "not-installed");
      assert.equal((await store.getAppState()).activeProviderId, "anthropic");
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  it("checks nothing itself outside served scan results, because the app state read that follows checks every provider (round 5)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    await writeFile(join(dir, "state.json"), JSON.stringify({ installedAgents: [], runs: [], tenants: [] }));
    let listings = 0;
    const store = createTestAppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      providerListFactory: async () => {
        listings += 1;
        return providerCatalog.map((provider) => ({ ...provider, status: "not-installed" as const, models: [] }));
      },
    });
    try {
      await store.recheckProvider("lm-studio");
      assert.equal(listings, 0);
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  it("refuses while the first-launch scan is pending, so nothing but the scan checks", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    await writeFile(join(dir, "state.json"), JSON.stringify({ installedAgents: [], runs: [], tenants: [], firstRunScan: "pending" }));
    const store = new AppStateStore({ filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "", tokenStore: { read: async () => "", write: async () => undefined } });
    try {
      await assert.rejects(store.recheckProvider("ollama"), /first-launch scan is still checking/);
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
});

describe("reads that overlap a manual scan (review round 5, item 1)", () => {
  it("contacts no off-device endpoint while Scan again runs in a completed profile", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    await writeFile(join(dir, "state.json"), JSON.stringify({ installedAgents: [], runs: [], tenants: [], activeProviderId: "anthropic", providerChosenByUser: true }));
    // LM Studio on this device answers slowly, which keeps the scan running.
    const { createServer } = await import("node:http");
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const slow = createServer((_request, response) => { void held.then(() => response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [] }))); });
    await new Promise<void>((resolve) => slow.listen(0, "127.0.0.1", resolve));
    const original = { ollama: process.env.OPENAGENTS_OLLAMA_URL, host: process.env.OLLAMA_HOST, lm: process.env.OPENADMINOS_LM_STUDIO_URL };
    process.env.OPENAGENTS_OLLAMA_URL = "http://10.255.255.1:11434";
    delete process.env.OLLAMA_HOST;
    process.env.OPENADMINOS_LM_STUDIO_URL = `http://127.0.0.1:${(slow.address() as { port: number }).port}/v1`;
    const realFetch = globalThis.fetch;
    const contacted: string[] = [];
    let lmStudioAsked: (() => void) | undefined;
    const asked = new Promise<void>((resolve) => { lmStudioAsked = resolve; });
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("10.255.255.1")) {
        contacted.push(url);
        throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
      }
      if (url.endsWith("/v1/models")) lmStudioAsked?.();
      return realFetch(input, init);
    }) as typeof fetch;
    const store = new AppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      managedPolicy: onlyScanProviders("ollama", "lm-studio"),
    });
    try {
      const scan = store.scanModels();
      await asked;
      // The scan is still waiting on LM Studio: background reads happen now.
      await store.getAppState();
      await store.listProviders();
      await store.tickOffice().catch(() => undefined);
      assert.deepEqual(contacted, [], "no read during the scan contacted the off-device endpoint");
      release?.();
      await scan;
      assert.deepEqual(contacted, []);
    } finally {
      release?.();
      globalThis.fetch = realFetch;
      for (const [key, value] of [["OPENAGENTS_OLLAMA_URL", original.ollama], ["OLLAMA_HOST", original.host], ["OPENADMINOS_LM_STUDIO_URL", original.lm]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      slow.closeAllConnections?.();
      await new Promise<void>((resolve) => slow.close(() => resolve()));
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
});

it("shows Codex recovery details from sign-in detection and the Settings smoke test", { skip: process.platform === "win32" }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-codex-test-"));
  const filePath = join(dir, "state.json");
  const signedInMarker = join(dir, "signed-in");
  await writeFile(filePath, JSON.stringify({ installedAgents: [], runs: [], tenants: [] }));
  const binaryPath = await fakeCli(dir, "codex", `case "$1" in
  --version) echo "codex-cli 9.9.9" ;;
  login)
    if [ -f "${signedInMarker}" ]; then exit 0; fi
    echo "Not logged in." >&2
    exit 1 ;;
  exec)
    cat >/dev/null
    echo '{"type":"turn.failed","error":{"message":"HTTP 403: Workspace policy disabled Codex."}}'
    exit 1 ;;
esac
`);
  const originalBinary = process.env.OPENADMINOS_CODEX_BINARY;
  const originalCodexHome = process.env.CODEX_HOME;
  process.env.OPENADMINOS_CODEX_BINARY = binaryPath;
  process.env.CODEX_HOME = dir;
  const store = createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "", tokenStore: { read: async () => "", write: async () => undefined },
    providerListFactory: async () => [await checkCodex(catalog("openai"), { binaryPath })],
  });
  try {
    const signedOut = await store.testProvider("openai");
    assert.equal(signedOut.ok, false);
    assert.match(signedOut.message ?? "", /Run `codex login` in a terminal/);

    await writeFile(signedInMarker, "");
    const denied = await store.testProvider("openai");
    assert.equal(denied.ok, false);
    assert.match(denied.message ?? "", /Ask your workspace admin to allow Codex/);
  } finally {
    if (originalBinary === undefined) delete process.env.OPENADMINOS_CODEX_BINARY;
    else process.env.OPENADMINOS_CODEX_BINARY = originalBinary;
    if (originalCodexHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = originalCodexHome;
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

describe("Gemini Test refreshes what listing serves (review round 4, item 2)", { skip: process.platform === "win32" }, () => {
  const run = async (succeeds: boolean) => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-gemini-test-"));
    await writeFile(join(dir, "state.json"), JSON.stringify({ installedAgents: [], runs: [], tenants: [] }));
    const request = succeeds
      ? [
          "/bin/cat >/dev/null",
          `echo '{"type":"init","model":"gemini-test"}'`,
          `echo '{"type":"message","role":"assistant","content":"OPENADMINOS_PROVIDER_OK"}'`,
          `echo '{"type":"result","status":"success"}'`,
        ].join("\n")
      : "/bin/cat >/dev/null\necho 'Error: not logged in. Please login.' >&2\nexit 1";
    process.env.OPENADMINOS_GEMINI_BINARY = await fakeCli(dir, "gemini", `if [ "$1" = "--version" ]; then echo 0.60.0; exit 0; fi\n${request}`);
    const store = new AppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      managedPolicy: onlyScanProviders("gemini"),
    });
    const gemini = async () => (await store.listProviders()).find((provider) => provider.id === "gemini")!;
    try {
      await store.scanModels();
      assert.equal((await gemini()).status, "available", "found installed, sign-in not confirmed");
      const result = await store.testProvider("gemini");
      assert.equal(result.ok, succeeds, result.message);
      return await gemini();
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  };

  describe("with an inherited Gemini override", () => {
    const inherited = process.env.OPENADMINOS_GEMINI_BINARY;
    before(() => {
      process.env.OPENADMINOS_GEMINI_BINARY = join(tmpdir(), "unregistered-gemini");
    });
    after(() => {
      if (inherited === undefined) delete process.env.OPENADMINOS_GEMINI_BINARY;
      else process.env.OPENADMINOS_GEMINI_BINARY = inherited;
    });

    it("clears the override before checking Gemini with the pinned fixture", async () => {
      assert.equal(process.env.OPENADMINOS_GEMINI_BINARY, undefined);
      assert.equal((await run(true)).status, "connected");
    });
  });

  it("shows what a failed Test found", async () => {
    const after = await run(false);
    assert.equal(after.status, "error");
    assert.equal(after.cli?.state, "signed-out");
  });
});

describe("after the first-run scan (review round 3, item 1)", () => {
  it("leaves the scan by every exit without discovery, and checks a provider in full only when the admin acts on it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    let listed = 0;
    let generation = 0;
    const original = { ollama: process.env.OPENAGENTS_OLLAMA_URL, host: process.env.OLLAMA_HOST, lm: process.env.OPENADMINOS_LM_STUDIO_URL };
    stubLoopbackConnectionRefused();
    process.env.OPENAGENTS_OLLAMA_URL = "http://127.0.0.1:9";
    process.env.OPENADMINOS_LM_STUDIO_URL = "http://127.0.0.1:9/v1";
    const store = createTestAppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      providerListFactory: () => {
        listed += 1;
        return providerCatalog.map((provider) => ({ ...provider, status: "connected" as const, models: ["m"], detail: `check ${generation}` }));
      },
      llmFactory: () => ({
        available: true, defaultModel: "m",
        async complete() { return { text: "ok", model: "m" }; },
        async *stream() { yield { delta: "ok", accumulated: "ok", done: true, model: "m" }; },
      }),
    });
    const detail = async (id: string) => (await store.listProviders()).find((provider) => provider.id === id)?.detail;
    try {
      await store.scanModels();
      const afterScan = listed;
      // Every exit: Continue to Chat, Open chat with a local model, then what runs in the background.
      await store.completeFirstRunScan();
      await store.getAppState();
      await store.setActiveProviderAndModel("ollama", "m");
      await store.tickOffice().catch(() => undefined);
      await store.setActiveModel("ollama", "m").catch(() => undefined);
      assert.equal(listed, afterScan, "no exit and no background caller ran provider detection");
      assert.equal(await detail("anthropic"), "check 0");

      // Testing and selecting are explicit actions: that provider alone is checked again.
      generation = 1;
      await store.testProvider("anthropic");
      assert.equal(listed, afterScan + 1);
      assert.equal(await detail("anthropic"), "check 1");
      assert.equal(await detail("openai"), "check 0");
      generation = 2;
      await store.setActiveProvider("openai");
      assert.equal(listed, afterScan + 2);
      assert.equal(await detail("openai"), "check 2");
      assert.equal(await detail("ollama"), "check 0");

      // Refresh providers in Settings checks every provider in full again.
      await store.refreshProviders();
      const providers = await store.listProviders();
      assert.ok(providers.every((provider) => provider.detail === "check 2"));
      assert.equal(listed, afterScan + 3);
    } finally {
      for (const [key, value] of [["OPENAGENTS_OLLAMA_URL", original.ollama], ["OLLAMA_HOST", original.host], ["OPENADMINOS_LM_STUDIO_URL", original.lm]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
});

describe("review round 2: coordination and Start (items 3, 7, B)", () => {
  const fresh = async (onList?: () => void) => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    const store = createTestAppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      providerListFactory: async () => {
        onList?.();
        await new Promise((resolve) => setTimeout(resolve, 20));
        return providerCatalog.map((provider) => ({ ...provider, status: "not-installed" as const, models: [] }));
      },
    });
    // A fresh store can still be writing its first state file when a test ends; retry the removal.
    return { store, cleanup: async () => { store.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } };
  };

  it("sends every progress event to each caller of a shared scan, including one that joins late (B)", async () => {
    const { store, cleanup } = await fresh();
    try {
      const first: string[] = [];
      const second: string[] = [];
      const a = store.scanModels((probe) => first.push(`${probe.providerId}:${probe.state}`));
      await new Promise((resolve) => setTimeout(resolve, 5));
      const b = store.scanModels((probe) => second.push(`${probe.providerId}:${probe.state}`));
      const [ra, rb] = await Promise.all([a, b]);
      assert.equal(ra, rb);
      assert.deepEqual(new Set(second), new Set(first));
      assert.ok(first.length >= ra.probes.length * 2);
    } finally {
      await cleanup();
    }
  });

  it("numbers every scan and Retry completion so a window can ignore an older one (7)", async () => {
    const { store, cleanup } = await fresh();
    try {
      const scan = await store.scanModels();
      const [retry, again] = await Promise.all([store.retryModelScanProbe("anthropic"), store.scanModels()]);
      assert.ok(typeof scan.generation === "number");
      assert.equal(retry.generation, scan.generation! + 1, "the Retry was queued first");
      assert.equal(again.generation, scan.generation! + 2, "the scan ran after it, never alongside");
    } finally {
      await cleanup();
    }
  });

  it("returns a failed Start without scanning again", async () => {
    let listed = 0;
    const { store, cleanup } = await fresh(() => { listed += 1; });
    const original = process.env.OPENAGENTS_OLLAMA_URL;
    process.env.OPENAGENTS_OLLAMA_URL = "http://10.20.30.40:11434";
    try {
      const result = await store.startLocalRuntime("ollama");
      assert.equal(result.started, false);
      assert.match(result.message ?? "", /outside this device/);
      assert.equal(result.scan, undefined);
      assert.equal(listed, 0);
    } finally {
      if (original === undefined) delete process.env.OPENAGENTS_OLLAMA_URL;
      else process.env.OPENAGENTS_OLLAMA_URL = original;
      await cleanup();
    }
  });

  /**
   * A fake LM Studio: `lms` on PATH appends its arguments to a log, and the
   * stub server answers its models list only once `lms` has run, so
   * "started" means the launch happened (review round 3, item 7).
   */
  async function fakeLmStudio() {
    const { createServer } = await import("node:http");
    const bin = await mkdtemp(join(tmpdir(), "openadminos-lms-"));
    const log = join(bin, "lms.log");
    await fakeCli(bin, "lms", "exit 0");
    const launched = () => readFile(log, "utf8").then((text) => text.trim().split("\n").filter(Boolean), () => [] as string[]);
    const server = createServer((_request, response) => {
      void launched().then((lines) => {
        if (lines.length === 0) response.writeHead(503).end();
        else response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "local-model" }] }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const original = { path: process.env.PATH, home: process.env.HOME, lm: process.env.OPENADMINOS_LM_STUDIO_URL };
    // HOME points at the temp folder, so no real ~/.lmstudio/bin/lms is found first.
    process.env.PATH = `${bin}:/usr/bin:/bin`;
    process.env.HOME = bin;
    process.env.OPENADMINOS_LM_STUDIO_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
    return {
      launched,
      cleanup: async () => {
        for (const [key, value] of [["PATH", original.path], ["HOME", original.home], ["OPENADMINOS_LM_STUDIO_URL", original.lm]] as const) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await rm(bin, { recursive: true, force: true });
      },
    };
  }

  it("starts LM Studio through the shared CLI launcher with fixed arguments (Muse round 2, O)", { skip: process.platform === "win32" }, async () => {
    const { store, cleanup } = await fresh();
    const lm = await fakeLmStudio();
    try {
      const result = await store.startLocalRuntime("lm-studio");
      assert.equal(result.started, true, result.message);
      assert.deepEqual(await lm.launched(), ["server start"]);
    } finally {
      await lm.cleanup();
      await cleanup();
    }
  });

  it("scans afresh once a started runtime answers, never joining a scan from before, and starts it once for two windows (review round 3, item 3)", { skip: process.platform === "win32" }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-model-scan-"));
    const lm = await fakeLmStudio();
    // The provider list reads LM Studio's state when a check starts, then takes a while, like a slow scan.
    const store = createTestAppStateStore({
      filePath: join(dir, "state.json"), userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      providerListFactory: async () => {
        const running = (await lm.launched()).length > 0;
        await new Promise((resolve) => setTimeout(resolve, 150));
        return providerCatalog.map((provider) =>
          provider.id === "lm-studio" && running
            ? { ...provider, status: "connected" as const, models: ["local-model"], defaultModel: "local-model" }
            : { ...provider, status: "not-installed" as const, models: [] });
      },
    });
    try {
      const before = store.scanModels();
      await new Promise((resolve) => setTimeout(resolve, 20));
      const [scan, first, second] = await Promise.all([before, store.startLocalRuntime("lm-studio"), store.startLocalRuntime("lm-studio")]);
      assert.notEqual(scan.probes.find((probe) => probe.providerId === "lm-studio")?.ready, true, "the scan from before saw LM Studio stopped");
      for (const start of [first, second]) {
        assert.equal(start.started, true, start.message);
        assert.equal(start.scan?.probes.find((probe) => probe.providerId === "lm-studio")?.ready, true, "Start returns a scan made after the runtime answered");
        assert.notEqual(start.scan?.outcome.kind, "nothing");
      }
      assert.deepEqual(await lm.launched(), ["server start"], "two Starts launched LM Studio once");
    } finally {
      await lm.cleanup();
      store.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  it("polls LM Studio's models list at the default endpoint, without a doubled /v1 (3)", async () => {
    const { createServer } = await import("node:http");
    const { resolveLmStudioEndpoint } = await import("@openadminos/runtime");
    const { runtimeReadyUrl } = await import("./model-scan.js");
    assert.match(runtimeReadyUrl("lm-studio", resolveLmStudioEndpoint()), /\/v1\/models$/);
    assert.doesNotMatch(runtimeReadyUrl("lm-studio", resolveLmStudioEndpoint()), /\/v1\/v1\//);
    const seen: string[] = [];
    const server = createServer((request, response) => {
      seen.push(request.url ?? "");
      response.writeHead(request.url === "/v1/models" ? 200 : 404).end("{\"data\":[]}");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const response = await fetch(runtimeReadyUrl("lm-studio", `http://127.0.0.1:${port}/v1`));
      assert.equal(response.ok, true);
      assert.deepEqual(seen, ["/v1/models"]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("Lemonade in the scan", () => {
  const originalFetch = globalThis.fetch;
  const originalLemonade = process.env.OPENADMINOS_LEMONADE_URL;
  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalLemonade === undefined) delete process.env.OPENADMINOS_LEMONADE_URL;
    else process.env.OPENADMINOS_LEMONADE_URL = originalLemonade;
  });

  it("checks Lemonade on its loopback port and reads its chat models", async () => {
    process.env.OPENADMINOS_LEMONADE_URL = "http://127.0.0.1:13305/v1";
    const urls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      urls.push(String(input instanceof Request ? input.url : input));
      return new Response(JSON.stringify({
        object: "list",
        data: [
          { id: "Qwen3-0.6B-GGUF", labels: ["chat", "reasoning"], recipe: "llamacpp" },
          { id: "nomic-embed-text-v1-GGUF", labels: ["embeddings"], recipe: "llamacpp" },
        ],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const [probe] = await runModelScan({
      checks: buildModelScanChecks({
        catalog: [catalog("lemonade")],
        check: (_id, signal, timeoutMs) => scanProviderCheck(catalog("lemonade"), { signal, timeoutMs }),
        onDisk: async () => false,
        platform: "linux",
      }),
    });
    assert.deepEqual(urls, ["http://127.0.0.1:13305/v1/models"]);
    assert.equal(probe!.name, "Lemonade");
    assert.equal(probe!.where, "local");
    assert.equal(probe!.target, "localhost:13305");
    assert.equal(probe!.state, "found");
    assert.equal(probe!.ready, true);
    assert.equal(probe!.summary, "Ready");
    assert.deepEqual(probe!.models, ["Qwen3-0.6B-GGUF"]);
  });

  it("does not contact a Lemonade endpoint outside this device", async () => {
    let fetched = false;
    let checked = false;
    globalThis.fetch = (async () => {
      fetched = true;
      throw new Error("must not fetch");
    }) as typeof fetch;
    process.env.OPENADMINOS_LEMONADE_URL = "http://192.168.1.20:13305/v1";
    const [probe] = await runModelScan({
      checks: buildModelScanChecks({
        catalog: [catalog("lemonade")],
        check: async () => { checked = true; return catalog("lemonade"); },
        platform: "linux",
      }),
    });
    assert.equal(fetched, false);
    assert.equal(checked, false);
    assert.equal(probe!.summary, "Not checked");
    assert.equal(probe!.notContacted, true);
  });

  it("names the recovery for a running server without a chat model and for an installed one that is stopped", () => {
    const empty = scanProbeFromProvider({ ...catalog("lemonade"), status: "connected", models: [] });
    assert.equal(empty.state, "found");
    assert.equal(empty.ready, false);
    assert.equal(empty.summary, "No model yet");
    assert.deepEqual(empty.facts, ["Download a chat model in Lemonade, then scan again."]);

    const stopped = (platform: NodeJS.Platform) =>
      scanProbeFromProvider({ ...catalog("lemonade"), status: "not-installed", models: [] }, { installedOnDisk: true, platform });
    assert.equal(stopped("darwin").summary, "Installed, not running");
    assert.deepEqual(stopped("darwin").facts, ["Start it with sudo launchctl kickstart -k system/ai.lemonadeserver.server, then scan again."]);
    assert.deepEqual(stopped("linux").facts, ["Start it with sudo systemctl start lemond, then scan again."]);
    assert.deepEqual(stopped("win32").facts, ["Start Lemonade Server from the Start menu, then scan again."]);

    assert.equal(scanProbeFromProvider({ ...catalog("lemonade"), status: "not-installed", models: [] }).state, "not-found");
  });

  it("names the start command for this OS in the provider detail when Lemonade refuses the connection", async () => {
    process.env.OPENADMINOS_LEMONADE_URL = "http://127.0.0.1:13305/v1";
    globalThis.fetch = (async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    }) as typeof fetch;
    const provider = await checkLemonade(catalog("lemonade"));
    assert.equal(provider.status, "not-installed");
    assert.equal(provider.detail, `The connection to Lemonade on http://127.0.0.1:13305/v1 was refused. ${lemonadeStartHint()}`);
    assert.doesNotMatch(provider.detail ?? "", /`/, "the model choice shows the detail as plain text");
  });

  it("finds an installed Lemonade from its installers' locations", async () => {
    const dir = await mkdtemp(join(tmpdir(), "oa-lemonade-"));
    try {
      assert.equal(await installedOnDisk("lemonade", { PATH: "", HOME: dir, LOCALAPPDATA: join(dir, "Local"), ProgramFiles: join(dir, "PF") }, "win32"), false);
      const perUser = join(dir, "Local", "lemonade_server", "bin");
      await mkdir(perUser, { recursive: true });
      await writeFile(join(perUser, "LemonadeServer.exe"), "");
      assert.equal(await installedOnDisk("lemonade", { PATH: "", HOME: dir, LOCALAPPDATA: join(dir, "Local"), ProgramFiles: join(dir, "PF") }, "win32"), true);

      const bin = join(dir, "bin");
      await mkdir(bin);
      assert.equal(await installedOnDisk("lemonade", { PATH: bin, HOME: dir }, "linux"), (await Promise.all(["/usr/bin/lemond", "/opt/bin/lemond", "/snap/bin/lemonade-server"].map(exists))).some(Boolean));
      await writeFile(join(bin, "lemonade"), "");
      assert.equal(await installedOnDisk("lemonade", { PATH: bin, HOME: dir }, "linux"), true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
it("paired machines are offered without replacing the active provider", async () => {
  const provider: ProviderSummary = {
    ...catalog("machines"), status: "connected", models: ["pool/model-70b"],
    remoteMachines: ["studio-pc"], modelLabels: { "pool/model-70b": "model-70b · Pooled (Preview)" },
  };
  const [check] = buildModelScanChecks({
    catalog: [catalog("machines")],
    check: (id, signal, timeoutMs) => scanProviderCheck(catalog(id), { signal, timeoutMs, machines: async () => provider }),
  });
  const probe = await check!.run(AbortSignal.timeout(1_000), 1_000);
  assert.equal(probe.ready, true);
  assert.equal(probe.where, "local");
  assert.match(probe.facts[0]!, /studio-pc/);
  assert.deepEqual(probe.models, provider.models);
  assert.deepEqual(scanOutcome([provider], { activeProviderId: "ollama", providerChosenByUser: false }), {
    kind: "local-available", providerId: "machines", model: "pool/model-70b", selectedProviderId: "ollama",
  });
});
