import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { createMockAgent, createMockAppState, makeMockBridge, mockProviders, mockTenant, renderRoute, renderWithAppState } from "../test/test-utils";
import { SERVICE_PARTS, type OpenAdminOSApi, type PortableSkillStatus } from "../shared/openAdminOS";
import Agents from "./Agents";
import IntuneChat from "./IntuneChat";
import Office from "./Office";
import RunResult from "./RunResult";

const scope = "DeviceManagementManagedDevices.Read.All";
const sample = createMockAgent({ id: "sample", slug: "device-health-sample", name: "Device health · sample", mode: "read", scopes: [], services: [] });
const live = createMockAgent({ id: "live", slug: "intune-device-health", name: "Intune device health", mode: "read", scopes: [scope], services: ["intune"] });
const guest = { tenants: [], activeTenantId: undefined };
const ready: PortableSkillStatus = {
  ready: true, detail: "Isolated with bubblewrap.",
  files: [
    { name: "SKILL.md", content: "Choose only the requested checks." },
    { name: "scripts/compliance.ps1", content: "Write-Output '<div>plain text</div>'" },
  ],
};

function renderSkill(bridge: OpenAdminOSApi, route = "/agents") {
  renderWithAppState(
    <Routes>
      <Route path="/chat/:conversationId?" element={<IntuneChat />} />
      <Route path="/agents" element={<Agents />} />
      <Route path="/agents/:slug/confirm" element={<Agents startRunOnOpen />} />
      <Route path="/runs/:id" element={<p>Started the reviewed run</p>} />
    </Routes>,
    { bridge, route },
  );
}

