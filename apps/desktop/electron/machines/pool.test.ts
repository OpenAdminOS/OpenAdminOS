import assert from "node:assert/strict";
import { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import type { MachineHello, MachineRecord } from "@openadminos/agent-sdk";

import { registerProviderFixtureDirectory } from "../../../../tests/provider-test-guard.mjs";
import { poolArguments, rpcArguments, spawnLlama } from "./llama-process.js";
import { LLAMA_BUILD, verifyLlamaArchive } from "./llama-release.js";
import { checkMachinePool, MachinePool } from "./pool.js";

const hello = {
  name: "studio-pc", os: "test", appVersion: "1.0", llamaBuild: "b13146",
  hardware: { totalMemoryBytes: 16 * 1024 ** 3, unifiedMemory: false, gpus: [] },
  readyServers: [], wifi: true,
} satisfies MachineHello;
const worker: MachineRecord = {
  id: "worker", name: hello.name, role: "worker", host: "127.0.0.1", port: 8093, certificateFingerprint: "",
  pairedAt: "", lastSeen: null, status: "online", hello, rttMs: 4.99,
};

test("the archive must match the pinned digest", async t => {
  const dir = await mkdtemp(join(tmpdir(), "oaos-llama-hash-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const archive = join(dir, "llama.zip");
  await writeFile(archive, "archive bytes");
  const expected = createHash("sha256").update("archive bytes").digest("hex");
  await verifyLlamaArchive(archive, expected);
  await writeFile(archive, "changed bytes");
  await assert.rejects(verifyLlamaArchive(archive, expected), /did not match its pinned SHA-256/);
});

test("both llama.cpp processes bind to loopback without credentials in their arguments", () => {
  assert.deepEqual(rpcArguments(15432), ["-H", "127.0.0.1", "-p", "15432", "-c"]);
  assert.deepEqual(poolArguments("model.gguf", 15433, [15432, 15434]), [
    "-m", "model.gguf", "--alias", "openadminos-pool", "--host", "127.0.0.1", "--port", "15433",
    "--rpc", "127.0.0.1:15432,127.0.0.1:15434", "-ngl", "999",
  ]);
});

test("the server receives the key through LLAMA_API_KEY", async t => {
  const dir = await mkdtemp(join(tmpdir(), "oaos-llama-env-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  registerProviderFixtureDirectory(dir);
  const entry = join(dir, "server.cjs");
  const script = 'process.exit(process.env.LLAMA_API_KEY === "test-key" ? 0 : 1)';
  await writeFile(entry, script);
  const child = spawnLlama(process.execPath, dir, [entry], dir, AbortSignal.timeout(5_000), "test-key");
  assert.deepEqual(await once(child, "exit"), [0, null]);
});

test("pool start refuses missing workers, offline workers, incompatible versions, slow links and insufficient capacity", () => {
  const check = (changed: Partial<MachineRecord> = {}, size = 1) =>
    checkMachinePool([worker.id], [{ ...worker, ...changed }], hello, size);
  assert.throws(() => checkMachinePool([], [worker], hello, 1), /Select at least one/);
  assert.throws(() => checkMachinePool([worker.id, worker.id], [worker], hello, 1), /only once/);
  assert.throws(() => checkMachinePool(["unknown"], [worker], hello, 1), /unavailable for the pool/);
  assert.throws(() => check({ status: "offline" }), /unavailable for the pool/);
  assert.throws(() => check({ rttMs: undefined }), /unavailable for the pool/);
  assert.throws(() => check({ hello: { ...hello, appVersion: "0.9" } }), /studio-pc runs OpenAdminOS 0.9/);
  assert.throws(() => check({ hello: { ...hello, llamaBuild: "b13145" } }), /studio-pc runs llama.cpp b13145/);
  assert.throws(() => check({ rttMs: 5 }), /needs under 5 ms/);
  assert.throws(() => check({}, 29 * 1024 ** 3), /needs about 29 GB and the pool has 28 GB/);
  assert.match(check().warnings[0]!, /studio-pc is on Wi-Fi/);
});

test("worker drop aborts the running pool, closes the tunnel and invalidates the API endpoint", { skip: !LLAMA_BUILD }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "oaos-llama-pool-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "model.gguf");
  await writeFile(file, Buffer.concat([Buffer.from("GGUF"), Buffer.alloc(20)]));
  let closed = 0;
  const service = {
    list: async () => [worker],
    openTunnel: async () => ({ port: 15432, close: () => { closed++; } }),
  };
  const release = { binaries: async () => ({ server: "unused", rpc: "unused", directory: dir }) };
  const keys: string[] = [];
  const launch = {
    port: async () => 15433,
    spawn: (_binary: string, _cwd: string, args: string[], _cache: string, _signal: AbortSignal, apiKey?: string) => {
      assert.ok(apiKey);
      assert.equal(args.includes("--api-key"), false);
      assert.equal(args.includes(apiKey), false);
      keys.push(apiKey);
      return new ChildProcess();
    },
    wait: async () => undefined,
  };
  const pool = new MachinePool(service, release, hello.appVersion, () => hello.hardware, dir, undefined, launch);
  const input = { modelPath: file, machineIds: [worker.id] };
  assert.equal((await pool.start({ ...input, modelPath: join(dir, "missing.gguf") })).state, "error");
  assert.equal(keys.length, 0);
  assert.equal((await pool.start(input)).state, "running");
  assert.equal(pool.getRoute()!.apiKey, keys[0]);
  const signal = pool.getRoute()!.signal;
  pool.workerOffline(worker.id, worker.name);
  assert.equal(signal.aborted, true);
  assert.equal(closed, 1);
  assert.equal(pool.getRoute(), undefined);
  assert.match(pool.getStatus().error!, /studio-pc stopped responding/);
  assert.equal((await pool.start(input)).state, "running");
  assert.notEqual(keys[0], keys[1]);
  assert.equal(pool.stop().state, "stopped");
});
