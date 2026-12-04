import type { ManagedPolicyValues } from "@openadminos/agent-sdk";
import { PORTAL_IDS } from "./portals.js";

export type DeviceControlPlatform = "windows" | "macos";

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
