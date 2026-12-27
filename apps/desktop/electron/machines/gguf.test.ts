import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { ggufLayerCount, inspectMachineGguf } from "./gguf.js";

function u32(value: number) {
  const entry = Buffer.alloc(4);
  entry.writeUInt32LE(value);
  return entry;
}

function u64(value: number) {
  return Buffer.concat([u32(value), u32(0)]);
}

function text(value: string) {
  return Buffer.concat([u64(Buffer.byteLength(value)), Buffer.from(value)]);
}

function exampleHeader() {
  return Buffer.concat([
    Buffer.from("GGUF"), u32(3), u64(0), u64(4),
    text("other.block_count"), u32(4), u32(128),
    text("example.block_count"), u32(4), u32(64),
    text("tokenizer.ggml.tokens"), u32(9), u32(8), u64(2), text("a"), text("b"),
    text("general.architecture"), u32(8), text("example"),
  ]);
}

test("reads the architecture's layer count while skipping unrelated GGUF metadata", () => {
  const header = exampleHeader();
  assert.equal(ggufLayerCount(header), 64);
  assert.equal(ggufLayerCount(header.subarray(0, header.length - 1)), null);
});


test("rejects shard names, wrong extensions and files without GGUF magic", async t => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-gguf-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const shard = join(dir, "model-00001-of-00002.gguf");
  const wrongExtension = join(dir, "model.bin");
  const wrongMagic = join(dir, "invalid.gguf");
  await Promise.all([
    writeFile(shard, exampleHeader()),
    writeFile(wrongExtension, exampleHeader()),
    writeFile(wrongMagic, Buffer.alloc(24)),
  ]);
  await assert.rejects(inspectMachineGguf(shard), /single GGUF file/);
  await assert.rejects(inspectMachineGguf(wrongExtension), /not a readable GGUF model/);
  await assert.rejects(inspectMachineGguf(wrongMagic), /not a readable GGUF model/);
});

test("inspects a valid GGUF file with and without a layer preview", async t => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-gguf-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const name = "model.gguf";
  const path = join(dir, name);
  const header = exampleHeader();
  await writeFile(path, header);
  const expected = { path, name, sizeBytes: header.length };
  assert.deepEqual(await inspectMachineGguf(path), { ...expected, layers: null });
  assert.deepEqual(await inspectMachineGguf(path, true), { ...expected, layers: 64 });
});
