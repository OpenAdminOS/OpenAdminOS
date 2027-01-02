import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SIDEBAR_COLLAPSED_KEY } from "./Sidebar";
import { AppShell } from "./AppShell";
import {
  createAwaitingConfirmationRun,
  createMockAppState,
  makeMockBridge,
  renderRoute,
} from "../test/test-utils";

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: 1200,
  });
});

describe("Sidebar", () => {
  it("renders the primary actions in the locked order", () => {
    renderRoute(<AppShell><div /></AppShell>, {
      path: "*",
      route: "/chat",
      bridge: makeMockBridge(),
    });

    const primary = screen.getByRole("navigation", { name: "Primary" });
    expect(
      within(primary)
        .getAllByRole("button")
        .map((button) => button.textContent?.trim()),
    ).toEqual(expect.arrayContaining([expect.stringContaining("New chat"), expect.stringContaining("Search")]));
    expect(
      within(primary).getAllByRole("link").map((link) => link.textContent?.trim()),
    ).toEqual(["Agent Team", "Agents", "Marketplace", "Connections", "Runs", "Changes"]);
    expect(screen.getByRole("link", { name: "Agent Team" })).toHaveAttribute("href", "/office");
    expect(screen.getByRole("link", { name: "Marketplace" })).toHaveAttribute("href", "/marketplace");
    expect(screen.getByRole("link", { name: "Connections" })).toHaveAttribute("href", "/connections");
  });

  it("shows the Runs review badge only when a run awaits confirmation", async () => {
    const empty = renderRoute(<AppShell><div /></AppShell>, {
      path: "*",
      route: "/chat",
      bridge: makeMockBridge(),
    });
    expect(screen.getByRole("link", { name: "Runs" })).not.toHaveTextContent(/\d/);
    empty.unmount();

    const runs = [
      createAwaitingConfirmationRun({ id: "run-standard" }),
      createAwaitingConfirmationRun({ id: "other-active", tenantId: "tenant-2", status: "running" }),
      createAwaitingConfirmationRun({
        id: "run-team",
        office: { missionId: "mission-1", personaId: "persona-1", step: 1 },
      }),
      createAwaitingConfirmationRun({
        id: "run-external",
        origin: "external-proposal",
        external: {
          clientName: "Gateway client",
          requiredScopes: ["Policy.ReadWrite.ConditionalAccess"],
        },
      }),
    ];
    const bridge = makeMockBridge(
      {},
      createMockAppState({ runs }),
    );

    renderRoute(<AppShell><div /></AppShell>, {
      path: "*",
      route: "/chat",
      bridge,
    });
    expect(await screen.findByText("3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Runs/ })).toHaveTextContent("3");
    expect(screen.queryByText(/run in progress/)).toBeNull();
  });

  it("persists the fully collapsed sidebar and defaults to it below 1000px", async () => {
    const user = userEvent.setup();
    const first = renderRoute(<AppShell><div /></AppShell>, {
      path: "*",
      route: "/chat",
      bridge: makeMockBridge(),
    });
    await user.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(first.container.querySelector(".app-sidebar")).toHaveAttribute(
      "data-collapsed",
      "true",
    );
    expect(first.container.querySelector(".app-sidebar")).toHaveAttribute("inert");
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toHaveFocus();
    expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe("true");
    first.unmount();

    const restored = renderRoute(<AppShell><div /></AppShell>, {
      path: "*",
      route: "/chat",
      bridge: makeMockBridge(),
    });
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Agent Team" })).not.toBeInTheDocument();
    restored.unmount();

    localStorage.clear();
    window.innerWidth = 900;
    renderRoute(<AppShell><div /></AppShell>, {
      path: "*",
      route: "/chat",
      bridge: makeMockBridge(),
    });
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBeNull();
    window.innerWidth = 1440;
    fireEvent(window, new Event("resize"));
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeVisible();
    window.innerWidth = 960;
    fireEvent(window, new Event("resize"));
    await user.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toHaveFocus();
    expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe("false");
  });

  it("keeps an older Team review ahead of later work and scopes findings to the current organization", async () => {
    const approval = createAwaitingConfirmationRun({
      id: "team", office: { missionId: "mission", personaId: "owner", step: 1 }, queuedAt: "2026-10-10T09:00:00Z",
    });
    const recent = createAwaitingConfirmationRun({ id: "new", status: "running", queuedAt: "2026-10-10T10:00:00Z" });
    const other = createAwaitingConfirmationRun({ tenantId: "other", id: "other", agentSlug: "not-visible" });
    const finding = { id: "open", tenantId: "tenant-1", personaId: "owner", assessmentKey: "test", agentSlug: "test",
      title: "Check devices", summary: "Review", severity: "warning" as const, state: "open" as const,
      runIds: [], entityIds: [], firstSeen: "2026-01-01", lastSeen: "2026-01-01", changedAt: "2026-01-01",
      revision: 1, fingerprint: "key", coverage: "full" };
    const state = createMockAppState({
      runs: [recent, approval, other],
      chatRunLinks: [approval, recent].map(run => ({ runId: run.id, conversationId: sidebarConversation.id,
        tenantId: sidebarConversation.tenantId, receiptId: "receipt-" + run.id, agentSlug: run.agentSlug })),
      office: { missions: [], personas: [], findings: [
        finding,
        { ...finding, id: "dup", title: "Same approval", runIds: [approval.id] },
        { ...finding, id: "other", title: "Other organization", tenantId: "other" },
        { ...finding, id: "later", title: "Still snoozed", state: "snoozed", snoozedUntil: "2099-01-01" },
        { ...finding, id: "expired", title: "Snooze expired", state: "snoozed", snoozedUntil: "2000-01-01" },
        { ...finding, id: "closed", title: "Already closed", state: "resolved" },
      ] },
    });
    const bridge = makeMockBridge({ listIntuneChatConversations: vi.fn(async () => [sidebarConversation]) }, state);
    renderRoute(<AppShell><div /></AppShell>, { path: "*", route: "/agents", bridge });
    expect(await screen.findByRole("button", { name: "Sidebar investigation, Needs review" })).toBeVisible();
    expect(screen.getByRole("button", { name: /Needs you.*3/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Runs, 2 waiting for review across all organizations" })).toBeInTheDocument();
    expect(screen.getByText("Check devices")).toBeVisible();
    expect(screen.getByText("Snooze expired")).toBeVisible();
    expect(screen.queryByText(/Other organization|not-visible|Same approval|Still snoozed|Already closed/)).toBeNull();
    expect(bridge.confirmRun).not.toHaveBeenCalled();
    expect(bridge.rejectRun).not.toHaveBeenCalled();
  });

  it("opens Nova from the Voice footer without a floating launcher", async () => {
    const user = userEvent.setup();
    renderRoute(
      <AppShell><div /></AppShell>,
      {
        path: "*",
        route: "/chat",
        bridge: makeMockBridge(),
      },
    );

    expect(screen.queryByRole("button", { name: /Talk to Nova/ })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: /admin@contoso/i }));
    await user.click(screen.getByRole("menuitem", { name: /Voice/ }));
    expect(
      await screen.findByRole("region", { name: "Nova voice assistant" }),
    ).toBeVisible();
  });

  it("opens the tenant account menu upward from the sidebar footer", async () => {
    const user = userEvent.setup();
    renderRoute(<AppShell><div /></AppShell>, {
      path: "*",
      route: "/chat",
      bridge: makeMockBridge(),
    });

    await user.click(await screen.findByRole("button", { name: /admin@contoso/i }));

    const menu = screen.getByRole("menu", { name: "Account and application" });
    expect(menu.className).toContain("bottom-[calc(100%+6px)]");
    expect(menu.className).not.toContain("top-[calc(100%+6px)]");
  });

  it("opens the shared keyboard shortcut reference from the account menu", async () => {
    const user = userEvent.setup();
    renderRoute(<AppShell><div /></AppShell>, {
      path: "*",
      route: "/chat",
      bridge: makeMockBridge(),
    });

    await user.click(await screen.findByRole("button", { name: /admin@contoso/i }));
    await user.click(screen.getByRole("menuitem", { name: "Keyboard shortcuts" }));

    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    expect(within(dialog).getByText("Toggle sidebar")).toBeInTheDocument();
    expect(within(dialog).getByText("Ctrl+Shift+S")).toBeInTheDocument();
    expect(within(dialog).getByText("Open Voice")).toBeInTheDocument();
  });

  it("keeps deletion available but prevents moving an unverified conversation", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [
        { ...sidebarConversation, tenantId: undefined, title: "Organization unverified", unverifiedOwner: true },
      ]),
    });
    renderRoute(<AppShell><div /></AppShell>, { path: "*", route: "/runs", bridge });
    await user.click(await screen.findByRole("button", { name: "More actions for Organization unverified" }));
    expect(screen.getByRole("menuitem", { name: "Move to workspace" })).toBeDisabled();
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeEnabled();
  });

  it.each([
    {
      action: "Pin",
      failure: "Pin IPC failed.",
      expected: /Pinning the conversation failed.*Try again from the conversation menu/,
      overrides: { setIntuneChatConversationPinned: vi.fn(async () => { throw new Error("Pin IPC failed."); }) },
    },
    {
      action: "Export",
      failure: "Export IPC failed.",
      expected: /Exporting the conversation failed.*Try again from the conversation menu/,
      overrides: { getIntuneChatMessages: vi.fn(async () => { throw new Error("Export IPC failed."); }) },
    },
    {
      action: "Move to workspace",
      failure: "Workspace IPC failed.",
      expected: /Moving the conversation failed.*Try again from the conversation menu/,
      overrides: { createWorkspace: vi.fn(async () => { throw new Error("Workspace IPC failed."); }) },
    },
  ])("surfaces $action failures with recovery", async ({ action, failure, expected, overrides }) => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [sidebarConversation]),
      ...overrides,
    });
    renderRoute(<AppShell><div /></AppShell>, {
      path: "*",
      route: "/runs",
      bridge,
    });

    await user.click(
      await screen.findByRole("button", {
        name: `More actions for ${sidebarConversation.title}`,
      }),
    );
    await user.click(screen.getByRole("menuitem", { name: action }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(failure);
    expect(alert).toHaveTextContent(expected);
  });

  it("keeps menu and search keyboard navigation inside their controls", async () => {
    const user = userEvent.setup();
    renderRoute(<AppShell><div /></AppShell>, {
      path: "*",
      route: "/chat",
      bridge: makeMockBridge({
        listIntuneChatConversations: vi.fn(async () => [sidebarConversation]),
      }),
    });

    const search = await screen.findByRole("searchbox", { name: "Search workspaces" });
    search.focus();
    await user.keyboard("{ArrowDown}{Home}{End}");
    expect(search).toHaveFocus();

    const more = screen.getByRole("button", {
      name: `More actions for ${sidebarConversation.title}`,
    });
    more.focus();
    await user.keyboard("{ArrowDown}");
    const pin = await screen.findByRole("menuitem", { name: "Pin" });
    await waitFor(() => expect(pin).toHaveFocus());
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Rename" })).toHaveFocus();
  });
});

const sidebarConversation = {
  id: "conversation-sidebar",
  title: "Sidebar investigation",
  createdAt: "2026-10-10T08:00:00.000Z",
  updatedAt: "2026-10-10T09:00:00.000Z",
  tenantId: "tenant-1",
  scopeKind: "single-tenant" as const,
};

it("shows a dashed tile, not initials, for No organization in the account menu (design round)", async () => {
  const { activeTenantId: _none, ...state } = createMockAppState();
  renderRoute(<AppShell><div /></AppShell>, { path: "*", route: "/chat", bridge: makeMockBridge({}, state) });
  expect(await screen.findByTestId("no-organization-account")).toBeEmptyDOMElement();
  expect(screen.queryByText("OA")).not.toBeInTheDocument();
});
