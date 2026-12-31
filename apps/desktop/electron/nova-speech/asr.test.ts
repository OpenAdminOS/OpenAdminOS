import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { registerProviderFixtureDirectory } from "../../../../tests/provider-test-guard.mjs";
import { AsrRuntime } from "./asr.js";
import { correctAdminTerms } from "./admin-terms.js";

// The fixtures are executable scripts, which Windows cannot start directly.
const options = { skip: process.platform === "win32" };
const packs = [{ path: "/packs/en", languages: ["en"] }];

async function fake(t: { after(fn: () => Promise<void>): void }, body: string) {
  const root = await mkdtemp(join(tmpdir(), "nova-asr-"));
  const script = join(root, "fake.cjs");
  registerProviderFixtureDirectory(root);
  await writeFile(script, `#!${process.execPath}
let input = Buffer.alloc(0);
console.log('{"ready":true}');
process.stdin.on("data", chunk => {
  input = Buffer.concat([input, chunk]);
  while (input.length >= 4) {
    const size = input.readUInt32LE(0);
    if (input.length < 4 + size) return;
    const request = JSON.parse(input.subarray(4, 4 + size));
    const end = 4 + size + request.samples * 2;
    if (input.length < end) return;
    const pcm = input.subarray(4 + size, end);
    input = input.subarray(end);
    ${body}
  }
});
process.stdin.on("end", () => process.exit(0));
`, { mode: 0o700 });
  const runtime = new AsrRuntime(script, []);
  t.after(async () => { runtime.stop(); await rm(root, { recursive: true, force: true }); });
  return runtime;
}

test("frames recordings, serializes requests and reuses one process", options, async t => {
  const runtime = await fake(t, `console.log(JSON.stringify({ id: request.id, text: process.pid + ":" + pcm.length + ":" + request.language, language: "en" }));`);
  const signal = AbortSignal.timeout(5000);
  const [first, second] = await Promise.all([
    runtime.transcribe(new Uint8Array(64_000), packs, undefined, signal),
    runtime.transcribe(new Uint8Array(20), packs, "en", signal),
  ]);
  const [pid] = first.text.split(":");
  assert.equal(first.text, `${pid}:64000:null`);
  assert.equal(second.text, `${pid}:20:en`);
});

test("reports a failed recognition and starts a new process for the next one", options, async t => {
  const runtime = await fake(t, `if (request.samples === 1) process.exit(3); console.log(JSON.stringify({ id: request.id, text: "ok" }));`);
  await assert.rejects(runtime.transcribe(new Uint8Array(2), packs, undefined, AbortSignal.timeout(5000)), /stopped or could not start/);
  assert.equal((await runtime.transcribe(new Uint8Array(4), packs, undefined, AbortSignal.timeout(5000))).text, "ok");
});

test("cancelling ends the recognition at once and keeps the runtime usable", options, async t => {
  const runtime = await fake(t, `if (request.samples !== 1) console.log(JSON.stringify({ id: request.id, text: "ok" }));`);
  const controller = new AbortController();
  const pending = runtime.transcribe(new Uint8Array(2), packs, undefined, controller.signal);
  setTimeout(() => controller.abort(), 200);
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal((await runtime.transcribe(new Uint8Array(4), packs, undefined, AbortSignal.timeout(5000))).text, "ok");
});

test("restores product names without touching ordinary words", () => {
  for (const [heard, meant] of [
    ["Show me all non-compliant devices in tune.", "Show me all non-compliant devices in Intune."],
    ["Which devices have not sinked within tune in the last 30 days.", "Which devices have not synced with Intune in the last 30 days."],
    ["Are there any stale entraid groups", "Are there any stale Entra ID groups"],
    ["Which apps failed to install through Artopilot.", "Which apps failed to install through Autopilot."],
    ["What is Microsoft in tune?", "What is Microsoft Intune?"],
    ["The piano is in tune.", "The piano is in tune."],
    ["Is bitlocker enabled?", "Is BitLocker enabled?"],
    ["Is the piano in tune with the violin?", "Is the piano in tune with the violin?"],
    ["Enter the ID of the device", "Enter the ID of the device"],
  ] as const) assert.equal(correctAdminTerms(heard), meant);
});
