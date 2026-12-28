import type { ProviderSummary } from "./openAdminOS.js";
import { isProviderReady, providerCheckFailed } from "./provider-detection.js";
import { isProviderImplemented } from "./providers.js";

export const PROVIDER_STATUS_LABELS = {
  ready: "Ready",
  checking: "Checking",
  "not-checked": "Not checked",
  "not-installed": "Not installed",
  "not-running": "Installed, not running",
  "signed-out": "Installed, not signed in",
  "check-required": "Installed, sign-in not confirmed",
  "no-model": "No model yet",
  "not-configured": "Not configured",
  "could-not-check": "Could not check",
  unavailable: "Unavailable",
  "access-denied": "Access denied",
  "unsupported-version": "Update required",
} as const;

export type ProviderDisplayStatus = keyof typeof PROVIDER_STATUS_LABELS;

export function providerDisplayStatus(provider: ProviderSummary): ProviderDisplayStatus {
  if (!isProviderImplemented(provider.id)) return "unavailable";
  if (provider.notContacted || provider.status === "not-checked") return "not-checked";
  if (isProviderReady(provider)) return "ready";
  if (providerCheckFailed(provider)) return "could-not-check";

  const cli = provider.cli?.state;
  if (cli === "signed-out" || cli === "check-required" || cli === "access-denied" || cli === "unsupported-version") return cli;
  if (provider.id === "azure-openai") return provider.status === "error" ? "unavailable" : "not-configured";
  if (provider.id === "windows-ai") return provider.windowsAiSetup ? "not-configured" : "unavailable";
  if (provider.id === "apple-foundation") return "unavailable";
  if (provider.id === "ollama" || provider.id === "lm-studio" || provider.id === "lemonade" || provider.id === "machines") {
    if (provider.status === "connected" || provider.status === "error") return "no-model";
    if (provider.id === "machines") return "no-model";
    if (provider.installed) return "not-running";
  }
  if (provider.status === "not-installed" || cli === "not-installed") return "not-installed";
  return "unavailable";
}
