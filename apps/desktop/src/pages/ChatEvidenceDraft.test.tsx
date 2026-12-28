import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Navigate, Route, Routes } from "react-router";
import { expect, it, vi } from "vitest";
import { chatDraftSlot, readComposerDraft, writeChatDraft } from "../shared/chat-drafts";
import { createPendingIntent } from "../setup/pending-intent";
import { useAppState } from "../state";
import { createMockAppState, makeMockBridge, mockProviders, mockTenant, renderWithAppState } from "../test/test-utils";
import IntuneChat from "./IntuneChat";

const chat = { id: "thread", title: "Devices", tenantId: mockTenant.id, createdAt: "2026-10-10", updatedAt: "2026-10-11" };
const slot = chatDraftSlot(chat.id, mockTenant);
const question = "Which are company-owned?";
const selection = { runId: "run-1", digest: "a".repeat(64), rowIds: ["r0"] };
const preview = {
  conversationId: chat.id, tenantId: mockTenant.id, runId: selection.runId, digest: selection.digest,
  total: 2, omitted: 0, finishedAt: "2026-10-11", thresholds: "30 days",
  rows: ["WIN-A", "WIN-B"].map((device, i) => ({ key: "r" + i, device, ownership: "Company", lastSync: "2026-09-11" })),
};
function ModelSwitch() {
  const { setActiveModel } = useAppState();
  return <button onClick={() => void setActiveModel("ollama", "qwen3:8b")}>Switch model</button>;
}

function reopen(hosted = false) {
  const providers = mockProviders.map(provider =>
    provider.id === "ollama" ? { ...provider, models: ["llama3.1", "qwen3:8b"] } : provider);
  const bridge = makeMockBridge({
    listIntuneChatConversations: vi.fn(async () => [chat]),
    previewRunEvidence: vi.fn(async () => preview),
    prepareRunEvidenceConsent: vi.fn(async () => crypto.randomUUID()),
  }, createMockAppState({ providers, activeProviderId: hosted ? "openai" : "ollama" }));
  const intent = createPendingIntent({ kind: "chat-send", tenantId: mockTenant.id, homeAccountId: mockTenant.homeAccountId,
    withRunEvidence: true, conversationId: chat.id, returnTo: "/chat/thread" });
  writeChatDraft(slot, question, selection);
  renderWithAppState(<Routes>
    <Route path="/setup" element={<Navigate to="/chat/thread" state={{ resumePendingIntent: intent }} />} />
    <Route path="/chat/:conversationId" element={<><IntuneChat /><ModelSwitch /></>} />
  </Routes>, { route: "/setup", bridge });
  return bridge;
}

it("rebuilds the selected preview after setup and waits for an explicit Send", async () => {
  const user = userEvent.setup();
  const bridge = reopen();
  await screen.findByText(/1 of 2 selected/);
  expect(await screen.findByDisplayValue(question)).toBeInTheDocument();
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce());
  expect(vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]?.[0]).toMatchObject({ content: question, runEvidence: selection });
  expect(readComposerDraft(slot)).toEqual({ text: "" });
});

it("prepares a fresh one-use offer for the selected rows on each hosted confirmation", async () => {
  const user = userEvent.setup();
  const bridge = reopen(true);
  await screen.findByText(/1 of 2 selected/);
  const prepare = vi.mocked(bridge.prepareRunEvidenceConsent!);
  prepare.mockResolvedValueOnce("cancelled-offer").mockResolvedValueOnce("confirmed-offer");
  await user.click(screen.getByRole("button", { name: "Send" }));
  await screen.findByText(/1 selected device row from run run-1/);
  expect(screen.getByText(/uses the saved result from Contoso IT/)).toBeInTheDocument();
  expect(screen.queryByText(/Selected cached data from/)).not.toBeInTheDocument();
  expect(prepare).toHaveBeenCalledWith(chat.id, question, selection);
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Send" }));
  await user.click(await screen.findByRole("button", { name: "Send through Codex" }));
  await waitFor(() => expect(bridge.streamIntuneChatMessage).toHaveBeenCalledOnce());
  expect(vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]?.[0]).toMatchObject({
    content: question, runEvidence: selection,
    hostedProviderConsent: { runEvidence: selection, runEvidenceOfferId: "confirmed-offer" },
  });
});

it("blocks a stale destination until review and never widens the original selection", async () => {
  const user = userEvent.setup();
  const bridge = reopen();
  await screen.findByText(/1 of 2 selected/);
  vi.mocked(bridge.previewRunEvidence!).mockResolvedValue({ ...preview, digest: "b".repeat(64) });
  await user.click(screen.getByText("Switch model"));
  const review = await screen.findByRole("button", { name: "Review result again" });
  await waitFor(() => expect(review).toBeEnabled());
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  expect(readComposerDraft(slot)).toEqual({ text: question, selection });
  await user.click(review);
  await screen.findByText(/0 of 2 selected/);
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(bridge.streamIntuneChatMessage).not.toHaveBeenCalled();
  await user.click(screen.getByText("WIN-A"));
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(vi.mocked(bridge.streamIntuneChatMessage).mock.calls[0]?.[0].runEvidence).toEqual({ ...selection, digest: "b".repeat(64) });
});

it("keeps the result pin on a refused admission", async () => {
  const user = userEvent.setup();
  const bridge = reopen();
  await screen.findByText(/1 of 2 selected/);
  vi.mocked(bridge.streamIntuneChatMessage).mockRejectedValueOnce(new Error("Run is unavailable. Reopen this result."));
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(await screen.findByDisplayValue(question)).toBeInTheDocument();
  expect(readComposerDraft(slot)).toEqual({ text: question, selection });
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(bridge.streamIntuneChatMessage).toHaveBeenCalledTimes(2);
  for (const [input] of vi.mocked(bridge.streamIntuneChatMessage).mock.calls) expect(input.runEvidence).toEqual(selection);
});
