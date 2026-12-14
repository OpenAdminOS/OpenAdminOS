import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { FirstRunChatActions } from "../components/chat/ChatFirstRun";
import { MICROSOFT_STEP_COPY, MODEL_SCAN_COPY } from "../copy";
import {
  OPENADMINOS_APP_CLIENT_ID, SERVICE_PARTS, classifyGraphAccessDenied, organizationIdForTenant,
  type AppState, type FirstRunCheckpoint, type ModelScanResult, type OpenAdminOSApi, type RegistryAgentSummary, type RunRecord, type ServiceId,
} from "../shared/openAdminOS";
import { createMockAgent, createMockAppState, makeMockBridge, mockTenant, renderWithAppState } from "../test/test-utils";
import { ModelScanGate } from "./FirstRunScan";

const compliance = createMockAgent({
  id: "compliance-overview", slug: "compliance-overview", name: "Compliance overview", mode: "read",
  services: ["intune"], scopes: ["DeviceManagementManagedDevices.Read.All"],
});
const licenses = createMockAgent({
  id: "user-license-overview", slug: "user-license-overview", name: "User license overview", mode: "read",
  services: ["entra"], scopes: ["User.Read.All"],
});
const investigator = createMockAgent({
  id: "sign-in-failure-explainer", slug: "sign-in-failure-explainer", name: "Sign-in failure explainer", mode: "read",
  description: "Investigate patterns in sign-in failures.",
});
const registry: RegistryAgentSummary[] = [compliance, licenses, investigator].map(agent => ({ ...agent, registryId: agent.id }));
const grants = (services: ServiceId[]) => SERVICE_PARTS
  .filter(part => services.includes(part.service) && !part.optional)
  .flatMap(part => part.scopes.map(scope => `graph:${scope.name}`));
const run: RunRecord = {
  id: "guided-run", agentSlug: compliance.slug, status: "completed", tenantId: mockTenant.id,
  queuedAt: "2026-12-14T08:00:00Z", result: { totalDevices: 47 }, steps: [], logs: [],
};
const organizationId = organizationIdForTenant(mockTenant.id);
const reviewCheckpoint = { step: "review", organizationId, agentId: compliance.slug } as const;
const resultCheckpoint = { step: "result", organizationId, agentId: compliance.slug, runId: run.id } as const;

function fixture(services: ServiceId[], overrides: Partial<AppState> = {}, checkpoint: FirstRunCheckpoint = { step: "agent", organizationId }) {
  return createMockAppState({
    registryAgents: registry,
    installedAgents: [compliance, licenses],
    tenants: [{
      ...mockTenant,
      displayName: "Example organization",
      appRegistration: { kind: "openadminos", clientId: OPENADMINOS_APP_CLIENT_ID },
      grantedScopes: grants(services),
    }],
    firstRunCheckpoint: checkpoint,
    ...overrides,
  });
}

function harness(initialState: AppState, overrides: Partial<OpenAdminOSApi> = {}) {
  let state = initialState;
  const put = (next: AppState) => { state = next; return state; };
  const bridge = makeMockBridge({
    getAppState: vi.fn(async () => state),
    startModelScan: vi.fn(),
    installAgent: vi.fn(async () => put({ ...state, installedAgents: [compliance, licenses] })),
    saveFirstRunCheckpoint: vi.fn(async checkpoint => {
      const { firstRunCheckpoint: _previous, ...rest } = state;
      return put(checkpoint ? { ...rest, firstRunCheckpoint: checkpoint } : rest);
    }),
    ...overrides,
  }, state);
  const render = () => renderWithAppState(<ModelScanGate><FirstRunChatActions /></ModelScanGate>, { route: "/chat", bridge });
  return { bridge, render, put };
}

async function resume(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Resume first run" }));
}

