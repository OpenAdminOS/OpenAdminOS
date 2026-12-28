import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { expect, it, vi } from "vitest";
import { CHAT_COPY } from "../copy";
import { chatAttention, chatRunStatus, runNeedsDecision } from "../shared/chat-runs";
import { createAwaitingConfirmationRun, createMockAppState, makeMockBridge, renderWithAppState } from "../test/test-utils";
import Agents from "./Agents";
import IntuneChat from "./IntuneChat";
import RunResult from "./RunResult";

const conversation = { id: "launch", title: "Check devices", tenantId: "tenant-1", scopeKind: "single-tenant" as const,
  createdAt: "2026-10-31T12:00:00Z", updatedAt: "2026-10-31T12:00:00Z" };
const origin = { id: "origin", conversationId: conversation.id, role: "assistant" as const, content: "Review these devices.",
  status: "completed" as const, createdAt: conversation.createdAt };
function CurrentLocation() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}</output>;
}
function renderChat(bridge: ReturnType<typeof makeMockBridge>, saved = true) {
  return renderWithAppState(<>
    <CurrentLocation />
    <Routes>
      <Route path="/chat/:conversationId?" element={<IntuneChat />} />
      <Route path="/runs/:id" element={<RunResult />} />
      <Route path="/agents/:slug/confirm" element={<Agents startRunOnOpen />} />
    </Routes>
  </>, { route: saved ? "/chat/launch" : "/chat", bridge });
}

