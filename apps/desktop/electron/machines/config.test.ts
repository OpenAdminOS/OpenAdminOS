import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { sanitizeMachinesConfig } from "./config.js";

function worker(host: string) {
  return {
    id: randomUUID(), name: "worker", host, port: 8093, role: "worker",
    certificateFingerprint: "ab".repeat(32), pairedAt: "2026-12-17T00:00:00.000Z",
    certificate: undefined, lastSeen: null, status: "offline",
  };
}

test("saved worker records keep IPv6 zone IDs after reloading from disk", async t => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-machines-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "state.json");
  const peers = ["fe80::1%en0", "fe80::abcd%eth0", "fe80::1%12", "fe80::1%eth_0.2-lan"].map(worker);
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
