import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { UtilityProcess, utilityProcess } from "electron";
import type { NovaLocalVoicePreferences, NovaSpeechStatus } from "@openadminos/agent-sdk";
import { DataFolderSealedError, dataFolderSealed } from "../data-folder-seal.js";
import { installSpeechModels, kokoroModels, SpeechModelIntegrity, whisperModels, type ModelFile } from "./models.js";
import { correctAdminTerms } from "./admin-terms.js";
import { AsrRuntime, type AsrPack } from "./asr.js";
import { bundledPackId, detectorFile, speechPacks } from "./packs.js";
import { recordingPcm } from "./recording.js";
import { WhisperRuntime, whisperUsesMetal } from "./whisper.js";
import { directFetch } from "../retrieval/direct-fetch.js";

export const novaVoiceFetch: typeof fetch = async (input, options = {}) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== "http://127.0.0.1:8080" && url.origin !== "http://127.0.0.1:8880") {
    return fetch(input, options);
  }
  if (options.body instanceof FormData) {
    const multipart = new Response(options.body);
    return directFetch(url, {
      ...options,
      body: new Uint8Array(await multipart.arrayBuffer()),
      headers: { "Content-Type": multipart.headers.get("content-type")! },
    });
  }
  return directFetch(url, options);
};

const kokoroError = "Built-in Kokoro could not speak. Retry local voice or use your device's voice.";
const asrBinary = process.platform === "win32" ? "openadminos-asr.exe" : "openadminos-asr";
/** Below this the detector's guess is too weak to refuse a recording. */
const otherLanguageConfidence = 0.8;
const downloadConfidence = 0.85;

type Selection = Pick<NovaSpeechStatus, "source" | "model" | "language" | "autoDownloadLanguages">;

/** One download. Earlier releases kept Whisper and Kokoro together, so a file set can live in an older directory. */
interface SpeechItem { files: readonly ModelFile[]; directories: readonly string[] }

export interface LocalSpeechPaths {
  locales?: readonly string[];
  /** User data for downloads and settings. */
  directory: string;
  whisper: string;
  /** The recognizer, its bundled pack and the language detector. */
  asr: string;
  vad: string;
}

export class LocalSpeech {
  // Shared by dictation and Nova for this app run only. Never persist speech history.
  private recentLanguages: string[] = [];
  private download?: { item: string; controller: AbortController; received: number; total: number; automatic: boolean };
  private failure?: { item: string; message: string };
  private whisper?: WhisperRuntime;
  private asr?: AsrRuntime;
  private worker?: UtilityProcess;
  private requestId = 0;
  private readonly integrity = new SpeechModelIntegrity();
  private readonly repair = new Map<string, string>();
  private workerIdle?: ReturnType<typeof setTimeout>;
  private speechQueue = Promise.resolve();
  private readonly gpuAccelerated = whisperUsesMetal;
  private selection: Selection = { source: "builtin", model: "tinyasr", language: "auto", autoDownloadLanguages: false };

  private preferences: NovaLocalVoicePreferences = { interaction: "hands-free", silenceMs: 800, idleSeconds: 120, showTimings: false };

  constructor(private readonly paths: LocalSpeechPaths, private readonly dependencies: {
    fork?: typeof utilityProcess.fork;
    fetch?: typeof fetch;
    automaticNetworkRequests?: () => Promise<boolean>;
    files?: (item: string) => readonly ModelFile[];
    recognizer?: Pick<AsrRuntime, "transcribe" | "stop">;
  } = {}) {
    try {
      const saved = JSON.parse(readFileSync(join(paths.directory, "settings.json"), "utf8"));
      if (validVoicePreferences(saved.preferences)) this.preferences = saved.preferences;
      if (saved.source === "builtin" || saved.source === "servers") this.selection.source = saved.source;
      // Whisper Small and Automatic from earlier releases both move to TinyASR.
      if (saved.model === "turbo") this.selection.model = "turbo";
      this.selection.autoDownloadLanguages = saved.autoDownloadLanguages === true;
      if (this.knownLanguage(saved.language)) this.selection.language = saved.language;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("[nova-speech] Could not read local speech settings.");
    }
  }

  get advanced() { return this.selection.source === "servers"; }

