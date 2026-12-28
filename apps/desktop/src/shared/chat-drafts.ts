import type { RunEvidenceSelection, TenantRecord } from "./openAdminOS.js";

const PREFIX = "openadminos:chat-draft:v2:";

/** A route may still point at an earlier organization's conversation during a switch. */
export function chatDraftSlot(conversationId: string | null, tenant?: TenantRecord): string {
  return JSON.stringify([tenant?.id, tenant?.homeAccountId, tenant?.connectionId, conversationId]);
}

export function chatDraftKey(conversationId: string | null): string {
  return `${PREFIX}${conversationId ?? "new"}`;
}

type Draft = { text: string; selection?: RunEvidenceSelection };

/** A result question and its selection are one record. Losing or corrupting
 * the selection must not restore the text as an ordinary tenant question. */
export function readComposerDraft(slot: string | null): Draft {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(chatDraftKey(slot)) ?? "null");
    if (typeof saved?.text !== "string") return { text: "" };
    if (saved.selection === undefined) return { text: saved.text };
    const { runId, digest, rowIds } = saved.selection;
    if (typeof runId !== "string" || !runId || runId.length > 128 ||
        typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest) ||
        !Array.isArray(rowIds) || rowIds.length > 20 || rowIds.some(id => typeof id !== "string" || !/^r\d{1,2}$/.test(id)) ||
        new Set(rowIds).size !== rowIds.length) return { text: "" };
    return { text: saved.text, selection: { runId, digest, rowIds } };
  } catch {
    return { text: "" };
  }
}

export function readChatDraft(slot: string | null): string {
  return readComposerDraft(slot).text;
}

export function writeChatDraft(slot: string | null, text: string, selection?: RunEvidenceSelection): void {
  const key = chatDraftKey(slot);
  try {
    if (text || selection) {
      // Never retain preview rows or previous consent. The host checks these references again.
      const reference = selection && { runId: selection.runId, digest: selection.digest, rowIds: selection.rowIds };
      window.sessionStorage.setItem(key, JSON.stringify({ text, selection: reference }));
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // A previous, unbound draft must not resurface after failing to save its selection.
    try { window.sessionStorage.removeItem(key); } catch { /* Session storage is unavailable. */ }
  }
}

export function clearChatDraft(slot: string | null): void {
  writeChatDraft(slot, "");
}
