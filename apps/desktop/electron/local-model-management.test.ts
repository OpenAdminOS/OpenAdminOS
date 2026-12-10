import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import { ollamaSpeedKey, type LocalModelSnapshot, type LocalModelSpeedMeasurement } from "@openadminos/agent-sdk";
import { LocalModelManagement, currentModelSpeed } from "./local-model-management.js";

const ref = "openadminos/openadmin-8b:latest";
const speed = { digest: "a", decodeTps: 31, prefillTps: 125 };

async function fixture(t: TestContext, diskBytes = 10e9, cancel?: "download" | "measurement") {
  let digest: string | undefined;
  let stored: LocalModelSpeedMeasurement | undefined;
  const calls: string[] = [];
  const completedBytes: number[] = [];
  const server = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    if (request.url === "/api/tags") {
      response.end(JSON.stringify({ models: digest ? [{ name: ref, digest }] : [] }));
    } else if (request.url === "/api/pull") {
      calls.push("pull");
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

  let complete!: (snapshot: LocalModelSnapshot) => void;
  const done = new Promise<LocalModelSnapshot>((resolve) => { complete = resolve; });
  const service = new LocalModelManagement({
    endpoint: async () => `http://127.0.0.1:${address.port}`,
    readSpeeds: async (): Promise<Record<string, LocalModelSpeedMeasurement>> => stored ? { [ollamaSpeedKey(ref, stored.digest)]: stored } : {},
    saveSpeed: async (_name, value) => { stored = value; calls.push("save"); },
    recheckProvider: async () => { calls.push("recheck"); },
    changed: (snapshot) => {
      const activity = snapshot.activity[ref];
      if (activity?.phase === "downloading" && activity.progress) {
        completedBytes.push(activity.progress.completed);
        if (cancel === "download") service.cancel(ref);
      }
      if (cancel === "measurement" && activity?.phase === "measuring") service.cancel(ref);
      if (!snapshot.activity[ref] || snapshot.activity[ref]?.phase === "error") complete(snapshot);
    },
  }, async () => ({ value: diskBytes, source: "Fixture" }));

  return { service, calls, done, completedBytes, replaceDigest: (next: string) => { digest = next; } };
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

test("cancelling an active pull clears progress and skips calibration", { timeout: 5000 }, async (t) => {
  const { service, calls, done } = await fixture(t, 10e9, "download");
  service.start(ref, "download");
  assert.equal((await done).activity[ref], undefined);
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
