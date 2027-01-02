import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { CommandPalette } from "./CommandPalette";
import {
  createMockAppState,
  makeMockBridge,
  mockTenant,
  renderRoute,
} from "../test/test-utils";

describe("Command Palette", () => {
  it("uses complete combobox semantics and opens catalog-backed Settings results", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderRoute(<CommandPalette open onClose={onClose} />, {
      path: "/",
      route: "/",
      bridge: makeMockBridge(),
    });

    expect(screen.getByRole("dialog", { name: "Command Palette" })).toHaveAttribute(
      "aria-modal",
      "true",
    );
    const combobox = screen.getByRole("combobox", {
      name: "Search commands, agents, or pages",
    });
    expect(combobox).toHaveAttribute("aria-controls", "command-palette-results");
    await waitFor(() => expect(combobox).toHaveFocus());

    await user.tab();
    expect(combobox).toHaveFocus();
    await user.tab({ shift: true });
    expect(combobox).toHaveFocus();

    await user.type(combobox, "tenant cache");
    const option = screen.getByRole("option", { name: /Tenant cache/ });
    expect(option).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Enter}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

it("lists the shell destinations and every Settings section", async () => {
  renderRoute(<CommandPalette open onClose={vi.fn()} />, {
    path: "/",
    route: "/",
    bridge: makeMockBridge(
      {},
      createMockAppState({
        tenants: [
          mockTenant,
          {
            ...mockTenant,
            id: "tenant-2",
            displayName: "Fabrikam",
            homeAccountId: "home-account-2",
          },
        ],
      }),
    ),
  });

  await screen.findByRole("option", { name: /Changes: All tenants/ });

  for (const label of [
    "Go to Chat",
    "Agents",
    "Marketplace",
    "Connections",
    "Runs",
    "Runs: Needs review",
    "Runs: Failed",
    "Go to Changes",
    "Open Settings",
    "Agent Team",
    "Add teammate",
    "Changes: All tenants",
    "New chat",
    "Workspaces",
    "Open Voice",
  ]) {
    const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    expect(
      screen.getByRole("option", {
        name:
          label === "Agents" || label === "Runs"
            ? new RegExp(`^${escapedLabel}$`)
            : new RegExp(`^${escapedLabel}`),
      }),
    ).toBeInTheDocument();
  }

  expect(screen.getByRole("option", { name: /^Device Offboard/ })).toBeInTheDocument();
  expect(screen.getByRole("option", { name: /^Prepare changes with Device Offboard/ })).toBeInTheDocument();
  expect(screen.queryByRole("option", { name: /Schedules/ })).not.toBeInTheDocument();

  expect(screen.getByRole("option", { name: /^Data/ })).toBeInTheDocument();

  for (const section of [
    "Providers",
    "Data",
    "Chat",
    "Gateway",
    "General",
    "Appearance",
    "Privacy",
    "About",
  ]) {
    expect(
      screen.getByRole("option", { name: new RegExp(`Settings: ${section}`) }),
    ).toBeInTheDocument();
  }

  expect(screen.queryByRole("option", { name: /Go to Cache/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("option", { name: /Go to Connectors/ })).not.toBeInTheDocument();
  // Tenants and Connectors moved out of Settings into Connections.
  expect(screen.queryByRole("option", { name: /Settings: (Tenants|Connectors)/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("option", { name: /Team office/ })).not.toBeInTheDocument();
});

it("opens Agent Team and its teammate wizard on the canonical route", async () => {
  const user = userEvent.setup();
  const first = renderRoute(
    <>
      <CommandPalette open onClose={vi.fn()} />
      <LocationProbe />
    </>,
    {
      path: "*",
      route: "/chat",
      bridge: makeMockBridge(),
    },
  );

  await user.click(screen.getByRole("option", { name: /^Agent Team$/ }));
  expect(screen.getByTestId("palette-location")).toHaveTextContent("/office");
  first.unmount();

  renderRoute(
    <>
      <CommandPalette open onClose={vi.fn()} />
      <LocationProbe />
    </>,
    {
      path: "*",
      route: "/chat",
      bridge: makeMockBridge(),
    },
  );
  await user.click(screen.getByRole("option", { name: /^Add teammate/ }));
  expect(screen.getByTestId("palette-location")).toHaveTextContent(
    "/office?add=teammate",
  );
});

it("lists recent conversations and Workspaces with their Chat routes", async () => {
  const bridge = makeMockBridge({
    listIntuneChatConversations: vi.fn(async () => [
      {
        id: "conversation-1",
        title: "Review stale devices",
        createdAt: "2026-10-10T08:00:00.000Z",
        updatedAt: "2026-10-10T09:00:00.000Z",
        tenantId: "tenant-1",
        scopeKind: "single-tenant" as const,
      },
    ]),
    listWorkspaces: vi.fn(async () => [
      {
        id: "workspace-1",
        tenantId: "tenant-1",
        tenantName: "Contoso IT",
        title: "Device investigation",
        status: "active" as const,
        evidenceCount: 1,
        conversationCount: 1,
        runCount: 0,
        noteCount: 0,
        createdAt: "2026-10-10T08:00:00.000Z",
        updatedAt: "2026-10-10T09:00:00.000Z",
      },
    ]),
  });

  renderRoute(<CommandPalette open onClose={vi.fn()} />, {
    path: "/",
    route: "/",
    bridge,
  });

  expect(
    await screen.findByRole("option", { name: /Review stale devices/ }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole("option", { name: /Device investigation/ }),
  ).toBeInTheDocument();
});

it("shows a dated local match and navigates to its exact turn", async () => {
  const user = userEvent.setup();
  const searchIntuneChatConversations = vi.fn(async () => [
    {
      id: "conversation-search-result",
      title: "Enrollment investigation",
      createdAt: "2026-10-10T08:00:00.000Z",
      updatedAt: "2026-10-10T09:00:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant" as const,
      searchMatch: { messageId: "turn?+1", role: "assistant" as const, createdAt: "2026-10-10T09:00:00.000Z",
        excerpt: "Autopilot failure in the pilot group" },
    },
    {
      id: "another-organization",
      title: "Hidden result",
      tenantId: "tenant-2",
      createdAt: "2026-10-10T08:00:00.000Z",
      updatedAt: "2026-10-10T09:00:00.000Z",
    },
  ]);
  renderRoute(<><CommandPalette open onClose={vi.fn()} /><LocationProbe /></>, {
    path: "*",
    route: "/",
    bridge: makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => []),
      searchIntuneChatConversations,
    }),
  });

  await user.type(
    screen.getByRole("combobox", { name: "Search commands, agents, or pages" }),
    "autopilot failure",
  );

  await waitFor(() =>
    expect(searchIntuneChatConversations).toHaveBeenLastCalledWith("autopilot failure"),
  );
  const hit = await screen.findByRole("option", { name: /Enrollment investigation/ });
  expect(hit).toHaveTextContent(new Date("2026-10-10T09:00:00.000Z").toLocaleDateString());
  expect(hit).toHaveTextContent("Answer · Autopilot failure in the pilot group");
  expect(screen.queryByText("Hidden result")).toBeNull();
  await user.click(hit);
  expect(screen.getByTestId("palette-location")).toHaveTextContent("/chat/conversation-search-result?message=turn%3F%2B1");
});

it("loads workspaces once per open and hides stale conversations while search is pending", async () => {
  const user = userEvent.setup();
  const listWorkspaces = vi.fn(async () => []);
  const searchIntuneChatConversations = vi.fn(async () => [
    {
      id: "conversation-search-result",
      title: "Matching server result",
      createdAt: "2026-10-10T08:00:00.000Z",
      updatedAt: "2026-10-10T09:00:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant" as const,
    },
  ]);
  renderRoute(<CommandPalette open onClose={vi.fn()} />, {
    path: "/",
    route: "/",
    bridge: makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [
        {
          id: "conversation-recent",
          title: "Unrelated recent conversation",
          createdAt: "2026-10-10T08:00:00.000Z",
          updatedAt: "2026-10-10T09:00:00.000Z",
          tenantId: "tenant-1",
          scopeKind: "single-tenant" as const,
        },
      ]),
      listWorkspaces,
      searchIntuneChatConversations,
    }),
  });

  expect(
    await screen.findByRole("option", { name: /Unrelated recent conversation/ }),
  ).toBeInTheDocument();
  const search = screen.getByRole("combobox", {
    name: "Search commands, agents, or pages",
  });
  await user.type(search, "message-only match");

  expect(
    screen.queryByRole("option", { name: /Unrelated recent conversation/ }),
  ).not.toBeInTheDocument();
  await waitFor(() =>
    expect(searchIntuneChatConversations).toHaveBeenLastCalledWith(
      "message-only match",
    ),
  );
  expect(
    await screen.findByRole("option", { name: /Matching server result/ }),
  ).toBeInTheDocument();
  expect(listWorkspaces).toHaveBeenCalledTimes(1);
});

it("lists all theme actions and applies the selected theme", async () => {
  const user = userEvent.setup();
  const setAppearance = vi.fn(async () => undefined);
  renderRoute(<CommandPalette open onClose={vi.fn()} />, {
    path: "/",
    route: "/",
    bridge: makeMockBridge({ setAppearance }),
  });

  for (const label of ["System", "Light", "Dark", "Midnight"]) {
    expect(
      screen.getByRole("option", { name: new RegExp(`^Theme: ${label}`) }),
    ).toBeInTheDocument();
  }
  expect(
    screen.getByRole("option", { name: /^Theme: SystemCurrent · Follows system/ }),
  ).toBeInTheDocument();

  await user.click(screen.getByRole("option", { name: /^Theme: Light/ }));
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(document.documentElement.dataset.mode).toBe("light");
  expect(setAppearance).toHaveBeenCalledWith({
    preference: "light",
    resolvedTheme: "light",
  });

  await user.click(screen.getByRole("option", { name: /^Theme: Dark/ }));
});

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="palette-location">{location.pathname + location.search}</div>;
}

