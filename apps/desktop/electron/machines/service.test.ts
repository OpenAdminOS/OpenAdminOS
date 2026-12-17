import assert from "node:assert/strict";
import { once } from "node:events";
import { createConnection, createServer } from "node:net";
import { test } from "node:test";
import { connect as connectTls } from "node:tls";
import { setTimeout as delay } from "node:timers/promises";

import type { MachineHello } from "@openadminos/agent-sdk";
import { encodeMachineToken, MACHINE_TOKEN_LIFETIME_MS, parseMachineToken } from "@openadminos/runtime";

import { sanitizeMachinesConfig } from "./config.js";
import { createMachineIdentity, loadMachineIdentity } from "./identity.js";
import { LlamaDownloadDisabledError } from "./llama-release.js";
import { MachinesService, type MachinesConfig } from "./service.js";
import { connectMachine, listen, MACHINE_ALPN, PAIRING_ALPN, readFrame, writeFrame } from "./transport.js";

function machine(name: string, opts: {
  rpc?: number;
  allowed?: () => boolean;
  startRpc?: () => Promise<void>;
  stopRpc?: () => void;
  socketTimeoutMs?: number;
  config?: MachinesConfig;
} = {}) {
  const identity = createMachineIdentity();
  let time = Date.now();
  let saved = JSON.stringify(opts.config ?? { peers: [], revoked: [] });
  const hello: MachineHello = {
    name, os: "test", appVersion: "0.8.1", llamaBuild: null,
    hardware: { totalMemoryBytes: 16 * 1024 ** 3, unifiedMemory: false, gpus: [] },
    readyServers: [],
  };
  const service = () => new MachinesService({
    load: async () => sanitizeMachinesConfig(JSON.parse(saved)),
    save: async next => { saved = JSON.stringify(next); },
    identity: async () => identity, hello: async () => hello,
    sharingAllowed: opts.allowed ?? (() => true), port: 0, socketTimeoutMs: opts.socketTimeoutMs,
    now: () => time, rpcPort: () => opts.rpc,
    ...(opts.rpc ? { startRpc: opts.startRpc ?? (async () => undefined), stopRpc: opts.stopRpc } : {}),
  });
  return {
    service, identity, hello,
    savedConfig: () => JSON.parse(saved) as MachinesConfig,
    advance: (ms: number) => { time += ms; },
  };
}

async function until(check: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + 8_000;
  do {
    if (await check()) return;
    await delay(25);
  } while (Date.now() < end);
  assert.fail("Machine state did not converge");
}

test("identity survives reload and is not reset when a stored key is invalid", async () => {
  let data: string | undefined;
  const storage = { get: async () => data, set: async (_key: string, value: string) => { data = value; } };
  const initial = await loadMachineIdentity(storage);
  assert.equal((await loadMachineIdentity(storage)).fingerprint, initial.fingerprint);
  data = JSON.stringify({ cert: initial.cert, key: createMachineIdentity().key });
  await assert.rejects(loadMachineIdentity(storage), /do not match/);
});

