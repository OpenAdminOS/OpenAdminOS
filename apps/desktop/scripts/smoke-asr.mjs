import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Exercise the packaged binary and its actual bundled models without network access.
const executable = resolve(process.argv[2]);
const directory = dirname(executable);
const vad = fileURLToPath(new URL("../electron/native/nova-vad/silero_vad.onnx", import.meta.url));
const packs = [{ path: join(directory, "en-es-it-pt.tzf.gz"), languages: ["en", "es", "it", "pt"] }];
const audio = code => readFileSync(new URL(`./fixtures/asr/${code}.wav`, import.meta.url)).subarray(44);
const cases = [
  { pcm: Buffer.alloc(32_000), language: "en", expected: /^$/ },
  { pcm: audio("en"), detected: "en", expected: /^twentieth century research.*hidden and expressed/iu },
  { pcm: audio("es"), detected: "es", expected: /^no ha podido.*en los juegos/iu },
  { pcm: audio("pt"), detected: "pt", expected: /^nos arquipélagos.*de um iate/iu },
  { pcm: audio("it"), detected: "it", expected: /alta montagna.*fuoco nemico/iu },
  { pcm: audio("it").subarray(128_000, 160_000), preferred: ["en", "it"], detected: "it", expected: /sia stato causato/iu },
];
const input = cases.flatMap(({ pcm, language, preferred }, id) => {
  const header = Buffer.from(JSON.stringify({ id, samples: pcm.length / 2, packs, language, preferred }));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(header.length);
  return [length, header, pcm];
});
const run = spawnSync(executable, [vad, join(directory, "tinylid.bin.gz"), "2"], {
  input: Buffer.concat(input), encoding: "utf8", timeout: 60_000,
});
if (run.error) throw run.error;
assert.equal(run.status, 0, run.stderr);
const [ready, ...replies] = run.stdout.trim().split("\n").map(line => JSON.parse(line));
assert.equal(ready.ready, true);
assert.equal(replies.length, cases.length);
for (const [id, { expected, detected, preferred }] of cases.entries()) {
  const reply = replies[id];
  assert.equal(reply.id, id);
  assert.equal(reply.error, undefined);
  if (detected) assert.equal(reply.language, detected);
  if (preferred) assert.equal(reply.short, true);
  assert.match(reply.text, expected);
}
console.log("Speech helper is ready. Verified silence, four languages and a short Italian command.");
