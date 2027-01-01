import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Link, Route, Routes, useLocation } from "react-router";
import { HostedRedactionResidueError } from "@openadminos/runtime";

import IntuneChat, { ChatAnswerTable, createHostedBatchProviderConsent } from "./IntuneChat";
import Agents from "./Agents";
import { AppShell } from "../components/AppShell";
import { ConversationWorkspaceProvider, DataBoundaryProvider, useAppState, useConversations } from "../state";
import {
  createAwaitingConfirmationRun,
  createMockAgent,
  createMockAppState,
  createMockMcpServers,
  makeMockBridge,
  mockProviders,
  mockTenant,
  renderRoute,
  renderWithAppState,
} from "../test/test-utils";
import type {
  IntuneChatStep,
  IntuneChatStreamEvent,
  GraphCacheStatus,
  IntuneChatConversation,
  IntuneChatMessage,
  MultiTenantChatJob,
  OpenAdminOSApi,
  ProviderSummary,
  SendIntuneChatMessageResult,
  WorkspaceDetail,
} from "../shared/openAdminOS";
import { partIdsFor, requestedScopes } from "../shared/openAdminOS";
import { chatDraftKey, chatDraftSlot, writeChatDraft } from "../shared/chat-drafts";
import { rememberHostedChatConsent } from "../shared/hosted-chat-consent";
import { CHAT_COPY, FIRST_RUN_CHAT_COPY, NOT_CONNECTED_COPY, PROVIDER_DETECTION_COPY } from "../copy";

const LOCAL_NO_TENANT = "Local model. No organization. Questions and answers stay on this device.";

function LocationProbe() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}

it("revalidates and focuses each search target, including another turn in the open conversation", async () => {
  const user = userEvent.setup();
  const now = "2026-11-05T06:00:00.000Z";
  const conversation = { id: "active", tenantId: mockTenant.id, title: "Review", createdAt: now, updatedAt: now };
  const getIntuneChatMessages = vi.fn(async (): Promise<IntuneChatMessage[]> => [
    { id: "turn-a", conversationId: "active", role: "user", content: "Check devices", status: "completed", createdAt: now },
    { id: "turn-b", conversationId: "active", role: "assistant", content: "Device report", status: "completed", createdAt: now },
  ]);
  const bridge = makeMockBridge({ listIntuneChatConversations: async () => [conversation], getIntuneChatMessages });
  renderRoute(<>
    <IntuneChat />
    <Link to="/chat/active?message=turn-b">Next match</Link>
    <Link to="/chat/active?message=gone">Missing match</Link>
  </>, { path: "/chat/:conversationId?", route: "/chat/active?message=turn-a", bridge });
  await waitFor(() => expect(document.activeElement).toHaveAttribute("data-message-id", "turn-a"));
  getIntuneChatMessages.mockClear();
  await user.click(screen.getByText("Next match"));
  await waitFor(() => expect(document.activeElement).toHaveAttribute("data-message-id", "turn-b"));
  expect(getIntuneChatMessages).toHaveBeenCalledWith("active");
  await user.click(screen.getByText("Missing match"));
  expect(await screen.findByText("This message is no longer available. Search again.")).toBeVisible();
  await user.click(screen.getByText("Next match"));
  await waitFor(() => expect(document.activeElement).toHaveAttribute("data-message-id", "turn-b"));
  expect(screen.queryByText("This message is no longer available. Search again.")).toBeNull();
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
});

describe("IntuneChat guest exploration", () => {

  it("shows the new conversation title as text, not an empty rename field", async () => {
    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge: makeMockBridge({}, createMockAppState()),
    });

    expect(await screen.findByRole("heading", { name: "Contoso IT" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Conversation title" })).not.toBeInTheDocument();
  });

});

describe("IntuneChat with nothing connected (SPEC.md 4a, 2026-11-08)", () => {
  const DEVICE_QUESTION = "Which devices have not synced in 30 days?";
  const guestState = (overrides: Parameters<typeof createMockAppState>[0] = {}) =>
    createMockAppState({ tenants: [], activeTenantId: undefined, mcpServers: createMockMcpServers(), ...overrides });
  const guestConversation: IntuneChatConversation = {
    id: "conversation-guest", title: DEVICE_QUESTION, createdAt: "2026-11-08T09:00:00.000Z", updatedAt: "2026-11-08T09:00:01.000Z", scopeKind: "single-tenant",
  };
  const cardMessages: IntuneChatMessage[] = [
    { id: "user-g", conversationId: guestConversation.id, role: "user", content: DEVICE_QUESTION, status: "completed", createdAt: guestConversation.createdAt },
    {
      id: "assistant-g", conversationId: guestConversation.id, role: "assistant", status: "completed", createdAt: guestConversation.updatedAt, questionKind: "tenant",
      content: "This needs Intune. No organization is active, so no tenant data was read. Connect Intune to answer it. Your question is kept.",
      notConnected: { reason: "no-tenant", partIds: ["intune.devices"] },
    },
  ];
  const cardBridge = (overrides: Partial<OpenAdminOSApi> = {}, state = guestState()) =>
    makeMockBridge(
      {
        listIntuneChatConversations: vi.fn(async () => [guestConversation]),
        getIntuneChatMessages: vi.fn(async () => cardMessages),
        ...overrides,
      },
      state,
    );

  it.each([
    ["", ""],
    ["Partial response.\n\n", ""],
    ["Partial response.\n\n", "\n\nOpen the cached results below or export them as CSV."],
  ])("separates provider failures from streamed text and notices (%s, %s)", async (partial, notice) => {
    const error = "The model stopped. Check the provider and try again.";
    const content = partial + "The selected LLM provider failed while answering this chat message. " + error + notice;
    const bridge = cardBridge({ getIntuneChatMessages: async () => [
      cardMessages[0]!, { ...cardMessages[1]!, status: "failed", error, content, notConnected: undefined },
    ] });
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: `/chat/${guestConversation.id}`, bridge });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(error);
    expect(alert).not.toHaveTextContent("Partial response.");
    if (partial) expect(screen.getByText("Partial response.")).toBeVisible();
    if (notice) expect(screen.getByText(notice.trim())).toBeVisible();
  });

  it("drops a late preview when the question has been cleared", async () => {
    const user = userEvent.setup();
    let finish!: (value: { reachesModel: boolean }) => void;
    const preview = new Promise<{ reachesModel: boolean }>((resolve) => { finish = resolve; });
    const bridge = makeMockBridge({ previewIntuneChatSend: vi.fn(() => preview) }, guestState({ activeProviderId: "openai" }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    const composer = await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel });
    await user.type(composer, "Explain Autopatch rings{Enter}");
    expect(bridge.previewIntuneChatSend).toHaveBeenCalledOnce();
    await user.clear(composer);
    await act(async () => finish({ reachesModel: true }));
    expect(screen.queryByRole("button", { name: "Send through Codex" })).toBeNull();
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  });

  it("announces a blocked hosted request as an error in the transcript", async () => {
    const error = new HostedRedactionResidueError("Claude Code").message;
    const getIntuneChatMessages = vi.fn(async (): Promise<IntuneChatMessage[]> => [
      cardMessages[0]!,
      { ...cardMessages[1]!, status: "failed", content: error, error, notConnected: undefined },
    ]);
    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: `/chat/${guestConversation.id}`,
      bridge: cardBridge({ getIntuneChatMessages }),
    });
    expect(await screen.findByText(error)).toHaveAttribute("role", "alert");
  });

  it("opens with two columns of starters and reference suggestions, the destination once, and no setup dialog", async () => {
    const bridge = makeMockBridge({}, guestState());
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });

    expect(await screen.findByRole("heading", { name: FIRST_RUN_CHAT_COPY.homeTitle })).toBeInTheDocument();
    // The model line is gone; the composer's model menu and the line under it say it (design round, C).
    expect(screen.queryByText(/^Answering with/)).toBeNull();
    const starters = within(screen.getByRole("group", { name: FIRST_RUN_CHAT_COPY.startersLabel }));
    expect(starters.getByRole("heading", { name: "Works now" })).toBeInTheDocument();
    const needs = starters.getByRole("heading", { name: /Needs Intune/ }).closest("section")!;
    expect(within(needs).getAllByRole("button").length).toBeGreaterThan(0);
    expect(starters.queryByText("Needs Entra")).toBeNull();
    expect(screen.getByText("Questions go to learn.microsoft.com")).toBeInTheDocument();
    expect(screen.getByText("Questions go to www.kqlsearch.com")).toBeInTheDocument();
    expect(screen.queryByText("Questions go to www.intuneautomation.com")).toBeNull();
    expect(screen.getByText(/4 more in the/)).toBeInTheDocument();
    const privacy = screen.getByRole("button", { name: "Local model · Processing stays on this device. Privacy details" });
    const panel = document.getElementById(privacy.getAttribute("popovertarget")!);
    expect(panel).toHaveTextContent(LOCAL_NO_TENANT);
    expect(privacy).not.toHaveTextContent(LOCAL_NO_TENANT);
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveAttribute("placeholder", FIRST_RUN_CHAT_COPY.placeholderNoTenant);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(bridge.installMcpServer).not.toHaveBeenCalled();
  });

  it("adds a reference only through the Marketplace install review", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, guestState());
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });

    await user.click(await screen.findByRole("button", { name: "Add Microsoft Learn" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(/I understand that words from my question can be sent to learn\.microsoft\.com/)).toBeInTheDocument();
    expect(bridge.installMcpServer).not.toHaveBeenCalled();
  });

  it("sends a docs starter at once with no tenant, no setup dialog and no hosted confirmation", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, guestState());
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });

    await user.click(await screen.findByRole("button", { name: /Write a KQL query for failed sign-ins/ }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce());
    const input = vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]![0];
    expect(input).toMatchObject({ content: FIRST_RUN_CHAT_COPY.worksNowStarters[0] });
    expect(input.hostedProviderConsent).toBeUndefined();
    expect(screen.queryByRole("heading", { name: "Connect a Microsoft 365 tenant" })).not.toBeInTheDocument();
    expect(bridge.connectTenant).not.toHaveBeenCalled();
  });

  it("shows the not-connected card with the part, its exact permissions and the sign-in scopes", async () => {
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: `/chat/${guestConversation.id}`, bridge: cardBridge() });

    expect(await screen.findByRole("heading", { name: "This needs Intune" })).toBeInTheDocument();
    expect(screen.getByText(DEVICE_QUESTION)).toBeInTheDocument();
    // The permissions sit in a quieter disclosure, grouped by part (design round, E).
    expect(screen.getByText(/^\d+ read-only Microsoft Graph permissions$/).closest("details")).not.toHaveAttribute("open");
    const permissions = within(screen.getByRole("list", { name: "Permissions", hidden: true }));
    expect(permissions.getByText("Devices and configuration")).toBeInTheDocument();
    const listed = permissions.getAllByText(/\./).map((node) => node.textContent ?? "").join(", ") + ", " + (permissions.getByText(/openid/).textContent ?? "");
    for (const scope of ["DeviceManagementManagedDevices.Read.All", "DeviceManagementConfiguration.Read.All", "Device.Read.All", "openid", "profile", "offline_access", "User.Read"]) {
      expect(listed).toContain(scope);
    }
    expect(screen.queryByText(/Other Intune parts/)).toBeNull();
    // Actions in weight order: Connect, own registration, Ask an admin.
    const actions = screen.getAllByRole("button").filter((button) => ["Connect Intune", NOT_CONNECTED_COPY.ownRegistration, NOT_CONNECTED_COPY.askAdmin].includes(button.textContent ?? ""));
    expect(actions.map((button) => button.textContent)).toEqual(["Connect Intune", NOT_CONNECTED_COPY.ownRegistration, NOT_CONNECTED_COPY.askAdmin]);
    expect(screen.getByText(NOT_CONNECTED_COPY.fine)).toBeInTheDocument();
  });

  it("connects with the part preselected and the app choice open, then asks again only when chosen", async () => {
    const user = userEvent.setup();
    const connectTenant = vi.fn(async () => createMockAppState());
    const bridge = cardBridge({ connectTenant });
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: `/chat/${guestConversation.id}`, bridge });

    await user.click(await screen.findByRole("button", { name: "Connect Intune" }));
    expect(await screen.findByRole("heading", { name: "Connect a Microsoft 365 tenant" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "OpenAdminOS app" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "Your own app registration" })).not.toBeChecked();
    await user.click(screen.getByRole("radio", { name: "OpenAdminOS app" }));
    await user.click(await screen.findByRole("button", { name: /Approve \d+ read scopes and continue to Microsoft/ }));
    await waitFor(() => expect(connectTenant).toHaveBeenCalledWith({ partIds: ["intune.devices"] }));
    await user.click(await screen.findByRole("button", { name: "Done" }));

    expect(await screen.findByText("Intune connected for Contoso IT")).toBeInTheDocument();
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: NOT_CONNECTED_COPY.askAgain }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce());
    expect(vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]![0]).toMatchObject({ content: DEVICE_QUESTION, conversationId: guestConversation.id });
  });

  it("opens the own registration path from the card", async () => {
    const user = userEvent.setup();
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: `/chat/${guestConversation.id}`, bridge: cardBridge() });

    await user.click(await screen.findByRole("button", { name: NOT_CONNECTED_COPY.ownRegistration }));
    expect(await screen.findByRole("radio", { name: "Your own app registration" })).toBeChecked();
  });

  it("copies a message with the admin consent link for the listed permissions", async () => {
    const user = userEvent.setup();
    const bridge = cardBridge();
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: `/chat/${guestConversation.id}`, bridge });

    await user.click(await screen.findByRole("button", { name: NOT_CONNECTED_COPY.askAdmin }));
    await waitFor(() => expect(bridge.writeClipboardText).toHaveBeenCalledOnce());
    const message = vi.mocked(bridge.writeClipboardText).mock.calls[0]![0] as string;
    const link = message.match(/https:\/\/login\.microsoftonline\.com\/\S+/)?.[0];
    expect(link).toBeDefined();
    const url = new URL(link!);
    expect(url.pathname).toBe("/organizations/v2.0/adminconsent");
    expect(url.searchParams.get("client_id")).toBe("d1de0a94-f67a-421d-8804-a235955ffd69");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost");
    expect(url.searchParams.get("scope")?.split(" ")).toEqual(expect.arrayContaining([
      "openid", "profile", "offline_access", "https://graph.microsoft.com/User.Read", "https://graph.microsoft.com/DeviceManagementManagedDevices.Read.All",
    ]));
    expect(message).toMatch(/Cloud Application Administrator/);
    expect(message).not.toMatch(/ - | – | — /);
  });

  it("shows the scan's choice list with no model, never preselects a hosted tool, and keeps the draft on Send", async () => {
    const user = userEvent.setup();
    const providers = mockProviders.map((provider) => (provider.id === "ollama" ? { ...provider, status: "not-installed" as const } : provider));
    const bridge = makeMockBridge({}, guestState({ providers }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });

    expect(await screen.findByRole("heading", { name: FIRST_RUN_CHAT_COPY.modelChoiceTitle })).toBeInTheDocument();
    // The same list as the first-launch scan (design round, B): local first, hosted rows say where prompts go.
    const group = screen.getByRole("radiogroup", { name: FIRST_RUN_CHAT_COPY.modelChoiceTitle });
    expect(within(group).getByRole("radio", { name: /^Ollama/ })).toBeChecked();
    expect(within(group).getByRole("radio", { name: /^Codex/ })).not.toBeChecked();
    expect(within(group).getByText("Prompts leave this device through Codex; location set by your account")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Get OpenAdmin 8B" })).toBeInTheDocument();
    expect(bridge.setActiveProvider).not.toHaveBeenCalled();
    const composer = screen.getByRole("combobox", { name: CHAT_COPY.composerLabel });
    expect(composer).toHaveAttribute("placeholder", FIRST_RUN_CHAT_COPY.placeholderNoModel);
    await user.type(composer, "Explain Autopatch rings");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(FIRST_RUN_CHAT_COPY.noModelSendNotice)).toBeInTheDocument();
    expect(composer).toHaveValue("Explain Autopatch rings");
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(within(group).getByRole("radio", { name: /^Codex/ }));
    await user.click(screen.getByRole("button", { name: "Use Codex" }));
    await waitFor(() => expect(bridge.setActiveProvider).toHaveBeenCalledWith("openai"));
  });

  it("offers no sample data in the model choice (maintainer decision, 2026-11-09)", async () => {
    const providers = mockProviders.map((provider) => (provider.id === "ollama" ? { ...provider, status: "not-installed" as const } : provider));
    const bridge = makeMockBridge({}, guestState({ providers }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });

    expect(await screen.findByRole("heading", { name: FIRST_RUN_CHAT_COPY.modelChoiceTitle })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /sample data/i })).toBeNull();
  });

  it("offers LM Studio without a loaded model as a recovery, and checks providers again in place (PR #175 onboarding round review, 3)", async () => {
    const user = userEvent.setup();
    const providers = mockProviders.map((provider) =>
      provider.id === "lm-studio"
        ? { ...provider, status: "connected" as const, installed: true, models: [] }
        : provider.isLocal
          ? { ...provider, status: "not-installed" as const, installed: false, models: [] }
          : { ...provider, status: "not-installed" as const },
    );
    const refreshProviders = vi.fn(async () => undefined);
    const recheckProvider = vi.fn(async (_id: string) => undefined);
    const bridge = makeMockBridge({ refreshProviders, recheckProvider }, guestState({ providers, activeProviderId: "lm-studio" }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });

    const row = await screen.findByRole("radio", { name: /^LM Studio/ });
    expect(row.closest("label")).toHaveTextContent("No model yet");
    expect(row.closest("label")).toHaveTextContent("Load a model in LM Studio, then scan again.");
    await user.click(row);
    await user.click(screen.getByRole("button", { name: "Scan again" }));
    // Only this provider, never the full refresh that contacts endpoints outside this device (PR #204 review rounds 2 and 3).
    await waitFor(() => expect(recheckProvider).toHaveBeenCalledWith("lm-studio"));
    expect(refreshProviders).not.toHaveBeenCalled();
  });

  it("announces readiness and focuses the composer when Retry closes the model choice", async () => {
    const user = userEvent.setup();
    const activeProvider = mockProviders.find((provider) => provider.id === "ollama")!;
    const providers = mockProviders.map((provider) => provider.id === "ollama"
      ? { ...provider, status: "error" as const, models: [], checkFailed: true, detail: "Ollama timed out." }
      : provider);
    let state = guestState({ providers, activeProviderId: "ollama" });
    const recheckProvider = vi.fn(async () => {
      state = { ...state, providers: providers.map((provider) => provider.id === "ollama" ? activeProvider : provider) };
    });
    const bridge = makeMockBridge({ getAppState: vi.fn(async () => state), recheckProvider }, state);
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });

    const retry = await screen.findByRole("button", { name: "Check Ollama again" });
    retry.focus();
    await user.keyboard("{Enter}");
    expect(recheckProvider).toHaveBeenCalledWith("ollama");
    await waitFor(() => expect(screen.queryByRole("heading", { name: FIRST_RUN_CHAT_COPY.modelChoiceTitle })).toBeNull());
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveFocus();
    expect(screen.getByText("Ollama is ready. You can send a message.")).toHaveAttribute("role", "status");
  });

  it("keeps focus where the admin moved it while Retry ran, and still announces readiness (PR #206 review round 1)", async () => {
    const activeProvider = mockProviders.find((provider) => provider.id === "ollama")!;
    const providers = mockProviders.map((provider) => provider.id === "ollama"
      ? { ...provider, status: "error" as const, models: [], checkFailed: true, detail: "Ollama timed out." }
      : provider);
    let state = guestState({ providers, activeProviderId: "ollama" });
    let finish: () => void = () => undefined;
    const recheckProvider = vi.fn(() => new Promise<void>((resolve) => {
      finish = () => {
        state = { ...state, providers: providers.map((provider) => provider.id === "ollama" ? activeProvider : provider) };
        resolve();
      };
    }));
    const bridge = makeMockBridge({ getAppState: vi.fn(async () => state), recheckProvider }, state);
    renderRoute(<><IntuneChat /><button type="button">Elsewhere</button></>, { path: "/chat/:conversationId?", route: "/chat", bridge });

    await userEvent.click(await screen.findByRole("button", { name: "Check Ollama again" }));
    await waitFor(() => expect(recheckProvider).toHaveBeenCalledWith("ollama"));
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    elsewhere.focus();
    finish();
    await waitFor(() => expect(screen.queryByRole("heading", { name: FIRST_RUN_CHAT_COPY.modelChoiceTitle })).toBeNull());
    expect(await screen.findByText("Ollama is ready. You can send a message.")).toHaveAttribute("role", "status");
    expect(elsewhere).toHaveFocus();
  });

  it("announces readiness and focuses the composer when Start or Scan again closes the model choice (PR #206 review round 1, Muse)", async () => {
    const user = userEvent.setup();
    const ready = mockProviders.find((provider) => provider.id === "ollama")!;
    const stopped = mockProviders.map((provider) => provider.id === "ollama"
      ? { ...provider, status: "available" as const, installed: true, models: [], defaultModel: undefined }
      : provider);
    let state = guestState({ providers: stopped, activeProviderId: "ollama" });
    const nowReady = () => {
      state = { ...state, providers: stopped.map((provider) => provider.id === "ollama" ? ready : provider) };
    };
    const startLocalRuntime = vi.fn(async () => {
      nowReady();
      return { started: true };
    });
    const bridge = makeMockBridge({
      getAppState: vi.fn(async () => state),
      startLocalRuntime,
      setActiveProvider: vi.fn(async (id: ProviderSummary["id"]) => ({ ...state, activeProviderId: id })),
    }, state);
    const view = renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    await user.click(await screen.findByRole("button", { name: "Start Ollama" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: FIRST_RUN_CHAT_COPY.modelChoiceTitle })).toBeNull());
    expect(startLocalRuntime).toHaveBeenCalledWith("ollama");
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveFocus();
    expect(screen.getByText("Ollama is ready. You can send a message.")).toHaveAttribute("role", "status");
    view.unmount();

    // Scan again: LM Studio without a loaded model, which then has one.
    const lmReady = { ...mockProviders.find((provider) => provider.id === "lm-studio")!, status: "connected" as const, installed: true, models: ["qwen3-8b"], defaultModel: "qwen3-8b" };
    const lmEmpty = { ...lmReady, models: [], defaultModel: undefined };
    state = guestState({ providers: mockProviders.map((provider) => provider.id === "lm-studio" ? lmEmpty : provider), activeProviderId: "lm-studio" });
    const recheckProvider = vi.fn(async () => {
      state = { ...state, providers: state.providers.map((provider) => provider.id === "lm-studio" ? lmReady : provider) };
    });
    const rescanBridge = makeMockBridge({ getAppState: vi.fn(async () => state), recheckProvider }, state);
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge: rescanBridge });
    await user.click(await screen.findByRole("radio", { name: /^LM Studio/ }));
    await user.click(screen.getByRole("button", { name: "Scan again" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: FIRST_RUN_CHAT_COPY.modelChoiceTitle })).toBeNull());
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveFocus();
    expect(screen.getByText("LM Studio is ready. You can send a message.")).toHaveAttribute("role", "status");
  });

  it("drops the readiness line when Chat switches to another ready provider, and does not bring it back (PR #206 review round 2)", async () => {
    const user = userEvent.setup();
    const ollama = mockProviders.find((provider) => provider.id === "ollama")!;
    const lmStudio = { ...mockProviders.find((provider) => provider.id === "lm-studio")!, status: "connected" as const, installed: true, models: ["qwen3-8b"], defaultModel: "qwen3-8b" };
    const providers = mockProviders.map((provider) => provider.id === "ollama"
      ? { ...provider, status: "error" as const, models: [], checkFailed: true, detail: "Ollama timed out." }
      : provider.id === "lm-studio" ? lmStudio : provider);
    let state = guestState({ providers, activeProviderId: "ollama" });
    let changed: () => void = () => undefined;
    const recheckProvider = vi.fn(async () => {
      state = { ...state, providers: providers.map((provider) => provider.id === "ollama" ? ollama : provider) };
    });
    const bridge = makeMockBridge({
      getAppState: vi.fn(async () => state),
      recheckProvider,
      onAppStateChanged: vi.fn((listener: () => void) => {
        changed = listener;
        return () => undefined;
      }),
    }, state);
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    await user.click(await screen.findByRole("button", { name: "Check Ollama again" }));
    expect(await screen.findByText("Ollama is ready. You can send a message.")).toBeInTheDocument();

    state = { ...state, activeProviderId: "lm-studio" };
    await act(async () => changed());
    await waitFor(() => expect(screen.queryByText("Ollama is ready. You can send a message.")).toBeNull());
    state = { ...state, activeProviderId: "ollama" };
    const reads = vi.mocked(bridge.getAppState).mock.calls.length;
    await act(async () => changed());
    await waitFor(() => expect(vi.mocked(bridge.getAppState).mock.calls.length).toBeGreaterThan(reads));
    await act(async () => undefined);
    expect(screen.queryByText("Ollama is ready. You can send a message.")).toBeNull();
  });

  it("offers starters for what was connected, one line per service (mockup 32, section B)", async () => {
    const user = userEvent.setup();
    const base = createMockAppState();
    const tenant = { ...base.tenants[0]!, grantedScopes: requestedScopes(partIdsFor(["defender"])).map((scope) => `graph:${scope.name}`) };
    const bridge = makeMockBridge({}, createMockAppState({ tenants: [tenant], activeTenantId: tenant.id }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });

    expect(await screen.findByText(CHAT_COPY.askAbout("Defender"))).toBeInTheDocument();
    expect(screen.queryByText(CHAT_COPY.askAbout("Intune"))).toBeNull();
    expect(screen.queryByText("Try")).toBeNull();
    const defender = document.querySelector<HTMLElement>("[data-starters='defender']")!;
    await user.click(within(defender).getAllByRole("button")[0]!);
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveValue("Which high severity incidents are still open?");
  });

  it("cancels the inline confirmation with Escape, keeps the question and returns to the composer (design round, D)", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, guestState({ activeProviderId: "openai", activeModelByProviderId: { openai: "gpt-5" } }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    const composer = await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel });
    await user.type(composer, "Explain Autopatch rings");
    await user.click(screen.getByRole("button", { name: "Send" }));
    const dialog = await screen.findByRole("dialog", { name: "Send this question through Codex?" });
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Send through Codex" })).toHaveFocus());
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Send this question through Codex?" })).toBeNull();
    await waitFor(() => expect(composer).toHaveFocus());
    expect(composer).toHaveValue("Explain Autopatch rings");
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  });

  it("asks for a no-tenant hosted confirmation inline, naming the provider, where prompts go and what is sent", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, guestState({ activeProviderId: "openai", activeModelByProviderId: { openai: "gpt-5" } }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });

    await user.type(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel }), "Explain Autopatch rings");
    await user.click(screen.getByRole("button", { name: "Send" }));
    // Inline above the composer, so the typed question stays visible (design round, D).
    const dialog = await screen.findByRole("dialog", { name: "Send this question through Codex?" });
    expect(dialog).toHaveAttribute("aria-modal", "false");
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveValue("Explain Autopatch rings");
    expect(within(dialog).getByText("Codex answers with your existing sign-in. No organization is active, so no tenant data is included.")).toBeInTheDocument();
    const goesTo = within(dialog).getByText("Codex · location set by your account", { exact: false });
    // The detail says what the location depends on (maintainer decision, 2026-11-09).
    expect(within(dialog).getByText(/^Codex sends prompts to OpenAI, or to the endpoint its configuration selects\./)).toBeInTheDocument();
    expect(goesTo.tagName).toBe("DD");
    expect(within(dialog).getByText("Your question and this conversation")).toBeInTheDocument();
    expect(within(dialog).getByText("Chat history")).toBeInTheDocument();
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
    // The remembered decision is per provider and model, and the label names the model (Muse round 2, Q).
    expect(within(dialog).getByRole("checkbox", { name: "Do not ask again for questions with no organization on gpt-5" })).not.toBeChecked();
    expect(within(dialog).getByText("Model").nextElementSibling).toHaveTextContent("gpt-5");
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Send through Codex" })).toHaveFocus());

    await user.click(within(dialog).getByRole("button", { name: "Send through Codex" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce());
    const consent = vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]![0].hostedProviderConsent;
    expect(consent).toMatchObject({ noTenant: true, providerId: "openai", model: "gpt-5" });
    expect(consent).not.toHaveProperty("tenantId");
  });

  it("sends a question blocked on the device without the hosted confirmation (review round 1, finding 9)", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge(
      { previewIntuneChatSend: vi.fn(async () => ({ reachesModel: false })) },
      guestState({ activeProviderId: "openai", activeModelByProviderId: { openai: "gpt-5" } }),
    );
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    await user.type(await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel }), DEVICE_QUESTION);
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce());
    expect(screen.queryByRole("dialog", { name: "Send this question through Codex?" })).not.toBeInTheDocument();
    expect(vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]![0].hostedProviderConsent).toBeUndefined();
  });

  it("asks again after a model change when the no-tenant decision was remembered for another model (finding 10)", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("openadminos:intune-chat-hosted-consent:v3:no-tenant:openai:gpt-4", "true");
    try {
      const bridge = makeMockBridge({}, guestState({ activeProviderId: "openai", activeModelByProviderId: { openai: "gpt-5" } }));
      renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
      await user.type(await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel }), "Explain Autopatch rings");
      await user.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByRole("dialog", { name: "Send this question through Codex?" })).toBeInTheDocument();
      expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
    } finally {
      window.localStorage.removeItem("openadminos:intune-chat-hosted-consent:v3:no-tenant:openai:gpt-4");
    }
  });

  it("asks again with the tenant-bound confirmation once a tenant is connected, even after remembering the no-tenant one", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("openadminos:intune-chat-hosted-consent:v3:no-tenant:openai:gpt-5", "true");
    try {
      const bridge = makeMockBridge({}, createMockAppState({ activeProviderId: "openai", activeModelByProviderId: { openai: "gpt-5" } }));
      renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
      await user.type(await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel }), "Which Windows devices are stale?");
      await user.click(screen.getByRole("button", { name: "Send" }));
      const dialog = await screen.findByRole("dialog", { name: "Send this question through Codex?" });
      expect(within(dialog).getByText(/Selected cached data from .+ is included\./)).toBeInTheDocument();
      expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
    } finally {
      window.localStorage.removeItem("openadminos:intune-chat-hosted-consent:v3:no-tenant:openai:gpt-5");
    }
  });
});

