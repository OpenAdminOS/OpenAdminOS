import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";

import { createOllamaLlm } from "@openadminos/runtime";

import { checkLocalModel, isCloudModelName, pinnedModelFetch } from "./model.js";
import { SandboxRefusal } from "./refusal.js";
import { ollamaFetch } from "./test-support.js";

const local = { provider: "ollama" as const, endpoint: "http://127.0.0.1:11434", model: "llama3.1:8b" };

async function reasonOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof SandboxRefusal, String(error));
    return error.reason;
  }
  return "accepted";
}

describe("checkLocalModel", () => {
  it("returns the model and its digest", async () => {
    assert.deepEqual(await checkLocalModel(local, ollamaFetch()), { model: "llama3.1:8b", digest: "sha256:abc" });
  });

  it("records unknown when LM Studio reports no digest", async () => {
    const lmStudio = (async () => Response.json({ data: [{ id: "qwen3-8b" }] })) as typeof fetch;
    assert.deepEqual(await checkLocalModel({ provider: "lm-studio", endpoint: "http://127.0.0.1:1234/v1", model: "qwen3-8b" }, lmStudio), { model: "qwen3-8b", digest: "unknown" });
  });

  it("pins the model client to the checked origin and refuses redirects", async () => {
    const inits: RequestInit[] = [];
    const base = (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      inits.push(init ?? {});
      return new Response("{}");
    }) as typeof fetch;
    const pinned = pinnedModelFetch("http://127.0.0.1:11434", base);
    await pinned("http://127.0.0.1:11434/api/chat", { method: "POST" });
    assert.equal(inits[0]?.redirect, "error");
    await assert.rejects(pinned("http://127.0.0.1:11435/api/chat"), (error: unknown) => error instanceof SandboxRefusal && error.reason === "model-endpoint-not-local");
    await assert.rejects(pinned("https://ollama.com/api/chat"), SandboxRefusal);
    assert.equal(inits.length, 1);
  });

  it("the sandbox model client does not follow a 307 from /api/chat, so the prompt goes nowhere else", async () => {
    let replayed = 0;
    const listen = async (server: Server) => {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    };
    const elsewhere = createServer((request, response) => {
      replayed += 1;
      request.resume();
      response.end("{}");
    });
    const elsewhereUrl = await listen(elsewhere);
    const local = createServer((request, response) => {
      request.resume();
      response.writeHead(307, { location: `${elsewhereUrl}${request.url ?? "/"}` });
      response.end();
    });
    const localUrl = await listen(local);
    try {
      const llm = createOllamaLlm({ endpoint: localUrl, defaultModel: "llama3.1:8b", timeoutMs: 5_000, fetchImpl: pinnedModelFetch(localUrl) });
      await assert.rejects(llm.complete({ prompt: "tenant data" }));
      assert.equal(replayed, 0);
    } finally {
      for (const server of [local, elsewhere]) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });

  it("refuses an endpoint that is not on this machine before any request", async () => {
    let requests = 0;
    const counting = (async () => {
      requests += 1;
      return new Response("{}");
    }) as typeof fetch;
    assert.equal(await reasonOf(checkLocalModel({ ...local, endpoint: "http://10.0.0.5:11434" }, counting)), "model-endpoint-not-local");
    assert.equal(await reasonOf(checkLocalModel({ provider: "lm-studio", endpoint: "http://gpu.example:1234/v1", model: "x" }, counting)), "model-endpoint-not-local");
    assert.equal(requests, 0);
  });

  it("refuses a model that is not pulled or a server that is not reachable", async () => {
    assert.equal(await reasonOf(checkLocalModel({ ...local, model: "qwen3:8b" }, ollamaFetch())), "model-not-pulled");
    const refused = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    assert.equal(await reasonOf(checkLocalModel(local, refused)), "model-unreachable");
  });

  it("names a model check that stalls after the headers as a timeout", async () => {
    // Headers arrive, then the body never ends and ignores the abort.
    const stalled = (async () =>
      new Response(new ReadableStream({ start() {} }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
    assert.equal(await reasonOf(checkLocalModel(local, stalled, 50)), "model-timeout");
    assert.equal(await reasonOf(checkLocalModel({ provider: "lm-studio", endpoint: "http://127.0.0.1:1234/v1", model: "qwen3-8b" }, stalled, 50)), "model-timeout");
  });

  it("never uses a literal :local tag when Ollama can route it to a cloud-backed :latest", async () => {
    const listing = ollamaFetch({ models: [{ name: "audit:local" }, { name: "audit:latest", remote_model: "hosted" }] });
    for (const model of ["audit:local", "registry.example:5000/org/audit:LOCAL "]) {
      assert.equal(await reasonOf(checkLocalModel({ ...local, model }, listing)), "config-invalid");
    }
    assert.equal(await reasonOf(checkLocalModel({ ...local, model: "audit:latest" }, listing)), "model-cloud");
    const inconsistent = (async () => Response.json({ models: [{ name: "audit:local", model: "audit:8b" }] })) as typeof fetch;
    assert.equal(await reasonOf(checkLocalModel({ ...local, model: "audit:8b" }, inconsistent)), "model-not-pulled");
  });

  it("refuses Ollama cloud models by name and by what Ollama reports", async () => {
    assert.equal(isCloudModelName("gpt-oss:120b-cloud"), true);
    assert.equal(isCloudModelName("deepseek:cloud"), true);
    assert.equal(isCloudModelName("llama3.1:8b"), false);
    assert.equal(await reasonOf(checkLocalModel({ ...local, model: "gpt-oss:120b-cloud" }, ollamaFetch())), "model-cloud");
    assert.equal(await reasonOf(checkLocalModel(local, ollamaFetch({ show: { remote_host: "https://ollama.com" } }))), "model-cloud");
    assert.equal(await reasonOf(checkLocalModel(local, ollamaFetch({ models: [{ name: "llama3.1:8b", remote_model: "x" }] }))), "model-cloud");
  });
});

it("uses loopback for localhost aliases, model checks and prompts even under inherited proxies", async (t) => {
  const calls: string[] = [];
  const server = createServer((request, response) => {
    request.resume();
    calls.push(request.url!);
    response.setHeader("content-type", "application/json");
    if (request.url === "/api/tags") response.end(JSON.stringify({ models: [{ name: local.model }] }));
    else if (request.url === "/api/chat") response.end(JSON.stringify({ done: true, message: { content: "local" } }) + "\n");
    else if (request.url === "/v1/models") response.end(JSON.stringify({ data: [{ id: local.model }] }));
    else if (request.url === "/v1/chat/completions") response.end(JSON.stringify({ choices: [{ message: { content: "local" } }] }));
    else response.end("{}");
  });
  const proxied: string[] = [];
  const proxy = createServer((req, res) => {
    proxied.push(req.url!);
    res.writeHead(502).end();
  });
  for (const listener of [server, proxy]) {
    await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
    t.after(() => listener.close());
  }
  const proxyUrl = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  // Start with the actual proxy environment and block OS name resolution.
  const child = `
    import assert from "node:assert/strict";
    import dns from "node:dns";
    import { checkLocalModel, pinnedModelFetch } from "${new URL("./model.ts", import.meta.url).href}";
    import { createOllamaLlm, createLmStudioLlm } from "@openadminos/runtime";
    const port = ${(server.address() as AddressInfo).port};
    assert.equal((await fetch("http://127.0.0.1:" + port + "/control")).status, 502);
    dns.lookup = () => { throw new Error("unexpected DNS lookup"); };
    for (const [provider, endpoint, create] of [
      ["ollama", "http://localhost:" + port, createOllamaLlm],
      ["lm-studio", "http://LOCALHOST.:" + port + "/v1", createLmStudioLlm],
    ]) {
      const check = await checkLocalModel({ provider, endpoint, model: "${local.model}" });
      const llm = create({ endpoint, defaultModel: check.model, fetchImpl: pinnedModelFetch(endpoint) });
      assert.equal((await llm.complete({ prompt: "synthetic" })).text, "local");
    }
  `;
  await promisify(execFile)(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", child], {
    env: { ...process.env, NODE_USE_ENV_PROXY: "1", HTTP_PROXY: proxyUrl, http_proxy: proxyUrl, NO_PROXY: "", no_proxy: "" },
    timeout: 15_000,
  });
  assert.equal(proxied.length, 1);
  assert.match(proxied[0]!, /\/control$/);
  for (const path of ["/api/tags", "/api/show", "/api/chat", "/v1/models", "/v1/chat/completions"]) assert.ok(calls.includes(path), path);
});
