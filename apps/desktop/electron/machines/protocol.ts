import { access } from "node:fs/promises";
import { request } from "node:http";
import { arch, hostname, networkInterfaces, platform, totalmem } from "node:os";
import { join } from "node:path";

import type { MachineHardware, MachineHello, MachineModelServer } from "@openadminos/agent-sdk";

export const MODEL_TARGETS = {
  ollama: { port: 11434, path: "/api/tags" },
  "lm-studio": { port: 1234, path: "/v1/models" },
  lemonade: { port: 13305, path: "/v1/models" },
} satisfies Record<MachineModelServer, { port: number; path: string }>;

export type TunnelTarget = MachineModelServer | "rpc";

export function localHardware(): MachineHardware {
  return {
    totalMemoryBytes: totalmem(),
    unifiedMemory: platform() === "darwin" && arch() === "arm64",
    // TODO(ugur): after PR #325 merges, populate GPUs from its HardwareProfile probe
    // and use assessModelFit and modelMemoryBudgets for fit and usable memory.
    gpus: [],
  };
}

function ready(port: number, path: string): Promise<boolean> {
  return new Promise(resolve => {
    const probe = request({ host: "127.0.0.1", port, path, agent: false, signal: AbortSignal.timeout(1_000) }, response => {
      resolve(response.statusCode === 200);
      response.destroy();
    });
    probe.on("error", () => resolve(false)).end();
  });
}

async function localWifi(address: string | undefined): Promise<boolean | undefined> {
  // TODO(ugur): use a portable interface type once the hardware probe can report it.
  if (!address || platform() !== "linux") return undefined;
  const iface = Object.entries(networkInterfaces()).find(([, entries]) =>
    entries?.some(entry => entry.address === address.replace(/^::ffff:/, "")));
  if (!iface) return undefined;
  if (await access(join("/sys/class/net", iface[0], "wireless")).then(() => true, () => false)) return true;
  // A virtual interface (including a tailnet) cannot report the physical link type.
  return access(join("/sys/class/net", iface[0], "device")).then(() => false, () => undefined);
}

export async function localHello(appVersion: string, llamaBuild: string | null = null, address?: string): Promise<MachineHello> {
  const servers = Object.entries(MODEL_TARGETS) as [MachineModelServer, { port: number; path: string }][];
  const checks = await Promise.all(servers.map(async ([name, { port, path }]) =>
    await ready(port, path) ? [name] : []));
  const wifi = await localWifi(address);
  return {
    name: hostname().slice(0, 128), os: platform(), appVersion, llamaBuild,
    hardware: localHardware(), readyServers: checks.flat(), ...(wifi !== undefined ? { wifi } : {}),
  };
}

function label(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128 && !/[\x00-\x1f\x7f]/.test(value);
}

function bytes(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isModelServer(value: unknown): value is MachineModelServer {
  return typeof value === "string" && Object.hasOwn(MODEL_TARGETS, value);
}

export function parseHello(value: unknown): MachineHello {
  const hello = value as Partial<MachineHello> | null;
  const hardware = hello?.hardware;
  if (!hello || !label(hello.name) || !label(hello.os) || !label(hello.appVersion) ||
    (hello.llamaBuild !== null && !label(hello.llamaBuild)) ||
    (hello.wifi !== undefined && typeof hello.wifi !== "boolean") ||
    !hardware || !bytes(hardware.totalMemoryBytes) || typeof hardware.unifiedMemory !== "boolean" ||
    !Array.isArray(hardware.gpus) || hardware.gpus.length > 32 ||
    !hardware.gpus.every(gpu => gpu && label(gpu.name) && bytes(gpu.vramBytes)) ||
    !Array.isArray(hello.readyServers) || hello.readyServers.length > 3 || !hello.readyServers.every(isModelServer)) {
    throw new Error("The machine sent an invalid hardware or model-server profile. Update OpenAdminOS on both machines, then try again.");
  }
  return {
    name: hello.name, os: hello.os, appVersion: hello.appVersion, llamaBuild: hello.llamaBuild,
    hardware: {
      totalMemoryBytes: hardware.totalMemoryBytes, unifiedMemory: hardware.unifiedMemory,
      gpus: hardware.gpus.map(({ name, vramBytes }) => ({ name, vramBytes })),
    },
    readyServers: [...hello.readyServers],
    ...(hello.wifi !== undefined ? { wifi: hello.wifi } : {}),
  };
}