  private item(id: string): SpeechItem {
    const at = (name: string) => join(this.paths.directory, name);
    const pack = speechPacks.find(candidate => candidate.id === id && id !== bundledPackId);
    const item = id === "voice" ? { files: kokoroModels, directories: [at("voice-v1"), at("models-v1-small"), at("models-v1-turbo")] }
      : id === "turbo" ? { files: [whisperModels.turbo], directories: [at("turbo-v1"), at("models-v1-turbo")] }
      : pack ? { files: [pack.file], directories: [at("pack-v1-" + pack.id)] }
      : undefined;
    if (!item) throw new Error("Choose a speech download from the list.");
    return { ...item, files: this.dependencies.files?.(id) ?? item.files };
  }

  /** The directory that holds every file of an item at its expected size. */
  private installed(id: string): string | undefined {
    if (this.repair.has(id)) return undefined;
    const { files, directories } = this.item(id);
    return directories.find(directory =>
      files.every(file => statSync(join(directory, file.path), { throwIfNoEntry: false })?.size === file.bytes));
  }

  private knownLanguage(value: unknown): value is string {
    return value === "auto" || speechPacks.some(pack => pack.languages.includes(value as string));
  }

  private installedPacks(): AsrPack[] {
    return speechPacks.flatMap(pack => {
      const directory = pack.id === bundledPackId ? this.paths.asr : this.installed(pack.id);
      return directory ? [{ path: join(directory, pack.file.path), languages: pack.languages }] : [];
    });
  }

  private get recognizerAvailable() {
    return Boolean(this.dependencies.recognizer) || [asrBinary, detectorFile, bundledPackId + ".tzf.gz"].every(file => existsSync(join(this.paths.asr, file)));
  }

  private get whisperSmall() { return join(this.paths.directory, "models-v1-small", whisperModels.small.path); }

  status(): NovaSpeechStatus {
    const bytes = (id: string) => this.item(id).files.reduce((total, file) => total + file.bytes, 0);
    const turbo = this.installed("turbo") !== undefined;
    return {
      ...this.selection, preferences: this.preferences, gpuAccelerated: this.gpuAccelerated,
      available: this.selection.model === "turbo" ? existsSync(this.paths.whisper) : this.recognizerAvailable,
      ready: this.selection.model === "turbo" ? turbo : this.recognizerAvailable,
      voice: { installed: this.installed("voice") !== undefined, bytes: bytes("voice"), repairNeeded: this.repair.has("voice") },
      turbo: { installed: turbo, bytes: bytes("turbo"), repairNeeded: this.repair.has("turbo") },
      packs: speechPacks.map(pack => ({
        id: pack.id, languages: [...pack.languages], bytes: pack.file.bytes,
        bundled: pack.id === bundledPackId,
        installed: pack.id === bundledPackId ? this.recognizerAvailable : this.installed(pack.id) !== undefined,
      })),
      unusedBytes: statSync(this.whisperSmall, { throwIfNoEntry: false })?.size ?? 0,
      ...(this.download ? { download: { item: this.download.item, receivedBytes: this.download.received, totalBytes: this.download.total } } : {}),
      ...(this.failure ? { failure: this.failure } : {}),
    };
  }

  configure(source: unknown, model: unknown, language: unknown = this.selection.language,
    autoDownloadLanguages: unknown = this.selection.autoDownloadLanguages) {
    if ((source !== "builtin" && source !== "servers") || (model !== "tinyasr" && model !== "turbo"))
      throw new Error("Choose a supported local voice source and model.");
    if (!this.knownLanguage(language)) throw new Error("Choose a spoken language from the list.");
    if (typeof autoDownloadLanguages !== "boolean") throw new Error("Choose whether to download languages automatically.");
    const next: Selection = { source, model, language, autoDownloadLanguages };
    this.saveSettings(next, this.preferences);
    this.cancelAutomaticDownload();
    this.stopRuntimes();
    this.selection = next;
    this.failure = undefined;
  }

  configurePreferences(value: unknown) {
    if (!validVoicePreferences(value)) throw new Error("Choose a supported local voice mode and timeout.");
    const { interaction, silenceMs, idleSeconds, showTimings } = value;
    const next = { interaction, silenceMs, idleSeconds, showTimings };
    this.saveSettings(this.selection, next);
    this.preferences = next;
  }

