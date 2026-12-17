import type { ManagedPolicyValues } from "@openadminos/agent-sdk";
import { PORTAL_IDS } from "./portals.js";

export type DeviceControlPlatform = "windows" | "macos";

export function desktopPlatform(platform: NodeJS.Platform): DeviceControlPlatform | undefined {
  return platform === "win32" ? "windows" : platform === "darwin" ? "macos" : undefined;
}

export function desktopMcpName(platform: DeviceControlPlatform): string {
  return platform === "macos" ? "macOS MCP" : "Windows MCP";
}

export const MACOS_DESKTOP_MINIMUM_REASON = "macOS MCP desktop control needs macOS 14 or later.";

export function macosDesktopSupported(version: string | undefined): boolean {
  return Number(version?.split(".")[0]) >= 14;
}

export function effectivePortalMode(platform: DeviceControlPlatform, policy?: ManagedPolicyValues) {
  return (platform === "windows" ? policy?.windowsMcp : policy?.macosMcp)?.portal ?? "write";
}

export function effectiveDesktopMode(platform: DeviceControlPlatform, policy?: ManagedPolicyValues) {
  return (platform === "windows" ? policy?.windowsMcp : policy?.macosMcp)?.desktop ?? "write";
}

export function effectivePortals(platform: DeviceControlPlatform, policy?: ManagedPolicyValues) {
  const allowed = (platform === "windows" ? policy?.windowsMcp : policy?.macosMcp)?.portals;
  return PORTAL_IDS.filter((portal) => !allowed || allowed.includes(portal));
}

// Enable each OS after live portal boundary checks described in SPEC.md.
export const VERIFIED_DEVICE_CONTROL_PLATFORMS: readonly DeviceControlPlatform[] = [];

export function eligiblePortalMode(input: {
  installed: boolean;
  enabled: boolean;
  organizationConnected: boolean;
  pilot: boolean;
  platform: DeviceControlPlatform;
  policy?: ManagedPolicyValues;
}): "read" | "write" | undefined {
  if (!input.installed || !input.enabled || !input.organizationConnected || input.pilot ||
      effectivePortals(input.platform, input.policy).length === 0) return undefined;
  const mode = effectivePortalMode(input.platform, input.policy);
  return mode === "off" ? undefined : mode;
}

// Enable each OS after live desktop boundary checks.
export const VERIFIED_DESKTOP_CONTROL_PLATFORMS: readonly DeviceControlPlatform[] = [];

export function eligibleDesktopMode(input: {
  platform: NodeJS.Platform;
  installed: boolean;
  enabled: boolean;
  helperExists: boolean;
  macosVersion?: string;
  pilot: boolean;
  scheduled?: boolean;
  voice?: boolean;
  scoped?: boolean;
  policy?: ManagedPolicyValues;
  verified?: readonly DeviceControlPlatform[];
  capture?: boolean;
}): "read" | "write" | undefined {
  const platform = desktopPlatform(input.platform);
  if (!platform || !input.installed || !input.enabled || !input.helperExists ||
      input.pilot || input.scheduled || input.voice || input.scoped) return undefined;
  if (platform === "macos" && !macosDesktopSupported(input.macosVersion)) return undefined;
  if (!input.capture && !(input.verified ?? VERIFIED_DESKTOP_CONTROL_PLATFORMS).includes(platform)) return undefined;
  const mode = effectiveDesktopMode(platform, input.policy);
  return mode === "off" ? undefined : mode;
}
