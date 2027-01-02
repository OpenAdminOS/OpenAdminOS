import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { StrictMode } from "react";
import { useLocation } from "react-router";
import { chatDraftSlot, writeChatDraft } from "../shared/chat-drafts";
import { companionDraftScope } from "../shared/companion-draft";
import { rememberHostedChatConsent } from "../shared/hosted-chat-consent";
import { createMockAppState, makeMockBridge, mockTenant, renderRoute } from "../test/test-utils";
import { CHAT_COPY } from "../copy";
import MenuBarCompanion from "./MenuBarCompanion";
import IntuneChat from "./IntuneChat";

const question = "Which devices need review?";
const hosted = createMockAppState({ activeProviderId: "openai" });
function Location() {
  const { pathname, search } = useLocation();
  return <output data-testid="destination">{pathname}{search}</output>;
}

function openChat(take = vi.fn(async () => question)) {
  const bridge = makeMockBridge({ takeCompanionDraft: take }, hosted);
  renderRoute(<StrictMode><Location /><IntuneChat /></StrictMode>, {
    path: "/chat/:conversationId?", route: "/chat?companionDraft=reference", bridge,
  });
  return bridge;
}

it.each(["placed", "busy", "unavailable"] as const)("moves a hosted question only when Chat acknowledges placement (%s)", async outcome => {
  const bridge = makeMockBridge({ openCompanionDraft: vi.fn(async () => outcome) }, hosted);
  const user = userEvent.setup();
  renderRoute(<MenuBarCompanion />, { path: "/companion", route: "/companion", bridge });
  const button = await screen.findByRole("button", { name: "Review in app" });
  const input = screen.getByRole("textbox", { name: "Ask about this tenant" });
  await user.type(input, question);
  await user.click(button);
  expect(bridge.openCompanionDraft).toHaveBeenCalledWith(companionDraftScope(hosted), question);
  expect(bridge.openMainWindow).not.toHaveBeenCalled();
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  expect(input).toHaveValue(outcome === "placed" ? "" : question);
});

it("keeps Review in app from sending if another window remembers consent", async () => {
  const bridge = makeMockBridge({}, hosted);
  const user = userEvent.setup();
  renderRoute(<MenuBarCompanion />, { path: "/companion", route: "/companion", bridge });
  const button = await screen.findByRole("button", { name: "Review in app" });
  await user.type(screen.getByRole("textbox", { name: "Ask about this tenant" }), question);
  rememberHostedChatConsent(mockTenant.id, "openai");
  await user.click(button);
  expect(bridge.openCompanionDraft).toHaveBeenCalledWith(companionDraftScope(hosted), question);
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
});

it("uses the current account, connection, organization and model to bind a transfer", () => {
  const scope = companionDraftScope(hosted);
  expect(scope).toBeTruthy();
  expect(companionDraftScope({ ...hosted, activeTenantId: undefined })).toBeNull();
  expect(companionDraftScope({ ...hosted, activeOrganizationId: "wrong" })).toBeNull();
  expect(companionDraftScope({ ...hosted, activeProviderId: "ollama" })).not.toBe(scope);
  for (const change of [{ connectionId: "reconnected" }, { homeAccountId: "other" }]) {
    expect(companionDraftScope({ ...hosted, tenants: [{ ...mockTenant, ...change }] })).not.toBe(scope);
  }
});

it("fills Chat once, clears the reference and waits for Send and hosted consent", async () => {
  const user = userEvent.setup();
  const bridge = openChat();
  const composer = await screen.findByDisplayValue(question);
  await waitFor(() => expect(composer).toHaveFocus());
  await waitFor(() => expect(screen.getByTestId("destination").textContent).toBe("/chat"));
  expect(bridge.takeCompanionDraft).toHaveBeenCalledOnce();
  expect(bridge.takeCompanionDraft).toHaveBeenCalledWith("reference", companionDraftScope(hosted));
  expect(bridge.finishCompanionDraft).toHaveBeenCalledWith("reference", true);
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Send" }));
  const confirm = await screen.findByRole("button", { name: "Send through Codex" });
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  await user.click(confirm);
  expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();
});

it("keeps a saved draft in the new conversation", async () => {
  writeChatDraft(chatDraftSlot(null, mockTenant), "My existing draft");
  const bridge = openChat();
  expect(await screen.findByText(/still in the menu bar/)).toBeVisible();
  expect(screen.getByDisplayValue("My existing draft")).toBeVisible();
  expect(bridge.finishCompanionDraft).toHaveBeenCalledWith("reference", false);
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
});

it("never overwrites typing while the companion draft is in flight", async () => {
  let resolve!: (text: string) => void;
  const promise = new Promise<string>(done => { resolve = done; });
  const bridge = openChat(vi.fn(() => promise));
  await waitFor(() => expect(bridge.takeCompanionDraft).toHaveBeenCalledOnce());
  const composer = screen.getByRole("combobox", { name: CHAT_COPY.composerLabel });
  await userEvent.type(composer, "New text");
  await act(async () => resolve(question));
  expect(composer).toHaveValue("New text");
  expect(bridge.finishCompanionDraft).toHaveBeenCalledWith("reference", false);
});
