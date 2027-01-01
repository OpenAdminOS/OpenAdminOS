import { spawn, type ChildProcess } from "node:child_process";
import { dirname } from "node:path";
import { speechThreads } from "./threads.js";

export interface AsrPack { path: string; languages: readonly string[] }
export interface AsrResult { text: string; language?: string; detected?: string; confidence?: number; short?: boolean }

const recovery = "Speech recognition stopped or could not start. Try again, or type your question.";
const maxReplyBytes = 1024 * 1024;

/** Runs the bundled recognizer over stdin and stdout. One recording at a time. */
export class AsrRuntime {
  private child?: ChildProcess;
  private starting?: Promise<void>;
  private idle?: ReturnType<typeof setTimeout>;
  private queue: Promise<unknown> = Promise.resolve();
  private requestId = 0;
  private receive?: (line: string) => void;
  private fail?: () => void;

  constructor(private readonly executable: string, private readonly args: readonly string[], private readonly idleMs = 5 * 60_000) {}

  static forModels(executable: string, vad: string, detector: string) {
    return new AsrRuntime(executable, [vad, detector, String(Math.min(4, speechThreads()))]);
  }

  stop() {
    clearTimeout(this.idle);
    const child = this.child;
    this.child = undefined;
    this.starting = undefined;
    this.fail?.();
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    child.stdin?.end();
    child.kill();
  }

  transcribe(pcm: Uint8Array, packs: readonly AsrPack[], language: string | undefined, signal: AbortSignal, preferred: readonly string[] = []): Promise<AsrResult> {
    const result = this.queue.then(() => this.run(pcm, packs, language, signal, preferred));
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async run(pcm: Uint8Array, packs: readonly AsrPack[], language: string | undefined, signal: AbortSignal, preferred: readonly string[]): Promise<AsrResult> {
    signal.throwIfAborted();
    clearTimeout(this.idle);
    // Stopping the process is the only way to interrupt a recognition.
    const onAbort = () => this.stop();
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      await (this.starting ??= this.start());
      signal.throwIfAborted();
      const id = ++this.requestId;
      const header = Buffer.from(JSON.stringify({ id, samples: pcm.byteLength / 2, packs, language: language ?? null, preferred }));
      const length = Buffer.alloc(4);
      length.writeUInt32LE(header.length);
      const reply = this.nextLine();
      this.child!.stdin!.write(Buffer.concat([length, header, pcm]));
      const value = JSON.parse(await reply) as AsrResult & { id?: number; error?: string };
      if (value.id !== id || typeof value.text !== "string") throw new Error(value.error ?? "Unexpected reply");
      return {
        text: value.text,
        ...(typeof value.language === "string" ? { language: value.language } : {}),
        ...(typeof value.detected === "string" ? { detected: value.detected } : {}),
        ...(typeof value.confidence === "number" ? { confidence: value.confidence } : {}),
        ...(typeof value.short === "boolean" ? { short: value.short } : {}),
      };
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      this.stop();
      throw new Error(recovery, { cause: error });
    } finally {
      signal.removeEventListener("abort", onAbort);
      if (this.child) {
        this.idle = setTimeout(() => this.stop(), this.idleMs);
        this.idle.unref();
      }
    }
  }

  private nextLine(): Promise<string> {
    return new Promise((resolve, reject) => {
      const done = () => { this.receive = undefined; this.fail = undefined; };
      this.receive = line => { done(); resolve(line); };
      this.fail = () => { done(); reject(new Error("The recognizer exited.")); };
    });
  }

  private async start(): Promise<void> {
    const child = this.child = spawn(this.executable, this.args, {
      cwd: dirname(this.executable), stdio: ["pipe", "pipe", "ignore"], windowsHide: true,
    });
    const ended = () => { if (this.child === child) this.stop(); };
    child.once("error", ended);
    child.once("exit", ended);
    child.stdin!.on("error", () => { /* The exit listener reports a closed pipe. */ });
    let output = "";
    child.stdout!.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
      if (output.length > maxReplyBytes) return ended();
      for (let end = output.indexOf("\n"); end >= 0; end = output.indexOf("\n")) {
        const line = output.slice(0, end);
        output = output.slice(end + 1);
        if (this.child === child) this.receive?.(line);
      }
    });
    const ready = JSON.parse(await this.nextLine()) as { ready?: boolean };
    if (ready.ready !== true) throw new Error("The recognizer did not start.");
  }
}
