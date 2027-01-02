import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtemp, mkdir, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { UtilityProcess } from "electron";
import { LocalSpeech } from "./local.js";
import { SpeechModelIntegrity } from "./models.js";

const good = "good model";
const file = { path: "model.bin", url: "https://example.invalid/model.bin", bytes: good.length, sha256: createHash("sha256").update(good).digest("hex") };

async function fixture(t: TestContext, dependencies: ConstructorParameters<typeof LocalSpeech>[1] = {}, locales: string[] = []) {
  const root = await mkdtemp(join(tmpdir(), "nova-local-"));
  const target = join(root, "voice-v1");
  await mkdir(target);
  await writeFile(join(target, file.path), good);
  const paths = { directory: root, whisper: join(root, "whisper"), asr: join(root, "asr"), vad: join(root, "vad.onnx"), locales };
  const recognizer = { transcribe: async () => ({ text: "devices in tune", language: "en" }), stop() {} };
  const open = () => new LocalSpeech(paths, { recognizer, automaticNetworkRequests: async () => true, ...dependencies, files: () => [file] });
  const speech = open();
  t.after(async () => { speech.stop(); await rm(root, { recursive: true, force: true }); });
  return { speech, root, target, open };
}

const wav = () => {
  const audio = Buffer.alloc(44 + 32_000, 1);
  audio.write("RIFF", 0); audio.writeUInt32LE(audio.length - 8, 4); audio.write("WAVEfmt ", 8); audio.writeUInt32LE(16, 16);
  audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22); audio.writeUInt32LE(16000, 24); audio.writeUInt32LE(32000, 28);
  audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34); audio.write("data", 36); audio.writeUInt32LE(32_000, 40);
  return audio;
};
const soon = () => AbortSignal.timeout(5000);

test("short-command hints use installed locales and the last three distinct reliable languages for this app run", async t => {
  let heard = "es";
  let confidence = 0.96;
  let hints: readonly string[] = [];
  const { speech, open } = await fixture(t, {
    fetch: async () => new Response(good),
    recognizer: { stop() {}, async transcribe(_pcm, _packs, language, _signal, preferred) {
      hints = preferred ?? [];
      return { text: "ok", language: language ?? heard, confidence, detected: heard };
    } },
  }, ["de-DE", "tr-TR"]);
  await speech.dictate(wav(), soon());
  assert.deepEqual(hints, ["en"]);
  await speech.install("fr-de");
  for (heard of ["it", "fr", "it", "pt"]) await speech.transcribe(wav(), soon());
  confidence = 0.3;
  heard = "es";
  await speech.dictate(wav(), soon());
  await speech.dictate(wav(), soon());
  assert.deepEqual(hints, ["en", "it", "pt", "fr", "de"]);
  await open().dictate(wav(), soon());
  assert.deepEqual(hints, ["en", "de"]);
});

test("TinyASR is the default even with a Turbo download, and an explicit Turbo choice survives", async t => {
  const { root, open } = await fixture(t);
  await mkdir(join(root, "models-v1-turbo"));
  await writeFile(join(root, "models-v1-turbo", file.path), good);
  for (const model of ["auto", "small", "tinyasr", "turbo"]) {
    await writeFile(join(root, "settings.json"), JSON.stringify({ model }));
    const status = open().status();
    assert.equal(status.turbo.installed, true);
    assert.equal(status.model, model === "turbo" ? "turbo" : "tinyasr");
  }
});

