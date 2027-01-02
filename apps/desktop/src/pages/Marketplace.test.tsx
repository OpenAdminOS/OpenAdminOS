import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { McpServerSummary, RegistryAgentSummary } from "../shared/openAdminOS";
import { OFFICIAL_REGISTRY_SOURCE } from "../shared/registry-source";
import {
  createMockAgent,
  createMockAppState,
  createMockMcpServers,
  makeMockBridge,
  mockTenant,
  renderRoute,
} from "../test/test-utils";
import Marketplace from "./Marketplace";

function registryAgent(overrides: Partial<RegistryAgentSummary> = {}): RegistryAgentSummary {
  const agent = createMockAgent({
    id: "find-inactive-devices",
    slug: "find-inactive-devices",
    name: "Find inactive devices",
    description: "Lists devices that have not checked in.",
    mode: "read",
    scopes: ["DeviceManagementManagedDevices.Read.All"],
  });
  const { installedAt: _installedAt, ...contract } = agent;
  return { ...contract, registryId: agent.slug, ...overrides } as RegistryAgentSummary;
}

const agents = [
  registryAgent(),
  registryAgent({ id: "ca-gap", slug: "ca-gap", registryId: "ca-gap", name: "Conditional Access gaps", description: "Finds users outside MFA policies.", requiresEntraTier: "p2" }),
];

const windows: Extract<McpServerSummary, { kind: "local" }> = {
  id: "windows", name: "Windows MCP", kind: "local", platform: "win32",
  publisher: "OpenAdminOS", pitch: "Portal control from this device", description: "Use managed portals.", useFor: "Use approved portals.",
  availableOnThisDevice: true, blockedByIt: false, installed: false, enabled: false, tools: [],
  readOnly: false, auth: "portal-sign-in", surfaces: { portal: "available", desktop: "available" }, desktopMode: "write",
  portals: [{ id: "intune", name: "Intune" }], confirmationRules: ["Allow each session."],
  dataDestination: "Page text follows the selected model.",
};

function expectDesktopDisclosure(dialog: ReturnType<typeof within>) {
  expect(dialog.getByText("Portal and desktop control")).toBeInTheDocument();
  expect(dialog.getByText("Use a managed browser in approved Microsoft admin portals, and apps on this device after you allow each one.")).toBeInTheDocument();
  expect(dialog.getByText(`${windows.dataDestination} Window text from allowed apps stays on this device with a local model. With a hosted model it goes to that provider after redaction.`)).toBeInTheDocument();
  expect(dialog.getByText("Allow each app before Chat controls it.")).toBeInTheDocument();
  expect(dialog.getByText("Confirm every click, typed text, key press and app launch on this device. Installers and destructive names need a typed phrase.")).toBeInTheDocument();
}

function render(route = "/marketplace", overrides: Parameters<typeof createMockAppState>[0] = {}, bridgeOverrides = {}) {
  const bridge = makeMockBridge(bridgeOverrides, createMockAppState({
    registryAgents: agents,
    installedAgents: [],
    mcpServers: createMockMcpServers(),
    tenants: [{ ...mockTenant, entraTier: "p1" }],
    ...overrides,
  }));
  renderRoute(<Marketplace />, { path: "/marketplace", route, bridge });
  return bridge;
}