describe("IntuneChat organization name", () => {
  function RenameProbe() {
    const { renameOrganization } = useAppState();
    return (
      <button type="button" onClick={() => void renameOrganization("org-tenant-1", "OAOS Lab")}>
        Rename organization
      </button>
    );
  }

  it("names the tenant by its organization and follows a rename", async () => {
    const user = userEvent.setup();
    renderRoute(
      <>
        <RenameProbe />
        <IntuneChat />
      </>,
      { path: "/chat/:conversationId?", route: "/chat" },
    );

    expect(await screen.findByRole("heading", { level: 1, name: "Contoso IT" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Ask about Contoso IT, or type / to run an agent")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rename organization" }));

    expect(await screen.findByRole("heading", { level: 1, name: "OAOS Lab" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Ask about OAOS Lab, or type / to run an agent")).toBeInTheDocument();
    expect(screen.queryByText("Contoso IT")).toBeNull();
  });

  it("opens with the organization's name when it differs from the tenant's", async () => {
    const tenant = { ...createMockAppState().tenants[0]!, displayName: "sl6ll.onmicrosoft.com" };
    const bridge = makeMockBridge(
      {},
      createMockAppState({
        tenants: [tenant],
        activeTenantId: tenant.id,
        organizations: [
          {
            id: "org-tenant-1",
            name: "OAOS Lab",
            createdAt: tenant.addedAt,
            connections: { microsoft365: { tenantId: tenant.id } },
          },
        ],
      }),
    );
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });

    expect(await screen.findByRole("heading", { level: 1, name: "OAOS Lab" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Ask about OAOS Lab, or type / to run an agent")).toBeInTheDocument();
    expect(screen.getByLabelText("Scope: OAOS Lab")).toBeInTheDocument();
    expect(screen.queryByText("sl6ll.onmicrosoft.com")).toBeNull();
  });

  it("renames the tenant in the header of an earlier answer", async () => {
    const user = userEvent.setup();
    const conversation: IntuneChatConversation = {
      id: "conversation-rename-1",
      title: "Stale devices",
      createdAt: "2026-08-06T10:00:00.000Z",
      updatedAt: "2026-08-06T10:05:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant",
    };
    const bridge = makeMockBridge();
    bridge.listIntuneChatConversations = vi.fn(async () => [conversation]);
    bridge.getIntuneChatMessages = vi.fn(async () => [
      {
        id: "rename-answer-1",
        conversationId: conversation.id,
        role: "assistant" as const,
        content: "WIN-01 has not synced in 40 days.",
        createdAt: "2026-08-06T10:01:00.000Z",
        status: "completed" as const,
      },
    ]);
    renderRoute(
      <>
        <RenameProbe />
        <IntuneChat />
      </>,
      { path: "/chat/:conversationId", route: "/chat/conversation-rename-1", bridge },
    );

    await screen.findByText(/WIN-01 has not synced in 40 days/);
    const answer = () => document.querySelector<HTMLElement>("[data-message-id='rename-answer-1']")!;
    expect(within(answer()).getByText("Contoso IT")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rename organization" }));

    expect(await within(answer()).findByText("OAOS Lab")).toBeInTheDocument();
    expect(within(answer()).queryByText("Contoso IT")).toBeNull();
  });
});

describe("IntuneChat new conversation routing", () => {
  it("never flashes 'Conversation not found' while the first message is sending", async () => {
    const user = userEvent.setup();
    const newConversation: IntuneChatConversation = {
      id: "conversation-new",
      title: "Which Windows devices are stale?",
      createdAt: "2026-08-31T12:00:00.000Z",
      updatedAt: "2026-08-31T12:00:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant",
    };
    // Reproduces the real sequence: the host emits "started" with a
    // conversation the sidebar list has not returned yet, and the route
    // moves to it. The list stays stale on purpose, so the route can only
    // stay valid if the conversation is seeded into local state.
    const bridge = makeMockBridge(
      {
        listIntuneChatConversations: vi.fn(async () => []),
        streamIntuneChatMessage: vi.fn(async (input, onEvent) => {
          const result = {
            conversation: newConversation,
            userMessage: {
              id: "message-user-new",
              conversationId: newConversation.id,
              role: "user" as const,
              content: input.content,
              status: "completed" as const,
              createdAt: newConversation.createdAt,
            },
            assistantMessage: {
              id: "message-assistant-new",
              conversationId: newConversation.id,
              role: "assistant" as const,
              content: "",
              status: "pending" as const,
              createdAt: newConversation.createdAt,
            },
            cacheStatus: { tenantId: "tenant-1", resources: [] },
          };
          onEvent({ type: "started", ...result });
          return result as never;
        }),
      },
      createMockAppState(),
    );

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge,
    });

    const composer = await screen.findByRole("combobox", {
      name: "Ask about your Microsoft 365 tenant",
    });
    await user.type(composer, "Which Windows devices are stale?");
    await user.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() =>
      expect(bridge.streamIntuneChatMessage).toHaveBeenCalled(),
    );
    await waitFor(() =>
      expect(screen.queryByText("Conversation not found")).not.toBeInTheDocument(),
    );
  });
});


/** A bridge whose stream emits started and completed, like the host. */
function streamingBridge(state: ReturnType<typeof createMockAppState>) {
  const tenantId = state.activeTenantId;
  const conversation: IntuneChatConversation = {
    id: "conversation-scroll",
    title: "Which managed devices have not synced in the last 7 days?",
    createdAt: "2026-10-26T12:00:00.000Z",
    updatedAt: "2026-10-26T12:00:00.000Z",
    tenantId,
    scopeKind: "single-tenant",
  };
  let saved: IntuneChatMessage[] = [];
  return makeMockBridge(
    {
      listIntuneChatConversations: vi.fn(async () => (saved.length ? [conversation] : [])),
      getIntuneChatMessages: vi.fn(async () => saved),
      streamIntuneChatMessage: vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (input, onEvent) => {
        const userMessage: IntuneChatMessage = {
          id: "user-scroll",
          conversationId: conversation.id,
          role: "user",
          content: input.content,
          status: "completed",
          createdAt: conversation.createdAt,
        };
        const assistantMessage: IntuneChatMessage = {
          id: "assistant-scroll",
          conversationId: conversation.id,
          role: "assistant",
          content: "17 of 119 managed devices have not checked in.\n\n| Device | Last sync |\n| --- | --- |\n| CTS-MB-0180 | 2026-04-01 |",
          status: "completed",
          createdAt: "2026-10-26T12:00:01.000Z",
        };
        const cacheStatus: GraphCacheStatus = { tenantId, resources: [] };
        onEvent({ type: "started", conversation, userMessage, assistantMessage: { ...assistantMessage, content: "", status: "streaming" }, cacheStatus } as never);
        saved = [userMessage, assistantMessage];
        const result: SendIntuneChatMessageResult = { conversation, userMessage, assistantMessage, cacheStatus };
        onEvent({ type: "completed", result });
        return result;
      }),
    },
    state,
  );
}

function spyOnMessageScrollIntoView() {
  const anchored: Array<{ messageId: string | undefined; options: unknown }> = [];
  const spy = vi
    .spyOn(HTMLElement.prototype, "scrollIntoView")
    .mockImplementation(function (this: HTMLElement, options?: boolean | ScrollIntoViewOptions) {
      if (this.dataset.messageId) anchored.push({ messageId: this.dataset.messageId, options });
    });
  return { anchored, restore: () => spy.mockRestore() };
}

describe("IntuneChat answer scroll", () => {

  it("keeps following the latest output in production", async () => {
    const user = userEvent.setup();
    const scroll = spyOnMessageScrollIntoView();
    try {
      const bridge = streamingBridge(createMockAppState());
      renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });

      const composer = await screen.findByRole("combobox", { name: "Ask about your Microsoft 365 tenant" });
      await user.type(composer, "Which managed devices have not synced in the last 7 days?");
      await user.click(screen.getByRole("button", { name: "Send" }));
      await screen.findByText(/17 of 119 managed devices have not checked in/);

      expect(scroll.anchored).toEqual([]);
    } finally {
      scroll.restore();
    }
  });
});

