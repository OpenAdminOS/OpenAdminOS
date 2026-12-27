import assert from "node:assert/strict";
import { test } from "node:test";
import {
  measureOllamaModelSpeed, parseOllamaModelSpeed, pullOllamaModel, readOllamaLocalDigests,
  type OllamaLoopbackFetch, type OllamaPullProgress,
} from "./ollama-model-management.js";

const endpoint = "http://127.0.0.1:11434";
const signal = () => new AbortController().signal;
const reply = (response: Response) => ({ url: endpoint, response });

test("assembles split NDJSON by digest and reports aggregate progress and speed", async () => {
  const progress: OllamaPullProgress[] = [];
  let tick = 0;
  const fetchLoopback: OllamaLoopbackFetch = async (_endpoint, path, init) => {
    assert.equal(path, "/api/pull");
    assert.deepEqual(JSON.parse(String(init.body)), { model: "qwen3:4b-q4_K_M", stream: true });
    const chunks = [
      '{"digest":"a","total":100,"co',
      'mpleted":20}\n{"digest":"b","total":200,"completed":50}\n',
      '{"digest":"a","total":100,"completed":100}\n',
      '{"digest":"b","total":200,"completed":200}\n{"status":"success"}',
    ];
    return reply(new Response(new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    })));
  };
  await pullOllamaModel(fetchLoopback, endpoint, "qwen3:4b-q4_K_M", signal(), (p) => progress.push(p), () => tick += 1000);
  assert.deepEqual(progress, [
    { completed: 20, total: 100 },
    { completed: 70, total: 300, bytesPerSecond: 50 },
    { completed: 150, total: 300, bytesPerSecond: 65 },
    { completed: 300, total: 300, bytesPerSecond: 280 / 3 },
  ]);
});

test("surfaces missing model, registry error, server stop and refused redirects", async () => {
  const pull = (response: Response) => pullOllamaModel(async () => reply(response), endpoint, "model", signal(), () => {});
  await assert.rejects(pull(new Response('{"error":"pull model manifest: file does not exist"}\n')), /not found on registry\.ollama\.ai/);
  await assert.rejects(pull(new Response('{"error":"lookup: no such host"}\n')), /network or proxy/);
  await assert.rejects(pull(new Response('{"status":"downloading"}\n')), /stopped responding during the download/);
  await assert.rejects(pull(new Response(null, { status: 302 })), /redirect/);
  await assert.rejects(readOllamaLocalDigests(async () => { throw new TypeError("fetch failed"); }, endpoint, signal()), /run ollama serve/);
});

test("cancellation stops the streaming reader", async () => {
  const controller = new AbortController();
  let stopped = false;
  const fetchLoopback: OllamaLoopbackFetch = async (_endpoint, _path, init) => {
    assert.equal(init.signal, controller.signal);
    return reply(new Response(new ReadableStream({
      start(stream) {
        stream.enqueue(new TextEncoder().encode('{"digest":"a","total":100,"completed":20}\n'));
      },
      cancel() { stopped = true; },
    })));
  };
  await assert.rejects(pullOllamaModel(fetchLoopback, endpoint, "model", controller.signal, () => controller.abort()), { name: "AbortError" });
  assert.equal(stopped, true);
});

test("reads both rates, validates results, and filters cloud aliases from installed digests", async () => {
  const metrics = {
    done: true, eval_count: 124, eval_duration: 4e9, prompt_eval_count: 1500, prompt_eval_duration: 3e9,
  };
  assert.deepEqual(parseOllamaModelSpeed(metrics), { decodeTps: 31, prefillTps: 500 });
  assert.equal(parseOllamaModelSpeed({ ...metrics, eval_duration: 0 }), undefined);
  await measureOllamaModelSpeed(async (_endpoint, path, init) => {
    assert.equal(path, "/api/generate");
    const { options, prompt, stream } = JSON.parse(String(init.body));
    assert.deepEqual(options, { num_predict: 128 });
    assert.ok(prompt.length > 5000 && prompt.includes("garden"));
    assert.equal(stream, false);
    return reply(Response.json(metrics));
  }, endpoint, "model", signal());
  const installed = await readOllamaLocalDigests(async () => reply(Response.json({ models: [
    { name: "qwen3:4b", digest: "a" }, { name: "qwen3:8b", digest: "b", remote_host: "https://ollama.com" },
  ] })), endpoint, signal());
  assert.deepEqual([...installed], [["qwen3:4b", { name: "qwen3:4b", digest: "a" }]]);
  await assert.rejects(readOllamaLocalDigests(async () => { throw new Error("Should not fetch"); }, "https://ollama.com", signal()), /on this device/);
});