test("TLS worker gates application traffic by pin and tokens are single use, expiring and rate limited", { timeout: 15_000 }, async t => {
  const workerHost = machine("worker");
  const worker = workerHost.service();
  const coordinatorHost = machine("coordinator");
  const coordinator = coordinatorHost.service();
  t.after(() => { worker.stop(); coordinator.stop(); });
  assert.equal((await worker.status()).sharing, false);
  await worker.enable("127.0.0.1");

  const expired = await worker.issueToken();
  await assert.rejects(worker.issueToken(), /Wait a few seconds/);
  workerHost.advance(MACHINE_TOKEN_LIFETIME_MS);
  await assert.rejects(coordinator.add(expired.token), /expired or was already used/);
  const token = await worker.issueToken();
  const address = parseMachineToken(token.token);
  await assert.rejects(connectMachine(address, createMachineIdentity(), MACHINE_ALPN), /did not answer/);
  assert.equal((await worker.list()).length, 0);

  const wrongPin = encodeMachineToken({ ...address, certificateFingerprint: "00".repeat(32) });
  await assert.rejects(coordinator.add(wrongPin), /different identity/);
  assert.equal((await worker.list()).length, 0);
  const wrongSecret = encodeMachineToken({ ...address, secret: Buffer.alloc(16, 1).toString("base64url") });
  await assert.rejects(coordinator.add(wrongSecret), /secret was refused/);
  assert.equal((await worker.list()).length, 0);

  const paired = await coordinator.add(token.token);
  await until(async () => (await coordinator.list()).some(peer => peer.status === "online" && peer.rttMs !== undefined));
  assert.equal((await worker.list())[0]?.name, "coordinator");
  assert.equal((await coordinator.list())[0]?.hello?.name, "worker");
  await assert.rejects(connectMachine(address, createMachineIdentity(), PAIRING_ALPN), /expired or was already used/);
  const stranger = createMachineIdentity();
  const unpinned = connectTls({
    host: address.host, port: address.port, cert: stranger.cert, key: stranger.key,
    rejectUnauthorized: false, minVersion: "TLSv1.3", ALPNProtocols: [MACHINE_ALPN],
  });
  t.after(() => unpinned.destroy());
  let received = 0;
  const rejected = new Promise<void>(resolve => unpinned.once("close", resolve));
  unpinned.on("error", () => unpinned.destroy());
  unpinned.on("data", chunk => { received += chunk.length; });
  unpinned.once("secureConnect", () => writeFrame(unpinned, { type: "hello", id: paired.id, hello: coordinatorHost.hello }));
  await rejected;
  assert.equal(received, 0);

  const denied = await connectMachine(address, coordinatorHost.identity, MACHINE_ALPN);
  writeFrame(denied, { type: "tunnel", id: paired.id, target: { host: "127.0.0.1", port: 1 } });
  assert.equal((await readFrame(denied)).type, "target-refused");
  denied.destroy();

  await coordinator.remove(paired.id);
  await until(async () => (await worker.list()).length === 0);
  assert.equal((await coordinator.list()).length, 0);
  workerHost.advance(60_000);
  const replacement = await worker.issueToken();
  const replacementParts = parseMachineToken(replacement.token);
  const wrongReplacement = encodeMachineToken({ ...replacementParts, secret: Buffer.alloc(16, 2).toString("base64url") });
  for (let attempt = 0; attempt < 5; attempt++) {
    await assert.rejects(coordinator.add(wrongReplacement), /secret was refused/);
  }
  await assert.rejects(coordinator.add(replacement.token), /Too many pairing attempts/);
});

test("the paired worker returns a download refusal to the coordinator", { timeout: 12_000 }, async t => {
  const worker = machine("worker", {
    rpc: 1,
    startRpc: async () => { throw new LlamaDownloadDisabledError(); },
  }).service();
  const coordinator = machine("coordinator").service();
  t.after(() => { worker.stop(); coordinator.stop(); });
  await worker.enable("127.0.0.1");
  const record = await coordinator.add((await worker.issueToken()).token);
  await until(async () => (await coordinator.list())[0]?.status === "online");

  let refusal: string | undefined;
  const tunnel = await coordinator.openTunnel(record.id, "rpc", (phase, reason) => {
    if (phase === "connect") refusal = reason ?? "unknown";
  });
  const local = createConnection({ port: tunnel.port, host: "127.0.0.1" });
  t.after(() => local.destroy());
  await until(async () => refusal !== undefined);
  assert.equal(refusal, "llama-download-disabled");
});

test("the worker releases idle and terminal TLS connections with an open peer write half", { timeout: 4_000 }, async t => {
  const worker = machine("worker", { socketTimeoutMs: 200 }).service();
  t.after(() => worker.stop());
  await worker.enable("127.0.0.1");
  const { token } = await worker.issueToken();
  const address = parseMachineToken(token);
  const identity = createMachineIdentity();

  const idle = await connectMachine(address, identity, PAIRING_ALPN);
  t.after(() => idle.destroy());
  assert.equal(idle.allowHalfOpen, true);
  idle.resume();
  await once(idle, "end");
  assert.equal(idle.writableEnded, false);

  const rejected = await connectMachine(address, identity, PAIRING_ALPN);
  t.after(() => rejected.destroy());
  writeFrame(rejected, { type: "pair", secret: Buffer.alloc(16, 1).toString("base64url") });
  assert.equal((await readFrame(rejected)).type, "secret-refused");
  assert.equal(rejected.writableEnded, false);
  await until(() => new Promise((resolve, reject) => {
    worker["listener"]!.getConnections((error, count) => error ? reject(error) : resolve(count === 0));
  }));
});