describe("IntuneChat automatic provider notice", () => {
  const notice = PROVIDER_DETECTION_COPY.autoSelectedNotice("LM Studio");

  it("shows once after a local provider was selected automatically, until dismissed", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge(
      {},
      createMockAppState({
        activeProviderId: "lm-studio",
        providers: mockProviders.map((provider) =>
          provider.id === "lm-studio"
            ? { ...provider, status: "connected" as const, models: ["qwen2.5-7b-instruct"] }
            : provider,
        ),
        providerAutoSelectNotice: { providerId: "lm-studio", providerName: "LM Studio" },
      }),
    );
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });

    expect(await screen.findByText(notice)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: PROVIDER_DETECTION_COPY.autoSelectedNoticeDismiss }));
    await waitFor(() => expect(bridge.dismissProviderAutoSelectNotice).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByText(notice)).not.toBeInTheDocument());
  });
});

describe("IntuneChat shell conversation actions", () => {
  it("keeps the active transcript streaming when another conversation is pinned", async () => {
    const user = userEvent.setup();
    const activeConversation: IntuneChatConversation = {
      id: "conversation-active",
      title: "Active investigation",
      createdAt: "2026-10-10T08:00:00.000Z",
      updatedAt: "2026-10-10T10:00:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant",
    };
    const otherConversation: IntuneChatConversation = {
      ...activeConversation,
      id: "conversation-other",
      title: "Other investigation",
      updatedAt: "2026-10-10T09:00:00.000Z",
    };
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [
        activeConversation,
        otherConversation,
      ]),
      streamIntuneChatMessage: vi.fn(
        async () => await new Promise<never>(() => undefined),
      ),
    });

    renderWithAppState(
      <Routes>
        <Route
          path="/chat/:conversationId?"
          element={
            <AppShell>
              <IntuneChat />
              <LocationProbe />
            </AppShell>
          }
        />
      </Routes>,
      { route: `/chat/${activeConversation.id}`, bridge },
    );

    const composer = await screen.findByRole("combobox", {
      name: "Ask about your Microsoft 365 tenant",
    });
    await user.type(composer, "Continue checking stale devices");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: `More actions for ${otherConversation.title}`,
      }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Pin" }));

    await waitFor(() =>
      expect(bridge.setIntuneChatConversationPinned).toHaveBeenCalledWith(
        otherConversation.id,
        true,
      ),
    );
    expect(screen.getByTestId("location")).toHaveTextContent(
      `/chat/${activeConversation.id}`,
    );
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    // Stop cancels only this conversation's stream, by the id the send
    // was started with.
    const streamOptions = vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]?.[2];
    expect(streamOptions?.streamId).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() =>
      expect(bridge.cancelIntuneChatStream).toHaveBeenCalledWith(streamOptions?.streamId),
    );
  });
});

describe("IntuneChat tenant briefing", () => {
  it("shows real confirmation work and opens its existing review route", async () => {
    const user = userEvent.setup();
    const run = createAwaitingConfirmationRun({
      id: "run-review-1",
      tenantId: "tenant-1",
      agentSlug: "device-offboard",
    });
    const bridge = makeMockBridge(
      {},
      createMockAppState({ runs: [run] }),
    );

    renderWithAppState(
      <Routes>
        <Route path="/chat/:conversationId?" element={<><IntuneChat /><LocationProbe /></>} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>,
      { route: "/chat", bridge },
    );

    expect(await screen.findByRole("heading", { name: "Needs you" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /ready for review.*Review/i }));
    expect(screen.getByTestId("location")).toHaveTextContent("/runs/run-review-1");
  });
});

describe("IntuneChat agent picker", () => {
  it("keeps saved queries reachable with keyboard selection", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({
      listSavedMultiTenantQueries: vi.fn(async () => [
        {
          id: "query-1",
          title: "Stale device review",
          prompt: "Compare stale devices across connected tenants",
          resourceHints: ["managedDevices" as const],
          defaultScope: { kind: "all" as const },
          order: 0,
          createdAt: "2026-08-06T10:00:00.000Z",
          updatedAt: "2026-08-06T10:00:00.000Z",
        },
      ]),
    });

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge,
    });

    const composer = await screen.findByRole("combobox", {
      name: "Ask about your Microsoft 365 tenant",
    });
    await user.type(composer, "/");
    expect(await screen.findByRole("listbox", { name: "Agents and saved queries" })).toBeInTheDocument();
    expect(screen.getByText("Saved queries")).toBeInTheDocument();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(composer).toHaveValue("Compare stale devices across connected tenants");
    expect(composer).toHaveFocus();
  });

  it("routes write agents to confirmation without starting a run", async () => {
    const user = userEvent.setup();
    const writeAgent = createMockAgent();
    const bridge = makeMockBridge(
      {},
      createMockAppState({ installedAgents: [writeAgent] }),
    );

    renderWithAppState(
      <Routes>
        <Route path="/chat/:conversationId?" element={<><IntuneChat /><LocationProbe /></>} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>,
      { route: "/chat", bridge },
    );

    await user.click(await screen.findByRole("button", { name: "Run an agent" }));
    await user.click(await screen.findByRole("option", { name: /Device Offboard/ }));
    expect(screen.getByRole("combobox", { name: "Ask about your Microsoft 365 tenant" })).toHaveValue("/Device Offboard ");
    await user.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/agents/device-offboard/confirm");
    });
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("opens the same review for a read agent and waits for Start run", async () => {
    const user = userEvent.setup();
    const readAgent = createMockAgent({
      id: "inactive-devices",
      slug: "inactive-devices",
      name: "Inactive Devices",
      mode: "read",
      scopes: ["DeviceManagementManagedDevices.Read.All"],
    });
    const bridge = makeMockBridge(
      {},
      createMockAppState({ installedAgents: [readAgent] }),
    );

    renderWithAppState(
      <Routes>
        <Route path="/chat/:conversationId?" element={<><IntuneChat /><LocationProbe /></>} />
        <Route path="/agents/:slug/confirm" element={<Agents startRunOnOpen />} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>,
      { route: "/chat", bridge },
    );

    await user.click(await screen.findByRole("button", { name: "Run an agent" }));
    await user.click(await screen.findByRole("option", { name: /Inactive Devices/ }));
    await user.click(screen.getByRole("button", { name: "Send" }));

    const review = await screen.findByRole("dialog", { name: "Review run" });
    const start = within(review).getByRole("button", { name: "Start run" });
    expect(within(review).queryByRole("button", { name: /Prepare changes|Dry run/ })).toBeNull();
    await waitFor(() => expect(start).toHaveFocus());
    expect(bridge.startRun).not.toHaveBeenCalled();
    await user.click(start);
    await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith("inactive-devices", expect.objectContaining({ providerId: "ollama" })));
    expect(screen.getByTestId("location")).toHaveTextContent("/runs/run-new-1");
  });

  it("matches the longest installed agent name case-insensitively", async () => {
    const user = userEvent.setup();
    const deviceAgent = createMockAgent({
      id: "device",
      slug: "device",
      name: "Device",
      mode: "read",
    });
    const deviceAuditAgent = createMockAgent({
      id: "device-audit",
      slug: "device-audit",
      name: "Device Audit",
      mode: "read",
    });
    const bridge = makeMockBridge(
      {},
      createMockAppState({ installedAgents: [deviceAgent, deviceAuditAgent] }),
    );

    renderWithAppState(
      <Routes>
        <Route path="/chat/:conversationId?" element={<><IntuneChat /><LocationProbe /></>} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>,
      { route: "/chat", bridge },
    );

    const composer = await screen.findByRole("combobox", {
      name: "Ask about your Microsoft 365 tenant",
    });
    await user.type(composer, "/DEVICE AUDIT");
    await user.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent("/agents/device-audit/confirm"),
    );
    expect(bridge.startRun).not.toHaveBeenCalled();
  });

  it("keeps trailing agent instructions in the composer and explains recovery", async () => {
    const user = userEvent.setup();
    const readAgent = createMockAgent({
      id: "device-audit",
      slug: "device-audit",
      name: "Device Audit",
      mode: "read",
    });
    const bridge = makeMockBridge(
      {},
      createMockAppState({ installedAgents: [readAgent] }),
    );

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge,
    });

    const composer = await screen.findByRole("combobox", {
      name: "Ask about your Microsoft 365 tenant",
    });
    const command = "/Device Audit\ncheck stale devices";
    await user.type(composer, command);
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(bridge.startRun).not.toHaveBeenCalled();
    expect(composer).toHaveValue(command);
    expect(
      screen.getByText(/Device Audit runs without extra instructions.*send again/),
    ).toBeInTheDocument();
  });
});

describe("IntuneChat hosted-provider disclosure", () => {
  const sentence = "Prompts and tenant data leave this device through Codex; location set by your account while this model is selected.";
  const CODEX_LOCATION_DETAIL = "Codex sends prompts to OpenAI, or to the endpoint its configuration selects. Processing follows your workspace's data residency setting.";
  const conversation: IntuneChatConversation = {
    id: "conversation-hosted", title: "Stale devices", createdAt: "2026-11-04T09:00:00.000Z", updatedAt: "2026-11-04T09:01:00.000Z", tenantId: "tenant-1", scopeKind: "single-tenant",
  };
  const answered = (model: string) => vi.fn(async () => [
    { id: "q-h", conversationId: conversation.id, role: "user" as const, content: "Which devices are stale?", status: "completed" as const, createdAt: conversation.createdAt },
    { id: "a-h", conversationId: conversation.id, role: "assistant" as const, content: "Two devices are stale.", status: "completed" as const, createdAt: conversation.updatedAt, providerId: "openai" as const, model },
  ]);

  it.each(["gpt-5", "gpt-4.1"])("keeps the hosted destination visible after a conversation used %s", async (previousModel) => {
    const bridge = makeMockBridge(
      { listIntuneChatConversations: vi.fn(async () => [conversation]), getIntuneChatMessages: answered(previousModel) },
      createMockAppState({ activeProviderId: "openai", activeModelByProviderId: { openai: "gpt-5" } }),
    );
    renderRoute(<DataBoundaryProvider><IntuneChat /></DataBoundaryProvider>, { path: "/chat/:conversationId", route: "/chat/conversation-hosted", bridge });
    expect(await screen.findByText("Two devices are stale.")).toBeInTheDocument();
    const trigger = screen.getByRole("button", { name: "Hosted · Codex · location set by your account. Privacy details" });
    const panel = document.getElementById(trigger.getAttribute("popovertarget")!);
    expect(panel).toHaveAttribute("popover", "auto");
    expect(panel).toHaveTextContent(sentence);
    expect(panel).toHaveTextContent(CODEX_LOCATION_DETAIL);
    expect(trigger).not.toHaveTextContent(sentence);
  });

  it("says no tenant data is sent with a hosted model and no organization (design round review, Muse D)", async () => {
    const { activeTenantId: _none, ...state } = createMockAppState({ activeProviderId: "openai", activeModelByProviderId: { openai: "gpt-5" } });
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge: makeMockBridge({}, state) });
    const note = (await screen.findByText(/^Prompts leave this device through Codex/)).closest("[popover]");
    expect(note).toHaveTextContent("Prompts leave this device through Codex; location set by your account while this model is selected. No organization is active, so no tenant data is included.");
    expect(note).not.toHaveTextContent("tenant data go to");
  });

  it("includes the Copilot Fusion prompt-visibility disclosure", async () => {
    const copilot: ProviderSummary = {
      id: "copilot", name: "GitHub Copilot CLI", isLocal: false, status: "connected",
      description: "", models: ["fusion-high"], defaultModel: "fusion-high",
    };
    const bridge = makeMockBridge({}, createMockAppState({
      providers: [...mockProviders, copilot], activeProviderId: "copilot",
    }));
    renderRoute(<DataBoundaryProvider><IntuneChat /></DataBoundaryProvider>, { path: "/chat", route: "/chat", bridge });
    const trigger = await screen.findByRole("button", { name: "Hosted · GitHub Copilot CLI · location not stated. Privacy details" });
    const panel = document.getElementById(trigger.getAttribute("popovertarget")!);
    expect(panel).toHaveTextContent("Several models may see each prompt.");
  });

  it("keeps the hosted destination visible and lists MCP details in the popover", async () => {
    const bridge = makeMockBridge(
      { listIntuneChatConversations: vi.fn(async () => [conversation]), getIntuneChatMessages: answered("gpt-5") },
      createMockAppState({
        activeProviderId: "openai", activeModelByProviderId: { openai: "gpt-5" },
        mcpServers: createMockMcpServers({ "microsoft-learn": { installed: true, enabled: true } }),
      }),
    );
    renderRoute(<DataBoundaryProvider><IntuneChat /></DataBoundaryProvider>, { path: "/chat/:conversationId", route: "/chat/conversation-hosted", bridge });
    expect(await screen.findByText("Two devices are stale.")).toBeInTheDocument();
    const trigger = screen.getByRole("button", { name: "Hosted · Codex · location set by your account. Tool & privacy details" });
    const panel = document.getElementById(trigger.getAttribute("popovertarget")!);
    expect(panel).toHaveTextContent(sentence);
    expect(panel).toHaveTextContent(CODEX_LOCATION_DETAIL);
    expect(panel).toHaveTextContent("MCP queries are written from your current question only, never from Graph or cache data. Words from that question can be sent to learn.microsoft.com. A filter blocks known tenant names, IDs, email addresses and IP addresses, but cannot guarantee it catches every private detail.");
    expect(trigger).not.toHaveTextContent("learn.microsoft.com");
  });
});