it("opens the agent preflight instead of setup when no organization is active", async () => {
  const user = userEvent.setup();
  const { activeTenantId: _none, ...state } = createMockAppState();
  const bridge = makeMockBridge({}, { ...state, tenants: [] });
  const agent = state.installedAgents[0]!;
  renderRoute(
    <>
      <CommandPalette open onClose={vi.fn()} />
      <LocationProbe />
    </>,
    { path: "*", route: "/", bridge },
  );
  await user.click(await screen.findByRole("option", { name: new RegExp(`^Prepare changes with ${agent.name}`) }));
  await waitFor(() => expect(screen.getByTestId("palette-location")).toHaveTextContent(`/agents/${agent.slug}/confirm`));
  expect(bridge.startRun).not.toHaveBeenCalled();
  expect(screen.queryByRole("radio", { name: "OpenAdminOS app" })).not.toBeInTheDocument();
});

describe("Command Palette Nova shortcuts", () => {
  it("lists Nova shortcuts and opens Nova with the chosen one", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const opened = vi.fn();
    window.addEventListener("openadminos:open-nova", opened);
    renderRoute(<CommandPalette open onClose={onClose} />, {
      path: "/",
      route: "/",
      bridge: makeMockBridge({}, createMockAppState({
        novaProfile: {
          allowedVoiceModes: ["openai", "local"], greetingName: "", instructions: "", instructionsSource: "none", addendum: "",
          capabilities: { webSearch: true, startAgents: true, navigation: true, screenQuestions: true }, connectorSends: {}, memoryEnabled: true, memoryPaused: false,
          locked: { voiceMode: false, instructions: false, capabilities: { webSearch: false, startAgents: false, navigation: false, screenQuestions: false }, connectorSends: false, memory: false },
          shortcuts: [{ id: "s1", name: "Morning check", prompt: "How many devices are noncompliant?", createdAt: "2026-11-12T08:00:00.000Z" }],
        },
      })),
    });
    await user.type(screen.getByRole("combobox", { name: "Search commands, agents, or pages" }), "morning");
    await user.click(await screen.findByRole("option", { name: /Nova: run Morning check/ }));
    expect(onClose).toHaveBeenCalled();
    expect(opened).toHaveBeenCalledOnce();
    expect((opened.mock.calls[0]![0] as CustomEvent).detail).toEqual({ shortcut: "Morning check" });
    window.removeEventListener("openadminos:open-nova", opened);
  });
});
