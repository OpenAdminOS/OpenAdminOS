import { isIP } from "node:net";

import type { MachineStatus } from "@openadminos/agent-sdk";

export {
  MACHINE_OS_RESERVE_BYTES, MACHINE_SPLIT_RTT_MS, usableMachineMemory, pooledMachineCapacity,
  previewMachineLayerSplit, machineSplitLink, machineSplitVersion, machineFailureCopy,
} from "@openadminos/agent-sdk";

export const MACHINE_PING_INTERVAL_MS = 5_000;
export const MACHINE_PING_MISSES = 3;
export const MACHINE_TOKEN_LIFETIME_MS = 10 * 60_000;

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

export function machineHealth(lastPongAt: number | null, now: number): MachineStatus {
  return lastPongAt !== null && now - lastPongAt < MACHINE_PING_INTERVAL_MS * MACHINE_PING_MISSES
    ? "online" : "offline";
}