describe("IntuneChat saved report questions", () => {
  const conversation: IntuneChatConversation = {
    id: "chat-mfa", title: "MFA gap audit", tenantId: mockTenant.id, scopeKind: "single-tenant",
    createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-01T10:01:00.000Z",
  };
  const slot = chatDraftSlot(conversation.id, mockTenant);
  const selection = { runId: "run-mfa", digest: "a".repeat(64), rowIds: ["r0", "r7"] };
  const preview = {
    runId: selection.runId, digest: selection.digest, conversationId: conversation.id, tenantId: mockTenant.id,
    finishedAt: conversation.createdAt, total: 3, omitted: 0, thresholds: "", rows: [],
    summary: { title: conversation.title, fields: [
      { key: "r0", label: "Reported accounts", value: 35 },
      { key: "r2", label: "Accounts without usable MFA", value: 28 },
      { key: "r7", label: "Admins without usable MFA", value: 3 },
    ] },
  };
  const renderReport = (messages: IntuneChatMessage[] = [], pruned = false) => {
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [conversation]),
      getIntuneChatMessages: vi.fn(async () => messages),
      previewRunEvidence: vi.fn(async () => preview),
      prepareRunEvidenceConsent: vi.fn(async () => "fresh-offer").mockResolvedValueOnce("initial-offer"),
    }, createMockAppState({ activeProviderId: "openai", activeModelByProviderId: { openai: "gpt-5" },
      runs: pruned ? [] : [{ id: selection.runId, tenantId: mockTenant.id, agentSlug: "mfa-gap-audit",
        status: "completed", queuedAt: conversation.createdAt, finishedAt: preview.finishedAt, logs: [], steps: [] }],
    }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: `/chat/${conversation.id}`, bridge });
    return bridge;
  };

  it("restores only the chosen counts, drafts a question and requires fresh hosted confirmation after cancel", async () => {
    const user = userEvent.setup();
    const question = "Which accounts should I prioritize?";
    rememberHostedChatConsent(mockTenant.id, "openai", "gpt-5");
    writeChatDraft(slot, "", selection);
    const bridge = renderReport();
    const panel = within(await screen.findByRole("region", { name: "Run evidence" }));
    expect(bridge.previewRunEvidence).toHaveBeenCalledWith(conversation.id, selection.runId);
    expect(panel.getByRole("checkbox", { name: "Reported accounts 35" })).toBeChecked();
    expect(panel.getByRole("checkbox", { name: "Accounts without usable MFA 28" })).not.toBeChecked();
    expect(panel.getByRole("checkbox", { name: "Admins without usable MFA 3" })).toBeChecked();

    await user.click(panel.getByRole("button", { name: question }));
    const composer = screen.getByRole("combobox", { name: CHAT_COPY.composerLabel });
    expect(composer).toHaveValue(question);
    expect(panel.queryByRole("group", { name: "Draft a question" })).toBeNull();
    expect(JSON.parse(window.sessionStorage.getItem(chatDraftKey(slot))!)).toEqual({ text: question, selection });
    expect(bridge.prepareRunEvidenceConsent).not.toHaveBeenCalled();
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Send" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Send this question through Codex?" }));
    expect(bridge.prepareRunEvidenceConsent).toHaveBeenCalledWith(conversation.id, question, selection);
    expect(dialog.getByText(/2 selected counts from MFA gap audit, with their labels and the report date/)).toBeVisible();
    expect(dialog.queryByRole("checkbox")).toBeNull();
    expect(panel.getByRole("checkbox", { name: "Reported accounts 35" })).toBeDisabled();
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
    expect(composer).toHaveValue(question);

    await user.click(screen.getByRole("button", { name: "Send" }));
    await user.click(await screen.findByRole("button", { name: "Send through Codex" }));
    expect(bridge.prepareRunEvidenceConsent).toHaveBeenCalledTimes(2);
    expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();
    expect(vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]?.[0]).toMatchObject({
      conversationId: conversation.id, content: question, runEvidence: selection,
      hostedProviderConsent: {
        tenantId: mockTenant.id, providerId: "openai", model: "gpt-5",
        runEvidence: selection, runEvidenceOfferId: "fresh-offer",
      },
    });
    expect(screen.queryByRole("region", { name: "Run evidence" })).toBeNull();
    expect(window.sessionStorage.getItem(chatDraftKey(slot))).toBeNull();
  });

  it("shows recovery guidance without the Electron channel when restoring an unavailable result", async () => {
    writeChatDraft(slot, "Review this report", selection);
    const bridge = renderReport();
    const advice = "The original run is unavailable. Choose Run again.";
    vi.mocked(bridge.previewRunEvidence!).mockRejectedValue(new Error(
      "Error invoking remote method 'openadminos:preview-run-evidence': Error: " + advice,
    ));
    expect(await screen.findByText(advice)).toBeVisible();
    expect(screen.queryByText(/Error invoking remote method/)).toBeNull();
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  });

  it("keeps a changed report out of ordinary chat and requires a new selection", async () => {
    const user = userEvent.setup();
    const question = "Which count should I check first?";
    writeChatDraft(slot, question, { ...selection, digest: "b".repeat(64) });
    const bridge = renderReport();
    const review = await screen.findByRole("button", { name: "Review result again" });
    await waitFor(() => expect(review).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Review or remove the attached run before sending this question.")).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(review);
    const panel = within(await screen.findByRole("region", { name: "Run evidence" }));
    for (const box of panel.getAllByRole("checkbox")) expect(box).not.toBeChecked();
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveValue(question);
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(bridge.prepareRunEvidenceConsent).not.toHaveBeenCalled();
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
    await user.click(panel.getByRole("checkbox", { name: "Reported accounts 35" }));
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(bridge.prepareRunEvidenceConsent).toHaveBeenCalledWith(conversation.id, question, { ...selection, rowIds: ["r0"] });
    expect(await screen.findByText(/1 selected count from MFA gap audit/)).toBeVisible();
  });

  it("keeps the answer but removes both actions for a pruned report", async () => {
    const bridge = renderReport([{ id: "removed", conversationId: conversation.id, role: "assistant", status: "completed",
      createdAt: conversation.updatedAt, content: "Saved answer.", resultQuestion: true, resultRunId: selection.runId }], true);
    expect(await screen.findByText(/This report is no longer in Runs/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open run" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Ask about this result" })).toBeNull();
    expect(bridge.previewRunEvidence).not.toHaveBeenCalled();
  });

  it("reopens the original result from a saved answer only when asked and preserves a new draft", async () => {
    const user = userEvent.setup();
    const draft = "How do I validate that recommendation?";
    writeChatDraft(slot, draft);
    const bridge = renderReport([
      { id: "user-mfa", conversationId: conversation.id, role: "user", status: "completed", createdAt: conversation.createdAt,
        content: "Where should I start?", resultQuestion: true },
      { id: "assistant-mfa", conversationId: conversation.id, role: "assistant", status: "completed", createdAt: conversation.updatedAt,
        content: "Start with admins who lack MFA.", resultQuestion: true, resultRunId: selection.runId },
    ]);
    const ask = await screen.findByRole("button", { name: "Ask about this result" });
    expect(screen.getByRole("button", { name: "Open run" })).toBeEnabled();
    expect(bridge.previewRunEvidence).not.toHaveBeenCalled();
    await user.click(ask);
    const panel = await screen.findByRole("region", { name: "Run evidence" });
    expect(bridge.previewRunEvidence).toHaveBeenCalledWith(conversation.id, selection.runId);
    expect(panel).toHaveTextContent("MFA gap audit · 3 of 3 selected");
    expect(ask).toBeDisabled();
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveValue(draft);
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
    await user.click(within(panel).getByRole("button", { name: "Remove" }));
    expect(ask).toBeEnabled();
  });
});

describe("IntuneChat hosted-provider consent", () => {
  it.each(["hosted", "unconfigured"])("uses the host's exact-device check with a %s provider", async mode => {
    const user = userEvent.setup();
    const content = 'Why is device "FIN-05" noncompliant?';
    const bridge = makeMockBridge({ previewIntuneChatSend: vi.fn(async () => ({ reachesModel: false })) },
      createMockAppState(mode === "hosted"
        ? { activeProviderId: "openai", activeModelByProviderId: { openai: "gpt-5" } }
        : { providers: mockProviders.map(provider => ({ ...provider, status: "not-installed" as const, models: [] })) }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    await user.type(await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel }), content);
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce());
    expect(bridge.previewIntuneChatSend).toHaveBeenCalledWith({ content });
    expect(vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]?.[0].hostedProviderConsent).toBeUndefined();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the hosted gate for fleet questions when preview fails", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({ previewIntuneChatSend: vi.fn(async () => { throw Error("Unavailable"); }) },
      createMockAppState({ activeProviderId: "openai", activeModelByProviderId: { openai: "gpt-5" } }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    await user.type(await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel }), "Investigate compliance for co-managed devices");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("dialog", { name: /Codex/ })).toBeVisible();
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  });

  it.each(["Brief me in Chat", "Investigate now"])("runs %s without hosted consent or a remembered grant", async label => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, createMockAppState({
      activeProviderId: "openai", activeModelByProviderId: { openai: "gpt-5" },
    }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    await user.click(await screen.findByRole("button", { name: label }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledTimes(1));
    expect(vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]?.[0].hostedProviderConsent).toBeUndefined();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("can request the local briefing with no model set up", async () => {
    const user = userEvent.setup();
    const providers = mockProviders.map(provider => ({ ...provider, status: "not-installed" as const, models: [] }));
    const bridge = makeMockBridge({}, createMockAppState({ providers }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    await user.click(await screen.findByRole("button", { name: "Brief me in Chat" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("withdraws a pending send when the provider changes without losing the draft", async () => {
    let state = createMockAppState({ activeProviderId: "openai" });
    let changed!: () => void;
    const bridge = makeMockBridge({
      getAppState: async () => state,
      onAppStateChanged: (listener) => {
        changed = () => listener({ reason: "provider-changed" });
        return () => undefined;
      },
    }, state);
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    const composer = await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel });
    await userEvent.type(composer, "Keep this draft{Enter}");
    const confirm = await screen.findByRole("button", { name: "Send through Codex" });
    state = { ...state, activeProviderId: "ollama" };
    await act(async () => changed());
    await waitFor(() => expect(confirm).not.toBeInTheDocument());
    expect(composer).toHaveValue("Keep this draft");
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  });

  it.each(["", "Another question"])("withdraws consent on draft change to %j and requires a fresh review", async (edit) => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, createMockAppState({ activeProviderId: "openai" }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    const composer = await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel });
    await user.type(composer, "Discard this{Enter}");
    const confirm = await screen.findByRole("button", { name: "Send through Codex" });
    await user.click(screen.getByRole("checkbox", { name: /Do not ask again for Contoso/ }));
    await user.clear(composer);
    if (edit) await user.type(composer, edit);
    expect(confirm).not.toBeInTheDocument();
    expect(composer).toHaveValue(edit);
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
    if (!edit) await user.type(composer, "Revised");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("checkbox", { name: /Do not ask again for Contoso/ })).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "Send through Codex" }));
    expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();
    expect(vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]?.[0].content).toBe(edit || "Revised");
  });

  it("groups models from the same Ollama server by location and confirms a Cloud send", async () => {
    const user = userEvent.setup();
    const providers = mockProviders.map((provider) => provider.id === "ollama"
      ? { ...provider, models: ["llama3.1", "cloud-alias"], remoteModels: ["cloud-alias"] }
      : provider);
    const bridge = makeMockBridge({}, createMockAppState({
      providers, activeProviderId: "ollama", activeModelByProviderId: { ollama: "cloud-alias" },
    }));
    renderRoute(<DataBoundaryProvider><IntuneChat /></DataBoundaryProvider>, {
      path: "/chat/:conversationId?", route: "/chat", bridge,
    });

    await user.click(await screen.findByLabelText("Model: cloud-alias"));
    const menu = screen.getByRole("menu", { name: "Models" });
    expect(within(menu).getByText("Hosted").parentElement).toContainElement(
      within(menu).getByRole("menuitemradio", { name: /cloud-alias.*Ollama Cloud/ }),
    );
    expect(within(menu).getByText("On this device").parentElement).toContainElement(
      within(menu).getByRole("menuitemradio", { name: /llama3.1/ }),
    );
    await user.click(screen.getByLabelText("Model: cloud-alias"));
    await user.type(screen.getByRole("combobox", { name: "Ask about your Microsoft 365 tenant" }), "Which Windows devices are stale?");
    await user.click(screen.getByRole("button", { name: "Send" }));

    const dialog = await screen.findByRole("dialog", { name: "Send this question to Ollama Cloud?" });
    expect(within(dialog).getByText("Ollama Cloud · prompts processed on ollama.com")).toBeInTheDocument();
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Send to Ollama Cloud" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledTimes(1));
    expect(vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]?.[0].hostedProviderConsent).toMatchObject({
      providerId: "ollama", model: "cloud-alias", tenantId: "tenant-1", ollamaDestination: "ollama-cloud",
    });
  });

  it.each([
    { cloud: true, otherDestination: "ollama-endpoint", name: "Send this question to Ollama Cloud?" },
    { cloud: false, otherDestination: "ollama-cloud", name: "Send this question to Ollama?" },
  ])("asks again for the selected Ollama destination when $otherDestination was remembered", async ({ cloud, otherDestination, name }) => {
    const user = userEvent.setup();
    const old = "openadminos:intune-chat-hosted-consent:v1:tenant-1:ollama";
    const other = `openadminos:intune-chat-hosted-consent:v3:tenant-1:ollama:${otherDestination}`;
    window.localStorage.setItem(old, "true");
    window.localStorage.setItem(other, "true");
    try {
      const providers = mockProviders.map((provider) => provider.id === "ollama" ? {
        ...provider, isLocal: cloud, models: ["alias"], remoteModels: cloud ? ["alias"] : [],
      } : provider);
      const bridge = makeMockBridge({}, createMockAppState({
        providers, activeProviderId: "ollama", activeModelByProviderId: { ollama: "alias" },
      }));
      renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
      await user.type(await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel }), "Which Windows devices are stale?");
      await user.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByRole("dialog", { name })).toBeInTheDocument();
      expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
    } finally {
      window.localStorage.removeItem(old);
      window.localStorage.removeItem(other);
    }
  });

  it("shows consent copy and waits for explicit confirmation before sending tenant context", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge(
      {},
      createMockAppState({
        activeProviderId: "openai",
        activeModelByProviderId: { openai: "gpt-5" },
      }),
    );

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge,
    });

    const composer = await screen.findByRole("combobox", {
      name: "Ask about your Microsoft 365 tenant",
    });
    expect(document.querySelector("header")?.textContent ?? "").not.toContain("Prompts and tenant data go to");

    await user.type(composer, "Which Windows devices are stale?");
    await user.click(screen.getByRole("button", { name: "Send" }));

    const dialog = await screen.findByRole("dialog", { name: "Send this question through Codex?" });
    expect(within(dialog).getByText("Codex answers with your existing sign-in. Selected cached data from Contoso IT is included.")).toBeInTheDocument();
    expect(within(dialog).getByText("Codex · location set by your account", { exact: false })).toBeInTheDocument();
    expect(within(dialog).getByText("Your question, this conversation and selected cached data from Contoso IT")).toBeInTheDocument();
    // The tenant-bound acknowledgement is bound to the model too, so it names it (PR #175 onboarding round review, 5).
    expect(within(dialog).getByText("Model").nextElementSibling).toHaveTextContent("gpt-5");
    expect(within(dialog).getByRole("checkbox", { name: "Do not ask again for Contoso IT with Codex on gpt-5" })).not.toBeChecked();
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Send through Codex" }));

    await waitFor(() => {
      expect(bridge.streamIntuneChatMessage).toHaveBeenCalledTimes(1);
    });
    const sent = vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]?.[0];
    expect(sent).toEqual(
      expect.objectContaining({
        content: "Which Windows devices are stale?",
        hostedProviderConsent: expect.objectContaining({
          tenantId: "tenant-1",
          providerId: "openai",
        }),
      }),
    );
    expect(sent?.hostedProviderConsent).not.toHaveProperty("remember");
  });

  it("names the enabled MCP hosts in what leaves this device", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge(
      {},
      createMockAppState({
        activeProviderId: "openai",
        activeModelByProviderId: { openai: "gpt-5" },
        mcpServers: createMockMcpServers({ "microsoft-learn": { installed: true, enabled: true }, "kql-search": { installed: true, enabled: false } }),
      }),
    );
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    const composer = await screen.findByRole("combobox", { name: "Ask about your Microsoft 365 tenant" });
    await user.type(composer, "How long is the Intune compliance grace period?");
    await user.click(screen.getByRole("button", { name: "Send" }));
    const detail = (await screen.findByRole("dialog", { name: "Send this question through Codex?" })).textContent ?? "";
    expect(detail).toContain("MCP queries are written from your current question only, never from Graph or cache data. Words from that question can be sent to learn.microsoft.com.");
    expect(detail).not.toContain("kqlsearch");
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  });

  it("names the second-wave hosts in what leaves this device and in the composer line", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge(
      {},
      createMockAppState({
        activeProviderId: "openai",
        activeModelByProviderId: { openai: "gpt-5" },
        mcpServers: createMockMcpServers({
          "release-communications": { installed: true, enabled: true },
          windowsforum: { installed: true, enabled: true },
          "endoflife-ai": { installed: true, enabled: true },
        }),
      }),
    );
    renderRoute(<DataBoundaryProvider><IntuneChat /></DataBoundaryProvider>, { path: "/chat/:conversationId?", route: "/chat", bridge });
    const hosts = "www.microsoft.com, mcp.windowsforum.com and mcp.endoflife.ai";
    expect((await screen.findAllByText(new RegExp(`Words from that question can be sent to ${hosts.replace(/\./g, "\\.")}\\.`))).length).toBeGreaterThan(0);
    const composer = await screen.findByRole("combobox", { name: "Ask about your Microsoft 365 tenant" });
    await user.type(composer, "When does Windows Server 2016 reach end of support?");
    await user.click(screen.getByRole("button", { name: "Send" }));
    const dialog = await screen.findByRole("dialog", { name: "Send this question through Codex?" });
    expect(dialog.textContent ?? "").toContain(`Words from that question can be sent to ${hosts}.`);
    expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  });

  it("names no MCP host in the confirmation when no server is enabled", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({}, createMockAppState({ activeProviderId: "openai", activeModelByProviderId: { openai: "gpt-5" } }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    const composer = await screen.findByRole("combobox", { name: "Ask about your Microsoft 365 tenant" });
    await user.type(composer, "Which Windows devices are stale?");
    await user.click(screen.getByRole("button", { name: "Send" }));
    const dialog = await screen.findByRole("dialog", { name: "Send this question through Codex?" });
    expect(dialog.textContent ?? "").not.toContain("MCP queries");
  });

  it("uses the mocked hosted provider state", () => {
    expect(mockProviders.find((provider) => provider.id === "openai")?.isLocal).toBe(false);
  });

  it.each(["in flight", "visible", "edited"])("withdraws a multi-tenant review when the draft changes while it is %s", async (phase) => {
    const user = userEvent.setup();
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const preflight = vi.fn<OpenAdminOSApi["preflightMultiTenantIntuneChat"]>(async ({ prompt, tenantScope }) => {
      await pending;
      return {
        id: "batch", prompt, tenantScope, resolvedTenantIds: ["tenant-1", "tenant-2"],
        resolvedGroups: [], resources: [], tenants: [], providerId: "openai", providerName: "Codex",
        providerIsLocal: false, canRun: true, generatedAt: "2026-08-06T13:59:00.000Z",
      };
    });
    const bridge = makeMockBridge({ preflightMultiTenantIntuneChat: preflight }, createMockAppState({ activeProviderId: "openai" }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    const composer = () => screen.getByRole("combobox", { name: CHAT_COPY.composerLabel });
    await user.type(composer(), "Discard across all tenants{Enter}");
    expect(preflight).toHaveBeenCalledOnce();
    const run = { name: "Run read-only query" };
    if (phase !== "in flight") {
      await act(async () => finish());
      expect(await screen.findByRole("button", run)).toBeVisible();
    }
    if (phase === "edited") {
      await user.keyboard("{End} updated");
      expect(composer()).toHaveValue("Discard across all tenants updated");
      expect(screen.queryByRole("button", run)).toBeNull();
    }
    await user.clear(composer());
    if (phase === "in flight") await act(async () => finish());
    expect(composer()).toHaveValue("");
    expect(composer()).toHaveFocus();
    expect(screen.queryByRole("button", run)).toBeNull();
    const revised = "Compare all tenants";
    await user.keyboard(revised + "{Enter}");
    await user.click(await screen.findByRole("button", run));
    const dialog = await screen.findByRole("dialog", { name: "Send multi-tenant context to hosted provider" });
    expect(dialog).toHaveTextContent(revised);
    expect(bridge.streamMultiTenantIntuneChat).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Confirm batch" }));
    expect(bridge.streamMultiTenantIntuneChat).toHaveBeenCalledOnce();
    expect(vi.mocked(bridge.streamMultiTenantIntuneChat).mock.calls[0]?.[0].prompt).toBe(revised);
  });

  it("records batch consent as one response only without inventing remembered consent", () => {
    const consent = createHostedBatchProviderConsent(
      {
        id: "preflight-1",
        prompt: "Compare stale devices",
        tenantScope: { kind: "all" },
        resolvedTenantIds: ["tenant-1", "tenant-2"],
        resolvedGroups: [],
        resources: [],
        tenants: [],
        providerId: "openai",
        providerName: "OpenAI",
        providerIsLocal: false,
        model: "gpt-5",
        canRun: true,
        generatedAt: "2026-08-06T13:59:00.000Z",
      },
      "2026-08-06T14:00:00.000Z",
    );

    expect(consent).toEqual({
      tenantIds: ["tenant-1", "tenant-2"],
      providerId: "openai",
      acknowledgedAt: "2026-08-06T14:00:00.000Z",
    });
    expect(consent).not.toHaveProperty("remember");
  });
});

describe("IntuneChat trust presentation", () => {
  it("keeps provider status out of the header and shows one local boundary footnote", async () => {
    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge: makeMockBridge(),
    });

    await screen.findByRole("combobox", { name: "Ask about your Microsoft 365 tenant" });
    expect(document.querySelector("header")?.textContent ?? "").not.toContain("Ollama");
    expect(screen.queryByText("Local provider")).not.toBeInTheDocument();
    const trigger = screen.getByRole("button", { name: "Local model · Processing stays on this device. Privacy details" });
    const panel = document.getElementById(trigger.getAttribute("popovertarget")!);
    expect(panel).toHaveTextContent("Local model. Tenant data and prompts stay on this device.");
    expect(panel).not.toHaveTextContent("MCP queries");
  });

  it("flags tool queries in the local footer and names the enabled hosts in the popover", async () => {
    renderRoute(
      <DataBoundaryProvider><IntuneChat /></DataBoundaryProvider>,
      {
        path: "/chat/:conversationId?",
        route: "/chat",
        bridge: makeMockBridge({}, createMockAppState({
          mcpServers: createMockMcpServers({
            "microsoft-learn": { installed: true, enabled: true },
            "kql-search": { installed: true, enabled: true },
            "intuneautomation": { installed: true, enabled: false },
          }),
        })),
      },
    );
    await screen.findByRole("combobox", { name: "Ask about your Microsoft 365 tenant" });
    const trigger = screen.getByRole("button", { name: "Local model · Tool queries can leave this device. Privacy details" });
    const panel = document.getElementById(trigger.getAttribute("popovertarget")!);
    expect(panel).toHaveTextContent("Local model. Graph and cache data stay on this device.");
    expect(panel).toHaveTextContent("MCP queries are written from your current question only, never from Graph or cache data. Words from that question can be sent to learn.microsoft.com and www.kqlsearch.com. A filter blocks known tenant names, IDs, email addresses and IP addresses, but cannot guarantee it catches every private detail.");
    expect(panel).not.toHaveTextContent("intuneautomation.com");
    expect(trigger).not.toHaveTextContent("learn.microsoft.com");
  });

  it("activates the provider when picking another provider's model", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge();
    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge,
    });

    await screen.findByRole("combobox", { name: "Ask about your Microsoft 365 tenant" });
    await user.click(screen.getByLabelText(/Model:/));
    await user.click(await screen.findByRole("menuitemradio", { name: /gpt-5/ }));

    await waitFor(() => {
      expect(bridge.setActiveProvider).toHaveBeenCalledWith("openai");
      expect(bridge.setActiveModel).toHaveBeenCalledWith("openai", "gpt-5");
    });
  });

  it("lists Copilot Fusion tiers by name, says who picks the model, and greys out tiers the plan lacks", async () => {
    const user = userEvent.setup();
    const copilot: ProviderSummary = {
      id: "copilot",
      name: "GitHub Copilot CLI",
      description: "Use models through the GitHub Copilot CLI.",
      isLocal: false,
      status: "connected",
      models: ["fusion-standard"],
      modelLabels: { "fusion-standard": "Copilot Fusion Standard", "fusion-high": "Copilot Fusion High" },
      unavailableModels: [{ id: "fusion-high", reason: "Not included in your Copilot plan." }],
    };
    const bridge = makeMockBridge({}, createMockAppState({ providers: [...mockProviders, copilot] }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });

    await screen.findByRole("combobox", { name: "Ask about your Microsoft 365 tenant" });
    await user.click(screen.getByLabelText(/Model:/));
    const standard = await screen.findByRole("menuitemradio", { name: /Copilot Fusion Standard/ });
    expect(standard).toHaveTextContent("GitHub Copilot CLI · GitHub picks the model for each prompt");
    const high = screen.getByRole("menuitemradio", { name: /Copilot Fusion High/ });
    expect(high).toHaveAttribute("aria-disabled", "true");
    expect(high).toHaveTextContent("Not included in your Copilot plan.");
    await user.click(high);
    expect(bridge.setActiveModel).not.toHaveBeenCalled();

    await user.click(standard);
    await waitFor(() => expect(bridge.setActiveModel).toHaveBeenCalledWith("copilot", "fusion-standard"));
  });

  it("keeps a provider whose every Copilot Fusion tier is outside the plan in the menu, with the reasons", async () => {
    const user = userEvent.setup();
    const copilot: ProviderSummary = {
      id: "copilot", name: "GitHub Copilot CLI", description: "", isLocal: false, status: "error", models: [],
      modelLabels: { "fusion-standard": "Copilot Fusion Standard" },
      unavailableModels: [{ id: "fusion-standard", reason: "Turned off by your organization's policy." }],
    };
    const bridge = makeMockBridge({}, createMockAppState({ providers: [...mockProviders, copilot] }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    await screen.findByRole("combobox", { name: "Ask about your Microsoft 365 tenant" });
    await user.click(screen.getByLabelText(/Model:/));
    const standard = await screen.findByRole("menuitemradio", { name: /Copilot Fusion Standard/ });
    expect(standard).toHaveAttribute("aria-disabled", "true");
    expect(standard).toHaveTextContent("Turned off by your organization's policy.");
    await user.click(standard);
    expect(bridge.setActiveModel).not.toHaveBeenCalled();
  });

  it("re-persists the provider when picking the displayed provider's model", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge();
    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge,
    });

    await screen.findByRole("combobox", { name: "Ask about your Microsoft 365 tenant" });
    await user.click(screen.getByLabelText(/Model:/));
    await user.click(await screen.findByRole("menuitemradio", { name: /llama3\.1/ }));

    await waitFor(() => {
      expect(bridge.setActiveProvider).toHaveBeenCalledWith("ollama");
      expect(bridge.setActiveModel).toHaveBeenCalledWith("ollama", "llama3.1");
    });
  });

  it("shows a setup action when no model is ready", async () => {
    const providers = mockProviders.map((provider) =>
      provider.id === "ollama"
        ? { ...provider, status: "not-installed" as const, models: [] }
        : provider,
    );
    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge: makeMockBridge({}, createMockAppState({ providers })),
    });

    expect(await screen.findByText("No model selected.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set up a model" })).toBeInTheDocument();
  });

  it.each([900, 1100])("keeps Send in the normal composer flow at %dpx", async (width) => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
    const matchMedia = vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: query.includes("max-width: 1100px"),
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          dispatchEvent: vi.fn(() => false),
        }) as MediaQueryList,
    );

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge: makeMockBridge(),
    });

    const send = await screen.findByRole("button", { name: "Send" });
    expect(send.closest(".intune-chat-composer")).toBeInTheDocument();
    expect(send.closest(".fixed")).toBeNull();
    matchMedia.mockRestore();
  });
});

