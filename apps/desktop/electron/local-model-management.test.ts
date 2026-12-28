import assert from "node:assert/strict";
import { type ServerResponse } from "node:http";
import { createDirectHttpFixture as createServer } from "../../../tests/provider-test-guard.mjs";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import { lmStudioSpeedKey, localModelCatalog, ollamaSpeedKey, type LocalModelCatalogStatus, type LocalModelSnapshot, type LocalModelSpeedMeasurement } from "@openadminos/agent-sdk";
import { createHardwareProbe } from "./hardware-probe.js";
import { LocalModelManagement, currentModelSpeed, lmStudioFingerprint } from "./local-model-management.js";

const fixtureHardware = createHardwareProbe({
  platform: "linux", run: async () => "", cpuName: () => "Fixture", meminfo: async () => "MemTotal: 33554432 kB",
  availableDisk: async () => 10e9,
});
const ref = "openadminos/openadmin-8b:latest";
const speed = { digest: "a", decodeTps: 31, prefillTps: 125 };

async function fixture(t: TestContext, diskBytes = 10e9, cancel?: "before-progress" | "download" | "measurement",
  ref = "openadminos/openadmin-8b:latest", catalog?: LocalModelCatalogStatus) {
  let digest: string | undefined;
  let stored: LocalModelSpeedMeasurement | undefined;
  const calls: string[] = [];
  const completedBytes: number[] = [];
  let partialResponse: ServerResponse | undefined;
  let latest: LocalModelSnapshot;
  let complete!: (snapshot: LocalModelSnapshot) => void;
  const done = new Promise<LocalModelSnapshot>((resolve) => { complete = resolve; });
  let pause!: (snapshot: LocalModelSnapshot) => void;
  const paused = new Promise<LocalModelSnapshot>((resolve) => { pause = resolve; });

  const server = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    if (request.url === "/api/tags") {
      response.end(JSON.stringify({ models: digest ? [{ name: ref, digest }] : [] }));
    } else if (request.url === "/api/pull") {
      const firstPull = !calls.includes("pull");
      calls.push("pull");
      if (firstPull && cancel === "before-progress") {
        service.cancel(ref);
        return;
      }
      if (firstPull && cancel === "download") {
        partialResponse = response;
        response.write('{"status":"downloading","digest":"layer-a","total":10,"completed":5}\n');
        return;
      }
      digest = "a";
      response.end('{"status":"downloading","digest":"layer","total":10,"completed":5}\n{"status":"success"}\n');
    } else if (request.url === "/api/generate") {
      calls.push("generate");
      response.end(JSON.stringify({
        done: true, eval_count: 124, eval_duration: 4e9, prompt_eval_count: 1500, prompt_eval_duration: 12e9,
      }));
    } else response.writeHead(404).end();
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const service = new LocalModelManagement({
    catalog: catalog ? () => catalog : undefined,
    endpoint: async () => `http://127.0.0.1:${address.port}`,
    readSpeeds: async (): Promise<Record<string, LocalModelSpeedMeasurement>> => stored ? { [ollamaSpeedKey(ref, stored.digest)]: stored } : {},
    saveSpeed: async (_name, value) => { stored = value; calls.push("save"); },
    recheckProvider: async () => { calls.push("recheck"); },
    changed: (snapshot) => {
      latest = snapshot;
      const activity = snapshot.activity[ref];
      if (activity?.phase === "downloading" && activity.progress) {
        completedBytes.push(activity.progress.completed);
        if (cancel === "download" && completedBytes.length === 1) {
          // Ollama progress is throttled to one partial update per 200 ms.
          const nextLayer = setTimeout(() => {
            partialResponse?.write([
              '{"status":"downloading","digest":"layer-b","total":7,"completed":3}',
              '{"status":"downloading","digest":"layer-a","total":10,"completed":10}',
              '{"status":"downloading","digest":"layer-b","total":7,"completed":7}',
              "",
            ].join("\n"));
          }, 250);
          t.after(() => clearTimeout(nextLayer));
        }
        if (cancel === "download" && completedBytes.length === 2) service.cancel(ref);
      }
      if (cancel === "measurement" && activity?.phase === "measuring") service.cancel(ref);
      if (activity?.phase === "paused") pause(snapshot);
      if (!activity || activity.phase === "error") complete(snapshot);
    },
  }, async () => ({ value: diskBytes, source: "Fixture" }), "ollama", fixtureHardware);

  return { service, calls, done, paused, completedBytes, latest: () => latest, replaceDigest: (next: string) => { digest = next; },
    setFreeSpace: (bytes: number) => { diskBytes = bytes; } };
}

test("deduplicates pulls, refreshes the provider before calibration and invalidates speed on digest change", { timeout: 5000 }, async (t) => {
  const { service, calls, done, completedBytes, replaceDigest } = await fixture(t);
  service.start(ref, "download");
  service.start(ref, "download");
  assert.deepEqual((await done).installed[ref]?.measurement, speed);
  assert.deepEqual(calls, ["pull", "recheck", "generate", "save"]);
  assert.deepEqual(completedBytes, [5]);
  replaceDigest("b");
  assert.equal((await service.get(false))?.installed[ref]?.measurement, undefined);
  assert.equal(currentModelSpeed("a", speed), speed);
  assert.equal(currentModelSpeed(undefined, speed), undefined);
});

test("skipping calibration preserves the completed pull and provider refresh", { timeout: 5000 }, async (t) => {
  const { service, calls, done } = await fixture(t, 10e9, "measurement");
  service.start(ref, "download");
  assert.ok((await done).installed[ref]);
  assert.deepEqual(calls, ["pull", "recheck"]);
});

