import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AgentScheduleCard } from "./AgentScheduleCard";
import { ScheduleUsageForecast } from "./ScheduleUsageForecast";
import { createMockAgent, createMockAppState, makeMockBridge, mockProviders, renderWithAppState } from "../test/test-utils";
import type { RunRecord } from "../shared/openAdminOS";

describe("schedule usage before enabling", () => {
  it("previews presets and custom intervals without saving, then enables the selected interval", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithAppState(<AgentScheduleCard agent={createMockAgent()} onChange={onChange} />);
    expect(await screen.findByText(/About 720 runs per 30 days/)).toBeInTheDocument();
    expect(screen.getByText("Runs on this device. No API charges.")).toBeInTheDocument();
    expect(screen.getByText("No completed runs yet. Run it once to see an estimate.")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "24h" }));
    expect(screen.getByText(/About 30 runs per 30 days/)).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("radio", { name: "Custom" }));
    const interval = screen.getByRole("spinbutton", { name: "Interval" });
    await user.clear(interval);
    await user.type(interval, "120");
    expect(screen.getByText(/About 360 runs per 30 days/)).toBeInTheDocument();
    await user.click(screen.getByRole("switch", { name: /Automatic runs/ }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ enabled: true, intervalSeconds: 7200 })));
  });

  it("requires Save interval to change an enabled schedule", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithAppState(<AgentScheduleCard agent={createMockAgent({ schedule: { enabled: true, intervalSeconds: 3600 } })} onChange={onChange} />);
    await user.click(await screen.findByRole("radio", { name: "4h" }));
    expect(screen.getByText(/About 180 runs per 30 days/)).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save interval" }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ intervalSeconds: 14400 }));
  });

  it("shows the recorded skip and lets the admin review the current cloud model", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const model = "writer:latest";
    const reason = `Skipped: ${model} now runs on ollama.com. Review the schedule to continue.`;
    const provider = { ...mockProviders.find((item) => item.id === "ollama")!, models: [model], defaultModel: model, remoteModels: [model] };
    const agent = createMockAgent({ schedule: {
      enabled: true, intervalSeconds: 3600, lastSkipReason: reason,
      modelDestination: { providerId: "ollama", model, ollamaCloud: false },
    } });
    const state = createMockAppState({ activeProviderId: "ollama", providers: [provider] });
    renderWithAppState(<AgentScheduleCard agent={agent} onChange={onChange} />, { bridge: makeMockBridge({}, state) });
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.queryByText(/^Next run/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: `Use ${model} · Ollama Cloud` }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ reviewModelDestination: true }));
  });

  for (const providerId of ["azure-openai", "openai", "anthropic"] as const) {
    it(`renders tokens and honest billing for ${providerId}`, async () => {
      const agent = createMockAgent();
      const provider = { ...mockProviders.find((item) => item.id === providerId)!, models: ["test"], defaultModel: "test" };
      const run: RunRecord = {
        id: "usage", agentSlug: agent.slug, status: "completed", queuedAt: new Date().toISOString(), tenantId: "tenant-1", providerId, model: "test", steps: [], logs: [],
        usage: { providerId, model: "test", calls: 2, mixedModels: false, totalTokens: 100, costUsd: 0.01 },
      };
      const state = createMockAppState({ activeProviderId: providerId, activeModelByProviderId: { [providerId]: "test" }, providers: [provider], runs: [run] });
      renderWithAppState(<ScheduleUsageForecast agent={agent} intervalSeconds={86400} />, { bridge: makeMockBridge({}, state) });
      expect(await screen.findByText(/3,000 to 3,000 tokens/)).toBeInTheDocument();
      expect(screen.getByText(/Median to p90, based on 1 completed run/)).toBeInTheDocument();
      if (providerId === "azure-openai") {
        expect(screen.getByText(/reported cost estimate/)).toBeInTheDocument();
        expect(screen.getByText(/Billed by Azure OpenAI per token/)).toBeInTheDocument();
      } else {
        expect(screen.getByText(/subscription limits/)).toBeInTheDocument();
        expect(screen.queryByText(/reported cost estimate/)).not.toBeInTheDocument();
      }
    });
  }
});