describe("guided first run", () => {
  it("continues from a resumed model step to Microsoft 365 when no organization is active", async () => {
    const user = userEvent.setup();
    const state = fixture(["intune"], { activeTenantId: undefined }, { step: "model" });
    harness(state, {
      startModelScan: vi.fn(async (): Promise<ModelScanResult> => ({
        probes: [{
          providerId: "ollama", name: "Ollama", where: "local", target: "localhost:11434",
          state: "not-found", summary: "Not installed", facts: [], ready: false, models: [],
        }],
        outcome: { kind: "nothing" },
        startedAt: "2026-12-14T08:00:00.000Z", finishedAt: "2026-12-14T08:00:00.100Z",
      })),
    }).render();
    await resume(user);
    await user.click(screen.getByRole("button", { name: MODEL_SCAN_COPY.skip }));
    await user.click(await screen.findByRole("button", { name: MODEL_SCAN_COPY.continueWithoutModel }));
    expect(await screen.findByRole("heading", { name: MICROSOFT_STEP_COPY.title })).toBeVisible();
  });

  it("resumes Microsoft 365 and offers the first agent as the primary action", async () => {
    const user = userEvent.setup();
    harness(fixture(["intune"], {}, { step: "microsoft" })).render();
    await resume(user);
    expect(screen.getByText("Your first agent may ask for one more read permission later.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Open Chat" })).toHaveAttribute("data-variant", "secondary");
    expect(screen.getByRole("button", { name: "Wrong organization?" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Choose a first agent" }));
    expect(screen.getByRole("heading", { name: "Run a first agent" })).toHaveFocus();
  });

  it.each([
    [["intune", "entra"] as ServiceId[], "Compliance overview"],
    [["entra"] as ServiceId[], "User license overview"],
  ])("selects the report for the connected services %s", async (services, name) => {
    const user = userEvent.setup();
    harness(fixture(services)).render();
    await resume(user);
    expect(screen.getByRole("radio", { name: new RegExp(name) })).toBeChecked();
    const steps = screen.getByRole("list", { name: "Setup steps" });
    expect(within(steps).getByText("First agent").closest("li")).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("heading", { name: "Run a first agent" })).toHaveFocus();
    expect(screen.getByText("Example organization")).toBeVisible();
  });

  it("shows Resume only in the checkpoint's organization", async () => {
    const original = fixture(["intune"], {}, reviewCheckpoint);
    const otherTenant = { ...mockTenant, id: "another-tenant" };
    const switched = { ...original, tenants: [...original.tenants, otherTenant], activeTenantId: otherTenant.id };
    const { render, put } = harness(switched);
    const first = render();
    expect(await screen.findByRole("button", { name: "Browse agents" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Resume first run" })).not.toBeInTheDocument();
    first.unmount();
    put({ ...switched, activeTenantId: mockTenant.id });
    render();
    expect(await screen.findByRole("button", { name: "Resume first run" })).toBeVisible();
  });

  it("does not restore a result from another tenant", async () => {
    const user = userEvent.setup();
    const state = fixture(["intune"], { runs: [{ ...run, tenantId: "another-tenant" }] }, resultCheckpoint);
    harness(state).render();
    await resume(user);
    expect(screen.queryByRole("heading", { name: "First run result" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review run again" })).toBeEnabled();
  });

  it("selects an available report when the saved report leaves the registry", async () => {
    const user = userEvent.setup();
    const checkpoint = { step: "agent", organizationId, agentId: compliance.slug } as const;
    const state = fixture(["intune", "entra"], {
      registryAgents: registry.filter(item => item.slug !== compliance.slug),
    }, checkpoint);
    harness(state).render();
    await resume(user);
    expect(screen.getByRole("radio", { name: /Compliance overview/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /User license overview/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Install and review" })).toBeEnabled();
  });

  it("installs and reviews without starting or showing a permission step when access is granted", async () => {
    const user = userEvent.setup();
    const { bridge, render } = harness(fixture(["intune"], { installedAgents: [] }));
    render();
    await resume(user);
    await user.click(screen.getByRole("button", { name: "Install and review" }));
    const dialog = await screen.findByRole("dialog", { name: "Review run" });
    expect(bridge.installAgent).toHaveBeenCalledWith(compliance.id);
    expect(bridge.startRun).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("button", { name: "Start run" })).toBeEnabled();
    expect(screen.queryByRole("dialog", { name: "Permissions" })).not.toBeInTheDocument();
  });

  it("saves the review checkpoint, restores it after remount, and dismisses it in Chat", async () => {
    const user = userEvent.setup();
    const { bridge, render } = harness(fixture(["intune"], {}, reviewCheckpoint));
    const first = render();
    await resume(user);
    const dialog = await screen.findByRole("dialog", { name: "Review run" });
    await user.click(within(dialog).getByRole("button", { name: "Finish later" }));
    expect(bridge.saveFirstRunCheckpoint).toHaveBeenCalledWith(reviewCheckpoint);
    expect(await screen.findByRole("button", { name: "Browse agents" })).toBeInTheDocument();
    first.unmount();
    render();
    expect(await screen.findByRole("button", { name: "Resume first run" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Resume first run" })).not.toBeInTheDocument());
    expect(bridge.saveFirstRunCheckpoint).toHaveBeenLastCalledWith(null);
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("retries the registry and shows explicitly when the report is unavailable", async () => {
    const user = userEvent.setup();
    const state = fixture(["intune"], { registryRefreshError: "offline" });
    const current = harness(state, {
      refreshRegistry: vi.fn(async () => {
        current.put({ ...state, registryRefreshError: null, registryAgents: [] });
        return { error: null, fromCache: false, cachedAt: null };
      }),
    });
    current.render();
    await resume(user);
    expect(screen.getByRole("status")).toHaveTextContent("registry is unreachable");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    const report = (await screen.findByText("Compliance overview")).closest("label")!;
    expect(within(report).getByText("This report is unavailable in the agent registry.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Install and review" })).not.toBeInTheDocument();
  });

  it("shows required scopes and bundled consent, retains the denial, then returns to review", async () => {
    const user = userEvent.setup();
    const full = fixture(["intune"], {}, reviewCheckpoint);
    const part = SERVICE_PARTS.find(part => part.service === "intune" &&
      part.scopes.some(scope => scope.name === compliance.scopes[0]))!;
    const denied = {
      ...full,
      tenants: full.tenants.map(tenant => ({
        ...tenant,
        grantedScopes: tenant.grantedScopes?.filter(scope => !part.scopes.some(entry => scope === `graph:${entry.name}`)),
      })),
    };
    const addTenantAccess = vi.fn()
      .mockRejectedValueOnce(new Error("access_denied"))
      .mockResolvedValue(full);
    const { bridge, render } = harness(denied, { addTenantAccess });
    render();
    await resume(user);
    const review = await screen.findByRole("dialog", { name: "Review run" });
    expect(within(review).getByRole("button", { name: "Start run" })).toBeDisabled();
    const fix = within(review).getAllByRole("button").find(button => /^Add |^Connect /.test(button.textContent ?? ""))!;
    await user.click(fix);
    const permissions = await screen.findByRole("dialog", { name: "Permissions" });
    expect(within(permissions).getByText("Required by this agent")).toBeInTheDocument();
    for (const scope of part.scopes) expect(within(permissions).getAllByText(scope.name).length).toBeGreaterThan(0);
    await user.click(within(permissions).getByRole("button", { name: "Continue to Microsoft" }));
    expect(await within(permissions).findByText(`Microsoft did not grant ${compliance.scopes[0]}. Nothing was changed.`)).toBeInTheDocument();
    await user.click(within(permissions).getByRole("button", { name: "Continue to Microsoft" }));
    expect(await screen.findByRole("button", { name: "Start run" })).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("Required permissions are granted.");
    expect(addTenantAccess).toHaveBeenCalledWith(mockTenant.id, expect.arrayContaining([part.id]));
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("requires a hosted send confirmation after Start run and presents the completed report", async () => {
    const user = userEvent.setup();
    const state = fixture(["intune"], { activeProviderId: "openai" }, reviewCheckpoint);
    const current = harness(state, {
      startRun: vi.fn(async () => {
        current.put({ ...state, runs: [run] });
        return run;
      }),
    });
    current.render();
    await resume(user);
    await user.click(await screen.findByRole("button", { name: "Start run" }));
    const confirm = screen.getByRole("dialog", { name: "Confirm hosted send" });
    expect(within(confirm).getByText(/location set by your account/i)).toBeVisible();
    expect(current.bridge.startRun).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("button", { name: "Send and start run" }));
    expect(await screen.findByText("First run finished. Compliance overview read 47 devices from Example organization.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "First run result" })).toHaveFocus();
    for (const name of ["Open Chat", "Schedule this agent", "Sign-in failure explainer"]) {
      expect(screen.getByRole("button", { name })).toBeEnabled();
    }
  });

  it("clears the old checkpoint when a completed run exits before refresh and the result save fails", async () => {
    const user = userEvent.setup();
    const state = fixture(["intune"], {}, reviewCheckpoint);
    const cleared = { ...state, firstRunCheckpoint: undefined };
    const saveFirstRunCheckpoint = vi.fn()
      .mockRejectedValueOnce(new Error("Could not save result checkpoint."))
      .mockResolvedValueOnce(cleared);
    const { render } = harness(state, {
      startRun: vi.fn(async () => run),
      saveFirstRunCheckpoint,
    });
    render();
    await resume(user);
    await user.click(await screen.findByRole("button", { name: "Start run" }));
    expect(await screen.findByRole("heading", { name: "First run result" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Finish later" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open Chat" }));
    expect(await screen.findByRole("button", { name: "Browse agents" })).toBeVisible();
    expect(saveFirstRunCheckpoint.mock.calls).toEqual([[resultCheckpoint], [null]]);
    expect(screen.queryByRole("button", { name: "Resume first run" })).not.toBeInTheDocument();
  });

  it("keeps a refused start in review with a retry", async () => {
    const user = userEvent.setup();
    harness(fixture(["intune"], {}, reviewCheckpoint), {
      startRun: vi.fn(async () => { throw new Error("The model stopped responding."); }),
    }).render();
    await resume(user);
    await user.click(await screen.findByRole("button", { name: "Start run" }));
    expect(await screen.findByText("The run did not start.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });

  it.each([
    [{ failureReason: { code: "context-too-small", promptTokens: 25, answerTokens: 25, neededTokens: 50, limitTokens: 40 } }, "Choose a model"],
    [{ accessDenial: classifyGraphAccessDenied({ grantedScopes: compliance.scopes, requiredScopes: compliance.scopes }) }, "Open Connections"],
    [{ error: "Graph request failed: 429 too many requests" }, "Review run again"],
  ] as const)("shows the recovery action for a failed result", async (failure, action) => {
    const user = userEvent.setup();
    harness(fixture(["intune"], { runs: [{ ...run, status: "failed", ...failure }] }, resultCheckpoint)).render();
    await resume(user);
    expect(screen.getByRole("button", { name: action })).toBeEnabled();
    expect(screen.getByRole("status")).not.toBeEmptyDOMElement();
  });
});
