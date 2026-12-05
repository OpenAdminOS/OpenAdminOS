export const PORTAL_IDS = [
  "intune", "entra", "m365-admin", "azure", "defender", "purview", "exchange-admin", "teams-admin",
] as const;

export type PortalId = (typeof PORTAL_IDS)[number];

export const PORTAL_NAMES: Record<PortalId, string> = {
  intune: "Intune",
  entra: "Entra",
  "m365-admin": "Microsoft 365 admin center",
  azure: "Azure",
  defender: "Defender",
  purview: "Purview",
  "exchange-admin": "Exchange admin center",
  "teams-admin": "Teams admin center",
};

export const SIGN_IN_HOSTS = [
  "login.microsoftonline.com", "login.live.com", "aadcdn.msftauth.net",
  "aadcdn.msauth.net", "device.login.microsoftonline.com",
];

interface Portal {
  startUrl(tenant: string): URL;
  navigationHosts: readonly string[];
  frameHosts: readonly string[];
  backendHosts: readonly string[];
}

function portal(
  host: string,
  tenantRoute: (tenant: string) => string,
  backendHosts: string[],
  frameHosts: string[] = [],
): Portal {
  return {
    startUrl: (tenant) => new URL(tenantRoute(encodeURIComponent(tenant)), `https://${host}/`),
    navigationHosts: [host],
    frameHosts: [host, ...frameHosts],
    backendHosts: [host, "graph.microsoft.com", ...backendHosts],
  };
}

// The backend and iframe host lists are best effort. Verify each portal's current hosts live before activation.
const AZURE_FRAME_HOSTS = ["ext.azure.com", "hosting.portal.azure.net", "reactblade.portal.azure.net"];

export const PORTALS: Record<PortalId, Portal> = {
  intune: portal("intune.microsoft.com", (tenant) => `/#@${tenant}`, ["manage.microsoft.com"], [...AZURE_FRAME_HOSTS, "portal.azure.com"]),
  entra: portal("entra.microsoft.com", (tenant) => `/#@${tenant}`, ["main.iam.ad.ext.azure.com"], [...AZURE_FRAME_HOSTS, "portal.azure.com"]),
  "m365-admin": portal("admin.microsoft.com", (tenant) => `/?tenantId=${tenant}`, ["admin365.microsoft.com"], ["admin.cloud.microsoft", "cdn.office.net"]),
  azure: portal("portal.azure.com", (tenant) => `/#@${tenant}`, ["management.azure.com"], AZURE_FRAME_HOSTS),
  defender: portal("security.microsoft.com", (tenant) => `/?tid=${tenant}`, ["api.security.microsoft.com"], ["cdn.office.net"]),
  purview: portal("purview.microsoft.com", (tenant) => `/?tid=${tenant}`, ["compliance.microsoft.com"], ["compliance.microsoft.com", "cdn.office.net"]),
  "exchange-admin": portal("admin.exchange.microsoft.com", (tenant) => `/?tenantId=${tenant}`, ["outlook.office365.com"], ["outlook.office365.com", "cdn.office.net"]),
  "teams-admin": portal("admin.teams.microsoft.com", (tenant) => `/?tenantId=${tenant}`, ["api.interfaces.records.teams.microsoft.com"], ["cdn.office.net"]),
};

export function hostMatches(host: string, allowed: readonly string[]): boolean {
  const name = host.toLowerCase();
  return allowed.some((entry) => name === entry || name.endsWith(`.${entry}`));
}

export function secureUrl(raw: string): URL | undefined {
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" && !url.port && !url.username && !url.password && !url.hostname.endsWith(".")) return url;
  } catch {
    // Invalid browser URL.
  }
}

export function isSignIn(url: URL | undefined): boolean {
  return Boolean(url && hostMatches(url.hostname, SIGN_IN_HOSTS));
}

export function navigationAllowed(raw: string, portals: readonly PortalId[]): boolean {
  if (raw === "about:blank") return true;
  const url = secureUrl(raw);
  return Boolean(url && (isSignIn(url) || portals.some((id) => hostMatches(url.hostname, PORTALS[id].navigationHosts))));
}

export function frameNavigationAllowed(raw: string, portals: readonly PortalId[]): boolean {
  if (raw === "about:blank") return true;
  const url = secureUrl(raw);
  return Boolean(url && (isSignIn(url) || portals.some((id) =>
    hostMatches(url.hostname, PORTALS[id].navigationHosts) || hostMatches(url.hostname, PORTALS[id].frameHosts))));
}