describe("IntuneChat related agent hint", () => {
  it("shows a dismissible related-agent hint after the assistant answer completes", async () => {
    const user = userEvent.setup();
    const inactiveDevicesAgent = createMockAgent({
      slug: "find-inactive-devices",
      name: "Find inactive devices",
      description:
        "Reviews Intune-managed device inactivity by sync age, compliance, OS, ownership, and enrollment signals with review-first cleanup guidance.",
      mode: "read",
      category: "devices",
      scopes: ["DeviceManagementManagedDevices.Read.All"],
    });
    const appState = createMockAppState({
      installedAgents: [inactiveDevicesAgent],
    });
    const bridge = makeMockBridge({}, appState);
    const cacheStatus: GraphCacheStatus = {
      tenantId: appState.activeTenantId,
      resources: [],
    };
    let savedConversation: IntuneChatConversation | null = null;
    let savedMessages: IntuneChatMessage[] = [];

    bridge.listIntuneChatConversations = vi.fn(async () =>
      savedConversation ? [savedConversation] : [],
    );
    bridge.getIntuneChatMessages = vi.fn(async () => savedMessages);
    bridge.streamIntuneChatMessage = vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(
      async (input, onEvent) => {
        const createdAt = "2026-07-05T10:00:00.000Z";
        const conversation: IntuneChatConversation = {
          id: "conversation-1",
          title: input.content,
          createdAt,
          updatedAt: createdAt,
          tenantId: appState.activeTenantId,
          scopeKind: "single-tenant",
        };
        const userMessage: IntuneChatMessage = {
          id: "message-user-1",
          conversationId: conversation.id,
          role: "user",
          content: input.content,
          createdAt,
          status: "completed",
        };
        const activeModel = appState.activeModelByProviderId?.[appState.activeProviderId];
        const streamingAssistantMessage: IntuneChatMessage = {
          id: "message-assistant-1",
          conversationId: conversation.id,
          role: "assistant" as const,
          content: "",
          createdAt,
          status: "streaming",
          providerId: appState.activeProviderId,
          ...(activeModel ? { model: activeModel } : {}),
        };
        const assistantMessage: IntuneChatMessage = {
          ...streamingAssistantMessage,
          content: "Mock answer about stale device sync.",
          status: "completed" as const,
          agentSuggestions: [
            {
              agentSlug: inactiveDevicesAgent.slug,
              agentName: inactiveDevicesAgent.name,
              reason: inactiveDevicesAgent.description,
              confidence: 0.92,
              mode: inactiveDevicesAgent.mode,
              scopes: inactiveDevicesAgent.scopes,
            },
          ],
        };
        const result: SendIntuneChatMessageResult = {
          conversation,
          userMessage,
          assistantMessage,
          cacheStatus,
        };
        savedConversation = conversation;
        savedMessages = [userMessage, assistantMessage];
        onEvent({
          type: "started",
          conversation,
          userMessage,
          assistantMessage: streamingAssistantMessage,
          cacheStatus,
        });
        onEvent({ type: "completed", result });
        return result;
      },
    );

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge,
    });

    const composer = await screen.findByRole("combobox", {
      name: "Ask about your Microsoft 365 tenant",
    });
    await user.type(composer, "Which managed devices have not synced in 45 days?");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("Find inactive devices")).toBeInTheDocument();
    expect(screen.getAllByText("Find inactive devices")).toHaveLength(1);
    expect(
      screen.getByText(
        "Reviews Intune-managed device inactivity by sync age, compliance, OS, ownership, and enrollment signals with review-first cleanup guidance.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run agent" })).toBeInTheDocument();
    // Mode badge and scopes are visible on the collapsed card, without
    // opening Details.
    expect(screen.getByText("Read agent")).toBeInTheDocument();
    expect(screen.getByText("DeviceManagementManagedDevices.Read.All")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Dismiss suggested agent" }),
    );

    expect(screen.queryByText("Find inactive devices")).not.toBeInTheDocument();
  });
});

