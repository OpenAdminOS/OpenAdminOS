import { X509Certificate } from "node:crypto";
import { isIPv6 } from "node:net";
import { validMachineFingerprint, validMachineHost } from "@openadminos/runtime";

import { certificateFingerprint } from "./identity.js";
import type { MachinesConfig } from "./service.js";

export function validPairId(value: unknown): value is string {
  return typeof value === "string" && value.length === 36 && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
}

function port(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 65_535;
}

function time(value: unknown): value is string {
  return typeof value === "string" && value.length <= 32 && Number.isFinite(Date.parse(value));
}

type SavedPeer = MachinesConfig["peers"][number];
type RevokedPeer = MachinesConfig["revoked"][number];

function validSavedHost(host: string): boolean {
  const separator = host.indexOf("%");
  if (separator === -1) return validMachineHost(host);
  const zone = host.slice(separator + 1);
  return zone.length > 0 && zone.length <= 64 && !/[^a-z0-9._-]/i.test(zone) &&
    isIPv6(host.slice(0, separator));
}

function record(item: unknown): SavedPeer | undefined {
  const peer = item as Partial<SavedPeer> | null;
  if (!peer || !validPairId(peer.id) || typeof peer.name !== "string" ||
    !peer.name.length || peer.name.length > 128 || /[\x00-\x1f\x7f]/.test(peer.name) ||
    typeof peer.host !== "string" || !validSavedHost(peer.host) ||
    typeof peer.certificateFingerprint !== "string" || !validMachineFingerprint(peer.certificateFingerprint) ||
    !time(peer.pairedAt) || (peer.role !== "worker" && peer.role !== "coordinator") ||
    (peer.role === "worker" ? !port(peer.port) : peer.port !== 0)) return;
  let certificate: string | undefined;
  if (peer.role === "coordinator") {
    if (typeof peer.certificate !== "string" || peer.certificate.length > 2_048) return;
    try {
      const leaf = new X509Certificate(peer.certificate);
      if (certificateFingerprint(leaf.raw) !== peer.certificateFingerprint || leaf.ca ||
          !leaf.checkIssued(leaf) || !leaf.verify(leaf.publicKey)) return;
      certificate = leaf.toString();
    } catch {
      return;
    }
  }
  return {
    certificate, id: peer.id, name: peer.name, host: peer.host, port: peer.port!,
    certificateFingerprint: peer.certificateFingerprint, role: peer.role,
    pairedAt: peer.pairedAt, lastSeen: time(peer.lastSeen) ? peer.lastSeen : null, status: "offline",
  };
}

function records(value: unknown, kind: "paired" | "revoked"): RevokedPeer[] {
  if (!Array.isArray(value)) {
    if (value !== undefined) console.warn(`[machines] The saved ${kind} machine list is invalid. Pair any missing machines again in Machine Settings.`);
    return [];
  }
  return Array.from(value).flatMap((item: unknown, index) => {
    const peer = record(item);
    if (peer) {
      const revokedAt = kind === "revoked" ? (item as Partial<RevokedPeer>).revokedAt : undefined;
      if (revokedAt === undefined) return [peer];
      if (Number.isSafeInteger(revokedAt) && revokedAt >= 0) return [{ ...peer, revokedAt }];
    }
    console.warn(`[machines] Skipped invalid ${kind} machine record ${index + 1}. Pair any missing machines again in Machine Settings.`);
    return [];
  });
}

export function sanitizeMachinesConfig(value: unknown): MachinesConfig {
  const config = value as Partial<MachinesConfig> | null;
  const share = config?.share;
  return {
    ...(share && typeof share.host === "string" && validMachineHost(share.host) && port(share.port) ?
      { share: { host: share.host, port: share.port } } : {}),
    peers: records(config?.peers, "paired"),
    revoked: records(config?.revoked, "revoked"),
  };
}
