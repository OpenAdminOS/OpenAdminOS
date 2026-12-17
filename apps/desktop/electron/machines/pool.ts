import { randomBytes } from "node:crypto";
import { open, stat } from "node:fs/promises";
import { basename, extname, isAbsolute, join } from "node:path";

import type { MachineHardware, MachineHello, MachinePoolStatus, MachineRecord, StartMachinePoolInput } from "@openadminos/agent-sdk";
import { machineFailureCopy, machineSplitLink, machineSplitVersion, pooledMachineCapacity } from "@openadminos/runtime";

import { ephemeralLoopbackPort, healthyPool, POOL_FAILED, poolArguments, spawnLlama, waitForLlama } from "./llama-process.js";
import { LLAMA_BUILD, type LlamaRelease } from "./llama-release.js";
import type { MachinesService } from "./service.js";

const FILE_ERROR = "The selected file is not a readable GGUF model. Pick a GGUF file on this machine and try again.";
const STOPPED: MachinePoolStatus = { state: "stopped", preview: true, machineIds: [], machineNames: [], warnings: [] };
const GIB = 1024 ** 3;

export function checkMachinePool(
  ids: string[], records: MachineRecord[], local: Pick<MachineHello, "appVersion" | "llamaBuild" | "hardware">, size: number,
): { workers: MachineRecord[]; warnings: string[] } {
  if (!ids.length || new Set(ids).size !== ids.length) {
    throw new Error("Select at least one paired worker and select each machine only once, then try again.");
  }
  const hardware = [local.hardware];
  const warnings: string[] = [];
  const workers = ids.map(id => {
    const worker = records.find(record => record.id === id && record.role === "worker");
    const name = worker?.name ?? "A selected machine";
    const hello = worker?.hello;
    if (!worker || worker.status !== "online" || !hello || worker.rttMs === undefined) {
      throw new Error(`${name} is unavailable for the pool. Check that the selected machines are paired, awake and sharing, then try again.`);
    }
    const version = machineSplitVersion(local, hello);
    if (version) throw new Error(machineFailureCopy(version));
    const link = machineSplitLink(name, worker.rttMs, hello.wifi === true);
    if (link.failure) throw new Error(machineFailureCopy(link.failure));
    if (link.warning) warnings.push(`${name} is on Wi-Fi. Connect it by cable if the split model is slow or drops.`);
    hardware.push(hello.hardware);
    return worker;
  });
  if (workers.some(worker => worker.hello?.wifi === undefined)) {
    warnings.push("Some workers could not report their link type. Use a wired connection of 1 GbE or faster for split models.");
  }
  const available = pooledMachineCapacity(hardware);
  if (size > available) {
    throw new Error(machineFailureCopy({ kind: "capacity", requiredGb: Math.ceil(size / GIB), usableGb: Math.floor(available / GIB) }));
  }
  return { workers, warnings };
}

async function ggufSize(path: string): Promise<number> {
  if (!isAbsolute(path) || extname(path).toLowerCase() !== ".gguf") throw new Error(FILE_ERROR);
  if (/-\d{5}-of-\d{5}\.gguf$/i.test(path)) {
    throw new Error("The Preview pool needs a single GGUF file. Merge the model shards or choose a single-file model, then try again.");
  }
  try {
    if (!(await stat(path)).isFile()) throw new Error(FILE_ERROR);
    const file = await open(path, "r");
    try {
      const { size } = await file.stat();
      const magic = Buffer.alloc(4);
      if (size < 24 || (await file.read(magic, 0, 4, 0)).bytesRead !== 4 || magic.toString() !== "GGUF") throw new Error(FILE_ERROR);
      return size;
    } finally {
      await file.close();
    }
  } catch {
    throw new Error(FILE_ERROR);
  }
}

interface PoolRun {
  controller: AbortController;
  tunnels: Array<{ port: number; close(): void }>;
  route?: { port: number; apiKey: string; model: string; signal: AbortSignal };
}

export class MachinePool {
  private current?: PoolRun;
  private status: MachinePoolStatus = STOPPED;