describe("IntuneChat conversation routes", () => {
  it("does not render a second Chat navigation column at constrained widths", async () => {
    const matchMedia = vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: query.includes("max-width: 1100px"),
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          dispatchEvent: vi.fn(() => false),
        }) as MediaQueryList,
    );
    const conversation: IntuneChatConversation = {
      id: "conversation-drawer-1",
      title: "Windows compliance gaps",
      createdAt: "2026-08-06T10:00:00.000Z",
      updatedAt: "2026-08-06T10:05:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant",
    };
    const bridge = makeMockBridge();
    bridge.listIntuneChatConversations = vi.fn(async () => [conversation]);
    bridge.getIntuneChatMessages = vi.fn(async () => []);

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge,
    });

    await screen.findByRole("heading", { name: "Contoso IT" });
    expect(screen.queryByRole("button", { name: "Show chat panel" })).not.toBeInTheDocument();
    expect(screen.queryByRole("searchbox", { name: "Search conversations" })).not.toBeInTheDocument();
    expect(screen.queryByText("01")).not.toBeInTheDocument();
    matchMedia.mockRestore();
  });

  it("restores a persisted conversation from its URL", async () => {
    const conversation: IntuneChatConversation = {
      id: "conversation-route-1",
      title: "Review stale device evidence",
      createdAt: "2026-08-06T10:00:00.000Z",
      updatedAt: "2026-08-06T10:05:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant",
    };
    const bridge = makeMockBridge();
    bridge.listIntuneChatConversations = vi.fn(async () => [conversation]);
    bridge.getIntuneChatMessages = vi.fn(async () => []);

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId",
      route: "/chat/conversation-route-1",
      bridge,
    });

    await waitFor(() => {
      expect(bridge.getIntuneChatMessages).toHaveBeenCalledWith("conversation-route-1");
    });
    expect(await screen.findByPlaceholderText("Ask a follow-up, or type / to run an agent")).toBeInTheDocument();
  });

  it("hides the legacy trailing agent sentence in stored answers", async () => {
    const conversation: IntuneChatConversation = {
      id: "conversation-legacy-1",
      title: "Stale devices",
      createdAt: "2026-08-06T10:00:00.000Z",
      updatedAt: "2026-08-06T10:05:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant",
    };
    const bridge = makeMockBridge();
    bridge.listIntuneChatConversations = vi.fn(async () => [conversation]);
    bridge.getIntuneChatMessages = vi.fn(async () => [
      {
        id: "legacy-assistant-1",
        conversationId: conversation.id,
        role: "assistant" as const,
        content: "WIN-01 has not synced in 40 days.\n\nDetected matching agent: Find inactive devices.",
        createdAt: "2026-08-06T10:01:00.000Z",
        status: "completed" as const,
      },
    ]);

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId",
      route: "/chat/conversation-legacy-1",
      bridge,
    });

    expect(await screen.findByText(/WIN-01 has not synced in 40 days/)).toBeInTheDocument();
    expect(screen.queryByText(/Detected matching agent/)).not.toBeInTheDocument();
  });

  it("shows the host of each MCP tool call in What ran", async () => {
    const user = userEvent.setup();
    const conversation: IntuneChatConversation = {
      id: "conversation-mcp-1",
      title: "Grace period",
      createdAt: "2026-11-03T10:00:00.000Z",
      updatedAt: "2026-11-03T10:05:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant",
    };
    const bridge = makeMockBridge();
    bridge.listIntuneChatConversations = vi.fn(async () => [conversation]);
    bridge.getIntuneChatMessages = vi.fn(async () => [
      {
        id: "mcp-assistant-1",
        conversationId: conversation.id,
        role: "assistant" as const,
        content: "The grace period is set per noncompliance action.",
        createdAt: "2026-11-03T10:01:00.000Z",
        status: "completed" as const,
        toolTrace: [{
          id: "tool-1",
          tool: "mcp__microsoft-learn__microsoft_docs_search" as const,
          params: { query: "Intune compliance grace period" },
          resultSummary: "Microsoft Learn answered from learn.microsoft.com · 2,400 characters",
          mcpSource: { serverId: "microsoft-learn", serverName: "Microsoft Learn", host: "learn.microsoft.com", tool: "microsoft_docs_search" },
          durationMs: 820,
          createdAt: "2026-11-03T10:00:30.000Z",
          completedAt: "2026-11-03T10:00:31.000Z",
        }],
      },
    ]);

    renderRoute(<IntuneChat />, { path: "/chat/:conversationId", route: "/chat/conversation-mcp-1", bridge });

    await user.click(await screen.findByRole("button", { name: "How the answer was made" }));
    await user.click(screen.getByRole("button", { name: /What ran/ }));
    expect(screen.getByText("MCP tool · Microsoft Learn at learn.microsoft.com · third-party content, not tenant evidence")).toBeInTheDocument();
  });

  it("starts a clean conversation when the host cannot establish ownership of an old chat", async () => {
    const user = userEvent.setup();
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [
        { id: "legacy", title: "Organization unverified", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
      ]),
      getIntuneChatMessages: vi.fn(async () => {
        throw new Error("Error invoking remote method 'openadminos:get-intune-chat-messages': Error: Earlier answers used tenant data, but the original organization cannot be verified. Start a new conversation.");
      }),
    });
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat/legacy", bridge });
    expect(await screen.findByRole("heading", { name: "Organization unverified" })).toBeVisible();
    expect(screen.getByText(/original chat stays on this device/i)).toBeVisible();
    expect(screen.queryByText(/invoking remote method|Reload chat/)).toBeNull();
    expect(screen.getByPlaceholderText("Ask a follow-up, or type / to run an agent")).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Start a new conversation" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Organization unverified" })).toBeNull());
    expect(screen.getByRole("combobox", { name: "Ask about your Microsoft 365 tenant" })).toBeEnabled();
    expect(bridge.deleteIntuneChatConversation).not.toHaveBeenCalled();
  });

  it("shows a recovery state for a deleted or unknown conversation URL", async () => {
    const bridge = makeMockBridge();
    bridge.listIntuneChatConversations = vi.fn(async () => []);
    bridge.getIntuneChatMessages = vi.fn(async () => []);

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId",
      route: "/chat/deleted-conversation",
      bridge,
    });

    expect(
      await screen.findByRole("heading", { name: "Conversation not found" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Start a new conversation" }),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Ask a follow-up, or type / to run an agent")).toBeDisabled();
  });

  it("keeps the URL-owned conversation open without a local history rail", async () => {
    const activeConversation: IntuneChatConversation = {
      id: "conversation-active",
      title: "Active device review",
      createdAt: "2026-08-06T10:00:00.000Z",
      updatedAt: "2026-08-06T10:05:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant",
    };
    const matchingConversation: IntuneChatConversation = {
      ...activeConversation,
      id: "conversation-match",
      title: "Other matching review",
    };
    const bridge = makeMockBridge();
    bridge.listIntuneChatConversations = vi.fn(async () => [
      activeConversation,
      matchingConversation,
    ]);
    bridge.getIntuneChatMessages = vi.fn(async () => []);

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat/conversation-active",
      bridge,
    });

    await waitFor(() => {
      expect(bridge.getIntuneChatMessages).toHaveBeenCalledWith("conversation-active");
    });
    expect(screen.queryByRole("searchbox", { name: "Search conversations" })).not.toBeInTheDocument();
    expect(bridge.getIntuneChatMessages).not.toHaveBeenCalledWith("conversation-match");
  });

  it("renames the open conversation inline with F2 and Enter", async () => {
    const user = userEvent.setup();
    let conversation: IntuneChatConversation = {
      id: "conversation-rename",
      title: "Original title",
      createdAt: "2026-08-06T10:00:00.000Z",
      updatedAt: "2026-08-06T10:05:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant",
    };
    const bridge = makeMockBridge();
    bridge.listIntuneChatConversations = vi.fn(async () => [conversation]);
    bridge.getIntuneChatMessages = vi.fn(async () => []);
    bridge.renameIntuneChatConversation = vi.fn(async (_id, title) => {
      conversation = { ...conversation, title };
      return conversation;
    });

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId",
      route: "/chat/conversation-rename",
      bridge,
    });

    await waitFor(() => expect(bridge.getIntuneChatMessages).toHaveBeenCalledWith("conversation-rename"));
    await waitFor(() => expect(bridge.listIntuneChatConversations).toHaveBeenCalled());
    await user.keyboard("{F2}");
    const titleInput = await screen.findByRole("textbox", { name: "Conversation title" });
    await user.clear(titleInput);
    await user.type(titleInput, "Renamed title");
    expect(titleInput).toHaveValue("Renamed title");
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(bridge.renameIntuneChatConversation).toHaveBeenCalledWith(
        "conversation-rename",
        "Renamed title",
      ),
    );
  });

  it("renders an addressable Workspace detail inside Chat", async () => {
    const workspace: WorkspaceDetail = {
      id: "workspace-1",
      tenantId: "tenant-1",
      tenantName: "Contoso IT",
      title: "Stale device review",
      status: "active",
      evidenceCount: 0,
      conversationCount: 0,
      runCount: 0,
      noteCount: 0,
      createdAt: "2026-08-06T10:00:00.000Z",
      updatedAt: "2026-08-06T10:05:00.000Z",
      evidence: [],
      notes: [],
      links: [],
      instructions: "Keep device evidence tenant-scoped.",
    };
    const bridge = makeMockBridge({
      listWorkspaces: vi.fn(async () => [workspace]),
      getWorkspace: vi.fn(async () => workspace),
    });

    renderRoute(<IntuneChat />, {
      path: "/chat/workspaces/:workspaceId",
      route: "/chat/workspaces/workspace-1",
      bridge,
    });

    expect(await screen.findByText("Pinned evidence")).toBeInTheDocument();
    expect(screen.getAllByText("Stale device review").length).toBeGreaterThan(0);
    expect(screen.queryByRole("radio", { name: "Workspaces" })).not.toBeInTheDocument();
  });

  it("shows an engine notice next to the answer without expanding details", async () => {
    const conversation: IntuneChatConversation = {
      id: "conversation-notice",
      title: "Review devices",
      createdAt: "2026-08-06T10:00:00.000Z",
      updatedAt: "2026-08-06T10:05:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant",
    };
    const notice = "Deterministic retrieval: tiny-2b does not support investigative mode.";
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [conversation]),
      getIntuneChatMessages: vi.fn(async () => [
        {
          id: "answer-1",
          conversationId: conversation.id,
          role: "assistant" as const,
          content: "Two devices need review.",
          status: "completed" as const,
          createdAt: conversation.updatedAt,
          engineNotice: notice,
        },
      ]),
    });
    const user = userEvent.setup();

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId",
      route: "/chat/conversation-notice",
      bridge,
    });

    expect(await screen.findByText("Two devices need review.")).toBeInTheDocument();
    expect(screen.getByText(notice)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "How the answer was made" }));
    expect(screen.getByText(notice)).toBeVisible();
  });

  describe("answer steps and follow-ups", () => {
    const followUp = "Check our 5 macOS devices for Defender in Intune";
    const setup = () => {
      const conversation: IntuneChatConversation = {
        id: "conversation-follow", title: "Defender for macOS", createdAt: "2026-11-04T09:00:00.000Z",
        updatedAt: "2026-11-04T09:01:00.000Z", tenantId: "tenant-1", scopeKind: "single-tenant",
      };
      const bridge = makeMockBridge({
        listIntuneChatConversations: vi.fn(async () => [conversation]),
        getIntuneChatMessages: vi.fn(async () => [
          { id: "q-1", conversationId: conversation.id, role: "user" as const, content: "What does Microsoft Learn say about Defender for macOS?", status: "completed" as const, createdAt: conversation.createdAt },
          {
            id: "a-1", conversationId: conversation.id, role: "assistant" as const, status: "completed" as const, createdAt: conversation.updatedAt,
            content: "Defender for Endpoint on macOS needs full disk access [1].",
            questionKind: "docs" as const,
            followUps: [followUp, "Which Macs miss the system extension profile?"],
            tenantFollowUps: [followUp],
            documentationSources: [{ citation: 1, kind: "mcp" as const, title: "Microsoft Defender for Endpoint on Mac", url: "https://learn.microsoft.com/mac", serverName: "Microsoft Learn", host: "learn.microsoft.com" }],
            steps: [{ id: "s1", kind: "plan" as const, title: "Read the question", status: "completed" as const, origin: "device" as const, originLabel: "On device", startedAt: "", durationMs: 1 }],
          },
        ]),
      });
      renderRoute(<IntuneChat />, { path: "/chat/:conversationId", route: "/chat/conversation-follow", bridge });
      return bridge;
    };

    it("shows the follow-up as ghost text that Tab fills, and sends nothing", async () => {
      const user = userEvent.setup();
      const bridge = setup();
      const composer = await screen.findByLabelText(CHAT_COPY.composerLabel);
      await waitFor(() => expect(composer).toHaveAttribute("placeholder", followUp));
      expect(screen.getByText(`Suggestion: ${followUp}, press Tab to use it, Escape to dismiss`)).toBeInTheDocument();
      expect(composer).toHaveAccessibleDescription(`Suggestion: ${followUp}, press Tab to use it, Escape to dismiss`);
      composer.focus();
      await user.keyboard("{Tab}");
      expect(composer).toHaveValue(followUp);
      expect(composer).toHaveFocus();
      // With text in the composer, Tab moves focus as usual.
      await user.keyboard("{Tab}");
      expect(composer).not.toHaveFocus();
      expect(composer).toHaveValue(followUp);
      expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
      expect(bridge.sendIntuneChatMessage).not.toHaveBeenCalled();
    });

    it("hides the ghost text on Escape or typing, and fills the composer from the one follow-up chip", async () => {
      const user = userEvent.setup();
      const bridge = setup();
      const composer = await screen.findByLabelText(CHAT_COPY.composerLabel);
      await waitFor(() => expect(composer).toHaveAttribute("placeholder", followUp));
      composer.focus();
      await user.keyboard("{Escape}");
      expect(composer).not.toHaveAttribute("placeholder", followUp);
      expect(screen.queryByText(/press Tab to use it/)).toBeNull();

      // One quiet chip: the first follow-up, tagged because the docs answer's follow-up reads tenant data.
      expect(screen.queryByRole("button", { name: "Which Macs miss the system extension profile?" })).toBeNull();
      await user.click(screen.getByRole("button", { name: new RegExp(`^${followUp},\\s*Uses tenant data$`) }));
      expect(composer).toHaveValue(followUp);
      expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
    });

    it("shows no tenant above a docs answer, names Microsoft Learn once in the step summary, and keeps how it was made there", async () => {
      const user = userEvent.setup();
      setup();
      expect(await screen.findByText(/needs full disk access/)).toBeInTheDocument();
      const log = screen.getByRole("log", { name: "Conversation" });
      // No tenant chip: the answer never touched the tenant.
      expect(within(log).queryByText("Contoso IT")).toBeNull();
      expect(within(log).getByRole("button", { name: /1 step/ })).toHaveTextContent("Microsoft Learn · Tenant not used");
      const answer = within(log).getAllByRole("article").at(-1)!;
      expect(within(answer).getAllByText(/Microsoft Learn/).filter((node) => !node.closest("[role=tooltip]"))).toHaveLength(1);
      expect(within(log).queryByText("Tenant data")).toBeNull();
      expect(within(log).queryByText("How I checked")).toBeNull();
      expect(within(log).queryByText(/data from/)).toBeNull();
      await user.click(within(log).getByRole("button", { name: /1 step/ }));
      expect(within(log).getByRole("list", { name: "Steps" })).toBeInTheDocument();
    });

    it("keeps the tenant chip on a mixed answer, with documentation and tenant blocks labelled", async () => {
      const conversation: IntuneChatConversation = {
        id: "conversation-mixed", title: "Macs and Defender", createdAt: "2026-11-04T09:00:00.000Z", updatedAt: "2026-11-04T09:01:00.000Z", tenantId: "tenant-1", scopeKind: "single-tenant",
      };
      const bridge = makeMockBridge({
        listIntuneChatConversations: vi.fn(async () => [conversation]),
        getIntuneChatMessages: vi.fn(async () => [{
          id: "a-mixed", conversationId: conversation.id, role: "assistant" as const, status: "completed" as const, createdAt: conversation.updatedAt,
          content: "Defender needs full disk access [1].\n\n2 of your 5 Macs are noncompliant.",
          questionKind: "mixed" as const,
          documentationSources: [{ citation: 1, kind: "mcp" as const, title: "Microsoft Defender for Endpoint on Mac", url: "https://learn.microsoft.com/mac", serverName: "Microsoft Learn", host: "learn.microsoft.com" }],
          toolTrace: [{ id: "t1", tool: "query_cache" as const, params: {}, resultSummary: "", durationMs: 1, createdAt: "", completedAt: "" }],
          steps: [{ id: "s1", kind: "tool" as const, title: "Queried cached data", status: "completed" as const, origin: "device" as const, originLabel: "On device", startedAt: "", durationMs: 1 }],
        }]),
      });
      renderRoute(<IntuneChat />, { path: "/chat/:conversationId", route: "/chat/conversation-mixed", bridge });
      expect(await screen.findByText(/are noncompliant/)).toBeInTheDocument();
      const log = screen.getByRole("log", { name: "Conversation" });
      expect(within(log).getByText("Contoso IT")).toBeInTheDocument();
      expect(within(log).getByRole("region", { name: "Microsoft Learn" })).toBeInTheDocument();
      expect(within(log).getByRole("region", { name: "Your tenant" })).toBeInTheDocument();
      expect(within(log).getByRole("button", { name: /1 step/ })).not.toHaveTextContent("Tenant not used");
    });

    it("lists consulted local index passages of an uncited answer the same way after a reload", async () => {
      const conversation: IntuneChatConversation = {
        id: "conversation-uncited", title: "Compliance grace period", createdAt: "2026-11-04T09:00:00.000Z", updatedAt: "2026-11-04T09:01:00.000Z", tenantId: "tenant-1", scopeKind: "single-tenant",
      };
      const stored: IntuneChatMessage[] = [{
        id: "a-uncited", conversationId: conversation.id, role: "assistant", status: "completed", createdAt: conversation.updatedAt,
        content: "A device is marked noncompliant once the grace period ends.",
        questionKind: "docs",
        documentationSources: [
          { citation: 1, kind: "docs-index", title: "Compliance policies", file: "intune/compliance.md", indexVersion: "2026-08-26" },
          { citation: 2, kind: "mcp", title: "Compliance grace period", url: "https://learn.microsoft.com/intune/grace", serverName: "Microsoft Learn", host: "learn.microsoft.com" },
        ],
        steps: [{ id: "s1", kind: "plan", title: "Read the question", status: "completed", origin: "device", originLabel: "On device", startedAt: "", durationMs: 1 }],
      }];
      const bridge = makeMockBridge({
        listIntuneChatConversations: vi.fn(async () => [conversation]),
        getIntuneChatMessages: vi.fn(async () => structuredClone(stored)),
      });
      const consultedRows = async () => {
        await screen.findByText(/grace period ends/);
        const consulted = within(screen.getByRole("log", { name: "Conversation" })).getByRole("region", { name: "Consulted" });
        return {
          heading: within(consulted).getByRole("heading").textContent,
          rows: within(consulted).getAllByRole("listitem").map((row) => row.textContent),
          links: within(consulted).queryAllByRole("link").map((link) => link.getAttribute("href")),
        };
      };
      const first = renderRoute(<IntuneChat />, { path: "/chat/:conversationId", route: "/chat/conversation-uncited", bridge });
      const before = await consultedRows();
      expect(before).toEqual({
        heading: "Consulted · learn.microsoft.com, not verified by OpenAdminOS · Local docs index on this device",
        rows: ["Compliance policiesLocal docs index, Aug 26, 2026", "Compliance grace periodlearn.microsoft.com"],
        links: ["https://learn.microsoft.com/intune/grace"],
      });
      first.unmount();
      renderRoute(<IntuneChat />, { path: "/chat/:conversationId", route: "/chat/conversation-uncited", bridge });
      expect(await consultedRows()).toEqual(before);
    });

    it("streams each step live, then folds them into the summary line", async () => {
      const user = userEvent.setup();
      const conversation: IntuneChatConversation = {
        id: "conversation-live", title: "Defender", createdAt: "2026-11-04T09:00:00.000Z", updatedAt: "2026-11-04T09:00:00.000Z", tenantId: "tenant-1", scopeKind: "single-tenant",
      };
      let release: () => void = () => {};
      const step = (overrides: Partial<IntuneChatStep>): IntuneChatStep => ({ id: "s", kind: "plan", title: "Read the question", status: "completed", origin: "device", originLabel: "On device", startedAt: "", durationMs: 1, ...overrides });
      const plan = step({ id: "s1", detail: "Documentation question. Sources: Microsoft Learn. Your tenant is not checked." });
      const asking = step({ id: "s2", kind: "mcp", title: "Asking Microsoft Learn", status: "active", origin: "third-party", originLabel: "learn.microsoft.com", sent: "Defender for Endpoint on macOS", durationMs: undefined });
      const writing = step({ id: "s3", kind: "answer", title: "Working on the answer", status: "active", origin: "model", originLabel: "OpenAI", durationMs: undefined });
      let saved: IntuneChatMessage[] = [];
      const bridge = makeMockBridge({
        listIntuneChatConversations: vi.fn(async () => (saved.length ? [conversation] : [])),
        getIntuneChatMessages: vi.fn(async () => saved),
        streamIntuneChatMessage: vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (input, onEvent) => {
          const userMessage: IntuneChatMessage = { id: "u-live", conversationId: conversation.id, role: "user", content: input.content, status: "completed", createdAt: conversation.createdAt };
          const pending: IntuneChatMessage = { id: "a-live", conversationId: conversation.id, role: "assistant", content: "", status: "streaming", createdAt: conversation.createdAt };
          const cacheStatus = { tenantId: "tenant-1", resources: [] };
          onEvent({ type: "started", conversation, userMessage, assistantMessage: pending, cacheStatus });
          onEvent({ type: "status", conversationId: conversation.id, message: "Asking Microsoft Learn.", stage: "running-tools" });
          onEvent({ type: "steps", conversationId: conversation.id, assistantMessageId: "a-live", steps: [plan, asking, writing] });
          await new Promise<void>((resolve) => { release = resolve; });
          const done = [plan, { ...asking, title: "Asked Microsoft Learn", status: "completed" as const, durationMs: 1200 }, { ...writing, title: "Wrote the answer", status: "completed" as const, durationMs: 3400 }];
          const result = { conversation, userMessage, assistantMessage: { ...pending, status: "completed" as const, content: "Defender needs full disk access.", steps: done }, cacheStatus };
          saved = [userMessage, result.assistantMessage];
          onEvent({ type: "completed", result });
          return result;
        }),
      });
      renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
      const composer = await screen.findByLabelText(CHAT_COPY.composerLabel);
      await user.type(composer, "What does Microsoft Learn say about Defender for macOS?");
      await user.click(screen.getByRole("button", { name: "Send" }));
      const timeline = await screen.findByRole("list", { name: "Steps" });
      const rows = within(timeline).getAllByRole("listitem");
      expect(rows.map((row) => row.textContent)).toEqual([
        expect.stringContaining("Read the question"),
        expect.stringContaining("Asking Microsoft Learn"),
        expect.stringContaining("Working on the answer"),
      ]);
      expect(rows[1]).toHaveTextContent("Defender for Endpoint on macOS");
      expect(rows[1]).toHaveAttribute("aria-current", "step");
      release();
      // The progress line stays briefly after the answer, then the summary replaces the live timeline.
      const summary = await screen.findByRole("button", { name: /3 steps/ }, { timeout: 4000 });
      expect(summary).toHaveAttribute("aria-expanded", "false");
      expect(screen.getByRole("button", { name: "Sent: search text to learn.microsoft.com, answer context to OpenAI" })).toHaveAttribute("aria-expanded", "false");
    });

    it("stops offering the ghost text once the admin types", async () => {
      const user = userEvent.setup();
      setup();
      const composer = await screen.findByLabelText(CHAT_COPY.composerLabel);
      await waitFor(() => expect(composer).toHaveAttribute("placeholder", followUp));
      await user.type(composer, "W");
      await user.clear(composer);
      expect(composer).not.toHaveAttribute("placeholder", followUp);
    });
  });

  it("shows Scroll to latest in its own row above the composer, outside the conversation, only away from the bottom", async () => {
    const user = userEvent.setup();
    const conversation: IntuneChatConversation = {
      id: "conversation-scroll", title: "Long answer", createdAt: "2026-11-04T09:00:00.000Z", updatedAt: "2026-11-04T09:01:00.000Z", tenantId: "tenant-1", scopeKind: "single-tenant",
    };
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [conversation]),
      getIntuneChatMessages: vi.fn(async () => [{ id: "a-long", conversationId: conversation.id, role: "assistant" as const, status: "completed" as const, createdAt: conversation.updatedAt, content: "A long answer." }]),
    });
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId", route: "/chat/conversation-scroll", bridge });
    expect(await screen.findByText("A long answer.")).toBeInTheDocument();
    const log = screen.getByRole("log", { name: "Conversation" });
    Object.defineProperty(log, "scrollHeight", { configurable: true, value: 2000 });
    Object.defineProperty(log, "clientHeight", { configurable: true, value: 600 });
    log.scrollTop = 1380;
    fireEvent.scroll(log);
    expect(screen.queryByRole("button", { name: "Scroll to latest" })).toBeNull();
    log.scrollTop = 400;
    fireEvent.scroll(log);
    const button = screen.getByRole("button", { name: "Scroll to latest" });
    expect(log).not.toContainElement(button);
    const row = screen.getByTestId("scroll-to-latest-row");
    expect(row.className).not.toMatch(/\babsolute\b/);
    // Above the composer in the same column.
    expect(row.compareDocumentPosition(screen.getByLabelText(CHAT_COPY.composerLabel)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(button);
    expect(screen.queryByRole("button", { name: "Scroll to latest" })).toBeNull();
  });

  it("exposes the transcript as a log and focuses the composer on open", async () => {
    const conversation: IntuneChatConversation = {
      id: "conversation-log",
      title: "Review devices",
      createdAt: "2026-08-06T10:00:00.000Z",
      updatedAt: "2026-08-06T10:05:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant",
    };
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [conversation]),
      getIntuneChatMessages: vi.fn(async () => []),
    });
    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId",
      route: "/chat/conversation-log",
      bridge,
    });

    expect(await screen.findByRole("log", { name: "Conversation" })).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Ask about your Microsoft 365 tenant" }),
    ).toHaveFocus();
  });

  it("renders recovery actions for a non-send error and reloads on request", async () => {
    let groupCalls = 0;
    const bridge = makeMockBridge({
      listTenantGroups: vi.fn(async () => {
        groupCalls += 1;
        if (groupCalls === 1) throw new Error("Tenant groups are unavailable.");
        return [];
      }),
    });
    const user = userEvent.setup();

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge,
    });

    expect(await screen.findByText("The requested action could not be completed.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload chat" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Settings" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reload chat" }));
    await vi.waitFor(() => expect(groupCalls).toBeGreaterThan(1));
    await vi.waitFor(() =>
      expect(screen.queryByText("The requested action could not be completed.")).not.toBeInTheDocument(),
    );
  });

  it("lets a non-send error be dismissed in place", async () => {
    const bridge = makeMockBridge({
      listTenantGroups: vi.fn(async () => {
        throw new Error("Tenant groups are unavailable.");
      }),
    });
    const user = userEvent.setup();

    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId?",
      route: "/chat",
      bridge,
    });

    expect(await screen.findByText("The requested action could not be completed.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Dismiss error" }));
    expect(screen.queryByText("The requested action could not be completed.")).not.toBeInTheDocument();
  });

  it("shows the oldest source age in the answer header, not the newest", async () => {
    const conversation: IntuneChatConversation = {
      id: "conversation-sources",
      title: "Review devices",
      createdAt: "2026-08-06T10:00:00.000Z",
      updatedAt: "2026-08-06T10:05:00.000Z",
      tenantId: "tenant-1",
      scopeKind: "single-tenant",
    };
    const now = Date.now();
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [conversation]),
      getIntuneChatMessages: vi.fn(async () => [
        {
          id: "answer-1",
          conversationId: conversation.id,
          role: "assistant" as const,
          content: "Eight devices are noncompliant.",
          status: "completed" as const,
          createdAt: conversation.updatedAt,
          sources: [
            {
              resource: "managedDevices" as const,
              label: "Managed devices",
              rows: 9,
              source: "cache" as const,
              refreshedAt: new Date(now - 3 * 60 * 60 * 1000).toISOString(),
            },
            {
              resource: "users" as const,
              label: "Users",
              rows: 4,
              source: "live" as const,
              refreshedAt: new Date(now - 30 * 1000).toISOString(),
            },
          ],
        },
      ]),
    });

    const user = userEvent.setup();
    renderRoute(<IntuneChat />, {
      path: "/chat/:conversationId",
      route: "/chat/conversation-sources",
      bridge,
    });

    expect(await screen.findByText("Eight devices are noncompliant.")).toBeInTheDocument();
    expect(screen.getByText(/oldest data from 3 hours ago/)).toBeInTheDocument();
    expect(screen.queryByText(/data from just now/)).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Sources" })).not.toBeInTheDocument();
    expect(screen.queryByText("· 9 rows")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "How the answer was made" }));
    expect(screen.getByText("Sources")).toBeVisible();
  });
});

