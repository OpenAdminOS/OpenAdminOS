import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import Agents from "./Agents";
import { useAppState } from "../state";
import Marketplace from "./Marketplace";
import { createMockAgent, createMockAppState, makeMockBridge, mockProviders, renderRoute } from "../test/test-utils";
import { SERVICE_PARTS, type RegistryAgentSummary } from "../shared/openAdminOS";

function registryAgent(overrides: Partial<RegistryAgentSummary>): RegistryAgentSummary {
  const { installedAt: _installedAt, ...agent } = createMockAgent({ mode: "read" });
  return { ...agent, registryId: agent.slug, ...overrides } as RegistryAgentSummary;
}

const intuneOnlyTenant = {
  ...createMockAppState().tenants[0]!,
  grantedScopes: [
    "graph:User.Read.All",
    "graph:GroupMember.Read.All",
    "graph:Organization.Read.All",
    "graph:DeviceManagementManagedDevices.Read.All",
  ],
};

describe("agents by service", () => {
  it("shows service chips in the Marketplace agent catalog", async () => {
    const state = createMockAppState({
      registryAgents: [
        registryAgent({ id: "devices", slug: "devices", name: "Inactive devices", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] }),
        registryAgent({ id: "score", slug: "score", name: "Secure score prioritizer", scopes: ["SecurityEvents.Read.All"], services: ["defender"] }),
        // No declaration: derived from the scopes.
        registryAgent({ id: "guests", slug: "guests", name: "Stale guests", scopes: ["User.Read.All", "AuditLog.Read.All"] }),
      ],
    });
    renderRoute(<Marketplace />, {
      path: "/marketplace",
      route: "/marketplace?kind=agents",
      bridge: makeMockBridge({}, state),
    });

    const catalog = await screen.findByLabelText("Agent catalog");
    expect(within(catalog).getByText("Defender connected")).toBeInTheDocument();
    expect(within(catalog).getByText("Entra connected")).toBeInTheDocument();
    expect(within(catalog).getByText("Inactive devices")).toBeInTheDocument();
  });

  it("filters installed agents by service", async () => {
    const user = userEvent.setup();
    const state = createMockAppState({
      installedAgents: [
        createMockAgent({ id: "devices", slug: "devices", name: "Inactive devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] }),
        createMockAgent({ id: "score", slug: "score", name: "Secure score prioritizer", mode: "read", scopes: ["SecurityEvents.Read.All"], services: ["defender"] }),
        // No declaration: derived from the scopes.
        createMockAgent({ id: "guests", slug: "guests", name: "Stale guests", mode: "read", scopes: ["User.Read.All", "AuditLog.Read.All"] }),
      ],
    });
    renderRoute(<Agents />, {
      path: "/agents",
      route: "/agents",
      bridge: makeMockBridge({}, state),
    });

    const list = await screen.findByLabelText("Installed agents");
    expect(within(list).getByText("Needs Defender")).toBeInTheDocument();
    expect(within(list).getByText("Needs Entra")).toBeInTheDocument();
    // Need chips carry Microsoft's icon for the service, dashed while it is missing (step 4).
    const chip = within(list).getByText("Needs Defender").closest(".need-chip") ?? within(list).getByText("Needs Defender").parentElement!;
    expect(chip.querySelector('.svc-mark[data-service="defender"] [data-kind="logo"] img')).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Filter" }));
    expect(screen.getByRole("menuitemradio", { name: "All services" })).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByRole("menuitemradio", { name: "Needs Defender" }));
    expect(within(list).getByText("Secure score prioritizer")).toBeInTheDocument();
    expect(within(list).queryByText("Inactive devices")).not.toBeInTheDocument();
    expect(within(list).queryByText("Stale guests")).not.toBeInTheDocument();
    expect(screen.getByText("1 of 3 installed agents")).toBeInTheDocument();
    // The selected filter is shown by its checked state, not a mark in the label.
    await user.click(screen.getByRole("button", { name: "Filter" }));
    expect(screen.getByRole("menuitemradio", { name: "Needs Defender" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("menuitemradio", { name: "All services" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("menuitemcheckbox", { name: "Scheduled only" })).toHaveAttribute("aria-checked", "false");
  });

  it("names a service that is not connected on the agent detail", async () => {
    const agent = createMockAgent({
      id: "score",
      slug: "score",
      name: "Secure score prioritizer",
      mode: "read",
      scopes: ["SecurityEvents.Read.All"],
      services: ["defender"],
    });
    const state = createMockAppState({ tenants: [intuneOnlyTenant], installedAgents: [agent] });
    renderRoute(<Agents />, {
      path: "/agents/:slug",
      route: "/agents/score",
      bridge: makeMockBridge({}, state),
    });

    expect(await screen.findByText("Needs Defender, not connected.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Defender" })).toBeInTheDocument();
  });

  it("disables Start run in the run review while the service is not connected", async () => {
    const user = userEvent.setup();
    const agent = createMockAgent({
      id: "score",
      slug: "score",
      name: "Secure score prioritizer",
      mode: "read",
      scopes: ["SecurityEvents.Read.All"],
      services: ["defender"],
    });
    const state = createMockAppState({ tenants: [intuneOnlyTenant], installedAgents: [agent] });
    renderRoute(<Agents startRunOnOpen />, {
      path: "/agents/:slug/confirm",
      route: "/agents/score/confirm",
      bridge: makeMockBridge({}, state),
    });

    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    expect(blockerOf(dialog)).toHaveTextContent("Needs Defender");
    // The run review shows the provider's logo by the model and Microsoft's icon by what it reads, dashed while not connected (step 4).
    const facts = dialog.querySelector("dl[aria-label=\"What this run uses\"]")!;
    expect(facts.querySelector(`[data-provider-logo="${state.activeProviderId}"][data-kind="logo"]`)).not.toBeNull();
    const reads = facts.querySelector('.svc-mark[data-service="defender"]');
    expect(reads).toHaveAttribute("data-off", "true");
    expect(reads!.querySelector('[data-kind="logo"] img')).not.toBeNull();
    expect(within(dialog).getByRole("button", { name: "Start run" })).toBeDisabled();
    await user.click(within(dialog).getByRole("button", { name: "Connect Defender" }));
    expect(screen.getByRole("dialog", { name: "Add Defender access" })).toBeInTheDocument();
  });

  it("blocks the run review when the declared services do not cover the scopes", async () => {
    const agent = createMockAgent({
      id: "devices",
      slug: "devices",
      name: "Device and group report",
      mode: "read",
      scopes: ["Group.Read.All", "DeviceManagementManagedDevices.Read.All"],
      services: ["entra"],
    });
    const entraTenant = {
      ...createMockAppState().tenants[0]!,
      grantedScopes: ["graph:User.Read", "graph:Group.Read.All", "graph:GroupMember.Read.All"],
    };
    const state = createMockAppState({ tenants: [entraTenant], installedAgents: [agent] });
    renderRoute(<Agents startRunOnOpen />, {
      path: "/agents/:slug/confirm",
      route: "/agents/devices/confirm",
      bridge: makeMockBridge({}, state),
    });

    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    expect(blockerOf(dialog)).toHaveTextContent(
      "This agent uses DeviceManagementManagedDevices.Read.All, which its declared service Entra does not cover. It cannot run until the agent also declares Intune. Report it to the agent author.",
    );
    expect(within(dialog).getByRole("button", { name: "Start run" })).toBeDisabled();
  });

  it("says runs are blocked in Permissions when the service is not connected", async () => {
    const agent = createMockAgent({
      id: "score",
      slug: "score",
      name: "Secure score prioritizer",
      mode: "read",
      scopes: ["SecurityEvents.Read.All"],
      services: ["defender"],
    });
    const state = createMockAppState({ tenants: [intuneOnlyTenant], installedAgents: [agent] });
    renderRoute(<Agents />, {
      path: "/agents/:slug",
      route: "/agents/score",
      bridge: makeMockBridge({}, state),
    });

    expect(
      await screen.findByText(
        `Runs are blocked until Defender is connected for ${intuneOnlyTenant.displayName}. Add it in Connections.`,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/requested before the first run/)).not.toBeInTheDocument();
  });

  it("points missing service access to the run review", async () => {
    const agent = createMockAgent({
      id: "devices",
      slug: "devices",
      name: "Inactive devices",
      mode: "read",
      scopes: ["DeviceManagementManagedDevices.Read.All", "DeviceManagementConfiguration.Read.All"],
      services: ["intune"],
    });
    const state = createMockAppState({ tenants: [intuneOnlyTenant], installedAgents: [agent] });
    renderRoute(<Agents />, {
      path: "/agents/:slug",
      route: "/agents/devices",
      bridge: makeMockBridge({}, state),
    });

    expect(
      await screen.findByText(
        "Add the required service access from the run review before starting.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("Needs Intune, not connected.")).not.toBeInTheDocument();
  });

  it("says every scope is granted when nothing is missing", async () => {
    const agent = createMockAgent({
      id: "devices",
      slug: "devices",
      name: "Inactive devices",
      mode: "read",
      scopes: ["DeviceManagementManagedDevices.Read.All"],
      services: ["intune"],
    });
    const tenant = {
      ...intuneOnlyTenant,
      grantedScopes: SERVICE_PARTS.filter(part => part.service === "intune").flatMap(part => part.scopes.map(scope => `graph:${scope.name}`)),
    };
    const state = createMockAppState({ tenants: [tenant], installedAgents: [agent] });
    renderRoute(<Agents />, {
      path: "/agents/:slug",
      route: "/agents/devices",
      bridge: makeMockBridge({}, state),
    });

    expect(
      await screen.findByText(`Every scope listed here is granted for ${intuneOnlyTenant.displayName}.`),
    ).toBeInTheDocument();
  });
});

const entraNoSignIns = {
  ...createMockAppState().tenants[0]!,
  grantedScopes: [
    ...new Set(
      SERVICE_PARTS.filter((part) => part.service === "entra" && part.id !== "entra.signins").flatMap((part) =>
        part.scopes.map((scope) => `graph:${scope.name}`),
      ),
    ),
  ],
};

function noOrganizationState(installedAgents: ReturnType<typeof createMockAgent>[]) {
  const { activeTenantId: _none, ...state } = createMockAppState({ installedAgents });
  return { ...state, tenants: [] };
}

describe("agents with service needs", () => {
  it("names what is missing in the row action and runs a service-free agent anywhere", async () => {
    const state = createMockAppState({
      tenants: [entraNoSignIns],
      installedAgents: [
        createMockAgent({ id: "score", slug: "score", name: "Secure score prioritizer", mode: "read", scopes: ["SecurityEvents.Read.All"], services: ["defender"] }),
        createMockAgent({ id: "risky", slug: "risky", name: "Sign-in failures", mode: "read", scopes: ["AuditLog.Read.All"], services: ["entra"] }),
        createMockAgent({ id: "guests", slug: "guests", name: "Guest review", mode: "read", scopes: ["User.Read.All"], services: ["entra"] }),
        createMockAgent({ id: "draft", slug: "draft", name: "Script draft", mode: "read", scopes: [], services: [] }),
      ],
    });
    renderRoute(<Agents />, { path: "/agents", route: "/agents", bridge: makeMockBridge({}, state) });

    const list = await screen.findByLabelText("Installed agents");
    const row = (name: string) => within(list).getByText(name).closest(".calm-list-row") as HTMLElement;
    expect(within(row("Secure score prioritizer")).getByRole("button", { name: "Connect Defender" })).toBeInTheDocument();
    expect(within(row("Secure score prioritizer")).getByText("Needs Defender, not connected")).toBeInTheDocument();
    expect(within(row("Sign-in failures")).getByRole("button", { name: "Add sign-in logs" })).toBeInTheDocument();
    expect(within(row("Sign-in failures")).getByText("Needs Entra; Entra sign-in logs, not granted")).toBeInTheDocument();
    // Missing access is a dashed neutral chip, never amber (design round).
    const missingPart = within(row("Sign-in failures")).getByText("Sign-in logs, not granted");
    expect(missingPart).toHaveAttribute("data-state", "missing");
    const missingService = within(row("Secure score prioritizer")).getByText("Defender, not connected");
    expect(missingService.querySelector(".svc-mark")).toHaveAttribute("data-off", "true");
    expect(row("Secure score prioritizer").innerHTML).not.toContain("color-warning");
    // No shield tile and no usage boilerplate on the row.
    expect(row("Guest review").querySelector(".calm-row-icon")).toBeNull();
    expect(within(row("Guest review")).getByRole("button", { name: "Run Guest review" })).toHaveTextContent(/^Run$/);
    expect(within(row("Guest review")).queryByRole("button", { name: /Prepare changes|Dry run/ })).toBeNull();
    expect(within(row("Script draft")).getAllByText("No service needed")[0]).toHaveClass("sr-only");
    expect(within(row("Script draft")).getByRole("button", { name: "Run Script draft" })).toHaveTextContent(/^Run$/);
  });

  it("shows the missing access action for a write agent on the Agents list", async () => {
    const agent = createMockAgent({
      name: "Update device category",
      mode: "write",
      scopes: ["DeviceManagementManagedDevices.ReadWrite.All"],
      services: ["intune"],
    });
    const state = noOrganizationState([agent]);
    renderRoute(<Agents />, { path: "/agents", route: "/agents", bridge: makeMockBridge({}, state) });

    const list = await screen.findByLabelText("Installed agents");
    expect(within(list).getByRole("button", { name: "Connect Intune" })).toBeEnabled();
    expect(within(list).queryByRole("button", { name: /^(Prepare changes .+|Dry run)$/ })).toBeNull();
  });

  it.each([false, true])("opens the selected write review from the Agents row (dry run %s)", async dryRun => {
    const user = userEvent.setup();
    const bridge = makeMockBridge();
    renderRoute(
      <Routes>
        <Route path="/agents" element={<Agents />} />
        <Route path="/agents/:slug/confirm" element={<Agents startRunOnOpen />} />
      </Routes>,
      { path: "*", route: "/agents", bridge },
    );
    const [prepare, preview] = await screen.findAllByRole("button", { name: /^(Prepare changes .+|Dry run)$/ });
    expect(prepare).toHaveTextContent("Prepare changes");
    expect(prepare).toHaveAttribute("data-variant", "primary");
    expect(preview).toHaveTextContent("Dry run");
    expect(preview).toHaveAttribute("data-variant", "secondary");
    await user.click(dryRun ? preview : prepare);
    expect(await screen.findByRole("dialog", { name: dryRun ? "Review dry run" : "Review run" })).toBeVisible();
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("reviews an Agents row selection and fixes all missing parts in one dialog", async () => {
    const user = userEvent.setup();
    const requiredParts = SERVICE_PARTS.filter(part => ["entra.signins", "defender.score"].includes(part.id));
    expect(requiredParts).toHaveLength(2);
    const agent = createMockAgent({
      id: "access-check", slug: "access-check", name: "Access check", mode: "read",
      services: ["entra", "defender"],
      scopes: requiredParts.flatMap(part => part.scopes.map(scope => scope.name)),
      settings: { limit: 20 },
    });
    const state = createMockAppState({ tenants: [entraNoSignIns], installedAgents: [agent] });
    const bridge = makeMockBridge({
      addTenantAccess: vi.fn(async () => ({
        ...state,
        tenants: [{
          ...entraNoSignIns,
          grantedScopes: [...entraNoSignIns.grantedScopes, ...agent.scopes.map(scope => `graph:${scope}`)],
        }],
      })),
    }, state);
    renderRoute(
      <Routes>
        <Route path="/agents" element={<Agents />} />
        <Route path="/agents/:slug/confirm" element={<Agents startRunOnOpen />} />
      </Routes>,
      { path: "*", route: "/agents", bridge },
    );
    await user.click(await screen.findByRole("button", { name: "Connect Defender" }));
    const review = await screen.findByRole("dialog", { name: "Review run" });
    expect(within(review).getAllByRole("button").filter(button => button.getAttribute("data-variant") === "primary")).toHaveLength(1);
    expect(within(review).queryByRole("button", { name: "Add sign-in logs" })).toBeNull();
    await user.click(within(review).getByRole("button", { name: "Connect Defender" }));
    const access = await screen.findByRole("dialog", { name: /Add .* access/ });
    expect(within(access).getAllByRole("checkbox")).toHaveLength(2);
    for (const part of requiredParts) expect(within(access).getByRole("checkbox", { name: part.title })).toBeChecked();
    await user.click(within(access).getByRole("button", { name: "Continue to Microsoft" }));
    const restored = await screen.findByRole("dialog", { name: "Review run" });
    expect(restored).toHaveTextContent(agent.name);
    expect(restored).toHaveTextContent(entraNoSignIns.displayName);
    const start = within(restored).getByRole("button", { name: "Start run" });
    await waitFor(() => expect(start).toHaveFocus());
    expect(bridge.startRun).not.toHaveBeenCalled();
    await user.click(start);
    expect(bridge.startRun).toHaveBeenCalledWith(agent.slug, expect.objectContaining({ tenantId: state.activeTenantId }));
  });

  it("labels the drawer from service readiness and discards a pending run on organization change", async () => {
    const user = userEvent.setup();
    const other = { ...entraNoSignIns, id: "other-org", displayName: "Another organization" };
    const agent = createMockAgent({
      id: "audit", slug: "audit", name: "Sign-in audit", mode: "read",
      scopes: ["AuditLog.Read.All"], services: ["entra"],
    });
    const state = createMockAppState({ tenants: [intuneOnlyTenant, other], installedAgents: [agent] });
    const bridge = makeMockBridge({}, state);
    function SwitchOrganization() {
      const { setActiveTenant } = useAppState();
      return <button onClick={() => void setActiveTenant(other.id)}>Switch organization</button>;
    }
    renderRoute(<><Agents /><SwitchOrganization /></>, { path: "/agents/:slug", route: "/agents/audit", bridge });
    const drawer = await screen.findByRole("dialog", { name: agent.name });
    await user.click(within(drawer).getByRole("button", { name: "Add sign-in logs" }));
    await screen.findByRole("dialog", { name: "Review run" });
    await user.click(screen.getByRole("button", { name: "Switch organization" }));
    expect(await screen.findByText("The organization changed. Open the run review again.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Review run" })).toBeNull();
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("opens the preflight without an organization, names the services and starts nothing", async () => {
    const user = userEvent.setup();
    const devices = createMockAgent({ id: "devices", slug: "devices", name: "Inactive devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] });
    const connected = createMockAppState({ installedAgents: [devices] });
    const bridge = makeMockBridge({ connectTenant: vi.fn(async () => connected) }, noOrganizationState([devices]));
    renderRoute(
      <Routes>
        <Route path="/agents" element={<Agents />} />
        <Route path="/agents/:slug/confirm" element={<Agents startRunOnOpen />} />
      </Routes>,
      { path: "*", route: "/agents", bridge },
    );

    await user.click(await screen.findByRole("button", { name: "Connect Intune" }));
    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    // One blocker block whose fix is the only filled button (design round).
    const blocker = blockerOf(dialog);
    expect(blocker).toHaveTextContent("Needs Intune in an active organization");
    expect(blocker).toHaveTextContent("No organization is active, so this agent has nothing to read.");
    expect(blocker.querySelector(".svc-mark")).toHaveAttribute("data-off", "true");
    expect(within(dialog).getByText("None active")).toBeInTheDocument();
    const start = within(dialog).getByRole("button", { name: "Start run" });
    expect(start).toBeDisabled();
    expect(start).toHaveAttribute("data-variant", "secondary");
    expect(dialog.querySelectorAll('[data-variant="primary"]')).toHaveLength(1);
    expect(within(dialog).getByText("Connect Intune to start this run.")).toBeInTheDocument();
    // Facts are a plain definition list.
    expect(within(dialog).getByText("Reads").tagName).toBe("DT");
    // Connect opens setup instead of a run.
    await user.click(within(dialog).getByRole("button", { name: "Connect Intune" }));
    expect(screen.queryByRole("dialog", { name: "Review run" })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("radio", { name: "OpenAdminOS app" }));
    await user.click(await screen.findByRole("button", { name: /Approve \d+ read scopes and continue to Microsoft/ }));
    const restored = await screen.findByRole("dialog", { name: "Review run" });
    expect(within(restored).getByRole("button", { name: "Start run" })).toBeEnabled();
    expect(restored).toHaveTextContent(connected.tenants[0]!.displayName);
    expect(screen.queryByText("The organization changed. Open the run review again.")).not.toBeInTheDocument();
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("still needs an organization for an agent with services: [] and only the sign-in scope", async () => {
    const whoami = createMockAgent({ id: "whoami", slug: "whoami", name: "Who am I", mode: "read", scopes: ["User.Read"], services: [] });
    const bridge = makeMockBridge({}, noOrganizationState([whoami]));
    renderRoute(<Agents startRunOnOpen />, { path: "/agents/:slug/confirm", route: "/agents/whoami/confirm", bridge });

    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    expect(blockerOf(dialog)).toHaveTextContent("Needs Microsoft 365 in an active organization");
    expect(within(dialog).getByRole("button", { name: "Start run" })).toBeDisabled();
  });

  it("runs an agent that calls no service API with no organization", async () => {
    const user = userEvent.setup();
    const draft = createMockAgent({ id: "draft", slug: "draft", name: "Script draft", mode: "read", scopes: [], services: [] });
    const bridge = makeMockBridge({}, noOrganizationState([draft]));
    renderRoute(<Agents startRunOnOpen />, { path: "/agents/:slug/confirm", route: "/agents/draft/confirm", bridge });

    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(dialog).getByText("None needed")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Start run" })).toHaveAttribute("data-variant", "primary");
    await user.click(within(dialog).getByRole("button", { name: "Start run" }));
    await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith("draft", expect.not.objectContaining({ tenantId: expect.anything() })));
  });
});

describe("preflight without an organization (review round 1)", () => {
  it("says no service data is read and lists where the report goes", async () => {
    const draft = createMockAgent({
      id: "draft", slug: "draft", name: "Script draft", mode: "read", scopes: [], services: [],
      delivery: {
        slack: { enabled: true },
        teams: { enabled: true },
        discord: { enabled: true, includeManualRuns: false },
      },
    });
    const bridge = makeMockBridge({ listConnectors: vi.fn(async () => [connectorSummary("slack", "connected", { defaultChannel: "C1" })]) }, noOrganizationState([draft]));
    renderRoute(<Agents startRunOnOpen />, { path: "/agents/:slug/confirm", route: "/agents/draft/confirm", bridge });
    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    expect(dialog).toHaveTextContent("It reads no service data.");
    await waitFor(() => expect(dialog).toHaveTextContent("Saved delivery rules can send its report to Slack."));
    expect(dialog).toHaveTextContent("Microsoft Teams is skipped: it posts with an organization's Microsoft sign-in.");
    expect(dialog).not.toHaveTextContent("cannot reach any service");
    expect(dialog).not.toHaveTextContent("Discord");
  });

  it("says when no delivery rule sends the report", async () => {
    const draft = createMockAgent({ id: "draft", slug: "draft", name: "Script draft", mode: "read", scopes: [], services: [] });
    renderRoute(<Agents startRunOnOpen />, { path: "/agents/:slug/confirm", route: "/agents/draft/confirm", bridge: makeMockBridge({}, noOrganizationState([draft])) });
    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    await waitFor(() => expect(dialog).toHaveTextContent("No saved delivery rule sends its report."));
  });

  it("uses no-organization wording for a hosted provider", async () => {
    const draft = createMockAgent({ id: "draft", slug: "draft", name: "Script draft", mode: "read", scopes: [], services: [] });
    const state = { ...noOrganizationState([draft]), activeProviderId: "openai" as const };
    renderRoute(<Agents startRunOnOpen />, { path: "/agents/:slug/confirm", route: "/agents/draft/confirm", bridge: makeMockBridge({}, state) });
    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    expect(dialog).toHaveTextContent("Prompts leave this device through Codex; location set by your account, with agent context. No organization is active, so no tenant data is included.");
    expect(dialog).toHaveTextContent("Codex sends prompts to OpenAI, or to the endpoint its configuration selects.");
    expect(dialog).not.toHaveTextContent("Tenant prompts");
  });

  it("keeps the tenant wording for a hosted provider in an organization", async () => {
    const agent = createMockAgent({ id: "devices", slug: "devices", name: "Inactive devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] });
    renderRoute(<Agents startRunOnOpen />, {
      path: "/agents/:slug/confirm",
      route: "/agents/devices/confirm",
      bridge: makeMockBridge({}, createMockAppState({ activeProviderId: "openai", installedAgents: [agent] })),
    });
    expect(await screen.findByRole("dialog", { name: /Review run/ })).toHaveTextContent("Prompts and tenant data leave this device through Codex; location set by your account, with agent context.");
  });
});

it("names the Azure OpenAI API, not a local CLI, in the run review", async () => {
  const azure = { ...mockProviders.find((provider) => provider.id === "azure-openai")!, status: "available" as const, models: ["gpt-4o"], defaultModel: "gpt-4o" };
  const agent = createMockAgent({ id: "devices", slug: "devices", name: "Inactive devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] });
  renderRoute(<Agents startRunOnOpen />, {
    path: "/agents/:slug/confirm",
    route: "/agents/devices/confirm",
    bridge: makeMockBridge({}, createMockAppState({
      activeProviderId: "azure-openai",
      providers: mockProviders.map((provider) => (provider.id === "azure-openai" ? azure : provider)),
      installedAgents: [agent],
    })),
  });
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  expect(dialog).toHaveTextContent("go to Azure OpenAI · location set by your deployment type");
  expect(dialog).not.toHaveTextContent("local CLI");
});

it("gives screen readers the service needs as text, not a label on a span", async () => {
  const agent = createMockAgent({ id: "score", slug: "score", name: "Secure score prioritizer", mode: "read", scopes: ["SecurityEvents.Read.All"], services: ["defender"] });
  renderRoute(<Agents />, { path: "/agents", route: "/agents", bridge: makeMockBridge({}, createMockAppState({ tenants: [intuneOnlyTenant], installedAgents: [agent] })) });
  const text = await screen.findByText("Needs Defender, not connected");
  expect(text).toHaveClass("sr-only");
  expect(text.closest("[aria-hidden='true']")).toBeNull();
  // The row button's accessible name includes the needs.
  expect(screen.getByRole("button", { name: /Secure score prioritizer.*Needs Defender, not connected/ })).toBeInTheDocument();
  expect(document.querySelector("span[aria-label^='Needs']")).toBeNull();
});

function connectorSummary(
  id: string,
  status: "connected" | "needs-setup" | "unknown" | "error" = "connected",
  config: Record<string, unknown> = {},
) {
  return {
    descriptor: { id, name: id, version: "1.0.0", authSource: "external", scopes: [], capabilities: [], trust: {} },
    config,
    status,
  } as never;
}

it("says nothing is sent only where the host sends nothing, whatever the health status (review round 4)", async () => {
  const draft = createMockAgent({
    id: "draft", slug: "draft", name: "Script draft", mode: "read", scopes: [], services: [],
    delivery: {
      // A saved token with no global configuration and a channel on the rule: the host posts.
      slack: { enabled: true, useDefaultChannel: false, channel: "C999" },
      // A stale error status does not stop the host from sending.
      discord: { enabled: true },
      // A default recipient that was never saved: the host sends nothing.
      signal: { enabled: true, useDefaultRecipient: true },
    },
  });
  const { activeTenantId: _none, ...state } = createMockAppState({ installedAgents: [draft] });
  const bridge = makeMockBridge(
    {
      listConnectors: vi.fn(async () => [
        connectorSummary("slack", "unknown"),
        connectorSummary("discord", "error"),
        connectorSummary("signal", "connected"),
      ]),
    },
    { ...state, tenants: [] },
  );
  renderRoute(<Agents startRunOnOpen />, { path: "/agents/:slug/confirm", route: "/agents/draft/confirm", bridge });
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  await waitFor(() => expect(dialog).toHaveTextContent("Saved delivery rules can send its report to Slack and Discord."));
  expect(dialog).toHaveTextContent("Signal has no destination set, so nothing is sent there.");
  expect(dialog).not.toHaveTextContent("Slack has no destination");
});

it("returns to the resumed review after choosing its original organization", async () => {
  const user = userEvent.setup();
  const fabrikam = { ...createMockAppState().tenants[0]!, id: "tenant-2", displayName: "Fabrikam" };
  const agent = createMockAgent({ id: "devices", slug: "devices", name: "Inactive devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] });
  const state = createMockAppState({ tenants: [createMockAppState().tenants[0]!, fabrikam], installedAgents: [agent] });
  const intent = { kind: "agent-run", slug: "devices", tenantId: "tenant-2", returnTo: "/agents/devices", createdAt: new Date().toISOString() };
  const bridge = makeMockBridge({}, state);
  renderRoute(
    <Routes>
      <Route path="/start" element={<Navigate to="/agents/devices" state={{ resumePendingIntent: intent }} />} />
      <Route path="/agents/:slug" element={<Agents />} />
    </Routes>,
    { path: "*", route: "/start", bridge },
  );
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  expect(within(dialog).getByText("Fabrikam")).toBeInTheDocument();
  expect(within(dialog).queryByText("Contoso IT")).not.toBeInTheDocument();
  expect(blockerOf(dialog)).toHaveTextContent("This run is set up for Fabrikam, which is not the active organization.");
  expect(within(dialog).getByRole("button", { name: "Start run" })).toBeDisabled();
  await user.click(within(dialog).getByRole("button", { name: "Choose an organization" }));
  const chooser = await screen.findByRole("dialog", { name: "Choose an organization" });
  await user.click(within(chooser).getByRole("button", { name: "Fabrikam" }));
  const restored = await screen.findByRole("dialog", { name: "Review run" });
  expect(within(restored).getByRole("button", { name: "Start run" })).toBeEnabled();
  expect(restored).toHaveTextContent("Fabrikam");
  expect(chooser).not.toBeInTheDocument();
  expect(screen.queryByText("The organization changed. Open the run review again.")).not.toBeInTheDocument();
  expect(bridge.startRun).not.toHaveBeenCalled();
});

it("consumes the resumed intent and falls back when its original tenant is gone", async () => {
  const agent = createMockAgent({ slug: "devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] });
  const state = createMockAppState({ installedAgents: [agent] });
  const intent = { kind: "agent-run", slug: agent.slug, tenantId: "removed", createdAt: new Date().toISOString() };
  const bridge = makeMockBridge({}, state);
  function ConfirmRoute() {
    const location = useLocation();
    return <><output>{location.state === null ? "Intent cleared" : "Intent in route"}</output><Agents startRunOnOpen /></>;
  }
  renderRoute(
    <Routes>
      <Route path="/start" element={<Navigate to="/agents/devices/confirm" state={{ resumePendingIntent: intent }} />} />
      <Route path="/agents/:slug/confirm" element={<ConfirmRoute />} />
    </Routes>,
    { path: "*", route: "/start", bridge },
  );
  expect(await screen.findByText("Intent cleared")).toBeInTheDocument();
  expect(await screen.findByText("The original tenant is no longer connected. Review this run against Contoso IT.")).toBeInTheDocument();
  const review = screen.getByRole("dialog", { name: "Review run" });
  expect(within(review).getByRole("button", { name: "Start run" })).toBeEnabled();
  expect(bridge.startRun).not.toHaveBeenCalled();
});

it("starts a model fit rerun resumed from setup on the provider and model its review showed", async () => {
  const user = userEvent.setup();
  const agent = createMockAgent({ id: "devices", slug: "devices", name: "Inactive devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] });
  const state = createMockAppState({ installedAgents: [agent], activeProviderId: "ollama" });
  // Setup cleared the model when the admin picked Codex for this run.
  const intent = {
    kind: "agent-run", slug: "devices", tenantId: state.activeTenantId, providerId: "openai",
    modelFit: { reason: "context-too-small", providerId: "ollama", model: "llama3.1" },
    returnTo: "/agents/devices", createdAt: new Date().toISOString(),
  };
  const bridge = makeMockBridge({}, state);
  renderRoute(
    <Routes>
      <Route path="/start" element={<Navigate to="/agents/devices" state={{ resumePendingIntent: intent }} />} />
      <Route path="/agents/:slug" element={<Agents />} />
    </Routes>,
    { path: "*", route: "/start", bridge },
  );
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  const start = within(dialog).getByRole("button", { name: "Start run" });
  await waitFor(() => expect(start).toBeEnabled());
  await user.click(start);
  await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith("devices", expect.objectContaining({ providerId: "openai", model: "gpt-5", expectedProviderDestination: "dest-openai" })));
});

it("does not start a model fit rerun whose named model the provider no longer lists, and says so", async () => {
  const agent = createMockAgent({ id: "devices", slug: "devices", name: "Inactive devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] });
  const state = createMockAppState({ installedAgents: [agent], activeProviderId: "ollama" });
  const intent = {
    kind: "agent-run", slug: "devices", tenantId: state.activeTenantId, providerId: "openai", model: "gpt-4.1",
    modelFit: { reason: "context-too-small", providerId: "ollama", model: "llama3.1" },
    returnTo: "/agents/devices", createdAt: new Date().toISOString(),
  };
  const bridge = makeMockBridge({}, state);
  renderRoute(
    <Routes>
      <Route path="/start" element={<Navigate to="/agents/devices" state={{ resumePendingIntent: intent }} />} />
      <Route path="/agents/:slug" element={<Agents />} />
    </Routes>,
    { path: "*", route: "/start", bridge },
  );
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  // The review would otherwise show a fallback model while Start passes the named one.
  expect(await within(dialog).findByText("Codex no longer lists gpt-4.1, so this run cannot start. Choose a provider again on the run page.")).toBeInTheDocument();
  // The review names the model this run was set up with, not a fallback it would never use.
  expect(dialog).toHaveTextContent("gpt-4.1");
  expect(dialog).not.toHaveTextContent("gpt-5");
  expect(within(dialog).getByRole("button", { name: "Start run" })).toBeDisabled();
  expect(bridge.startRun).not.toHaveBeenCalled();
});

it("starts a resumed model fit rerun on a listed model when the provider's default is not listed", async () => {
  const user = userEvent.setup();
  const agent = createMockAgent({ id: "devices", slug: "devices", name: "Inactive devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] });
  // Codex's configured default is a model it does not list, and no model is pinned for it.
  const providers = mockProviders.map((provider) => (provider.id === "openai" ? { ...provider, models: ["gpt-5"], defaultModel: "gpt-from-config" } : provider));
  const state = createMockAppState({ installedAgents: [agent], activeProviderId: "ollama", providers, activeModelByProviderId: {} });
  const intent = {
    kind: "agent-run", slug: "devices", tenantId: state.activeTenantId, providerId: "openai",
    modelFit: { reason: "context-too-small", providerId: "ollama", model: "llama3.1" },
    returnTo: "/agents/devices", createdAt: new Date().toISOString(),
  };
  const bridge = makeMockBridge({}, state);
  renderRoute(
    <Routes>
      <Route path="/start" element={<Navigate to="/agents/devices" state={{ resumePendingIntent: intent }} />} />
      <Route path="/agents/:slug" element={<Agents />} />
    </Routes>,
    { path: "*", route: "/start", bridge },
  );
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  const start = within(dialog).getByRole("button", { name: "Start run" });
  await waitFor(() => expect(start).toBeEnabled());
  await user.click(start);
  await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith("devices", expect.objectContaining({ providerId: "openai", model: "gpt-5" })));
});

it("queues one run when Start is activated twice while admission is pending", async () => {
  const agent = createMockAgent({ id: "devices", slug: "devices", name: "Inactive devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] });
  const state = createMockAppState({ installedAgents: [agent], activeProviderId: "ollama" });
  const intent = {
    kind: "agent-run", slug: "devices", tenantId: state.activeTenantId, providerId: "openai", model: "gpt-5",
    modelFit: { reason: "context-too-small", providerId: "ollama", model: "llama3.1" },
    returnTo: "/agents/devices", createdAt: new Date().toISOString(),
  };
  let admit: (value: unknown) => void = () => undefined;
  const startRun = vi.fn(() => new Promise((resolve) => { admit = resolve; }));
  const bridge = makeMockBridge({ startRun: startRun as never }, state);
  renderRoute(
    <Routes>
      <Route path="/start" element={<Navigate to="/agents/devices" state={{ resumePendingIntent: intent }} />} />
      <Route path="/agents/:slug" element={<Agents />} />
    </Routes>,
    { path: "*", route: "/start", bridge },
  );
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  const start = within(dialog).getByRole("button", { name: "Start run" });
  await waitFor(() => expect(start).toBeEnabled());
  // Both activations land before React re-renders.
  act(() => {
    start.click();
    start.click();
  });
  await waitFor(() => expect(startRun).toHaveBeenCalledTimes(1));
  expect(within(dialog).getByRole("button", { name: "Start run" })).toBeDisabled();
  admit({ id: "run-1" });
  await waitFor(() => expect(startRun).toHaveBeenCalledTimes(1));
});

it("does not retry a refused model fit start from the same review", async () => {
  const user = userEvent.setup();
  const agent = createMockAgent({ id: "devices", slug: "devices", name: "Inactive devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] });
  const state = createMockAppState({ installedAgents: [agent], activeProviderId: "ollama" });
  const intent = {
    kind: "agent-run", slug: "devices", tenantId: state.activeTenantId, providerId: "openai", model: "gpt-5",
    modelFit: { reason: "context-too-small", providerId: "ollama", model: "llama3.1" },
    returnTo: "/agents/devices", createdAt: new Date().toISOString(),
  };
  let reads = 0;
  const startRun = vi.fn()
    .mockRejectedValueOnce(new Error("The provider's settings changed after this run was reviewed, so it did not start. Review it again."))
    .mockResolvedValue({ id: "run-2" });
  const bridge = makeMockBridge({ startRun, getProviderDestination: vi.fn(async () => `dest-${(reads += 1)}`) }, state);
  renderRoute(
    <Routes>
      <Route path="/start" element={<Navigate to="/agents/devices" state={{ resumePendingIntent: intent }} />} />
      <Route path="/agents/:slug" element={<Agents />} />
    </Routes>,
    { path: "*", route: "/start", bridge },
  );
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  const start = within(dialog).getByRole("button", { name: "Start run" });
  await waitFor(() => expect(start).toBeEnabled());
  await user.click(start);
  await waitFor(() => expect(startRun).toHaveBeenCalledWith("devices", expect.objectContaining({ expectedProviderDestination: "dest-1" })));
  // Where the provider is reached may have changed to a place this review does not show: no Try again.
  expect(await within(dialog).findByText("Close this review and open the run again to review where it goes now.")).toBeInTheDocument();
  expect(within(dialog).queryByRole("button", { name: "Try again" })).toBeNull();
  expect(within(dialog).getByRole("button", { name: "Start run" })).toBeDisabled();
  expect(startRun).toHaveBeenCalledTimes(1);
  expect(reads).toBe(1);
});

it("shows a blocked review when the hosted provider has no usable model", async () => {
  const agent = createMockAgent({ id: "devices", slug: "devices", name: "Inactive devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] });
  // Codex without its model cache: no listed models, though its config may still name a default.
  const providers = mockProviders.map((provider) => (provider.id === "openai" ? { ...provider, models: [], defaultModel: "gpt-5" } : provider));
  const state = createMockAppState({ installedAgents: [agent], activeProviderId: "ollama", providers });
  const intent = {
    kind: "agent-run", slug: "devices", tenantId: state.activeTenantId, providerId: "openai",
    modelFit: { reason: "context-too-small", providerId: "ollama", model: "llama3.1" },
    returnTo: "/agents/devices", createdAt: new Date().toISOString(),
  };
  const bridge = makeMockBridge({}, state);
  renderRoute(
    <Routes>
      <Route path="/start" element={<Navigate to="/agents/devices" state={{ resumePendingIntent: intent }} />} />
      <Route path="/agents/:slug" element={<Agents />} />
    </Routes>,
    { path: "*", route: "/start", bridge },
  );
  const review = await screen.findByRole("dialog", { name: "Review run" });
  expect(within(review).getByRole("button", { name: "Start run" })).toBeDisabled();
  expect(within(review).getByRole("button", { name: "Open provider settings" })).toBeInTheDocument();
  expect(bridge.startRun).not.toHaveBeenCalled();
});

it("opens only the resumed model fit review on the confirm route, not an ordinary one first", async () => {
  const agent = createMockAgent({ id: "devices", slug: "devices", name: "Inactive devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] });
  // The active provider is not ready, so an ordinary review would open setup with a provider picker.
  const providers = mockProviders.map((provider) => (provider.id === "ollama" ? { ...provider, status: "error" as const } : provider));
  const state = createMockAppState({ installedAgents: [agent], activeProviderId: "ollama", providers });
  const intent = {
    kind: "agent-run", slug: "devices", tenantId: state.activeTenantId, providerId: "openai", model: "gpt-5",
    modelFit: { reason: "context-too-small", providerId: "ollama", model: "llama3.1" },
    returnTo: "/agents/devices", createdAt: new Date().toISOString(),
  };
  const bridge = makeMockBridge({}, state);
  renderRoute(
    <Routes>
      <Route path="/start" element={<Navigate to="/agents/devices/confirm" state={{ resumePendingIntent: intent }} />} />
      <Route path="/agents/:slug/confirm" element={<Agents startRunOnOpen />} />
    </Routes>,
    { path: "*", route: "/start", bridge },
  );
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  expect(dialog).toHaveTextContent("Codex");
  expect(screen.queryByRole("heading", { name: "Pick an LLM provider" })).toBeNull();
  expect(bridge.setActiveProvider).not.toHaveBeenCalled();
});

describe("start errors inside the run review (review round 3)", () => {
  const draft = () => createMockAgent({ id: "draft", slug: "draft", name: "Script draft", mode: "read", scopes: [], services: [] });

  it("returns to the pending review after the provider starts", async () => {
    const unready = mockProviders.map((provider) => (provider.id === "ollama" ? { ...provider, status: "error" as const, detail: "Ollama isn't running. Start it with `ollama serve`." } : provider));
    const { activeTenantId: _none, ...state } = createMockAppState({ installedAgents: [draft()], providers: unready });
    const blockedState = { ...state, tenants: [] };
    const getAppState = vi.fn(async () => blockedState);
    const bridge = makeMockBridge({
      getAppState,
      refreshProviders: vi.fn(async () => {
        getAppState.mockResolvedValue({ ...blockedState, providers: mockProviders });
      }),
    }, blockedState);
    renderRoute(<Agents startRunOnOpen />, { path: "/agents/:slug/confirm", route: "/agents/draft/confirm", bridge });
    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    const notReady = blockerOf(dialog);
    expect(notReady).toHaveTextContent("Ollama isn't running. Start it with `ollama serve`.");
    expect(within(notReady).getByRole("button", { name: "Open provider settings" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Start run" })).toBeDisabled();
    const user = userEvent.setup();
    await user.click(within(notReady).getByRole("button", { name: "Open provider settings" }));
    const settings = await screen.findByRole("dialog", { name: "Provider settings" });
    await user.click(await within(settings).findByRole("button", { name: "Refresh providers" }));
    const restored = await screen.findByRole("dialog", { name: "Review run" });
    expect(restored).toHaveTextContent("Script draft");
    expect(within(restored).getByRole("button", { name: "Start run" })).toBeEnabled();
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("keeps provider settings open while switching a pinned model-fit review", async () => {
    const user = userEvent.setup();
    const providers = mockProviders.map(provider => provider.id === "ollama" ? { ...provider, status: "error" as const } : provider);
    const state = { ...noOrganizationState([draft()]), providers };
    const intent = {
      kind: "agent-run", slug: "draft", providerId: "ollama", model: "llama3.1",
      modelFit: { reason: "context-too-small", providerId: "ollama", model: "smaller-model" },
      createdAt: new Date().toISOString(),
    };
    const bridge = makeMockBridge({}, state);
    renderRoute(
      <Routes>
        <Route path="/start" element={<Navigate to="/agents/draft" state={{ resumePendingIntent: intent }} />} />
        <Route path="/agents/:slug" element={<Agents />} />
      </Routes>,
      { path: "*", route: "/start", bridge },
    );
    const review = await screen.findByRole("dialog", { name: "Review run" });
    await user.click(within(review).getByRole("button", { name: "Open provider settings" }));
    const settings = await screen.findByRole("dialog", { name: "Provider settings" });
    const provider = providers.find(candidate => candidate.id === "openai")!;
    const selectProvider = await within(settings).findByRole("radio", { name: `Set ${provider.name} active` });
    await user.click(selectProvider);
    await waitFor(() => expect(selectProvider).toBeChecked());
    expect(settings).toBeInTheDocument();
    await user.click(within(settings).getByRole("button", { name: "Return to run review" }));
    const restored = await screen.findByRole("dialog", { name: "Review run" });
    const start = within(restored).getByRole("button", { name: "Start run" });
    await waitFor(() => expect(start).toBeEnabled());
    expect(restored).toHaveTextContent(provider.models[0]!);
    expect(bridge.getProviderDestination).toHaveBeenLastCalledWith(provider.id);
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("shows a refused start inside the review with Try again", async () => {
    const user = userEvent.setup();
    const { activeTenantId: _none, ...state } = createMockAppState({ installedAgents: [draft()] });
    const startRun = vi
      .fn()
      .mockRejectedValueOnce(new Error("Ollama isn't reachable. Start it with `ollama serve`, then try again."))
      .mockResolvedValueOnce({ id: "run-2", agentSlug: "draft", status: "queued", queuedAt: "2026-11-09T00:00:00.000Z", steps: [], logs: [] });
    const bridge = makeMockBridge({ startRun }, { ...state, tenants: [] });
    renderRoute(<Agents startRunOnOpen />, { path: "/agents/:slug/confirm", route: "/agents/draft/confirm", bridge });
    const dialog = await screen.findByRole("dialog", { name: /Review run/ });
    await user.click(within(dialog).getByRole("button", { name: "Start run" }));
    const failure = await within(dialog).findByText("The run did not start.");
    const alert = failure.closest("[role='alert']") as HTMLElement;
    expect(alert).toHaveTextContent("Ollama isn't reachable. Start it with `ollama serve`, then try again.");
    expect(within(alert).getByRole("button", { name: "Open provider settings" })).toBeInTheDocument();
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(startRun).toHaveBeenCalledTimes(2));
  });
});

it("says the report destinations could not be checked when the connector list fails (Muse round 3)", async () => {
  const draft = createMockAgent({
    id: "draft", slug: "draft", name: "Script draft", mode: "read", scopes: [], services: [],
    delivery: { slack: { enabled: true } },
  });
  const { activeTenantId: _none, ...state } = createMockAppState({ installedAgents: [draft] });
  const bridge = makeMockBridge(
    { listConnectors: vi.fn(async () => { throw new Error("The connector list could not be read."); }) },
    { ...state, tenants: [] },
  );
  renderRoute(<Agents startRunOnOpen />, { path: "/agents/:slug/confirm", route: "/agents/draft/confirm", bridge });
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  await waitFor(() => expect(dialog).toHaveTextContent("Where its report goes could not be checked: saved delivery rules may still send it."));
  expect(dialog).not.toHaveTextContent("No saved delivery rule sends its report.");
  expect(dialog).not.toHaveTextContent("so nothing is sent there");
});

/** The run review's blocker: the dialog's description, not an alert (design round review, Muse S). */
function blockerOf(dialog: HTMLElement): HTMLElement {
  const id = dialog.getAttribute("aria-describedby");
  expect(id).toBeTruthy();
  return document.getElementById(id!)!;
}

it("makes the blocker the dialog's description and focuses its fix (design round review, Muse S)", async () => {
  const devices = createMockAgent({ id: "devices", slug: "devices", name: "Inactive devices", mode: "read", scopes: ["DeviceManagementManagedDevices.Read.All"], services: ["intune"] });
  renderRoute(<Agents startRunOnOpen />, { path: "/agents/:slug/confirm", route: "/agents/devices/confirm", bridge: makeMockBridge({}, noOrganizationState([devices])) });
  const dialog = await screen.findByRole("dialog", { name: /Review run/ });
  expect(dialog).toHaveAccessibleDescription(/Needs Intune in an active organization/);
  expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "Connect Intune" })).toHaveFocus());
});
