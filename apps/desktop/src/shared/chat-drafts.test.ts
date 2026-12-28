import { describe, expect, it } from "vitest";
import { chatDraftKey, chatDraftSlot, clearChatDraft, readChatDraft, readComposerDraft, writeChatDraft } from "./chat-drafts.js";

describe("local Chat drafts", () => {
  it("round-trips drafts per conversation and clears after send", () => {
    writeChatDraft("conversation-1", "Inspect stale devices");
    writeChatDraft("conversation-2", "Review app failures");
    expect(readChatDraft("conversation-1")).toBe("Inspect stale devices");
    expect(readChatDraft("conversation-2")).toBe("Review app failures");
    clearChatDraft("conversation-1");
    expect(readChatDraft("conversation-1")).toBe("");
  });

  it("binds a result question to one account and connection and stores only selected references", () => {
    const tenant = { id: "org", displayName: "Name", homeAccountId: "alice", connectionId: "one", username: "", addedAt: "" };
    const key = chatDraftSlot("chat-1", tenant);
    const selection = { runId: "run-id", digest: "a".repeat(64), rowIds: ["r2"] };
    const input = { ...selection, rows: [{ name: "private device" }] };
    writeChatDraft(key, "Which?", input);
    expect(readComposerDraft(key)).toEqual({ text: "Which?", selection });
    expect(window.sessionStorage.getItem(chatDraftKey(key))).not.toContain("private device");
    for (const change of [{ id: "other" }, { homeAccountId: "bob" }, { connectionId: "two" }]) {
      expect(readComposerDraft(chatDraftSlot("chat-1", { ...tenant, ...change }))).toEqual({ text: "" });
    }
    writeChatDraft(key, "Which?", { ...selection, digest: "broken" });
    expect(readComposerDraft(key)).toEqual({ text: "" });
  });
});
