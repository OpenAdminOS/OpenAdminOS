import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ConfigureAgentModal } from "./ConfigureAgentModal";
import {
  createMockAgent, createMockAppState, makeMockBridge, mockTenant, renderRoute, renderWithAppState,
} from "../test/test-utils";
import AgentDetail from "../pages/AgentDetail";
import type { AgentTemplate, DirectoryLookup } from "../shared/openAdminOS";

const steps = {
  id: "steps", label: "Steps", type: "string", multiple: true, default: "baseline",
  options: [{ value: "baseline", label: "Baseline role" }, { value: "extra", label: "Approval policy" }],
} as const;
const when = { setting: "steps", includes: ["extra"] };
const group = { id: "group", label: "Approvers", type: "string", picker: "entra-group", showWhen: when, requiredWhen: when } as const;
const agent = createMockAgent({ name: "Fixture agent", slug: "fixture-agent", mode: "write" });
const manifest: AgentTemplate = {
  descriptor: { ...agent, mode: "write" }, skills: [],
  definition: { settings: [{ ...steps, options: [...steps.options] }, group], result: { summary: "Fixture" } },
};

it("keeps plain text and integer defaults visible as input hints", () => {
  const withDefaults: AgentTemplate = { ...manifest, definition: { ...manifest.definition, settings: [
    { id: "name", label: "Name", type: "string", default: "Contoso" },
    { id: "limit", label: "Limit", type: "integer", default: 10 },
  ] } };
  renderWithAppState(<ConfigureAgentModal open onClose={() => {}} agent={agent} manifest={withDefaults} onSave={vi.fn()} />);
  expect(screen.getByRole("textbox", { name: "Name" })).toHaveAttribute("placeholder", "default: Contoso");
  expect(screen.getByRole("spinbutton", { name: "Limit" })).toHaveAttribute("placeholder", "default: 10");
});

it("loads suggestions by selected steps and reuses them until the modal reopens", async () => {
  const user = userEvent.setup();
  const suggestAgentSettings = vi.fn(async () => ({ group: [{ id: "contoso-approvers", label: "Contoso Approvers" }] }));
  const bridge = makeMockBridge({ suggestAgentSettings }, createMockAppState({ activeTenantId: mockTenant.id }));
  const renderModal = (open: boolean) => <ConfigureAgentModal open={open} onClose={() => {}} agent={agent}
    manifest={manifest} precheck onSave={vi.fn()} />;
  const { rerender } = renderWithAppState(renderModal(true), { bridge });
  await waitFor(() => expect(suggestAgentSettings).toHaveBeenCalledWith(agent.slug, mockTenant.id, { steps: "baseline" }));
  await user.click(screen.getByRole("checkbox", { name: "Approval policy" }));
  await user.click(await screen.findByRole("button", { name: "Contoso Approvers" }));
  await user.click(screen.getByRole("checkbox", { name: "Approval policy" }));
  await user.click(screen.getByRole("checkbox", { name: "Approval policy" }));
  await waitFor(() => expect(suggestAgentSettings).toHaveBeenCalledWith(agent.slug, mockTenant.id, { steps: "baseline,extra" }));
  await user.click(await screen.findByRole("button", { name: "Remove Contoso Approvers" }));
  expect(await screen.findByRole("button", { name: "Contoso Approvers" })).toBeVisible();
  expect(suggestAgentSettings).toHaveBeenCalledTimes(2);
  rerender(renderModal(false));
  rerender(renderModal(true));
  await waitFor(() => expect(suggestAgentSettings).toHaveBeenCalledTimes(3));
});

