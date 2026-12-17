import assert from "node:assert/strict";
import { test } from "node:test";

import { isOnDeviceModel, providerCatalog } from "@openadminos/agent-sdk";

import { createMachinesLlm, type MachineModelRoute } from "./llm-machines.js";

const ollama = { server: "ollama", name: "studio/pc", port: 1111, model: "owner/model-8b:latest" } as const;
const lmStudio = { server: "lm-studio", name: "studio/pc", port: 2222, model: "owner/model-14b" } as const;
const lemonade = { server: "lemonade", name: "studio/pc", port: 3333, model: "model-32b" } as const;
const pool = { server: "pool", port: 4444, model: "model-70b", signal: new AbortController().signal, apiKey: "test-key" } as const;

test("paired and pooled inference are off-device while loopback inference is on-device", () => {
  const machines = providerCatalog.find(entry => entry.id === "machines")!;
  const local = providerCatalog.find(entry => entry.id === "ollama")!;
  assert.equal(isOnDeviceModel(machines, "worker-a~ollama/model-8b"), false);
  assert.equal(isOnDeviceModel(machines, "pool/model-70b"), false);
  assert.equal(isOnDeviceModel(local, "model-8b"), true);
});

test("dispatches models to Ollama, LM Studio, Lemonade and the API-key-protected pool", async () => {
  const routes = new Map<string, MachineModelRoute>([
    ["worker-a~ollama/owner/model-8b:latest", ollama],
    ["worker-a~lm-studio/owner/model-14b", lmStudio],
    ["worker-b~lemonade/model-32b", lemonade],
    ["pool/model-70b", pool],
  ]);
  const posts: Array<{ port: string; path: string; key: string | null; model: string }> = [];
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "127.0.0.1");
    assert.equal(init?.redirect, "error");
    if (url.pathname === "/api/tags") return Response.json({ models: [{ name: ollama.model }] });
    if (url.pathname === "/api/show") return Response.json({});
    if (url.pathname === "/v1/models") return Response.json({ data: [
      { id: lmStudio.model }, { id: lemonade.model, labels: ["chat"], downloaded: true },
    ] });
    const payload = JSON.parse(String(init?.body)) as { model: string };
    posts.push({ port: url.port, path: url.pathname, key: new Headers(init?.headers).get("authorization"), model: payload.model });
    if (url.port === "1111") return new Response(JSON.stringify({
      message: { content: "ok" }, done: true,
    }) + "\n");
    return Response.json({ choices: [{ message: { content: "ok" } }] });
  };
  const llm = createMachinesLlm(undefined, async id => routes.get(id)!, transport);
  for (const id of routes.keys()) {
    const result = await llm.complete({ prompt: "test", model: id });
    assert.equal(result.text, "ok");
    assert.equal(result.model, id);
  }
  assert.deepEqual(posts, [
    { port: "1111", path: "/api/chat", key: null, model: ollama.model },
    { port: "2222", path: "/v1/chat/completions", key: null, model: lmStudio.model },
    { port: "3333", path: "/v1/chat/completions", key: null, model: lemonade.model },
    { port: "4444", path: "/v1/chat/completions", key: "Bearer test-key", model: pool.model },
  ]);
});

test("checks Ollama and Lemonade again before sending a prompt and refuses a cloud model", async () => {
  for (const route of [ollama, lemonade]) {
    const transport: typeof fetch = async input => {
      const { pathname } = new URL(String(input));
      assert.ok(!pathname.includes("chat"), "no prompt request");
      if (pathname === "/api/tags") return Response.json({ models: [{ name: route.model, remote_host: "remote" }] });
      if (pathname === "/api/show") return Response.json({});
      return Response.json({ data: [{ id: route.model, labels: ["chat"], recipe: "cloud" }] });
    };
    const llm = createMachinesLlm("model", async () => route, transport);
    await assert.rejects(llm.complete({ prompt: "test" }), /could not verify|cloud API/);
  }
});
