import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { expect, it, vi } from "vitest";
import { createMockAgent, createMockAppState, makeMockBridge, mockTenant, renderWithAppState } from "../test/test-utils";
import Agents from "../pages/Agents";
import type { RunRecord } from "../shared/openAdminOS";
import { DailyBrief } from "./DailyBrief";

it("opens the real schedule settings without starting a run or enabling a schedule", async () => {
  const user = userEvent.setup();
  const agent = createMockAgent({ id: "compliance-overview", slug: "compliance-overview", name: "Compliance overview", mode: "read" });
  const state = createMockAppState({ installedAgents: [agent] });
  const bridge = makeMockBridge({}, state);
  renderWithAppState(
    <Routes>
      <Route path="/chat" element={<DailyBrief state={state} onAsk={vi.fn()} />} />
      <Route path="/agents/:slug" element={<Agents />} />
    </Routes>, { route: "/chat", bridge },
  );
  await user.click(screen.getByRole("link", { name: "Schedule Compliance overview" }));
  const drawer = within(await screen.findByRole("dialog", { name: "Compliance overview" }));
  expect(await drawer.findByText("Automatic runs")).toBeInTheDocument();
  expect(bridge.updateAgentSchedule).not.toHaveBeenCalled();
  expect(bridge.startRun).not.toHaveBeenCalled();
});

it("opens the current check, previous evidence, monitoring setup and the local Chat prompt", async () => {
  const onAsk = vi.fn();
  const user = userEvent.setup();
  const now = Date.now();
  function check(id: string, offset: number, count: number): RunRecord {
    return {
      id, status: "completed", agentSlug: "compliance-overview", assessmentKey: "same",
      queuedAt: new Date(now - offset - 1000).toISOString(), finishedAt: new Date(now - offset).toISOString(),
      tenantId: mockTenant.id, briefSource: { homeAccountId: mockTenant.homeAccountId, mode: "read" },
      result: { counts: { noncompliant: count } }, steps: [], logs: [],
    };
  }
  const state = createMockAppState({
    installedAgents: [createMockAgent({ slug: "compliance-overview", mode: "read", name: "Compliance overview" })],
    runs: [check("after", 10_000, 12), check("before", 20_000, 7)],
  });
  const page = render(<MemoryRouter><DailyBrief state={state} onAsk={onAsk} /></MemoryRouter>);
  const panel = within(screen.getByRole("region", { name: "Morning brief" }));
  expect(panel.getByRole("link", { name: /Noncompliant devices · 12/ })).toHaveAttribute("href", "/runs/after");
  expect(panel.getByRole("link", { name: /Baseline run/ })).toHaveAttribute("href", "/runs/before");
  expect(panel.getByRole("link", { name: "Schedule Compliance overview" })).toHaveAttribute("href", "/agents/compliance-overview?action=schedule");
  expect(onAsk).not.toHaveBeenCalled();
  await user.click(panel.getByRole("button", { name: "Brief me in Chat" }));
  expect(onAsk).toHaveBeenCalledExactlyOnceWith("What changed since yesterday?");
  await user.click(panel.getByRole("button", { name: "Investigate now", description: /Check live sign-ins/ }));
  expect(onAsk).toHaveBeenLastCalledWith("What happened since yesterday? Investigate anything unusual, prepare the fixes, and let me know what needs my approval.");
  page.rerender(<MemoryRouter><DailyBrief state={{ ...state, activeTenantId: undefined }} onAsk={onAsk} /></MemoryRouter>);
  expect(screen.queryByRole("region", { name: "Morning brief" })).toBeNull();
});

it("surfaces a due schedule from the clock without a provider call and replaces it on a new snapshot", () => {
  vi.useFakeTimers();
  try {
    const onAsk = vi.fn();
    const schedule = { intervalSeconds: 3600, organizationId: "org-tenant-1", enabled: true, lastScheduledRunAt: new Date().toISOString() };
    const state = createMockAppState({ activeOrganizationId: schedule.organizationId, localScheduleIds: ["agent-1"],
      installedAgents: [createMockAgent({ mode: "read", id: "agent-1", slug: "compliance-overview", schedule })],
    });
    const page = render(<MemoryRouter><DailyBrief state={state} onAsk={onAsk} /></MemoryRouter>);
    expect(screen.queryByText(/Local check overdue/)).toBeNull();
    act(() => vi.advanceTimersByTime(3_600_000));
    expect(screen.queryByText(/Local check overdue/)).toBeNull();
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByRole("link", { name: /Local check overdue/ })).toHaveAttribute("href", "/agents/compliance-overview?action=schedule");
    page.rerender(<MemoryRouter><DailyBrief state={{ ...state, installedAgents: [] }} onAsk={onAsk} /></MemoryRouter>);
    expect(screen.queryByText(/Local check overdue/)).toBeNull();
    expect(onAsk).not.toHaveBeenCalled();
    page.unmount();
  } finally { vi.useRealTimers(); }
});
