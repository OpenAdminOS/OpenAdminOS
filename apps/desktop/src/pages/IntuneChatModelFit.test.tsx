import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import IntuneChat from "./IntuneChat";
import { createMockAppState, makeMockBridge, mockProviders, renderRoute, renderWithAppState } from "../test/test-utils";
import { useAppState } from "../state";
import type {
  GraphCacheStatus,
  IntuneChatConversation,
  IntuneChatMessage,
  OpenAdminOSApi,
  SendIntuneChatMessageInput,
  SendIntuneChatMessageResult,
} from "../shared/openAdminOS";
import { CHAT_COPY } from "../copy";
import { MODEL_FIT_COPY } from "../copy/model-fit";
import { modelFitModelName } from "../components/ModelFitNotice";
import { chatDraftSlot, readChatDraft } from "../shared/chat-drafts";

const QUESTION = "List every device with its compliance policies, profiles and last sign-in, grouped by owner.";
const tenantId = createMockAppState().activeTenantId!;
const draftSlot = chatDraftSlot("conversation-fit", createMockAppState().tenants.find(tenant => tenant.id === tenantId));
const conversation: IntuneChatConversation = {
  id: "conversation-fit",
  title: QUESTION,
  createdAt: "2026-11-19T09:00:00.000Z",
  updatedAt: "2026-11-19T09:00:01.000Z",
  tenantId,
  scopeKind: "single-tenant",
};

/** The first send fails for its size on the local model; a send with an override answers on the chosen provider. */
function fitBridge(
  state = createMockAppState(),
  failedModel = "llama3.1",
  reason: "context-too-small" | "no-evidence" = "context-too-small",
  failure: Partial<Pick<IntuneChatMessage, "content" | "error" | "toolTrace" | "failureParts">> = {},
) {
  let saved: IntuneChatMessage[] = [];
  let count = 0;
  return makeMockBridge(
    {
      listIntuneChatConversations: vi.fn(async () => (saved.length ? [conversation] : [])),
      getIntuneChatMessages: vi.fn(async () => saved),
      streamIntuneChatMessage: vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (input: SendIntuneChatMessageInput, onEvent) => {
        count += 1;
        const userMessage: IntuneChatMessage = { id: `user-${count}`, conversationId: conversation.id, role: "user", content: input.content, status: "completed", createdAt: conversation.createdAt };
        const override = input.modelOverride;
        const assistantMessage: IntuneChatMessage = override
          ? {
              id: `assistant-${count}`, conversationId: conversation.id, role: "assistant", status: "completed", createdAt: "2026-11-19T09:00:02.000Z",
              content: "Contoso has 412 managed devices across 187 owners.",
              providerId: override.providerId, model: override.model,
              switchedFrom: { providerId: "ollama", model: "llama3.1", reason: "context-too-small" },
            }
          : {
              id: `assistant-${count}`, conversationId: conversation.id, role: "assistant", status: "failed", createdAt: "2026-11-19T09:00:01.000Z",
              content: "The selected LLM provider failed while answering this chat message.",
              providerId: "ollama", model: failedModel,
              error: "Ollama context size too small",
              ...failure,
              modelFit: { reason: "context-too-small", providerId: "ollama", model: failedModel, neededTokens: 40652, limitTokens: 16384, offerId: `fit_${count}`, offerExpiresAt: Date.now() + 15 * 60_000 },
            };
        if (!override && reason === "no-evidence") {
          assistantMessage.status = "completed";
          assistantMessage.content = "Contoso has 412 managed devices.";
          delete assistantMessage.error;
          assistantMessage.modelFit = { reason, providerId: "ollama", model: failedModel, offerId: `fit_${count}`, offerExpiresAt: Date.now() + 15 * 60_000 };
        }
        saved = [...saved, userMessage, assistantMessage];
        const cacheStatus: GraphCacheStatus = { tenantId, resources: [] };
        const result: SendIntuneChatMessageResult = { conversation, userMessage, assistantMessage, cacheStatus };
        if (assistantMessage.status === "completed") onEvent({ type: "completed", result });
        else onEvent({ type: "failed", result, error: assistantMessage.error! });
        return result;
      }),
    },
    state,
  );
}

