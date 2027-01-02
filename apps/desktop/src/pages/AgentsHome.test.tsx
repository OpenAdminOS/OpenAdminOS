import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { UpdateStateProvider } from "../state/update-state";
import { createAwaitingConfirmationRun, createMockAgent, createMockAppState, makeMockBridge, renderRoute, renderWithAppState } from "../test/test-utils";
import Agents from "./Agents";

function ScheduleReviewRoute() {
  const { search } = useLocation();
  return <p>{new URLSearchParams(search).get("action") === "schedule" ? "Schedule review opened" : "Agent opened"}</p>;
}

describe("Agent library recovery", () => {
  it("shows a labeled batch menu only in Schedules and the skill tool only in Installed", async () => {
    const user = userEvent.setup();
    const scheduled = createMockAgent({ schedule: { enabled: true, intervalSeconds: 900, organizationId: "org-tenant-1" } });
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: [scheduled] }));
    renderRoute(<Agents />, { path: "/agents", route: "/agents", bridge });
    expect(await screen.findByRole("button", { name: "PowerShell skill" })).toHaveAttribute("data-variant", "ghost");
    expect(screen.queryByRole("button", { name: "Schedule actions" })).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Schedules" }));
    expect(screen.queryByRole("button", { name: "PowerShell skill" })).toBeNull();
    const batch = screen.getByRole("button", { name: "Schedule actions" });
    expect(batch).toHaveTextContent("Schedule actions");
    await user.click(batch);
    expect(screen.getByRole("menuitem", { name: "Run all scheduled" })).toBeVisible();
  });

  it("offers Marketplace browsing when no agents are installed", async () => {
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: [] }));
    renderWithAppState(
      <Routes>
        <Route path="/agents" element={<Agents />} />
        <Route path="/marketplace" element={<p>Agent Marketplace</p>} />
      </Routes>,
      { route: "/agents", bridge },
    );

    expect(await screen.findByRole("heading", { name: "No agents installed yet." })).toBeVisible();
    expect(screen.queryByText("No installed agents match")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Browse agents" }));
    expect(await screen.findByText("Agent Marketplace")).toBeVisible();
  });

  it("points an empty schedule list to installed agents, even with other filters applied", async () => {
    const agent = createMockAgent({ name: "Inventory summary", mode: "read", scopes: [], schedule: undefined });
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: [agent] }));
    renderRoute(<Agents />, { path: "/agents", route: "/agents?filter=scheduled&mode=write", bridge });

    expect(await screen.findByRole("heading", { name: "No schedules enabled" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Schedule actions" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Choose an agent" }));
    expect(await screen.findByRole("button", { name: "Run Inventory summary" })).toBeVisible();
  });

  it("clears search and URL filters when installed agents are hidden", async () => {
    const user = userEvent.setup();
    const agent = createMockAgent({ name: "Inventory summary", mode: "read", scopes: [] });
    const bridge = makeMockBridge({}, createMockAppState({ installedAgents: [agent] }));
    renderRoute(<Agents />, { path: "/agents", route: "/agents?mode=write", bridge });

    const clear = await screen.findByRole("button", { name: "Clear filters" });
    const search = screen.getByRole("searchbox", { name: /search/i });
    await user.type(search, "different");
    expect(screen.getByRole("heading", { name: "No installed agents match" })).toBeVisible();
    await user.click(clear);
    expect(search).toHaveValue("");
    expect(await screen.findByRole("button", { name: "Run Inventory summary" })).toHaveTextContent(/^Run$/);
  });

  it.each(["", "?from=marketplace", "?source=hub"])("offers a way out of a missing agent (%s)", async (source) => {
    renderWithAppState(
      <Routes>
        <Route path="/agents/:slug" element={<Agents />} />
        <Route path="/agents" element={<p>Agent library</p>} />
        <Route path="/marketplace" element={<p>Agent Marketplace</p>} />
      </Routes>,
      { route: `/agents/missing-agent${source}` },
    );

    const dialog = within(await screen.findByRole("dialog", { name: "Agent not found" }));
    const back = dialog.getByRole("button", { name: "Back to agents" });
    if (source) {
      expect(back).toBeVisible();
      await userEvent.click(dialog.getByRole("button", { name: "Browse agents" }));
      expect(await screen.findByText("Agent Marketplace")).toBeVisible();
    } else {
      expect(dialog.queryByRole("button", { name: "Browse agents" })).toBeNull();
      await userEvent.click(back);
      expect(await screen.findByText("Agent library")).toBeVisible();
    }
  });

  it("checks for app updates and opens About from an incompatible agent", async () => {
    const agent = createMockAgent({ compatibility: { supported: false, minAppVersion: "9.0.0", appVersion: "0.8.1" } });
    const checkForUpdatesNow = vi.fn(async () => ({ status: "not-available" as const }));
    const bridge = makeMockBridge({ checkForUpdatesNow }, createMockAppState({ installedAgents: [agent] }));
    renderWithAppState(
      <UpdateStateProvider>
        <Routes>
          <Route path="/agents/:slug" element={<Agents />} />
          <Route path="/settings/about" element={<p>About and updates</p>} />
        </Routes>
      </UpdateStateProvider>,
      { route: `/agents/${agent.slug}`, bridge },
    );

    expect(await screen.findByText("Update OpenAdminOS before running this agent.")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    expect(checkForUpdatesNow).toHaveBeenCalledOnce();
    expect(await screen.findByText("About and updates")).toBeVisible();
  });

  it("opens releases when the in-app updater is unavailable", async () => {
    const agent = createMockAgent({ compatibility: { supported: false, minAppVersion: "9.0.0", appVersion: "0.8.1" } });
    const bridge = makeMockBridge({
      getUpdateChannel: vi.fn(async () => ({ channel: "stable" as const, unavailableReason: "linux" as const })),
    }, createMockAppState({ installedAgents: [agent] }));
    renderRoute(<Agents />, { path: "/agents/:slug", route: `/agents/${agent.slug}`, bridge });

    await userEvent.click(await screen.findByRole("button", { name: "Check for updates" }));
    expect(bridge.openExternal).toHaveBeenCalledWith("https://github.com/OpenAdminOS/OpenAdminOS/releases/latest");
    expect(bridge.checkForUpdatesNow).not.toHaveBeenCalled();
  });
});