test("recognizes speech without any download and restores product names", async t => {
  const { speech, target } = await fixture(t);
  await rm(target, { recursive: true });
  assert.equal(speech.status().ready, true);
  assert.equal(speech.voiceInstalled, false);
  assert.deepEqual(await speech.dictate(wav(), soon()), { text: "devices in Intune", language: "en" });
  await assert.rejects(speech.speak("Hello", soon()), /Download Nova's voice/);
});

test("TinyASR gets quiet speech intact and rejects malformed WAV input", async t => {
  const audio = wav();
  audio.fill(0, 44);
  audio.writeInt16LE(120, 44);
  audio.writeInt16LE(24000, 16044);
  const { speech } = await fixture(t, { recognizer: { stop() {}, async transcribe(pcm) {
    assert.deepEqual(pcm, audio.subarray(44));
    return { text: "ok" };
  } } });
  await speech.dictate(audio, soon());
  await assert.rejects(speech.dictate(audio.subarray(0, -2), soon()), /supported format/);
});

test("only an explicit opt-in and confident longer speech download a pack and retry the same audio once", async t => {
  let downloads = 0;
  const audio = wav();
  let confidence = 0.96;
  let short = false;
  let retries = 0;
  const { speech, open } = await fixture(t, {
    fetch: async () => { downloads++; return new Response(good); },
    recognizer: { stop() {}, async transcribe(pcm, packs, language) {
      if (language === "de") {
        retries++;
        assert.deepEqual(pcm, audio.subarray(44));
        assert.deepEqual(packs.map(pack => pack.languages), [["fr", "de"]]);
        return { text: "Guten Tag", language };
      }
      return { text: "wrong", detected: "de", language: "en", confidence, short };
    } },
  });
  assert.equal(speech.status().autoDownloadLanguages, false);
  assert.throws(() => speech.configure("builtin", "tinyasr", "auto", "true"), /whether to download/);
  await assert.rejects(speech.dictate(audio, soon()), /sounds like German/);
  speech.configure("builtin", "tinyasr", "auto", true);
  assert.equal(open().status().autoDownloadLanguages, true);
  short = true;
  await assert.rejects(speech.dictate(audio, soon()), /sounds like German/);
  short = false;
  confidence = 0.82;
  await assert.rejects(speech.dictate(audio, soon()), /sounds like German/);
  assert.equal(downloads, 0);
  confidence = 0.96;
  assert.deepEqual(await speech.transcribe(audio, soon()), { text: "Guten Tag", language: "de" });
  assert.equal(retries, 1);
  assert.equal(downloads, 1);
  assert.equal(open().status().packs.find(pack => pack.id === "fr-de")?.installed, true);
  speech.configure("builtin", "tinyasr", "auto", false);
  assert.equal(open().status().autoDownloadLanguages, false);
});

test("an invalid automatic download never returns wrong-language text or retries on every utterance", async t => {
  let downloads = 0;
  const { speech } = await fixture(t, {
    fetch: async () => { downloads++; return new Response("bad! model"); },
    recognizer: { stop() {}, async transcribe() {
      return { text: "wrong", language: "en", detected: "tr", confidence: 0.98, short: false };
    } },
  });
  speech.configure("builtin", "tinyasr", "auto", true);
  await assert.rejects(speech.dictate(wav(), soon()), /integrity/);
  assert.equal(speech.status().failure?.item, "tr-az");
  await assert.rejects(speech.dictate(wav(), soon()), /sounds like Turkish/);
  assert.equal(downloads, 1);
});

test("the network privacy setting pauses automatic downloads but still allows manual installs", async t => {
  let downloads = 0;
  const { speech } = await fixture(t, {
    automaticNetworkRequests: async () => false,
    fetch: async () => { downloads++; return new Response(good); },
    recognizer: { stop() {}, async transcribe() {
      return { text: "wrong", language: "en", detected: "de", confidence: 0.96, short: false };
    } },
  });
  speech.configure("builtin", "tinyasr", "auto", true);
  await assert.rejects(speech.dictate(wav(), soon()), /Automatic network requests are off/);
  assert.equal(downloads, 0);
  await speech.install("fr-de");
  assert.equal(downloads, 1);
  assert.equal(speech.status().autoDownloadLanguages, true);
});

test("aborting the recording cancels automatic installation and discards the staging files", async t => {
  const controller = new AbortController();
  const { speech, root } = await fixture(t, {
    fetch: async (_url, options) => {
      controller.abort();
      options!.signal!.throwIfAborted();
      return new Response(good);
    },
    recognizer: { stop() {}, async transcribe() {
      return { text: "wrong", language: "en", detected: "de", confidence: 0.98, short: false };
    } },
  });
  speech.configure("builtin", "tinyasr", "auto", true);
  await assert.rejects(speech.dictate(wav(), controller.signal), /download stopped/);
  assert.equal(speech.status().download, undefined);
  assert.equal(speech.status().failure, undefined);
  assert.equal((await readdir(root)).some(path => path.startsWith("pack-v1-")), false);
});

test("asks for a language pack instead of returning text in the wrong language", async t => {
  let heard = { text: "noise", language: "en", detected: "de", confidence: 0.95 };
  const packs: string[][] = [];
  const { speech, root } = await fixture(t, { recognizer: { stop() {}, transcribe: async (_pcm, installed) => {
    packs.push(installed.map(pack => pack.languages[0]!));
    return heard;
  } } });
  await assert.rejects(speech.dictate(wav(), soon()), /sounds like German.*Settings > Nova/);
  await mkdir(join(root, "pack-v1-fr-de"));
  await writeFile(join(root, "pack-v1-fr-de", file.path), good);
  heard = { ...heard, text: "Guten Tag", language: "de" };
  assert.deepEqual(await speech.dictate(wav(), soon()), { text: "Guten Tag", language: "de" });
  assert.deepEqual(packs, [["en"], ["en", "fr"]]);
  heard = { ...heard, text: "short", language: "en", detected: "pl", confidence: 0.4 };
  assert.equal((await speech.dictate(wav(), soon())).text, "short");
  assert.throws(() => speech.configure("builtin", "tinyasr", "xx"), /spoken language/);
  speech.configure("builtin", "tinyasr", "tr");
  await assert.rejects(speech.dictate(wav(), soon()), /Download the Turkish pack/);
});

test("detects a same-size corruption after verifying the earlier revision and repairs it", async t => {
  const { speech, target } = await fixture(t, { fetch: async () => new Response(good) });
  const integrity = new SpeechModelIntegrity();
  assert.equal(await integrity.check(target, [file], soon()), true);
  await writeFile(join(target, file.path), "bad! model");
  const modified = new Date(Date.now() - 5000);
  await utimes(join(target, file.path), modified, modified);
  assert.equal(await integrity.check(target, [file], soon()), false);
  await assert.rejects(speech.speak("Hello", soon()), /failed verification/);
  assert.deepEqual(speech.status().voice, { installed: false, bytes: file.bytes, repairNeeded: true });
  await speech.install("voice");
  assert.deepEqual(speech.status().voice, { installed: true, bytes: file.bytes, repairNeeded: false });
});

test("sweeps orphaned staging, cancels an active download and validates its input", async t => {
  let started!: () => void;
  const fetching = new Promise<void>(resolve => { started = resolve; });
  const { speech, root, target } = await fixture(t, { fetch: async (_url, options) => {
    const signal = options!.signal!;
    return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      started();
    });
  } });
  assert.throws(() => speech.configure("external", "tinyasr"), /supported local voice/);
  assert.throws(() => speech.configure("builtin", "small"), /supported local voice/);
  await assert.rejects(speech.install("../elsewhere"), /from the list/);
  await assert.rejects(speech.install("en-es-it-pt"), /from the list/);
  await mkdir(join(root, "models-v1-turbo.staging-dead"));
  await mkdir(join(root, "pack-v1-fr-de.staging-dead"));
  await mkdir(join(root, "unrelated.staging-live"));
  await rm(target, { recursive: true });
  const installing = speech.install("voice");
  await fetching;
  assert.equal(speech.status().download?.item, "voice");
  speech.cancel();
  await installing;
  assert.equal(speech.status().voice.installed, false);
  assert.equal(speech.status().failure, undefined);
  assert.deepEqual(await readdir(root), ["unrelated.staging-live"]);
});