test("cancelling a pull keeps the latest aggregate progress and the same model can resume", { timeout: 5000 }, async (t) => {
  const { service, calls, done, paused, completedBytes, latest, setFreeSpace } = await fixture(t, 10e9, "download");
  service.start(ref, "download");
  assert.deepEqual((await paused).activity[ref], { phase: "paused", keptBytes: 8 });
  assert.deepEqual(completedBytes, [5, 8]);
  assert.deepEqual(calls, ["pull"]);

  // The volume only has room for the rest of the model, not another copy.
  const size = localModelCatalog.flatMap(model => model.quants).find(quant => quant.ollama === ref)!.downloadBytes;
  setFreeSpace(size - 8);
  assert.equal((await service.get(false))?.hardware?.freeDiskBytes.value, size - 8);
  service.start(ref, "download");
  assert.deepEqual(latest().activity[ref], { phase: "downloading" });
  assert.deepEqual((await done).installed[ref]?.measurement, speed);
  assert.deepEqual(completedBytes, [5, 8, 5]);
  assert.deepEqual(calls, ["pull", "pull", "recheck", "generate", "save"]);
});

test("cancelling a pull before progress clears the download activity", { timeout: 5000 }, async (t) => {
  const { service, calls, done, completedBytes } = await fixture(t, 10e9, "before-progress");
  service.start(ref, "download");
  assert.equal((await done).activity[ref], undefined);
  assert.deepEqual(completedBytes, []);
  assert.deepEqual(calls, ["pull"]);
});

test("checks free disk before asking Ollama to pull", { timeout: 5000 }, async (t) => {
  const { service, calls, done } = await fixture(t, 1e9);
  service.start(ref, "download");
  assert.deepEqual(calls, []);
  const activity = (await done).activity[ref];
  assert.ok(activity?.phase === "error");
  assert.match(activity.message, /needs 5.20 GB and 1.00 GB is free/);
  assert.deepEqual(calls, []);
});


test("LM Studio matches an MLX model listed without its bit suffix when the size matches", { timeout: 5000 }, async (t) => {
  const ref = "https://huggingface.co/lmstudio-community/Qwen3-4B-MLX-4bit";
  const model = {
    type: "llm",
    publisher: "lmstudio-community",
    key: "qwen3-4b-mlx",
    quantization: { name: "4bit", bits_per_weight: 4 },
    size_bytes: 2_278_970_157,
    loaded_instances: [],
    max_context_length: 40960,
    format: "mlx",
  };
  const server = createServer((request, response) => {
    if (request.url !== "/api/v1/models") return response.writeHead(404).end();
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ models: [model] }));
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const service = new LocalModelManagement({
    endpoint: async () => `http://127.0.0.1:${address.port}`,
    readSpeeds: async () => ({}),
    saveSpeed: async () => {},
    recheckProvider: async () => {},
    changed: () => {},
  }, async () => ({ value: 10e9, source: "Fixture" }), "lm-studio", fixtureHardware);
  assert.equal((await service.get(false))?.installed[ref]?.name, model.key);
  model.size_bytes += 1;
  assert.deepEqual((await service.get(false))?.installed, {});
});

test("LM Studio measurements are keyed by runtime, model, size and format", () => {
  const name = "qwen/qwen3-4b";
  const model = { size_bytes: 2_497_280_256, format: "gguf" } as const;
  const fingerprint = lmStudioFingerprint(model);
  const measured = { digest: fingerprint, decodeTps: 42 };
  const speeds = new Map([[lmStudioSpeedKey(name, fingerprint), measured]]);
  const read = (key: string, sizeAndFormat: Parameters<typeof lmStudioFingerprint>[0]) => {
    const revision = lmStudioFingerprint(sizeAndFormat);
    return currentModelSpeed(revision, speeds.get(lmStudioSpeedKey(key, revision)));
  };
  assert.equal(read(name, model), measured);
  assert.equal(read(name, { ...model, size_bytes: model.size_bytes + 1 }), undefined);
  assert.equal(read(name, { ...model, format: "mlx" }), undefined);
  assert.equal(read("other-model", model), undefined);
  assert.equal(speeds.get(ollamaSpeedKey(name, fingerprint)), undefined);
});

test("uses the current signed catalog for both discovery and actions, refusing stale clicks", async t => {
  const name = "fixture:1b";
  const model = localModelCatalog[0]!;
  const catalog = {
    version: 3, canRefresh: true, signed: {
      expiresAt: Date.now() + 60_000,
      models: [{ ...model, id: name, quants: [{ ...model.quants[0]!, ollama: name }] }],
    },
  };
  const { service, calls, done } = await fixture(t, 10e9, undefined, name, catalog);
  assert.throws(() => service.start(ref, "download", 3), /current catalog/);
  assert.throws(() => service.start(name, "download", 2), /catalog changed/);
  assert.throws(() => service.start(name, "download"), /catalog changed/);
  assert.deepEqual(calls, []);
  service.start(name, "download", 3);
  assert.equal(service.busy, true);
  assert.deepEqual((await done).installed[name]?.measurement, speed);
  assert.equal(service.busy, false);
  assert.deepEqual(calls, ["pull", "recheck", "generate", "save"]);
  assert.deepEqual((await service.get(false))?.catalog, catalog);
});

test("refuses a build exceeding memory at minimum context before starting the pull", async t => {
  const name = "qwen3:32b-q8_0";
  const { service, calls, done } = await fixture(t, 100e9, undefined, name);
  service.start(name, "download");
  const activity = (await done).activity[name];
  assert.ok(activity?.phase === "error");
  assert.match(activity.message, /smaller model/);
  assert.deepEqual(calls, []);
});