describe("Schedules banners", () => {
  it("shows a destination-review pause as a notice and opens the schedule", async () => {
    const user = userEvent.setup();
    const reason = "contoso-review:latest now runs on ollama.com. Review the schedule to continue.";
    const state = createMockAppState({
      installedAgents: [createMockAgent({
        slug: "compliance-overview",
        schedule: { enabled: true, intervalSeconds: 3600, lastSkipReason: `Skipped: ${reason}` },
      })],
    });

    renderWithAppState(
      <Routes>
        <Route path="/agents" element={<Agents />} />
        <Route path="/agents/compliance-overview" element={<ScheduleReviewRoute />} />
      </Routes>,
      { route: "/agents?filter=scheduled", bridge: makeMockBridge({}, state) },
    );

    const notice = (await screen.findByText(`Schedule paused: ${reason}`)).closest('[role="status"]')!;
    expect(notice).toBeInTheDocument();
    expect(screen.queryByText(/Latest scheduled run failed/)).toBeNull();
    await user.click(within(notice as HTMLElement).getByRole("button", { name: "Review schedule" }));
    expect(await screen.findByText("Schedule review opened")).toBeInTheDocument();
  });

  it("shows the failure alert and runs link for a genuine failure", async () => {
    const state = createMockAppState({
      installedAgents: [createMockAgent({ schedule: { enabled: true, intervalSeconds: 3600 } })],
      schedulerStatus: { supported: false, enabled: false, lastError: "Ollama is unavailable." },
    });

    renderRoute(<Agents />, {
      path: "/agents",
      route: "/agents?filter=scheduled",
      bridge: makeMockBridge({}, state),
    });

    const alert = (await screen.findByText("Latest scheduled run failed: Ollama is unavailable.")).closest('[role="alert"]')!;
    expect(within(alert as HTMLElement).getByRole("link", { name: "Open runs" })).toHaveAttribute("href", "/runs?status=failed&tenant=all");
    expect(screen.queryByRole("button", { name: "Review schedule" })).toBeNull();
  });

  it("links a reasoning-only scheduled failure to its run page", async () => {
    const run = createAwaitingConfirmationRun({
      id: "scheduled-reasoning", status: "failed", trigger: "schedule", providerId: "ollama",
      error: 'Ollama returned only reasoning from "llama3.1" and no answer.',
    });
    const state = createMockAppState({
      runs: [run],
      schedulerStatus: { supported: false, enabled: false, lastWakeAt: run.queuedAt, lastError: run.error! },
    });
    renderRoute(<Agents />, {
      path: "/agents",
      route: "/agents?filter=scheduled",
      bridge: makeMockBridge({}, state),
    });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Latest scheduled run failed: Model reasoned without answering.");
    expect(within(alert).getByRole("link", { name: "Open run" })).toHaveAttribute("href", "/runs/scheduled-reasoning");
    expect(within(alert).queryByRole("button")).toBeNull();
  });
});
