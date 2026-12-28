import { useSyncExternalStore } from "react";

import type { IntuneChatMessage, IntuneChatProgressStep } from "../shared/openAdminOS";

export type ChatProgressState = {
  message: string;
  progressPercent: number;
  steps: IntuneChatProgressStep[];
};

/**
 * The chat answer that is streaming right now. The stream callbacks belong
 * to the Chat page that sent the question, so a Chat page mounted later in
 * the run (after the admin opened another page and came back) had no live
 * state and showed the question with nothing under it until the answer was
 * saved. The run is kept here as well, outside the page, so any Chat page
 * showing its conversation shows the live steps.
 */
export interface LiveChatRun {
  streamId: string;
  tenantId?: string;
  /** Unknown until the host has started the run. */
  conversationId: string | null;
  assistantMessageId: string;
  /** The question and the answer as the live page shows them. */
  messages: IntuneChatMessage[];
  progress: ChatProgressState | null;
}

/** Live runs by stream id. More than one can run when Chat sends again from another conversation. */
let runs: readonly LiveChatRun[] = [];
const listeners = new Set<() => void>();

function publish(next: readonly LiveChatRun[]): void {
  runs = next;
  for (const listener of listeners) listener();
}

export function startLiveChatRun(run: LiveChatRun): void {
  publish([...runs.filter((entry) => entry.streamId !== run.streamId), run]);
}

/** Updates the run while it is live; an ended run is left alone. */
export function updateLiveChatRun(streamId: string, update: (run: LiveChatRun) => LiveChatRun): void {
  if (runs.some((run) => run.streamId === streamId)) publish(runs.map((run) => (run.streamId === streamId ? update(run) : run)));
}

/** Removes the run once it completed, failed or was cancelled. */
export function endLiveChatRun(streamId: string): void {
  if (runs.some((run) => run.streamId === streamId)) publish(runs.filter((run) => run.streamId !== streamId));
}

/** The live runs, oldest first. */
export function liveChatRuns(): readonly LiveChatRun[] {
  return runs;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLiveChatRuns(): readonly LiveChatRun[] {
  return useSyncExternalStore(subscribe, liveChatRuns, liveChatRuns);
}

/** Subscribe before reading. A notification has no content: read a complete
 * snapshot after any gap, coalescing bursts while the IPC read is in flight.
 * Locally owned streams already have their own ordered event listener. */
export function watchHostChatRuns(
  api: Pick<import("../shared/openAdminOS").OpenAdminOSApi, "getChatAttempts" | "onChatAttemptsChanged">,
  tenantId: string | undefined,
  onError: (reason: unknown) => void,
): () => void {
  if (!api.getChatAttempts || !api.onChatAttemptsChanged) return () => undefined;
  const snapshot = api.getChatAttempts;
  let closed = false;
  let reading = false;
  let applied = -1;
  let requested = 0;
  let adopted = new Set<string>();
  const load = async () => {
    if (closed || reading || requested <= applied) return;
    reading = true;
    try {
      do {
        const next = await snapshot();
        if (closed) return;
        if (next.revision <= applied) break;
        applied = next.revision;
        if (applied < requested) continue;
        const local = runs.filter((entry) => !adopted.has(entry.streamId));
        const restored: LiveChatRun[] = [];
        for (const attempt of next.attempts) {
          if (attempt.tenantId !== tenantId || local.some(run => run.streamId === attempt.streamId)) continue;
          restored.push({
            streamId: attempt.streamId, tenantId, conversationId: attempt.conversationId,
            assistantMessageId: attempt.assistantMessage.id,
            messages: [attempt.userMessage, attempt.assistantMessage], progress: attempt.progress ?? null,
          });
        }
        if (restored.length || adopted.size) publish([...local, ...restored]);
        adopted = new Set(restored.map(run => run.streamId));
      } while (!closed && requested > applied);
    } catch (error) {
      if (!closed) onError(error);
    } finally {
      reading = false;
    }
  };
  const unsubscribe = api.onChatAttemptsChanged((revision) => {
    requested = Math.max(requested, revision);
    void load();
  });
  const refresh = () => { applied = -1; void load(); };
  window.addEventListener("focus", refresh);
  void load();
  return () => {
    closed = true;
    unsubscribe();
    window.removeEventListener("focus", refresh);
    if (adopted.size) publish(runs.filter(run => !adopted.has(run.streamId)));
  };
}
