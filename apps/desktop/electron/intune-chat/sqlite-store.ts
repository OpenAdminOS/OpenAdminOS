import { readChatRunLinks, receiptId, ownsChatHistory } from "./run-links.js";
import { canDocumentRun, incidentOutcome } from "../../src/shared/incidents.js";
import { isMicrosoftAdminTool } from "../mcp/microsoft-admin.js";
import { isTenantTool } from "./tools.js";
import { redactSupportPublicText } from "../support-issue-format.js";
import { UNVERIFIED_CHAT_ERROR, UNVERIFIED_CHAT_TITLE } from "../../src/shared/chat-ownership.js";
import { usedTenantEvidence } from "../../src/shared/chat-steps.js";
import { collectRedactionValues, type RedactionEntry, type RedactionValue } from "@openadminos/runtime";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { collectTenantValues, TenantValueIndex } from "./tenant-values.js";
import { GRAPH_CACHE_LOG_RESOURCES } from "@openadminos/agent-sdk";

/** Cached resources whose rows describe people, groups, devices or their activity. */
const TENANT_IDENTITY_RESOURCES = [
  "users", "groups", "managedDevices", "entraDevices", "windowsAutopilotDevices", "autopilotEvents",
  "signIns", "directoryAudits", "intuneAuditEvents", "managedDeviceEncryptionStates", "troubleshootingEvents",
  "domains", "administrativeUnits", "namedLocations",
] as const;
import type {
  ChatRunLink,
  IncidentNote,
  RunRecord,
  TenantRecord,
  ChatInvestigationMode,
  ChatInvestigationSettings,
  GraphAccessDenial,
  GraphCacheResourceKind,
  GraphCacheResourceStatus,
  GraphCacheRefreshScheduleSettings,
  ImportMultiTenantResultToWorkspacesResult,
  IntuneChatConversation,
  IntuneChatInvestigationToolName,
  IntuneChatMessage,
  IntuneChatToolCall,
  IntuneChatToolTraceEntry,
  LocalDataSummary,
  MultiTenantAgentBatch,
  MultiTenantChatJob,
  SavedMultiTenantQuery,
  SelfTrainingSettings,
  SelfTrainingSuggestion,
  SelfTrainingSuggestionStatus,
  TenantGroup,
  TenantScope,
  WorkspaceDetail,
  WorkspaceEvidence,
  WorkspaceLink,
  WorkspaceNote,
  WorkspaceStatus,
  WorkspaceSummary,
} from "@openadminos/agent-sdk";
import { driftContentHash } from "./drift/canonical.js";
import { DRIFT_TRACKED_RESOURCES } from "./drift/tracked-resources.js";

interface ConversationRow {
  id: string;
  title: string;
  tenant_id: string | null;
  scope_kind: string | null;
  scope_json: string | null;
  multi_tenant_job_id: string | null;
  created_at: string;
  updated_at: string;
  pinned_at: string | null;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: IntuneChatMessage["role"];
  content: string;
  status: IntuneChatMessage["status"];
  provider_id: string | null;
  model: string | null;
  engine_notice: string | null;
  sources_json: string | null;
  agent_suggestions_json: string | null;
  answer_meta_json: string | null;
  error: string | null;
  created_at: string;
}

/** Answer fields stored together: the question kind, steps, citation targets, follow-ups and prompt provenance. */
type AnswerMeta = Pick<IntuneChatMessage, "deviceCheck" | "deviceCheckUnsupported" | "questionKind" | "steps" | "documentationSources" | "followUps" | "tenantFollowUps" | "tenantContext" | "privatePrompt" | "notConnected" | "modelFit" | "failureParts" | "switchedFrom" | "dataTables" | "redaction" | "resultQuestion" | "resultRunId" | "localBrief">;

interface ResourceStatusRow {
  resource: GraphCacheResourceKind;
  label: string;
  row_count: number;
  page_count: number | null;
  page_limit_reached: number | null;
  refreshed_at: string | null;
  scope_set_json: string;
  last_error: string | null;
  access_denial_json: string | null;
  tenant_total: number | null;
}

interface ResourceRow {
  raw_json: string;
  refreshed_at?: string;
}

interface CachedGraphResourceRow {
  resource: GraphCacheResourceKind;
  graph_id: string;
  raw_json: string;
  display_name: string | null;
  refreshed_at: string;
}

interface NormalizedGraphObject {
  graphId: string;
  searchText: string;
  displayName: string | null;
  userPrincipalName: string | null;
  operatingSystem: string | null;
  complianceState: string | null;
  lastSeenAt: string | null;
}

interface NormalizedGraphResourceRow {
  row: unknown;
  rawJson: string;
  normalized: NormalizedGraphObject;
}

interface DriftSnapshotRow {
  id: string;
  tenant_id: string;
  resource: GraphCacheResourceKind;
  captured_at: string;
  row_count: number;
  changes_added: number;
  changes_removed: number;
  changes_modified: number;
}

interface DriftObjectVersionRow {
  tenant_id: string;
  resource: GraphCacheResourceKind;
  graph_id: string;
  version: number;
  content_hash: string;
  raw_json: string;
  display_name: string | null;
  first_seen_snapshot_id: string;
  first_seen_at: string;
  removed_snapshot_id: string | null;
  removed_at: string | null;
}

interface DriftBaselineRow {
  id: string;
  tenant_id: string;
  name: string;
  status: "active" | "retired";
  created_at: string;
  retired_at: string | null;
}

interface QueryCacheRow extends ResourceRow {
  total_count: number;
}

interface SettingRow {
  value: string;
  updated_at: string;
}

export interface HostedProviderConsentAuditRecord {
  id: string;
  tenantId: string | null;
  source: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

interface ToolCallRow {
  id: string;
  conversation_id: string;
  message_id: string | null;
  type: string;
  status: IntuneChatToolCall["status"];
  input_json: string | null;
  output_json: string | null;
  error: string | null;
  created_at: string;
  completed_at: string | null;
}

interface SuggestionRow {
  id: string;
  tenant_id: string;
  agent_slug: string;
  status: SelfTrainingSuggestionStatus;
  text: string;
  reason: string;
  source: SelfTrainingSuggestion["source"];
  created_at: string;
  decided_at: string | null;
  last_included_at: string | null;
}

interface TenantGroupRow {
  id: string;
  name: string;
  tenant_ids_json: string;
  created_at: string;
  updated_at: string;
}

interface SavedQueryRow {
  id: string;
  title: string;
  prompt: string;
  resource_hints_json: string;
  default_scope_json: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface MultiTenantJobRow {
  id: string;
  conversation_id: string | null;
  prompt: string;
  saved_query_id: string | null;
  tenant_scope_json: string;
  resolved_tenant_ids_json: string;
  provider_id: string;
  provider_name: string;
  provider_is_local: number;
  model: string | null;
  status: MultiTenantChatJob["status"];
  preflight_json: string;
  progress_json: string;
  summary_json: string;
  comparisons_json: string;
  device_rows_json: string;
  assistant_text: string;
  export_dossier_markdown: string;
  error: string | null;
  created_at: string;
  updated_at: string;
}

interface MultiTenantAgentBatchRow {
  id: string;
  agent_slug: string;
  agent_name: string;
  agent_mode: MultiTenantAgentBatch["agentMode"];
  tenant_scope_json: string;
  resolved_tenant_ids_json: string;
  status: MultiTenantAgentBatch["status"];
  run_ids_json: string;
  preflight_json: string;
  error: string | null;
  created_at: string;
  updated_at: string;
}

interface WorkspaceRow {
  id: string;
  tenant_id: string;
  title: string;
  status: WorkspaceStatus;
  instructions: string | null;
  created_at: string;
  updated_at: string;
}

interface WorkspaceEvidenceRow {
  id: string;
  workspace_id: string;
  tenant_id: string;
  title: string;
  source_type: WorkspaceEvidence["sourceType"];
  source_ref_json: string | null;
  content_json: string;
  freshness_json: string | null;
  created_at: string;
}

interface WorkspaceNoteRow {
  id: string;
  workspace_id: string;
  tenant_id: string;
  content: string;
  created_at: string;
  updated_at: string;
}

interface WorkspaceLinkRow {
  id: string;
  workspace_id: string;
  tenant_id: string;
  type: WorkspaceLink["type"];
  ref_id: string;
  title: string;
  created_at: string;
}

export interface GraphCacheResourceDefinition {
  resource: GraphCacheResourceKind;
  label: string;
  scopes: string[];
}

export type GraphCacheQueryOperator =
  | "eq"
  | "neq"
  | "contains"
  | "startsWith"
  | "in"
  | "lt"
  | "lte"
  | "gt"
  | "gte";

export interface GraphCacheQueryPredicate {
  field: string;
  op: GraphCacheQueryOperator;
  value: string | number | boolean | null | Array<string | number | boolean>;
}

export interface GraphCacheQueryResult {
  resource: GraphCacheResourceKind;
  totalCount: number;
  returnedRows: number;
  hasMore: boolean;
  nextOffset: number | null;
  limit: number;
  rows: { row: unknown; refreshedAt?: string }[];
}

export interface DriftSnapshotRecord {
  id: string;
  tenantId: string;
  resource: GraphCacheResourceKind;
  capturedAt: string;
  rowCount: number;
  changesAdded: number;
  changesRemoved: number;
  changesModified: number;
}

export interface DriftSnapshotChangeRecord {
  kind: "added" | "removed" | "modified";
  resource: GraphCacheResourceKind;
  graphId: string;
  displayName?: string;
  previousRawJson?: string;
  currentRawJson?: string;
}

export interface DriftObjectVersionRecord {
  tenantId: string;
  resource: GraphCacheResourceKind;
  graphId: string;
  version: number;
  contentHash: string;
  rawJson: string;
  displayName?: string;
  firstSeenSnapshotId: string;
  firstSeenAt: string;
  removedSnapshotId?: string;
  removedAt?: string;
}

export interface DriftPruneResult {
  snapshotsDeleted: number;
  versionsDeleted: number;
}

export interface CachedGraphResourceRecord {
  resource: GraphCacheResourceKind;
  graphId: string;
  row: unknown;
  rawJson: string;
  displayName?: string;
  refreshedAt: string;
}

export interface DriftResourceStatsRecord {
  resource: GraphCacheResourceKind;
  baselineSnapshotId?: string;
  baselineCapturedAt?: string;
  lastSnapshotAt?: string;
  snapshotCount: number;
  totalTrackedVersions: number;
  currentObjectCount: number;
}

export interface DriftBaselineRecord {
  id: string;
  tenantId: string;
  name: string;
  status: "active" | "retired";
  createdAt: string;
  retiredAt?: string;
  pinnedObjectCount: number;
  resources: GraphCacheResourceKind[];
}

export interface DriftBaselineChangeRecord {
  resource: GraphCacheResourceKind;
  graphId: string;
  kind: "added" | "removed" | "modified";
  displayName?: string;
  pinnedRawJson?: string;
  currentRawJson?: string;
}

export class IntelligenceSqliteStore {
  private readonly db: DatabaseSync;
  private readonly dbPath: string;
  // Wall-clock time of the latest write invalidation per tenant and
  // resource. A refresh whose fetch started before that moment holds
  // pre-write rows, so its completion must not clear the stale marker.
  private readonly graphInvalidatedAt = new Map<string, string>();
  // Identity values of the cached rows per tenant, built on the first MCP
  // call and dropped whenever that tenant's cache changes.
  private readonly tenantRedactionValues = new Map<string, RedactionValue[]>();
  private readonly tenantIdentityIndexes = new Map<string, TenantValueIndex>();

  constructor(dbPath: string) {
    const root = dirname(dbPath);
    mkdirSync(root, { recursive: true, mode: 0o700 });
    chmodSync(root, 0o700);
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    chmodSync(dbPath, 0o600);
    this.db.exec(
      // The audit log shares this database file over its own connection;
      // the same busy timeout lets either wait for the other's write.
      "PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;",
    );
    for (const sidecar of [`${dbPath}-wal`, `${dbPath}-shm`]) {
      if (existsSync(sidecar)) chmodSync(sidecar, 0o600);
    }
    this.migrate();
  }

  close(): void {
    this.db.close();
  }

  /**
   * The persistence choke point for tenant data: the host sets it to its
   * tenant lifecycle, which refuses a write for a tenant that is being
   * disconnected or that comes from work of an older generation of it.
   */
  private tenantWriteGuard: ((tenantId: string, what: string) => void) | undefined;

  setTenantWriteGuard(guard: ((tenantId: string, what: string) => void) | undefined): void {
    this.tenantWriteGuard = guard;
  }

  /** A conversation with no tenant (null) belongs to no tenant, so no Disconnect guards it. */
  private assertTenantWritable(tenantId: string | null | undefined, what: string): void {
    if (tenantId) this.tenantWriteGuard?.(tenantId, what);
  }

  /** A conversation row belongs to its tenant and, for a multi-tenant job, to every tenant of that job. */
  private assertConversationWritable(conversationId: string, what: string): void {
    if (!this.tenantWriteGuard) return;
    const row = this.db
      .prepare("SELECT tenant_id, multi_tenant_job_id FROM chat_conversations WHERE id = ?")
      .get(conversationId) as { tenant_id?: string | null; multi_tenant_job_id?: string | null } | undefined;
    if (!row) return;
    this.assertTenantWritable(row.tenant_id, what);
    if (row.multi_tenant_job_id) this.assertJobTenantsWritable(row.multi_tenant_job_id, what);
  }

  private assertJobTenantsWritable(jobId: string, what: string): void {
    if (!this.tenantWriteGuard) return;
    const row = this.db
      .prepare("SELECT resolved_tenant_ids_json FROM multi_tenant_jobs WHERE id = ?")
      .get(jobId) as { resolved_tenant_ids_json?: string } | undefined;
    if (!row?.resolved_tenant_ids_json) return;
    let tenantIds: unknown;
    try { tenantIds = JSON.parse(row.resolved_tenant_ids_json); } catch { return; }
    if (Array.isArray(tenantIds)) for (const tenantId of tenantIds) if (typeof tenantId === "string") this.assertTenantWritable(tenantId, what);
  }

  listConversations(tenantId?: string): IntuneChatConversation[] {
    const scope = conversationTenantScope(tenantId, "chat_conversations");
    const rows = this.db
      .prepare(
        `SELECT id, title, tenant_id, scope_kind, scope_json, multi_tenant_job_id,
                created_at, updated_at, pinned_at
         FROM chat_conversations
         ${scope.where}
         ORDER BY pinned_at IS NULL, pinned_at DESC, updated_at DESC`,
      )
      .all(...scope.params) as unknown as ConversationRow[];
    return rows.map(readConversation).map(chat => this.unverifiedOwner(chat)
      ? { id: chat.id, title: UNVERIFIED_CHAT_TITLE, unverifiedOwner: true, createdAt: chat.createdAt, updatedAt: chat.updatedAt, pinnedAt: chat.pinnedAt }
      : chat);
  }

  searchConversations(query: string, tenantId?: string): IntuneChatConversation[] {
    const trimmed = query.trim();
    if (!trimmed) return this.listConversations(tenantId);
    const like = `%${escapeSqlLike(trimmed)}%`;
    const scope = conversationTenantScope(tenantId, "c");
    // Keep a single anchor per conversation. Resolve it in the same snapshot as
    // the title, preferring the latest turn, including ties on created_at.
    const rows = this.db
      .prepare(
        `SELECT c.id, c.title, c.tenant_id, c.scope_kind, c.scope_json,
                c.multi_tenant_job_id, c.created_at, c.updated_at, c.pinned_at,
                m.id AS message_id, m.created_at AS matched_at, m.role,
                CASE WHEN length(m.content) <= 32768 THEN m.content END AS content,
                m.answer_meta_json,
                CASE WHEN m.role = 'assistant' THEN (
                  SELECT u.answer_meta_json FROM chat_messages u
                  WHERE u.conversation_id = c.id AND u.role = 'user'
                    AND (u.created_at, u.rowid) < (m.created_at, m.rowid)
                  ORDER BY u.created_at DESC, u.rowid DESC LIMIT 1
                ) END AS question_meta
         FROM chat_conversations c
         LEFT JOIN chat_messages m ON m.id = (
           SELECT id FROM chat_messages
           WHERE c.scope_kind IS NOT 'multi-tenant' AND c.multi_tenant_job_id IS NULL
             AND conversation_id = c.id AND role IN ('user', 'assistant') AND content LIKE ? ESCAPE '\\'
           ORDER BY created_at DESC, rowid DESC LIMIT 1
         )
         WHERE (c.title LIKE ? ESCAPE '\\' OR m.id IS NOT NULL)${scope.and}
         ORDER BY c.pinned_at IS NULL, c.pinned_at DESC, c.updated_at DESC`,
      )
      .iterate(like, like, ...scope.params) as unknown as Iterable<ConversationRow & {
        message_id: string | null; matched_at: string; role: IntuneChatMessage["role"];
        content: string | null; answer_meta_json: string | null; question_meta: string | null;
      }>;
    const results: IntuneChatConversation[] = [];
    for (const row of rows) {
      const chat = readConversation(row);
      if (this.unverifiedOwner(chat)) continue;
      // Preserve list-only access for cross-organization and unassigned chats.
      // Only a verified, single-organization match can supply a preview.
      if (row.message_id && chat.tenantId && chat.tenantId === tenantId && chat.scopeKind === "single-tenant") {
        // Earlier profiles marked only the question of a one-use result.
        const previewable = [row.answer_meta_json, row.question_meta].every(value => {
          const meta = value ? readJson<AnswerMeta | null>(value, null) : {};
          return meta && !meta.resultQuestion && !meta.resultRunId && !meta.localBrief;
        });
        chat.searchMatch = {
          messageId: row.message_id, createdAt: row.matched_at, role: row.role,
          excerpt: previewable && row.content
            ? searchExcerpt(row.content, trimmed) : "Open the message to view this match.",
        };
      }
      results.push(chat);
    }
    return results;
  }

  getConversation(id: string): IntuneChatConversation | undefined {
    const row = this.db
      .prepare(
        `SELECT id, title, tenant_id, scope_kind, scope_json, multi_tenant_job_id,
                created_at, updated_at, pinned_at
         FROM chat_conversations
         WHERE id = ?`,
      )
      .get(id) as unknown as ConversationRow | undefined;
    return row ? readConversation(row) : undefined;
  }