  private saveSettings(selection: Selection, preferences: NovaLocalVoicePreferences) {
    if (dataFolderSealed()) throw new DataFolderSealedError();
    mkdirSync(this.paths.directory, { recursive: true });
    const settings = join(this.paths.directory, "settings.json");
    writeFileSync(settings + ".tmp", JSON.stringify({ ...selection, preferences }));
    renameSync(settings + ".tmp", settings);
  }

  async install(id: string, recording?: AbortSignal) {
    const { files, directories } = this.item(id);
    if (this.download) throw new Error("Wait for the current speech download to finish, then try again.");
    const controller = new AbortController();
    this.download = { item: id, controller, received: 0, total: files.reduce((total, file) => total + file.bytes, 0), automatic: !!recording };
    this.failure = undefined;
    const target = directories[0]!;
    try {
      const signal = AbortSignal.any([controller.signal, recording ?? AbortSignal.timeout(30 * 60_000)]);
      await this.sweepStaging(signal);
      const current = this.installed(id);
      if (current && await this.integrity.check(current, files, signal)) return;
      signal.throwIfAborted();
      if (dataFolderSealed()) throw new DataFolderSealedError();
      // An automatic download adds a missing pack without interrupting other speech.
      if (!recording) this.stopRuntimes();
      // A set can be damaged or miss files after manual removal.
      await this.removeFiles(id);
      await installSpeechModels({
        target, files, signal, fetchImpl: this.dependencies.fetch,
        onProgress: received => { if (this.download) this.download.received = received; },
      });
      this.repair.delete(id);
    } catch (error) {
      if (!controller.signal.aborted && !recording?.aborted) {
        const code = (error as NodeJS.ErrnoException).code;
        this.failure = { item: id, message: code === "ENOSPC"
          ? "The app data folder is out of space. Free up space and retry the download."
          : error instanceof DataFolderSealedError
            ? error.message
            : error instanceof Error && error.message.includes("Retry setup.")
              ? error.message
              : "The speech download could not be completed or saved. Check your network and free disk space, then retry." };
      }
    } finally {
      this.download = undefined;
    }
  }

  /** Remove one download, or the Whisper Small model that earlier releases used. */
  async remove(id: string) {
    if (this.download) throw new Error("Wait for the current speech download to finish, then try again.");
    if (dataFolderSealed()) throw new DataFolderSealedError();
    if (id === "whisper-small") {
      await rm(this.whisperSmall, { force: true });
      return;
    }
    this.stopRuntimes();
    await this.removeFiles(id);
    this.repair.delete(id);
    if (this.failure?.item === id) this.failure = undefined;
  }

  /** Older directories can also hold another item, so only this item's files go there. */
  private async removeFiles(id: string) {
    const { files, directories: [own, ...shared] } = this.item(id);
    await rm(own!, { recursive: true, force: true });
    for (const directory of shared) for (const file of files) await rm(join(directory, file.path), { force: true });
  }