describe("Portable PowerShell skill", () => {
  it("keeps the manual skills out of teammate assignments", async () => {
    const user = userEvent.setup();
    const state = createMockAppState({ installedAgents: [sample, live, createMockAgent()], office: { personas: [], missions: [] } });
    renderRoute(<Office />, { route: "/office?add=teammate", path: "/office", bridge: makeMockBridge({}, state) });
    const editor = within(await screen.findByRole("dialog", { name: "Add teammate" }));
    await user.click(editor.getByRole("button", { name: "Continue" }));
    expect(editor.getByRole("checkbox", { name: /Device Offboard/ })).toBeVisible();
    expect(editor.queryByRole("checkbox", { name: /device health/i })).toBeNull();
  });

  it.each(["moved to the cloud", "was removed"])("keeps the original question and blocks a rerun when the local model %s", async change => {
    const user = userEvent.setup();
    const question = "Which devices last synced over 90 days ago?";
    const state = createMockAppState({
      ...guest, installedAgents: [sample],
      providers: [{ ...mockProviders[0]!, ...(change === "was removed" ? {} : { models: ["llama3.1", "alias"], remoteModels: ["alias"] }) }, mockProviders[3]!],
      runs: [{
        id: "sample-run", agentSlug: sample.slug, status: "completed", queuedAt: "2026-12-10T00:00:00Z",
        providerId: "ollama", model: "alias", requireOnDeviceModel: true, ollamaCloud: false,
        inputSettings: { question }, steps: [], logs: [],
        result: {
          kind: "intune-device-health", sample: true, total: 0, asOf: "2026-12-10T00:00:00Z", tools: ["stale-sync"],
          staleSync: { days: 90, stale: 0, unknown: 0, devices: [] }, interpretation: "No devices were returned.",
        },
      }],
    });
    const bridge = makeMockBridge({}, state);
    renderWithAppState(
      <Routes>
        <Route path="/runs/:id" element={<RunResult />} />
        <Route path="/agents/:slug/confirm" element={<Agents startRunOnOpen />} />
      </Routes>,
      { route: "/runs/sample-run", bridge },
    );
    expect(await screen.findByText(question)).toBeVisible();
    expect(screen.queryByText(/Ollama Cloud/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Run again" }));
    const review = within(await screen.findByRole("dialog", { name: "Review run" }));
    expect(review.getByRole("textbox", { name: "Question for this run" })).toHaveValue(question);
    expect(review.getByRole("button", { name: "Start run" })).toBeDisabled();
    expect(review.queryByRole("option", { name: /alias|Codex/ })).toBeNull();
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("shows files, exports without installing and runs a reviewed sample question without a tenant", async () => {
    const user = userEvent.setup();
    const state = createMockAppState({ ...guest, installedAgents: [] });
    const bridge = makeMockBridge({
      getPortableSkillStatus: vi.fn(async () => ready),
      exportPortableSkill: vi.fn(async () => ({ canceled: false, directoryPath: "/sample/intune-device-health" })),
      installAgent: vi.fn(async () => ({ ...state, installedAgents: [sample] })),
    }, state);
    renderSkill(bridge);
    await user.click(await screen.findByRole("button", { name: "PowerShell skill" }));
    const skill = within(await screen.findByRole("dialog", { name: "Device health" }));
    expect(skill.getByRole("radio", { name: "Sample devices" })).toHaveAttribute("aria-checked", "true");
    expect(skill.queryByText(scope)).toBeNull();
    await user.click(await skill.findByText("SKILL.md", { selector: "summary" }));
    expect(skill.getByText(ready.files[0]!.content)).toBeVisible();
    await user.click(skill.getByText("scripts/compliance.ps1"));
    expect(skill.getByText(ready.files[1]!.content)).toBeVisible();
    await user.click(skill.getByRole("button", { name: "Export skill folder" }));
    expect(await skill.findByText("Exported to /sample/intune-device-health")).toBeVisible();
    expect(bridge.exportPortableSkill).toHaveBeenCalledOnce();
    expect(bridge.installAgent).not.toHaveBeenCalled();
    await user.click(skill.getByRole("button", { name: "Add and review" }));
    const review = within(await screen.findByRole("dialog", { name: "Review run" }));
    expect(bridge.installAgent).toHaveBeenCalledExactlyOnceWith(sample.slug);
    expect(bridge.startRun).not.toHaveBeenCalled();
    expect(review.getByText(/Built-in sample devices only/)).toBeVisible();
    expect(review.queryByText("Permissions")).toBeNull();
    expect(screen.queryByText("Schedule", { selector: "h2" })).toBeNull();
    expect(screen.queryByText("Report delivery")).toBeNull();
    const input = review.getByRole("textbox", { name: "Question for this run" });
    expect(input).toHaveValue("Which devices have not synced in 30 days?");
    expect(input).toHaveAttribute("maxlength", "500");
    const start = review.getByRole("button", { name: "Start run" });
    await user.clear(input);
    await user.type(input, "  ");
    expect(start).toBeDisabled();
    fireEvent.change(input, { target: { value: "x".repeat(501) } });
    expect(start).toBeDisabled();
    await user.click(review.getByRole("button", { name: "Check both" }));
    expect(input).toHaveValue("Which devices have not synced in 30 days? Include a compliance breakdown.");
    await user.click(review.getByRole("button", { name: "Compliance breakdown" }));
    expect(input).toHaveValue("How many devices are in each compliance state?");
    await user.click(start);
    expect(await screen.findByText("Started the reviewed run")).toBeVisible();
    expect(bridge.startRun).toHaveBeenCalledExactlyOnceWith(sample.slug, expect.objectContaining({
      skillQuestion: "How many devices are in each compliance state?", providerId: "ollama", model: "llama3.1",
      requireOnDeviceModel: true, expectNoTenant: true,
    }));
  });

  it("shows the live permission, skips duplicate installation and requires Intune before running", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, createMockAppState({ ...guest, installedAgents: [live] }));
    renderSkill(bridge);
    await user.click(await screen.findByRole("button", { name: "PowerShell skill" }));
    await user.click(screen.getByRole("radio", { name: "Intune devices" }));
    expect(screen.getByText(scope)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Review run" }));
    const review = within(await screen.findByRole("dialog", { name: "Review run" }));
    expect(review.getByRole("button", { name: "Start run" })).toBeDisabled();
    expect(review.getByRole("button", { name: "Connect Intune" })).toBeEnabled();
    expect(review.getByText(/Intune device IDs/)).toBeVisible();
    expect(bridge.installAgent).not.toHaveBeenCalled();
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("blocks execution until isolation succeeds, including after a failed retry", async () => {
    const user = userEvent.setup();
    const check = vi.fn<OpenAdminOSApi["getPortableSkillStatus"]>()
      .mockResolvedValueOnce({ ...ready, ready: false, detail: "Pull the pinned image.", setupCommand: "docker pull example" })
      .mockRejectedValueOnce(new Error("Docker is stopped."))
      .mockResolvedValue(ready);
    const bridge = makeMockBridge({ getPortableSkillStatus: check }, createMockAppState({ ...guest, installedAgents: [sample] }));
    renderSkill(bridge, `/agents/${sample.slug}/confirm`);
    const review = within(await screen.findByRole("dialog", { name: "Review run" }));
    const start = review.getByRole("button", { name: "Start run" });
    expect(start).toBeDisabled();
    await user.click(await review.findByRole("button", { name: "Copy setup command" }));
    expect(bridge.writeClipboardText).toHaveBeenCalledExactlyOnceWith("docker pull example");
    await user.click(review.getByRole("button", { name: "Retry check" }));
    expect(await review.findByText(/Docker is stopped/)).toBeVisible();
    expect(start).toBeDisabled();
    await user.click(review.getByRole("button", { name: "Retry check" }));
    await waitFor(() => expect(start).toBeEnabled());
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("excludes hosted and paired models and allows an explicit local choice for one run", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, createMockAppState({
      installedAgents: [live],
      tenants: [{ ...mockTenant, grantedScopes: SERVICE_PARTS.find(part => part.id === "intune.devices")!.scopes.map(entry => `graph:${entry.name}`) }],
      providers: [
        { ...mockProviders[0]!, models: ["cloud-alias", "llama3.1"], remoteModels: ["cloud-alias"] },
        { ...mockProviders[0]!, id: "machines", name: "Paired computer", models: ["paired"] },
        mockProviders[3]!,
      ],
      activeModelByProviderId: { ollama: "cloud-alias" },
    }));
    renderSkill(bridge, `/agents/${live.slug}/confirm`);
    const review = within(await screen.findByRole("dialog", { name: "Review run" }));
    expect(review.getByText("Choose an on-device model", { selector: "div" })).toBeVisible();
    const start = review.getByRole("button", { name: "Start run" });
    expect(start).toBeDisabled();
    const models = review.getByRole("combobox", { name: "On-device model" });
    expect(within(models).getAllByRole("option").map(option => option.textContent)).toEqual(["Choose an on-device model", "Ollama · llama3.1"]);
    await user.selectOptions(models, "Ollama · llama3.1");
    expect(start).toBeEnabled();
    await user.click(start);
    await waitFor(() => expect(bridge.startRun).toHaveBeenCalledExactlyOnceWith(live.slug, expect.objectContaining({
      tenantId: mockTenant.id, requireOnDeviceModel: true, providerId: "ollama", model: "llama3.1", expectedOllamaCloud: false,
    })));
    expect(bridge.setActiveModel).not.toHaveBeenCalled();
  });

  it.each(["moved to the cloud", "was removed", "could not be rechecked"])("requires a fresh model choice when an alias %s after review", async change => {
    const user = userEvent.setup();
    const question = "Which devices were offline for 45 days?";
    const provider = { ...mockProviders[0]!, models: ["llama3.1", "alias"] };
    let state = createMockAppState({
      ...guest, installedAgents: [sample], providers: [provider], activeModelByProviderId: { ollama: "alias" },
    });
    let finishRecheck!: () => void;
    const checking = new Promise<void>(resolve => { finishRecheck = resolve; });
    const bridge = makeMockBridge({
      getAppState: vi.fn(async () => state),
      recheckProvider: vi.fn(async () => {
        await checking;
        if (change === "could not be rechecked") throw new Error("Ollama is unavailable.");
        state = { ...state, providers: [change === "was removed" ? { ...provider, models: ["llama3.1"] } : { ...provider, remoteModels: ["alias"] }] };
      }),
      refreshProviders: vi.fn(async () => {
        state = { ...state, providers: [{ ...provider, models: ["llama3.1"] }] };
      }),
    }, state);
    vi.mocked(bridge.startRun).mockRejectedValueOnce(new Error("Could not verify the selected model on this device."));
    renderSkill(bridge, `/agents/${sample.slug}/confirm`);
    const review = within(await screen.findByRole("dialog", { name: "Review run" }));
    const input = review.getByRole("textbox", { name: "Question for this run" });
    const start = review.getByRole("button", { name: "Start run" });
    await user.clear(input);
    await user.type(input, question);
    expect(review.getByText("Your question and the results stay on this device.")).toBeVisible();
    await user.click(start);
    expect(await review.findByText(/Could not verify the selected model/)).toBeVisible();
    expect(bridge.recheckProvider).toHaveBeenCalledExactlyOnceWith("ollama");
    expect(bridge.refreshProviders).not.toHaveBeenCalled();
    expect(review.queryByText("Your question and the results stay on this device.")).toBeNull();
    expect(review.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(start).toBeDisabled();
    finishRecheck();
    if (change === "could not be rechecked") {
      expect(await review.findByText(/Ollama is unavailable/)).toBeVisible();
      expect(review.queryByRole("option", { name: /alias/ })).toBeNull();
      await user.click(review.getByRole("button", { name: "Open provider settings" }));
      const settings = within(await screen.findByRole("dialog", { name: "Provider settings" }));
      await user.click(settings.getByRole("button", { name: "Refresh providers" }));
      await user.click(settings.getByRole("button", { name: "Return to run review" }));
    }
    const refreshed = within(await screen.findByRole("dialog", { name: "Review run" }));
    const models = await refreshed.findByRole("combobox", { name: "On-device model" });
    expect(models).toHaveDisplayValue("Choose an on-device model");
    expect(refreshed.queryByRole("option", { name: /alias/ })).toBeNull();
    const retry = refreshed.getByRole("button", { name: "Start run" });
    expect(retry).toBeDisabled();
    expect(refreshed.getByRole("textbox", { name: "Question for this run" })).toHaveValue(question);
    await user.selectOptions(models, "Ollama · llama3.1");
    expect(retry).toBeEnabled();
    await user.click(retry);
    expect(await screen.findByText("Started the reviewed run")).toBeVisible();
    expect(bridge.startRun).toHaveBeenLastCalledWith(sample.slug, expect.objectContaining({
      providerId: "ollama", model: "llama3.1", expectedOllamaCloud: false, requireOnDeviceModel: true, skillQuestion: question,
    }));
  });

  it("offers provider setup without sending a question to a hosted model", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, createMockAppState({
      ...guest, installedAgents: [sample], activeProviderId: "openai", providers: [mockProviders[3]!],
    }));
    renderSkill(bridge, `/agents/${sample.slug}/confirm`);
    const review = within(await screen.findByRole("dialog", { name: "Review run" }));
    expect(review.getByRole("button", { name: "Start run" })).toBeDisabled();
    await user.click(review.getByRole("button", { name: "Open provider settings" }));
    const settings = within(await screen.findByRole("dialog", { name: "Provider settings" }));
    expect(settings.getByRole("button", { name: "Refresh providers" })).toBeEnabled();
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it.each([
    { agent: sample, action: "Send" },
    { agent: live, action: "Enter" },
    { agent: sample, action: "select then Enter" },
  ])("closes the picker and prefills a slash command question for $agent.slug with $action", async ({ agent, action }) => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, createMockAppState({ ...guest, installedAgents: [agent] }));
    renderSkill(bridge, "/chat");
    const input = await screen.findByRole("combobox", { name: /Ask about your Microsoft 365 tenant/ });
    if (action === "select then Enter") {
      await user.type(input, "/device-h");
      await user.click(screen.getByRole("option", { name: /Device health/ }));
    } else {
      await user.type(input, `/${agent.slug} `);
    }
    expect(input).toHaveAttribute("aria-expanded", "false");
    await user.type(input, "Show devices offline for 45 days");
    expect(screen.queryByRole("listbox", { name: "Agents and saved queries" })).toBeNull();
    if (action === "Send") await user.click(screen.getByRole("button", { name: "Send" }));
    else await user.keyboard("{Enter}");
    const review = within(await screen.findByRole("dialog", { name: "Review run" }));
    expect(review.getByRole("textbox", { name: "Question for this run" })).toHaveValue("Show devices offline for 45 days");
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("prefills the user question which led to an agent suggestion", async () => {
    const user = userEvent.setup();
    const conversation = { id: "skill-chat", title: "Device health", tenantId: mockTenant.id, scopeKind: "single-tenant" as const,
      createdAt: "2026-10-31T12:00:00Z", updatedAt: "2026-10-31T12:00:00Z" };
    const common = { conversationId: conversation.id, status: "completed" as const, createdAt: conversation.createdAt };
    const question = "Which devices have not checked in for 60 days?";
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [conversation]),
      getIntuneChatMessages: vi.fn(async () => [
        { ...common, id: "user", role: "user" as const, content: question },
        { ...common, id: "assistant", role: "assistant" as const, content: "Review this installed skill.",
          agentSuggestions: [{ agentSlug: live.slug, agentName: live.name, mode: "read" as const, reason: "Device investigation", confidence: 1, scopes: live.scopes }] },
      ]),
    }, createMockAppState({ installedAgents: [live] }));
    renderSkill(bridge, "/chat/skill-chat");
    await user.click(await screen.findByRole("button", { name: "Run agent" }));
    const review = within(await screen.findByRole("dialog", { name: "Review run" }));
    expect(review.getByRole("textbox", { name: "Question for this run" })).toHaveValue(question);
    expect(bridge.startRun).not.toHaveBeenCalled();
  });
});
