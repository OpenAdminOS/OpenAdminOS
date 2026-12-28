import type { ChatRunLink, RunRecord, TenantRecord } from "@openadminos/agent-sdk";
import type { DatabaseSync } from "node:sqlite";
import { ranOnThisDesktop } from "../sandbox-runs.js";

/** Navigation within a tenant survives reconnecting the same account. */
export function ownsChatHistory(source: NonNullable<RunRecord["chatSource"]>, tenant: TenantRecord): boolean {
  return Boolean(source.accountId) && source.accountId === tenant.homeAccountId;
}

/** Reconnecting cannot silently authorize a follow-on run or approval. */
export function sameChatAccount(source: NonNullable<RunRecord["chatSource"]>, tenant: TenantRecord): boolean {
  return ownsChatHistory(source, tenant) && source.connectionId === tenant.connectionId;
}

export function receiptId(runId: string): string {
  return `msg_agent_${runId}`;
}

/**
 * Read only launch receipts, never transcript text or other tool output. Legacy
 * calls use a random message id. Ambiguous history cannot establish a link.
 */
export function readChatRunLinks(
  db: DatabaseSync,
  tenantId: string,
  runs: readonly RunRecord[],
  tenant?: TenantRecord,
): ChatRunLink[] {
  const calls = db.prepare(`
    WITH launches AS (
      SELECT t.conversation_id AS conversationId, t.message_id AS receiptId,
        CASE WHEN json_valid(t.input_json) THEN
          CASE WHEN json_type(t.input_json, '$.agentSlug') = 'text' THEN t.input_json ->> '$.agentSlug' END
        END AS agentSlug,
        CASE WHEN json_valid(t.input_json) THEN
          CASE WHEN json_type(t.input_json, '$.originatingMessageId') = 'text' THEN t.input_json ->> '$.originatingMessageId'
            WHEN json_type(t.input_json, '$.originatingMessageId') IS NOT NULL THEN '' END
        END AS messageId,
        CASE WHEN json_valid(t.output_json) THEN
          CASE WHEN json_type(t.output_json, '$.runId') = 'text' THEN t.output_json ->> '$.runId' END
        END AS runId
      FROM chat_tool_calls t
      JOIN chat_conversations c ON c.id = t.conversation_id AND c.tenant_id = ?
      JOIN chat_messages m ON m.id = t.message_id AND m.conversation_id = c.id
      WHERE t.type = 'agent-run' AND t.status = 'completed' AND m.role = 'assistant'
        AND m.status = 'completed' AND COALESCE(c.scope_kind, 'single-tenant') = 'single-tenant'
        AND c.multi_tenant_job_id IS NULL
        AND (c.scope_json IS NULL OR CASE WHEN json_valid(c.scope_json) THEN c.scope_json ->> '$.kind' = 'active' END)
    )
    SELECT l.*, o.id AS origin FROM launches l LEFT JOIN chat_messages o
      ON o.id = l.messageId AND o.conversation_id = l.conversationId
  `).all(tenantId);
  const known = new Map(runs.map(run => [run.id, run]));
  const byRun = new Map<string, ChatRunLink>();
  const targets = new Set<string>();
  const receipts = new Set<string>();
  const duplicateRuns = new Set<string>();
  const duplicateReceipts = new Set<string>();
  for (const call of calls) {
    const { conversationId, receiptId: id, messageId, runId, agentSlug } = call;
    if (typeof id !== "string") continue;
    if (receipts.has(id)) duplicateReceipts.add(id);
    receipts.add(id);
    if (typeof runId !== "string" || !/^[a-z0-9._-]{1,256}$/i.test(runId)) continue;
    if (targets.has(runId)) duplicateRuns.add(runId);
    targets.add(runId);
    if (typeof conversationId !== "string" || typeof agentSlug !== "string" || !/^[a-z0-9._-]{1,160}$/i.test(agentSlug) ||
        (messageId !== null && (typeof messageId !== "string" || !messageId || messageId !== call.origin || id === messageId))) continue;
    const run = known.get(runId);
    if (run && (!ranOnThisDesktop(run) || run.origin || run.tenantId !== tenantId || run.agentSlug !== agentSlug)) continue;
    if (run?.chatSource) {
      const source = run.chatSource;
      if (id !== receiptId(run.id) || source.conversationId !== conversationId ||
          source.messageId !== (messageId ?? undefined) || (tenant && (tenant.id !== tenantId || !ownsChatHistory(source, tenant)))) continue;
    }
    byRun.set(runId, { conversationId, receiptId: id, tenantId, runId, agentSlug, ...(messageId ? { messageId } : {}) });
  }
  return [...byRun.values()].filter(link => !duplicateRuns.has(link.runId) && !duplicateReceipts.has(link.receiptId));
}