async function sendTooLarge(bridge: ReturnType<typeof fitBridge>) {
  const user = userEvent.setup();
  renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
  await user.click(await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel }));
  await user.paste(QUESTION);
  await user.click(screen.getByRole("button", { name: "Send" }));
  const notice = await screen.findByRole("region", { name: "llama3.1 cannot fit this request" });
  return { user, notice };
}

afterEach(() => window.localStorage.clear());

describe("IntuneChat model fit (mockup 36)", () => {
  it("names Apple Foundation's one model by the provider, not its internal id", () => {
    expect(modelFitModelName({ providerId: "apple-foundation", model: "system-language-model" })).toBe("Apple Intelligence");
  });

  it("offers another model alongside a cached answer and keeps the reason on reload", async () => {
    const bridge = fitBridge(createMockAppState(), "llama3.1", "no-evidence");
    const user = userEvent.setup();
    const chat = renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    await user.click(await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel }));
    await user.paste(QUESTION);
    await user.click(screen.getByRole("button", { name: "Send" }));

    const title = "llama3.1 answered without checking tenant data";
    const notice = await screen.findByRole("region", { name: title });
    expect(screen.getByText("Contoso has 412 managed devices.")).toBeInTheDocument();
    expect(within(notice).getByText("Chat answered from cached data.")).toBeInTheDocument();
    expect(within(notice).getByText("Ask this again with")).toBeInTheDocument();
    expect(within(notice).getByRole("button", { name: "Run with Codex" })).toBeInTheDocument();

    chat.unmount();
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: `/chat/${conversation.id}`, bridge });
    const reason = await screen.findByText("Chat answered from cached data.");
    expect(reason.closest("[data-model-fit-reason]")).toHaveTextContent(title);
    expect(screen.queryByRole("button", { name: "Run with Codex" })).toBeNull();
  });

  it("shows the notice with the numbers and each hosted provider's location label, with nothing preselected", async () => {
    const bridge = fitBridge();
    const { notice } = await sendTooLarge(bridge);
    expect(within(notice).getByText("This request needs about 40,652 tokens. llama3.1 is set to 16,384.")).toBeInTheDocument();
    expect(within(notice).getByText("Nothing goes to another provider unless you choose one.")).toBeInTheDocument();
    expect(within(notice).getByText("Codex · location set by your account")).toBeInTheDocument();
    expect(within(notice).getByText("Uses your Codex sign-in. The request counts toward that account's usage or bill.")).toBeInTheDocument();
    // Claude Code is not installed in this state, so it is not offered.
    expect(within(notice).queryByRole("button", { name: "Run with Claude Code" })).toBeNull();
    // Every choice is a plain button, none focused or marked.
    const runWithCodex = within(notice).getByRole("button", { name: "Run with Codex" });
    expect(notice.contains(document.activeElement)).toBe(false);
    expect(runWithCodex).not.toHaveAttribute("aria-pressed");
    expect(within(notice).queryByRole("radio")).toBeNull();
    // The live region mounts empty and then gets its text, so a screen reader reads it out.
    await waitFor(() => expect(within(notice).getByRole("status")).toHaveTextContent("llama3.1 cannot fit this request. Choices follow."));
    // The generic error is replaced by the notice.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();
  });

  it("keeps a partial answer and cache notice visible while offering another model and after dismissal", async () => {
    const partial = "Three devices are stale.";
    const cache = "Open the cached results below or export them as CSV.";
    const failure = "The selected LLM provider failed while answering this chat message. Ollama context size too small ";
    const bridge = fitBridge(undefined, undefined, "context-too-small", { content: [partial, failure, cache].join("\n\n") });
    const { user, notice } = await sendTooLarge(bridge);
    expect(screen.getByText(partial)).toBeVisible();
    expect(screen.getByText(cache)).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(within(notice).getByRole("button", { name: "Keep on llama3.1" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(failure.trim());
    expect(screen.getByText(partial)).toBeVisible();
    expect(screen.getByText(cache)).toBeVisible();
    expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();
  });

  it("reveals the cache notice after the host's public source list when model choices shrink the transcript", async () => {
    const cache = "Open the cached results below or export them as CSV.";
    const sources = [{ title: "Device guidance", url: "https://learn.microsoft.com/devices" }, { title: "Compliance", url: "https://learn.microsoft.com/compliance" }];
    const bridge = fitBridge(undefined, undefined, "context-too-small", {
      content: [
        "Three devices are stale.",
        "The selected LLM provider failed while answering this chat message. Ollama context size too small",
        "Public web sources:\n" + sources.map(source => `- [${source.title}](<${source.url}>)`).join("\n"),
        cache,
      ].join("\n\n"),
      toolTrace: [{
        id: "search", tool: "web_search", params: {}, resultSummary: "Found two results", webSources: sources,
        durationMs: 42, createdAt: conversation.createdAt, completedAt: conversation.updatedAt,
      }],
    });
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    try {
      const { notice } = await sendTooLarge(bridge);
      const details = screen.getByText(cache);
      expect(scroll.mock.contexts.some(element => element instanceof HTMLElement && element.contains(details))).toBe(true);
      expect(notice.contains(document.activeElement)).toBe(false);
      expect(screen.queryByText(/Public web sources:/)).toBeNull();
      expect(within(screen.getByRole("list", { name: "Sources" })).getAllByRole("link")).toHaveLength(2);
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      scroll.mockRestore();
    }
  });

  it("keeps an independent web verification warning visible before and after declining another model", async () => {
    const error = "Public web research could not be verified. The search provider was unavailable. Check your connection and try again.";
    const cache = "Open the cached results below or export them as CSV.";
    const bridge = fitBridge(undefined, undefined, "context-too-small", { error, content: [error, cache].join("\r\n\r\n") });
    const { user, notice } = await sendTooLarge(bridge);
    expect(screen.getByRole("alert")).toHaveTextContent(error);
    expect(screen.getByText(cache)).toBeVisible();
    await user.click(within(notice).getByRole("button", { name: "Keep on llama3.1" }));
    expect(screen.getByRole("alert")).toHaveTextContent(error);
    expect(screen.getByText(cache)).toBeVisible();
    expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();
  });

  it("uses the host's failure kind and boundaries even when the error wording changes", async () => {
    const partial = "Three devices are stale.";
    const notice = "Open the cached results below or export them as CSV.";
    const error = "Public sources could not be checked. Try again.";
    const bridge = fitBridge(undefined, undefined, "context-too-small", {
      error, content: `${partial}\n\nA differently formatted export.\n\n${notice}`,
      failureParts: { kind: "web-verification", partialLength: partial.length, notices: [notice] },
    });
    await sendTooLarge(bridge);
    expect(screen.getByText(partial)).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent(error);
    expect(screen.getByText(notice)).toBeVisible();
    expect(screen.queryByText(/differently formatted export/)).toBeNull();
  });

  it("withdraws the visible choices when the host deadline passes", async () => {
    let expire: (() => void) | undefined;
    // jsdom returns a browser timer id, while the test types include Node's timer overload.
    const realTimeout = window.setTimeout.bind(window) as unknown as typeof globalThis.setTimeout;
    const timeout = vi.spyOn(window, "setTimeout").mockImplementation((handler, delay, ...args) => {
      if (delay !== undefined && delay > 14 * 60_000 && delay <= 15 * 60_000 && typeof handler === "function") {
        expire = () => handler(...args);
      }
      return realTimeout(handler, delay, ...args);
    });
    try {
      const bridge = fitBridge();
      const { notice } = await sendTooLarge(bridge);
      expect(within(notice).getByRole("button", { name: "Run with Codex" })).toBeInTheDocument();
      expect(expire).toBeTypeOf("function");
      act(() => expire?.());
      expect(await screen.findByText("This choice has expired. Send the question again.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Run with Codex" })).toBeNull();
      expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();
    } finally {
      timeout.mockRestore();
    }
  });

  it("closes a hosted confirmation without sending if clicked after the deadline", async () => {
    const bridge = fitBridge();
    const { user, notice } = await sendTooLarge(bridge);
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));
    const confirmation = await screen.findByRole("dialog", { name: "Run this request with Codex?" });
    // Simulate waking from sleep before the expiry timer fires.
    const realNow = Date.now;
    const now = vi.spyOn(Date, "now").mockImplementation(() => realNow() + 15 * 60_000);
    try {
      fireEvent.click(within(confirmation).getByRole("button", { name: "Send through Codex" }));
      expect(await screen.findByText("This choice has expired. Send the question again.")).toBeInTheDocument();
      expect(confirmation).not.toBeInTheDocument();
      expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();
    } finally {
      now.mockRestore();
    }
  });

  it("sends nothing to the hosted provider until the per-request accept, then answers with it and says where data went", async () => {
    const bridge = fitBridge();
    const { user, notice } = await sendTooLarge(bridge);
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));
    const accept = await screen.findByRole("dialog", { name: "Run this request with Codex?" });
    expect(within(accept).getByText("llama3.1 cannot fit it. Codex answers this one request. Your next message goes to llama3.1 again.")).toBeInTheDocument();
    expect(within(accept).getByText("Codex · location set by your account", { exact: false }).tagName).toBe("DD");
    expect(within(accept).getByText("Counts toward your Codex account's usage or bill")).toBeInTheDocument();
    expect(within(accept).getByText("Asked for every request. Nothing is remembered.")).toBeInTheDocument();
    expect(within(accept).queryByRole("checkbox")).toBeNull();
    // Choosing the provider did not send, and Enter in the accept step does not either.
    expect(within(accept).getByRole("button", { name: "Send through Codex" })).not.toHaveFocus();
    await user.keyboard("{Enter}");
    expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();

    await user.click(within(accept).getByRole("button", { name: "Send through Codex" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledTimes(2));
    const input = vi.mocked(bridge.streamIntuneChatMessage).mock.calls[1]![0];
    expect(input.content).toBe(QUESTION);
    expect(input.modelOverride).toEqual({ offerId: "fit_1", providerId: "openai", model: "gpt-5", destination: "dest-openai" });
    expect(input.hostedProviderConsent).toMatchObject({ tenantId, providerId: "openai", model: "gpt-5" });
    expect(input.hostedProviderConsent).not.toHaveProperty("remember");

    const answeredBy = (await screen.findByText("Answered by")).parentElement!;
    // The question that was retried leaves the composer and the stored draft.
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveValue("");
    expect(readChatDraft(draftSlot)).toBe("");
    expect(answeredBy).toHaveTextContent("Answered by Codex · location set by your account for this request only. Chat is back on llama3.1.");
  });

  it("shows the exact question in the accept step and closes it unsent when the composer changes", async () => {
    const bridge = fitBridge();
    const { user, notice } = await sendTooLarge(bridge);
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));
    const accept = await screen.findByRole("dialog", { name: "Run this request with Codex?" });
    expect(accept.querySelector("[data-model-fit-question]")).toHaveTextContent(QUESTION);
    // A long question scrolls by keyboard: the quote is a tab stop.
    expect(accept.querySelector("[data-model-fit-question]")).toHaveAttribute("tabindex", "0");
    // The admin removes part of the question while the accept step is open.
    const composer = screen.getByRole("combobox", { name: CHAT_COPY.composerLabel });
    await user.clear(composer);
    await user.click(composer);
    await user.paste("List devices grouped by owner.");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Run this request with Codex?" })).toBeNull());
    expect(screen.getByText(/^Your question or attachments changed, so nothing was sent\./)).toBeInTheDocument();
    expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();
  });

  it("says where the accepted request is going while it runs", async () => {
    const bridge = fitBridge();
    let release: () => void = () => undefined;
    const stream = bridge.streamIntuneChatMessage;
    // The accepted request stays in progress until released.
    bridge.streamIntuneChatMessage = vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (input, onEvent, options) => {
      if (input.modelOverride) await new Promise<void>((resolve) => { release = resolve; });
      return stream(input, onEvent, options);
    });
    const { user, notice } = await sendTooLarge(bridge);
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));
    const accept = await screen.findByRole("dialog", { name: "Run this request with Codex?" });
    await user.click(within(accept).getByRole("button", { name: "Send through Codex" }));
    const line = (await screen.findByText("Sending to")).parentElement!;
    expect(line).toHaveTextContent("Sending to Codex · location set by your account for this request only.");
    release();
    expect(await screen.findByText("Answered by")).toBeInTheDocument();
  });

  it("sends an accepted request once when Send is clicked twice in the same tick", async () => {
    const bridge = fitBridge();
    const { user, notice } = await sendTooLarge(bridge);
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));
    const send = within(await screen.findByRole("dialog", { name: "Run this request with Codex?" })).getByRole("button", { name: "Send through Codex" });
    // Both clicks land before React re-renders, so the sending state has not changed yet.
    act(() => {
      send.click();
      send.click();
    });
    await screen.findByText("Answered by");
    expect(bridge.streamIntuneChatMessage).toHaveBeenCalledTimes(2);
  });

  it("keeps a narrower draft the admin typed when the original question is retried", async () => {
    const bridge = fitBridge();
    const { user } = await sendTooLarge(bridge);
    await screen.findByDisplayValue(QUESTION);
    fireEvent.change(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel }), { target: { value: "List devices by owner." } });
    await user.click(within(await screen.findByRole("region", { name: "llama3.1 cannot fit this request" })).getByRole("button", { name: "Run with Codex" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Run this request with Codex?" })).getByRole("button", { name: "Send through Codex" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledTimes(2));
    expect(vi.mocked(bridge.streamIntuneChatMessage).mock.calls[1]![0].content).toBe(QUESTION);
    await screen.findByText("Answered by");
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveValue("List devices by owner.");
  });

  it("does not say the request went anywhere when the host refuses the retry", async () => {
    const bridge = fitBridge();
    const stream = bridge.streamIntuneChatMessage;
    bridge.streamIntuneChatMessage = vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (input, onEvent, options) => {
      if (input.modelOverride) throw new Error("Codex's settings changed after you chose it, so nothing was sent. Choose it again to review where the request goes.");
      return stream(input, onEvent, options);
    });
    const { user, notice } = await sendTooLarge(bridge);
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Run this request with Codex?" })).getByRole("button", { name: "Send through Codex" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledTimes(2));
    await screen.findByText(/settings changed after you chose it, so nothing was sent/);
    expect(screen.queryByText("Attempted through")).toBeNull();
    expect(screen.queryByText("Sending to")).toBeNull();
    // The error says to choose again, so the choices are there to choose from.
    expect(await screen.findByRole("region", { name: "llama3.1 cannot fit this request" })).toBeInTheDocument();
    // A second refusal of the same offer does not bring it back again.
    await user.click(within(screen.getByRole("region", { name: "llama3.1 cannot fit this request" })).getByRole("button", { name: "Run with Codex" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Run this request with Codex?" })).getByRole("button", { name: "Send through Codex" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.queryByRole("region", { name: "llama3.1 cannot fit this request" })).toBeNull());
  });

  it("does not show the choices again when the host says the offer has ended", async () => {
    const bridge = fitBridge();
    const stream = bridge.streamIntuneChatMessage;
    bridge.streamIntuneChatMessage = vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (input, onEvent, options) => {
      if (input.modelOverride) throw new Error("This choice is no longer available, so nothing was sent. Send the question again.");
      return stream(input, onEvent, options);
    });
    const { user, notice } = await sendTooLarge(bridge);
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Run this request with Codex?" })).getByRole("button", { name: "Send through Codex" }));
    await screen.findByText(/no longer available, so nothing was sent/);
    expect(screen.queryByRole("region", { name: "llama3.1 cannot fit this request" })).toBeNull();
  });

  it("does not show the choices again when a retry fails after the host started it", async () => {
    const bridge = fitBridge();
    const stream = bridge.streamIntuneChatMessage;
    bridge.streamIntuneChatMessage = vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (input, onEvent, options) => {
      if (input.modelOverride) {
        // The host used the offer, reported the start, and then the stream broke.
        onEvent({
          type: "started",
          conversation,
          userMessage: { id: "user-x", conversationId: conversation.id, role: "user", content: input.content, status: "completed", createdAt: conversation.createdAt },
          assistantMessage: { id: "assistant-x", conversationId: conversation.id, role: "assistant", content: "", status: "streaming", createdAt: conversation.createdAt, providerId: "openai", model: "gpt-5",
            switchedFrom: { providerId: "ollama", model: "llama3.1", reason: "context-too-small", toOnDevice: false } },
          cacheStatus: { tenantId, resources: [] },
        });
        throw new Error("The connection to Chat was lost while answering.");
      }
      return stream(input, onEvent, options);
    });
    const { user, notice } = await sendTooLarge(bridge);
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Run this request with Codex?" })).getByRole("button", { name: "Send through Codex" }));
    await screen.findByText(/connection to Chat was lost/);
    expect(screen.queryByRole("region", { name: "llama3.1 cannot fit this request" })).toBeNull();
  });

  it("lists a larger local model only after its reported context fits the request", async () => {
    const providers = mockProviders.map((provider) => provider.id === "ollama"
      ? { ...provider, models: ["llama3.1", "small-context:12b", "unknown-context:14b", "fits:20b"] }
      : provider);
    const bridge = fitBridge(createMockAppState({ providers }));
    bridge.getModelFitContextWindow = vi.fn(async (_providerId, model) =>
      model === "fits:20b" ? 65536 : model === "small-context:12b" ? 16384 : undefined);
    const { notice } = await sendTooLarge(bridge);
    expect(await within(notice).findByRole("button", { name: "Use fits:20b" })).toBeInTheDocument();
    expect(within(notice).getByText("Reported context window: 65,536 tokens.")).toBeInTheDocument();
    expect(within(notice).queryByRole("button", { name: /Use (small-context|unknown-context)/ })).not.toBeInTheDocument();
    expect(bridge.getModelFitContextWindow).toHaveBeenCalledTimes(3);
  });

  it("keeps the admin's narrower draft stored when a larger local model fails too", async () => {
    const providers = mockProviders.map((provider) => (provider.id === "ollama" ? { ...provider, models: ["llama3.1:8b", "gpt-oss:20b"], defaultModel: "llama3.1:8b" } : provider));
    // The alternative reports enough context to be offered.
    const bridge = fitBridge(createMockAppState({ providers, activeModelByProviderId: { ollama: "llama3.1:8b" } }), "llama3.1:8b");
    bridge.getModelFitContextWindow = vi.fn(async () => 65536);
    const stream = bridge.streamIntuneChatMessage;
    bridge.streamIntuneChatMessage = vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (input, onEvent, options) => {
      // The larger local model fails for its size as well.
      if (input.modelOverride?.providerId === "ollama") return stream({ ...input, modelOverride: undefined }, onEvent, options);
      return stream(input, onEvent, options);
    });
    const user = userEvent.setup();
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    await user.click(await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel }));
    await user.paste(QUESTION);
    await user.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByDisplayValue(QUESTION);
    fireEvent.change(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel }), { target: { value: "List devices by owner." } });
    await user.click(await within(await screen.findByRole("region", { name: "llama3.1:8b cannot fit this request" })).findByRole("button", { name: "Use gpt-oss:20b" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(readChatDraft(draftSlot)).toBe("List devices by owner."));
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveValue("List devices by owner.");
  });

  it("keeps a cleared draft cleared when a larger local model fails too", async () => {
    const providers = mockProviders.map((provider) => (provider.id === "ollama" ? { ...provider, models: ["llama3.1:8b", "gpt-oss:20b"], defaultModel: "llama3.1:8b" } : provider));
    const bridge = fitBridge(createMockAppState({ providers, activeModelByProviderId: { ollama: "llama3.1:8b" } }), "llama3.1:8b");
    bridge.getModelFitContextWindow = vi.fn(async () => 65536);
    const stream = bridge.streamIntuneChatMessage;
    bridge.streamIntuneChatMessage = vi.fn<OpenAdminOSApi["streamIntuneChatMessage"]>(async (input, onEvent, options) =>
      input.modelOverride?.providerId === "ollama" ? stream({ ...input, modelOverride: undefined }, onEvent, options) : stream(input, onEvent, options));
    const user = userEvent.setup();
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: "/chat", bridge });
    await user.click(await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel }));
    await user.paste(QUESTION);
    await user.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByDisplayValue(QUESTION);
    fireEvent.change(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel }), { target: { value: "" } });
    await user.click(await within(await screen.findByRole("region", { name: "llama3.1:8b cannot fit this request" })).findByRole("button", { name: "Use gpt-oss:20b" }));
    await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledTimes(2));
    await screen.findByRole("region", { name: "llama3.1:8b cannot fit this request" });
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveValue("");
    expect(readChatDraft(draftSlot)).toBe("");
  });

  it("asks for the accept even when hosted sends to Codex were remembered for this tenant", async () => {
    window.localStorage.setItem(`openadminos:intune-chat-hosted-consent:v1:${tenantId}:openai`, "true");
    const bridge = fitBridge();
    const { user, notice } = await sendTooLarge(bridge);
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));
    expect(await screen.findByRole("dialog", { name: "Run this request with Codex?" })).toBeInTheDocument();
    expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();
  });

  it("keeps the local model when declined, with the question back and a plain next step", async () => {
    const bridge = fitBridge();
    const { user, notice } = await sendTooLarge(bridge);
    await user.click(within(notice).getByRole("button", { name: "Keep on llama3.1" }));
    expect(screen.queryByRole("region", { name: "llama3.1 cannot fit this request" })).toBeNull();
    expect(await screen.findByText(/^Kept on llama3\.1\. Nothing was sent\. Narrow the question/)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveValue(QUESTION);
    expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();
  });

  it("keeps a draft the admin cleared when declining", async () => {
    const bridge = fitBridge();
    const { user } = await sendTooLarge(bridge);
    // The question is back in the composer once the conversation opens; the admin clears it.
    await screen.findByDisplayValue(QUESTION);
    fireEvent.change(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel }), { target: { value: "" } });
    await user.click(within(await screen.findByRole("region", { name: "llama3.1 cannot fit this request" })).getByRole("button", { name: "Keep on llama3.1" }));
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveValue("");
  });

  it("puts the question back when Split is chosen with an empty composer", async () => {
    const bridge = fitBridge();
    const { user } = await sendTooLarge(bridge);
    await screen.findByDisplayValue(QUESTION);
    fireEvent.change(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel }), { target: { value: "" } });
    await user.click(within(await screen.findByRole("region", { name: "llama3.1 cannot fit this request" })).getByRole("button", { name: "Split the question" }));
    expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveValue(QUESTION);
  });

  it("offers no hosted provider when the managed policy allows only local ones", async () => {
    const state = createMockAppState({
      // The main process leaves out what the policy does not allow.
      providers: mockProviders.filter((provider) => provider.isLocal),
      managedPolicy: { files: [], values: { allowedProviders: ["ollama", "apple-foundation", "lm-studio"] }, sources: {}, locked: [], issues: [] },
    });
    const { notice } = await sendTooLarge(fitBridge(state));
    expect(within(notice).queryByRole("button", { name: /^Run with/ })).toBeNull();
    expect(within(notice).getByText("Your organization's policy does not allow a hosted provider for this request.")).toBeInTheDocument();
  });
  it("still says where the request went when the switched answer fails", async () => {
    const failedSwitch: IntuneChatMessage = {
      id: "assistant-switch", conversationId: conversation.id, role: "assistant", status: "failed", createdAt: "2026-11-19T09:00:02.000Z",
      content: "The selected LLM provider failed while answering this chat message.", error: "Codex stopped sending output.",
      providerId: "openai", model: "gpt-5", switchedFrom: { providerId: "ollama", model: "llama3.1", reason: "context-too-small" },
    };
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [conversation]),
      getIntuneChatMessages: vi.fn(async (): Promise<IntuneChatMessage[]> => [
        { id: "user-switch", conversationId: conversation.id, role: "user", content: QUESTION, status: "completed", createdAt: conversation.createdAt },
        failedSwitch,
      ]),
    });
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: `/chat/${conversation.id}`, bridge });
    const line = (await screen.findByText("Attempted through")).parentElement!;
    expect(line).toHaveTextContent("Attempted through Codex · location set by your account for this request only. Chat is back on llama3.1.");
  });

  it("does not say Chat is back on the model it left once Chat uses another provider", async () => {
    const answered: IntuneChatMessage = {
      id: "assistant-old", conversationId: conversation.id, role: "assistant", status: "completed", createdAt: "2026-11-19T09:00:02.000Z",
      content: "Contoso has 412 managed devices across 187 owners.",
      providerId: "openai", model: "gpt-5", switchedFrom: { providerId: "ollama", model: "llama3.1", reason: "context-too-small" },
    };
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [conversation]),
      getIntuneChatMessages: vi.fn(async (): Promise<IntuneChatMessage[]> => [
        { id: "user-old", conversationId: conversation.id, role: "user", content: QUESTION, status: "completed", createdAt: conversation.createdAt },
        answered,
      ]),
    }, createMockAppState({ activeProviderId: "openai" }));
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: `/chat/${conversation.id}`, bridge });
    const line = (await screen.findByText("Answered by")).parentElement!;
    expect(line).toHaveTextContent("Answered by Codex · location set by your account for this request only.");
    expect(line).not.toHaveTextContent("Chat is back on");
  });

  it("keeps the reason on a stored failed answer after a reload, without the choices", async () => {
    const stored: IntuneChatMessage = {
      id: "assistant-stored", conversationId: conversation.id, role: "assistant", status: "failed", createdAt: "2026-11-19T09:00:01.000Z",
      content: "The selected LLM provider failed while answering this chat message.", error: "Ollama context size too small",
      providerId: "ollama", model: "llama3.1",
      modelFit: { reason: "context-too-small", providerId: "ollama", model: "llama3.1", neededTokens: 40652, limitTokens: 16384 },
    };
    const bridge = makeMockBridge({
      listIntuneChatConversations: vi.fn(async () => [conversation]),
      getIntuneChatMessages: vi.fn(async (): Promise<IntuneChatMessage[]> => [
        { id: "user-stored", conversationId: conversation.id, role: "user", content: QUESTION, status: "completed", createdAt: conversation.createdAt },
        stored,
      ]),
    });
    renderRoute(<IntuneChat />, { path: "/chat/:conversationId?", route: `/chat/${conversation.id}`, bridge });
    const reason = await screen.findByText("This request needs about 40,652 tokens. llama3.1 is set to 16,384.");
    expect(reason.closest("[data-model-fit-reason]")).toHaveTextContent("llama3.1 cannot fit this request.");
    expect(screen.queryByRole("button", { name: /^Run with/ })).toBeNull();
  });

  it("withdraws the offer when the active model changes", async () => {
    const user = userEvent.setup();
    const providers = mockProviders.map((provider) => (provider.id === "ollama" ? { ...provider, models: ["llama3.1", "qwen3:8b"] } : provider));
    const bridge = fitBridge(createMockAppState({ providers }));
    function SwitchModel() {
      const { setActiveModel } = useAppState();
      return <button type="button" onClick={() => void setActiveModel("ollama", "qwen3:8b")}>Switch model</button>;
    }
    renderWithAppState(
      <Routes><Route path="/chat/:conversationId?" element={<><IntuneChat /><SwitchModel /></>} /></Routes>,
      { route: "/chat", bridge },
    );
    await user.click(await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel }));
  await user.paste(QUESTION);
    await user.click(screen.getByRole("button", { name: "Send" }));
    const notice = await screen.findByRole("region", { name: "llama3.1 cannot fit this request" });
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));
    expect(await screen.findByRole("dialog", { name: "Run this request with Codex?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Switch model" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Run this request with Codex?" })).toBeNull());
    expect(screen.queryByRole("region", { name: "llama3.1 cannot fit this request" })).toBeNull();
    // The open accept step says why it closed, and the keyboard lands in the composer.
    expect(screen.getByText(MODEL_FIT_COPY.offerWithdrawn)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("combobox", { name: CHAT_COPY.composerLabel })).toHaveFocus());
    expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();
  });

  it("closes the accept step unsent when its provider stops being a choice, and keeps the offer", async () => {
    const user = userEvent.setup();
    const state = createMockAppState();
    const bridge = fitBridge(state);
    function DropCodex() {
      const { refresh } = useAppState();
      return (
        <button type="button" onClick={() => {
          state.providers = state.providers.map((entry) => (entry.id === "openai" ? { ...entry, status: "error" as const } : entry));
          void refresh();
        }}>Drop Codex</button>
      );
    }
    renderWithAppState(
      <Routes><Route path="/chat/:conversationId?" element={<><IntuneChat /><DropCodex /></>} /></Routes>,
      { route: "/chat", bridge },
    );
    await user.click(await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel }));
    await user.paste(QUESTION);
    await user.click(screen.getByRole("button", { name: "Send" }));
    const notice = await screen.findByRole("region", { name: "llama3.1 cannot fit this request" });
    await user.click(within(notice).getByRole("button", { name: "Run with Codex" }));
    expect(await screen.findByRole("dialog", { name: "Run this request with Codex?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Drop Codex" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Run this request with Codex?" })).toBeNull());
    expect(screen.getByText(MODEL_FIT_COPY.acceptProviderGone("Codex"))).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "llama3.1 cannot fit this request" })).toBeInTheDocument();
    expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce();
  });
});