test("keeps using downloads from an earlier release and removes only Whisper Small", async t => {
  const { speech, root, target, open } = await fixture(t);
  const earlier = join(root, "models-v1-small");
  await rm(target, { recursive: true });
  await mkdir(earlier);
  await writeFile(join(earlier, file.path), good);
  await writeFile(join(earlier, "ggml-small-q5_1.bin"), "whisper");
  await writeFile(join(root, "settings.json"), JSON.stringify({ source: "builtin", model: "small" }));
  const reopened = open();
  assert.equal(reopened.status().model, "tinyasr");
  assert.equal(reopened.status().voice.installed, true);
  assert.equal(reopened.status().unusedBytes, 7);
  await speech.remove("whisper-small");
  assert.deepEqual(await readdir(earlier), [file.path]);
  assert.equal(reopened.status().unusedBytes, 0);
});

test("aborting queued speech kills its worker, and a crashed worker can be re-forked", async t => {
  let forks = 0;
  let kills = 0;
  let began!: () => void;
  const synthesizing = new Promise<void>(resolve => { began = resolve; });
  const { speech } = await fixture(t, { fork: () => {
    const child = new EventEmitter() as EventEmitter & { postMessage: (request: { id: number }) => void; kill: () => boolean };
    const instance = ++forks;
    child.kill = () => { kills++; queueMicrotask(() => child.emit("exit", 0)); return true; };
    child.postMessage = ({ id }) => {
      if (instance === 1) began();
      else if (instance === 2) queueMicrotask(() => child.emit("exit", 1));
      else queueMicrotask(() => {
        child.emit("message", { id: id - 1, audio: new Uint8Array([1]) });
        child.emit("message", { id, audio: new Uint8Array([2]), remainingText: "rest" });
        child.emit("message", { id, done: true });
      });
    };
    queueMicrotask(() => child.emit("message", { ready: true }));
    return child as unknown as UtilityProcess;
  } });
  const controller = new AbortController();
  const pending = speech.speak("first", controller.signal);
  const queued = speech.speak("queued", controller.signal);
  const failures = Promise.all([assert.rejects(pending, { name: "AbortError" }), assert.rejects(queued, { name: "AbortError" })]);
  await synthesizing;
  controller.abort();
  await failures;
  assert.equal(forks, 1);
  assert.equal(kills, 1);
  await assert.rejects(speech.speak("crash", AbortSignal.timeout(3000)), /Built-in Kokoro/);
  // A crash does not mean that the files are damaged.
  assert.equal(speech.status().voice.repairNeeded, false);
  const chunks: number[] = [];
  await speech.speak("next", AbortSignal.timeout(3000), (wav, remaining) => {
    chunks.push(...wav);
    assert.equal(remaining, "rest");
  });
  assert.deepEqual(chunks, [2]);
  assert.equal(forks, 3);
});

