import assert from "node:assert/strict";
import { test } from "node:test";

import {
  encodeMachineToken, machineFailureCopy, machineHealth, machineSplitLink, machineSplitVersion,
  parseMachineToken, pooledMachineCapacity, previewMachineLayerSplit,
} from "./machines.js";

const tokenFields = {
  host: "studio-pc.tailnet.ts.net", port: 8093, certificateFingerprint: "ab".repeat(32),
  secret: Buffer.alloc(16, 42).toString("base64url"),
};

test("pairing tokens round-trip DNS, IPv4 and bracketed IPv6 addresses", () => {
  for (const host of [tokenFields.host, "192.168.1.80", "fd7a:115c:a1e0::66", "::1"]) {
    const fields = { ...tokenFields, host };
    const encoded = encodeMachineToken(fields);
    if (host.includes(":")) assert.ok(encoded.includes(`:[${host}]:`));
    assert.deepEqual(parseMachineToken(encoded), fields);
  }
});

test("pairing tokens reject ambiguous hosts, invalid ports, fingerprints and secrets", () => {
  const token = encodeMachineToken(tokenFields);
  for (const altered of [
    token.replace(":1:", ":2:"), token + "\n", " " + token,
    token.replace(tokenFields.host, "[studio-pc]"), token.replace(tokenFields.host, "fd::1"),
    token.replace(tokenFields.host, "[fe80::a%2]"), token.replace(tokenFields.host, "-a"), token.replace(tokenFields.host, "studio\n"),
    token.replace(tokenFields.host, "127.1"), token.replace(tokenFields.host, "http://host"),
    token.replace(":8093:", ":08093:"), token.replace(":8093:", ":65536:"),
    token.replace(":8093:", ":0:"), token.replace(tokenFields.certificateFingerprint, "ab"),
    token.replace(tokenFields.certificateFingerprint, tokenFields.certificateFingerprint.toUpperCase()),
    token + "=", token.slice(0, -1) + "B",
  ]) {
    assert.throws(() => parseMachineToken(altered), /invalid.*Copy a new token/);
  }
  assert.throws(() => encodeMachineToken({ ...tokenFields, port: -1 }), /invalid/);
});

test("capacity reserves memory per machine and counts unified memory once", () => {
  const gib = 1024 ** 3;
  const gpus = [{ name: "GPU", vramBytes: 8 * gib }];
  assert.equal(pooledMachineCapacity([
    { totalMemoryBytes: 32 * gib, unifiedMemory: true, gpus },
    { totalMemoryBytes: 16 * gib, unifiedMemory: false, gpus },
    { totalMemoryBytes: gib, unifiedMemory: true, gpus: [] },
  ]), 52 * gib);
});

test("layer boundaries match llama.cpp cumulative weights", () => {
  assert.deepEqual(previewMachineLayerSplit(10, [2, 0, 1]), [7, 0, 3]);
  assert.deepEqual(previewMachineLayerSplit(4, [1, 1, 1]), [2, 1, 1]);
  assert.deepEqual(previewMachineLayerSplit(8, [0, 0]), [0, 0]);
  assert.deepEqual(previewMachineLayerSplit(7, []), []);
});

test("health and split gating use inclusive failure boundaries", () => {
  assert.equal(machineHealth(null, 0), "offline");
  assert.equal(machineHealth(1_000, 15_999), "online");
  assert.equal(machineHealth(1_000, 16_000), "offline");
  assert.deepEqual(machineSplitLink("studio", 4.999, false), {});
  assert.match(machineSplitLink("studio", 4.999, true).warning!, /Wi-Fi/);
  assert.equal(machineSplitLink("studio", 5, true).failure?.kind, "latency");
  assert.equal(machineSplitLink("studio", Infinity, false).failure?.kind, "offline");
});

test("both versions must match exactly and the llama.cpp build must be available", () => {
  const local = { appVersion: "1.0.0", llamaBuild: "b10301" };
  const remote = { name: "studio-pc", ...local };
  assert.equal(machineSplitVersion(local, remote), undefined);
  const mismatch = machineSplitVersion(local, { ...remote, llamaBuild: "b10276" });
  assert.equal(machineFailureCopy(mismatch!), "studio-pc runs llama.cpp b10276 and this machine runs b10301. Update OpenAdminOS on studio-pc, then try again.");
  assert.equal(machineSplitVersion(local, { ...remote, appVersion: "1.0.1" })?.kind, "version");
  assert.equal(machineSplitVersion({ ...local, llamaBuild: null }, { ...remote, llamaBuild: null })?.kind, "version");
});
