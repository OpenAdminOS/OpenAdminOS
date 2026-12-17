import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { sanitizeMachinesConfig } from "./config.js";
import { createMachineIdentity } from "./identity.js";

function worker(host: string) {
  return {
    id: randomUUID(), name: "worker", host, port: 8093, role: "worker",
    certificateFingerprint: "ab".repeat(32), pairedAt: "2026-12-17T00:00:00.000Z",
    certificate: undefined as string | undefined, lastSeen: null, status: "offline",
  };
}

test("saved worker and coordinator records keep IPv6 zone IDs after reloading from disk", async t => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-machines-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "state.json");
  const peers = ["fe80::1%en0", "fe80::abcd%eth0", "fe80::1%12", "fe80::1%eth_0.2-lan"].map(worker);
  const identity = createMachineIdentity();
  peers.push({
    ...worker("fe80::2%en0"), name: "coordinator", role: "coordinator", port: 0,
    certificate: identity.cert, certificateFingerprint: identity.fingerprint,
  });
  await writeFile(path, JSON.stringify({ machines: { peers, revoked: [] } }));
  const saved = JSON.parse(await readFile(path, "utf8")) as { machines: unknown };
  assert.deepEqual(sanitizeMachinesConfig(saved.machines).peers, peers);
});

test("malformed saved machine addresses are skipped with a local warning", t => {
  const warn = t.mock.method(console, "warn", () => {});
  const valid = worker("fe80::1%en0");
  const invalid = [
    "fe80::1%", "fe80::1%en0%2", "fe80::1%en/0", "fe80::1%en0\n", "fe80::1%en 0",
    `fe80::1%${"a".repeat(65)}`, "fe80::invalid%en0", "192.168.1.1%en0", "worker%en0",
  ].map(worker);

  assert.deepEqual(sanitizeMachinesConfig({ peers: [valid, ...invalid] }).peers, [valid]);
  assert.equal(warn.mock.callCount(), invalid.length);
  for (const [index, call] of warn.mock.calls.entries()) {
    assert.match(String(call.arguments[0]), new RegExp(`Skipped invalid paired machine record ${index + 2}\\.`));
  }
});


test("invalid saved revocations are skipped with a local warning", t => {
  const warn = t.mock.method(console, "warn", () => {});
  const valid = { ...worker("fe80::1%en0"), revokedAt: 0 };
  const invalid = { ...worker("fe80::2%en0"), revokedAt: -1 };
  assert.deepEqual(sanitizeMachinesConfig({ revoked: [valid, invalid] }).revoked, [valid]);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0]?.arguments[0]), /Skipped invalid revoked machine record 2\./);
});
