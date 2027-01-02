import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { localModelCatalog } from "@openadminos/agent-sdk";
import { createDirectHttpFixture } from "../../../tests/provider-test-guard.mjs";
import { CATALOG_DOMAIN, MODEL_CATALOG_LIMIT, verifyModelCatalog } from "./model-catalog-format.js";
import { ModelCatalogUpdates } from "./model-catalog-updates.js";
import { directFetch } from "./retrieval/direct-fetch.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
const now = Date.now();
const catalog = { schema: 1, version: 3, publishedAt: now, expiresAt: now + 86_400_000, models: localModelCatalog };
function signed(data: unknown, key = privateKey) {
  const payload = JSON.stringify(data);
  return JSON.stringify({ payload, signature: sign(null, Buffer.from(CATALOG_DOMAIN + payload), key).toString("base64url") });
}

async function cache(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "oa-catalog-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return join(dir, "catalog.json");
}

test("manual catalog refresh fetches a fixed path only, verifies, saves and reloads without a network request", async t => {
  const file = await cache(t);
  let body = signed(catalog);
  let status = 200;
  let hits = 0;
  const server = createDirectHttpFixture((request, response) => {
    hits++;
    assert.equal(request.method, "GET");
    assert.equal(request.url, "/models/catalog-v1.json");
    response.writeHead(status, { Location: "/ignored" });
    response.write(body.slice(0, 100));
    response.end(body.slice(100));
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const fetchCatalog: typeof directFetch = (url, init) => {
    assert.equal(url, "https://raw.githubusercontent.com/OpenAdminOS/OpenAdminOS/main/models/catalog-v1.json");
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.body, undefined);
    return directFetch(`http://127.0.0.1:${address.port}/models/catalog-v1.json`, init);
  };
  const updates = new ModelCatalogUpdates(file, pem, fetchCatalog);
  assert.equal(updates.current().signed, undefined);
  assert.equal(hits, 0);
  const pending = updates.refresh();
  await assert.rejects(updates.refresh(), /already running/);
  await pending;
  assert.equal(updates.current().version, 3);
  assert.deepEqual(updates.current().signed?.models, localModelCatalog);
  const original = body;
  assert.equal(await readFile(file, "utf8"), original);
  assert.equal(new ModelCatalogUpdates(file, pem, fetchCatalog).current().version, 3);
  assert.equal(hits, 1);
  await updates.refresh(); // identical is idempotent
  status = 302;
  await assert.rejects(updates.refresh(), /Could not read/);
  assert.equal(hits, 3);
  status = 200;
  for (body of [
    original.replace("OpenAdmin 8B", "Tampered"), signed(catalog, generateKeyPairSync("ed25519").privateKey),
    "malformed", signed({ ...catalog, version: 2 }), signed({ ...catalog, models: [] }),
    signed({ ...catalog, models: localModelCatalog.slice(1) }),
    signed({ ...catalog, version: 4, publishedAt: now - 20_000, expiresAt: now - 10_000 }),
    signed({ ...catalog, version: 4, publishedAt: now + 60_000 }),
    "a".repeat(MODEL_CATALOG_LIMIT + 1),
  ]) {
    await assert.rejects(updates.refresh());
    assert.equal(updates.current().version, 3);
    assert.equal(await readFile(file, "utf8"), original);
  }
  body = signed({ ...catalog, version: 4 });
  await updates.refresh();
  assert.equal(updates.current().version, 4);
});

test("no key means no requests, even if a cached catalog exists", async t => {
  const file = await cache(t);
  await writeFile(file, signed(catalog));
  let hits = 0;
  const updates = new ModelCatalogUpdates(file, "", async () => { hits++; return new Response(); });
  assert.equal(updates.current().canRefresh, false);
  assert.equal(updates.current().signed, undefined);
  await assert.rejects(updates.refresh(), /no model catalog signing key/);
  assert.equal(hits, 0);
});

test("expiry falls back without allowing rollback, and a corrupt cache or failed save keeps the bundle", async t => {
  const file = await cache(t);
  await writeFile(file, signed(catalog));
  let time = now;
  const updates = new ModelCatalogUpdates(file, pem, async () =>
    new Response(signed({ ...catalog, version: 2, expiresAt: time + 60_000 })), () => time);
  assert.equal(updates.current().version, 3);
  time = catalog.expiresAt;
  assert.equal(updates.current().signed, undefined);
  assert.match(updates.current().warning!, /validity period/);
  await assert.rejects(updates.refresh(), /stale/);
  await writeFile(file, "broken");
  const broken = new ModelCatalogUpdates(file, pem);
  assert.equal(broken.current().signed, undefined);
  assert.match(broken.current().warning!, /could not be verified/);
  const failed = new ModelCatalogUpdates(join(file, "catalog.json"), pem, async () => new Response(signed(catalog)));
  await assert.rejects(failed.refresh(), /Could not save/);
  assert.equal(failed.current().signed, undefined);
});

test("even signed catalogs must contain unambiguous bounded models with safe runtime references", () => {
  const model = localModelCatalog[0]!;
  const quant = model.quants[0]!;
  for (const change of [
    { nLayers: -1 }, { ollamaContextPin: undefined }, { paramsActive: model.paramsTotal + 1 }, { maxContext: 0 },
    { extra: true }, { slidingWindow: { layers: [1, 1], tokens: 2 } }, { displayName: "bad\nname" },
    { sources: ["http://localhost", "https://example.org"] }, { quants: [quant, quant] },
    ...["evil.example/path:tag", "localhost/tag:test", "model:cloud", "../test:tag", "model:tag?x", "model:tag\n"].map(ollama => ({ quants: [{ ...quant, ollama }] })),
    ...["https://huggingface.co.evil.org/o/m", "https://huggingface.co/org/m?ref=x", "https://huggingface.co/o/..", "file:///etc"].map(url =>
      ({ quants: [{ ...model.quants[1], lmStudio: { model: url, quantization: "Q4_K_M" } }] })),
    { quants: [{ ...quant, bytes: 0 }] }, { quants: [{ ...quant, manifestDigest: undefined }] },
  ]) assert.throws(() => verifyModelCatalog(signed({ ...catalog, models: [{ ...model, ...change }] }), pem));
  assert.throws(() => verifyModelCatalog(signed({ ...catalog, models: [model, model] }), pem));
  assert.throws(() => verifyModelCatalog(signed({ ...catalog, schema: 2 }), pem));
  assert.throws(() => verifyModelCatalog(signed(catalog), generateKeyPairSync("ed448").publicKey.export({ type: "spki", format: "pem" }).toString()));
});