describe("Marketplace", () => {
  it("names each Marketplace Install button after its agent", async () => {
    render("/marketplace?kind=agents");
    for (const agent of agents) {
      expect(await screen.findByRole("button", { name: `Install ${agent.name}` })).toHaveTextContent(/^Install$/);
    }
  });

  it("lists both platform tools and requires acknowledgement to install the matching one", async () => {
    const macos: typeof windows = { ...windows, id: "macos", name: "macOS MCP", platform: "darwin", availableOnThisDevice: false,
      surfaces: { portal: "available", desktop: "not in this build" }, desktopMode: undefined };
    const installMcpServer = vi.fn(async () => [windows, macos]);
    const user = userEvent.setup();
    render("/marketplace?kind=mcp", { mcpServers: [windows, macos] }, { installMcpServer });
    expect(await screen.findByText("Windows MCP")).toBeInTheDocument();
    expect(screen.getByText("macOS MCP")).toBeInTheDocument();
    expect(screen.getByText("Runs on macOS")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Install macOS MCP" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Windows MCP, MCP tool by OpenAdminOS" }));
    const details = within(screen.getByRole("dialog", { name: "Windows MCP details" }));
    expect(within(details.getByText("Desktop").closest("div")!).getByRole("definition")).toHaveTextContent("Available");
    expectDesktopDisclosure(details);
    await user.click(details.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Install Windows MCP" }));
    const dialog = within(screen.getByRole("dialog"));
    expectDesktopDisclosure(dialog);
    expect(dialog.getAllByText("Available")).toHaveLength(2);
    expect(dialog.getByText("Desktop mode")).toBeInTheDocument();
    expect(dialog.getByText("Write")).toBeInTheDocument();
    expect(dialog.getByText("Intune")).toBeInTheDocument();
    const install = dialog.getByRole("button", { name: "Install" });
    expect(install).toBeDisabled();
    expect(installMcpServer).not.toHaveBeenCalled();
    await user.click(dialog.getByRole("checkbox", { name: /apps on this device after I allow each session, and that each desktop action waits for my confirmation/ }));
    await user.click(install);
    expect(installMcpServer).toHaveBeenCalledExactlyOnceWith("windows", true);
  });

  it("shows macOS desktop details, mode and the minimum version note", async () => {
    const reason = "macOS MCP desktop control needs macOS 14 or later.";
    const macos: typeof windows = {
      ...windows, id: "macos", name: "macOS MCP", platform: "darwin",
      desktopMode: "read", desktopUnavailableReason: reason,
    };
    const windowsOnMac: typeof windows = {
      ...windows, availableOnThisDevice: false, surfaces: { portal: "available", desktop: "not in this build" },
    };
    render("/marketplace?kind=mcp", { mcpServers: [macos, windowsOnMac] });
    expect(await screen.findByText("Runs on Windows")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "macOS MCP, MCP tool by OpenAdminOS" }));
    const details = within(screen.getByRole("dialog", { name: "macOS MCP details" }));
    expect(within(details.getByText("Desktop").closest("div")!).getByRole("definition")).toHaveTextContent("Available");
    expect(details.getByText("Read only")).toBeInTheDocument();
    expect(details.getByText(reason)).toBeInTheDocument();
    expect(details.getByText("Allow each app before Chat controls it.")).toBeInTheDocument();
    expect(details.getByText("Approve each window capture before it goes to a hosted model.")).toBeInTheDocument();
  });

  it.each([
    { ...windows, desktopUnavailableReason: "Desktop control is pending verification. Check for an update." },
    { ...windows, desktopMode: "off" as const },
    { ...windows, availableOnThisDevice: false },
    { ...windows, id: "macos", name: "macOS MCP", platform: "darwin" as const,
      surfaces: { portal: "available", desktop: "not in this build" } as const, desktopMode: undefined },
  ])("shows portal-only details for $name when desktop control is unavailable", async (server) => {
    const user = userEvent.setup();
    render("/marketplace?kind=mcp", { mcpServers: [server] });
    await user.click(await screen.findByRole("button", { name: `${server.name}, MCP tool by OpenAdminOS` }));
    const dialog = within(screen.getByRole("dialog", { name: `${server.name} details` }));
    expect(dialog.getByText("Portal control")).toBeInTheDocument();
    expect(dialog.getByText(server.description)).toBeInTheDocument();
    expect(dialog.getByText(server.dataDestination)).toBeInTheDocument();
    expect(dialog.queryByText("Allow each app before Chat controls it.")).toBeNull();
    if ("desktopUnavailableReason" in server && server.desktopUnavailableReason) {
      expect(dialog.getByText(server.desktopUnavailableReason)).toBeInTheDocument();
    }
  });

  it("lists the MCP servers and registry agents without prices or commerce", async () => {
    render();
    expect(await screen.findByRole("heading", { name: "Marketplace", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Spotlight" })).toBeInTheDocument();
    const kinds = screen.getByRole("group", { name: "Listing kind" });
    expect(within(kinds).getByRole("button", { name: "Discover" })).toHaveAttribute("aria-pressed", "true");
    expect(within(kinds).getByRole("button", { name: /Agents/ })).toHaveTextContent("2");
    expect(within(kinds).getByRole("button", { name: /MCP tools/ })).toHaveTextContent("6");

    const mcp = screen.getByRole("region", { name: "MCP tools" });
    for (const [name, host] of [["Microsoft Learn", "learn.microsoft.com"], ["KQL Search", "www.kqlsearch.com"], ["IntuneAutomation", "www.intuneautomation.com"],
      ["Microsoft Release Communications", "www.microsoft.com"], ["WindowsForum", "mcp.windowsforum.com"], ["endoflife.ai", "mcp.endoflife.ai"]]) {
      const card = within(mcp).getByRole("button", { name: new RegExp(`^${name}, MCP tool`) });
      expect(card).toHaveTextContent(`Sends tool queries to ${host}`);
      expect(card).toHaveTextContent("No sign-in needed");
    }

    const catalog = await screen.findByLabelText("Agent catalog");
    expect(within(catalog).getByText("Find inactive devices")).toBeInTheDocument();
    expect(within(catalog).getByText(/License required/)).toBeInTheDocument();
    expect(screen.getByText("2 of 2 agents")).toBeInTheDocument();

    expect(document.body.textContent).not.toMatch(/EUR|USD|\$\d|trial|Buy licence|per month|checkout|\bFree\b/i);
  });

  it("shows Agents before MCP tools in Discover", async () => {
    render();
    const agentsShelf = await screen.findByRole("region", { name: "Agents" });
    const mcpShelf = screen.getByRole("region", { name: "MCP tools" });
    expect(agentsShelf.compareDocumentPosition(mcpShelf) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([true, false])("shows service needs and mode with an active organization: %s", async (active) => {
    const mixed = registryAgent({
      name: "Device access review",
      mode: "write",
      services: ["intune", "entra"],
      scopes: ["DeviceManagementManagedDevices.Read.All", "User.Read.All"],
    });
    render("/marketplace", {
      registryAgents: [mixed, agents[1]!],
      tenants: active ? [{ ...mockTenant, grantedScopes: [
        "DeviceManagementApps.Read.All",
      ] }] : [],
      activeTenantId: active ? mockTenant.id : undefined,
    });
    const listing = await screen.findByRole("button", { name: /^Device access review/ });
    expect(within(listing).getByText(active ? "Intune connected" : "Needs Intune")).toHaveAttribute("data-state", active ? "ok" : "missing");
    const missingPart = "Devices and configuration, not granted";
    if (active) {
      expect(within(listing).getByText(missingPart)).toHaveAttribute("data-state", "missing");
    } else {
      expect(within(listing).queryByText(missingPart)).not.toBeInTheDocument();
    }
    expect(within(listing).getByText("Needs Entra")).toHaveAttribute("data-state", "missing");
    expect(within(listing).getByText("Makes changes")).toBeInTheDocument();
    expect(within(screen.getByRole("button", { name: /^Conditional Access gaps/ })).getByText("Read-only")).toBeInTheDocument();
  });

  it("puts the listing controls first and opens the featured rail on demand", async () => {
    const user = userEvent.setup();
    render();
    const kinds = await screen.findByRole("group", { name: "Listing kind" });
    const spotlight = screen.getByRole("region", { name: "Spotlight" });
    expect(kinds.compareDocumentPosition(spotlight) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const toggle = within(spotlight).getByRole("button", { name: /^Spotlight/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(within(spotlight).queryByRole("article")).toBeNull();
    toggle.focus();
    await user.keyboard("{Enter}");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(within(spotlight).getByRole("button", { name: "Details" })).toBeVisible();
    await user.keyboard(" ");
    expect(within(spotlight).queryByRole("article")).toBeNull();
  });

  it("does not report zero matches when a connection is the only result", async () => {
    const user = userEvent.setup();
    render();
    await user.type(await screen.findByRole("searchbox", { name: "Search the Marketplace" }), "sophos");
    expect(screen.getByRole("button", { name: /Sophos Central/ })).toBeVisible();
    expect(screen.queryByText(/No listings match/)).toBeNull();
    await user.click(within(screen.getByRole("group", { name: "Listing kind" })).getByRole("button", { name: /Agents/ }));
    expect(screen.getByText(/No listings match/)).toBeVisible();
  });

  it("filters listings by search and switches kinds through the URL", async () => {
    const user = userEvent.setup();
    render();
    await user.type(await screen.findByRole("searchbox", { name: "Search the Marketplace" }), "kql");
    expect(screen.getByRole("heading", { name: 'Results for "kql"' })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^KQL Search, MCP tool/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Microsoft Learn, MCP tool/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Agents" })).not.toBeInTheDocument();

    await user.clear(screen.getByRole("searchbox", { name: "Search the Marketplace" }));
    const kinds = screen.getByRole("group", { name: "Listing kind" });
    await user.click(within(kinds).getByRole("button", { name: /Agents/ }));
    expect(within(kinds).getByRole("button", { name: /Agents/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("region", { name: "MCP tools" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Spotlight" })).not.toBeInTheDocument();
  });

  it("finds both Intune RBAC agents when searching for rbac", async () => {
    const user = userEvent.setup();
    const rbacAgents = [
      registryAgent({ id: "intune-rbac-auditor", slug: "intune-rbac-auditor", registryId: "intune-rbac-auditor", name: "Intune RBAC & Blast-Radius Auditor" }),
      registryAgent({ id: "intune-rbac-hardener", slug: "intune-rbac-hardener", registryId: "intune-rbac-hardener", name: "Intune RBAC Hardener", mode: "write" }),
    ];
    render("/marketplace", { registryAgents: [...agents, ...rbacAgents] });
    await user.type(await screen.findByRole("searchbox", { name: "Search the Marketplace" }), "rbac");

    const catalog = within(screen.getByLabelText("Agent catalog"));
    for (const agent of rbacAgents) expect(catalog.getByText(agent.name)).toBeInTheDocument();
    expect(catalog.queryByText("Find inactive devices")).not.toBeInTheDocument();
  });

  it("shows a refresh warning with the formatted source, error and privacy link", async () => {
    render("/marketplace?kind=agents", {
      registrySource: "https://registry.example/demo/agents/",
      registryRefreshError: "HTTP 404",
    });

    const shelf = await screen.findByRole("region", { name: "Agents" });
    const note = within(shelf).getByRole("note");
    expect(note).toHaveTextContent("The agent catalog could not be refreshed from registry.example/demo/agents. This list may be out of date. HTTP 404");
    expect(within(note).getByRole("link", { name: "Change source" })).toHaveAttribute("href", "/settings/privacy");
  });

  it("shows a custom registry note with a privacy link when refresh succeeds", async () => {
    render("/marketplace?kind=agents", { registrySource: "https://registry.example/demo/agents/" });

    const shelf = await screen.findByRole("region", { name: "Agents" });
    const note = within(shelf).getByRole("note");
    expect(note).toHaveTextContent("Agents come from a custom registry: registry.example/demo/agents.");
    expect(within(note).getByRole("link", { name: "Change source" })).toHaveAttribute("href", "/settings/privacy");
  });

  it("shows no registry note for the official source when refresh succeeds", async () => {
    render("/marketplace?kind=agents", { registrySource: OFFICIAL_REGISTRY_SOURCE });

    const shelf = await screen.findByRole("region", { name: "Agents" });
    expect(within(shelf).queryByRole("note")).not.toBeInTheDocument();
  });

  it("installs an MCP server after an authentication step that names the host", async () => {
    const user = userEvent.setup();
    const bridge = render();
    await user.click(await screen.findByRole("button", { name: /^Microsoft Learn, MCP tool/ }));
    const dialog = await screen.findByRole("dialog", { name: "Microsoft Learn details" });
    expect(within(dialog).getByText("Where queries go")).toBeInTheDocument();
    expect(within(dialog).getAllByText("No sign-in needed").length).toBeGreaterThan(0);

    await user.click(within(dialog).getByRole("button", { name: "Install" }));
    expect(within(dialog).getByText("Authentication")).toBeInTheDocument();
    expect(within(dialog).getByText(/No sign-in needed\. This server is public/)).toBeInTheDocument();
    expect(within(dialog).getByText("No sign-in needed · queries go to learn.microsoft.com")).toBeInTheDocument();
    const install = within(dialog).getByRole("button", { name: "Install" });
    expect(install).toBeDisabled();

    expect(within(dialog).getByText(/Each query is written from your current question only, never from Graph or cache data\./)).toBeInTheDocument();
    expect(within(dialog).getByText(/^Words from your question can be sent to learn\.microsoft\.com\. A filter blocks known tenant names, IDs, email addresses and IP addresses, but cannot guarantee it catches every private detail\./)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("checkbox", { name: "I understand that words from my question can be sent to learn.microsoft.com." }));
    await user.click(install);
    await waitFor(() => expect(bridge.installMcpServer).toHaveBeenCalledWith("microsoft-learn"));
    expect(bridge.installMcpServer).toHaveBeenCalledTimes(1);
    expect(await within(dialog).findByRole("status")).toHaveTextContent("Installed Microsoft Learn. Its tools are available to Chat.");
    expect(within(dialog).getByRole("switch", { name: /Available in Chat/ })).toHaveAttribute("aria-checked", "true");
    expect(within(dialog).getByText("search")).toBeInTheDocument();
  });

  it.each([
    {
      id: "release-communications", name: "Microsoft Release Communications", publisher: "Microsoft", host: "www.microsoft.com",
      operator: "Microsoft runs this server at www.microsoft.com.", policy: ["Microsoft API Terms of Use", "https://learn.microsoft.com/en-us/legal/microsoft-apis/terms-of-use"],
      tools: ["get_recent_m365_roadmaps", "get_m365_roadmap_by_id", "get_recent_azure_updates", "get_azure_update_by_id"], note: undefined,
    },
    {
      id: "windowsforum", name: "WindowsForum", publisher: "WindowsForum.com", host: "mcp.windowsforum.com",
      operator: "Fara Technologies LLC runs WindowsForum.com, an independent community, as the server itself states. It is not affiliated with Microsoft.",
      policy: ["WindowsForum.com privacy policy", "https://windowsforum.com/help/privacy-policy/"], tools: ["search_kb", "get_kb_article"],
      note: "Results come through a community server and are community text. Treat them as third-party reference that can be wrong or out of date.",
    },
    {
      id: "endoflife-ai", name: "endoflife.ai", publisher: "EndofLife AI Inc.", host: "mcp.endoflife.ai",
      operator: "EndofLife AI Inc., an Alberta (Canada) corporation, runs endoflife.ai, as its privacy policy and terms state.",
      policy: ["endoflife.ai privacy policy", "https://endoflife.ai/privacy"],
      tools: ["check_eol", "get_risk_score", "list_products", "get_product_lifecycle", "get_kev_exposure", "get_upcoming_eol", "get_edge_device_status", "get_upgrade_path"],
      note: "Its terms cover using the data for your own IT estate. Reporting on other organisations needs a data licence from the operator.",
    },
  ])("shows the $name card and an install review with its operator, host, policy page and offered tools", async (server) => {
    const user = userEvent.setup();
    const bridge = render("/marketplace?kind=mcp");
    const card = await screen.findByRole("button", { name: new RegExp(`^${server.name.replace(".", "\\.")}, MCP tool by ${server.publisher.replace(".", "\\.")}`) });
    expect(card).toHaveTextContent(`Sends tool queries to ${server.host}`);
    expect(card).toHaveTextContent(`Tool calls run at ${server.publisher}`);
    await user.click(card);
    const dialog = await screen.findByRole("dialog", { name: `${server.name} details` });
    expect(within(dialog).getByText(new RegExp(`OpenAdminOS offers only these ${server.tools.length} tools from`))).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Install" }));

    const review = within(dialog).getByText("Who runs it").parentElement!;
    expect(review).toHaveTextContent(server.operator);
    expect(within(dialog).getByText("Where queries go").parentElement!).toHaveTextContent(`Tool queries go to ${server.host}.`);
    expect(within(review).getByRole("link", { name: server.policy[0] })).toHaveAttribute("href", server.policy[1]);
    if (server.note) expect(review).toHaveTextContent(server.note);
    const offered = within(dialog).getByText("Tools Chat will be offered").parentElement!;
    for (const tool of server.tools) expect(within(offered).getByText(tool)).toBeInTheDocument();
    expect(offered).toHaveTextContent(`Only these. Other tools ${server.name} lists are never shown or called.`);
    expect(within(dialog).getByText(`No sign-in needed · queries go to ${server.host}`)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("checkbox", { name: `I understand that words from my question can be sent to ${server.host}.` }));
    await user.click(within(dialog).getByRole("button", { name: "Install" }));
    await waitFor(() => expect(bridge.installMcpServer).toHaveBeenCalledWith(server.id));
    expect(document.body.textContent).not.toMatch(/USD|\$\d|per month|Starter|\bPro\b|paid key|price/i);
  });

  it("says every listed tool is offered when a server has no allowlist", async () => {
    render("/marketplace?server=microsoft-learn&install=1");
    const dialog = await screen.findByRole("dialog", { name: "Microsoft Learn details" });
    expect(within(dialog).getByText("Tools Chat will be offered").parentElement!).toHaveTextContent("Every tool Microsoft Learn lists when it connects. They are shown in the details after install.");
    expect(within(dialog).getByText("Who runs it").parentElement!).toHaveTextContent("Run by Microsoft.");
  });

  it("names offered tools a server stopped listing, on its card and in its details", async () => {
    const user = userEvent.setup();
    render("/marketplace?kind=mcp", {
      mcpServers: createMockMcpServers({
        "kql-search": { installed: true, enabled: true, offeredTools: ["search_kql_queries", "get_kql_query"], missingTools: ["get_kql_query"],
          tools: [{ name: "search_kql_queries", description: "Search queries." }] },
      }),
    });
    const card = await screen.findByRole("button", { name: /^KQL Search, MCP tool/ });
    expect(card).toHaveTextContent("Installed · tools missing");
    await user.click(card);
    const dialog = await screen.findByRole("dialog", { name: "KQL Search details" });
    const alert = within(dialog).getByRole("alert");
    expect(alert).toHaveTextContent("KQL Search no longer lists a tool OpenAdminOS offers");
    expect(alert).toHaveTextContent("Missing: get_kql_query. Chat does not use KQL Search until every offered tool is back. Check the connection again later.");
    // Nothing in the dialog says queries still go to the host while Chat skips the server.
    expect(within(dialog).getByText("Chat skips this server until its offered tools are back")).toBeInTheDocument();
    expect(within(dialog).queryByText(/Tool queries go to www\.kqlsearch\.com/)).not.toBeInTheDocument();
    expect(within(dialog).getByText("Chat calls none of these until every offered tool is back.")).toBeInTheDocument();
    // "Where queries go" says the host receives nothing while the server is skipped.
    const flow = within(dialog).getByText("Where queries go").parentElement!;
    expect(flow).toHaveTextContent("Chat sends nothing to it until its offered tools are back");
    expect(within(dialog).queryByText("Receives the query text")).not.toBeInTheDocument();
  });

  it("shows a designed error with retry when the server is unreachable", async () => {
    const user = userEvent.setup();
    const installMcpServer = vi.fn()
      .mockRejectedValueOnce(new Error("Error invoking remote method 'openadminos:install-mcp-server': Error: Microsoft Learn could not be reached at learn.microsoft.com. Check the network connection, then retry."))
      .mockResolvedValueOnce(createMockMcpServers({ "microsoft-learn": { installed: true, enabled: true } }));
    render("/marketplace?server=microsoft-learn&install=1", {}, { installMcpServer });
    const dialog = await screen.findByRole("dialog", { name: "Microsoft Learn details" });
    await user.click(within(dialog).getByRole("checkbox"));
    await user.click(within(dialog).getByRole("button", { name: "Install" }));

    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent("Microsoft Learn could not be installed");
    expect(alert).toHaveTextContent("Microsoft Learn could not be reached at learn.microsoft.com. Check the network connection, then retry. Nothing was installed.");
    expect(alert).not.toHaveTextContent("invoking remote method");

    await user.click(within(dialog).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(installMcpServer).toHaveBeenCalledTimes(2));
  });

  it("turns an installed server off and uninstalls it", async () => {
    const user = userEvent.setup();
    const bridge = render("/marketplace?server=kql-search", {
      mcpServers: createMockMcpServers({ "kql-search": { installed: true, enabled: true, tools: [
        { name: "search_kql_queries", description: "Search KQL." },
        { name: "huge_tool", description: "Too many params.", unavailable: "Not offered to Chat: its parameter schema is too large to pass to a model, even without descriptions." },
      ] } }),
    });
    const dialog = await screen.findByRole("dialog", { name: "KQL Search details" });
    expect(within(dialog).getByText("search_kql_queries")).toBeInTheDocument();
    expect(within(dialog).getByText(/its parameter schema is too large to pass to a model/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("switch", { name: /Available in Chat/ }));
    await waitFor(() => expect(bridge.setMcpServerEnabled).toHaveBeenCalledWith("kql-search", false));
    await user.click(within(dialog).getByRole("button", { name: "Uninstall" }));
    await waitFor(() => expect(bridge.uninstallMcpServer).toHaveBeenCalledWith("kql-search"));
    expect(await within(dialog).findByRole("status")).toHaveTextContent("Removed KQL Search. Chat no longer offers its tools.");
  });

  it("names the action that failed when turning off or uninstalling fails", async () => {
    const user = userEvent.setup();
    render("/marketplace?server=kql-search", {
      mcpServers: createMockMcpServers({ "kql-search": { installed: true, enabled: true } }),
    }, {
      setMcpServerEnabled: vi.fn().mockRejectedValue(new Error("Error invoking remote method 'openadminos:set-mcp-server-enabled': Error: The settings file could not be written.")),
      uninstallMcpServer: vi.fn().mockRejectedValue(new Error("The settings file could not be written.")),
    });
    const dialog = await screen.findByRole("dialog", { name: "KQL Search details" });
    await user.click(within(dialog).getByRole("switch", { name: /Available in Chat/ }));
    const toggleAlert = await within(dialog).findByRole("alert");
    expect(toggleAlert).toHaveTextContent("Could not turn off KQL Search");
    expect(toggleAlert).toHaveTextContent("The settings file could not be written.");
    expect(toggleAlert).not.toHaveTextContent("did not respond");

    await user.click(within(dialog).getByRole("button", { name: "Uninstall" }));
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent("Could not uninstall KQL Search"));
    expect(within(dialog).getByRole("alert")).not.toHaveTextContent("did not respond");
  });

  it("says when the selected model is too small for tool use, on the page and on each server card", async () => {
    const notice = "llama3.2:3b is too small for tool use. Chat answers from cached tenant data only and Marketplace tools are off. Use a model of 8B or larger.";
    render("/marketplace", { chatToolUse: { available: false, notice } });
    expect(await screen.findByRole("note")).toHaveTextContent(notice);
    const mcp = screen.getByRole("region", { name: "MCP tools" });
    for (const name of ["Microsoft Learn", "KQL Search", "IntuneAutomation"]) {
      expect(within(mcp).getByRole("button", { name: new RegExp(`^${name}, MCP tool`) })).toHaveTextContent(notice);
    }
  });

  it("shows the Splashtop logo on both Splashtop documentation listings, in the spotlight rail and in their details", async () => {
    const splashtop = (id: string, name: string, host: string) => ({
      id, name, publisher: "OpenAdminOS", url: `https://${host}/api/v2/help_center`, host,
      description: `Answers from ${host}.`, pitch: `Ask about ${name}.`, useFor: name,
      auth: "none" as const, readOnly: true as const, builtIn: true as const, installed: false, enabled: false, tools: [],
      offeredTools: ["search_articles", "get_article"], logo: "splashtop" as const,
    });
    render("/marketplace", {
      mcpServers: [
        ...createMockMcpServers(),
        splashtop("splashtop-kb", "Splashtop Docs", "support-splashtopbusiness.splashtop.com"),
        splashtop("splashtop-packr-kb", "Splashtop Agentic Packr Docs", "support-splashtopagenticpackr.splashtop.com"),
      ],
    });
    const mcp = await screen.findByRole("region", { name: "MCP tools" });
    for (const name of ["Splashtop Docs", "Splashtop Agentic Packr Docs"]) {
      const card = within(mcp).getByRole("button", { name: new RegExp(`^${name}, MCP tool by OpenAdminOS$`) });
      expect(card.querySelector('.svc-mark[data-service="splashtop"] [data-service-logo="splashtop"][data-kind="logo"] img')).not.toBeNull();
    }
    // Listings without a logo of their own keep the generated cover alone.
    expect(within(mcp).getByRole("button", { name: /^KQL Search, MCP tool/ }).querySelector("[data-service-logo]")).toBeNull();
    const card = within(mcp).getByRole("button", { name: /^Splashtop Agentic Packr Docs, MCP tool/ });
    // Built in: the card says this device calls the API, not that tool calls run at Splashtop.
    expect(card).toHaveTextContent("Built in: this device calls the public API");
    expect(card).not.toHaveTextContent("Tool calls run at");
    const rail = screen.getByRole("region", { name: "Spotlight" });
    await userEvent.click(within(rail).getByRole("button", { name: /^Spotlight/ }));
    const hero = () => within(rail).getByRole("heading", { level: 2 }).closest("article")!;
    expect(hero().querySelector("[data-service-logo]")).toBeNull();
    const railButton = within(rail).getByRole("button", { name: /Splashtop Agentic Packr Docs/ });
    expect(railButton.querySelector('[data-service-logo="splashtop"][data-kind="logo"]')).not.toBeNull();
    await userEvent.click(railButton);
    expect(within(rail).getByRole("heading", { level: 2 })).toHaveTextContent("Splashtop Agentic Packr Docs");
    expect(hero().querySelector('[data-service-logo="splashtop"][data-kind="logo"]')).not.toBeNull();

    await userEvent.click(within(mcp).getByRole("button", { name: /^Splashtop Agentic Packr Docs, MCP tool/ }));
    const dialog = await screen.findByRole("dialog", { name: "Splashtop Agentic Packr Docs details" });
    expect(dialog.querySelector('[data-service-logo="splashtop"][data-kind="logo"]')).not.toBeNull();
    // Built in: the footer names OpenAdminOS and the host it reads, not a public server.
    expect(dialog).toHaveTextContent("Built into OpenAdminOS · reads support-splashtopagenticpackr.splashtop.com");
    expect(dialog).not.toHaveTextContent("Public server from");
    await userEvent.click(within(dialog).getByRole("button", { name: "Install" }));
    expect(dialog).toHaveTextContent("OpenAdminOS calls this public API from this device");
    expect(dialog).not.toHaveTextContent("This server is public");
  });

  it("names the publisher of a public server in its details footer and install review", async () => {
    render("/marketplace");
    const mcp = await screen.findByRole("region", { name: "MCP tools" });
    await userEvent.click(within(mcp).getByRole("button", { name: /^KQL Search, MCP tool by KQL Search/ }));
    const dialog = await screen.findByRole("dialog", { name: "KQL Search details" });
    expect(dialog).toHaveTextContent("Public server from KQL Search");
    await userEvent.click(within(dialog).getByRole("button", { name: "Install" }));
    expect(dialog).toHaveTextContent("This server is public and asks for no account, key or token.");
  });
});

describe("signed-in Microsoft MCP listing", () => {
  const server = {
    ...createMockMcpServers()[0]!, id: "microsoft-it-admins", name: "Microsoft MCP Server for IT Admins",
    auth: "microsoft-sign-in" as const, host: "mcp.svc.cloud.microsoft", url: "https://mcp.svc.cloud.microsoft/admin",
    organization: { name: "North", connected: false }, installed: false, enabled: false,
  };
  it("reviews the active tenant, sign-in and consent before installing", async () => {
    render("/marketplace?kind=mcp", { mcpServers: [server] });
    const card = await screen.findByRole("button", { name: /^Microsoft MCP Server for IT Admins, MCP tool/ });
    expect(card).toHaveTextContent("Microsoft sign-in");
    expect(card).toHaveTextContent("North");
    expect(card).not.toHaveTextContent(/No sign-in|No tenant access/);
    await userEvent.click(card);
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(/MCP.Server.Access/)).toHaveTextContent("User.Read");
    expect(dialog.queryByText(/never connects|No sign-in|current question only/i)).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Install" }));
    expect(dialog.getByText(/MCP.Server.Access/)).toHaveTextContent("admin consent");
    expect(dialog.getByText(/Graph paths/)).toHaveTextContent("hosted model");
    expect(dialog.getByRole("button", { name: "Install" })).toBeDisabled();
    await userEvent.click(dialog.getByRole("checkbox", { name: /read tenant data for North/ }));
    expect(dialog.getByRole("button", { name: "Install" })).toBeEnabled();
  });

  it.each([false, true])("requires a Microsoft organization before sign-in (installed %s)", async installed => {
    render("/marketplace?kind=mcp&server=microsoft-it-admins&install=1", {
      tenants: [], activeTenantId: undefined, mcpServers: [{ ...server, installed, organization: undefined }],
    });
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("button", { name: installed ? "Connect" : "Install" })).toBeDisabled();
    expect(dialog.queryByRole("checkbox")).toBeNull();
    expect(dialog.getAllByText(/Connect a Microsoft 365 tenant in Connections first/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/for No organization/)).toBeNull();
  });

  it("offers Connect when the install belongs to another organization", async () => {
    const checkMcpServer = vi.fn(async () => []);
    render("/marketplace?kind=mcp&server=microsoft-it-admins", { mcpServers: [{ ...server, installed: true, enabled: true }] }, { checkMcpServer });
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getAllByText(/Not connected for North/).length).toBeGreaterThan(0);
    await userEvent.click(dialog.getByRole("button", { name: "Connect" }));
    expect(checkMcpServer).toHaveBeenCalledWith(server.id);
  });
});
