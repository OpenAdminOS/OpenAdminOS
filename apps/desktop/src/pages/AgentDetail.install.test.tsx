import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { AppState, RegistryAgentSummary } from "../shared/openAdminOS";
import { createMockAgent, createMockAppState, makeMockBridge, mockProviders, mockTenant, renderRoute } from "../test/test-utils";
import AgentDetail from "./AgentDetail";

const deviceScope = "DeviceManagementManagedDevices.Read.All";
const policyScope = "Policy.Read.All";
const writeScope = "DeviceManagementManagedDevices.PrivilegedOperations.All";

function renderInstallReview(agentOverrides: Partial<RegistryAgentSummary> = {}, stateOverrides: Partial<AppState> = {}) {
  const agent = {
    ...createMockAgent({ name: "Device review", scopes: [deviceScope], services: ["intune"] }),
    registryId: "device-review",
    slug: "device-review",
    ...agentOverrides,
  } satisfies RegistryAgentSummary;
  const state = createMockAppState({
    installedAgents: [],
    registryAgents: [agent],
    ...stateOverrides,
  });
  const bridge = makeMockBridge({ installAgent: vi.fn(async () => ({ ...state, installedAgents: [agent] })) }, state);
  renderRoute(<AgentDetail />, { path: "/agents/:slug", route: "/agents/device-review?from=marketplace&action=install", bridge });
  return bridge;
}

function fact(review: HTMLElement, label: string) {
  return within(within(review).getByText(label, { selector: "dt" }).parentElement!).getByRole("definition");
}

describe("agent install review", () => {
  it("groups reads by service, discloses exact scopes, shows the local destination, and only installs on confirmation", async () => {
    const bridge = renderInstallReview({ mode: "read", services: ["intune", "entra"], scopes: [deviceScope, policyScope] });
    const user = userEvent.setup();
    const review = await screen.findByRole("dialog", { name: "Device review" });
    expect(await within(review).findByRole("heading", { name: "Review install" })).toBeVisible();

    const reads = fact(review, "Reads");
    expect(reads).toHaveTextContent(/Intune.*Reads Intune enrolled devices/);
    expect(reads).toHaveTextContent(/Entra.*Reads Conditional Access/);
    const permissions = within(reads).getByText("Exact permissions").closest("details")!;
    expect(permissions.open).toBe(false);
    await user.click(within(reads).getByText("Exact permissions"));
    expect(permissions.open).toBe(true);
    expect(within(permissions).getByText(deviceScope)).toBeInTheDocument();
    expect(within(permissions).getByText(policyScope)).toBeInTheDocument();
    expect(fact(review, "Changes")).toHaveTextContent(/^Nothing$/);
    expect(fact(review, "Model and where prompts go")).toHaveTextContent("Ollama · llama3.1");
    expect(fact(review, "Model and where prompts go")).toHaveTextContent("Stays on this device");
    expect(within(review).queryByText("Missing")).not.toBeInTheDocument();
    expect(bridge.installAgent).not.toHaveBeenCalled();
    await user.click(within(review).getByRole("button", { name: "Confirm install" }));
    expect(bridge.installAgent).toHaveBeenCalledExactlyOnceWith("device-review");
    expect(screen.queryByRole("dialog", { name: "Review run" })).toBeNull();
    const run = await screen.findByRole("button", { name: "Review and run" });
    expect(run).toHaveAttribute("data-variant", "primary");
    expect(screen.queryByRole("button", { name: /Prepare changes|Dry run/ })).toBeNull();
    await user.click(run);
    expect(await screen.findByRole("dialog", { name: "Review run" })).toHaveTextContent("Device review");
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("summarizes basic user profile permissions under Reads", async () => {
    const scope = "User.ReadBasic.All";
    renderInstallReview({ mode: "read", services: ["entra"], scopes: [scope] });
    const review = await screen.findByRole("dialog", { name: "Device review" });
    await within(review).findByRole("heading", { name: "Review install" });

    const reads = fact(review, "Reads");
    expect(reads).toHaveTextContent(/Microsoft Graph.*Additional data listed under Exact permissions/);
    await userEvent.click(within(reads).getByText("Exact permissions"));
    expect(within(reads).getByText(scope)).toBeVisible();
  });

  it("shows write access, the confirmation rule and fixes for missing services and permissions", async () => {
    renderInstallReview({
      mode: "write",
      services: ["intune", "entra"],
      scopes: [deviceScope, policyScope, writeScope],
    }, { tenants: [{ ...mockTenant, grantedScopes: ["DeviceManagementApps.Read.All"] }] });
    const review = await screen.findByRole("dialog", { name: "Device review" });
    await within(review).findByRole("heading", { name: "Review install" });

    expect(fact(review, "Changes")).toHaveTextContent("Runs remote actions such as retire and wipe.");
    expect(fact(review, "Changes")).toHaveTextContent("Every change pauses for your confirmation.");
    const missing = within(fact(review, "Missing"));
    expect(missing.getByRole("button", { name: "Connect Entra" })).toBeEnabled();
    await userEvent.click(missing.getByText("Grant additional permissions when starting a run"));
    expect(missing.getByText(writeScope)).toBeVisible();
    await userEvent.click(missing.getByRole("button", { name: "Add devices and configuration" }));
    expect(await screen.findByRole("heading", { name: "Add Intune access" })).toBeVisible();
  });

  it("shows the hosted destination and a connection action with no organization", async () => {
    renderInstallReview({}, {
      activeTenantId: undefined,
      tenants: [],
      providers: [{ ...mockProviders[0]!, models: ["example:cloud"], defaultModel: "example:cloud" }],
      activeModelByProviderId: { ollama: "example:cloud" },
    });
    const review = await screen.findByRole("dialog", { name: "Device review" });
    await within(review).findByRole("heading", { name: "Review install" });

    expect(within(review).getByText("No organization")).toBeVisible();
    expect(fact(review, "Model and where prompts go")).toHaveTextContent("example:cloud");
    expect(fact(review, "Model and where prompts go")).toHaveTextContent("ollama.com");
    await userEvent.click(within(fact(review, "Missing")).getByRole("button", { name: "Connect Intune" }));
    expect(await screen.findByText("Connect a Microsoft 365 tenant", { selector: "h2" })).toBeVisible();
  });
});