it.each([false, true])("reviews a suggested write agent before starting (dry run %s)", async dryRun => {
  const user = userEvent.setup();
  const conversation = { id: "dry-chat", title: "Dry run", tenantId: "tenant-1", scopeKind: "single-tenant" as const,
    createdAt: "2026-10-31T12:00:00Z", updatedAt: "2026-10-31T12:00:00Z" };
  const agent = createMockAgent();
  const bridge = makeMockBridge({
    listIntuneChatConversations: vi.fn(async () => [conversation]),
    getIntuneChatMessages: vi.fn(async () => [{ id: "dry-message", conversationId: conversation.id, role: "assistant" as const,
      content: "Review this installed workflow.", status: "completed" as const, createdAt: conversation.createdAt,
      agentSuggestions: [{ agentSlug: agent.slug, agentName: agent.name, mode: "write" as const, reason: "Requested change", confidence: 1, scopes: agent.scopes }] }]),
  });
  function StateProbe() { const location = useLocation(); return <output data-testid="dry-location">{JSON.stringify({ path: location.pathname, state: location.state })}</output>; }
  renderWithAppState(<Routes><Route path="/chat/:conversationId" element={<IntuneChat />} /><Route path="/agents/:slug/confirm" element={<><Agents startRunOnOpen /><StateProbe /></>} /></Routes>, { route: "/chat/dry-chat", bridge });
  const [prepare, preview] = await screen.findAllByRole("button", { name: /^(Prepare changes|Dry run)$/ });
  expect(prepare).toHaveTextContent("Prepare changes");
  expect(prepare).toHaveAttribute("data-variant", "primary");
  expect(preview).toHaveTextContent("Dry run");
  expect(preview).toHaveAttribute("data-variant", "secondary");
  await user.click(dryRun ? preview : prepare);
  expect(screen.getByTestId("dry-location")).toHaveTextContent("/agents/device-offboard/confirm");
  expect(bridge.startRun).not.toHaveBeenCalled();
  const review = within(await screen.findByRole("dialog", { name: dryRun ? "Review dry run" : "Review run" }));
  await user.click(review.getByRole("button", { name: dryRun ? "Start dry run" : "Prepare changes" }));
  await waitFor(() => expect(bridge.startRun).toHaveBeenCalledWith("device-offboard", expect.objectContaining({ expectedOllamaCloud: false })));
  expect(vi.mocked(bridge.startRun).mock.calls[0]?.[1]?.dryRun).toBe(dryRun ? true : undefined);
  expect(vi.mocked(bridge.startRun).mock.calls[0]?.[1]).toMatchObject({
    source: { type: "intune-chat", conversationId: conversation.id, messageId: "dry-message" },
    tenantId: conversation.tenantId, chatRequestId: expect.any(String),
  });
});

/**
 * The event sequence of a streamed docs answer, as the host sends it
 * (recorded from the app store): the first step at once, status lines,
 * the step list several times, one MCP call, then the answer.
 */
function liveRunFixture() {
  const conversation: IntuneChatConversation = {
    id: "chat-live-run", title: "how does defender onboarding for macos work?", createdAt: "2026-11-04T10:49:54.264Z",
    updatedAt: "2026-11-04T10:49:54.264Z", tenantId: "tenant-1", scopeKind: "single-tenant",
  };
  const userMessage: IntuneChatMessage = { id: "u-live-run", conversationId: conversation.id, role: "user", content: conversation.title, status: "completed", createdAt: conversation.createdAt };
  const pending: IntuneChatMessage = { id: "a-live-run", conversationId: conversation.id, role: "assistant", content: "", status: "streaming", createdAt: conversation.createdAt, providerId: "openai" };
  const step = (overrides: Partial<IntuneChatStep>): IntuneChatStep => ({ id: "step-1", kind: "plan", title: "Reading the question", status: "active", origin: "device", originLabel: "On device", startedAt: "2026-11-04T10:49:54.275Z", ...overrides });
  const plan = step({});
  const planDone = step({ title: "Read the question", status: "completed", durationMs: 40, detail: "Sources available: Microsoft Learn. The model classifies the question." });
  const working = step({ id: "step-2", kind: "answer", title: "Working", origin: "model", originLabel: "OpenAI Codex", detail: "gpt-6-sol" });
  const chose = { ...working, title: "Chose to ask Microsoft Learn", status: "completed" as const, durationMs: 9300, detail: "gpt-6-sol · Classified as a docs question. Sources: Microsoft Learn. Your tenant is not checked." };
  const asking = step({ id: "step-3", kind: "mcp", title: "Asking Microsoft Learn", origin: "third-party", originLabel: "learn.microsoft.com", detail: "microsoft_docs_search", sent: "Defender for Endpoint onboarding on macOS" });
  const asked = { ...asking, title: "Asked Microsoft Learn", status: "completed" as const, durationMs: 1200, detail: "microsoft_docs_search · 10 results" };
  const working2 = step({ id: "step-4", kind: "answer", title: "Working", origin: "model", originLabel: "OpenAI Codex", detail: "gpt-6-sol" });
  const answered = { ...working2, title: "Wrote the answer", status: "completed" as const, durationMs: 15400 };
  const base = { conversationId: conversation.id, assistantMessageId: pending.id };
  const status = (message: string): IntuneChatStreamEvent => ({ type: "status", conversationId: conversation.id, message, stage: "running-tools" });
  const finalText = "Onboarding has three parts [1].";
  const result: SendIntuneChatMessageResult = {
    conversation, userMessage,
    assistantMessage: { ...pending, status: "completed", content: finalText, steps: [planDone, chose, asked, answered] },
    cacheStatus: { tenantId: "tenant-1", resources: [] },
  };
  const events: IntuneChatStreamEvent[] = [
    { type: "started", conversation, userMessage, assistantMessage: pending, cacheStatus: result.cacheStatus },
    { type: "steps", ...base, steps: [plan] },
    status("Checking cached tenant data."),
    status("Investigative mode started."),
    { type: "steps", ...base, steps: [planDone, working] },
    { type: "steps", ...base, steps: [planDone, chose] },
    { type: "steps", ...base, steps: [planDone, chose, asking] },
    status("Asking Microsoft Learn at learn.microsoft.com: microsoft_docs_search."),
    { type: "steps", ...base, steps: [planDone, chose, asked] },
    status("Microsoft Learn answered from learn.microsoft.com · 12,000 characters · shortened"),
    { type: "steps", ...base, steps: [planDone, chose, asked, working2] },
    { type: "steps", ...base, steps: [planDone, chose, asked, answered] },
    status("Model response started."),
    { type: "delta", ...base, delta: finalText, content: finalText, providerId: "openai" },
    { type: "completed", result },
  ];
  return { conversation, userMessage, result, events, finalText };
}

/** The text after the tenant on the pending scope line. */
const scopeLine = (log: HTMLElement) => log.querySelector(".chat-scope-shimmer")?.textContent;

