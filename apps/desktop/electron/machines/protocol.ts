import { request } from "node:http";
import { arch, hostname, platform, totalmem } from "node:os";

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
    // TODO(ugur): populate GPUs from the local model explorer hardware probe once it lands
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

export async function localHello(appVersion: string): Promise<MachineHello> {
  const servers = Object.entries(MODEL_TARGETS) as [MachineModelServer, { port: number; path: string }][];
  const checks = await Promise.all(servers.map(async ([name, { port, path }]) =>
    await ready(port, path) ? [name] : []));
  return {
    name: hostname().slice(0, 128), os: platform(), appVersion, llamaBuild: null,
    hardware: localHardware(), readyServers: checks.flat(),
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
  };
}
