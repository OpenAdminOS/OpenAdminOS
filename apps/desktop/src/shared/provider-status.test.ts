import { describe, expect, it } from "vitest";

import type { ProviderSummary } from "./openAdminOS";
import { PROVIDER_STATUS_LABELS, providerDisplayStatus } from "./provider-status";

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

  it("distinguishes a stopped runtime, an empty runtime, and a failed check", () => {
    const ollama: ProviderSummary = {
      id: "ollama", name: "Ollama", description: "", isLocal: true, status: "not-installed", models: [],
    };
    expect(providerDisplayStatus(ollama)).toBe("not-installed");
    expect(providerDisplayStatus({ ...ollama, installed: true })).toBe("not-running");
    expect(providerDisplayStatus({ ...ollama, status: "connected" })).toBe("no-model");
    expect(providerDisplayStatus({ ...ollama, status: "connected", models: ["local-model"] })).toBe("ready");
    expect(providerDisplayStatus({ ...ollama, status: "error", checkFailed: true })).toBe("could-not-check");
    expect(providerDisplayStatus({ ...ollama, status: "error", checkFailed: true, notContacted: true })).toBe("not-checked");
  });
});