describe("IntuneChat live run", () => {
  it("names only the current step on the scope line, never a tool result", async () => {
    const user = userEvent.setup();
    const { conversation, userMessage, result, events } = liveRunFixture();
    let emit: (event: IntuneChatStreamEvent) => void = () => {};
    let finish: () => void = () => {};
    const bridge = makeMockBridge({
      streamIntuneChatMessage: vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (_input, onEvent) => {
        emit = onEvent;
        await new Promise<void>((resolve) => { finish = resolve; });
        return result;
      }),
      getIntuneChatMessages: vi.fn(async () => [userMessage, result.assistantMessage]),
      listIntuneChatConversations: vi.fn(async () => [conversation]),
    });
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    await user.type(await screen.findByLabelText(CHAT_COPY.composerLabel), conversation.title);
    await user.click(screen.getByRole("button", { name: "Send" }));
    const log = await screen.findByRole("log", { name: "Conversation" });
    const seen: Array<string | null | undefined> = [scopeLine(log)];
    for (const event of events.slice(0, -2)) {
      act(() => emit(event));
      seen.push(scopeLine(log));
    }
    expect(new Set(seen)).toEqual(new Set(["Reading the question", "Working", "Chose to ask Microsoft Learn", "Asking Microsoft Learn", "Asked Microsoft Learn", "Wrote the answer"]));
    expect(within(log).queryByText(/12,000 characters|answered from learn\.microsoft\.com|Investigative mode started/)).toBeNull();
    act(() => emit(events.at(-2)!));
    act(() => emit(events.at(-1)!));
    finish();
  });

  it("never rearranges visible steps when a tool step arrives while a model step runs", async () => {
    const user = userEvent.setup();
    const { conversation, userMessage, result, events } = liveRunFixture();
    let emit: (event: IntuneChatStreamEvent) => void = () => {};
    let finish: () => void = () => {};
    const bridge = makeMockBridge({
      streamIntuneChatMessage: vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (_input, onEvent) => {
        emit = onEvent;
        await new Promise<void>((resolve) => { finish = resolve; });
        return result;
      }),
      getIntuneChatMessages: vi.fn(async () => [userMessage, result.assistantMessage]),
      listIntuneChatConversations: vi.fn(async () => [conversation]),
    });
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    await user.type(await screen.findByLabelText(CHAT_COPY.composerLabel), conversation.title);
    await user.click(screen.getByRole("button", { name: "Send" }));
    const log = await screen.findByRole("log", { name: "Conversation" });
    const rows = () => within(within(log).getByRole("list", { name: "Steps" })).getAllByRole("listitem").map((row) => row.textContent ?? "");
    const base = { conversationId: conversation.id, assistantMessageId: "a-live-run" };
    const plan: IntuneChatStep = { id: "step-1", kind: "plan", title: "Read the question", status: "completed", origin: "device", originLabel: "On device", startedAt: "", durationMs: 40 };
    const working: IntuneChatStep = { id: "step-2", kind: "answer", title: "Working", status: "active", origin: "model", originLabel: "OpenAI Codex", startedAt: "" };
    const asking: IntuneChatStep = { id: "step-3", kind: "mcp", title: "Asking Microsoft Learn", status: "active", origin: "third-party", originLabel: "learn.microsoft.com", startedAt: "", sent: "Defender for macOS" };
    act(() => emit(events[0]!));
    act(() => emit({ type: "steps", ...base, steps: [plan, working] }));
    expect(rows()).toEqual([expect.stringContaining("Read the question"), expect.stringContaining("Working")]);
    // A list that puts the new step above the running one, as an older host did.
    act(() => emit({ type: "steps", ...base, steps: [plan, asking, working] }));
    expect(rows()).toEqual([expect.stringContaining("Read the question"), expect.stringContaining("Working"), expect.stringContaining("Asking Microsoft Learn")]);
    act(() => emit({ type: "steps", ...base, steps: [plan, { ...asking, title: "Asked Microsoft Learn", status: "completed" }, { ...working, title: "Chose to ask Microsoft Learn", status: "completed" }] }));
    expect(rows()).toEqual([expect.stringContaining("Read the question"), expect.stringContaining("Chose to ask Microsoft Learn"), expect.stringContaining("Asked Microsoft Learn")]);
    act(() => emit(events.at(-1)!));
    finish();
  });

  it("shows the scope line and the steps from the moment of sending until the answer, never an empty answer area", async () => {
    const user = userEvent.setup();
    const { conversation, userMessage, result, events } = liveRunFixture();
    let emit: (event: IntuneChatStreamEvent) => void = () => {};
    let finish: () => void = () => {};
    const bridge = makeMockBridge({
      streamIntuneChatMessage: vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (_input, onEvent) => {
        emit = onEvent;
        await new Promise<void>((resolve) => { finish = resolve; });
        return result;
      }),
      getIntuneChatMessages: vi.fn(async () => [userMessage, result.assistantMessage]),
      listIntuneChatConversations: vi.fn(async () => [conversation]),
    });
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    const composer = await screen.findByLabelText(CHAT_COPY.composerLabel);
    await user.type(composer, conversation.title);
    await user.click(screen.getByRole("button", { name: "Send" }));
    const log = await screen.findByRole("log", { name: "Conversation" });
    const answerArea = () => {
      const steps = within(log).getByRole("list", { name: "Steps" });
      expect(within(log).getByText("Contoso IT")).toBeInTheDocument();
      return within(steps).getAllByRole("listitem").map((row) => row.textContent ?? "");
    };
    // Before the host has started the run, and after it started but sent no step yet.
    expect(answerArea()).toEqual([expect.stringContaining("Reading the question")]);
    expect(scopeLine(log)).toBe("Reading the question");
    act(() => emit(events[0]!));
    expect(answerArea()).toEqual([expect.stringContaining("Reading the question")]);
    for (const event of events.slice(1, -2)) {
      act(() => emit(event));
      expect(answerArea().length).toBeGreaterThan(0);
    }
    expect(answerArea()).toEqual([
      expect.stringContaining("Read the question"),
      expect.stringContaining("Chose to ask Microsoft Learn"),
      expect.stringContaining("Asked Microsoft Learn"),
      expect.stringContaining("Wrote the answer"),
    ]);
    act(() => emit(events.at(-2)!));
    expect(answerArea()).toHaveLength(4);
    act(() => emit(events.at(-1)!));
    finish();
    expect(await screen.findByRole("button", { name: /4 steps/ }, { timeout: 4000 })).toBeInTheDocument();
  });

  it("stays on the page the admin opened when a run finishes after they left Chat", async () => {
    const user = userEvent.setup();
    const { conversation, userMessage, result, events } = liveRunFixture();
    let saved: IntuneChatMessage[] = [];
    let listed: IntuneChatConversation[] = [];
    let emit: (event: IntuneChatStreamEvent) => void = () => {};
    let finish: () => void = () => {};
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => listed),
      getIntuneChatMessages: vi.fn(async () => saved),
      streamIntuneChatMessage: vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (_input, onEvent) => {
        emit = onEvent;
        saved = [userMessage];
        listed = [conversation];
        await new Promise<void>((resolve) => { finish = resolve; });
        saved = [userMessage, result.assistantMessage];
        return result;
      }),
    });
    renderWithAppState(
      <Routes>
        <Route path="/chat/:conversationId?" element={<AppShell><IntuneChat /><LocationProbe /></AppShell>} />
        <Route path="/marketplace" element={<AppShell><LocationProbe /></AppShell>} />
      </Routes>,
      { route: "/chat", bridge },
    );
    await user.type(await screen.findByLabelText(CHAT_COPY.composerLabel), conversation.title);
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce());
    act(() => events.slice(0, 5).forEach((event) => emit(event)));
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(`/chat/${conversation.id}`));

    await user.click(screen.getByRole("link", { name: "Marketplace" }));
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/marketplace"));
    act(() => events.slice(5).forEach((event) => emit(event)));
    await act(async () => {
      finish();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(screen.getByTestId("location")).toHaveTextContent("/marketplace");
    // The sidebar still lists the conversation.
    expect(await screen.findByTitle(conversation.title)).toBeInTheDocument();
  });

  it("keeps the scope line and the live steps after Chat is opened again during the run", async () => {
    const user = userEvent.setup();
    const { conversation, userMessage, result, events } = liveRunFixture();
    let saved: IntuneChatMessage[] = [];
    let listed: IntuneChatConversation[] = [];
    let emit: (event: IntuneChatStreamEvent) => void = () => {};
    let finish: () => void = () => {};
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => listed),
      getIntuneChatMessages: vi.fn(async () => saved),
      streamIntuneChatMessage: vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (_input, onEvent) => {
        emit = onEvent;
        // The host saves the question first; the answer is saved when it is done.
        saved = [userMessage];
        listed = [conversation];
        await new Promise<void>((resolve) => { finish = resolve; });
        saved = [userMessage, result.assistantMessage];
        return result;
      }),
    });
    renderWithAppState(
      <Routes>
        <Route path="/chat/:conversationId?" element={<AppShell><IntuneChat /></AppShell>} />
        <Route path="/marketplace" element={<AppShell><LocationProbe /></AppShell>} />
      </Routes>,
      { route: "/chat", bridge },
    );
    const composer = await screen.findByLabelText(CHAT_COPY.composerLabel);
    await user.type(composer, conversation.title);
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce());
    act(() => events.slice(0, 5).forEach((event) => emit(event)));
    await waitFor(() => expect(scopeLine(screen.getByRole("log", { name: "Conversation" }))).toBe("Working"));

    // The admin opens another page and comes back while the answer runs.
    await user.click(screen.getByRole("link", { name: "Marketplace" }));
    expect(await screen.findByTestId("location")).toHaveTextContent("/marketplace");
    await user.click(await screen.findByTitle(conversation.title));

    const log = await screen.findByRole("log", { name: "Conversation" });
    await waitFor(() => expect(scopeLine(log)).toBe("Working"));
    expect(within(log).getByText("Contoso IT")).toBeInTheDocument();
    const timeline = within(log).getByRole("list", { name: "Steps" });
    expect(within(timeline).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      expect.stringContaining("Read the question"),
      expect.stringContaining("Working"),
    ]);
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    // Later events reach the page that is showing the conversation now.
    act(() => events.slice(5, 9).forEach((event) => emit(event)));
    expect(await within(within(log).getByRole("list", { name: "Steps" })).findByText("Asked Microsoft Learn")).toBeInTheDocument();
    act(() => events.slice(9).forEach((event) => emit(event)));
    finish();
    expect(await within(log).findByText(/Onboarding has three parts/, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /4 steps/ }, { timeout: 4000 })).toBeInTheDocument();
  });
});

describe("IntuneChat edit while a send is finishing (review round 4)", () => {
  it("keeps Edit disabled until the send settles, then loads the prompt into the composer", async () => {
    const user = userEvent.setup();
    const bridge = streamingBridge(createMockAppState());
    // The conversation reload after the answer is slow: the send has not
    // finished although the answer is already shown.
    const list = vi.mocked(bridge.listIntuneChatConversations);
    const original = list.getMockImplementation()!;
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    let calls = 0;
    list.mockImplementation(async (...args) => {
      calls += 1;
      if (calls > 1) await held;
      return original(...args);
    });
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    const composer = await screen.findByRole("combobox", { name: "Ask about your Microsoft 365 tenant" });
    const prompt = "Which managed devices have not synced in the last 7 days?";
    await user.type(composer, prompt);
    await user.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText(/17 of 119 managed devices have not checked in/);
    const edit = screen.getByRole("button", { name: "Edit and resend prompt" });
    expect(edit).toBeDisabled();
    await act(async () => release());
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit and resend prompt" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Edit and resend prompt" }));
    expect(screen.getByRole("combobox", { name: "Ask about your Microsoft 365 tenant" })).toHaveValue(prompt);
  });
});

it("says Azure OpenAI answers through the Azure OpenAI API in the hosted confirmation (design round review 2, Muse D)", async () => {
  const user = userEvent.setup();
  const azure = { ...mockProviders.find((provider) => provider.id === "azure-openai")!, status: "available" as const, models: ["gpt-4o"], defaultModel: "gpt-4o" };
  const bridge = makeMockBridge(
    {},
    createMockAppState({
      activeProviderId: "azure-openai",
      providers: mockProviders.map((provider) => (provider.id === "azure-openai" ? azure : provider)),
    }),
  );
  renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
  const composer = await screen.findByRole("combobox", { name: "Ask about your Microsoft 365 tenant" });
  await user.type(composer, "Which Windows devices are stale?");
  await user.click(screen.getByRole("button", { name: "Send" }));
  const dialog = await screen.findByRole("dialog", { name: "Send this question to Azure OpenAI?" });
  expect(dialog).toHaveTextContent("Azure OpenAI answers through the Azure OpenAI API.");
  expect(dialog).not.toHaveTextContent("Azure OpenAI answers through Azure OpenAI.");
});

describe("IntuneChat timestamp presentation", () => {
  const locale = "de-DE";
  const timeZone = "Europe/Berlin";
  const timestamp = "2020-04-02T23:15:00.000Z";
  const dateOptions = { timeZone, year: "numeric", month: "short", day: "numeric" } as const;
  const conversation = {
    id: "timestamp-conversation",
    title: "Windows devices",
    createdAt: timestamp,
    updatedAt: timestamp,
    tenantId: "tenant-1",
    scopeKind: "single-tenant",
  } satisfies IntuneChatConversation;
  const answer = {
    id: "timestamp-answer",
    conversationId: conversation.id,
    role: "assistant",
    content: "One Windows device.",
    createdAt: timestamp,
    status: "completed",
  } satisfies IntuneChatMessage;

  function renderTimestampChat(overrides: Partial<OpenAdminOSApi>) {
    const bridge = makeMockBridge({
      chatDateTimeLocale: { locale, timeZone },
      listIntuneChatConversations: async () => [conversation],
      getIntuneChatMessages: async () => [answer],
      ...overrides,
    });
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId", route: `/chat/${conversation.id}`, bridge });
  }

  it("localizes the inline refresh timestamp on a legacy cache trace", async () => {
    const user = userEvent.setup();
    const dateTime = new Intl.DateTimeFormat(locale, { ...dateOptions, hour: "2-digit", minute: "2-digit" });
    renderTimestampChat({
      getIntuneChatMessages: async () => [{
        ...answer,
        toolTrace: [{
          id: "legacy-cache-trace",
          tool: "query_cache",
          params: {},
          resultSummary: `1 row; snapshot ${timestamp}`,
          durationMs: 1,
          createdAt: timestamp,
          completedAt: timestamp,
        }],
      }],
    });

    await user.click(await screen.findByRole("button", { name: "How the answer was made" }));
    await user.click(screen.getByRole("button", { name: /What ran/ }));
    expect(screen.getByText(`1 row · Snapshot refreshed ${dateTime.format(new Date(timestamp))}`)).toBeInTheDocument();
  });

  it("labels an epoch timestamp as stale in the answer tooltip", async () => {
    renderTimestampChat({
      getIntuneChatMessages: async () => [{ ...answer, createdAt: "1970-01-01T00:00:00.000Z" }],
    });

    expect(await screen.findByTitle("Answered Before the last write (stale)")).toBeInTheDocument();
  });

  it("shows the localized sync date without a time in the expanded device table", async () => {
    const user = userEvent.setup();
    const dateOnly = new Intl.DateTimeFormat(locale, dateOptions);
    const counts = { windowsDevices: 1, compliant: 1, nonCompliant: 0, unknown: 0 };
    const tenant = { tenantId: "tenant-1", tenantName: "Contoso" };
    const job: MultiTenantChatJob = {
      id: "timestamp-job",
      conversationId: conversation.id,
      prompt: conversation.title,
      tenantScope: { kind: "all" },
      resolvedTenantIds: [tenant.tenantId],
      providerId: "ollama",
      providerName: "Ollama",
      providerIsLocal: true,
      status: "completed",
      createdAt: timestamp,
      updatedAt: timestamp,
      preflight: {
        id: "timestamp-preflight",
        prompt: conversation.title,
        tenantScope: { kind: "all" },
        resolvedTenantIds: [tenant.tenantId],
        resolvedGroups: [],
        resources: ["managedDevices"],
        providerId: "ollama",
        providerName: "Ollama",
        providerIsLocal: true,
        generatedAt: timestamp,
        tenants: [],
        canRun: true,
      },
      progress: [],
      summary: { ...counts, tenantsScanned: 1, failedTenants: 0, skippedTenants: 0, staleTenants: 0 },
      comparisons: [{ ...tenant, ...counts, status: "ready", lastRefresh: timestamp, warnings: [] }],
      deviceRows: [{
        ...tenant,
        deviceName: "WIN-01",
        complianceState: "compliant",
        operatingSystem: "Windows",
        lastSyncDateTime: timestamp,
        stale: false,
      }],
      assistantText: answer.content,
      exportDossierMarkdown: "",
    };
    renderTimestampChat({
      listIntuneChatConversations: async () => [{ ...conversation, scopeKind: "multi-tenant", multiTenantJobId: job.id }],
      getMultiTenantChatJob: async () => job,
    });

    await user.click(await screen.findByRole("button", { name: "Contoso" }));
    const deviceTable = screen.getByRole("columnheader", { name: "Last sync" }).closest("table")!;
    const deviceRow = within(deviceTable).getByRole("row", { name: /WIN-01/ });
    expect(within(deviceRow).getByRole("cell", { name: dateOnly.format(new Date(timestamp)) })).toBeInTheDocument();
  });
});

it("expands an attached list and exports all rows as safe CSV", async () => {
  const saveTextFile = vi.fn().mockResolvedValue({ canceled: false });
  const rows = Array.from({ length: 216 }, (_, index) => [`app-${index}`, index ? `App ${index}` : "=1+1"]);
  renderWithAppState(<ChatAnswerTable table={{
    resource: "mobileApps", filters: "All cached rows", totalCount: rows.length,
    columns: ["id", "displayName"], rows, refreshedAt: "2026-11-24T06:39:00.000Z",
  }} />, { bridge: makeMockBridge({ saveTextFile }) });
  const toggle = screen.getByRole("button", { name: /216 rows · mobileApps/ });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(toggle);
  expect(screen.getByText("App 199")).toBeVisible();
  expect(screen.queryByText("App 215")).not.toBeInTheDocument();
  expect(screen.getByText(/Showing the first 200 of 216 rows/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
  const lines = saveTextFile.mock.calls[0]?.[0].content.trimEnd().split("\n");
  expect(lines).toHaveLength(217);
  expect(lines[0]).toBe("id,displayName");
  expect(lines[1]).toContain("'=1+1");
});

it("exports 10,000 cached rows beyond the general text-file size limit", async () => {
  const saveTextFile = vi.fn().mockResolvedValue({ canceled: false });
  const rows = Array.from({ length: 10_000 }, (_, index) => [`app-${index}`, "x".repeat(220)]);
  renderWithAppState(<ChatAnswerTable table={{
    resource: "mobileApps", filters: "Windows apps", totalCount: rows.length,
    columns: ["id", "displayName"], rows, refreshedAt: "2026-11-24T06:39:00.000Z",
  }} />, { bridge: makeMockBridge({ saveTextFile }) });
  await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
  const exported = saveTextFile.mock.calls[0]?.[0];
  expect(exported.suggestedName).toBe("mobileApps-Windows-apps-10000-2026-11-24.csv");
  expect(exported.content.length).toBeGreaterThan(2_000_000);
  expect(exported.content.length).toBeLessThan(8 * 1024 * 1024);
  expect(exported.content.trimEnd().split("\n")).toHaveLength(10_001);
  expect(exported.content).toContain("app-9999,");
});

it.each([
  ["cache", 3, true],
  ["live", 3, false],
  ["cache", 0, false],
  ["cache", 3, false, "other"],
  ["cache", 3, false, "unknown"],
  ["cache", 3, false, "multi"],
  ["cache", 3, false, "error"],
  ["cache", 3, false, "pending"],
] as const)("offers the cached-data link for source %s with %s rows when eligible", async (source, rows, visible, scenario?) => {
  const conversation: IntuneChatConversation = {
    id: "cache-footer", title: "Device inventory", tenantId: scenario === "other" ? "tenant-2" : "tenant-1",
    ...(scenario === "multi" || scenario === "pending" ? { scopeKind: "multi-tenant" } : {}),
    createdAt: "2026-11-24T09:00:00.000Z", updatedAt: "2026-11-24T09:00:00.000Z",
  };
  const bridge = makeMockBridge({
    listIntuneChatConversations: vi.fn(async () => scenario === "pending" || scenario === "unknown" ? [] : [conversation]),
    getIntuneChatMessages: vi.fn(async (): Promise<IntuneChatMessage[]> => [{
      id: "cache-answer", role: "assistant", conversationId: conversation.id, status: "completed",
      createdAt: conversation.createdAt, content: "Device inventory is ready.",
      sources: [{ resource: "managedDevices", label: "Managed devices", source, rows, ...(scenario === "error" ? { error: "Refresh failed" } : {}), refreshedAt: conversation.updatedAt }],
    }]),
  });
  function PendingChat() {
    const { setPendingConversation } = useConversations();
    return <>
      <button onClick={() => setPendingConversation(conversation)}>Set pending conversation</button>
      <IntuneChat />
    </>;
  }
  renderRoute(scenario === "pending"
    ? <ConversationWorkspaceProvider><PendingChat /></ConversationWorkspaceProvider>
    : <IntuneChat />, { path: "/chat/:conversationId", route: "/chat/cache-footer", bridge });
  if (scenario === "pending") {
    await screen.findByRole("heading", { name: "Conversation not found" });
    fireEvent.click(screen.getByRole("button", { name: "Set pending conversation" }));
    const answer = await screen.findByText("Device inventory is ready.");
    expect(within(answer.closest("[data-message-id]") as HTMLElement).getByText("Multiple tenants")).toBeInTheDocument();
  } else if (scenario === "other" || scenario === "unknown") {
    await screen.findByRole("heading", { name: "Conversation not found" });
  } else {
    await screen.findByText("Device inventory is ready.");
  }
  const link = screen.queryByRole("link", { name: /View cached data/ });
  if (visible) expect(link).toHaveAttribute("href", "/settings/data?resource=managedDevices");
  else expect(link).not.toBeInTheDocument();
});
