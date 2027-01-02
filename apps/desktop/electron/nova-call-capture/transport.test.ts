import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createDirectHttpFixture as createServer } from "../../../../tests/provider-test-guard.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createTestAppStateStore } from "../../tests/app-state-store-fixture.js";

test("call assist verifies Ollama and sends suggestions directly, refusing cloud aliases and redirects", async t => {
  const model = "local-call:1b";
  const requests: string[] = [];
  let cloud = false;
  let redirect = false;
  const server = createServer((req, res) => {
    req.resume();
    requests.push(req.url!);
    if (req.url === "/api/tags") {
      return res.end(JSON.stringify({ models: [{ name: model, ...(cloud ? { remote_host: "https://ollama.com" } : {}) }] }));
    }
    if (req.url === "/api/show") return res.end(JSON.stringify({ capabilities: ["completion"] }));
    if (req.url !== "/api/chat") return res.writeHead(404).end();
    if (redirect) return res.writeHead(307, { location: "/refused" }).end();
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.end(JSON.stringify({ model, done: true, message: { role: "assistant", content: "Local suggestion" } }) + "\n");
  });
  const dir = await mkdtemp(join(tmpdir(), "openadminos-call-assist-"));
  const filePath = join(dir, "state.json");
  const previous = process.env.OPENAGENTS_OLLAMA_URL;
  t.after(async () => {
    if (previous === undefined) delete process.env.OPENAGENTS_OLLAMA_URL;
    else process.env.OPENAGENTS_OLLAMA_URL = previous;
    server.close();
    server.closeAllConnections();
    await rm(dir, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  process.env.OPENAGENTS_OLLAMA_URL = "http://127.0.0.1:" + address.port;
  const globalFetch = t.mock.method(globalThis, "fetch", () => { throw new Error("No global dispatcher for call audio"); });
  await writeFile(filePath, JSON.stringify({
    activeProviderId: "ollama", activeModelByProviderId: { ollama: model }, tenants: [], installedAgents: [], runs: [],
    automaticNetworkRequestsEnabled: false,
  }));
  const store = createTestAppStateStore({
    filePath, userDataPath: dir, appVersion: "0.8.1", statsApiUrl: "",
    tokenStore: { read: async () => "", write: async () => undefined },
    providerListFactory: () => [{
      id: "ollama", name: "Ollama", description: "", status: "connected", isLocal: true, models: [model], defaultModel: model,
    }],
  });
  try {
    const context = await store.novaCallContext();
    assert.ok(context);
    const llm = await context.model();
    const input = { prompt: "Synthetic call transcript", system: "Suggest a reply" };
    assert.equal((await llm.complete(input)).text, "Local suggestion");
    cloud = true;
    await assert.rejects(llm.complete(input), /on-device/);
    assert.equal(await store.novaCallContext(), undefined);
    assert.equal(requests.filter(path => path === "/api/chat").length, 1);
    cloud = false;
    redirect = true;
    await assert.rejects(llm.complete(input));
    assert.ok(!requests.includes("/refused"));
    assert.equal(globalFetch.mock.callCount(), 0);
  } finally {
    store.close();
  }
});
