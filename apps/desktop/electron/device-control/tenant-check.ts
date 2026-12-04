import { DeviceControlRefusal } from "./refusal.js";

export interface PortalOrganization {
  id: string;
  tenantId: string;
  verifiedDomains: readonly string[];
}

export const TENANT_REFUSAL = "Can't confirm which tenant this portal is signed into. Re-open the portal and select the active organization.";

const TENANT = /^(?:[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}|[a-z\d][a-z\d-]*(?:\.[a-z\d][a-z\d-]*)+)$/i;

function identifiers(values: readonly string[]): string[] {
  return values.map((value) => value.trim().toLowerCase()).filter((value) => TENANT.test(value));
}

export function portalTenantSignals(url: URL): string[] {
  const values = ["tenant", "tenantId", "tid"].flatMap((key) => url.searchParams.getAll(key));
  const fragment = /^#@([^/?#]+)/.exec(url.hash)?.[1];
  if (fragment) {
    try { values.push(decodeURIComponent(fragment)); } catch { /* Invalid fragment. */ }
  }
  return identifiers(values);
}

export function backendTenantSignals(url: URL): string[] {
  const values: string[] = [];
  for (const match of url.pathname.matchAll(/\/(?:tenants|directories)\/([^/]+)/gi)) {
    try { values.push(decodeURIComponent(match[1]!)); } catch { /* Invalid path segment. */ }
  }
  return identifiers(values);
}

export function directoryTenantSignals(accountText: readonly string[]): string[] {
  const values = accountText.flatMap((text) => {
    const directory = /(?:^|\n)(?:current directory|directory|tenant|organization)\s*[:=]\s*([^\s,;]+)/i.exec(text)?.[1];
    return directory ? [directory] : [];
  });
  return identifiers(values);
}

export function checkTenant(organization: PortalOrganization, signals: readonly string[]): "match" | "mismatch" | "ambiguous" {
  const expected = new Set(identifiers([organization.tenantId, ...organization.verifiedDomains]));
  if (signals.some((signal) => !expected.has(signal.toLowerCase()))) return "mismatch";
  return signals.length ? "match" : "ambiguous";
}

export function tenantRefusal(): DeviceControlRefusal {
  return new DeviceControlRefusal("tenant-unconfirmed", TENANT_REFUSAL);
}
