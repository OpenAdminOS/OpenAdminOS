import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LocalSpeech } from "../dist-electron/electron/nova-speech/local.js";

// Use only the test profile. The production installer verifies all model sizes and hashes.
// See fixtures/asr/README.md for the source and license of the public speech samples.
const here = relative => fileURLToPath(new URL(relative, import.meta.url));
const directory = here("../../../.qa-cache/nova-speech/");
const base = "https://raw.githubusercontent.com/NousResearch/hermes-asr/bf5127252dd1d8854968869e32fd2f8fefb3c9e8/tests/clips/";
await mkdir(directory, { recursive: true });
async function fixture(name) {
  const file = join(directory, name);
  try {
    return await readFile(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const response = await fetch(base + name, { signal: AbortSignal.timeout(30_000) });
  assert.ok(response.ok, `Could not fetch ${name} (HTTP ${response.status})`);
  const data = Buffer.from(await response.arrayBuffer());
  await writeFile(file, data);
  return data;
}

// Character edits also work for languages without spaces between words.
function errorRate(reference, text) {
  const letters = value => Array.from(value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, ""));
  const a = letters(reference), b = letters(text);
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (const [i, x] of a.entries()) {
    let diagonal = row[0];
    row[0] = i + 1;
    for (const [j, y] of b.entries()) {
      const above = row[j + 1];
      row[j + 1] = Math.min(row[j] + 1, above + 1, diagonal + Number(x !== y));
      diagonal = above;
    }
  }
  return row[b.length] / a.length;
}

const speech = new LocalSpeech({
  directory, asr: here("../build/nova-asr/"), vad: here("../electron/native/nova-vad/silero_vad.onnx"),
  whisper: "",
}, { automaticNetworkRequests: async () => true });
try {
  assert.equal(speech.status().model, "tinyasr");
  speech.configure("builtin", "tinyasr", "auto", true);
  const clips = JSON.parse(await fixture("clips.json"));
  assert.equal(new Set(clips.map(row => row.language)).size, 18);
  for (const { clip, reference, language } of clips) {
    assert.match(clip, /^[a-z0-9-]+\.wav$/);
    const audio = ["en.wav", "es.wav", "pt.wav", "it.wav"].includes(clip)
      ? await readFile(here("./fixtures/asr/" + clip)) : await fixture(clip);
    const result = await speech.dictate(audio, AbortSignal.timeout(180_000));
    assert.equal(result.language, language.split("-")[0], clip);
    const rate = errorRate(reference, result.text);
    console.log(`${clip}: ${(rate * 100).toFixed(1)}% character error`);
    assert.ok(rate <= 0.12, `${clip} exceeded 12% character error: ${result.text}`);
    if (clip === "nl-long-2.wav") assert.match(result.text, /president(?:’s|'s|s)? speech/i);
  }
} finally {
  speech.stop();
}
