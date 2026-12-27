import { execFile, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import { directFetch } from "../retrieval/direct-fetch.js";
import type { LlamaRelease } from "./llama-release.js";
import { listen } from "./transport.js";

const LOOPBACK = "127.0.0.1";
const WORKER_FAILED = "The llama.cpp worker could not start. Check its GPU driver and free space, then try again.";
export const POOL_FAILED = "The pooled model could not start. Check free memory and the GGUF file, then try again.";
export const POOL_ALIAS = "openadminos-pool";

export function rpcArguments(port: number): string[] {
  return ["-H", LOOPBACK, "-p", String(port), "-c"];
}

export function poolArguments(path: string, port: number, ports: number[]): string[] {
  return ["-m", path, "--alias", POOL_ALIAS, "--host", LOOPBACK, "--port", String(port),
    "--rpc", ports.map(worker => `${LOOPBACK}:${worker}`).join(","), "-ngl", "999"];
}

async function requireUnprivilegedWorker(signal: AbortSignal): Promise<void> {
  const message = "Start OpenAdminOS on the worker as a normal user, then try the pool again.";
  if (process.geteuid?.() === 0) throw new Error(message);
  if (process.platform !== "win32") return;
  try {
    const whoami = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "whoami.exe");
    const { stdout } = await promisify(execFile)(whoami, ["/groups", "/fo", "csv", "/nh"], {
      signal, timeout: 5_000, windowsHide: true,
    });
    // The mandatory integrity SID is stable across Windows display languages.
    const integrity = /"S-1-16-(\d+)"/.exec(stdout);
    if (!integrity || Number(integrity[1]) >= 12_288) throw new Error(message);
  } catch {
    throw new Error(message);
  }
}

export async function ephemeralLoopbackPort(): Promise<number> {
  const server = createServer();
  const port = await listen(server, LOOPBACK, 0);
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

export function spawnLlama(
  binary: string, directory: string, args: string[], cache: string, signal: AbortSignal, apiKey?: string,
): ChildProcess {
  signal.throwIfAborted();
  const child = spawn(binary, args, {
    cwd: directory,
    env: {
      LLAMA_CACHE: cache,
      ...(apiKey === undefined ? {} : { LLAMA_API_KEY: apiKey }),
      ...(process.platform === "win32" ? { SystemRoot: process.env.SystemRoot } : {}),
    },
    stdio: "ignore",
    windowsHide: true,
    signal,
  });
  // Keep subprocess arguments, model paths and API keys out of logs.
  child.on("error", () => undefined);
  return child;
}

export async function waitForLlama(
  child: ChildProcess,
  probe: (signal: AbortSignal) => Promise<boolean>,
  signal: AbortSignal,
  timeoutMs: number,
  message: string,
): Promise<void> {
  const exited = new AbortController();
  const failed = () => exited.abort();
  child.once("exit", failed);
  child.once("error", failed);
  const deadline = AbortSignal.any([signal, exited.signal, AbortSignal.timeout(timeoutMs)]);
  try {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(message);
    while (!deadline.aborted) {
      if (await probe(deadline).catch(() => false)) {
        deadline.throwIfAborted();
        return;
      }
      await delay(250, undefined, { signal: deadline });
    }
    throw new Error(message);
  } catch {
    throw signal.aborted ? signal.reason : new Error(message);
  } finally {
    child.off("exit", failed);
    child.off("error", failed);
  }
}

export async function healthyPool(port: number, apiKey: string, signal: AbortSignal): Promise<boolean> {
  const response = await directFetch(`http://${LOOPBACK}:${port}/health`, {
    headers: { authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.any([signal, AbortSignal.timeout(1_000)]),
  });
  await response.body?.cancel();
  return response.ok;
}

export class LlamaWorker {
  private launch?: { controller: AbortController; ready: Promise<void> };
  private port?: number;

  constructor(private readonly release: LlamaRelease, private readonly cache: string) {}

  rpcPort = (): number | undefined => this.port;

  start = (): Promise<void> => {
    if (!this.launch) {
      const controller = new AbortController();
      const ready = this.run(controller.signal).catch(error => {
        if (this.launch?.controller === controller) this.stop();
        throw error;
      });
      this.launch = { controller, ready };
    }
    return this.launch.ready;
  };

  stop = (): void => {
    this.launch?.controller.abort(new Error(WORKER_FAILED));
    this.launch = undefined;
    this.port = undefined;
  };

  private async run(signal: AbortSignal): Promise<void> {
    await requireUnprivilegedWorker(signal);
    const binaries = await this.release.binaries();
    await mkdir(this.cache, { recursive: true, mode: 0o700 }).catch(() => { throw new Error(WORKER_FAILED); });
    const port = await ephemeralLoopbackPort().catch(() => { throw new Error(WORKER_FAILED); });
    const child = spawnLlama(binaries.rpc, binaries.directory, rpcArguments(port), this.cache, signal);
    const stopped = () => { if (this.launch?.controller.signal === signal) this.stop(); };
    child.once("exit", stopped);
    child.once("error", stopped);
    await waitForLlama(child, async deadline => {
      const socket = createConnection({ host: LOOPBACK, port });
      try {
        await once(socket, "connect", { signal: AbortSignal.any([deadline, AbortSignal.timeout(1_000)]) });
        return true;
      } finally {
        socket.destroy();
      }
    }, signal, 30_000, WORKER_FAILED);
    this.port = port;
  }
}
