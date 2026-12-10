import { isIP } from "node:net";

import type { MachineFailure, MachineHardware, MachineHello, MachineStatus } from "@openadminos/agent-sdk";

export const MACHINE_PING_INTERVAL_MS = 5_000;
export const MACHINE_PING_MISSES = 3;
export const MACHINE_TOKEN_LIFETIME_MS = 10 * 60_000;
export const MACHINE_OS_RESERVE_BYTES = 2 * 1024 ** 3;
export const MACHINE_SPLIT_RTT_MS = 5;

export interface MachineTokenParts {
  host: string;
  port: number;
  certificateFingerprint: string;
  secret: string;
}

export function validMachineHost(host: string): boolean {
  if (!host.length || host.length > 253 || /[^a-z0-9.:-]/i.test(host)) return false;
  if (isIP(host)) return true;
  return !/^[\d.]+$/.test(host) && host.split(".").every(label =>
    /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label));
}

export function validMachineFingerprint(value: string): boolean {
  return value.length === 64 && /^[0-9a-f]{64}$/.test(value);
}

export function validMachineSecret(value: string): boolean {
  return value.length === 22 && /^[A-Za-z0-9_-]{22}$/.test(value) &&
    Buffer.from(value, "base64url").toString("base64url") === value;
}

const INVALID_TOKEN = "This pairing token is invalid. Copy a new token from Share this machine, then try again.";

export function parseMachineToken(token: string): MachineTokenParts {
  const match = token.length <= 384 &&
    /^oaos-node:1:(\[[^\]]+\]|[^:]+):([1-9]\d{0,4}):([a-f0-9]{64}):([A-Za-z0-9_-]{22})$/.exec(token);
  if (!match || match[0] !== token) throw new Error(INVALID_TOKEN);
  const [, address = "", portText, certificateFingerprint = "", secret = ""] = match;
  const bracketed = address.startsWith("[");
  const host = bracketed ? address.slice(1, -1) : address;
  const port = Number(portText);
  if (!validMachineHost(host) || bracketed !== (isIP(host) === 6) || port > 65_535 || !validMachineSecret(secret)) {
    throw new Error(INVALID_TOKEN);
  }
  return { host, port, certificateFingerprint, secret };
}

export function encodeMachineToken(parts: MachineTokenParts): string {
  const host = isIP(parts.host) === 6 ? `[${parts.host}]` : parts.host;
  const token = `oaos-node:1:${host}:${parts.port}:${parts.certificateFingerprint}:${parts.secret}`;
  parseMachineToken(token);
  return token;
}

export function usableMachineMemory(hardware: MachineHardware, reserveBytes = MACHINE_OS_RESERVE_BYTES): number {
  const systemMemory = Math.max(0, hardware.totalMemoryBytes - reserveBytes);
  if (hardware.unifiedMemory) return systemMemory;
  return systemMemory + hardware.gpus.reduce((sum, gpu) => sum + gpu.vramBytes, 0);
}

export function pooledMachineCapacity(nodes: readonly MachineHardware[], reserveBytes = MACHINE_OS_RESERVE_BYTES): number {
  return nodes.reduce((sum, node) => sum + usableMachineMemory(node, reserveBytes), 0);
}

/** llama.cpp picks a device for each layer using cumulative normalized split weights. */
export function previewMachineLayerSplit(layers: number, freeBytes: readonly number[]): number[] {
  const total = freeBytes.reduce((sum, bytes) => sum + bytes, 0);
  let cumulative = 0;
  let previousBoundary = 0;
  return freeBytes.map(bytes => {
    cumulative += bytes;
    const boundary = total > 0 ? Math.ceil(cumulative * layers / total) : 0;
    const count = boundary - previousBoundary;
    previousBoundary = boundary;
    return count;
  });
}

export function machineHealth(lastPongAt: number | null, now: number): MachineStatus {
  return lastPongAt !== null && now - lastPongAt < MACHINE_PING_INTERVAL_MS * MACHINE_PING_MISSES
    ? "online" : "offline";
}

export function machineSplitLink(name: string, rttMs: number, wifi: boolean): {
  failure?: MachineFailure;
  warning?: string;
} {
  if (!Number.isFinite(rttMs) || rttMs < 0) return { failure: { kind: "offline", name } };
  if (rttMs >= MACHINE_SPLIT_RTT_MS) return { failure: { kind: "latency", name, rttMs } };
  return wifi ? { warning: "This machine is on Wi-Fi. Connect it by cable if the split model is slow or drops." } : {};
}

export function machineSplitVersion(
  local: Pick<MachineHello, "appVersion" | "llamaBuild">,
  remote: Pick<MachineHello, "appVersion" | "llamaBuild" | "name">,
): MachineFailure | undefined {
  if (local.appVersion !== remote.appVersion) {
    return { kind: "version", name: remote.name, local: local.appVersion, remote: remote.appVersion, component: "OpenAdminOS" };
  }
  if (!local.llamaBuild || local.llamaBuild !== remote.llamaBuild) {
    return { kind: "version", name: remote.name, local: local.llamaBuild ?? "no build", remote: remote.llamaBuild ?? "no build", component: "llama.cpp" };
  }
  return undefined;
}

export function machineFailureCopy(failure: MachineFailure): string {
  switch (failure.kind) {
    case "offline":
      return `${failure.name} stopped responding, so the pooled model was stopped. Start it again with the remaining machines, or check that ${failure.name} is awake and on the network.`;
    case "version":
      return `${failure.name} runs ${failure.component} ${failure.remote} and this machine runs ${failure.local}. Update OpenAdminOS on ${failure.name}, then try again.`;
    case "latency":
      return `The link to ${failure.name} takes ${Number(failure.rttMs.toFixed(2))} ms per round trip. A split model needs under 5 ms. Connect it by cable or on the same network, or use a model that fits on one machine.`;
    case "capacity":
      return `This model needs about ${failure.requiredGb} GB and the pool has ${failure.usableGb} GB usable. Add a machine or pick a smaller quantization.`;
    case "token-expired":
      return "This pairing token expired or was already used. On the other machine, select Share this machine again to get a new token.";
    case "certificate":
      return `${failure.name} presented a different identity than when it was paired. If you reinstalled OpenAdminOS there, remove it and pair it again.`;
    case "server":
      if (failure.server === "ollama") return `Ollama isn't running on ${failure.name}. Start it there with \`ollama serve\`, then try again.`;
      return `${failure.server === "lm-studio" ? "LM Studio" : "Lemonade"} isn't running on ${failure.name}. Start its local server there, then try again.`;
  }
}
