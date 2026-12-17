import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ProviderSummary } from "../shared/openAdminOS";
import { renderWithAppState } from "../test/test-utils";
import { TenantSetupDialog } from "./TenantSetupDialog";

describe("tenant setup provider picker", () => {
  it("uses the displayed readiness for the status dot", () => {
    const providers: ProviderSummary[] = [
      { id: "ollama", name: "Ollama", description: "", isLocal: true, status: "connected", models: [] },
      { id: "lm-studio", name: "LM Studio", description: "", isLocal: true, status: "error", checkFailed: true, models: [] },
      { id: "azure-openai", name: "Azure deployment", description: "", isLocal: false, status: "available", models: ["deployment"] },
    ];
    const noop = vi.fn();
    renderWithAppState(
      <TenantSetupDialog
        open
        stage="provider"
        intent={null}
        scopes={[]}
        scopesError={null}
        error={null}
        activeTenant={undefined}
        providers={providers}
        activeProviderId="azure-openai"
        onClose={noop}
        onConnect={noop}
        onKeepWaiting={noop}
        onTryAgain={noop}
        onSelectProvider={noop}
        onRecheckProviders={noop}
        onResume={noop}
      />,
    );

    const dialog = within(screen.getByRole("dialog"));
    for (const [label, color] of [
      ["No model yet", "text-faint"],
      ["Could not check", "danger"],
      ["Ready", "success"],
    ]) {
      const status = dialog.getByText(label, { exact: true });
      expect(status.querySelector('[aria-hidden="true"]')).toHaveClass(`bg-[var(--color-${color})]`);
    }
  });
});