test("loopback tunnel forwards bytes, closes on revocation and preserves peer records on restart", { timeout: 18_000 }, async t => {
  // Use an app-owned ephemeral stand-in for the lazily launched RPC child.
  let connected = 0;
  const endpoint = createServer({ allowHalfOpen: true }, socket => {
    connected++;
    let chunks = "";
    socket.on("data", chunk => { chunks += chunk.toString(); });
    socket.on("end", () => socket.end(`echo ${chunks}`));
  });
  t.after(() => { endpoint.close(); });
  const rpc = await listen(endpoint, "127.0.0.1", 0);
  let stopped = 0;
  const workerHost = machine("worker", { rpc, stopRpc: () => { stopped++; } });
  const worker = workerHost.service();
  const coordinatorHost = machine("coordinator");
  const coordinator = coordinatorHost.service();
  t.after(() => { worker.stop(); coordinator.stop(); });
  await worker.enable("127.0.0.1");
  const { token } = await worker.issueToken();
  const record = await coordinator.add(token);
  await until(async () => (await coordinator.list())[0]?.status === "online");
  worker.stop();
  coordinator.stop();

  const restartedWorker = workerHost.service();
  const restarted = coordinatorHost.service();
  t.after(() => { restartedWorker.stop(); restarted.stop(); });
  assert.equal((await restartedWorker.status()).sharing, true);
  await until(async () => (await restarted.list())[0]?.status === "online");
  assert.equal((await restarted.list())[0]?.id, record.id);
  const tunnel = await restarted.openTunnel(record.id, "rpc");
  const local = createConnection({ port: tunnel.port, host: "127.0.0.1" });
  local.on("error", () => local.destroy());
  t.after(() => local.destroy());
  await once(local, "connect");
  local.end("local model bytes");
  const chunks: Buffer[] = [];
  for await (const chunk of local) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString(), "echo local model bytes");
  await until(async () => stopped === 1);

  const revokedStream = createConnection({ port: tunnel.port, host: "127.0.0.1" });
  t.after(() => revokedStream.destroy());
  await once(revokedStream, "connect");
  const streamClosed = new Promise<void>((resolve, reject) => {
    revokedStream.once("close", resolve);
    revokedStream.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "ECONNRESET") reject(error);
    });
  });
  revokedStream.write("more bytes");
  await until(async () => connected === 2);
  await restartedWorker.remove(record.id);
  await streamClosed;
  await until(async () => stopped === 2);
  await until(async () => (await restarted.list()).length === 0);
  await assert.rejects(restarted.openTunnel(record.id, "rpc"), /not paired/);
  const refused = createConnection({ port: tunnel.port, host: "127.0.0.1" });
  await assert.rejects(once(refused, "connect"), { code: "ECONNREFUSED" });
});

test("managed policy blocks an explicit enable and a saved worker at startup", async t => {
  let allowed = true;
  const host = machine("worker", { allowed: () => allowed });
  const first = host.service();
  t.after(() => first.stop());
  await first.enable("127.0.0.1");
  first.stop();
  allowed = false;
  const restarted = host.service();
  t.after(() => restarted.stop());
  assert.equal((await restarted.status()).sharingAllowed, false);
  assert.equal((await restarted.status()).sharing, false);
  await assert.rejects(restarted.enable("127.0.0.1"), /policy blocks.*Ask IT/);
});

test("expired revocations are removed from storage and their certificates are no longer trusted", { timeout: 15_000 }, async t => {
  const workerHost = machine("worker");
  const coordinatorHost = machine("coordinator");
  const worker = workerHost.service();
  const coordinator = coordinatorHost.service();
  t.after(() => { worker.stop(); coordinator.stop(); });
  await worker.enable("127.0.0.1");
  const { token } = await worker.issueToken();
  const peer = await coordinator.add(token);
  coordinator.stop();
  await worker.remove(peer.id);
  assert.deepEqual(workerHost.savedConfig().peers, []);
  assert.equal(workerHost.savedConfig().revoked[0]?.id, peer.id);
  worker.stop();

  workerHost.advance(30 * 24 * 60 * 60_000);
  const restarted = workerHost.service();
  t.after(() => restarted.stop());
  const status = await restarted.status();
  assert.equal(status.sharing, true);
  assert.deepEqual(workerHost.savedConfig().revoked, []);
  const address = { ...parseMachineToken(token), port: status.port! };
  await assert.rejects(async () => {
    const socket = await connectMachine(address, coordinatorHost.identity, MACHINE_ALPN);
    try {
      writeFrame(socket, { type: "hello", id: peer.id, hello: coordinatorHost.hello });
      await readFrame(socket);
    } finally {
      socket.destroy();
    }
  }, /did not answer/);
});


test("startup timestamps legacy revocations and the heartbeat prunes them at expiry", { timeout: 10_000 }, async t => {
  const revoked: MachinesConfig["revoked"][number] = {
    id: "00000000-0000-0000-0000-000000000001", name: "worker", host: "127.0.0.1",
    port: 8093, role: "worker", certificateFingerprint: "ab".repeat(32),
    pairedAt: "2026-12-17T00:00:00.000Z", lastSeen: null, status: "offline",
  };
  const host = machine("coordinator", { config: { peers: [], revoked: [revoked] } });
  const service = host.service();
  t.after(() => service.stop());
  await service.start();
  const timestamp = host.savedConfig().revoked[0]?.revokedAt;
  assert.equal(typeof timestamp, "number");
  host.advance(30 * 24 * 60 * 60_000);
  await until(async () => host.savedConfig().revoked.length === 0);
});
