import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { REDACTION_CATEGORIES, type RedactionCategories, type RedactionSettings } from "@openadminos/agent-sdk";
import { expect, it, vi } from "vitest";
import { AnswerRedaction } from "./IntuneChat";
import Settings, { RedactionSettingsSection } from "./Settings";
import { AppShell } from "../components/AppShell";
import { deriveDataBoundary } from "../state/data-boundary";
import { createMockAppState, makeMockBridge, renderRoute, renderWithAppState } from "../test/test-utils";

const settings: RedactionSettings = {
  enabled: true, localModels: false,
  categories: Object.fromEntries(REDACTION_CATEGORIES.map(category => [category, category !== "posture"])) as RedactionCategories,
  locks: { enabled: true, localModels: true, categories: ["users"] },
};

it("reaches Redaction through both Settings and command search", async () => {
  const user = userEvent.setup();
  renderRoute(<AppShell><Settings /></AppShell>, {
    path: "/settings/:section?", route: "/settings/providers",
    bridge: makeMockBridge({}, createMockAppState({ redaction: settings })),
  });
  const search = await screen.findByRole("combobox", { name: "Search settings" });
  await user.type(search, "redaction");
  await user.click(screen.getByRole("option", { name: /^Redaction/ }));
  const target = screen.getByRole("region", { name: "Redaction" });
  await waitFor(() => expect(target).toHaveFocus());

  search.focus();
  await user.keyboard("{Control>}k{/Control}");
  const palette = await screen.findByRole("combobox", { name: "Search commands, agents, or pages" });
  await waitFor(() => expect(palette).toHaveFocus());
  await user.type(palette, "masking");
  await user.click(screen.getByRole("option", { name: /^Redaction/ }));
  await waitFor(() => expect(target).toHaveFocus());
});

it("shows a local pseudonym key and the prompt and system sent", () => {
  render(<AnswerRedaction disclosure={{
    calls: [{ prompt: "Check USER_1", system: "Only summarize the account." }, { prompt: "Check again" }],
    replacements: [{ token: "USER_1", value: "adele.vance@contoso.com" }],
  }} />);
  const summary = screen.getByText("1 value replaced · View what was sent");
  expect(summary.closest("details")).not.toHaveAttribute("open");
  fireEvent.click(summary);
  expect(summary.closest("details")).toHaveAttribute("open");
  expect(screen.getByRole("columnheader", { name: "Pseudonym" })).toBeVisible();
  expect(screen.getByRole("columnheader", { name: "Real value (on this device only)" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Call 1 of 2" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Call 2 of 2" })).toBeVisible();
  expect(screen.getByText("Check USER_1")).toBeVisible();
  expect(screen.getByText("Only summarize the account.")).toBeVisible();
  expect(screen.getByText("adele.vance@contoso.com")).toBeVisible();
});

it("shows managed locks and sends a category change through the desktop bridge", async () => {
  const app = createMockAppState({ redaction: settings });
  const setRedaction = vi.fn(async () => settings);
  renderWithAppState(<RedactionSettingsSection />, { bridge: makeMockBridge({ setRedaction }, app) });
  await screen.findByRole("heading", { name: "Redaction" });
  expect(screen.getByRole("heading", { name: "What gets replaced" })).toBeVisible();
  expect(screen.getAllByRole("listitem")).toHaveLength(5);
  expect(screen.getByRole("switch", { name: "Users" })).toBeDisabled();
  expect(screen.getByRole("switch", { name: "Redact for this organization" })).toBeDisabled();
  expect(screen.getByRole("switch", { name: "Also replace identifiers for local models" })).toBeDisabled();
  expect(screen.getAllByText("Set by your IT department")).toHaveLength(3);
  fireEvent.click(screen.getByRole("switch", { name: "Device names" }));
  await waitFor(() => expect(setRedaction).toHaveBeenCalledWith(expect.objectContaining({ setting: "devices", value: false })));
});

it("describes the effective organization choice in hosted model status", () => {
  const state = createMockAppState({
    providers: [{ id: "anthropic", name: "Claude Code", description: "", status: "connected", isLocal: false, models: ["contoso-fixture"] }],
    activeProviderId: "anthropic",
    redaction: settings,
  });
  expect(deriveDataBoundary(state)).toMatchObject({ redactionNote: "Selected identifiers replaced before sending" });
  expect(deriveDataBoundary({ ...state, redaction: { ...settings, enabled: false } })).toMatchObject({ redactionNote: "Identifier redaction off" });
});
