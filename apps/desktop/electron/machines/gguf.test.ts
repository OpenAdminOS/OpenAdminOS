import assert from "node:assert/strict";
import { test } from "node:test";

import { ggufLayerCount } from "./gguf.js";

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

test("reads the architecture's layer count while skipping unrelated GGUF metadata", () => {
  const header = Buffer.concat([
    Buffer.from("GGUF"), u32(3), u64(0), u64(4),
    text("other.block_count"), u32(4), u32(128),
    text("example.block_count"), u32(4), u32(64),
    text("tokenizer.ggml.tokens"), u32(9), u32(8), u64(2), text("a"), text("b"),
    text("general.architecture"), u32(8), text("example"),
  ]);
  assert.equal(ggufLayerCount(header), 64);
  assert.equal(ggufLayerCount(header.subarray(0, header.length - 1)), null);
});