  constructor(
    private readonly service: Pick<MachinesService, "list" | "openTunnel">,
    private readonly release: Pick<LlamaRelease, "binaries">,
    private readonly appVersion: string,
    private readonly hardware: () => MachineHardware,
    private readonly cache: string,
    private readonly changed?: () => void,
    private readonly launch = { port: ephemeralLoopbackPort, spawn: spawnLlama, wait: waitForLlama },
  ) {}

  getStatus(): MachinePoolStatus { return structuredClone(this.status); }

  getRoute(): PoolRun["route"] { return this.current?.route; }

  async start({ modelPath, machineIds }: StartMachinePoolInput): Promise<MachinePoolStatus> {
    if (this.current) throw new Error("A pooled model is already active. Stop it before starting another.");
    if (!LLAMA_BUILD) throw new Error("Pooled inference is unavailable on this system. Route a model to one paired machine, or start the pool from a supported system.");
    const run: PoolRun = { controller: new AbortController(), tunnels: [] };
    const signal = run.controller.signal;
    this.current = run;
    const model = basename(modelPath, extname(modelPath));
    this.status = { ...STOPPED, state: "starting", model, machineIds: [...machineIds] };
    try {
      const size = await ggufSize(modelPath);
      const local = { appVersion: this.appVersion, llamaBuild: LLAMA_BUILD, hardware: this.hardware() };
      const { workers, warnings } = checkMachinePool(machineIds, await this.service.list(), local, size);
      signal.throwIfAborted();
      this.status = { ...this.status, machineNames: workers.map(worker => worker.name), warnings };
      const binaries = await this.release.binaries();
      signal.throwIfAborted();
      for (const worker of workers) {
        const tunnel = await this.service.openTunnel(worker.id, "rpc", (phase, reason) => {
          if (this.current !== run) return;
          if (this.status.state === "starting") {
            if (phase === "disconnect") return;
            if (reason === "llama-download-disabled") {
              this.finish(`The llama.cpp download is paused on ${worker.name}. Turn on Automatic network requests in Settings, Privacy there, then start the pool again. If IT manages the setting, ask IT to enable it.`);
              return;
            }
            this.finish(`${worker.name} could not open its llama.cpp worker. Open OpenAdminOS there as a normal user, check access to GitHub Releases and the GPU driver, then try again.`);
          } else {
            this.workerOffline(worker.id, worker.name);
          }
        });
        if (signal.aborted) {
          tunnel.close();
          signal.throwIfAborted();
        }
        run.tunnels.push(tunnel);
      }
      const port = await this.launch.port().catch(() => { throw new Error(POOL_FAILED); });
      const apiKey = randomBytes(32).toString("base64url");
      const args = poolArguments(modelPath, port, run.tunnels.map(tunnel => tunnel.port));
      const child = this.launch.spawn(binaries.server, binaries.directory, args, join(this.cache, "server"), signal, apiKey);
      const stopped = () => {
        if (this.current === run) this.finish(this.status.state === "starting" ? POOL_FAILED
          : "The pooled model stopped. Check the machines and available memory, then start it again.");
      };
      child.once("exit", stopped);
      child.once("error", stopped);
      await this.launch.wait(child, deadline => healthyPool(port, apiKey, deadline), signal, 20 * 60_000, POOL_FAILED);
      signal.throwIfAborted();
      run.route = { port, apiKey, model, signal };
      this.status = { ...this.status, state: "running" };
      this.changed?.();
    } catch (error) {
      if (this.current === run) this.finish(error instanceof Error ? error.message : POOL_FAILED);
    }
    return this.getStatus();
  }

  workerOffline(id: string, name: string): void {
    if (this.current && this.status.machineIds.includes(id)) this.finish(machineFailureCopy({ kind: "offline", name }));
  }

  stop(): MachinePoolStatus {
    this.finish();
    return this.getStatus();
  }

  private finish(error?: string): void {
    const run = this.current;
    const changed = this.status.state !== "stopped";
    this.current = undefined;
    this.status = error ? { ...this.status, state: "error", error } : STOPPED;
    run?.controller.abort(new Error(error ?? "The pooled model was stopped. Start it again to continue."));
    for (const tunnel of run?.tunnels ?? []) tunnel.close();
    if (changed) this.changed?.();
  }
}
