export const OFFICIAL_REGISTRY_SOURCE =
  "https://raw.githubusercontent.com/OpenAdminOS/OpenAdminOS/main/agents";

export function isOfficialRegistrySource(source: string): boolean {
  return (
    normalizeRegistrySourceForComparison(source) ===
    normalizeRegistrySourceForComparison(OFFICIAL_REGISTRY_SOURCE)
  );
}

export function normalizeRegistrySourceForComparison(source: string): string {
  const trimmed = source.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    const path = url.pathname.replace(/\/+$/, "");
    return `${url.protocol}//${url.host}${path}`;
  } catch {
    return trimmed.replace(/\/+$/, "");
  }
}

export function formatRegistrySource(source: string): string {
  try {
    const url = new URL(source);
    return `${url.host}${url.pathname.replace(/\/$/, "")}`;
  } catch {
    return source;
  }
}