it("shows default choices, validates only visible fields, and focuses a precheck refusal", async () => {
  const user = userEvent.setup();
  const onSave = vi.fn(async () => {});
  const bridge = makeMockBridge({
    precheckAgent: vi.fn(async () => ({ ok: false as const, error: { field: "group", message: "Add a second approver." } })),
    suggestAgentSettings: vi.fn(async () => ({ group: [{ id: "contoso-approvers", label: "Contoso Approvers" }] })),
  }, createMockAppState({ activeTenantId: mockTenant.id }));
  renderWithAppState(<ConfigureAgentModal open onClose={() => {}} agent={agent} manifest={manifest} precheck onSave={onSave} />, { bridge });
  expect(screen.getByText(/A default run prepares a plan for Baseline role/)).toBeInTheDocument();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  await user.click(screen.getByRole("checkbox", { name: "Approval policy" }));
  const picker = screen.getByRole("combobox", { name: /Approvers/ });
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(picker).toHaveAccessibleDescription("Choose or enter a value.");
  expect(bridge.precheckAgent).not.toHaveBeenCalled();
  await user.click(await screen.findByRole("button", { name: "Contoso Approvers" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Add a second approver.");
  await waitFor(() => expect(picker).toHaveFocus());
  expect(onSave).not.toHaveBeenCalled();
});

it.each([
  [{ status: "ok", items: [] }, undefined, /No matching groups/],
  [{ status: "consent", message: "Consent needed." }, "Grant read access", /Consent needed/],
  [{ status: "error", message: "Directory is unavailable." }, "Retry", /Directory is unavailable/],
] as const)("shows directory search feedback for %s", async (reply, action, message) => {
  const user = userEvent.setup();
  const bridge = makeMockBridge({ searchDirectory: vi.fn(async () => reply as DirectoryLookup) }, createMockAppState({ activeTenantId: mockTenant.id }));
  renderWithAppState(<ConfigureAgentModal open onClose={() => {}} agent={agent} manifest={manifest} onSave={vi.fn()} />, { bridge });
  await user.click(screen.getByRole("checkbox", { name: "Approval policy" }));
  await user.type(screen.getByRole("combobox", { name: /Approvers/ }), "contoso");
  expect(await screen.findByText(message)).toBeInTheDocument();
  if (action) expect(screen.getByRole("button", { name: action })).toBeVisible();
});

it.each([true, false])("selects search results with the keyboard or accepts a pasted ID, connected: %s", async (connected) => {
  const user = userEvent.setup();
  const onSave = vi.fn(async () => {});
  const bridge = makeMockBridge({ searchDirectory: vi.fn(async () => ({
    status: "ok" as const, items: [{ id: "contoso-approvers", label: "Contoso Approvers", detail: "Security group" }],
  })) }, createMockAppState({ activeTenantId: connected ? mockTenant.id : undefined, ...(connected ? {} : { tenants: [] }) }));
  renderWithAppState(<ConfigureAgentModal open onClose={() => {}} agent={agent} manifest={manifest} onSave={onSave} />, { bridge });
  await user.click(screen.getByRole("checkbox", { name: "Approval policy" }));
  const input = screen.getByRole("combobox", { name: /Approvers/ });
  await user.type(input, "contoso-approvers");
  if (connected) {
    await screen.findByRole("option", { name: /Contoso Approvers/ });
    await user.keyboard("{ArrowDown}{Enter}");
    expect(screen.getByRole("button", { name: "Remove Contoso Approvers" })).toBeVisible();
  } else {
    expect(screen.getByText(/Connect an organization to search groups/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Use ID" }));
    expect(bridge.searchDirectory).not.toHaveBeenCalled();
  }
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith({ steps: "baseline,extra", group: "contoso-approvers" }));
});

it("shows update notes and disables Start while precheck directs the admin to a setting", async () => {
  const user = userEvent.setup();
  const installed = { ...agent, settings: { steps: "extra" }, updateAvailable: {
    version: "2.0.0", manifestUrl: "https://contoso.invalid/manifest.yaml", manifestSha256: "0".repeat(64),
    changes: "Choose settings by name.",
  } };
  const refusal = { ok: false as const, error: { field: "group", message: "Add a second approver." } };
  let finishCheck: (result: typeof refusal) => void = () => undefined;
  const bridge = makeMockBridge({
    getAgentManifest: vi.fn(async () => ({ kind: "agent-template" as const, manifest, sourceText: "", settingsPrecheck: true })),
    precheckAgent: vi.fn(async (_slug, _tenant, values) => values?.group === "approver-group"
      ? { ok: true as const, actionsCount: 1, summary: "Ready", skipped: [] }
      : new Promise<typeof refusal>(resolve => { finishCheck = resolve; })),
  }, createMockAppState({ installedAgents: [installed] }));
  renderRoute(<AgentDetail />, { path: "/agents/:slug", route: "/agents/fixture-agent", bridge });
  expect(await screen.findByText(/Choose settings by name/)).toBeVisible();
  const [prepare, opener] = screen.getAllByRole("button", { name: /^(Prepare changes|Dry run)$/ });
  expect(prepare).toHaveTextContent("Prepare changes");
  expect(prepare).toHaveAttribute("data-variant", "primary");
  expect(opener).toHaveTextContent("Dry run");
  expect(opener).toHaveAttribute("data-variant", "secondary");
  await user.click(opener);
  const review = await screen.findByRole("dialog", { name: "Review dry run" });
  await waitFor(() => expect(within(review).getByRole("button", { name: "Close" })).toHaveFocus());
  expect(within(review).getByRole("button", { name: "Start dry run" })).toBeDisabled();
  finishCheck(refusal);
  expect(await within(review).findByRole("alert")).toHaveTextContent("Add a second approver.");
  const fix = within(review).getByRole("button", { name: "Fix in settings" });
  await waitFor(() => expect(fix).toHaveFocus());
  await user.click(fix);
  const picker = await screen.findByRole("combobox", { name: /Approvers/ });
  await waitFor(() => expect(picker).toHaveFocus());
  await user.type(picker, "approver-group");
  await user.click(screen.getByRole("button", { name: "Use ID" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Start dry run" })).toHaveFocus());
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(opener).toHaveFocus();
  expect(bridge.precheckAgent).toHaveBeenLastCalledWith(agent.slug, mockTenant.id, expect.objectContaining({ group: "approver-group" }));
  expect(bridge.startRun).not.toHaveBeenCalled();
});

it("shows only the hardener's declared read scopes when reviewing a dry run", async () => {
  const user = userEvent.setup();
  const read = "DeviceManagementRBAC.Read.All";
  const write = "DeviceManagementRBAC.ReadWrite.All";
  const installed = createMockAgent({
    name: "Intune RBAC Hardener", slug: "intune-rbac-hardener", mode: "write", scopes: [read, write],
    services: ["intune", "entra"],
  });
  const preview: AgentTemplate = {
    ...manifest,
    skills: [{ id: "roles", format: "graph", label: "Read roles", settings: {
      method: "GET", path: "/deviceManagement/roleDefinitions", scopes: [read],
    } }],
  };
  const bridge = makeMockBridge({
    getAgentManifest: vi.fn(async () => ({ kind: "agent-template" as const, manifest: preview, sourceText: "", settingsPrecheck: true })),
    precheckAgent: vi.fn(async () => ({ ok: true as const, actionsCount: 1, summary: "Ready", skipped: [] })),
  }, createMockAppState({ installedAgents: [installed] }));
  renderRoute(<AgentDetail />, { path: "/agents/:slug", route: "/agents/intune-rbac-hardener", bridge });
  await user.click(await screen.findByRole("button", { name: "Prepare changes" }));
  const live = await screen.findByRole("dialog", { name: "Review run" });
  expect(live).toHaveTextContent(write);
  await user.click(within(live).getByRole("button", { name: "Dry run" }));
  const dry = await screen.findByRole("dialog", { name: "Review dry run" });
  expect(dry).toHaveTextContent(read);
  expect(dry).not.toHaveTextContent(write);
  await waitFor(() => expect(within(dry).getByRole("button", { name: "Start dry run" })).toBeEnabled());
  expect(bridge.startRun).not.toHaveBeenCalled();
});