describe("calendar schedules", () => {
  it("warns about a stale UTC slot and lets the admin save the original calendar explicitly", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const calendar = { date: "2092-01-19", time: "09:00", timeZone: "Europe/Berlin" };
    const agent = createMockAgent({ mode: "read", scopes: [], schedule: {
      enabled: true, calendar, nextRunAt: "2092-01-19T07:00:00.000Z", organizationId: "org-tenant-1", notifyOnFailure: false,
    } });
    renderWithAppState(<AgentScheduleCard agent={agent} onChange={onChange} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("The saved run time no longer matches the calendar.");
    expect(screen.queryByText(/^Next run/)).not.toBeInTheDocument();
    expect(screen.getByText("First run 2092-01-19 at 09:00 (Europe/Berlin)")).toBeVisible();
    expect(screen.getByRole("switch", { name: "Notify on success" })).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save schedule" }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ calendar, enabled: true, notifyOnFailure: false }));
    expect(onChange.mock.calls[0][0]).not.toHaveProperty("nextRunAt");
  });

  it("requires a new date before repairing a missing one-time slot in the past", async () => {
    const agent = createMockAgent({ mode: "read", schedule: {
      enabled: true, calendar: { date: "2020-01-19", time: "09:00", timeZone: "UTC" }, organizationId: "org-tenant-1",
    } });
    renderWithAppState(<AgentScheduleCard agent={agent} onChange={vi.fn()} />);
    expect(await screen.findByText(/Choose a future date/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Save schedule" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: /Automatic runs/ })).toBeEnabled();
  });

  it("previews selected weekdays and saves a wall clock without a fallback interval", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithAppState(<AgentScheduleCard agent={createMockAgent({ mode: "read", scopes: [] })} onChange={onChange} />);
    await user.click(await screen.findByRole("radio", { name: "Weekdays" }));
    for (const name of ["Mon", "Tue", "Wed", "Thu", "Fri"])
      await user.click(screen.getByRole("button", { name }));
    const enable = screen.getByRole("switch", { name: /Automatic runs/ });
    expect(enable).toBeDisabled();
    expect(screen.getByText(/Choose at least one weekday/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Sun" }));
    await user.click(screen.getByRole("button", { name: "Sat" }));
    fireEvent.change(screen.getByLabelText("Local time"), { target: { value: "06:15" } });
    await user.selectOptions(screen.getByRole("combobox", { name: "Time zone" }), "Asia/Tokyo");
    expect(screen.getByText(/First run .*06:15 .*Asia\/Tokyo/)).toBeVisible();
    expect(screen.getByText(/runs in the next 30 days/)).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
    await user.click(enable);
    expect(onChange.mock.calls[0][0]).toMatchObject({
      enabled: true, calendar: { time: "06:15", timeZone: "Asia/Tokyo", weekdays: [0, 6] },
    });
    expect(onChange.mock.calls[0][0]).not.toHaveProperty("intervalSeconds");
  });

  it("picks one date visually, keeps draft changes separate from notifications and allows interval edits", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const calendar = { date: "2092-01-19", time: "08:05", timeZone: "UTC" };
    const agent = createMockAgent({ mode: "read", scopes: [], schedule: {
      enabled: true, calendar, nextRunAt: "2092-01-19T08:05:00.000Z", organizationId: "org-tenant-1",
    } });
    renderWithAppState(<AgentScheduleCard agent={agent} onChange={onChange} />);
    expect(await screen.findByRole("radio", { name: "Once" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: calendar.date })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/1 run in total/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Next month" }));
    await user.click(screen.getByRole("button", { name: "2092-02-29" }));
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("switch", { name: "Notify on success" }));
    expect(onChange.mock.calls[0][0]).toMatchObject({ calendar, notifyOnSuccess: false });
    await user.click(screen.getByRole("button", { name: "Save schedule" }));
    expect(onChange.mock.calls[1][0].calendar).toEqual({ ...calendar, date: "2092-02-29" });
    await user.click(screen.getByRole("radio", { name: "Interval" }));
    await user.click(screen.getByRole("button", { name: "Save schedule" }));
    expect(onChange.mock.calls[2][0]).toMatchObject({ enabled: true, intervalSeconds: 3600 });
    expect(onChange.mock.calls[2][0]).not.toHaveProperty("calendar");
  });

  it("requires a future date and refuses missing daylight saving times", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithAppState(<AgentScheduleCard agent={createMockAgent({ mode: "read", scopes: [] })} onChange={onChange} />);
    await user.click(await screen.findByRole("radio", { name: "Once" }));
    const enable = screen.getByRole("switch", { name: /Automatic runs/ });
    expect(enable).toBeDisabled();
    const date = screen.getByLabelText("Run date", { selector: "input" });
    fireEvent.change(date, { target: { value: "2001-01-01" } });
    expect(screen.getByText(/Choose a future date/)).toBeVisible();
    await user.selectOptions(screen.getByRole("combobox", { name: "Time zone" }), "Europe/Berlin");
    fireEvent.change(date, { target: { value: "2092-03-30" } });
    fireEvent.change(screen.getByLabelText("Local time"), { target: { value: "02:30" } });
    expect(screen.getByText(/does not exist/)).toBeVisible();
    expect(enable).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
  });
});