  createConversation(input: {
    id: string;
    title: string;
    /** Null for a conversation started while no tenant is connected. */
    tenantId: string | null;
    now: string;
    scopeKind?: IntuneChatConversation["scopeKind"];
    tenantScope?: TenantScope;
    multiTenantJobId?: string;
  }): IntuneChatConversation {
    this.assertTenantWritable(input.tenantId, "chat conversation");
    if (input.multiTenantJobId) this.assertJobTenantsWritable(input.multiTenantJobId, "chat conversation");
    this.db
      .prepare(
        `INSERT INTO chat_conversations (
          id, title, tenant_id, scope_kind, scope_json, multi_tenant_job_id,
          created_at, updated_at
        )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.title,
        input.tenantId,
        input.scopeKind ?? "single-tenant",
        input.tenantScope ? JSON.stringify(input.tenantScope) : null,
        input.multiTenantJobId ?? null,
        input.now,
        input.now,
      );
    return {
      id: input.id,
      title: input.title,
      ...(input.tenantId ? { tenantId: input.tenantId } : {}),
      scopeKind: input.scopeKind ?? "single-tenant",
      ...(input.tenantScope ? { tenantScope: input.tenantScope } : {}),
      ...(input.multiTenantJobId ? { multiTenantJobId: input.multiTenantJobId } : {}),
      createdAt: input.now,
      updatedAt: input.now,
    };
  }

  renameConversation(id: string, title: string, now: string): IntuneChatConversation {
    this.assertConversationWritable(id, "chat conversation");
    const result = this.db
      .prepare(
        `UPDATE chat_conversations
         SET title = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(title, now, id);
    if (result.changes === 0) {
      throw new Error(`Chat conversation not found: ${id}`);
    }
    const conversation = this.getConversation(id);
    if (!conversation) {
      throw new Error(`Chat conversation not found: ${id}`);
    }
    return conversation;
  }

  setConversationPinned(
    id: string,
    pinned: boolean,
    now: string,
  ): IntuneChatConversation {
    this.assertConversationWritable(id, "chat conversation");
    const result = this.db
      .prepare(
        `UPDATE chat_conversations
         SET pinned_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(pinned ? now : null, now, id);
    if (result.changes === 0) {
      throw new Error(`Chat conversation not found: ${id}`);
    }
    const conversation = this.getConversation(id);
    if (!conversation) {
      throw new Error(`Chat conversation not found: ${id}`);
    }
    return conversation;
  }

  deleteConversation(id: string): void {
    if (!this.removeConversations("id = ?", id)) {
      throw new Error(`Chat conversation not found: ${id}`);
    }
  }

  clearChatHistory(): void {
    this.removeConversations("1");
  }

  // Deletion removes the evidence needed to decide whether a saved link can
  // show its title. Retain the same visible title after the chat is gone.
  private removeConversations(where: "id = ?" | "tenant_id = ?" | "multi_tenant_job_id = ?" | "1", ...params: string[]) {
    this.db.exec("SAVEPOINT remove_chats");
    try {
      const links = this.db.prepare(`SELECT id, ref_id, tenant_id, title, workspace_id FROM workspace_links
        WHERE type = 'conversation' AND ref_id IN (SELECT id FROM chat_conversations WHERE ${where})`)
        .all(...params) as unknown as WorkspaceLinkRow[];
      for (const link of links) {
        const title = this.workspaceChatTitle(link.ref_id, link.tenant_id, link.title);
        if (title === link.title) continue;
        if (link.id === `wlink_${link.workspace_id}`) {
          this.db.prepare("UPDATE workspaces SET title = ? WHERE id = ? AND title = ?")
            .run(title, link.workspace_id, link.title);
        }
        this.db.prepare("UPDATE workspace_links SET title = ? WHERE id = ?").run(title, link.id);
      }
      const result = this.db.prepare(`DELETE FROM chat_conversations WHERE ${where}`).run(...params);
      this.db.exec("RELEASE remove_chats");
      return result.changes;
    } catch (error) {
      this.db.exec("ROLLBACK TO remove_chats; RELEASE remove_chats");
      throw error;
    }
  }

  // Check stored evidence directly. Display traces omit some tenant tools and
  // older refreshes can lack a message id. Never scan message text for names.
  private unverifiedOwner(chat: IntuneChatConversation): boolean {
    if (chat.tenantId || chat.scopeKind === "multi-tenant") return false;
    if (chat.multiTenantJobId || (chat.tenantScope && chat.tenantScope.kind !== "active")) return true;
    if (this.db.prepare("SELECT 1 FROM chat_result_context WHERE conversation_id = ?").get(chat.id)) return true;
    const tools = this.db.prepare(`SELECT type FROM chat_tool_calls
      WHERE conversation_id = ? AND (status = 'completed' OR type = 'agent-run')`);
    for (const { type } of tools.iterate(chat.id)) {
      if (type === "agent-run" || type === "graph-cache-refresh" || (typeof type === "string" && isTenantTool(type))) return true;
    }
    const messages = this.db.prepare(`SELECT sources_json, answer_meta_json FROM chat_messages
      WHERE conversation_id = ? AND (sources_json IS NOT NULL OR answer_meta_json IS NOT NULL)`);
    for (const row of messages.iterate(chat.id)) {
      const sources = row.sources_json ? readJson<IntuneChatMessage["sources"]>(String(row.sources_json), undefined) : [];
      const meta = row.answer_meta_json ? readJson<AnswerMeta | null>(String(row.answer_meta_json), null) : {};
      if (!Array.isArray(sources) || sources.some(source => !source || (!source.error && source.rows > 0)) ||
          !meta || (meta.steps && !Array.isArray(meta.steps)) || usedTenantEvidence(meta) ||
          meta.resultQuestion || meta.resultRunId || meta.localBrief || meta.dataTables?.length) return true;
    }
    return false;
  }

  assertUnassignedHistory(chat: IntuneChatConversation): void {
    if (chat.tenantId || chat.scopeKind === "multi-tenant") {
      throw new Error("This conversation belongs to a tenant. Switch to that tenant, or start a new conversation.");
    }
    if (this.unverifiedOwner(chat)) throw new Error(UNVERIFIED_CHAT_ERROR);
  }

  /** A savepoint also works inside the transaction that admits a window chat. */
  bindConversationTenant(id: string, tenantId: string): void {
    this.db.exec("SAVEPOINT bind_chat");
    try {
      const saved = this.getConversation(id);
      if (!saved) throw new Error("This conversation has been removed. Start a new conversation.");
      this.assertUnassignedHistory(saved);
      const result = this.db.prepare(`UPDATE chat_conversations SET tenant_id = ?
        WHERE id = ? AND tenant_id IS NULL AND COALESCE(scope_kind, 'single-tenant') = 'single-tenant'`).run(tenantId, id);
      if (result.changes !== 1) throw new Error("This conversation changed. Open it again before sending.");
      this.db.exec("RELEASE bind_chat");
    } catch (error) {
      this.db.exec("ROLLBACK TO bind_chat; RELEASE bind_chat");
      throw error;
    }
  }

  touchConversation(id: string, title: string | undefined, now: string): void {
    this.assertConversationWritable(id, "chat conversation");
    if (title) {
      this.db
        .prepare(
          `UPDATE chat_conversations
           SET title = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(title, now, id);
      return;
    }
    this.db
      .prepare(
        `UPDATE chat_conversations
         SET updated_at = ?
         WHERE id = ?`,
      )
      .run(now, id);
  }

  /** Admit the complete user turn or nothing. No draft or model output is journaled here. */
  beginChatAttempt(
    id: string, conversation: IntuneChatConversation, user: IntuneChatMessage, binding: string, isNew: boolean,
  ): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (isNew) {
        this.createConversation({ id: conversation.id, title: conversation.title, tenantId: conversation.tenantId ?? null, now: user.createdAt });
      }
      let saved = this.getConversation(conversation.id);
      if (saved && !saved.tenantId && conversation.tenantId && saved.scopeKind !== "multi-tenant") {
        this.bindConversationTenant(saved.id, conversation.tenantId);
        saved = this.getConversation(saved.id);
      }
      if (!saved || saved.scopeKind === "multi-tenant" || saved.tenantId !== conversation.tenantId ||
          user.conversationId !== saved.id || user.role !== "user") {
        throw new Error("This conversation changed. Open the conversation again before sending.");
      }
      if (this.db.prepare("SELECT 1 FROM chat_attempts WHERE conversation_id = ? AND state = 'running'").get(saved.id)) {
        throw new Error("An answer is already running in this conversation. Stop it or wait for the answer.");
      }
      this.insertMessage(user);
      this.db.prepare(`INSERT INTO chat_attempts
        (id, conversation_id, tenant_id, user_message_id, binding, state, revision, created_at)
        VALUES (?, ?, ?, ?, ?, 'running', 1, ?)`).run(id, saved.id, saved.tenantId ?? null, user.id, binding, user.createdAt);
      this.touchConversation(saved.id, undefined, user.createdAt);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  finishChatAttempt(
    id: string, answer: IntuneChatMessage,
    options: { interrupted?: boolean; title?: string; resultContext?: unknown } = {},
  ): void {
    if (answer.role !== "assistant" || answer.status === "streaming") throw new Error("A final Chat answer is required.");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.insertMessage(answer);
      const state = options.interrupted ? "interrupted" : answer.status;
      const result = this.db.prepare(`UPDATE chat_attempts SET state = ?, revision = revision + 1,
        terminal_message_id = ?, reason = ?, finished_at = ?
        WHERE id = ? AND conversation_id = ? AND state = 'running'`)
        .run(state, answer.id, state === "completed" ? null : state, answer.createdAt, id, answer.conversationId);
      if (!result.changes) throw new Error("This Chat attempt has ended. Reopen the conversation to see its answer.");
      this.touchConversation(answer.conversationId, options.title, answer.createdAt);
      // The next question must never narrow a result from before a stopped,
      // interrupted or evidence-only answer, including after a crash.
      this.setChatResultContext(answer.conversationId, options.resultContext, answer.createdAt);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Restart is a terminal outcome, never permission to replay a request. */
  interruptChatAttempts(id?: string, writable?: (tenantId: string) => boolean): number {
    const rows = this.db.prepare(`SELECT id, conversation_id, tenant_id FROM chat_attempts
      WHERE state = 'running' AND (? IS NULL OR id = ?)`).all(id ?? null, id ?? null) as
        { id: string; conversation_id: string; tenant_id: string | null }[];
    let interrupted = 0;
    for (const row of rows) {
      if (row.tenant_id && writable && !writable(row.tenant_id)) continue;
      const conversation = this.getConversation(row.conversation_id);
      if (!conversation || (conversation.tenantId ?? null) !== row.tenant_id) continue;
      const reason = "This answer was interrupted. Review the question and send it again.";
      this.finishChatAttempt(row.id, {
        id: `msg_${randomUUID()}`, conversationId: row.conversation_id,
        role: "assistant", status: "failed", content: reason, error: reason, createdAt: new Date().toISOString(),
      }, { interrupted: true });
      interrupted++;
    }
    return interrupted;
  }

  insertMessage(message: IntuneChatMessage): void {
    this.assertConversationWritable(message.conversationId, "chat message");
    this.db
      .prepare(
        `INSERT INTO chat_messages (
          id, conversation_id, role, content, status, provider_id, model,
          engine_notice, sources_json, agent_suggestions_json, answer_meta_json, error, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        message.id,
        message.conversationId,
        message.role,
        message.content,
        message.status,
        message.providerId ?? null,
        message.model ?? null,
        message.engineNotice ?? null,
        message.sources ? JSON.stringify(message.sources) : null,
        message.agentSuggestions ? JSON.stringify(message.agentSuggestions) : null,
        answerMetaJson(message),
        message.error ?? null,
        message.createdAt,
      );
  }

  listMessages(conversationId: string, forPrompt = false): IntuneChatMessage[] {
    const rows = this.db
      .prepare(
        `SELECT id, conversation_id, role, content, status, provider_id, model,
                engine_notice, sources_json, agent_suggestions_json, answer_meta_json, error, created_at
         FROM chat_messages
         WHERE conversation_id = ?
         ${forPrompt ? `AND NOT EXISTS (
            SELECT 1 FROM chat_tool_calls t
            WHERE t.type = 'agent-run' AND t.conversation_id = chat_messages.conversation_id AND t.message_id = chat_messages.id
         )` : ""}
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all(conversationId) as unknown as MessageRow[];
    const transcript = rows.map(readMessage);
    // Keep an explicit result question and its answer on screen only. Apply this
    // before voice, follow-up planning or model history can reuse either half.
    // Earlier profiles marked only the question. Receipts were removed above.
    const messages = forPrompt ? transcript.filter((message, index) =>
      !message.localBrief && !message.resultQuestion && !(message.role === "assistant" && transcript[index - 1]?.resultQuestion)
    ) : transcript;
    const traceByMessage = this.listInvestigationToolTraces(conversationId);
    return messages.map((message) => {
      const toolTrace = traceByMessage.get(message.id);
      return toolTrace && toolTrace.length > 0 ? { ...message, toolTrace } : message;
    });
  }

  listToolCalls(conversationId: string): IntuneChatToolCall[] {
    const rows = this.db
      .prepare(
        `SELECT id, conversation_id, message_id, type, status, input_json, output_json,
                error, created_at, completed_at
         FROM chat_tool_calls
         WHERE conversation_id = ?
         ORDER BY created_at ASC`,
      )
      .all(conversationId) as unknown as ToolCallRow[];
    return rows.map(readToolCall);
  }

  deviceCheckSource(tenantId: string, conversationId: string, messageId: string) {
    if (!this.validRunSource(tenantId, conversationId, messageId)) return;
    const row = this.db.prepare(`SELECT answer_meta_json FROM chat_messages
      WHERE conversation_id = ? AND id = ? AND role = 'assistant' AND status = 'completed'`)
      .get(conversationId, messageId);
    if (typeof row?.answer_meta_json !== "string") return;
    const meta = readJson<AnswerMeta>(row.answer_meta_json, {});
    if (meta.tenantContext && !meta.resultQuestion && !meta.localBrief) return meta.deviceCheck;
  }

  dismissedSchedules(tenantId: string): Set<string> {
    return new Set(this.db.prepare("SELECT binding FROM dismissed_schedule_suggestions WHERE tenant_id = ?")
      .all(tenantId).map(row => String(row.binding)));
  }

  dismissSchedule(tenantId: string, binding: string): void {
    this.assertTenantWritable(tenantId, "Dismiss schedule suggestion");
    this.db.prepare("INSERT OR IGNORE INTO dismissed_schedule_suggestions (tenant_id, binding) VALUES (?, ?)")
      .run(tenantId, binding);
  }

  /** The source message, when supplied, must belong to this exact conversation. */
  validRunSource(tenantId: string, conversationId: string, messageId?: string): boolean {
    const conversation = this.getConversation(conversationId);
    return Boolean(tenantId && conversation?.tenantId === tenantId &&
      conversation.scopeKind === "single-tenant" && !conversation.multiTenantJobId &&
      (!conversation.tenantScope || conversation.tenantScope.kind === "active") &&
      (messageId === undefined || this.db.prepare(
        "SELECT 1 FROM chat_messages WHERE conversation_id = ? AND id = ?",
      ).get(conversationId, messageId)));
  }

  /** Refuse reuse after pruning, even when the receipt write never succeeded. */
  reserveChatRunRequest(tenantId: string, requestId: string, expiresAt: number): void {
    this.assertTenantWritable(tenantId, "Chat launch");
    this.db.prepare("DELETE FROM chat_run_requests WHERE expires_at < ?").run(Date.now());
    const claimed = this.db.prepare(
      "INSERT OR IGNORE INTO chat_run_requests (id, tenant_id, expires_at) VALUES (?, ?, ?)",
    ).run(requestId, tenantId, expiresAt);
    if (!claimed.changes) throw new Error("This review was already submitted. Check Runs before opening a new review.");
  }

  ensureRunReceipt(run: RunRecord): void {
    const source = run.chatSource;
    const tenantId = run.tenantId;
    if (!source || !tenantId || !this.validRunSource(tenantId, source.conversationId, source.messageId)) return;
    this.assertTenantWritable(tenantId, "Chat receipt");
    const id = receiptId(run.id);
    if (this.db.prepare("SELECT 1 FROM chat_messages WHERE id = ?").get(id)) return;
    const { conversationId } = source;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.insertMessage({
        id, conversationId, role: "assistant", status: "completed", createdAt: run.queuedAt,
        content: `Agent run recorded · ${run.agentSlug} · ${run.id}. Open Runs for the current status.`,
      });
      this.insertToolCall({
        id: `tool_agent_${run.id}`, conversationId, messageId: id, type: "agent-run", status: "completed",
        input: { agentSlug: run.agentSlug, originatingMessageId: source.messageId },
        output: { runId: run.id }, createdAt: run.queuedAt, completedAt: run.queuedAt,
      });
      this.db.prepare("UPDATE chat_conversations SET updated_at = max(updated_at, ?) WHERE id = ?")
        .run(run.queuedAt, conversationId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  getChatRunLink(run: RunRecord, conversationId?: string): ChatRunLink | undefined {
    if (!run.tenantId) return undefined;
    return readChatRunLinks(this.db, run.tenantId, [run]).find(link =>
      link.runId === run.id && (!conversationId || link.conversationId === conversationId));
  }

  // This mapping only remembers where to discuss a report. It creates no
  // launch receipt. The host checks access to the original run on every use.
  private resultChat(tenantId: string, runId: string): IntuneChatConversation | null | undefined {
    const row = this.db.prepare(`SELECT c.* FROM chat_result_conversations r
      LEFT JOIN chat_conversations c ON c.id = r.conversation_id
      WHERE r.tenant_id = ? AND r.run_id = ?`).get(tenantId, runId) as unknown as ConversationRow | undefined;
    if (!row) return undefined;
    // Fail closed on a broken mapping or a changed scope, before the
    // compatibility defaults in readConversation can mask either.
    if (row.tenant_id !== tenantId || row.scope_kind !== "single-tenant" ||
        row.scope_json !== null || row.multi_tenant_job_id !== null) return null;
    return readConversation(row);
  }

  isResultChat(tenantId: string, runId: string, conversationId: string): boolean {
    return !!tenantId && !!runId && !!conversationId && this.resultChat(tenantId, runId)?.id === conversationId;
  }

  getOrCreateResultChat(tenantId: string, runId: string, title: string): IntuneChatConversation {
    if (!tenantId.trim() || !runId.trim()) throw new Error("Open a saved run in its organization to ask about the result.");
    this.assertTenantWritable(tenantId, "result chat");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      let chat = this.resultChat(tenantId, runId);
      if (chat === null) throw new Error("The result chat no longer matches this organization. Reopen the original report.");
      if (!chat) {
        chat = this.createConversation({ id: `chat_${randomUUID()}`, tenantId, title, now: new Date().toISOString() });
        this.db.prepare("INSERT INTO chat_result_conversations (tenant_id, run_id, conversation_id) VALUES (?, ?, ?)")
          .run(tenantId, runId, chat.id);
      }
      this.db.exec("COMMIT");
      return chat;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  // A new connection can read the same account's local history, but only
  // a run from the current connection may create an incident record.
  private noteOwner(tenant: TenantRecord) {
    if (!tenant.id || !tenant.homeAccountId) throw new Error("Reconnect this account to open its resolution notes.");
    return JSON.stringify([tenant.homeAccountId, tenant.appRegistration?.clientId]);
  }

  incidentSubjects(tenant: TenantRecord): string[] {
    if (!tenant.id || !tenant.homeAccountId) return [];
    return this.db.prepare("SELECT agent_slug FROM incident_notes WHERE tenant_id = ? AND owner = ?")
      .all(tenant.id, this.noteOwner(tenant)).map(row => String(row.agent_slug));
  }

  listIncidentNotes(tenant: TenantRecord): IncidentNote[] {
    return this.db.prepare(`SELECT run_id AS runId, agent_slug AS agentSlug, outcome, note, updated_at AS updatedAt, revision
      FROM incident_notes WHERE tenant_id = ? AND owner = ? ORDER BY updated_at DESC, run_id`)
      .all(tenant.id, this.noteOwner(tenant)) as unknown as IncidentNote[];
  }

  saveIncidentNote(tenant: TenantRecord, runId: string, run: RunRecord | undefined, note: string | null, revision?: string): void {
    const owner = this.noteOwner(tenant);
    const key = [tenant.id, owner, runId];
    const conflict = "This resolution note changed. Reopen the notes and review the latest version.";
    if (note !== null && (!note.trim() || note.length > 2000 || note.includes("\0"))) {
      throw new Error("Enter a resolution note between 1 and 2,000 characters.");
    }
    if (note !== null && (!run || run.id !== runId || !canDocumentRun(run, tenant))) {
      throw new Error("Open a finished run from this connection before saving a resolution note.");
    }
    if (revision !== undefined) {
      const where = " WHERE tenant_id = ? AND owner = ? AND run_id = ? AND revision = ?";
      const updated = note === null
        ? this.db.prepare("DELETE FROM incident_notes" + where).run(...key, revision)
        : this.db.prepare("UPDATE incident_notes SET note = ?, updated_at = ?, revision = ?" + where + " AND agent_slug = ?")
          .run(note.trim(), new Date().toISOString(), randomUUID(), ...key, revision, run!.agentSlug);
      if (!updated.changes) throw new Error(conflict);
      return;
    }
    if (!note || !run) throw new Error(conflict);
    if (this.incidentSubjects(tenant).length >= 200) {
      throw new Error("This account has 200 resolution notes. Delete an old note before adding another.");
    }
    const result = this.db.prepare(`INSERT INTO incident_notes
      (tenant_id, owner, run_id, agent_slug, outcome, note, updated_at, revision)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`)
      .run(...key, run.agentSlug, incidentOutcome(run), note.trim(), new Date().toISOString(), randomUUID());
    if (!result.changes) throw new Error(conflict);
  }

  listChatRunLinks(tenant: TenantRecord, runs: readonly RunRecord[]): ChatRunLink[] {
    const links = readChatRunLinks(this.db, tenant.id, runs, tenant);
    const linked = new Set(links.map(link => link.runId));
    for (const run of runs) {
      const source = run.chatSource;
      if (!source || linked.has(run.id) || run.tenantId !== tenant.id || !ownsChatHistory(source, tenant)) continue;
      if (!this.validRunSource(tenant.id, source.conversationId, source.messageId)) continue;
      links.push({
        conversationId: source.conversationId, receiptId: receiptId(run.id), messageId: source.messageId,
        tenantId: tenant.id, runId: run.id, agentSlug: run.agentSlug, missingReceipt: true,
      });
    }
    return links;
  }

  insertToolCall(toolCall: IntuneChatToolCall): void {
    this.assertConversationWritable(toolCall.conversationId, "chat tool call");
    this.db
      .prepare(
        `INSERT INTO chat_tool_calls (
          id, conversation_id, message_id, type, status, input_json, output_json,
          error, created_at, completed_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        toolCall.id,
        toolCall.conversationId,
        toolCall.messageId ?? null,
        toolCall.type,
        toolCall.status,
        toolCall.input === undefined ? null : JSON.stringify(toolCall.input),
        toolCall.output === undefined ? null : JSON.stringify(toolCall.output),
        toolCall.error ?? null,
        toolCall.createdAt,
        toolCall.completedAt ?? null,
      );
  }

  replaceGraphResources(input: {
    tenantId: string;
    resource: GraphCacheResourceKind;
    label: string;
    scopeSet: string[];
    rows: unknown[];
    pageCount?: number;
    pageLimitReached?: boolean;
    tenantTotal?: number;
    refreshedAt: string;
  }): void {
    this.assertTenantWritable(input.tenantId, "graph cache");
    const snapshotId = `${input.resource}-${input.refreshedAt}-${randomUUID().slice(0, 8)}`;
    this.tenantIdentityIndexes.delete(input.tenantId);
    this.tenantRedactionValues.delete(input.tenantId);
    this.db.exec("BEGIN");
    try {
      const normalizedRows = input.rows.map((row) => ({
        row,
        rawJson: JSON.stringify(row) ?? "null",
        normalized: normalizeGraphObject(row),
      }));
      if (DRIFT_TRACKED_RESOURCES.has(input.resource)) {
        this.captureDriftSnapshot({
          tenantId: input.tenantId,
          resource: input.resource,
          rows: normalizedRows,
          snapshotId,
          refreshedAt: input.refreshedAt,
          pageLimitReached: input.pageLimitReached === true,
        });
      }
      this.db
        .prepare(
          `DELETE FROM graph_resources
           WHERE tenant_id = ? AND resource = ?`,
        )
        .run(input.tenantId, input.resource);
      const insert = this.db.prepare(
        `INSERT INTO graph_resources (
          tenant_id, resource, graph_id, snapshot_id, raw_json, search_text,
          display_name, user_principal_name, operating_system, compliance_state,
          last_seen_at, refreshed_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const entry of normalizedRows) {
        insert.run(
          input.tenantId,
          input.resource,
          entry.normalized.graphId,
          snapshotId,
          entry.rawJson,
          entry.normalized.searchText,
          entry.normalized.displayName,
          entry.normalized.userPrincipalName,
          entry.normalized.operatingSystem,
          entry.normalized.complianceState,
          entry.normalized.lastSeenAt,
          input.refreshedAt,
        );
      }
      // A refresh that started before a write invalidation fetched
      // pre-write rows. Keep them readable but leave the stale marker
      // in place so the next preflight refreshes again.
      const invalidatedAt = this.graphInvalidatedAt.get(
        `${input.tenantId}::${input.resource}`,
      );
      // Equal timestamps stay stale: a fetch that started in the same
      // millisecond as the invalidation cannot prove it read
      // post-write state. The next refresh clears the marker.
      const statusRefreshedAt =
        invalidatedAt && invalidatedAt >= input.refreshedAt
          ? "1970-01-01T00:00:00.000Z"
          : input.refreshedAt;
      if (invalidatedAt && invalidatedAt < input.refreshedAt) {
        this.graphInvalidatedAt.delete(`${input.tenantId}::${input.resource}`);
      }
      this.db
        .prepare(
          `INSERT INTO graph_cache_status (
            tenant_id, resource, label, row_count, page_count, page_limit_reached,
            refreshed_at, scope_set_json, last_error, tenant_total
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
          ON CONFLICT(tenant_id, resource) DO UPDATE SET
            label = excluded.label,
            row_count = excluded.row_count,
            page_count = excluded.page_count,
            page_limit_reached = excluded.page_limit_reached,
            refreshed_at = excluded.refreshed_at,
            scope_set_json = excluded.scope_set_json,
            tenant_total = excluded.tenant_total,
            last_error = NULL,
            access_denial_json = NULL`,
        )
        .run(
          input.tenantId,
          input.resource,
          input.label,
          input.rows.length,
          input.pageCount ?? 1,
          input.pageLimitReached ? 1 : 0,
          statusRefreshedAt,
          JSON.stringify(input.scopeSet),
          input.tenantTotal ?? null,
        );
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private captureDriftSnapshot(input: {
    tenantId: string;
    resource: GraphCacheResourceKind;
    rows: NormalizedGraphResourceRow[];
    snapshotId: string;
    refreshedAt: string;
    pageLimitReached: boolean;
  }): void {
    const currentById = new Map<
      string,
      { rawJson: string; contentHash: string; displayName: string | null }
    >();
    for (const entry of input.rows) {
      currentById.set(entry.normalized.graphId, {
        rawJson: entry.rawJson,
        contentHash: driftContentHash(entry.row, input.resource),
        displayName: entry.normalized.displayName,
      });
    }

    const latestById = this.readLatestDriftVersions(input.tenantId, input.resource);
    const hasPreviousSnapshot =
      this.countRows("drift_snapshots", "tenant_id = ? AND resource = ?", [
        input.tenantId,
        input.resource,
      ]) > 0;

    if (!hasPreviousSnapshot) {
      this.insertDriftSnapshot({
        id: input.snapshotId,
        tenantId: input.tenantId,
        resource: input.resource,
        capturedAt: input.refreshedAt,
        rowCount: input.rows.length,
        changesAdded: 0,
        changesRemoved: 0,
        changesModified: 0,
      });
      for (const [graphId, current] of currentById) {
        this.insertDriftObjectVersion({
          tenantId: input.tenantId,
          resource: input.resource,
          graphId,
          version: 1,
          contentHash: current.contentHash,
          rawJson: current.rawJson,
          displayName: current.displayName,
          firstSeenSnapshotId: input.snapshotId,
          firstSeenAt: input.refreshedAt,
        });
      }
      return;
    }

    const added: string[] = [];
    const removed: string[] = [];
    const modified: string[] = [];
    for (const graphId of currentById.keys()) {
      const previous = latestById.get(graphId);
      if (!previous || previous.removed_at) {
        added.push(graphId);
        continue;
      }
      const current = currentById.get(graphId);
      if (current && previous.content_hash !== current.contentHash) {
        modified.push(graphId);
      }
    }
    if (!input.pageLimitReached) {
      for (const [graphId, previous] of latestById) {
        if (!previous.removed_at && !currentById.has(graphId)) removed.push(graphId);
      }
    }

    // The first refresh is a baseline snapshot. Later zero-change refreshes are
    // intentionally skipped so the drift timeline does not accumulate noise.
    if (added.length === 0 && removed.length === 0 && modified.length === 0) return;

    this.insertDriftSnapshot({
      id: input.snapshotId,
      tenantId: input.tenantId,
      resource: input.resource,
      capturedAt: input.refreshedAt,
      rowCount: input.rows.length,
      changesAdded: added.length,
      changesRemoved: removed.length,
      changesModified: modified.length,
    });

    for (const graphId of added) {
      const current = currentById.get(graphId);
      if (!current) continue;
      const latest = latestById.get(graphId);
      this.insertDriftObjectVersion({
        tenantId: input.tenantId,
        resource: input.resource,
        graphId,
        version: (latest?.version ?? 0) + 1,
        contentHash: current.contentHash,
        rawJson: current.rawJson,
        displayName: current.displayName,
        firstSeenSnapshotId: input.snapshotId,
        firstSeenAt: input.refreshedAt,
      });
    }

    for (const graphId of modified) {
      const current = currentById.get(graphId);
      if (!current) continue;
      const latest = latestById.get(graphId);
      this.insertDriftObjectVersion({
        tenantId: input.tenantId,
        resource: input.resource,
        graphId,
        version: (latest?.version ?? 0) + 1,
        contentHash: current.contentHash,
        rawJson: current.rawJson,
        displayName: current.displayName,
        firstSeenSnapshotId: input.snapshotId,
        firstSeenAt: input.refreshedAt,
      });
    }

    for (const graphId of removed) {
      const latest = latestById.get(graphId);
      if (!latest || latest.removed_at) continue;
      this.db
        .prepare(
          `UPDATE drift_object_versions
           SET removed_snapshot_id = ?, removed_at = ?
           WHERE tenant_id = ? AND resource = ? AND graph_id = ? AND version = ?`,
        )
        .run(
          input.snapshotId,
          input.refreshedAt,
          input.tenantId,
          input.resource,
          graphId,
          latest.version,
        );
    }
  }

  recordGraphResourceError(input: {
    tenantId: string;
    resource: GraphCacheResourceKind;
    label: string;
    scopeSet: string[];
    error: string;
    accessDenial?: GraphAccessDenial;
    now: string;
  }): void {
    this.assertTenantWritable(input.tenantId, "graph cache");
    this.db
      .prepare(
        `INSERT INTO graph_cache_status (
          tenant_id, resource, label, row_count, page_count, page_limit_reached,
          refreshed_at, scope_set_json, last_error, access_denial_json
        )
        VALUES (?, ?, ?, 0, 0, 0, NULL, ?, ?, ?)
        ON CONFLICT(tenant_id, resource) DO UPDATE SET
          label = excluded.label,
          scope_set_json = excluded.scope_set_json,
          last_error = excluded.last_error,
          access_denial_json = excluded.access_denial_json`,
      )
      .run(
        input.tenantId,
        input.resource,
        input.label,
        JSON.stringify(input.scopeSet),
        `${input.now}: ${input.error}`,
        input.accessDenial ? JSON.stringify(input.accessDenial) : null,
      );
  }

  /**
   * Mark cached resources stale after a confirmed write changed tenant
   * state. The next chat preflight refreshes them; rows stay readable
   * in the meantime and answers surface their age honestly.
   */
  markGraphResourcesStale(tenantId: string, resources: GraphCacheResourceKind[]): number {
    this.assertTenantWritable(tenantId, "graph cache");
    if (resources.length === 0) return 0;
    const invalidatedAt = new Date().toISOString();
    for (const resource of resources) {
      this.graphInvalidatedAt.set(`${tenantId}::${resource}`, invalidatedAt);
    }
    const placeholders = resources.map(() => "?").join(", ");
    const result = this.db
      .prepare(
        `UPDATE graph_cache_status
         SET refreshed_at = '1970-01-01T00:00:00.000Z'
         WHERE tenant_id = ? AND resource IN (${placeholders})`,
      )
      .run(tenantId, ...resources) as unknown as { changes?: number };
    return result.changes ?? 0;
  }

  getGraphCacheStatus(
    tenantId: string,
    definitions: GraphCacheResourceDefinition[],
  ): GraphCacheResourceStatus[] {
    const rows = this.db
      .prepare(
        `SELECT resource, label, row_count, page_count, page_limit_reached,
                refreshed_at, scope_set_json, last_error, tenant_total, access_denial_json
         FROM graph_cache_status
         WHERE tenant_id = ?`,
      )
      .all(tenantId) as unknown as ResourceStatusRow[];
    const byResource = new Map(rows.map((row) => [row.resource, row]));
    return definitions.map((definition) => {
      const row = byResource.get(definition.resource);
      if (!row) {
        return {
          resource: definition.resource,
          label: definition.label,
          rows: 0,
          scopeSet: definition.scopes,
        };
      }
      const accessDenial = readJson<GraphAccessDenial | null>(row.access_denial_json ?? "null", null);
      return {
        resource: row.resource,
        label: row.label,
        rows: row.row_count,
        pages: row.page_count ?? undefined,
        pageLimitReached: row.page_limit_reached === 1,
        refreshedAt: row.refreshed_at ?? undefined,
        scopeSet: readJson<string[]>(row.scope_set_json, definition.scopes),
        lastError: row.last_error ?? undefined,
        ...(accessDenial ? { accessDenial } : {}),
        tenantTotal: row.tenant_total ?? undefined,
      };
    });
  }

  /**
   * Exact counts over everything cached for a resource.
   *
   * The answer pack can only carry a few dozen sample rows, and
   * breakdowns used to be counted from that sample, so a question like
   * "how many devices are non-compliant" was answered from 40 rows out
   * of a cache of up to a thousand. Counting in SQL costs one indexed
   * scan and gives the model a number it can state outright.
   */
  aggregateGraphResource(
    tenantId: string,
    resource: GraphCacheResourceKind,
  ): { total: number; breakdowns: Record<string, Record<string, number>> } {
    const totalRow = this.db
      .prepare(
        `SELECT COUNT(*) AS total FROM graph_resources
         WHERE tenant_id = ? AND resource = ?`,
      )
      .get(tenantId, resource) as unknown as { total: number } | undefined;

    const breakdowns: Record<string, Record<string, number>> = {};
    const columns: Array<{ field: string; expression: string }> = [
      { field: "operatingSystem", expression: "operating_system" },
      { field: "complianceState", expression: "compliance_state" },
      { field: "osVersion", expression: "COALESCE(json_extract(raw_json, '$.osVersion'), 'unknown')" },
      { field: "isEncrypted", expression: "COALESCE(json_extract(raw_json, '$.isEncrypted'), 'unknown')" },
      { field: "userType", expression: "json_extract(raw_json, '$.userType')" },
      { field: "accountEnabled", expression: "json_extract(raw_json, '$.accountEnabled')" },
      { field: "trustType", expression: "json_extract(raw_json, '$.trustType')" },
      { field: "platform", expression: "json_extract(raw_json, '$.platform')" },
    ];
    const jsonField = (field: string) => ({
      field,
      expression: `json_extract(raw_json, '$.${field}')`,
    });
    const extraColumns: Partial<
      Record<GraphCacheResourceKind, Array<{ field: string; expression: string }>>
    > = {
      managedDevices: [
        jsonField("managedDeviceOwnerType"),
        jsonField("deviceEnrollmentType"),
        jsonField("managementState"),
      ],
      entraDevices: [jsonField("isManaged")],
      groups: [jsonField("securityEnabled")],
      conditionalAccessPolicies: [jsonField("state")],
      mobileApps: [jsonField("isAssigned"), jsonField("publishingState")],
      configurationPolicies: [jsonField("isAssigned")],
      endpointSecurityIntents: [jsonField("isAssigned")],
      deviceHealthScripts: [
        jsonField("runAsAccount"),
        jsonField("runAs32Bit"),
        jsonField("enforceSignatureCheck"),
      ],
      deviceManagementScripts: [
        jsonField("runAsAccount"),
        jsonField("runAs32Bit"),
        jsonField("enforceSignatureCheck"),
      ],
      windowsAutopilotDevices: [
        jsonField("enrollmentState"),
        jsonField("deploymentProfileAssignmentStatus"),
        jsonField("remediationState"),
      ],
      autopilotEvents: [
        jsonField("enrollmentType"),
        jsonField("enrollmentState"),
        jsonField("deploymentState"),
        jsonField("deviceSetupStatus"),
        jsonField("accountSetupStatus"),
      ],
      windowsFeatureUpdateProfiles: [jsonField("featureUpdateVersion")],
      assignmentFilters: [jsonField("assignmentFilterManagementType")],
      managedDeviceEncryptionStates: [jsonField("encryptionState")],
      directoryAudits: [
        jsonField("category"),
        jsonField("result"),
        jsonField("operationType"),
        jsonField("loggedByService"),
      ],
      intuneAuditEvents: [
        jsonField("category"),
        jsonField("activityType"),
        jsonField("activityOperationType"),
        jsonField("activityResult"),
        jsonField("componentName"),
      ],
      signIns: [
        jsonField("conditionalAccessStatus"),
        jsonField("clientAppUsed"),
        jsonField("isInteractive"),
        jsonField("riskLevelAggregated"),
        jsonField("riskLevelDuringSignIn"),
        jsonField("riskState"),
        {
          field: "status.errorCode",
          expression: "json_extract(raw_json, '$.status.errorCode')",
        },
      ],
      administrativeUnits: [jsonField("visibility")],
      applications: [jsonField("signInAudience")],
      servicePrincipals: [jsonField("servicePrincipalType")],
      domains: [
        jsonField("authenticationType"),
        jsonField("isVerified"),
        jsonField("isDefault"),
        jsonField("isInitial"),
      ],
      securityAlerts: [
        jsonField("severity"),
        jsonField("status"),
        jsonField("serviceSource"),
        jsonField("detectionSource"),
      ],
      securityIncidents: [
        jsonField("severity"),
        jsonField("status"),
        jsonField("classification"),
        jsonField("determination"),
      ],
      secureScoreControlProfiles: [
        jsonField("controlCategory"),
        jsonField("actionType"),
        jsonField("service"),
        jsonField("implementationCost"),
        jsonField("userImpact"),
        jsonField("tier"),
        jsonField("deprecated"),
      ],
    };
    columns.push(...(extraColumns[resource] ?? []));

    const typedResources = new Set<GraphCacheResourceKind>([
      "deviceCompliancePolicies",
      "deviceConfigurations",
      "managedAppPolicies",
      "iosManagedAppProtections",
      "androidManagedAppProtections",
      "mobileAppConfigurations",
      "deviceEnrollmentConfigurations",
      "namedLocations",
    ]);
    if (typedResources.has(resource)) {
      const odataType = "json_extract(raw_json, '$.\"@odata.type\"')";
      columns.push({ field: "@odata.type", expression: odataType });
      if (resource !== "namedLocations" && resource !== "mobileAppConfigurations") {
        columns.push({
          field: "policyPlatform",
          expression: `CASE
            WHEN ${odataType} IS NULL THEN NULL
            WHEN lower(${odataType}) LIKE '%macos%' THEN 'macOS'
            WHEN lower(${odataType}) LIKE '%android%' THEN 'Android'
            WHEN lower(${odataType}) LIKE '%windows%'
              OR lower(${odataType}) LIKE '%sharedpc%' THEN 'Windows'
            WHEN lower(${odataType}) LIKE '%ios%' THEN 'iOS'
            WHEN lower(${odataType}) LIKE '%linux%' THEN 'Linux'
            ELSE ${odataType}
          END`,
        });
      }
    }
    if (resource === "mobileApps") {
      const odataType = "json_extract(raw_json, '$.\"@odata.type\"')";
      columns.push(
        { field: "@odata.type", expression: odataType },
        {
          field: "appPlatform",
          expression: graphCacheFieldSql("appPlatform"),
        },
      );
    }
    for (const column of columns) {
      const grouped = this.db
        .prepare(
          `SELECT ${column.expression} AS bucket, COUNT(*) AS count
           FROM graph_resources
           WHERE tenant_id = ? AND resource = ?
           GROUP BY bucket`,
        )
        .all(tenantId, resource) as unknown as Array<{
        bucket: string | number | null;
        count: number;
      }>;
      const counts: Record<string, number> = {};
      for (const entry of grouped) {
        if (entry.bucket === null) continue;
        counts[String(entry.bucket)] = entry.count;
      }
      if (Object.keys(counts).length > 0) breakdowns[column.field] = counts;
    }

    const arrayColumns: Partial<Record<GraphCacheResourceKind, string[]>> = {
      configurationPolicies: ["platforms"],
      groups: ["groupTypes"],
    };
    for (const field of arrayColumns[resource] ?? []) {
      // Graph returns these dimensions as JSON arrays, one enum string,
      // or a comma-joined flags string depending on the resource. Read
      // only the field value and split flags strings so every platform
      // or group type lands in its own bucket.
      const values = this.db
        .prepare(
          `SELECT json_extract(raw_json, '$.${field}') AS value
           FROM graph_resources
           WHERE tenant_id = ? AND resource = ?
             AND json_extract(raw_json, '$.${field}') IS NOT NULL`,
        )
        .all(tenantId, resource) as unknown as Array<{
        value: string | number | null;
      }>;
      const counts: Record<string, number> = {};
      for (const entry of values) {
        if (entry.value === null) continue;
        let items: unknown[] = [entry.value];
        if (typeof entry.value === "string") {
          const trimmed = entry.value.trim();
          if (trimmed.startsWith("[")) {
            try {
              const parsed = JSON.parse(trimmed) as unknown;
              items = Array.isArray(parsed) ? parsed : [parsed];
            } catch {
              items = [entry.value];
            }
          } else {
            items = trimmed.split(",").map((part) => part.trim()).filter(Boolean);
          }
        }
        for (const item of items) {
          if (typeof item !== "string" && typeof item !== "number" && typeof item !== "boolean") {
            continue;
          }
          const bucket = String(item);
          counts[bucket] = (counts[bucket] ?? 0) + 1;
        }
      }
      if (Object.keys(counts).length > 0) breakdowns[field] = counts;
    }

    return { total: totalRow?.total ?? 0, breakdowns };
  }

  listDriftSnapshots(
    tenantId: string,
    options: {
      resource?: GraphCacheResourceKind;
      from?: string;
      to?: string;
      limit?: number;
    } = {},
  ): DriftSnapshotRecord[] {
    const where = ["tenant_id = ?"];
    const args: Array<string | number> = [tenantId];
    if (options.resource) {
      where.push("resource = ?");
      args.push(options.resource);
    }
    if (options.from) {
      where.push("captured_at >= ?");
      args.push(options.from);
    }
    if (options.to) {
      where.push("captured_at <= ?");
      args.push(options.to);
    }
    const limit = normalizeDriftLimit(options.limit, 100);
    const rows = this.db
      .prepare(
        `SELECT id, tenant_id, resource, captured_at, row_count,
                changes_added, changes_removed, changes_modified
         FROM drift_snapshots
         WHERE ${where.join(" AND ")}
         ORDER BY captured_at DESC, id DESC
         LIMIT ?`,
      )
      .all(...args, limit) as unknown as DriftSnapshotRow[];
    return rows.map(readDriftSnapshot);
  }

  getDriftSnapshot(
    tenantId: string,
    snapshotId: string,
  ): DriftSnapshotRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT id, tenant_id, resource, captured_at, row_count,
                changes_added, changes_removed, changes_modified
         FROM drift_snapshots
         WHERE tenant_id = ? AND id = ?`,
      )
      .get(tenantId, snapshotId) as unknown as DriftSnapshotRow | undefined;
    return row ? readDriftSnapshot(row) : undefined;
  }

  listDriftChangesForSnapshot(
    tenantId: string,
    snapshotId: string,
  ): DriftSnapshotChangeRecord[] {
    const snapshot = this.db
      .prepare(
        `SELECT id, tenant_id, resource, captured_at, row_count,
                changes_added, changes_removed, changes_modified
         FROM drift_snapshots
         WHERE tenant_id = ? AND id = ?`,
      )
      .get(tenantId, snapshotId) as unknown as DriftSnapshotRow | undefined;
    if (!snapshot) return [];
    if (
      snapshot.changes_added === 0 &&
      snapshot.changes_removed === 0 &&
      snapshot.changes_modified === 0
    ) {
      return [];
    }

    const changes: DriftSnapshotChangeRecord[] = [];
    const firstSeenRows = this.db
      .prepare(
        `SELECT tenant_id, resource, graph_id, version, content_hash, raw_json,
                display_name, first_seen_snapshot_id, first_seen_at,
                removed_snapshot_id, removed_at
         FROM drift_object_versions
         WHERE tenant_id = ? AND resource = ? AND first_seen_snapshot_id = ?
         ORDER BY graph_id ASC, version ASC`,
      )
      .all(tenantId, snapshot.resource, snapshotId) as unknown as DriftObjectVersionRow[];

    for (const row of firstSeenRows) {
      if (row.version === 1) {
        changes.push({
          kind: "added",
          resource: row.resource,
          graphId: row.graph_id,
          ...(row.display_name ? { displayName: row.display_name } : {}),
          currentRawJson: row.raw_json,
        });
        continue;
      }
      const previous = this.getDriftObjectVersionRow(
        tenantId,
        row.resource,
        row.graph_id,
        row.version - 1,
      );
      if (!previous || previous.removed_at) {
        changes.push({
          kind: "added",
          resource: row.resource,
          graphId: row.graph_id,
          ...(row.display_name ? { displayName: row.display_name } : {}),
          currentRawJson: row.raw_json,
        });
        continue;
      }
      changes.push({
        kind: "modified",
        resource: row.resource,
        graphId: row.graph_id,
        ...(row.display_name ? { displayName: row.display_name } : {}),
        previousRawJson: previous.raw_json,
        currentRawJson: row.raw_json,
      });
    }

    const removedRows = this.db
      .prepare(
        `SELECT tenant_id, resource, graph_id, version, content_hash, raw_json,
                display_name, first_seen_snapshot_id, first_seen_at,
                removed_snapshot_id, removed_at
         FROM drift_object_versions
         WHERE tenant_id = ? AND resource = ? AND removed_snapshot_id = ?
         ORDER BY graph_id ASC, version ASC`,
      )
      .all(tenantId, snapshot.resource, snapshotId) as unknown as DriftObjectVersionRow[];
    for (const row of removedRows) {
      changes.push({
        kind: "removed",
        resource: row.resource,
        graphId: row.graph_id,
        ...(row.display_name ? { displayName: row.display_name } : {}),
        previousRawJson: row.raw_json,
      });
    }

    return changes.sort((a, b) => {
      const byGraphId = a.graphId.localeCompare(b.graphId);
      return byGraphId === 0 ? a.kind.localeCompare(b.kind) : byGraphId;
    });
  }

  getDriftObjectHistory(
    tenantId: string,
    resource: GraphCacheResourceKind,
    graphId: string,
    options: { limit?: number } = {},
  ): DriftObjectVersionRecord[] {
    const limit = normalizeDriftLimit(options.limit, 50);
    const rows = this.db
      .prepare(
        `SELECT tenant_id, resource, graph_id, version, content_hash, raw_json,
                display_name, first_seen_snapshot_id, first_seen_at,
                removed_snapshot_id, removed_at
         FROM drift_object_versions
         WHERE tenant_id = ? AND resource = ? AND graph_id = ?
         ORDER BY version DESC
         LIMIT ?`,
      )
      .all(tenantId, resource, graphId, limit) as unknown as DriftObjectVersionRow[];
    return rows.map(readDriftObjectVersion);
  }

  listCachedGraphResourceRows(input: {
    tenantId: string;
    resource: GraphCacheResourceKind;
    limit?: number;
  }): CachedGraphResourceRecord[] {
    const limit = normalizeCachedRowLimit(input.limit, 1000);
    const rows = this.db
      .prepare(
        `SELECT resource, graph_id, raw_json, display_name, refreshed_at
         FROM graph_resources
         WHERE tenant_id = ? AND resource = ?
         ORDER BY COALESCE(last_seen_at, refreshed_at) DESC, graph_id ASC
         LIMIT ?`,
      )
      .all(input.tenantId, input.resource, limit) as unknown as CachedGraphResourceRow[];
    return rows.map((row) => ({
      resource: row.resource,
      graphId: row.graph_id,
      row: readJson<unknown>(row.raw_json, {}),
      rawJson: row.raw_json,
      ...(row.display_name ? { displayName: row.display_name } : {}),
      refreshedAt: row.refreshed_at,
    }));
  }

  getDriftResourceStats(
    tenantId: string,
    resources: readonly GraphCacheResourceKind[],
  ): DriftResourceStatsRecord[] {
    return resources.map((resource) => {
      const firstSnapshot = this.db
        .prepare(
          `SELECT id, captured_at
           FROM drift_snapshots
           WHERE tenant_id = ? AND resource = ?
           ORDER BY captured_at ASC, id ASC
           LIMIT 1`,
        )
        .get(tenantId, resource) as unknown as
        | { id: string; captured_at: string }
        | undefined;
      const lastSnapshot = this.db
        .prepare(
          `SELECT captured_at
           FROM drift_snapshots
           WHERE tenant_id = ? AND resource = ?
           ORDER BY captured_at DESC, id DESC
           LIMIT 1`,
        )
        .get(tenantId, resource) as unknown as
        | { captured_at: string }
        | undefined;
      const currentRow = this.db
        .prepare(
          `SELECT COUNT(*) AS count
           FROM drift_object_versions v
           INNER JOIN (
             SELECT graph_id, MAX(version) AS version
             FROM drift_object_versions
             WHERE tenant_id = ? AND resource = ?
             GROUP BY graph_id
           ) latest
             ON latest.graph_id = v.graph_id
            AND latest.version = v.version
           WHERE v.tenant_id = ?
             AND v.resource = ?
             AND v.removed_at IS NULL`,
        )
        .get(tenantId, resource, tenantId, resource) as
        | { count?: number }
        | undefined;
      return {
        resource,
        ...(firstSnapshot
          ? {
              baselineSnapshotId: firstSnapshot.id,
              baselineCapturedAt: firstSnapshot.captured_at,
            }
          : {}),
        ...(lastSnapshot ? { lastSnapshotAt: lastSnapshot.captured_at } : {}),
        snapshotCount: this.countRows(
          "drift_snapshots",
          "tenant_id = ? AND resource = ?",
          [tenantId, resource],
        ),
        totalTrackedVersions: this.countRows(
          "drift_object_versions",
          "tenant_id = ? AND resource = ?",
          [tenantId, resource],
        ),
        currentObjectCount:
          typeof currentRow?.count === "number" ? currentRow.count : 0,
      };
    });
  }

  createDriftBaseline(input: {
    tenantId: string;
    name: string;
    now: string;
    resources: readonly GraphCacheResourceKind[];
  }): DriftBaselineRecord {
    this.assertTenantWritable(input.tenantId, "drift baseline");
    const name = normalizeDriftBaselineName(input.name);
    const existing = this.getActiveDriftBaseline(input.tenantId);
    if (existing) {
      throw new Error(
        `An active baseline already exists for this tenant ("${existing.name}"). Retire it before creating a new one.`,
      );
    }

    const id = `baseline-${input.now}-${randomUUID().slice(0, 8)}`;
    this.db.exec("BEGIN");
    try {
      const insertPin = this.db.prepare(
        `INSERT INTO drift_baseline_pins (
          baseline_id, tenant_id, resource, graph_id, version, content_hash
        )
        VALUES (?, ?, ?, ?, ?, ?)`,
      );
      let pinned = 0;
      for (const resource of input.resources) {
        for (const [graphId, latest] of this.readLatestDriftVersions(
          input.tenantId,
          resource,
        )) {
          if (latest.removed_at) continue;
          insertPin.run(
            id,
            input.tenantId,
            resource,
            graphId,
            latest.version,
            latest.content_hash,
          );
          pinned += 1;
        }
      }
      if (pinned === 0) {
        throw new Error(
          "No tracked configuration has been captured yet for this tenant. Refresh the tenant cache first, then create the baseline.",
        );
      }
      this.db
        .prepare(
          `INSERT INTO drift_baselines (id, tenant_id, name, status, created_at)
           VALUES (?, ?, ?, 'active', ?)`,
        )
        .run(id, input.tenantId, name, input.now);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    const record = this.getDriftBaseline(input.tenantId, id);
    if (!record) throw new Error("Baseline was not persisted.");
    return record;
  }

  listDriftBaselines(tenantId: string): DriftBaselineRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, tenant_id, name, status, created_at, retired_at
         FROM drift_baselines
         WHERE tenant_id = ?
         ORDER BY created_at DESC, id DESC`,
      )
      .all(tenantId) as unknown as DriftBaselineRow[];
    return rows.map((row) => this.baselineRecordFromRow(row));
  }

  getDriftBaseline(tenantId: string, baselineId: string): DriftBaselineRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT id, tenant_id, name, status, created_at, retired_at
         FROM drift_baselines
         WHERE tenant_id = ? AND id = ?`,
      )
      .get(tenantId, baselineId) as unknown as DriftBaselineRow | undefined;
    return row ? this.baselineRecordFromRow(row) : undefined;
  }

  getActiveDriftBaseline(tenantId: string): DriftBaselineRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT id, tenant_id, name, status, created_at, retired_at
         FROM drift_baselines
         WHERE tenant_id = ? AND status = 'active'
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
      )
      .get(tenantId) as unknown as DriftBaselineRow | undefined;
    return row ? this.baselineRecordFromRow(row) : undefined;
  }

  renameDriftBaseline(
    tenantId: string,
    baselineId: string,
    name: string,
  ): DriftBaselineRecord {
    const normalized = normalizeDriftBaselineName(name);
    const result = this.db
      .prepare(
        `UPDATE drift_baselines SET name = ? WHERE tenant_id = ? AND id = ?`,
      )
      .run(normalized, tenantId, baselineId);
    if (Number(result.changes ?? 0) === 0) {
      throw new Error("Baseline was not found for this tenant.");
    }
    const record = this.getDriftBaseline(tenantId, baselineId);
    if (!record) throw new Error("Baseline was not found for this tenant.");
    return record;
  }

  retireDriftBaseline(
    tenantId: string,
    baselineId: string,
    now: string,
  ): DriftBaselineRecord {
    const result = this.db
      .prepare(
        `UPDATE drift_baselines
         SET status = 'retired', retired_at = ?
         WHERE tenant_id = ? AND id = ? AND status = 'active'`,
      )
      .run(now, tenantId, baselineId);
    if (Number(result.changes ?? 0) === 0) {
      throw new Error("No active baseline with this id exists for this tenant.");
    }
    const record = this.getDriftBaseline(tenantId, baselineId);
    if (!record) throw new Error("Baseline was not found for this tenant.");
    return record;
  }

  /**
   * Set difference between a baseline's pinned versions and the latest
   * live versions: pinned-and-changed → modified, pinned-and-gone →
   * removed, live-and-unpinned → added. Raw JSON for both sides comes
   * from the retained drift_object_versions rows.
   */
  listDriftBaselineChanges(input: {
    tenantId: string;
    baselineId: string;
    resources: readonly GraphCacheResourceKind[];
  }): DriftBaselineChangeRecord[] {
    const pins = this.db
      .prepare(
        `SELECT resource, graph_id, version, content_hash
         FROM drift_baseline_pins
         WHERE tenant_id = ? AND baseline_id = ?`,
      )
      .all(input.tenantId, input.baselineId) as unknown as Array<{
      resource: GraphCacheResourceKind;
      graph_id: string;
      version: number;
      content_hash: string;
    }>;
    const pinsByResource = new Map<
      GraphCacheResourceKind,
      Map<string, { version: number; contentHash: string }>
    >();
    for (const pin of pins) {
      const byId = pinsByResource.get(pin.resource) ?? new Map();
      byId.set(pin.graph_id, { version: pin.version, contentHash: pin.content_hash });
      pinsByResource.set(pin.resource, byId);
    }

    const changes: DriftBaselineChangeRecord[] = [];
    for (const resource of input.resources) {
      const pinned = pinsByResource.get(resource) ?? new Map<string, { version: number; contentHash: string }>();
      const live = this.readLatestDriftVersions(input.tenantId, resource);

      for (const [graphId, latest] of live) {
        if (latest.removed_at) continue;
        const pin = pinned.get(graphId);
        if (!pin) {
          const current = this.getDriftObjectVersionRow(
            input.tenantId,
            resource,
            graphId,
            latest.version,
          );
          changes.push({
            resource,
            graphId,
            kind: "added",
            ...(current?.display_name ? { displayName: current.display_name } : {}),
            ...(current ? { currentRawJson: current.raw_json } : {}),
          });
        } else if (pin.contentHash !== latest.content_hash) {
          const current = this.getDriftObjectVersionRow(
            input.tenantId,
            resource,
            graphId,
            latest.version,
          );
          const before = this.getDriftObjectVersionRow(
            input.tenantId,
            resource,
            graphId,
            pin.version,
          );
          changes.push({
            resource,
            graphId,
            kind: "modified",
            ...(current?.display_name
              ? { displayName: current.display_name }
              : before?.display_name
                ? { displayName: before.display_name }
                : {}),
            ...(before ? { pinnedRawJson: before.raw_json } : {}),
            ...(current ? { currentRawJson: current.raw_json } : {}),
          });
        }
      }

      for (const [graphId, pin] of pinned) {
        const latest = live.get(graphId);
        if (latest && !latest.removed_at) continue;
        const before = this.getDriftObjectVersionRow(
          input.tenantId,
          resource,
          graphId,
          pin.version,
        );
        changes.push({
          resource,
          graphId,
          kind: "removed",
          ...(before?.display_name ? { displayName: before.display_name } : {}),
          ...(before ? { pinnedRawJson: before.raw_json } : {}),
        });
      }
    }
    return changes;
  }

  /**
   * The tracked-configuration state as of `atIso`, reconstructed from
   * retained version intervals: per object, the highest version whose
   * first_seen_at is at or before the moment, excluded when the object
   * was already removed by then. Versions increase monotonically with
   * first_seen_at, so MAX(version) among earlier-seen rows is the state.
   */
  readDriftStateAt(
    tenantId: string,
    resource: GraphCacheResourceKind,
    atIso: string,
  ): Map<
    string,
    { version: number; contentHash: string; rawJson: string; displayName?: string }
  > {
    const rows = this.db
      .prepare(
        `SELECT v.graph_id, v.version, v.content_hash, v.raw_json, v.display_name, v.removed_at
         FROM drift_object_versions v
         INNER JOIN (
           SELECT graph_id, MAX(version) AS version
           FROM drift_object_versions
           WHERE tenant_id = ? AND resource = ? AND first_seen_at <= ?
           GROUP BY graph_id
         ) latest
           ON latest.graph_id = v.graph_id AND latest.version = v.version
         WHERE v.tenant_id = ? AND v.resource = ?`,
      )
      .all(tenantId, resource, atIso, tenantId, resource) as unknown as Array<{
      graph_id: string;
      version: number;
      content_hash: string;
      raw_json: string;
      display_name: string | null;
      removed_at: string | null;
    }>;
    const state = new Map<
      string,
      { version: number; contentHash: string; rawJson: string; displayName?: string }
    >();
    for (const row of rows) {
      if (row.removed_at !== null && row.removed_at <= atIso) continue;
      state.set(row.graph_id, {
        version: row.version,
        contentHash: row.content_hash,
        rawJson: row.raw_json,
        ...(row.display_name ? { displayName: row.display_name } : {}),
      });
    }
    return state;
  }

  getOldestDriftSnapshotAt(
    tenantId: string,
    resource: GraphCacheResourceKind,
  ): string | undefined {
    const row = this.db
      .prepare(
        `SELECT captured_at
         FROM drift_snapshots
         WHERE tenant_id = ? AND resource = ?
         ORDER BY captured_at ASC, id ASC
         LIMIT 1`,
      )
      .get(tenantId, resource) as { captured_at?: string } | undefined;
    return row?.captured_at;
  }

  /** Every pinned object of a baseline with its retained raw JSON. */
  listDriftBaselinePinnedObjects(input: {
    tenantId: string;
    baselineId: string;
    resources: readonly GraphCacheResourceKind[];
  }): Array<{
    resource: GraphCacheResourceKind;
    graphId: string;
    displayName?: string;
    rawJson: string;
  }> {
    const wanted = new Set(input.resources);
    const rows = this.db
      .prepare(
        `SELECT p.resource, p.graph_id, v.raw_json, v.display_name
         FROM drift_baseline_pins p
         INNER JOIN drift_object_versions v
           ON v.tenant_id = p.tenant_id
          AND v.resource = p.resource
          AND v.graph_id = p.graph_id
          AND v.version = p.version
         WHERE p.tenant_id = ? AND p.baseline_id = ?`,
      )
      .all(input.tenantId, input.baselineId) as unknown as Array<{
      resource: GraphCacheResourceKind;
      graph_id: string;
      raw_json: string;
      display_name: string | null;
    }>;
    return rows
      .filter((row) => wanted.has(row.resource))
      .map((row) => ({
        resource: row.resource,
        graphId: row.graph_id,
        rawJson: row.raw_json,
        ...(row.display_name ? { displayName: row.display_name } : {}),
      }));
  }

  /**
   * Baseline drift counts without fetching raw JSON: pins compared to
   * the latest live version hashes. Cheap enough to run across a fleet.
   */
  countDriftBaselineChanges(input: {
    tenantId: string;
    baselineId: string;
    resources: readonly GraphCacheResourceKind[];
  }): { added: number; removed: number; modified: number } {
    const pins = this.db
      .prepare(
        `SELECT resource, graph_id, content_hash
         FROM drift_baseline_pins
         WHERE tenant_id = ? AND baseline_id = ?`,
      )
      .all(input.tenantId, input.baselineId) as unknown as Array<{
      resource: GraphCacheResourceKind;
      graph_id: string;
      content_hash: string;
    }>;
    const pinsByResource = new Map<GraphCacheResourceKind, Map<string, string>>();
    for (const pin of pins) {
      const byId = pinsByResource.get(pin.resource) ?? new Map<string, string>();
      byId.set(pin.graph_id, pin.content_hash);
      pinsByResource.set(pin.resource, byId);
    }
    let added = 0;
    let removed = 0;
    let modified = 0;
    for (const resource of input.resources) {
      const pinned = pinsByResource.get(resource) ?? new Map<string, string>();
      const live = this.readLatestDriftVersions(input.tenantId, resource);
      for (const [graphId, latest] of live) {
        if (latest.removed_at) continue;
        const pinnedHash = pinned.get(graphId);
        if (pinnedHash === undefined) added += 1;
        else if (pinnedHash !== latest.content_hash) modified += 1;
      }
      for (const [graphId] of pinned) {
        const latest = live.get(graphId);
        if (!latest || latest.removed_at) removed += 1;
      }
    }
    return { added, removed, modified };
  }

  /**
   * Versions pinned by a non-retired baseline must survive retention
   * pruning, or the baseline could no longer explain what it protects.
   */
  private readActiveBaselinePinKeys(tenantId: string | null): Set<string> {
    const rows = (tenantId
      ? this.db
          .prepare(
            `SELECT p.tenant_id, p.resource, p.graph_id, p.version
             FROM drift_baseline_pins p
             INNER JOIN drift_baselines b ON b.id = p.baseline_id
             WHERE b.status = 'active' AND p.tenant_id = ?`,
          )
          .all(tenantId)
      : this.db
          .prepare(
            `SELECT p.tenant_id, p.resource, p.graph_id, p.version
             FROM drift_baseline_pins p
             INNER JOIN drift_baselines b ON b.id = p.baseline_id
             WHERE b.status = 'active'`,
          )
          .all()) as unknown as Array<{
      tenant_id: string;
      resource: string;
      graph_id: string;
      version: number;
    }>;
    return new Set(
      rows.map((row) => driftPinKey(row.tenant_id, row.resource, row.graph_id, row.version)),
    );
  }

  private baselineRecordFromRow(row: DriftBaselineRow): DriftBaselineRecord {
    const pinStats = this.db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM drift_baseline_pins
         WHERE baseline_id = ?`,
      )
      .get(row.id) as { count?: number } | undefined;
    const resourceRows = this.db
      .prepare(
        `SELECT DISTINCT resource FROM drift_baseline_pins WHERE baseline_id = ? ORDER BY resource`,
      )
      .all(row.id) as unknown as Array<{ resource: GraphCacheResourceKind }>;
    return {
      id: row.id,
      tenantId: row.tenant_id,
      name: row.name,
      status: row.status,
      createdAt: row.created_at,
      ...(row.retired_at ? { retiredAt: row.retired_at } : {}),
      pinnedObjectCount: typeof pinStats?.count === "number" ? pinStats.count : 0,
      resources: resourceRows.map((entry) => entry.resource),
    };
  }

  pruneDriftHistory(tenantId: string | null, retentionDays: number): DriftPruneResult {
    const days = Number.isFinite(retentionDays) ? Math.max(0, retentionDays) : 0;
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    let snapshotsDeleted = 0;
    let versionsDeleted = 0;
    this.db.exec("BEGIN");
    try {
      const rows = tenantId
        ? this.db
            .prepare(
              `SELECT tenant_id, resource, graph_id, version, content_hash, raw_json,
                      display_name, first_seen_snapshot_id, first_seen_at,
                      removed_snapshot_id, removed_at
               FROM drift_object_versions
               WHERE tenant_id = ?
               ORDER BY tenant_id, resource, graph_id, version ASC`,
            )
            .all(tenantId)
        : this.db
            .prepare(
              `SELECT tenant_id, resource, graph_id, version, content_hash, raw_json,
                      display_name, first_seen_snapshot_id, first_seen_at,
                      removed_snapshot_id, removed_at
               FROM drift_object_versions
               ORDER BY tenant_id, resource, graph_id, version ASC`,
            )
            .all();
      const grouped = groupDriftVersions(rows as unknown as DriftObjectVersionRow[]);
      const baselinePins = this.readActiveBaselinePinKeys(tenantId);
      const deleteVersion = this.db.prepare(
        `DELETE FROM drift_object_versions
         WHERE tenant_id = ? AND resource = ? AND graph_id = ? AND version = ?`,
      );
      for (const versions of grouped.values()) {
        const latest = versions.at(-1);
        if (!latest) continue;
        const objectRemovedBeforeCutoff =
          latest.removed_at !== null && latest.removed_at < cutoff;
        for (const version of versions) {
          const isLiveCurrent =
            latest.version === version.version && latest.removed_at === null;
          if (isLiveCurrent) continue;
          if (
            baselinePins.has(
              driftPinKey(
                version.tenant_id,
                version.resource,
                version.graph_id,
                version.version,
              ),
            )
          ) {
            continue;
          }
          const shouldDelete =
            objectRemovedBeforeCutoff ||
            (version.version < latest.version && version.first_seen_at < cutoff) ||
            (version.removed_at !== null && version.removed_at < cutoff);
          if (!shouldDelete) continue;
          const result = deleteVersion.run(
            version.tenant_id,
            version.resource,
            version.graph_id,
            version.version,
          );
          versionsDeleted += Number(result.changes ?? 0);
        }
      }

      const snapshotWhere = ["captured_at < ?"];
      const snapshotArgs: string[] = [cutoff];
      if (tenantId) {
        snapshotWhere.push("tenant_id = ?");
        snapshotArgs.push(tenantId);
      }
      const snapshotResult = this.db
        .prepare(`DELETE FROM drift_snapshots WHERE ${snapshotWhere.join(" AND ")}`)
        .run(...snapshotArgs);
      snapshotsDeleted = Number(snapshotResult.changes ?? 0);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return { snapshotsDeleted, versionsDeleted };
  }

  clearGraphCache(tenantId: string): void {
    this.tenantIdentityIndexes.delete(tenantId);
    this.tenantRedactionValues.delete(tenantId);
    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(`DELETE FROM graph_resources WHERE tenant_id = ?`)
        .run(tenantId);
      this.db
        .prepare(`DELETE FROM graph_cache_status WHERE tenant_id = ?`)
        .run(tenantId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  purgeTenant(tenantId: string): void {
    const multiTenantJobs = this.db
      .prepare(
        `SELECT id, conversation_id, resolved_tenant_ids_json
         FROM multi_tenant_jobs`,
      )
      .all() as unknown as Array<{
        id: string;
        conversation_id: string | null;
        resolved_tenant_ids_json: string;
      }>;
    const jobIds = multiTenantJobs
      .filter((row) => readJson<string[]>(row.resolved_tenant_ids_json, []).includes(tenantId))
      .map((row) => row.id);
    const jobConversationIds = multiTenantJobs
      .filter((row) => jobIds.includes(row.id) && row.conversation_id)
      .map((row) => row.conversation_id as string);
    const batchIds = (
      this.db
        .prepare(`SELECT id, resolved_tenant_ids_json FROM multi_tenant_agent_batches`)
        .all() as unknown as Array<{ id: string; resolved_tenant_ids_json: string }>
    )
      .filter((row) => readJson<string[]>(row.resolved_tenant_ids_json, []).includes(tenantId))
      .map((row) => row.id);

    this.tenantIdentityIndexes.delete(tenantId);
    this.tenantRedactionValues.delete(tenantId);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const table of [
        "graph_resources",
        "graph_cache_status",
        "drift_object_versions",
        "drift_snapshots",
        "drift_baseline_pins",
        "chat_run_requests",
        "dismissed_schedule_suggestions",
        "chat_result_conversations",
        "incident_notes",
        "drift_baselines",
        "learning_events",
        "audit_events",
        "self_training_suggestions",
      ]) {
        this.db.prepare(`DELETE FROM ${table} WHERE tenant_id = ?`).run(tenantId);
      }

      // Workspace children are removed by their ON DELETE CASCADE relationships.
      this.db.prepare(`DELETE FROM workspaces WHERE tenant_id = ?`).run(tenantId);
      this.db.prepare(`DELETE FROM workspace_evidence WHERE tenant_id = ?`).run(tenantId);
      this.db.prepare(`DELETE FROM workspace_notes WHERE tenant_id = ?`).run(tenantId);
      this.db.prepare(`DELETE FROM workspace_links WHERE tenant_id = ?`).run(tenantId);

      this.removeConversations("tenant_id = ?", tenantId);
      for (const conversationId of jobConversationIds) {
        this.removeConversations("id = ?", conversationId);
      }
      for (const jobId of jobIds) {
        this.removeConversations("multi_tenant_job_id = ?", jobId);
        this.db.prepare(`DELETE FROM multi_tenant_jobs WHERE id = ?`).run(jobId);
      }
      for (const batchId of batchIds) {
        this.db.prepare(`DELETE FROM multi_tenant_agent_batches WHERE id = ?`).run(batchId);
      }

      const groups = this.db
        .prepare(`SELECT id, tenant_ids_json FROM tenant_groups`)
        .all() as unknown as Array<{ id: string; tenant_ids_json: string }>;
      for (const group of groups) {
        const tenantIds = readJson<string[]>(group.tenant_ids_json, []).filter(
          (id) => id !== tenantId,
        );
        if (tenantIds.length === 0) {
          this.db.prepare(`DELETE FROM tenant_groups WHERE id = ?`).run(group.id);
        } else {
          this.db
            .prepare(`UPDATE tenant_groups SET tenant_ids_json = ?, updated_at = ? WHERE id = ?`)
            .run(JSON.stringify(tenantIds), new Date().toISOString(), group.id);
        }
      }

      const queries = this.db
        .prepare(`SELECT id, default_scope_json FROM saved_multi_tenant_queries WHERE default_scope_json IS NOT NULL`)
        .all() as unknown as Array<{ id: string; default_scope_json: string }>;
      for (const query of queries) {
        const scope = readJson<{ kind?: string; tenantIds?: string[] }>(
          query.default_scope_json,
          {},
        );
        if (!Array.isArray(scope.tenantIds) || !scope.tenantIds.includes(tenantId)) continue;
        this.db
          .prepare(`UPDATE saved_multi_tenant_queries SET default_scope_json = ?, updated_at = ? WHERE id = ?`)
          .run(
            JSON.stringify({ ...scope, tenantIds: scope.tenantIds.filter((id) => id !== tenantId) }),
            new Date().toISOString(),
            query.id,
          );
      }

      this.db
        .prepare(`DELETE FROM app_settings WHERE key = ?`)
        .run(graphCacheScheduleKey(tenantId));
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  }

  getLocalDataSummary(input: {
    tenantId?: string;
    definitions?: GraphCacheResourceDefinition[];
  } = {}): LocalDataSummary {
    const summary: LocalDataSummary = {
      sqliteBytes: sqliteFileBytes(this.dbPath),
      chatConversationCount: this.countRows("chat_conversations"),
      chatMessageCount: this.countRows("chat_messages"),
      chatToolCallCount: this.countRows("chat_tool_calls"),
      graphRowCount: this.countRows("graph_resources"),
      graphCacheStatusCount: this.countRows("graph_cache_status"),
      learningEventCount: this.countRows("learning_events"),
      selfTrainingSuggestionCount: this.countRows("self_training_suggestions"),
    };

    if (input.tenantId) {
      summary.activeTenantId = input.tenantId;
      summary.activeTenantGraphRowCount = this.countRows(
        "graph_resources",
        "tenant_id = ?",
        [input.tenantId],
      );
      if (input.definitions) {
        summary.activeTenantCacheResources = this.getGraphCacheStatus(
          input.tenantId,
          input.definitions,
        );
      }
    }

    return summary;
  }

  readGraphRows(input: {
    tenantId: string;
    resources: GraphCacheResourceKind[];
    searchTerms: string[];
    limitPerResource: number;
    /** Field filters per resource, applied before the text match and its fallback. */
    filters?: Partial<Record<GraphCacheResourceKind, GraphCacheQueryPredicate[]>>;
  }): Record<GraphCacheResourceKind, unknown[]> {
    const out = {} as Record<GraphCacheResourceKind, unknown[]>;
    for (const resource of input.resources) {
      const terms = input.searchTerms.filter((term) => term.length >= 3);
      const base: string[] = ["tenant_id = ?", "resource = ?"];
      const baseArgs: (string | number)[] = [input.tenantId, resource];
      for (const predicate of input.filters?.[resource] ?? []) {
        const built = buildGraphCachePredicateSql(predicate);
        base.push(built.sql);
        baseArgs.push(...built.args);
      }
      const where = [...base];
      const args = [...baseArgs];
      for (const term of terms.slice(0, 5)) {
        where.push("search_text LIKE ?");
        args.push(`%${term}%`);
      }
      const rows = this.db
        .prepare(
          `SELECT raw_json
           FROM graph_resources
           WHERE ${where.join(" AND ")}
           ORDER BY COALESCE(last_seen_at, refreshed_at) DESC
           LIMIT ?`,
        )
        .all(...args, input.limitPerResource) as unknown as ResourceRow[];
      let parsed = rows.map((row) => readJson<unknown>(row.raw_json, {}));
      if (parsed.length === 0 && terms.length > 0) {
        const fallback = this.db
          .prepare(
            `SELECT raw_json
             FROM graph_resources
             WHERE ${base.join(" AND ")}
             ORDER BY COALESCE(last_seen_at, refreshed_at) DESC
             LIMIT ?`,
          )
          .all(...baseArgs, input.limitPerResource) as unknown as ResourceRow[];
        parsed = fallback.map((row) => readJson<unknown>(row.raw_json, {}));
      }
      out[resource] = parsed;
    }
    return out;
  }

  /** Include optional fields present only on later rows, within this tenant. */
  graphCacheFields(tenantId: string, resource: GraphCacheResourceKind): string[] {
    return (this.db.prepare(`
      SELECT DISTINCT j.key AS field FROM graph_resources AS r, json_each(r.raw_json) AS j
      WHERE r.tenant_id = ? AND r.resource = ? AND typeof(j.key) = 'text'
      ORDER BY j.key
    `).all(tenantId, resource) as unknown as Array<{ field: string }>).map(row => row.field);
  }

  graphCacheFieldTypes(tenantId: string, resource: GraphCacheResourceKind, field: string): string[] {
    const path = field === "@odata.type"
      ? '$."@odata.type"'
      : /^[A-Za-z_][A-Za-z0-9_]*$/.test(field)
        ? `$.${field}`
        : undefined;
    if (!path) return [];
    return (this.db.prepare(`SELECT DISTINCT json_type(raw_json, ?) AS type FROM graph_resources WHERE tenant_id = ? AND resource = ?`)
      .all(path, tenantId, resource) as unknown as Array<{ type: string | null }>).flatMap(row => row.type && row.type !== 'null' ? [row.type] : []);
  }

  /**
   * Adds the identity values of every cached row that describes people,
   * groups, devices or their activity, using the same key rule as tool
   * observations. Policy and app catalogs are left out: their names are
   * mostly vendor product names, and those still taint a conversation
   * once a tool result shows them. Rows are streamed, with no limit.
   */
  collectTenantIdentityValues(tenantId: string, into: TenantValueIndex): void {
    const placeholders = TENANT_IDENTITY_RESOURCES.map(() => "?").join(", ");
    const rows = this.db
      .prepare(`SELECT graph_id, display_name, raw_json FROM graph_resources WHERE tenant_id = ? AND resource IN (${placeholders})`)
      .iterate(tenantId, ...TENANT_IDENTITY_RESOURCES) as Iterable<{ graph_id: string; display_name: string | null; raw_json: string }>;
    for (const row of rows) {
      into.add(row.graph_id, "identifier");
      into.add(row.display_name, "name");
      collectTenantValues(readJson<unknown>(row.raw_json, {}), into);
    }
  }

  /**
   * The identity values of the cache as one index, built once per tenant
   * and rebuilt after the tenant's cache changes. Callers must not add to it.
   */
  readChatRedactionMap(conversationId: string): RedactionEntry[] {
    const row = this.db.prepare("SELECT entries_json FROM chat_redaction_maps WHERE conversation_id = ?")
      .get(conversationId) as { entries_json: string } | undefined;
    return row ? JSON.parse(row.entries_json) as RedactionEntry[] : [];
  }

  saveChatRedactionMap(conversationId: string, entries: RedactionEntry[]): void {
    this.assertConversationWritable(conversationId, "redaction map");
    this.db.prepare(`INSERT INTO chat_redaction_maps (conversation_id, entries_json) VALUES (?, ?)
      ON CONFLICT(conversation_id) DO UPDATE SET entries_json = excluded.entries_json`)
      .run(conversationId, JSON.stringify(entries));
  }

  readGatewayRedactionMap(tenantId: string, clientId: string): RedactionEntry[] {
    const row = this.db.prepare("SELECT entries_json FROM gateway_redaction_maps WHERE tenant_id = ? AND client_id = ?")
      .get(tenantId, clientId) as { entries_json: string } | undefined;
    return row ? JSON.parse(row.entries_json) as RedactionEntry[] : [];
  }

  saveGatewayRedactionMap(tenantId: string, clientId: string, entries: RedactionEntry[]): void {
    this.db.prepare(`INSERT INTO gateway_redaction_maps (tenant_id, client_id, entries_json) VALUES (?, ?, ?)
      ON CONFLICT(tenant_id, client_id) DO UPDATE SET entries_json = excluded.entries_json`)
      .run(tenantId, clientId, JSON.stringify(entries));
  }

  pruneGatewayRedactionMaps(tenantId?: string, clientIds: readonly string[] = []): void {
    this.db.prepare(`DELETE FROM gateway_redaction_maps
      WHERE tenant_id != ? OR client_id NOT IN (SELECT value FROM json_each(?))`)
      .run(tenantId ?? "", JSON.stringify(clientIds));
  }

  redactionValues(tenantId: string): RedactionValue[] {
    const cached = this.tenantRedactionValues.get(tenantId);
    if (cached) return cached;
    const values: RedactionValue[] = [];
    const rows = this.db.prepare("SELECT resource, raw_json FROM graph_resources WHERE tenant_id = ?")
      .iterate(tenantId) as Iterable<{ resource: string; raw_json: string }>;
    const seen = new Set<string>();
    for (const row of rows) {
      collectRedactionValues(readJson<unknown>(row.raw_json, {}), row.resource, value => {
        const key = `${value.kind}:${value.value.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          values.push(value);
        }
      });
    }
    this.tenantRedactionValues.set(tenantId, values);
    return values;
  }

  tenantIdentityValues(tenantId: string): TenantValueIndex {
    const cached = this.tenantIdentityIndexes.get(tenantId);
    if (cached) return cached;
    const index = new TenantValueIndex();
    this.collectTenantIdentityValues(tenantId, index);
    this.tenantIdentityIndexes.set(tenantId, index);
    return index;
  }

  /** Tenant values that earlier turns of a conversation observed. */
  listChatTenantValues(conversationId: string): string[] {
    const rows = this.db
      .prepare(`SELECT value FROM chat_tenant_values WHERE conversation_id = ?`)
      .all(conversationId) as Array<{ value: string }>;
    return rows.map((row) => row.value);
  }

  addChatTenantValues(conversationId: string, values: Iterable<string>): void {
    this.assertConversationWritable(conversationId, "chat values");
    const insert = this.db.prepare(`INSERT OR IGNORE INTO chat_tenant_values (conversation_id, value) VALUES (?, ?)`);
    this.db.exec("BEGIN");
    try {
      for (const value of values) insert.run(conversationId, value);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  browseGraphCache(
    input: import("@openadminos/agent-sdk").GraphCachePageRequest,
  ): import("@openadminos/agent-sdk").GraphCachePage {
    const search = input.search?.trim().toLowerCase() ?? "";
    const limit = Math.max(1, Math.min(200, input.limit));
    const filter = search
      ? "tenant_id = ? AND resource = ? AND instr(COALESCE(NULLIF(search_text, ''), lower(raw_json)), ?) > 0"
      : "tenant_id = ? AND resource = ?";
    const args = search ? [input.tenantId, input.resource, search] : [input.tenantId, input.resource];
    const { total } = this.db.prepare(
      `SELECT COUNT(*) AS total FROM graph_resources WHERE ${filter}`,
    ).get(...args) as { total: number };
    const offset = input.offset < total
      ? input.offset
      : Math.max(0, Math.floor((total - 1) / limit) * limit);
    const rows = this.db.prepare(
      `SELECT graph_id, display_name, user_principal_name
       FROM graph_resources WHERE ${filter}
       ORDER BY lower(COALESCE(display_name, graph_id)), graph_id
       LIMIT ? OFFSET ?`,
    ).all(...args, limit, offset) as unknown as Array<{
      graph_id: string;
      display_name: string | null;
      user_principal_name: string | null;
    }>;
    return {
      offset,
      total,
      rows: rows.map((row) => ({
        id: row.graph_id,
        name: row.display_name,
        user: row.user_principal_name,
      })),
    };
  }

  readGraphCacheRow(
    input: import("@openadminos/agent-sdk").GraphCacheDetailRequest,
  ): import("@openadminos/agent-sdk").GraphCacheDetail {
    const row = this.db.prepare(
      "SELECT raw_json FROM graph_resources WHERE tenant_id = ? AND resource = ? AND graph_id = ?",
    ).get(input.tenantId, input.resource, input.id) as { raw_json: string } | undefined;
    if (!row) return { status: "missing" };

    try {
      const data: unknown = JSON.parse(row.raw_json);
      const maxLength = 64 * 1024;
      const json = row.raw_json.length > maxLength ? row.raw_json : JSON.stringify(data, null, 2);
      return { status: "ready", json: json.slice(0, maxLength), truncated: json.length > maxLength };
    } catch {
      return { status: "unreadable" };
    }
  }

  queryGraphCache(input: {
    tenantId: string;
    resource: GraphCacheResourceKind;
    filters?: GraphCacheQueryPredicate[];
    sort?: { field: string; direction?: "asc" | "desc" };
    limit?: number;
    offset?: number;
  }): GraphCacheQueryResult {
    const offset = input.offset ?? 0;
    const limit = Math.max(1, Math.min(50, Math.floor(input.limit ?? 25)));
    const where: string[] = ["tenant_id = ?", "resource = ?"];
    const args: Array<string | number> = [input.tenantId, input.resource];

    for (const predicate of input.filters ?? []) {
      const built = buildGraphCachePredicateSql(predicate);
      where.push(built.sql);
      args.push(...built.args);
    }

    const sortField = input.sort?.field
      ? graphCacheFieldSql(input.sort.field)
      : "COALESCE(last_seen_at, refreshed_at)";
    const sortDirection = input.sort?.direction === "asc" ? "ASC" : "DESC";
    const sql = `
      SELECT raw_json, refreshed_at, COUNT(*) OVER () AS total_count
      FROM graph_resources
      WHERE ${where.join(" AND ")}
      ORDER BY ${sortField} ${sortDirection}, graph_id ASC
      LIMIT ? OFFSET ?`;
    const rows = this.db
      .prepare(sql)
      .all(...args, limit, offset) as unknown as QueryCacheRow[];
    const totalCount = rows[0]?.total_count ?? (offset > 0
      ? (this.db.prepare(`SELECT COUNT(*) AS n FROM graph_resources WHERE ${where.join(" AND ")}`).get(...args) as { n: number }).n
      : 0);
    const hasMore = offset + rows.length < totalCount;
    return {
      resource: input.resource,
      totalCount,
      hasMore,
      nextOffset: hasMore ? offset + rows.length : null,
      returnedRows: rows.length,
      limit,
      rows: rows.map((row) => ({
        row: readJson<unknown>(row.raw_json, {}),
        ...(row.refreshed_at ? { refreshedAt: row.refreshed_at } : {}),
      })),
    };
  }

  /**
   * Exact counts under filters, computed in SQL over every cached row of
   * one resource. `groupBy` fields are each counted separately within the
   * filtered set. `ids` restricts the count to earlier matched rows, so a
   * follow-up narrows the previous result instead of starting over. With
   * `listLimit`, the matching rows are returned too, at most that many.
   */
  countGraphCache(input: {
    tenantId: string;
    resource: GraphCacheResourceKind;
    filters?: GraphCacheQueryPredicate[];
    groupBy?: string[];
    ids?: string[];
    listLimit?: number;
  }): { total: number; groups: Record<string, Record<string, number>>; rows?: unknown[] } {
    const where: string[] = ["tenant_id = ?", "resource = ?"];
    const args: Array<string | number> = [input.tenantId, input.resource];
    for (const predicate of input.filters ?? []) {
      const built = buildGraphCachePredicateSql(predicate);
      where.push(built.sql);
      args.push(...built.args);
    }
    if (input.ids) {
      where.push("graph_id IN (SELECT value FROM json_each(?))");
      args.push(JSON.stringify(input.ids));
    }
    const clause = where.join(" AND ");
    const total = (this.db
      .prepare(`SELECT COUNT(*) AS total FROM graph_resources WHERE ${clause}`)
      .get(...args) as unknown as { total: number } | undefined)?.total ?? 0;
    const groups: Record<string, Record<string, number>> = {};
    for (const field of input.groupBy ?? []) {
      const expression = graphCacheFieldSql(field);
      // JSON booleans read back as 1 and 0; the bucket keeps true and false.
      const bucketSql = expression.startsWith("json_extract(")
        ? `CASE json_type(${expression.slice("json_extract(".length, -1)}) WHEN 'true' THEN 'true' WHEN 'false' THEN 'false' ELSE CAST(${expression} AS TEXT) END`
        : `CAST(${expression} AS TEXT)`;
      const buckets = this.db
        .prepare(`SELECT COALESCE(${bucketSql}, 'not reported') AS bucket, COUNT(*) AS count FROM graph_resources WHERE ${clause} GROUP BY bucket ORDER BY count DESC, bucket ASC`)
        .all(...args) as unknown as Array<{ bucket: string; count: number }>;
      groups[field] = Object.fromEntries(buckets.map((entry) => [entry.bucket, entry.count]));
    }
    if (input.listLimit === undefined) return { total, groups };
    const rows = this.db
      .prepare(`SELECT raw_json FROM graph_resources WHERE ${clause} ORDER BY lower(COALESCE(display_name, graph_id)) ASC, graph_id ASC LIMIT ?`)
      .all(...args, Math.max(0, Math.floor(input.listLimit))) as unknown as ResourceRow[];
    return { total, groups, rows: rows.map((row) => readJson<unknown>(row.raw_json, {})) };
  }

  /**
   * Cached rows whose display name appears in a text as a whole word, ignoring case: the devices a question
   * names, kept in its sample rows whatever filters the question's words set. Names shorter than three
   * characters never match on their own. SQL keeps ASCII names that occur in the text (its lower() folds ASCII
   * only) and every name with other characters; the case-insensitive match is then done here with full Unicode
   * folding, so "Élodie’s iPhone" is found as typed in any case without reading every device name.
   */
  findGraphRowsNamedIn(input: { tenantId: string; resource: GraphCacheResourceKind; text: string; limit: number }): Array<{ id: string; name: string }> {
    const text = foldName(input.text);
    const rows = this.db
      .prepare(`SELECT graph_id, display_name FROM graph_resources
        WHERE tenant_id = ? AND resource = ? AND display_name IS NOT NULL AND length(display_name) BETWEEN 3 AND ?
          AND (instr(lower(?), lower(display_name)) > 0 OR display_name GLOB '*[^ -~]*')`)
      // A name stored decomposed ("E" plus a combining accent) is longer than it reads: the bound is the text's
      // decomposed length.
      .all(input.tenantId, input.resource, [...text.normalize("NFD")].length, input.text) as unknown as Array<{ graph_id: string; display_name: string }>;
    const wordChar = /[\p{L}\p{M}\p{N}-]/u;
    return rows
      .filter((row) => {
        // A name must stand as its own word: "PC-1" is not found inside "PC-12".
        const name = foldName(row.display_name);
        for (let index = text.indexOf(name); index >= 0; index = text.indexOf(name, index + 1)) {
          const before = text[index - 1];
          const after = text[index + name.length];
          if ((!before || !wordChar.test(before)) && (!after || !wordChar.test(after))) return true;
        }
        return false;
      })
      .sort((a, b) => b.display_name.length - a.display_name.length || a.display_name.localeCompare(b.display_name))
      .slice(0, Math.max(1, Math.floor(input.limit)))
      .map((row) => ({ id: row.graph_id, name: row.display_name }));
  }

  /**
   * Cached rows whose display name is exactly this name, ignoring case with full Unicode folding (SQLite's
   * lower() folds ASCII only); more than one means the name is shared. Spacing and punctuation must match.
   */
  findGraphRowsNamed(input: { tenantId: string; resource: GraphCacheResourceKind; name: string; limit: number }): Array<{ id: string; name: string }> {
    const wanted = foldName(input.name);
    const rows = this.db
      .prepare(`SELECT graph_id, display_name FROM graph_resources
        WHERE tenant_id = ? AND resource = ? AND display_name IS NOT NULL AND length(display_name) BETWEEN ? AND ?
        ORDER BY display_name ASC`)
      // The length only narrows the scan; a name stored decomposed is longer than it reads, so the bound has room.
      .all(input.tenantId, input.resource, Math.ceil([...input.name.normalize("NFC")].length / 2), [...input.name.normalize("NFD")].length * 2) as unknown as Array<{ graph_id: string; display_name: string }>;
    return rows
      .filter((row) => foldName(row.display_name) === wanted)
      .slice(0, Math.max(1, Math.floor(input.limit)))
      .map((row) => ({ id: row.graph_id, name: row.display_name }));
  }

  /** The structured result of the last tenant answer in a conversation, for follow-ups. */
  getChatResultContext(conversationId: string): unknown {
    const row = this.db
      .prepare(`SELECT result_json FROM chat_result_context WHERE conversation_id = ?`)
      .get(conversationId) as { result_json: string } | undefined;
    return row ? readJson<unknown>(row.result_json, undefined) : undefined;
  }

  setChatResultContext(conversationId: string, result: unknown, now: string): void {
    this.assertConversationWritable(conversationId, "chat result");
    if (result === undefined) {
      this.db.prepare(`DELETE FROM chat_result_context WHERE conversation_id = ?`).run(conversationId);
      return;
    }
    this.db
      .prepare(`INSERT INTO chat_result_context (conversation_id, result_json, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(conversation_id) DO UPDATE SET result_json = excluded.result_json, updated_at = excluded.updated_at`)
      .run(conversationId, JSON.stringify(result), now);
  }

  readManagedDevicesLastSyncBefore(input: {
    tenantId: string;
    thresholdIso: string;
    limit: number;
    /** Field filters the question names, such as its OS, applied before the limit. */
    filters?: GraphCacheQueryPredicate[];
  }): unknown[] {
    const extra = (input.filters ?? []).map((predicate) => buildGraphCachePredicateSql(predicate));
    const rows = this.db
      .prepare(
        `SELECT raw_json
         FROM graph_resources
         WHERE tenant_id = ?
           AND resource = 'managedDevices'
           AND last_seen_at IS NOT NULL
           AND julianday(last_seen_at) < julianday(?)
           ${extra.map((built) => `AND ${built.sql}`).join(" ")}
         ORDER BY last_seen_at ASC
         LIMIT ?`,
      )
      .all(input.tenantId, input.thresholdIso, ...extra.flatMap((built) => built.args), input.limit) as unknown as ResourceRow[];
    return rows.map((row) => readJson<unknown>(row.raw_json, {}));
  }

  readManagedDeviceRowsForTenant(input: {
    tenantId: string;
    limit?: number;
  }): { row: unknown; refreshedAt?: string }[] {
    const rows = this.db
      .prepare(
        `SELECT raw_json, refreshed_at
         FROM graph_resources
         WHERE tenant_id = ? AND resource = 'managedDevices'
         ORDER BY COALESCE(last_seen_at, refreshed_at) DESC
         LIMIT ?`,
      )
      .all(input.tenantId, input.limit ?? 10_000) as unknown as ResourceRow[];
    return rows.map((row) => ({
      row: readJson<unknown>(row.raw_json, {}),
      ...(row.refreshed_at ? { refreshedAt: row.refreshed_at } : {}),
    }));
  }

  listTenantGroups(): TenantGroup[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, tenant_ids_json, created_at, updated_at
         FROM tenant_groups
         ORDER BY name COLLATE NOCASE ASC`,
      )
      .all() as unknown as TenantGroupRow[];
    return rows.map(readTenantGroup);
  }

  saveTenantGroup(input: {
    id: string;
    name: string;
    tenantIds: string[];
    now: string;
  }): TenantGroup {
    const existing = this.db
      .prepare(
        `SELECT id, name, tenant_ids_json, created_at, updated_at
         FROM tenant_groups
         WHERE id = ?`,
      )
      .get(input.id) as unknown as TenantGroupRow | undefined;
    const createdAt = existing?.created_at ?? input.now;
    this.db
      .prepare(
        `INSERT INTO tenant_groups (id, name, tenant_ids_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           tenant_ids_json = excluded.tenant_ids_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        input.id,
        input.name,
        JSON.stringify([...new Set(input.tenantIds)]),
        createdAt,
        input.now,
      );
    return {
      id: input.id,
      name: input.name,
      tenantIds: [...new Set(input.tenantIds)],
      createdAt,
      updatedAt: input.now,
    };
  }

  deleteTenantGroup(id: string): void {
    const result = this.db.prepare(`DELETE FROM tenant_groups WHERE id = ?`).run(id);
    if (result.changes === 0) {
      throw new Error(`Tenant group not found: ${id}`);
    }
  }

  listSavedMultiTenantQueries(): SavedMultiTenantQuery[] {
    this.ensureDefaultSavedQueries(new Date().toISOString());
    const rows = this.db
      .prepare(
        `SELECT id, title, prompt, resource_hints_json, default_scope_json,
                sort_order, created_at, updated_at
         FROM saved_multi_tenant_queries
         ORDER BY sort_order ASC, title COLLATE NOCASE ASC`,
      )
      .all() as unknown as SavedQueryRow[];
    return rows.map(readSavedQuery);
  }

  upsertMultiTenantJob(job: MultiTenantChatJob): MultiTenantChatJob {
    for (const tenantId of job.resolvedTenantIds) this.assertTenantWritable(tenantId, "multi-tenant job");
    this.db
      .prepare(
        `INSERT INTO multi_tenant_jobs (
          id, conversation_id, prompt, saved_query_id, tenant_scope_json,
          resolved_tenant_ids_json, provider_id, provider_name, provider_is_local,
          model, status, preflight_json, progress_json, summary_json,
          comparisons_json, device_rows_json, assistant_text, export_dossier_markdown,
          error, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          conversation_id = excluded.conversation_id,
          status = excluded.status,
          progress_json = excluded.progress_json,
          summary_json = excluded.summary_json,
          comparisons_json = excluded.comparisons_json,
          device_rows_json = excluded.device_rows_json,
          assistant_text = excluded.assistant_text,
          export_dossier_markdown = excluded.export_dossier_markdown,
          error = excluded.error,
          updated_at = excluded.updated_at`,
      )
      .run(
        job.id,
        job.conversationId ?? null,
        job.prompt,
        job.savedQueryId ?? null,
        JSON.stringify(job.tenantScope),
        JSON.stringify(job.resolvedTenantIds),
        job.providerId,
        job.providerName,
        job.providerIsLocal ? 1 : 0,
        job.model ?? null,
        job.status,
        JSON.stringify(job.preflight),
        JSON.stringify(job.progress),
        JSON.stringify(job.summary),
        JSON.stringify(job.comparisons),
        JSON.stringify(job.deviceRows),
        job.assistantText,
        job.exportDossierMarkdown,
        job.error ?? null,
        job.createdAt,
        job.updatedAt,
      );
    return job;
  }

  listMultiTenantJobs(): MultiTenantChatJob[] {
    const rows = this.db
      .prepare(
        `SELECT id, conversation_id, prompt, saved_query_id, tenant_scope_json,
                resolved_tenant_ids_json, provider_id, provider_name, provider_is_local,
                model, status, preflight_json, progress_json, summary_json,
                comparisons_json, device_rows_json, assistant_text,
                export_dossier_markdown, error, created_at, updated_at
         FROM multi_tenant_jobs
         ORDER BY updated_at DESC`,
      )
      .all() as unknown as MultiTenantJobRow[];
    return rows.map(readMultiTenantJob);
  }

  getMultiTenantJob(id: string): MultiTenantChatJob | undefined {
    const row = this.db
      .prepare(
        `SELECT id, conversation_id, prompt, saved_query_id, tenant_scope_json,
                resolved_tenant_ids_json, provider_id, provider_name, provider_is_local,
                model, status, preflight_json, progress_json, summary_json,
                comparisons_json, device_rows_json, assistant_text,
                export_dossier_markdown, error, created_at, updated_at
         FROM multi_tenant_jobs
         WHERE id = ?`,
      )
      .get(id) as unknown as MultiTenantJobRow | undefined;
    return row ? readMultiTenantJob(row) : undefined;
  }

  upsertMultiTenantAgentBatch(batch: MultiTenantAgentBatch): MultiTenantAgentBatch {
    for (const tenantId of batch.resolvedTenantIds) this.assertTenantWritable(tenantId, "multi-tenant agent batch");
    this.db
      .prepare(
        `INSERT INTO multi_tenant_agent_batches (
          id, agent_slug, agent_name, agent_mode, tenant_scope_json,
          resolved_tenant_ids_json, status, run_ids_json, preflight_json,
          error, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          run_ids_json = excluded.run_ids_json,
          preflight_json = excluded.preflight_json,
          error = excluded.error,
          updated_at = excluded.updated_at`,
      )
      .run(
        batch.id,
        batch.agentSlug,
        batch.agentName,
        batch.agentMode,
        JSON.stringify(batch.tenantScope),
        JSON.stringify(batch.resolvedTenantIds),
        batch.status,
        JSON.stringify(batch.runIds),
        JSON.stringify(batch.preflight),
        batch.error ?? null,
        batch.createdAt,
        batch.updatedAt,
      );
    return batch;
  }

  listMultiTenantAgentBatches(): MultiTenantAgentBatch[] {
    const rows = this.db
      .prepare(
        `SELECT id, agent_slug, agent_name, agent_mode, tenant_scope_json,
                resolved_tenant_ids_json, status, run_ids_json, preflight_json,
                error, created_at, updated_at
         FROM multi_tenant_agent_batches
         ORDER BY updated_at DESC`,
      )
      .all() as unknown as MultiTenantAgentBatchRow[];
    return rows.map(readMultiTenantAgentBatch);
  }

  getMultiTenantAgentBatch(id: string): MultiTenantAgentBatch | undefined {
    const row = this.db
      .prepare(
        `SELECT id, agent_slug, agent_name, agent_mode, tenant_scope_json,
                resolved_tenant_ids_json, status, run_ids_json, preflight_json,
                error, created_at, updated_at
         FROM multi_tenant_agent_batches
         WHERE id = ?`,
      )
      .get(id) as unknown as MultiTenantAgentBatchRow | undefined;
    return row ? readMultiTenantAgentBatch(row) : undefined;
  }

  listWorkspaces(tenantNames: Map<string, string>, tenantId?: string): WorkspaceSummary[] {
    const rows = this.db
      .prepare(
        `SELECT id, tenant_id, title, status, instructions, created_at, updated_at
         FROM workspaces
         WHERE status != 'archived'
           ${tenantId ? "AND tenant_id = ?" : ""}
         ORDER BY updated_at DESC`,
      )
      .all(...(tenantId ? [tenantId] : [])) as unknown as WorkspaceRow[];
    return rows.map((row) => this.readWorkspaceSummary(row, tenantNames));
  }

  getWorkspace(id: string, tenantNames: Map<string, string>): WorkspaceDetail | undefined {
    const row = this.getWorkspaceRow(id);
    if (!row) return undefined;
    return {
      ...this.readWorkspaceSummary(row, tenantNames),
      ...(row.instructions ? { instructions: row.instructions } : {}),
      evidence: this.listWorkspaceEvidence(id),
      notes: this.listWorkspaceNotes(id),
      links: this.listWorkspaceLinks(id),
    };
  }

  listWorkspaceReferencedRunIds(): string[] {
    const ids = new Set<string>();
    const linkRows = this.db
      .prepare(
        `SELECT ref_id
         FROM workspace_links
         WHERE type = 'run'`,
      )
      .all() as unknown as Array<{ ref_id: string }>;
    for (const row of linkRows) {
      if (row.ref_id) ids.add(row.ref_id);
    }

    const evidenceRows = this.db
      .prepare(
        `SELECT source_ref_json
         FROM workspace_evidence
         WHERE source_type = 'run-result'
           AND source_ref_json IS NOT NULL`,
      )
      .all() as unknown as Array<{ source_ref_json: string }>;
    for (const row of evidenceRows) {
      const sourceRef = readJson<Record<string, unknown> | undefined>(
        row.source_ref_json,
        undefined,
      );
      const runId = sourceRef?.runId;
      if (typeof runId === "string" && runId.trim()) {
        ids.add(runId);
      }
    }

    return [...ids];
  }

  createWorkspace(input: {
    id: string;
    tenantId: string;
    tenantName?: string;
    title: string;
    instructions?: string;
    now: string;
    conversationId?: string;
  }): WorkspaceDetail {
    this.assertTenantWritable(input.tenantId, "workspace");
    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `INSERT INTO workspaces (
            id, tenant_id, title, status, instructions, created_at, updated_at
          )
          VALUES (?, ?, ?, 'active', ?, ?, ?)`,
        )
        .run(
          input.id,
          input.tenantId,
          input.title,
          input.instructions ?? null,
          input.now,
          input.now,
        );
      if (input.conversationId) {
        this.linkWorkspaceConversation({
          id: `wlink_${input.id}`,
          workspaceId: input.id,
          tenantId: input.tenantId,
          conversationId: input.conversationId,
          title: input.title,
          now: input.now,
        });
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    const tenantNames = new Map([[input.tenantId, input.tenantName ?? ""]]);
    const workspace = this.getWorkspace(input.id, tenantNames);
    if (!workspace) throw new Error(`Workspace was not created: ${input.id}`);
    return workspace;
  }

  updateWorkspace(input: {
    id: string;
    title?: string;
    instructions?: string;
    status?: WorkspaceStatus;
    now: string;
    tenantNames: Map<string, string>;
  }): WorkspaceDetail {
    const row = this.getWorkspaceRow(input.id);
    if (!row) throw new Error(`Workspace not found: ${input.id}`);
    const nextTitle = input.title ?? row.title;
    const nextInstructions =
      input.instructions !== undefined ? input.instructions : row.instructions;
    const nextStatus = input.status ?? row.status;
    this.db
      .prepare(
        `UPDATE workspaces
         SET title = ?, instructions = ?, status = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(nextTitle, nextInstructions ?? null, nextStatus, input.now, input.id);
    const workspace = this.getWorkspace(input.id, input.tenantNames);
    if (!workspace) throw new Error(`Workspace not found: ${input.id}`);
    return workspace;
  }

  archiveWorkspace(id: string, now: string, tenantNames: Map<string, string>): WorkspaceSummary {
    const detail = this.updateWorkspace({
      id,
      status: "archived",
      now,
      tenantNames,
    });
    return detail;
  }

  deleteWorkspace(id: string): void {
    const result = this.db.prepare(`DELETE FROM workspaces WHERE id = ?`).run(id);
    if (result.changes === 0) {
      throw new Error(`Workspace not found: ${id}`);
    }
  }

  addWorkspaceNote(input: {
    id: string;
    workspaceId: string;
    content: string;
    now: string;
  }): WorkspaceNote {
    this.assertTenantWritable(this.requireWorkspaceRow(input.workspaceId).tenant_id, "workspace note");
    const workspace = this.requireWorkspaceRow(input.workspaceId);
    this.db
      .prepare(
        `INSERT INTO workspace_notes (
          id, workspace_id, tenant_id, content, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(input.id, input.workspaceId, workspace.tenant_id, input.content, input.now, input.now);
    return {
      id: input.id,
      workspaceId: input.workspaceId,
      tenantId: workspace.tenant_id,
      content: input.content,
      createdAt: input.now,
      updatedAt: input.now,
    };
  }

  updateWorkspaceNote(id: string, content: string, now: string): WorkspaceNote {
    const result = this.db
      .prepare(
        `UPDATE workspace_notes
         SET content = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(content, now, id);
    if (result.changes === 0) throw new Error(`Workspace note not found: ${id}`);
    const row = this.db
      .prepare(
        `SELECT id, workspace_id, tenant_id, content, created_at, updated_at
         FROM workspace_notes
         WHERE id = ?`,
      )
      .get(id) as unknown as WorkspaceNoteRow | undefined;
    if (!row) throw new Error(`Workspace note not found: ${id}`);
    return readWorkspaceNote(row);
  }

  pinWorkspaceEvidence(input: Omit<WorkspaceEvidence, "createdAt"> & { now: string }): WorkspaceEvidence {
    this.assertTenantWritable(input.tenantId, "workspace evidence");
    const workspace = this.requireWorkspaceRow(input.workspaceId);
    if (workspace.tenant_id !== input.tenantId) {
      throw new Error("Workspace evidence tenant does not match the workspace tenant.");
    }
    this.db
      .prepare(
        `INSERT INTO workspace_evidence (
          id, workspace_id, tenant_id, title, source_type, source_ref_json,
          content_json, freshness_json, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.workspaceId,
        input.tenantId,
        input.title,
        input.sourceType,
        input.sourceRef ? JSON.stringify(input.sourceRef) : null,
        JSON.stringify(input.content),
        input.freshness ? JSON.stringify(input.freshness) : null,
        input.now,
      );
    this.touchWorkspace(input.workspaceId, input.now);
    return {
      id: input.id,
      workspaceId: input.workspaceId,
      tenantId: input.tenantId,
      title: input.title,
      sourceType: input.sourceType,
      ...(input.sourceRef ? { sourceRef: input.sourceRef } : {}),
      content: input.content,
      ...(input.freshness ? { freshness: input.freshness } : {}),
      createdAt: input.now,
    };
  }

  linkWorkspaceConversation(input: {
    id: string;
    workspaceId: string;
    tenantId: string;
    conversationId: string;
    title?: string;
    now: string;
  }): WorkspaceLink {
    this.assertTenantWritable(input.tenantId, "workspace link");
    // Both Link conversation and Move to workspace pass through here. For a
    // new workspace a refusal rolls back the insert in the same transaction.
    const conversation = this.getConversation(input.conversationId);
    if (!conversation) throw new Error(`Conversation not found: ${input.conversationId}`);
    if (conversation.scopeKind === "multi-tenant") {
      throw new Error("Multi-tenant conversations cannot be linked directly to one workspace. Split the result into tenant-specific evidence instead.");
    }
    if (conversation.tenantId && conversation.tenantId !== input.tenantId) {
      throw new Error("Conversation tenant does not match the workspace tenant.");
    }
    if (!conversation.tenantId) this.assertUnassignedHistory(conversation);
    return this.insertWorkspaceLink({
      id: input.id,
      workspaceId: input.workspaceId,
      tenantId: input.tenantId,
      type: "conversation",
      refId: input.conversationId,
      title: input.title ?? conversation.title,
      now: input.now,
    });
  }

  linkWorkspaceRun(input: {
    id: string;
    workspaceId: string;
    tenantId: string;
    runId: string;
    title: string;
    now: string;
  }): WorkspaceLink {
    this.assertTenantWritable(input.tenantId, "workspace link");
    return this.insertWorkspaceLink({
      id: input.id,
      workspaceId: input.workspaceId,
      tenantId: input.tenantId,
      type: "run",
      refId: input.runId,
      title: input.title,
      now: input.now,
    });
  }

  importMultiTenantResultToWorkspaces(input: {
    job: MultiTenantChatJob;
    tenantNames: Map<string, string>;
    mappings: { tenantId: string; workspaceId?: string; title?: string }[];
    createWorkspaceId: () => string;
    createEvidenceId: () => string;
    now: string;
  }): ImportMultiTenantResultToWorkspacesResult {
    for (const mapping of input.mappings) this.assertTenantWritable(mapping.tenantId, "workspace import");
    const workspaces: WorkspaceSummary[] = [];
    const evidence: WorkspaceEvidence[] = [];
    this.db.exec("BEGIN");
    try {
      for (const mapping of input.mappings) {
        const tenantRows = input.job.deviceRows.filter(
          (row) => row.tenantId === mapping.tenantId,
        );
        const comparison = input.job.comparisons.find(
          (row) => row.tenantId === mapping.tenantId,
        );
        if (!comparison && tenantRows.length === 0) continue;
        let workspaceId = mapping.workspaceId;
        if (!workspaceId) {
          workspaceId = input.createWorkspaceId();
          const title =
            mapping.title ??
            `${input.tenantNames.get(mapping.tenantId) ?? "Tenant"} · ${input.job.prompt.slice(0, 64)}`;
          this.db
            .prepare(
              `INSERT INTO workspaces (
                id, tenant_id, title, status, instructions, created_at, updated_at
              )
              VALUES (?, ?, ?, 'active', NULL, ?, ?)`,
            )
            .run(workspaceId, mapping.tenantId, title, input.now, input.now);
        }
        const title = `Multi-tenant chat · ${input.job.prompt.slice(0, 80)}`;
        const pinned = this.pinWorkspaceEvidence({
          id: input.createEvidenceId(),
          workspaceId,
          tenantId: mapping.tenantId,
          title,
          sourceType: "multi-tenant-chat-result",
          sourceRef: { jobId: input.job.id, prompt: input.job.prompt },
          content: {
            comparison,
            rows: tenantRows,
          },
          freshness: {
            resource: "managedDevices",
            refreshedAt: comparison?.lastRefresh,
            rowCount: tenantRows.length,
            cacheStatus: comparison?.status === "stale" ? "stale" : "cache",
          },
          now: input.now,
        });
        evidence.push(pinned);
        const row = this.requireWorkspaceRow(workspaceId);
        workspaces.push(this.readWorkspaceSummary(row, input.tenantNames));
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return { workspaces, evidence };
  }

  exportWorkspaceDossier(id: string, tenantNames: Map<string, string>): string {
    const workspace = this.getWorkspace(id, tenantNames);
    if (!workspace) throw new Error(`Workspace not found: ${id}`);
    return buildWorkspaceDossier(workspace);
  }

  getSelfTrainingSettings(): SelfTrainingSettings {
    const row = this.db
      .prepare(`SELECT value, updated_at FROM app_settings WHERE key = 'selfTrainingEnabled'`)
      .get() as SettingRow | undefined;
    if (!row) return { enabled: false };
    return { enabled: row.value === "true", updatedAt: row.updated_at };
  }

  getChatInvestigationSettings(): ChatInvestigationSettings {
    const row = this.db
      .prepare(`SELECT value, updated_at FROM app_settings WHERE key = 'chatInvestigationMode'`)
      .get() as SettingRow | undefined;
    const mode = isChatInvestigationMode(row?.value) ? row.value : "auto";
    return {
      mode,
      ...(row?.updated_at ? { updatedAt: row.updated_at } : {}),
    };
  }

  getGraphCacheRefreshSchedule(
    tenantId: string,
    now: string = new Date().toISOString(),
  ): GraphCacheRefreshScheduleSettings {
    const row = this.db
      .prepare(`SELECT value, updated_at FROM app_settings WHERE key = ?`)
      .get(graphCacheScheduleKey(tenantId)) as SettingRow | undefined;
    const parsed = row
      ? readJson<Partial<GraphCacheRefreshScheduleSettings>>(row.value, {})
      : {};
    const intervalMinutes = normalizeScheduleInterval(parsed.intervalMinutes);
    const lastRunAt = typeof parsed.lastRunAt === "string" ? parsed.lastRunAt : undefined;
    const nextRunAt = parsed.enabled
      ? nextRefreshDueAt(lastRunAt ?? row?.updated_at ?? now, intervalMinutes)
      : undefined;
    return {
      enabled: parsed.enabled === true,
      intervalMinutes,
      updatedAt: row?.updated_at,
      ...(lastRunAt ? { lastRunAt } : {}),
      ...(typeof parsed.lastSuccessAt === "string"
        ? { lastSuccessAt: parsed.lastSuccessAt }
        : {}),
      ...(typeof parsed.lastError === "string" && parsed.lastError
        ? { lastError: parsed.lastError }
        : {}),
      ...(nextRunAt ? { nextRunAt } : {}),
    };
  }

  setGraphCacheRefreshSchedule(input: {
    tenantId: string;
    enabled: boolean;
    intervalMinutes: number;
    now: string;
  }): GraphCacheRefreshScheduleSettings {
    this.assertTenantWritable(input.tenantId, "cache refresh schedule");
    const previous = this.getGraphCacheRefreshSchedule(input.tenantId, input.now);
    const intervalMinutes = normalizeScheduleInterval(input.intervalMinutes);
    const next: GraphCacheRefreshScheduleSettings = {
      enabled: input.enabled,
      intervalMinutes,
      updatedAt: input.now,
      ...(previous.lastRunAt ? { lastRunAt: previous.lastRunAt } : {}),
      ...(previous.lastSuccessAt ? { lastSuccessAt: previous.lastSuccessAt } : {}),
      ...(previous.lastError ? { lastError: previous.lastError } : {}),
      ...(input.enabled
        ? { nextRunAt: nextRefreshDueAt(previous.lastRunAt ?? input.now, intervalMinutes) }
        : {}),
    };
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value = excluded.value,
           updated_at = excluded.updated_at`,
      )
      .run(graphCacheScheduleKey(input.tenantId), JSON.stringify(next), input.now);
    return next;
  }

  markGraphCacheRefreshScheduleRun(input: {
    tenantId: string;
    startedAt: string;
    success: boolean;
    error?: string;
  }): GraphCacheRefreshScheduleSettings {
    this.assertTenantWritable(input.tenantId, "cache refresh schedule");
    const previous = this.getGraphCacheRefreshSchedule(input.tenantId, input.startedAt);
    const next: GraphCacheRefreshScheduleSettings = {
      enabled: previous.enabled,
      intervalMinutes: previous.intervalMinutes,
      updatedAt: input.startedAt,
      lastRunAt: input.startedAt,
      ...(input.success ? { lastSuccessAt: input.startedAt } : {}),
      ...(input.success
        ? {}
        : { lastError: input.error ?? "Scheduled Graph cache refresh failed." }),
      ...(previous.enabled
        ? { nextRunAt: nextRefreshDueAt(input.startedAt, previous.intervalMinutes) }
        : {}),
    };
    if (!input.success && previous.lastSuccessAt) {
      next.lastSuccessAt = previous.lastSuccessAt;
    }
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value = excluded.value,
           updated_at = excluded.updated_at`,
      )
      .run(graphCacheScheduleKey(input.tenantId), JSON.stringify(next), input.startedAt);
    return next;
  }

  isGraphCacheRefreshDue(tenantId: string, nowMs: number = Date.now()): boolean {
    const schedule = this.getGraphCacheRefreshSchedule(
      tenantId,
      new Date(nowMs).toISOString(),
    );
    if (!schedule.enabled) return false;
    const anchor = schedule.lastRunAt ?? schedule.updatedAt;
    if (!anchor) return true;
    const anchorMs = new Date(anchor).getTime();
    if (!Number.isFinite(anchorMs)) return true;
    return nowMs >= anchorMs + schedule.intervalMinutes * 60 * 1000;
  }

  setSelfTrainingEnabled(enabled: boolean, now: string): SelfTrainingSettings {
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('selfTrainingEnabled', ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value = excluded.value,
           updated_at = excluded.updated_at`,
      )
      .run(enabled ? "true" : "false", now);
    return { enabled, updatedAt: now };
  }

  setChatInvestigationMode(
    mode: ChatInvestigationMode,
    now: string,
  ): ChatInvestigationSettings {
    if (!isChatInvestigationMode(mode)) {
      throw new Error(`Unknown chat investigation mode: ${mode}`);
    }
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('chatInvestigationMode', ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value = excluded.value,
           updated_at = excluded.updated_at`,
      )
      .run(mode, now);
    return { mode, updatedAt: now };
  }

  recordLearningEvent(input: {
    id: string;
    tenantId: string;
    agentSlug?: string;
    eventType: string;
    source: string;
    payload: unknown;
    createdAt: string;
  }): void {
    this.assertTenantWritable(input.tenantId, "learning event");
    this.db
      .prepare(
        `INSERT INTO learning_events (
          id, tenant_id, agent_slug, event_type, source, payload_json, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.tenantId,
        input.agentSlug ?? null,
        input.eventType,
        input.source,
        JSON.stringify(input.payload),
        input.createdAt,
      );
  }

  recordHostedProviderConsentAuditEvent(input: HostedProviderConsentAuditRecord): void {
    this.assertTenantWritable(input.tenantId, "consent audit");
    this.db
      .prepare(
        `INSERT OR REPLACE INTO audit_events (
          id, type, tenant_id, source, payload_json, created_at
        )
        VALUES (?, 'hosted-provider.consent', ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.tenantId,
        input.source,
        JSON.stringify(input.payload),
        input.createdAt,
      );
  }

  listHostedProviderConsentAuditEvents(): HostedProviderConsentAuditRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, tenant_id, source, payload_json, created_at
         FROM audit_events
         WHERE type = 'hosted-provider.consent'
         ORDER BY created_at ASC, id ASC`,
      )
      .all() as Array<{
        id: string;
        tenant_id: string | null;
        source: string;
        payload_json: string;
        created_at: string;
      }>;
    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenant_id,
      source: row.source,
      payload: readJson<Record<string, unknown>>(row.payload_json, {}),
      createdAt: row.created_at,
    }));
  }

  createSelfTrainingSuggestion(input: SelfTrainingSuggestion): SelfTrainingSuggestion {
    this.assertTenantWritable(input.tenantId, "self-training suggestion");
    this.db
      .prepare(
        `INSERT OR IGNORE INTO self_training_suggestions (
          id, tenant_id, agent_slug, status, text, reason, source, created_at, decided_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.tenantId,
        input.agentSlug,
        input.status,
        input.text,
        input.reason,
        input.source,
        input.createdAt,
        input.decidedAt ?? null,
      );
    return input;
  }

  listSelfTrainingSuggestions(
    status?: SelfTrainingSuggestionStatus,
    tenantId?: string,
  ): SelfTrainingSuggestion[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM self_training_suggestions
         WHERE (? IS NULL OR status = ?) AND (? IS NULL OR tenant_id = ?)
         ORDER BY created_at DESC`,
      )
      .all(status ?? null, status ?? null, tenantId ?? null, tenantId ?? null);
    return (rows as unknown as SuggestionRow[]).map(readSuggestion);
  }

  decideSelfTrainingSuggestion(
    id: string,
    status: "accepted" | "rejected",
    now: string,
    tenantId: string,
  ): SelfTrainingSuggestion {
    this.assertTenantWritable(tenantId, "self-training suggestion");
    const row = this.db
      .prepare(
        `UPDATE self_training_suggestions
         SET status = ?, decided_at = ?
         WHERE id = ? AND tenant_id = ? AND status = 'pending'
         RETURNING *`,
      )
      .get(status, now, id, tenantId) as unknown as SuggestionRow | undefined;
    if (!row) {
      throw new Error("This suggestion is no longer pending in the active organization. Reopen Chat settings.");
    }
    return readSuggestion(row);
  }

  resetAcceptedSelfTrainingSuggestions(input: {
    tenantId: string;
    agentSlug: string;
    suggestionId?: string;
    now: string;
  }): SelfTrainingSuggestion[] {
    this.assertTenantWritable(input.tenantId, "self-training suggestion");
    const rows = this.db
      .prepare(
        `UPDATE self_training_suggestions
         SET status = 'reset', decided_at = ?
         WHERE tenant_id = ? AND agent_slug = ? AND status = 'accepted'
           AND (? IS NULL OR id = ?)
         RETURNING *`,
      )
      .all(input.now, input.tenantId, input.agentSlug, input.suggestionId ?? null, input.suggestionId ?? null) as unknown as SuggestionRow[];
    if (input.suggestionId !== undefined && !rows.length) {
      throw new Error("This instruction is no longer approved in the active organization. Reopen Chat settings.");
    }
    return rows.map(readSuggestion);
  }

  listAcceptedSelfTrainingSuggestions(input: {
    tenantId: string;
    agentSlug: string;
  }): SelfTrainingSuggestion[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM self_training_suggestions
         WHERE tenant_id = ? AND agent_slug = ? AND status = 'accepted'
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all(input.tenantId, input.agentSlug) as unknown as SuggestionRow[];
    return rows.map(readSuggestion);
  }

  /** A run may have prepared its prompt before an instruction was withdrawn.
   * Check every included id and update the dispatch times in one statement. */
  recordSelfTrainingDispatch(tenantId: string, agentSlug: string, ids: string[], now: string): void {
    this.assertTenantWritable(tenantId, "self-training suggestion");
    const { changes } = this.db.prepare(
      `WITH included AS MATERIALIZED (
         SELECT id FROM self_training_suggestions
         WHERE tenant_id = ? AND agent_slug = ? AND status = 'accepted'
           AND id IN (SELECT value FROM json_each(?))
       )
       UPDATE self_training_suggestions SET last_included_at = ?
       WHERE id IN (SELECT id FROM included) AND (SELECT COUNT(*) FROM included) = ?`,
    ).run(tenantId, agentSlug, JSON.stringify(ids), now, ids.length);
    if (changes !== ids.length) {
      throw new Error("Approved instructions changed. Run the agent again to use the current instructions.");
    }
  }

  private readLatestDriftVersions(
    tenantId: string,
    resource: GraphCacheResourceKind,
  ): Map<string, DriftObjectVersionRow> {
    const rows = this.db
      .prepare(
        `SELECT v.tenant_id, v.resource, v.graph_id, v.version, v.content_hash,
                v.raw_json, v.display_name, v.first_seen_snapshot_id,
                v.first_seen_at, v.removed_snapshot_id, v.removed_at
         FROM drift_object_versions v
         INNER JOIN (
           SELECT graph_id, MAX(version) AS version
           FROM drift_object_versions
           WHERE tenant_id = ? AND resource = ?
           GROUP BY graph_id
         ) latest
           ON latest.graph_id = v.graph_id
          AND latest.version = v.version
         WHERE v.tenant_id = ? AND v.resource = ?`,
      )
      .all(tenantId, resource, tenantId, resource) as unknown as DriftObjectVersionRow[];
    return new Map(rows.map((row) => [row.graph_id, row]));
  }

  private getDriftObjectVersionRow(
    tenantId: string,
    resource: GraphCacheResourceKind,
    graphId: string,
    version: number,
  ): DriftObjectVersionRow | undefined {
    return this.db
      .prepare(
        `SELECT tenant_id, resource, graph_id, version, content_hash, raw_json,
                display_name, first_seen_snapshot_id, first_seen_at,
                removed_snapshot_id, removed_at
         FROM drift_object_versions
         WHERE tenant_id = ? AND resource = ? AND graph_id = ? AND version = ?`,
      )
      .get(tenantId, resource, graphId, version) as unknown as
      | DriftObjectVersionRow
      | undefined;
  }

  private insertDriftSnapshot(snapshot: DriftSnapshotRecord): void {
    this.db
      .prepare(
        `INSERT INTO drift_snapshots (
          id, tenant_id, resource, captured_at, row_count,
          changes_added, changes_removed, changes_modified
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        snapshot.id,
        snapshot.tenantId,
        snapshot.resource,
        snapshot.capturedAt,
        snapshot.rowCount,
        snapshot.changesAdded,
        snapshot.changesRemoved,
        snapshot.changesModified,
      );
  }

  private insertDriftObjectVersion(
    version: Omit<
      DriftObjectVersionRecord,
      "displayName" | "removedSnapshotId" | "removedAt"
    > & {
      displayName: string | null;
      removedSnapshotId?: string;
      removedAt?: string;
    },
  ): void {
    this.db
      .prepare(
        `INSERT INTO drift_object_versions (
          tenant_id, resource, graph_id, version, content_hash, raw_json,
          display_name, first_seen_snapshot_id, first_seen_at,
          removed_snapshot_id, removed_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        version.tenantId,
        version.resource,
        version.graphId,
        version.version,
        version.contentHash,
        version.rawJson,
        version.displayName,
        version.firstSeenSnapshotId,
        version.firstSeenAt,
        version.removedSnapshotId ?? null,
        version.removedAt ?? null,
      );
  }

  private countRows(
    tableName: string,
    where?: string,
    args: (string | number)[] = [],
  ): number {
    const sql = `SELECT COUNT(*) AS count FROM ${tableName}${where ? ` WHERE ${where}` : ""}`;
    const row = this.db.prepare(sql).get(...args) as { count?: number } | undefined;
    return typeof row?.count === "number" ? row.count : 0;
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS gateway_redaction_maps (
        tenant_id TEXT NOT NULL,
        client_id TEXT NOT NULL,
        entries_json TEXT NOT NULL,
        PRIMARY KEY (tenant_id, client_id)
      );

      CREATE TABLE IF NOT EXISTS chat_redaction_maps (
        conversation_id TEXT PRIMARY KEY REFERENCES chat_conversations(id) ON DELETE CASCADE,
        entries_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chat_conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        tenant_id TEXT,
        scope_kind TEXT,
        scope_json TEXT,
        multi_tenant_job_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        pinned_at TEXT
      );

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        status TEXT NOT NULL,
        provider_id TEXT,
        model TEXT,
        engine_notice TEXT,
        sources_json TEXT,
        agent_suggestions_json TEXT,
        error TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chat_tool_calls (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
        message_id TEXT,
        type TEXT NOT NULL,
        status TEXT NOT NULL,
        input_json TEXT,
        output_json TEXT,
        error TEXT,
        created_at TEXT NOT NULL,
        completed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS chat_tenant_values (
        conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
        value TEXT NOT NULL,
        PRIMARY KEY (conversation_id, value)
      );

      CREATE TABLE IF NOT EXISTS chat_result_context (
        conversation_id TEXT PRIMARY KEY REFERENCES chat_conversations(id) ON DELETE CASCADE,
        result_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS graph_resources (
        tenant_id TEXT NOT NULL,
        resource TEXT NOT NULL,
        graph_id TEXT NOT NULL,
        snapshot_id TEXT NOT NULL,
        raw_json TEXT NOT NULL,
        search_text TEXT NOT NULL,
        display_name TEXT,
        user_principal_name TEXT,
        operating_system TEXT,
        compliance_state TEXT,
        last_seen_at TEXT,
        refreshed_at TEXT NOT NULL,
        PRIMARY KEY (tenant_id, resource, graph_id)
      );

      CREATE INDEX IF NOT EXISTS idx_graph_resources_lookup
        ON graph_resources (tenant_id, resource, refreshed_at);
      CREATE INDEX IF NOT EXISTS idx_graph_resources_search
        ON graph_resources (tenant_id, resource, search_text);

      CREATE TABLE IF NOT EXISTS graph_cache_status (
        tenant_id TEXT NOT NULL,
        resource TEXT NOT NULL,
        label TEXT NOT NULL,
        row_count INTEGER NOT NULL,
        page_count INTEGER NOT NULL DEFAULT 0,
        page_limit_reached INTEGER NOT NULL DEFAULT 0,
        refreshed_at TEXT,
        scope_set_json TEXT NOT NULL,
        last_error TEXT,
        PRIMARY KEY (tenant_id, resource)
      );

      CREATE TABLE IF NOT EXISTS drift_snapshots (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        resource TEXT NOT NULL,
        captured_at TEXT NOT NULL,
        row_count INTEGER NOT NULL,
        changes_added INTEGER NOT NULL,
        changes_removed INTEGER NOT NULL,
        changes_modified INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_drift_snapshots_lookup
        ON drift_snapshots (tenant_id, resource, captured_at);

      CREATE TABLE IF NOT EXISTS drift_object_versions (
        tenant_id TEXT NOT NULL,
        resource TEXT NOT NULL,
        graph_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        content_hash TEXT NOT NULL,
        raw_json TEXT NOT NULL,
        display_name TEXT,
        first_seen_snapshot_id TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        removed_snapshot_id TEXT,
        removed_at TEXT,
        PRIMARY KEY (tenant_id, resource, graph_id, version)
      );

      CREATE INDEX IF NOT EXISTS idx_drift_versions_lookup
        ON drift_object_versions (tenant_id, resource, first_seen_at);

      CREATE TABLE IF NOT EXISTS drift_baselines (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        retired_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_drift_baselines_tenant
        ON drift_baselines (tenant_id, status);

      CREATE TABLE IF NOT EXISTS drift_baseline_pins (
        baseline_id TEXT NOT NULL,
        tenant_id TEXT NOT NULL,
        resource TEXT NOT NULL,
        graph_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        content_hash TEXT NOT NULL,
        PRIMARY KEY (baseline_id, resource, graph_id)
      );

      CREATE INDEX IF NOT EXISTS idx_drift_baseline_pins_tenant
        ON drift_baseline_pins (tenant_id, resource);

      CREATE TABLE IF NOT EXISTS learning_events (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        agent_slug TEXT,
        event_type TEXT NOT NULL,
        source TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_events (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        tenant_id TEXT,
        source TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_audit_events_created
        ON audit_events (created_at ASC, id ASC);

      CREATE TABLE IF NOT EXISTS self_training_suggestions (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        agent_slug TEXT NOT NULL,
        status TEXT NOT NULL,
        text TEXT NOT NULL,
        reason TEXT NOT NULL,
        source TEXT NOT NULL,
        created_at TEXT NOT NULL,
        decided_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_self_training_suggestions_status
        ON self_training_suggestions (status, tenant_id, agent_slug);

      CREATE TABLE IF NOT EXISTS tenant_groups (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        tenant_ids_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS saved_multi_tenant_queries (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        prompt TEXT NOT NULL,
        resource_hints_json TEXT NOT NULL,
        default_scope_json TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS multi_tenant_jobs (
        id TEXT PRIMARY KEY,
        conversation_id TEXT,
        prompt TEXT NOT NULL,
        saved_query_id TEXT,
        tenant_scope_json TEXT NOT NULL,
        resolved_tenant_ids_json TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        provider_name TEXT NOT NULL,
        provider_is_local INTEGER NOT NULL,
        model TEXT,
        status TEXT NOT NULL,
        preflight_json TEXT NOT NULL,
        progress_json TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        comparisons_json TEXT NOT NULL,
        device_rows_json TEXT NOT NULL,
        assistant_text TEXT NOT NULL,
        export_dossier_markdown TEXT NOT NULL,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_multi_tenant_jobs_updated
        ON multi_tenant_jobs (updated_at DESC);

      CREATE TABLE IF NOT EXISTS multi_tenant_agent_batches (
        id TEXT PRIMARY KEY,
        agent_slug TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        agent_mode TEXT NOT NULL,
        tenant_scope_json TEXT NOT NULL,
        resolved_tenant_ids_json TEXT NOT NULL,
        status TEXT NOT NULL,
        run_ids_json TEXT NOT NULL,
        preflight_json TEXT NOT NULL,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_multi_tenant_agent_batches_updated
        ON multi_tenant_agent_batches (updated_at DESC);

      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL,
        instructions TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_workspaces_tenant_updated
        ON workspaces (tenant_id, status, updated_at DESC);

      CREATE TABLE IF NOT EXISTS workspace_evidence (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        tenant_id TEXT NOT NULL,
        title TEXT NOT NULL,
        source_type TEXT NOT NULL,
        source_ref_json TEXT,
        content_json TEXT NOT NULL,
        freshness_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_workspace_evidence_workspace
        ON workspace_evidence (workspace_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS workspace_notes (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        tenant_id TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_workspace_notes_workspace
        ON workspace_notes (workspace_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS workspace_links (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        tenant_id TEXT NOT NULL,
        type TEXT NOT NULL,
        ref_id TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(workspace_id, type, ref_id)
      );

      CREATE INDEX IF NOT EXISTS idx_workspace_links_workspace
        ON workspace_links (workspace_id, type, created_at DESC);
    `);
    this.db
      .prepare(
        `INSERT OR IGNORE INTO schema_migrations (id, name, applied_at)
         VALUES (1, 'intune-chat-cache-and-learning', ?)`,
      )
      .run(new Date().toISOString());
    this.db
      .prepare(
        `INSERT OR IGNORE INTO schema_migrations (id, name, applied_at)
         VALUES (2, 'tenant-drift-snapshots', ?)`,
      )
      .run(new Date().toISOString());
    ensureColumn(this.db, "self_training_suggestions", "last_included_at", "TEXT");
    ensureColumn(this.db, "graph_cache_status", "page_count", "INTEGER NOT NULL DEFAULT 0");
    // Tenant-wide total reported by Graph via $count, which can exceed
    // the number of rows the cache holds.
    ensureColumn(this.db, "graph_cache_status", "tenant_total", "INTEGER");
    ensureColumn(this.db, "graph_cache_status", "access_denial_json", "TEXT");
    ensureColumn(
      this.db,
      "graph_cache_status",
      "page_limit_reached",
      "INTEGER NOT NULL DEFAULT 0",
    );
    ensureColumn(this.db, "chat_conversations", "pinned_at", "TEXT");
    ensureColumn(this.db, "chat_conversations", "scope_kind", "TEXT");
    ensureColumn(this.db, "chat_conversations", "scope_json", "TEXT");
    ensureColumn(this.db, "chat_conversations", "multi_tenant_job_id", "TEXT");
    ensureColumn(this.db, "chat_messages", "engine_notice", "TEXT");
    ensureColumn(this.db, "chat_messages", "answer_meta_json", "TEXT");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS chat_attempts (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
        tenant_id TEXT,
        user_message_id TEXT NOT NULL UNIQUE REFERENCES chat_messages(id) ON DELETE CASCADE,
        binding TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('running','completed','failed','cancelled','interrupted')),
        revision INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        finished_at TEXT,
        terminal_message_id TEXT UNIQUE REFERENCES chat_messages(id) ON DELETE CASCADE,
        reason TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS chat_attempt_active ON chat_attempts(conversation_id) WHERE state = 'running';
      CREATE INDEX IF NOT EXISTS chat_attempt_scope ON chat_attempts(tenant_id, state, created_at);
    `);
    this.db.prepare("INSERT OR IGNORE INTO schema_migrations (id, name, applied_at) VALUES (4, 'chat-attempts', ?)")
      .run(new Date().toISOString());
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS dismissed_schedule_suggestions (
        tenant_id TEXT NOT NULL,
        binding TEXT NOT NULL,
        PRIMARY KEY (tenant_id, binding)
      );
      CREATE TABLE IF NOT EXISTS chat_run_requests (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chat_tools_conversation ON chat_tool_calls(conversation_id, status, type);
      CREATE INDEX IF NOT EXISTS idx_chat_messages_conversation ON chat_messages(conversation_id);
      CREATE INDEX IF NOT EXISTS idx_chat_run_receipts
        ON chat_tool_calls(conversation_id, message_id) WHERE type = 'agent-run';
    `);
    this.db.prepare("INSERT OR IGNORE INTO schema_migrations (id, name, applied_at) VALUES (5, 'chat-run-receipts', ?)")
      .run(new Date().toISOString());
    this.db.exec(`CREATE TABLE IF NOT EXISTS incident_notes (
      tenant_id TEXT NOT NULL, owner TEXT NOT NULL, run_id TEXT NOT NULL,
      agent_slug TEXT NOT NULL, outcome TEXT NOT NULL, note TEXT NOT NULL,
      updated_at TEXT NOT NULL, revision TEXT NOT NULL,
      PRIMARY KEY (tenant_id, owner, run_id)
    )`);
    this.db.prepare("INSERT OR IGNORE INTO schema_migrations (id, name, applied_at) VALUES (6, 'incident-notes', ?)")
      .run(new Date().toISOString());
    this.db.exec(`CREATE TABLE IF NOT EXISTS chat_result_conversations (
      tenant_id TEXT NOT NULL, run_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL UNIQUE REFERENCES chat_conversations(id) ON DELETE CASCADE,
      PRIMARY KEY (tenant_id, run_id)
    )`);
    this.db.prepare("INSERT OR IGNORE INTO schema_migrations (id, name, applied_at) VALUES (7, 'chat-result-conversations', ?)")
      .run(new Date().toISOString());
    this.dropLegacyLogSnapshots();
    this.ensureDefaultSavedQueries(new Date().toISOString());
  }

  /**
   * Log snapshots cached before log resources became a recent window
   * (GRAPH_CACHE_LOG_WINDOW_DAYS) may hold weeks of entries or a partial
   * read, and nothing marks which. They are removed once, so every log
   * snapshot the app labels as a window really is one; the next refresh
   * collects them again. Log data goes stale within minutes anyway.
   */
  private dropLegacyLogSnapshots(): void {
    const applied = this.db
      .prepare(`SELECT 1 FROM schema_migrations WHERE id = 3`)
      .get();
    if (applied) return;
    const resources = [...GRAPH_CACHE_LOG_RESOURCES];
    const placeholders = resources.map(() => "?").join(", ");
    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(`DELETE FROM graph_resources WHERE resource IN (${placeholders})`)
        .run(...resources);
      this.db
        .prepare(`DELETE FROM graph_cache_status WHERE resource IN (${placeholders})`)
        .run(...resources);
      this.db
        .prepare(
          `INSERT OR IGNORE INTO schema_migrations (id, name, applied_at)
           VALUES (3, 'log-window-snapshots', ?)`,
        )
        .run(new Date().toISOString());
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private ensureDefaultSavedQueries(now: string): void {
    const defaults: Omit<SavedMultiTenantQuery, "createdAt" | "updatedAt">[] = [
      {
        id: "windows-compliance",
        title: "Windows compliance by tenant",
        prompt: "List all compliant and non-compliant Windows devices from every connected tenant.",
        resourceHints: ["managedDevices"],
        defaultScope: { kind: "all" },
        order: 10,
      },
      {
        id: "stale-windows-devices",
        title: "Stale Windows devices",
        prompt: "Which Windows devices have not synced in the last 7 days across selected tenants?",
        resourceHints: ["managedDevices"],
        defaultScope: { kind: "selected", tenantIds: [] },
        order: 20,
      },
      {
        id: "bitlocker-gaps",
        title: "BitLocker gaps",
        prompt: "Show Windows devices that appear unencrypted or unknown for BitLocker across selected tenants.",
        resourceHints: ["managedDevices", "managedDeviceEncryptionStates"],
        defaultScope: { kind: "selected", tenantIds: [] },
        order: 30,
      },
      {
        id: "risky-sign-ins",
        title: "Risky sign-ins",
        prompt: "Summarize recent risky or failed sign-ins across selected tenants.",
        resourceHints: ["signIns"],
        defaultScope: { kind: "selected", tenantIds: [] },
        order: 40,
      },
      {
        id: "conditional-access-gaps",
        title: "Conditional Access gaps",
        prompt: "Compare Conditional Access policy coverage across selected tenants.",
        resourceHints: ["conditionalAccessPolicies"],
        defaultScope: { kind: "selected", tenantIds: [] },
        order: 50,
      },
    ];
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO saved_multi_tenant_queries (
        id, title, prompt, resource_hints_json, default_scope_json,
        sort_order, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const query of defaults) {
      insert.run(
        query.id,
        query.title,
        query.prompt,
        JSON.stringify(query.resourceHints),
        query.defaultScope ? JSON.stringify(query.defaultScope) : null,
        query.order,
        now,
        now,
      );
    }
  }

  private getWorkspaceRow(id: string): WorkspaceRow | undefined {
    return this.db
      .prepare(
        `SELECT id, tenant_id, title, status, instructions, created_at, updated_at
         FROM workspaces
         WHERE id = ?`,
      )
      .get(id) as unknown as WorkspaceRow | undefined;
  }

  private requireWorkspaceRow(id: string): WorkspaceRow {
    const row = this.getWorkspaceRow(id);
    if (!row) throw new Error(`Workspace not found: ${id}`);
    return row;
  }

  private readWorkspaceSummary(
    row: WorkspaceRow,
    tenantNames: Map<string, string>,
  ): WorkspaceSummary {
    const evidenceCount = this.countRows("workspace_evidence", "workspace_id = ?", [row.id]);
    const noteCount = this.countRows("workspace_notes", "workspace_id = ?", [row.id]);
    const conversationCount = this.countRows(
      "workspace_links",
      "workspace_id = ? AND type = 'conversation'",
      [row.id],
    );
    const runCount = this.countRows("workspace_links", "workspace_id = ? AND type = 'run'", [row.id]);
    const freshnessRow = this.db
      .prepare(
        `SELECT freshness_json
         FROM workspace_evidence
         WHERE workspace_id = ? AND freshness_json IS NOT NULL
         ORDER BY created_at DESC
         LIMIT 1`,
      )
      .get(row.id) as { freshness_json?: string } | undefined;
    const freshness = freshnessRow?.freshness_json
      ? readJson<{ refreshedAt?: string }>(freshnessRow.freshness_json, {}).refreshedAt
      : undefined;
    // Move to workspace copied the original chat title to both records.
    // Protect existing copies, but preserve a separately renamed workspace.
    const source = conversationCount && this.db.prepare(
      "SELECT ref_id FROM workspace_links WHERE workspace_id = ? AND id = ? AND type = 'conversation' AND title = ?",
    ).get(row.id, `wlink_${row.id}`, row.title);
    return {
      id: row.id,
      tenantId: row.tenant_id,
      tenantName: tenantNames.get(row.tenant_id),
      title: source ? this.workspaceChatTitle(String(source.ref_id), row.tenant_id, row.title) : row.title,
      status: row.status,
      evidenceCount,
      conversationCount,
      runCount,
      noteCount,
      ...(freshness ? { freshness } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private listWorkspaceEvidence(workspaceId: string): WorkspaceEvidence[] {
    const rows = this.db
      .prepare(
        `SELECT id, workspace_id, tenant_id, title, source_type, source_ref_json,
                content_json, freshness_json, created_at
         FROM workspace_evidence
         WHERE workspace_id = ?
         ORDER BY created_at DESC`,
      )
      .all(workspaceId) as unknown as WorkspaceEvidenceRow[];
    return rows.map(readWorkspaceEvidence);
  }

  private listWorkspaceNotes(workspaceId: string): WorkspaceNote[] {
    const rows = this.db
      .prepare(
        `SELECT id, workspace_id, tenant_id, content, created_at, updated_at
         FROM workspace_notes
         WHERE workspace_id = ?
         ORDER BY updated_at DESC`,
      )
      .all(workspaceId) as unknown as WorkspaceNoteRow[];
    return rows.map(readWorkspaceNote);
  }

  private workspaceChatTitle(id: string, tenantId: string, title: string): string {
    const chat = this.getConversation(id);
    if (!chat) return title;
    if (chat.scopeKind === "multi-tenant" || (chat.tenantId && chat.tenantId !== tenantId) || this.unverifiedOwner(chat)) {
      return UNVERIFIED_CHAT_TITLE;
    }
    return title;
  }

  private listWorkspaceLinks(workspaceId: string): WorkspaceLink[] {
    const rows = this.db
      .prepare(
        `SELECT id, workspace_id, tenant_id, type, ref_id, title, created_at
         FROM workspace_links
         WHERE workspace_id = ?
         ORDER BY created_at DESC`,
      )
      .all(workspaceId) as unknown as WorkspaceLinkRow[];
    return rows.map(readWorkspaceLink).map(link => link.type === "conversation"
      ? { ...link, title: this.workspaceChatTitle(link.refId, link.tenantId, link.title) }
      : link);
  }

  private listInvestigationToolTraces(
    conversationId: string,
  ): Map<string, IntuneChatToolTraceEntry[]> {
    const rows = this.db
      .prepare(
        `SELECT id, conversation_id, message_id, type, status, input_json, output_json,
                error, created_at, completed_at
         FROM chat_tool_calls
         WHERE conversation_id = ?
           AND message_id IS NOT NULL
         ORDER BY created_at ASC`,
      )
      .all(conversationId) as unknown as ToolCallRow[];
    const byMessage = new Map<string, IntuneChatToolTraceEntry[]>();
    for (const row of rows) {
      if (!isInvestigationToolName(row.type) || !row.message_id) continue;
      const trace = readToolTrace(row);
      const existing = byMessage.get(row.message_id) ?? [];
      existing.push(trace);
      byMessage.set(row.message_id, existing);
    }
    return byMessage;
  }

  private insertWorkspaceLink(input: {
    id: string;
    workspaceId: string;
    tenantId: string;
    type: WorkspaceLink["type"];
    refId: string;
    title: string;
    now: string;
  }): WorkspaceLink {
    this.assertTenantWritable(input.tenantId, "workspace link");
    const workspace = this.requireWorkspaceRow(input.workspaceId);
    if (workspace.tenant_id !== input.tenantId) {
      throw new Error("Workspace link tenant does not match the workspace tenant.");
    }
    this.db
      .prepare(
        `INSERT OR IGNORE INTO workspace_links (
          id, workspace_id, tenant_id, type, ref_id, title, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.workspaceId,
        input.tenantId,
        input.type,
        input.refId,
        input.title,
        input.now,
      );
    this.touchWorkspace(input.workspaceId, input.now);
    return {
      id: input.id,
      workspaceId: input.workspaceId,
      tenantId: input.tenantId,
      type: input.type,
      refId: input.refId,
      title: input.title,
      createdAt: input.now,
    };
  }

  private touchWorkspace(id: string, now: string): void {
    this.db.prepare(`UPDATE workspaces SET updated_at = ? WHERE id = ?`).run(now, id);
  }
}

/**
 * Tenant visibility for conversation lists. Single-tenant rows belong
 * to their tenant; multi-tenant result conversations and legacy rows
 * without a tenant stay visible, matching assertConversationTenant.
 * Without a tenant id the store returns everything (internal callers).
 */
function conversationTenantScope(
  tenantId: string | undefined,
  alias: string,
): { where: string; and: string; params: string[] } {
  if (tenantId === undefined) return { where: "", and: "", params: [] };
  const condition = `(${alias}.tenant_id IS NULL OR ${alias}.tenant_id = ? OR ${alias}.scope_kind = 'multi-tenant')`;
  return { where: `WHERE ${condition}`, and: ` AND ${condition}`, params: [tenantId] };
}

function readConversation(row: ConversationRow): IntuneChatConversation {
  return {
    id: row.id,
    title: row.title,
    tenantId: row.tenant_id ?? undefined,
    scopeKind: row.scope_kind === "multi-tenant" ? "multi-tenant" : "single-tenant",
    tenantScope: row.scope_json ? readJson<TenantScope | undefined>(row.scope_json, undefined) : undefined,
    multiTenantJobId: row.multi_tenant_job_id ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    pinnedAt: row.pinned_at ?? undefined,
  };
}

function readMessage(row: MessageRow): IntuneChatMessage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    status: row.status,
    providerId: row.provider_id as IntuneChatMessage["providerId"],
    model: row.model ?? undefined,
    engineNotice: row.engine_notice ?? undefined,
    sources: row.sources_json ? readJson(row.sources_json, []) : undefined,
    agentSuggestions: row.agent_suggestions_json
      ? readJson(row.agent_suggestions_json, [])
      : undefined,
    ...(row.answer_meta_json ? readJson<AnswerMeta>(row.answer_meta_json, {}) : {}),
    error: row.error ?? undefined,
    createdAt: row.created_at,
  };
}

function withoutLiveOffer(issue: NonNullable<IntuneChatMessage["modelFit"]>): NonNullable<IntuneChatMessage["modelFit"]> {
  const { offerId: _offerId, offerExpiresAt: _offerExpiresAt, ...rest } = issue;
  return rest;
}

function answerMetaJson(message: IntuneChatMessage): string | null {
  const meta: AnswerMeta = {
    ...(message.deviceCheck ? { deviceCheck: message.deviceCheck } : {}),
    ...(message.deviceCheckUnsupported ? { deviceCheckUnsupported: true } : {}),
    ...(message.resultQuestion ? { resultQuestion: true } : {}),
    ...(message.resultQuestion && message.resultRunId ? { resultRunId: message.resultRunId } : {}),
    ...(message.localBrief ? { localBrief: true } : {}),
    ...(message.redaction ? { redaction: message.redaction } : {}),
    ...(message.dataTables?.length ? { dataTables: message.dataTables } : {}),
    ...(message.questionKind ? { questionKind: message.questionKind } : {}),
    ...(message.steps?.length ? { steps: message.steps } : {}),
    ...(message.documentationSources?.length ? { documentationSources: message.documentationSources } : {}),
    ...(message.followUps?.length ? { followUps: message.followUps } : {}),
    ...(message.tenantFollowUps?.length ? { tenantFollowUps: message.tenantFollowUps } : {}),
    ...(message.tenantContext ? { tenantContext: true } : {}),
    ...(message.privatePrompt ? { privatePrompt: true } : {}),
    ...(message.notConnected ? { notConnected: message.notConnected } : {}),
    ...(message.failureParts ? { failureParts: message.failureParts } : {}),
    // The offer id is in memory only and single use; a stored answer keeps the reason, not the offer.
    ...(message.modelFit ? { modelFit: withoutLiveOffer(message.modelFit) } : {}),
    ...(message.switchedFrom ? { switchedFrom: message.switchedFrom } : {}),
  };
  return Object.keys(meta).length > 0 ? JSON.stringify(meta) : null;
}

function readSuggestion(row: SuggestionRow): SelfTrainingSuggestion {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    agentSlug: row.agent_slug,
    status: row.status,
    text: row.text,
    reason: row.reason,
    source: row.source,
    createdAt: row.created_at,
    decidedAt: row.decided_at ?? undefined,
    lastIncludedAt: row.last_included_at ?? undefined,
  };
}

function readTenantGroup(row: TenantGroupRow): TenantGroup {
  return {
    id: row.id,
    name: row.name,
    tenantIds: readJson<string[]>(row.tenant_ids_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function readSavedQuery(row: SavedQueryRow): SavedMultiTenantQuery {
  return {
    id: row.id,
    title: row.title,
    prompt: row.prompt,
    resourceHints: readJson<GraphCacheResourceKind[]>(row.resource_hints_json, []),
    defaultScope: row.default_scope_json
      ? readJson<TenantScope | undefined>(row.default_scope_json, undefined)
      : undefined,
    order: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function readDriftSnapshot(row: DriftSnapshotRow): DriftSnapshotRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    resource: row.resource,
    capturedAt: row.captured_at,
    rowCount: row.row_count,
    changesAdded: row.changes_added,
    changesRemoved: row.changes_removed,
    changesModified: row.changes_modified,
  };
}

function readDriftObjectVersion(row: DriftObjectVersionRow): DriftObjectVersionRecord {
  return {
    tenantId: row.tenant_id,
    resource: row.resource,
    graphId: row.graph_id,
    version: row.version,
    contentHash: row.content_hash,
    rawJson: row.raw_json,
    ...(row.display_name ? { displayName: row.display_name } : {}),
    firstSeenSnapshotId: row.first_seen_snapshot_id,
    firstSeenAt: row.first_seen_at,
    ...(row.removed_snapshot_id ? { removedSnapshotId: row.removed_snapshot_id } : {}),
    ...(row.removed_at ? { removedAt: row.removed_at } : {}),
  };
}

function driftPinKey(
  tenantId: string,
  resource: string,
  graphId: string,
  version: number,
): string {
  return `${tenantId} ${resource} ${graphId} ${version}`;
}

function normalizeDriftBaselineName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (!trimmed) throw new Error("Baseline name is required.");
  if (trimmed.length > 80) throw new Error("Baseline name is too long.");
  return trimmed;
}

function groupDriftVersions(
  rows: DriftObjectVersionRow[],
): Map<string, DriftObjectVersionRow[]> {
  const grouped = new Map<string, DriftObjectVersionRow[]>();
  for (const row of rows) {
    const key = `${row.tenant_id}\u0000${row.resource}\u0000${row.graph_id}`;
    const existing = grouped.get(key) ?? [];
    existing.push(row);
    grouped.set(key, existing);
  }
  for (const versions of grouped.values()) {
    versions.sort((a, b) => a.version - b.version);
  }
  return grouped;
}

function normalizeDriftLimit(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(5_001, Math.floor(value)));
}

function normalizeCachedRowLimit(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(1000, Math.floor(value)));
}

function readMultiTenantJob(row: MultiTenantJobRow): MultiTenantChatJob {
  return {
    id: row.id,
    conversationId: row.conversation_id ?? undefined,
    prompt: row.prompt,
    savedQueryId: row.saved_query_id ?? undefined,
    tenantScope: readJson<TenantScope>(row.tenant_scope_json, { kind: "active" }),
    resolvedTenantIds: readJson<string[]>(row.resolved_tenant_ids_json, []),
    providerId: row.provider_id as MultiTenantChatJob["providerId"],
    providerName: row.provider_name,
    providerIsLocal: row.provider_is_local === 1,
    model: row.model ?? undefined,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    preflight: readJson<MultiTenantChatJob["preflight"]>(
      row.preflight_json,
      {} as MultiTenantChatJob["preflight"],
    ),
    progress: readJson<MultiTenantChatJob["progress"]>(row.progress_json, []),
    summary: readJson<MultiTenantChatJob["summary"]>(row.summary_json, {
      tenantsScanned: 0,
      failedTenants: 0,
      skippedTenants: 0,
      staleTenants: 0,
      windowsDevices: 0,
      compliant: 0,
      nonCompliant: 0,
      unknown: 0,
    }),
    comparisons: readJson<MultiTenantChatJob["comparisons"]>(row.comparisons_json, []),
    deviceRows: readJson<MultiTenantChatJob["deviceRows"]>(row.device_rows_json, []),
    assistantText: row.assistant_text,
    exportDossierMarkdown: row.export_dossier_markdown,
    error: row.error ?? undefined,
  };
}

function readMultiTenantAgentBatch(
  row: MultiTenantAgentBatchRow,
): MultiTenantAgentBatch {
  return {
    id: row.id,
    agentSlug: row.agent_slug,
    agentName: row.agent_name,
    agentMode: row.agent_mode,
    tenantScope: readJson<TenantScope>(row.tenant_scope_json, { kind: "active" }),
    resolvedTenantIds: readJson<string[]>(row.resolved_tenant_ids_json, []),
    status: row.status,
    runIds: readJson<string[]>(row.run_ids_json, []),
    preflight: readJson<MultiTenantAgentBatch["preflight"]>(
      row.preflight_json,
      {} as MultiTenantAgentBatch["preflight"],
    ),
    error: row.error ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function readWorkspaceEvidence(row: WorkspaceEvidenceRow): WorkspaceEvidence {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    tenantId: row.tenant_id,
    title: row.title,
    sourceType: row.source_type,
    sourceRef: row.source_ref_json
      ? readJson<Record<string, unknown>>(row.source_ref_json, {})
      : undefined,
    content: readJson<unknown>(row.content_json, {}),
    freshness: row.freshness_json
      ? readJson<WorkspaceEvidence["freshness"]>(row.freshness_json, undefined)
      : undefined,
    createdAt: row.created_at,
  };
}

function readWorkspaceNote(row: WorkspaceNoteRow): WorkspaceNote {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    tenantId: row.tenant_id,
    content: row.content,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function readWorkspaceLink(row: WorkspaceLinkRow): WorkspaceLink {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    tenantId: row.tenant_id,
    type: row.type,
    refId: row.ref_id,
    title: row.title,
    createdAt: row.created_at,
  };
}

function buildWorkspaceDossier(workspace: WorkspaceDetail): string {
  const lines = [
    `# ${workspace.title}`,
    "",
    `Tenant: ${workspace.tenantName ?? workspace.tenantId}`,
    `Status: ${workspace.status}`,
    `Updated: ${workspace.updatedAt}`,
    "",
    "## Notes",
    "",
  ];
  if (workspace.notes.length === 0) {
    lines.push("No notes recorded.", "");
  } else {
    for (const note of workspace.notes) {
      lines.push(`- ${note.updatedAt}: ${note.content.replace(/\s+/g, " ").trim()}`);
    }
    lines.push("");
  }
  lines.push("## Pinned Evidence", "");
  if (workspace.evidence.length === 0) {
    lines.push("No evidence pinned.", "");
  } else {
    for (const evidence of workspace.evidence) {
      lines.push(`### ${evidence.title}`);
      lines.push(`- Source: ${evidence.sourceType}`);
      lines.push(`- Created: ${evidence.createdAt}`);
      if (evidence.freshness?.refreshedAt) {
        lines.push(`- Refreshed: ${evidence.freshness.refreshedAt}`);
      }
      lines.push("");
      lines.push("```json");
      lines.push(JSON.stringify(evidence.content, null, 2));
      lines.push("```", "");
    }
  }
  lines.push("## Linked Context", "");
  if (workspace.links.length === 0) {
    lines.push("No linked conversations or runs.");
  } else {
    for (const link of workspace.links) {
      lines.push(`- ${link.type}: ${link.title} (${link.refId})`);
    }
  }
  if (workspace.instructions) {
    lines.push("", "## Local Instructions", "", workspace.instructions);
  }
  return `${lines.join("\n")}\n`;
}

function graphCacheScheduleKey(tenantId: string): string {
  return `graphCacheRefreshSchedule:${tenantId}`;
}

function sqliteFileBytes(dbPath: string): number {
  return [dbPath, `${dbPath}-wal`, `${dbPath}-shm`].reduce((total, path) => {
    if (!existsSync(path)) return total;
    try {
      return total + statSync(path).size;
    } catch {
      return total;
    }
  }, 0);
}

function normalizeScheduleInterval(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 360;
  return Math.max(15, Math.min(24 * 60, Math.floor(value)));
}

function nextRefreshDueAt(anchor: string, intervalMinutes: number): string | undefined {
  const anchorMs = new Date(anchor).getTime();
  if (!Number.isFinite(anchorMs)) return undefined;
  return new Date(anchorMs + intervalMinutes * 60 * 1000).toISOString();
}

function readJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

// Redact the complete value before clipping. Slicing first can expose a
// fragment of an email, URL or secret that no longer matches the filter.
function searchExcerpt(content: string, query: string): string {
  const clean = redactSupportPublicText(content).replace(/\s+/gu, " ").trim();
  const match = clean.toLowerCase().indexOf(query.replace(/\s+/gu, " ").toLowerCase());
  if (match < 0) return "Open the message to view this match.";
  const start = Math.max(0, match - 40);
  const end = start + 140;
  const excerpt = clean.slice(start, end).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, "");
  return (start ? "…" : "") + excerpt + (end < clean.length ? "…" : "");
}

function escapeSqlLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function readToolCall(row: ToolCallRow): IntuneChatToolCall {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    messageId: row.message_id ?? undefined,
    type: row.type as IntuneChatToolCall["type"],
    status: row.status,
    input: row.input_json ? readJson<unknown>(row.input_json, undefined) : undefined,
    output: row.output_json ? readJson<unknown>(row.output_json, undefined) : undefined,
    error: row.error ?? undefined,
    createdAt: row.created_at,
    completedAt: row.completed_at ?? undefined,
  };
}

function readToolTrace(row: ToolCallRow): IntuneChatToolTraceEntry {
  const output = row.output_json
    ? readJson<Partial<IntuneChatToolTraceEntry>>(row.output_json, {})
    : {};
  return {
    id: typeof output.id === "string" ? output.id : row.id,
    tool: isInvestigationToolName(output.tool) ? output.tool : row.type as IntuneChatInvestigationToolName,
    params:
      output.params !== undefined
        ? output.params
        : row.input_json
          ? readJson<unknown>(row.input_json, {})
          : {},
    resultSummary:
      typeof output.resultSummary === "string"
        ? output.resultSummary
        : row.error ?? "Tool call completed.",
    ...(Array.isArray(output.webSources) ? { webSources: output.webSources } : {}),
    durationMs:
      typeof output.durationMs === "number" && Number.isFinite(output.durationMs)
        ? output.durationMs
        : durationBetween(row.created_at, row.completed_at ?? row.created_at),
    createdAt: typeof output.createdAt === "string" ? output.createdAt : row.created_at,
    completedAt:
      typeof output.completedAt === "string"
        ? output.completedAt
        : row.completed_at ?? row.created_at,
    error:
      typeof output.error === "string"
        ? output.error
        : row.error ?? undefined,
  };
}

function durationBetween(start: string, finish: string): number {
  const startMs = new Date(start).getTime();
  const finishMs = new Date(finish).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(finishMs)) return 0;
  return Math.max(0, Math.round(finishMs - startMs));
}

function isInvestigationToolName(value: unknown): value is IntuneChatInvestigationToolName {
  return (
    value === "list_cached_resources" ||
    value === "query_cache" ||
    value === "count_cached" ||
    value === "graph_get" ||
    (typeof value === "string" && isMicrosoftAdminTool(value)) ||
    value === "refresh_resource" ||
    value === "web_search" ||
    value === "query_drift"
  );
}

function isChatInvestigationMode(value: unknown): value is ChatInvestigationMode {
  return value === "auto" || value === "always-agentic" || value === "always-deterministic";
}

function buildGraphCachePredicateSql(predicate: GraphCacheQueryPredicate): {
  sql: string;
  args: Array<string | number>;
} {
  const field = graphCacheFieldSql(predicate.field);
  const value = predicate.value;
  // Timestamps are compared as times, not text: "12:00:00Z" sorts after "12:00:00.500Z" as text though it is earlier.
  if (["lt", "lte", "gt", "gte"].includes(predicate.op) && typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
    const op = { lt: "<", lte: "<=", gt: ">", gte: ">=" }[predicate.op as "lt" | "lte" | "gt" | "gte"];
    return { sql: `julianday(${field}) ${op} julianday(?)`, args: [value] };
  }
  switch (predicate.op) {
    case "eq":
      return value === null ? { sql: `${field} IS NULL`, args: [] } : { sql: `${field} = ?`, args: [sqlScalar(value)] };
    case "neq":
      return value === null ? { sql: `${field} IS NOT NULL`, args: [] } : { sql: `${field} != ?`, args: [sqlScalar(value)] };
    case "contains":
      return {
        sql: `CAST(${field} AS TEXT) LIKE ? ESCAPE '\\'`,
        args: [`%${escapeSqlLike(String(sqlScalar(value)))}%`],
      };
    case "startsWith":
      return {
        sql: `CAST(${field} AS TEXT) LIKE ? ESCAPE '\\'`,
        args: [`${escapeSqlLike(String(sqlScalar(value)))}%`],
      };
    case "lt":
      return { sql: `${field} < ?`, args: [sqlScalar(value)] };
    case "lte":
      return { sql: `${field} <= ?`, args: [sqlScalar(value)] };
    case "gt":
      return { sql: `${field} > ?`, args: [sqlScalar(value)] };
    case "gte":
      return { sql: `${field} >= ?`, args: [sqlScalar(value)] };
    case "in": {
      if (!Array.isArray(value)) {
        throw new Error("query_cache predicate 'in' requires an array value.");
      }
      // A longer list is refused, never cut: a count over a cut list would be stated as exact.
      if (value.length > 20) throw new Error("query_cache predicate 'in' takes at most 20 values.");
      const values = value.map(sqlScalar);
      if (values.length === 0) return { sql: "1 = 0", args: [] };
      return {
        sql: `${field} IN (${values.map(() => "?").join(", ")})`,
        args: values,
      };
    }
    default:
      throw new Error(`Unsupported query_cache operator: ${String(predicate.op)}`);
  }
}

function sqlScalar(value: unknown): string | number {
  if (Array.isArray(value)) return sqlScalar(value[0]);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  return String(value);
}

function graphCacheFieldSql(field: string): string {
  const normalized = field.trim();
  if (normalized === "appPlatform") {
    const odataType = graphCacheFieldSql("@odata.type");
    return `CASE
      WHEN ${odataType} IS NULL THEN NULL
      WHEN lower(${odataType}) LIKE '%macos%' THEN 'macOS'
      WHEN lower(${odataType}) LIKE '%android%' THEN 'Android'
      WHEN lower(${odataType}) LIKE '%win32%'
        OR lower(${odataType}) LIKE '%windows%'
        OR lower(${odataType}) LIKE '%winget%'
        OR lower(${odataType}) LIKE '%microsoftstoreforbusiness%'
        OR lower(${odataType}) LIKE '%officesuiteapp%' THEN 'Windows'
      WHEN lower(${odataType}) LIKE '%ios%' THEN 'iOS'
      ELSE ${odataType}
    END`;
  }
  if (normalized === "@odata.type") {
    return "json_extract(raw_json, '$.\"@odata.type\"')";
  }
  const mapped: Record<string, string> = {
    graphId: "graph_id",
    id: "graph_id",
    searchText: "search_text",
    displayName: "display_name",
    userPrincipalName: "user_principal_name",
    operatingSystem: "operating_system",
    complianceState: "compliance_state",
    lastSeenAt: "last_seen_at",
    refreshedAt: "refreshed_at",
  };
  if (mapped[normalized]) return mapped[normalized];
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(normalized)) {
    throw new Error(`Unsupported cache field: ${field}`);
  }
  return `json_extract(raw_json, '$.${normalized}')`;
}

function ensureColumn(
  db: DatabaseSync,
  table: string,
  column: string,
  definition: string,
): void {
  try {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.toLowerCase().includes("duplicate column")) {
      throw error;
    }
  }
}

function normalizeGraphObject(value: unknown): NormalizedGraphObject {
  const obj = isRecord(value) ? value : {};
  const graphId = readString(obj.id) ?? readString(obj.deviceId) ?? randomSyntheticId(value);
  const displayName = readString(obj.displayName) ?? readString(obj.deviceName);
  const userPrincipalName = readString(obj.userPrincipalName);
  const operatingSystem = readString(obj.operatingSystem);
  const complianceState = readString(obj.complianceState);
  const lastSeenAt =
    readString(obj.lastSyncDateTime) ??
    readString(obj.approximateLastSignInDateTime) ??
    readString(obj.createdDateTime);
  const searchText = [
    displayName,
    userPrincipalName,
    operatingSystem,
    complianceState,
    readString(obj.mail),
    readString(obj.manufacturer),
    readString(obj.model),
    JSON.stringify(value),
  ]
    .filter((part): part is string => typeof part === "string" && part.length > 0)
    .join(" ")
    .toLowerCase();
  return {
    graphId,
    searchText,
    displayName: displayName ?? null,
    userPrincipalName: userPrincipalName ?? null,
    operatingSystem: operatingSystem ?? null,
    complianceState: complianceState ?? null,
    lastSeenAt: lastSeenAt ?? null,
  };
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function randomSyntheticId(value: unknown): string {
  const json = JSON.stringify(value);
  let hash = 0;
  for (let i = 0; i < json.length; i += 1) {
    hash = (hash * 31 + json.charCodeAt(i)) >>> 0;
  }
  return `row-${hash.toString(16)}`;
}

/** A display name compared ignoring case: Unicode lower case of its composed form. Spacing and punctuation stay. */
function foldName(name: string): string {
  return name.normalize("NFC").toLowerCase();
}