  private async sweepStaging(signal: AbortSignal) {
    if (dataFolderSealed()) throw new DataFolderSealedError();
    const entries = await readdir(this.paths.directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    for (const entry of entries) {
      if (!entry.isDirectory() || !/^(?:models-v1-(?:small|turbo)|voice-v1|turbo-v1|pack-v1-[a-z-]+)\.staging-[A-Za-z0-9]+$/.test(entry.name)) continue;
      signal.throwIfAborted();
      if (dataFolderSealed()) throw new DataFolderSealedError();
      await rm(join(this.paths.directory, entry.name), { recursive: true, force: true });
    }
  }

  cancel() { this.download?.controller.abort(); }

  cancelAutomaticDownload() {
    if (this.download?.automatic) this.cancel();
  }

  stop() {
    this.cancel();
    this.stopRuntimes();
  }

  private stopRuntimes() {
    this.whisper?.stop();
    this.whisper = undefined;
    (this.dependencies.recognizer ?? this.asr)?.stop();
    this.asr = undefined;
    this.stopWorker();
  }

  private stopWorker() {
    clearTimeout(this.workerIdle);
    const child = this.worker;
    this.worker = undefined;
    child?.kill();
  }

  /** The verified directory of a download, or an error that says how to get it. */
  private async requireItem(id: string, missing: string, signal: AbortSignal): Promise<string> {
    if (this.download?.item === id) throw new Error("Wait for the speech download to finish, or type your question.");
    const directory = this.installed(id);
    if (!directory) throw new Error(this.repair.get(id) ?? missing);
    if (!await this.integrity.check(directory, this.item(id).files, signal)) {
      signal.throwIfAborted();
      const message = "A speech download failed verification. Choose Download again in Settings > Nova to repair it.";
      this.repair.set(id, message);
      throw new Error(message);
    }
    return directory;
  }

  get voiceInstalled() { return this.installed("voice") !== undefined; }

  async check() {
    const signal = AbortSignal.timeout(60_000);
    // Half a second of silence loads the recognizer without needing speech.
    if (this.selection.model === "turbo") await (await this.whisperRuntime(signal)).check(signal);
    else await this.recognize(new Uint8Array(16_000), signal);
    if (this.voiceInstalled) await this.speak("Nova is ready.", signal);
  }

  private async whisperRuntime(signal: AbortSignal) {
    if (!existsSync(this.paths.whisper)) throw new Error("Built-in Whisper is unavailable in this build. Select TinyASR in Settings > Nova.");
    const directory = await this.requireItem("turbo", "Download Whisper Turbo in Settings > Nova, or select TinyASR.", signal);
    return this.whisper ??= new WhisperRuntime(this.paths.whisper, join(directory, whisperModels.turbo.path));
  }

  private newRecognizer() {
    return AsrRuntime.forModels(join(this.paths.asr, asrBinary), this.paths.vad, join(this.paths.asr, detectorFile));
  }

  private preferredLanguages(packs: readonly AsrPack[], recent: readonly string[] = []) {
    const hints = new Set(["en", ...(this.paths.locales ?? []).map(baseLanguage), ...recent]);
    return packs.flatMap(pack => pack.languages).filter(code => hints.has(baseLanguage(code)));
  }

  private async recognize(pcm: Uint8Array, signal: AbortSignal, onDownload?: (language: string) => void) {
    if (!this.recognizerAvailable) throw new Error("This build is missing the speech recognizer. Install a desktop release, or type instead.");
    for (const pack of speechPacks) {
      if (pack.id !== bundledPackId && this.installed(pack.id)) await this.requireItem(pack.id, "", signal);
    }
    const runtime = this.dependencies.recognizer ??
      (this.asr ??= this.newRecognizer());
    const packs = this.installedPacks();
    const selection = this.selection;
    const { language } = selection;
    if (language !== "auto" && !packs.some(pack => pack.languages.includes(language)))
      throw new Error(`Download the ${languageName(language)} pack in Settings > Nova, or set the spoken language to Automatic.`);
    const preferred = this.preferredLanguages(packs, this.recentLanguages);
    const first = await runtime.transcribe(pcm, packs, language === "auto" ? undefined : language, signal, preferred);
    const confident = (first.confidence ?? 0) >= otherLanguageConfidence;
    let result = first;
    if (language === "auto" && first.detected && confident) {
      const detected = first.detected;
      const missing = missingPack(detected, packs);
      if (missing) {
        const name = languageName(detected);
        if (!selection.autoDownloadLanguages || first.short !== false || (first.confidence ?? 0) < downloadConfidence ||
            this.repair.has(missing.id) || this.failure?.item === missing.id) {
          throw new Error(`This sounds like ${name}. Download that language in Settings > Nova, then try again.`);
        }
        if (!(await this.dependencies.automaticNetworkRequests?.())) {
          throw new Error(`Automatic network requests are off. Download ${name} manually in Settings > Nova, then try again.`);
        }
        signal.throwIfAborted();
        if (selection !== this.selection) throw new Error("Local voice settings changed. Try again.");
        onDownload?.(name);
        await this.install(missing.id, signal);
        if (signal.aborted) throw new Error(`The ${name} download stopped. Download it in Settings > Nova, then try again.`);
        if (selection !== this.selection) throw new Error("Local voice settings changed. Try again.");
        const directory = await this.requireItem(missing.id,
          this.failure?.message ?? `The ${name} download was cancelled. Try again or download it in Settings > Nova.`, signal);
        // Retry this recording exactly once, in the detected language, using the verified pack.
        const code = missing.languages.includes(detected) ? detected :
          missing.languages.find(code => baseLanguage(code) === baseLanguage(detected))!;
        result = await runtime.transcribe(pcm, [{ path: join(directory, missing.file.path), languages: missing.languages }], code, signal);
      }
    }
    if (result.text.trim() && result.language && (language !== "auto" || confident)) {
      const code = baseLanguage(result.language);
      this.recentLanguages = [code, ...this.recentLanguages.filter(previous => previous !== code)].slice(0, 3);
    }
    return { text: correctAdminTerms(result.text), ...(result.language ? { language: baseLanguage(result.language) } : {}) };
  }

  /** A private recognizer for call assist. It shares no runtime, language history, or downloads with voice and dictation. */
  async openCallTranscriber(signal: AbortSignal): Promise<{ transcribe(audio: Uint8Array, signal: AbortSignal): Promise<{ text: string }>; stop(): void }> {
    const setup = "Set up built-in local speech in Settings > Nova, then start call assist again.";
    if (this.selection.model === "turbo") {
      const directory = await this.requireItem("turbo", setup, signal);
      if (!existsSync(this.paths.whisper)) throw new Error(setup);
      const runtime = new WhisperRuntime(this.paths.whisper, join(directory, whisperModels.turbo.path), 5 * 60_000, true);
      return this.checkCallRuntime(runtime, () => runtime.check(signal), signal, setup);
    }
    if (!this.recognizerAvailable) throw new Error(setup);
    for (const pack of speechPacks) {
      if (pack.id !== bundledPackId && this.installed(pack.id)) await this.requireItem(pack.id, setup, signal);
    }
    const packs = this.installedPacks();
    const language = this.selection.language === "auto" ? undefined : this.selection.language;
    if (language && !packs.some(pack => pack.languages.includes(language))) throw new Error(setup);
    const preferred = this.preferredLanguages(packs);
    const runtime = this.dependencies.recognizer ?? this.newRecognizer();
    return this.checkCallRuntime({
      async transcribe(audio: Uint8Array, signal: AbortSignal) {
        const pcm = recordingPcm(audio);
        if (!pcm) throw new Error("The call audio is not in a supported format.");
        const result = await runtime.transcribe(pcm, packs, language, signal, preferred);
        // The wrong pack returns misleading text. Call assist reports the speech as skipped.
        if (!language && result.detected && (result.confidence ?? 0) >= otherLanguageConfidence && missingPack(result.detected, packs))
          throw new Error("The detected language is not installed.");
        return { text: correctAdminTerms(result.text) };
      },
      stop: () => runtime.stop(),
    }, () => runtime.transcribe(new Uint8Array(16_000), packs, language, AbortSignal.any([signal, AbortSignal.timeout(60_000)]), preferred), signal, setup);
  }

  private async checkCallRuntime<T extends { stop(): void }>(runtime: T, check: () => Promise<unknown>, signal: AbortSignal, setup: string): Promise<T> {
    const stop = () => runtime.stop();
    signal.addEventListener("abort", stop, { once: true });
    try {
      await check();
      return runtime;
    } catch {
      runtime.stop();
      signal.throwIfAborted();
      throw new Error(setup);
    } finally {
      signal.removeEventListener("abort", stop);
    }
  }

  /** Recognize a 16 kHz mono WAV on this device. */
  async transcribe(audio: Uint8Array, signal: AbortSignal): Promise<{ text: string; language?: string }> {
    const budget = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
    if (this.selection.model === "turbo") return (await this.whisperRuntime(budget)).transcribe(audio, budget);
    return this.dictate(audio, budget);
  }

  /** Dictation always uses the bundled recognizer, whatever Nova is set to. */
  async dictate(audio: Uint8Array, signal: AbortSignal, onDownload?: (language: string) => void): Promise<{ text: string; language?: string }> {
    // TinyASR has its own VAD. An energy threshold can discard entire quiet sentences.
    const pcm = recordingPcm(audio);
    if (!pcm) throw new Error("The recording is not in a supported format. Try again.");
    const started = performance.now();
    const result = await this.recognize(pcm, AbortSignal.any([signal, AbortSignal.timeout(90_000)]), onDownload);
    console.info("[nova-speech] transcribe ms", Math.round(performance.now() - started));
    return result;
  }

  speak(text: string, signal: AbortSignal, onAudio?: (wav: Uint8Array, remainingText?: string) => void): Promise<Uint8Array> {
    const result = this.speechQueue.then(() => this.speakOnce(text, signal, onAudio));
    this.speechQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async speakOnce(text: string, signal: AbortSignal, onAudio?: (wav: Uint8Array, remainingText?: string) => void): Promise<Uint8Array> {
    const target = await this.requireItem("voice", "Download Nova's voice in Settings > Nova to hear answers.", signal);
    signal.throwIfAborted();
    clearTimeout(this.workerIdle);
    const fresh = !this.worker;
    const fork = this.dependencies.fork ?? (await import("electron")).utilityProcess.fork;
    signal.throwIfAborted();
    if (this.installed("voice") !== target || this.download?.item === "voice" || this.advanced) throw new Error("Local voice settings changed. Try again.");
    const id = ++this.requestId;
    const child = this.worker ??= fork(fileURLToPath(new URL("./kokoro-worker.js", import.meta.url)), [
      target,
    ], { serviceName: "Nova Kokoro", stdio: "ignore" });

    const budget = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
    const waveParts: Buffer[] = [];
    return new Promise((resolve, reject) => {
      function cleanup() {
        child.off("message", onMessage);
        child.off("exit", onExit);
        child.off("error", onExit);
        budget.removeEventListener("abort", onAbort);
      }
      const onExit = () => {
        cleanup();
        if (this.worker === child) this.worker = undefined;
        child.kill();
        reject(new Error(kokoroError));
      };
      const onAbort = () => {
        cleanup();
        if (this.worker === child) this.worker = undefined;
        child.kill();
        reject(signal.aborted ? signal.reason : new Error(kokoroError));
      };
      const onMessage = (message: { id?: number; remainingText?: string; ready?: boolean; loadMs?: number; firstAudioMs?: number; wavReadyMs?: number; done?: boolean; failed?: boolean; audio?: Uint8Array }) => {
        if (message.ready && fresh) {
          console.info("[nova-speech] kokoro model load ms", message.loadMs);
          child.postMessage({ id, text });
        } else if (message.id !== id) {
          return;
        } else if (message.audio) {
          if (message.firstAudioMs !== undefined) console.info("[nova-speech] TTS first audio ms", message.firstAudioMs);
          if (onAudio) onAudio(message.audio, message.remainingText);
          else waveParts.push(Buffer.from(message.audio));
        } else {
          cleanup();
          this.workerIdle = setTimeout(() => {
            if (this.worker === child) child.kill();
          }, 5 * 60_000);
          this.workerIdle.unref();
          if (message.failed || !message.done) reject(new Error(kokoroError));
          else {
            console.info("[nova-speech] TTS WAV ready ms", message.wavReadyMs);
            if (waveParts.length === 0) resolve(new Uint8Array());
            else {
              const wav = Buffer.concat([waveParts[0]!, ...waveParts.slice(1).map(part => part.subarray(44))]);
              wav.writeUInt32LE(wav.length - 8, 4);
              wav.writeUInt32LE(wav.length - 44, 40);
              resolve(wav);
            }
          }
        }
      };
      child.on("message", onMessage);
      child.once("exit", onExit);
      child.once("error", onExit);
      budget.addEventListener("abort", onAbort, { once: true });
      if (fresh) child.once("exit", () => { if (this.worker === child) this.worker = undefined; });
      else child.postMessage({ id, text });
    });
  }
}

function baseLanguage(code: string): string {
  return code.split(/[-_]/)[0]!.toLowerCase();
}

function languageName(code: string): string {
  return new Intl.DisplayNames(["en"], { type: "language" }).of(baseLanguage(code)) ?? code;
}

/** Prefer a dedicated pack if a language also appears in a multilingual pack. */
function missingPack(detected: string, packs: readonly AsrPack[]) {
  const has = (languages: readonly string[]) => languages.some(code => baseLanguage(code) === baseLanguage(detected));
  if (packs.some(pack => has(pack.languages))) return undefined;
  return speechPacks.find(pack => pack.id === baseLanguage(detected)) ?? speechPacks.find(pack => has(pack.languages));
}

function validVoicePreferences(value: unknown): value is NovaLocalVoicePreferences {
  if (!value || typeof value !== "object") return false;
  const { interaction, silenceMs, idleSeconds, showTimings } = value as NovaLocalVoicePreferences;
  return (interaction === "hands-free" || interaction === "hold-to-talk") &&
    Number.isInteger(silenceMs) && silenceMs >= 300 && silenceMs <= 2000 &&
    Number.isInteger(idleSeconds) && idleSeconds >= 15 && idleSeconds <= 600 &&
    typeof showTimings === "boolean";
}
