import assert from "node:assert/strict";
import { test } from "node:test";
import {
  downloadLmStudioModel, loadLmStudioModel, measureLmStudioModelSpeed, readLmStudioLocalModels,
  type LmStudioLocalModel,
} from "./lm-studio-model-management.js";
import { calibrationPrompt, type OllamaLoopbackFetch, type OllamaPullProgress } from "./ollama-model-management.js";

const endpoint = "http://127.0.0.1:1234/v1";
const ref = { model: "https://huggingface.co/Qwen/Qwen3-4B-GGUF", quantization: "Q4_K_M" };
const signal = () => new AbortController().signal;
const reply = (response: Response) => ({ url: endpoint, response });

test("polls a download to completion and reports bytes, paused status, speed and ETA", async () => {
  const progress: OllamaPullProgress[] = [];
  const calls: string[] = [];
  const results = [
    { status: "downloading", job_id: "job/1", total_size_bytes: 100 },
    { status: "paused", downloaded_bytes: 30 },
    { status: "downloading", downloaded_bytes: 45, bytes_per_second: 2, estimated_completion: "2026-12-10T09:00:00Z" },
    { status: "completed", downloaded_bytes: 100 },
  ];
  const fetchLoopback: OllamaLoopbackFetch = async (base, path, init) => {
    assert.equal(base, "http://127.0.0.1:1234");
    if (calls.length === 0) {
      assert.equal(init.method, "POST");
      assert.deepEqual(JSON.parse(String(init.body)), ref);
      assert.equal(new Headers(init.headers).get("authorization"), null);
    }
    calls.push(path);
    return reply(Response.json(results.shift()));
  };
  await downloadLmStudioModel(fetchLoopback, endpoint, ref, signal(), p => progress.push(p), 0);
  assert.deepEqual(calls, ["/api/v1/models/download", ...Array(3).fill("/api/v1/models/download/status/job%2F1")]);
  assert.deepEqual(progress, [
    { completed: 0, total: 100 }, { completed: 30, total: 100, paused: true },
    { completed: 45, total: 100, bytesPerSecond: 2, estimatedCompletion: "2026-12-10T09:00:00Z" },
  ]);
});

test("handles already downloaded and failed jobs without another call", async () => {
  const model = "openai/gpt-oss-20b";
  for (const status of ["already_downloaded", "failed"] as const) {
    let calls = 0;
    const job = downloadLmStudioModel(async (_base, path, init) => {
      calls++;
      assert.equal(path, "/api/v1/models/download");
      assert.deepEqual(JSON.parse(String(init.body)), { model });
      return reply(Response.json({ status }));
    }, endpoint, { model, quantization: "ignored" }, signal(), () => assert.fail("Unexpected progress"));
    if (status === "failed") await assert.rejects(job, /could not download/);
    else await job;
    assert.equal(calls, 1);
  }
});

test("abort stops polling with no cancel request to LM Studio", async () => {
  const controller = new AbortController();
  const calls: string[] = [];
  await assert.rejects(downloadLmStudioModel(async (_base, path) => {
    calls.push(path);
    return reply(Response.json({ status: "downloading", job_id: "job_1", total_size_bytes: 100 }));
  }, endpoint, ref, controller.signal, () => controller.abort(), 0), { name: "AbortError" });
  assert.deepEqual(calls, ["/api/v1/models/download"]);
});

const model: LmStudioLocalModel = {
  key: "qwen/qwen3-4b-gguf", quantization: { name: "Q4_K_M" }, size_bytes: 2_497_280_256,
  format: "gguf", max_context_length: 20_000, loaded_instances: [],
};

test("loads with the computed context capped at max and keeps the existing instance and its context", async () => {
  const [listed] = await readLmStudioLocalModels(async (_base, path) => {
    assert.equal(path, "/api/v1/models");
    return reply(Response.json({ models: [{ ...model, type: "llm" }, { ...model, key: "embed", type: "embedding" }] }));
  }, endpoint, signal());
  assert.equal(listed?.key, model.key);
  for (const [requested, context_length] of [[16_384, 16_384], [32_768, 20_000]] as const) {
    const loaded = await loadLmStudioModel(async (_base, path, init) => {
      assert.equal(path, "/api/v1/models/load");
      assert.deepEqual(JSON.parse(String(init.body)), { model: model.key, context_length, echo_load_config: true });
      return reply(Response.json({ status: "loaded", instance_id: model.key, load_config: { context_length } }));
    }, endpoint, model, requested, signal());
    assert.equal(loaded.config.context_length, context_length);
  }
  const instance = { id: model.key, config: { context_length: 4096 } };
  assert.deepEqual(await loadLmStudioModel(async () => assert.fail("The instance should be reused"), endpoint,
    { ...model, loaded_instances: [instance] }, 32_768, signal()), instance);
});

test("refuses off-device endpoints and redirects", async () => {
  await assert.rejects(readLmStudioLocalModels(async () => assert.fail("Remote fetch"), "https://lmstudio.ai", signal()), /on this device/);
  await assert.rejects(readLmStudioLocalModels(async () => reply(new Response(null, { status: 302 })), endpoint, signal()), /redirect/);
});

test("measures decode from streamed completion usage, preferring server stats if supplied", async () => {
  for (const stats of [undefined, { tokens_per_second: 81 }]) {
    const times = [1000, 2000];
    const measured = await measureLmStudioModelSpeed(async (_base, path, init) => {
      assert.equal(path, "/v1/chat/completions");
      assert.deepEqual(JSON.parse(String(init.body)), {
        model: "loaded-instance", stream: true, stream_options: { include_usage: true }, max_tokens: 128,
        messages: [{ role: "user", content: calibrationPrompt }],
      });
      return reply(new Response([
        'data: {"choices":[{"delta":{"reasoning_content":"think"}}]}',
        'data: {"choices":[{"delta":{"content":"garden"}}]}',
        `data: ${JSON.stringify({ usage: { completion_tokens: 31 }, stats })}`,
        "data: [DONE]", "",
      ].join("\n\n")));
    }, endpoint, "loaded-instance", signal(), () => times.shift()!);
    assert.deepEqual(measured, { decodeTps: stats?.tokens_per_second ?? 30 });
  }
});