test("persists local voice mode, thresholds and timing preferences across source changes", async t => {
  const { speech, open } = await fixture(t);
  assert.deepEqual(speech.status().preferences, {
    interaction: "hands-free", silenceMs: 800, idleSeconds: 120, showTimings: false,
  });
  const preferences = { interaction: "hold-to-talk", silenceMs: 900, idleSeconds: 180, showTimings: true };
  speech.configurePreferences(preferences);
  speech.configure("servers", "turbo");
  const reopened = open();
  assert.deepEqual(reopened.status().preferences, preferences);
  assert.throws(() => reopened.configurePreferences({ ...preferences, idleSeconds: 0 }), /supported local voice mode and timeout/);
});

test("call assist never downloads a language or changes dictation's language hints", async t => {
  let downloads = 0;
  let stops = 0;
  let detected = "de";
  let hints: readonly string[] = [];
  const { speech } = await fixture(t, {
    fetch: async () => { downloads++; return new Response(good); },
    recognizer: { stop() { stops++; }, async transcribe(_pcm, _packs, _language, _signal, preferred) {
      hints = preferred ?? [];
      return { text: "ok", detected, language: detected, confidence: 0.98, short: false };
    } },
  });
  await speech.install("fr-de");
  await speech.install("tr-az");
  const installs = downloads;
  speech.configure("builtin", "tinyasr", "auto", true);
  const call = await speech.openCallTranscriber(soon());
  assert.deepEqual(await call.transcribe(wav(), soon()), { text: "ok" });
  detected = "es";
  await assert.rejects(call.transcribe(wav(), soon()), /not installed/);
  await assert.rejects(call.transcribe(wav().subarray(0, -2), soon()), /supported format/);
  assert.equal(downloads, installs);
  detected = "en";
  await speech.dictate(wav(), soon());
  assert.deepEqual(hints, ["en"]);
  const before = stops;
  call.stop();
  assert.equal(stops, before + 1);
});
