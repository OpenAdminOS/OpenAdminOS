import { providerCatalog } from "@openadminos/agent-sdk";
import { describe, expect, it } from "vitest";

import { scanProbeFromProvider } from "../../electron/model-scan";
import type { ProviderSummary } from "./openAdminOS";
import { PROVIDER_STATUS_LABELS, providerDisplayStatus, type ProviderDisplayStatus } from "./provider-status";

describe("provider status words", () => {
  it("has one distinct label for each display state", () => {
    expect(PROVIDER_STATUS_LABELS).toEqual({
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
    });
  });

  const cases: ReadonlyArray<{
    name: string;
    id: ProviderSummary["id"];
    overrides: Partial<ProviderSummary>;
    expected: ProviderDisplayStatus;
  }> = [
    { name: "unimplemented provider", id: "ollama", overrides: { id: "unknown" as ProviderSummary["id"] }, expected: "unavailable" },
    { name: "off-device endpoint", id: "ollama", overrides: { status: "error", checkFailed: true, notContacted: true }, expected: "not-checked" },
    { name: "pending discovery", id: "ollama", overrides: { status: "not-checked" }, expected: "not-checked" },
    { name: "ready local runtime", id: "ollama", overrides: { status: "connected", models: ["local-model"] }, expected: "ready" },
    { name: "configured deployment", id: "azure-openai", overrides: { status: "available", models: ["deployment"] }, expected: "ready" },
    { name: "failed runtime check", id: "ollama", overrides: { status: "error", checkFailed: true }, expected: "could-not-check" },
    { name: "failed CLI request", id: "copilot", overrides: { status: "error", cli: { state: "request-failed" } }, expected: "could-not-check" },
    { name: "signed-out CLI", id: "copilot", overrides: { status: "error", cli: { state: "signed-out" } }, expected: "signed-out" },
    { name: "unconfirmed sign-in", id: "copilot", overrides: { status: "available", cli: { state: "check-required" } }, expected: "check-required" },
    { name: "CLI access denied", id: "copilot", overrides: { status: "error", cli: { state: "access-denied" } }, expected: "access-denied" },
    { name: "unsupported CLI version", id: "copilot", overrides: { status: "error", cli: { state: "unsupported-version" } }, expected: "unsupported-version" },
    { name: "unconfigured deployment", id: "azure-openai", overrides: { status: "available" }, expected: "not-configured" },
    { name: "unavailable deployment", id: "azure-openai", overrides: { status: "error" }, expected: "unavailable" },
    { name: "unavailable built-in model", id: "apple-foundation", overrides: { status: "not-installed" }, expected: "unavailable" },
    { name: "empty runtime", id: "lm-studio", overrides: { status: "connected" }, expected: "no-model" },
    { name: "embedding-only runtime", id: "ollama", overrides: { status: "error" }, expected: "no-model" },
    { name: "stopped runtime", id: "ollama", overrides: { status: "not-installed", installed: true }, expected: "not-running" },
    { name: "absent runtime", id: "ollama", overrides: { status: "not-installed" }, expected: "not-installed" },
    { name: "absent CLI", id: "copilot", overrides: { status: "available", cli: { state: "not-installed" } }, expected: "not-installed" },
    { name: "unavailable signed-in CLI", id: "copilot", overrides: { status: "error", cli: { state: "ready" } }, expected: "unavailable" },
  ];

  it.each(cases)("$name has the same label in the scan and provider picker", ({ id, overrides, expected }) => {
    const provider = { ...providerCatalog.find((entry) => entry.id === id)!, models: [], ...overrides };
    const status = providerDisplayStatus(provider);
    expect(status).toBe(expected);
    expect(scanProbeFromProvider(provider).summary).toBe(PROVIDER_STATUS_LABELS[status]);
  });
});
