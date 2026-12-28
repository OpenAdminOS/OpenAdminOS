import { useCallback, useEffect, useRef, useState } from "react";
import type { RunEvidencePreview, RunEvidenceSelection } from "../shared/openAdminOS";
import { readComposerDraft } from "../shared/chat-drafts";
import { ipcErrorMessage } from "../shared/ipc-error";

type CheckedPreview = { destination: string; value: RunEvidencePreview };
type Attachment = {
  slot: string;
  selection?: RunEvidenceSelection;
  checked?: CheckedPreview;
};

/** A selection remains bound while the host rebuilds the preview. Only an
 * explicit removal can turn an unsent result question into ordinary Chat. */
export function useChatRunEvidence(
  slot: string, conversationId: string | null, tenantId: string | undefined,
  destination: string, onError: (message: string | null) => void,
) {
  const [record, setRecord] = useState<Attachment>(() => ({ slot, selection: readComposerDraft(slot).selection }));
  const [opening, setOpening] = useState(false);
  const request = useRef(0);
  const selection = record.slot === slot ? record.selection : undefined;
  const preview = record.slot === slot && record.checked?.destination === destination ? record.checked.value : undefined;
  const ready = preview && selection && preview.digest === selection.digest &&
    preview.conversationId === conversationId && preview.tenantId === tenantId && preview.runId === selection.runId
    ? { preview, selection } : null;

  const open = useCallback(async (runId: string, restore?: RunEvidenceSelection, reviewAgain = false) => {
    if (!conversationId || !tenantId) return;
    const generation = ++request.current;
    setOpening(true);
    try {
      const value = await window.openAdminOS?.previewRunEvidence?.(conversationId, runId);
      if (request.current !== generation) return;
      if (!value || value.tenantId !== tenantId || value.conversationId !== conversationId || value.runId !== runId) {
        throw new Error("Run preview is unavailable. Reopen this chat and try again.");
      }
      const fields = value.summary?.fields ?? value.rows;
      if (restore && (restore.digest !== value.digest || restore.rowIds.some(id => !fields.some(row => row.key === id)))) {
        // A new destination or revised report needs an explicit new selection.
        setRecord({ slot, selection: restore });
        return;
      }
      setRecord({
        slot, checked: { destination, value },
        selection: restore ?? { runId, digest: value.digest, rowIds: reviewAgain ? [] : fields.map(row => row.key) },
      });
    } catch (caught) {
      if (request.current === generation) {
        onError(caught instanceof Error ? ipcErrorMessage(caught) : "Could not open the preview. Check the original run.");
      }
    } finally {
      if (request.current === generation) setOpening(false);
    }
  }, [conversationId, tenantId, slot, destination, onError]);

  useEffect(() => {
    const saved = readComposerDraft(slot).selection;
    setRecord({ slot, selection: saved });
    setOpening(false);
    if (saved) void open(saved.runId, saved);
    return () => { request.current++; };
  }, [slot, open]);

  const change = (next: RunEvidenceSelection | null) => {
    request.current++;
    setOpening(false);
    setRecord({ slot, selection: next ?? undefined, checked: next ? record.checked : undefined });
  };
  return { selection, ready, opening, open, change };
}