it("returns from the normal review to the same message and preserves separate dry, rejected and pruned receipts", async () => {
  const user = userEvent.setup();
  const dry = createAwaitingConfirmationRun({ id: "dry", status: "planned", dryRun: true });
  const live = createAwaitingConfirmationRun({ id: "live", runForRealOfRunId: dry.id });
  const links = [dry.id, live.id, "pruned"].map(runId => ({
    runId, tenantId: conversation.tenantId, conversationId: conversation.id, agentSlug: live.agentSlug,
    receiptId: "receipt-" + runId, messageId: origin.id,
  }));
  let state = createMockAppState({ runs: [live, dry], chatRunLinks: links });
  const bridge = makeMockBridge({
    getAppState: vi.fn(async () => state),
    rejectRun: vi.fn(async () => {
      const rejected = { ...live, status: "rejected" as const };
      state = { ...state, runs: [rejected, dry] };
      return rejected;
    }),
    listIntuneChatConversations: vi.fn(async () => [conversation]),
    getIntuneChatMessages: vi.fn(async () => [origin, ...links.map(link =>
      ({ ...origin, id: link.receiptId, content: "Launch recorded." }))]),
  }, state);
  renderChat(bridge);
  const review = await screen.findByRole("button", { name: "Review changes" });
  expect(screen.getByText("Dry run")).toBeInTheDocument();
  expect(screen.getByText("Needs review")).toBeInTheDocument();
  expect(screen.getByText("Run no longer available")).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Open run" })).toHaveLength(1);
  expect(screen.queryByText("Launch recorded.")).toBeNull();
  await user.click(review);
  expect(screen.getByTestId("location")).toHaveTextContent("/runs/live");
  await user.click(await screen.findByRole("button", { name: "Reject plan" }));
  await waitFor(() => expect(bridge.rejectRun).toHaveBeenCalledWith(live.id));
  await user.click(await screen.findByRole("button", { name: "Back to conversation" }));
  expect(screen.getByTestId("location")).toHaveTextContent("/chat/launch?message=origin");
  expect(await screen.findByText("Rejected")).toBeInTheDocument();
  expect(screen.getByText("Dry run")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Review changes" })).toBeNull();
  expect(bridge.confirmRun).not.toHaveBeenCalled();
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
});

it.each([true, false])("links a slash command only from a saved conversation (saved %s)", async saved => {
  const user = userEvent.setup();
  const bridge = makeMockBridge({
    listIntuneChatConversations: vi.fn(async () => saved ? [conversation] : []),
    getIntuneChatMessages: vi.fn(async () => saved ? [origin] : []),
  });
  renderChat(bridge, saved);
  if (saved) await screen.findByText(origin.content);
  const composer = await screen.findByRole("combobox", { name: CHAT_COPY.composerLabel });
  await user.type(composer, "/device-offboard");
  await user.click(screen.getByRole("button", { name: "Send" }));
  const review = within(await screen.findByRole("dialog", { name: "Review run" }));
  expect(bridge.startRun).not.toHaveBeenCalled();
  expect(Boolean(review.queryByText(/Open Runs to find this result/))).toBe(!saved);
  await user.click(review.getByRole("button", { name: "Prepare changes" }));
  await waitFor(() => expect(bridge.startRun).toHaveBeenCalledOnce());
  const options = vi.mocked(bridge.startRun).mock.calls[0]?.[1];
  expect(options?.source).toEqual(saved ? { type: "intune-chat", conversationId: conversation.id } : undefined);
  expect(Boolean(options?.chatRequestId)).toBe(saved);
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
});

it.each(["tenant-1", "removed"])("resumes a Chat review pinned to %s and keeps one request ID after a lost reply", async tenantId => {
  const user = userEvent.setup();
  const source = { type: "intune-chat", conversationId: conversation.id, messageId: origin.id };
  const intent = { kind: "agent-run", slug: "device-offboard", tenantId, source, createdAt: new Date().toISOString() };
  const bridge = makeMockBridge();
  vi.mocked(bridge.startRun).mockRejectedValueOnce(new Error("Lost launch reply. Check Runs."));
  renderWithAppState(<Routes>
    <Route path="/start" element={<Navigate to="/agents/device-offboard/confirm" state={{ resumePendingIntent: intent }} />} />
    <Route path="/agents/:slug/confirm" element={<Agents startRunOnOpen />} />
    <Route path="/runs/:id" element={<CurrentLocation />} />
  </Routes>, { route: "/start", bridge });
  const review = within(await screen.findByRole("dialog", { name: "Review run" }));
  const start = review.getByRole("button", { name: "Prepare changes" });
  expect(bridge.startRun).not.toHaveBeenCalled();
  if (tenantId === "removed") {
    expect(start).toBeDisabled();
    expect(screen.queryByText(/Review this run against Contoso/)).toBeNull();
    return;
  }
  await user.click(start);
  expect(await review.findByText(/Lost launch reply/)).toBeInTheDocument();
  await user.click(start);
  await waitFor(() => expect(bridge.startRun).toHaveBeenCalledTimes(2));
  const [first, repeated] = vi.mocked(bridge.startRun).mock.calls;
  expect(first?.[1]).toMatchObject({ source, tenantId, chatRequestId: expect.any(String) });
  expect(first?.[1]).toEqual(repeated?.[1]);
});

it("waits for the initial organization and its own conversation list before reading a transcript", async () => {
  const initial = createMockAppState({ snapshotRevision: 10 });
  let loadProfile!: (value: typeof initial) => void;
  let loadConversations!: (value: typeof conversation[]) => void;
  const snapshot = new Promise<typeof initial>(resolve => { loadProfile = resolve; });
  const tenantList = new Promise<typeof conversation[]>(resolve => { loadConversations = resolve; });
  const bridge = makeMockBridge({
    getAppState: vi.fn(() => snapshot),
    listIntuneChatConversations: vi.fn(() => tenantList).mockResolvedValueOnce([conversation]),
    getIntuneChatMessages: vi.fn(async () => [origin]),
  }, initial);
  renderChat(bridge);
  await act(async () => {});
  expect(bridge.getIntuneChatMessages).not.toHaveBeenCalled();
  await act(async () => loadProfile(initial));
  expect(bridge.getIntuneChatMessages).not.toHaveBeenCalled();
  await act(async () => loadConversations([conversation]));
  await screen.findByText(origin.content);
  expect(bridge.getIntuneChatMessages).toHaveBeenCalledExactlyOnceWith(conversation.id);
});

it("updates the existing card without fetching history and ignores an older snapshot", async () => {
  const live = createAwaitingConfirmationRun({ id: "live" });
  const link = { runId: live.id, tenantId: conversation.tenantId, conversationId: conversation.id,
    agentSlug: live.agentSlug, receiptId: "receipt-live" };
  const initial = createMockAppState({ snapshotRevision: 10, runs: [live], chatRunLinks: [link] });
  let state = initial;
  let refresh!: () => void;
  const bridge = makeMockBridge({
    getAppState: vi.fn(async () => state),
    onAppStateChanged: vi.fn(listener => { refresh = () => listener({ reason: "run-updated" }); return () => {}; }),
    listIntuneChatConversations: vi.fn(async () => [conversation]),
    getIntuneChatMessages: vi.fn(async () => [origin, { ...origin, id: link.receiptId }]),
  }, initial);
  renderChat(bridge);
  await screen.findByText("Needs review");
  const reads = vi.mocked(bridge.getIntuneChatMessages).mock.calls.length;
  state = { ...initial, snapshotRevision: 12, runs: [{ ...live, status: "rejected" }] };
  await act(async () => refresh());
  expect(await screen.findByText("Rejected")).toBeInTheDocument();
  state = { ...initial, snapshotRevision: 11 };
  await act(async () => refresh());
  expect(screen.getByText("Rejected")).toBeInTheDocument();
  expect(bridge.getIntuneChatMessages).toHaveBeenCalledTimes(reads);
});

it("keeps partial and uncertain results visible without inferring verification from completion", () => {
  const run = createAwaitingConfirmationRun({ status: "completed", confirmedAt: conversation.createdAt });
  const writeReview = { reviewedAt: conversation.createdAt, homeAccountId: "admin", username: "admin" };
  expect(chatRunStatus(run)).toBe("Completed");
  expect(runNeedsDecision(run)).toBe(false);
  for (const [result, label] of [
    [{ successCount: 1, failureCount: 1 }, "Partially applied"],
    [{ pendingApproval: [{ id: "request" }] }, "Pending"],
    [{ unknownCount: 1 }, "Outcome unknown"],
  ] as const) {
    expect(chatRunStatus({ ...run, result })).toBe(label);
    expect(runNeedsDecision({ ...run, result })).toBe(true);
    expect(chatRunStatus({ ...run, result, writeReview })).toBe(label);
    expect(chatAttention(createMockAppState({ runs: [{ ...run, result, writeReview }] })).decisions).toEqual([]);
  }
  expect(chatRunStatus({ ...run, status: "running", waitingForSignIn: true })).toBe("Sign in");
  expect(runNeedsDecision({ ...run, status: "cancelled", uncertainWrite: true })).toBe(true);
  expect(runNeedsDecision({ ...run, status: "cancelled", uncertainWrite: true, writeReview })).toBe(false);
  expect(runNeedsDecision({ ...run, status: "awaiting-confirmation", writeReview })).toBe(true);
});
