import { createHash, randomUUID } from "node:crypto";
import { availableScopeSet, type RunEvidencePreview, type RunEvidenceSelection, type RunRecord, type TenantRecord } from "@openadminos/agent-sdk";
import { briefTenantRun } from "../../src/shared/daily-brief.js";
import { runMetrics } from "../../src/shared/run-metrics.js";
import { sameChatAccount } from "./run-links.js";
import type { IntelligenceSqliteStore } from "./sqlite-store.js";

export const RESULT_CHANGED = "The run, organization, connection or model changed. Open the run and review the result again.";
const MAX_ROWS = 20;
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

export function parseRunSelection(value: unknown): RunEvidenceSelection {
  if (!record(value) || typeof value.runId !== "string" || !value.runId || value.runId.length > 128 ||
      typeof value.digest !== "string" || !/^[a-f0-9]{64}$/.test(value.digest) ||
      !Array.isArray(value.rowIds) || !value.rowIds.length || value.rowIds.length > MAX_ROWS ||
      value.rowIds.some(id => typeof id !== "string" || !/^r\d{1,2}$/.test(id)) ||
      new Set(value.rowIds).size !== value.rowIds.length) {
    throw new Error("Select at least one item from the run preview and try again.");
  }
  return { runId: value.runId, digest: value.digest, rowIds: value.rowIds };
}

// Only fields explicitly previewed in Chat are eligible. No report text, arbitrary
// object keys, user principal names, raw Graph IDs, log lines or model output.
export function previewReport(store: IntelligenceSqliteStore, tenant: TenantRecord,
    conversationId: string | undefined, run: RunRecord | undefined, destination: string) {
  if (!run || !tenant.id || !tenant.homeAccountId || tenant.id !== run.tenantId ||
      run.status !== "completed" || !run.finishedAt || !Number.isFinite(Date.parse(run.finishedAt)) ||
      run.dryRun || run.plan || run.confirmedAt || run.origin || run.office || run.officeContext || run.attestedBy ||
      (run.executedOn && run.executedOn.kind !== "desktop")) throw new Error(RESULT_CHANGED);

  const devices = run.agentSlug === "find-inactive-devices";
  // Earlier linked device runs carry the original receipt and account. A
  // standalone report must have an independently recorded desktop binding.
  const legacyDevice = devices && run.chatSource && !run.briefSource && sameChatAccount(run.chatSource, tenant);
  if (!legacyDevice && (!briefTenantRun(run, tenant) || run.briefSource?.mode !== "read")) {
    throw new Error("This report is not bound to the current account and connection. Run the check again before asking in Chat.");
  }
  const metrics = devices ? undefined : runMetrics(run);
  const scopes = devices ? ["DeviceManagementManagedDevices.Read.All"] : metrics?.scopes;
  const grants = availableScopeSet(tenant);
  if (!scopes?.length || !scopes.every(scope => grants.has(scope))) {
    throw new Error("This report cannot be attached. Check the original read permissions in Connections and run the check again.");
  }
  const { inventory, ...data } = metrics ? {
    inventory: undefined,
    summary: { title: metrics.title, fields: metrics.fields }, rows: [], thresholds: "", total: metrics.fields.length, omitted: 0,
  } : deviceRows(run);
  // Only an explicit open from Runs may create a chat. Preview and send
  // must find the same live binding, even after a chat has been deleted.
  let conversation;
  if (run.chatSource) {
    if (!sameChatAccount(run.chatSource, tenant) ||
        (conversationId !== undefined && conversationId !== run.chatSource.conversationId)) throw new Error(RESULT_CHANGED);
    conversation = store.getConversation(run.chatSource.conversationId);
    if (!conversation || !store.getChatRunLink(run, run.chatSource.conversationId)) {
      throw new Error("The original conversation or its run link is unavailable. Choose Run again, then ask about the new result.");
    }
  } else if (conversationId === undefined) {
    conversation = store.getOrCreateResultChat(tenant.id, run.id, metrics?.title ?? "Find inactive devices");
  } else if (store.isResultChat(tenant.id, run.id, conversationId)) {
    conversation = store.getConversation(conversationId);
  }
  if (!conversation || conversation.tenantId !== tenant.id || conversation.scopeKind === "multi-tenant") throw new Error(RESULT_CHANGED);
  const info = { ...data, conversationId: conversation.id, runId: run.id, tenantId: tenant.id, finishedAt: run.finishedAt };
  const digest = createHash("sha256").update(JSON.stringify([
    info, inventory, run.chatSource, run.briefSource, run.assessmentKey, run.queuedAt, destination,
  ])).digest("hex");
  const preview: RunEvidencePreview = { ...info, digest };
  return { conversation, preview };
}

function deviceRows(run: RunRecord) {
  const result = run.result;
  if (!record(result) || !record(result.buckets)) throw new Error("This run has no device list. Run Find inactive devices again.");
  const rows: RunEvidencePreview["rows"] = [];
  const seen = new Set<string>();
  let invalid = 0;
  const labels: string[] = [];
  for (const band of ["retire", "stale", "warn"]) {
    const devices = result.buckets[band];
    if (!Array.isArray(devices)) throw new Error("Incomplete device report. Run Find inactive devices again.");
    const days = record(result.thresholds) ? result.thresholds[band + "Days"] : undefined;
    if (typeof days === "number" && Number.isInteger(days)) labels.push(band + " ≥ " + days + " days");
    for (const row of devices) {
      if (!record(row) || typeof row.id !== "string" || !row.id) { invalid++; continue; }
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      if (rows.length >= MAX_ROWS) continue;
      const name = typeof row.deviceName === "string" ? row.deviceName.replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim() : "";
      const lastSync = typeof row.lastSyncDateTime === "string" ? Date.parse(row.lastSyncDateTime) : NaN;
      rows.push({
        key: "r" + rows.length,
        device: name && !name.includes("@") ? name.slice(0, 80) : "Device " + (rows.length + 1),
        ownership: row.managedDeviceOwnerType === "company" ? "Company" : row.managedDeviceOwnerType === "personal" ? "Personal" : "Unknown",
        lastSync: Number.isFinite(lastSync) ? new Date(lastSync).toISOString() : "Unknown",
      });
    }
  }
  if (!rows.length) throw new Error("No devices in this run to attach. Open the run to check its scope.");
  const total = seen.size + invalid;
  // Bind even omitted device identities to the digest, but never expose them in the preview.
  return { total, omitted: total - rows.length, thresholds: labels.join(" · ") || "Thresholds unavailable", rows,
    inventory: createHash("sha256").update(JSON.stringify([...seen])).digest("hex") };
}

export function selectReport(preview: RunEvidencePreview, input: RunEvidenceSelection) {
  if (!preview.summary) return { kind: "devices" as const, rows: selectDevices(preview, input) };
  const selection = parseRunSelection(input);
  const rows = preview.summary.fields.filter(field => selection.rowIds.includes(field.key));
  if (preview.digest !== selection.digest || selection.runId !== preview.runId || rows.length !== selection.rowIds.length) {
    throw new Error(RESULT_CHANGED);
  }
  return { kind: "counts" as const, title: preview.summary.title, rows: rows.map(({ label, value }) => ({ label, value })) };
}

export function selectDevices(preview: RunEvidencePreview, input: RunEvidenceSelection) {
  const selection = parseRunSelection(input);
  const rows = preview.rows.filter(row => selection.rowIds.includes(row.key));
  if (preview.digest !== selection.digest || selection.runId !== preview.runId || rows.length !== selection.rowIds.length) {
    throw new Error(RESULT_CHANGED);
  }
  // Preserve the Graph field name so structured hosted redaction recognizes even uncached devices.
  return rows.map(({ device, ownership, lastSync }) => ({ deviceName: device, ownership, lastSync }));
}

// The preview digest already binds the report, account, connection and model destination.
// Keep only a short-lived fingerprint in memory. Issuing an offer never authorizes a send.
function fingerprint(chat: string, content: string, selection: RunEvidenceSelection) {
  return createHash("sha256").update(JSON.stringify([
    chat, content.trim(), selection.runId, selection.digest, selection.rowIds,
  ])).digest("hex");
}

export class RunEvidenceOffers {
  private readonly offers = new Map<string, { fingerprint: string; expires: number }>();

  issue(chat: string, content: string, selection: RunEvidenceSelection) {
    const id = randomUUID();
    const now = Date.now();
    for (const [key, offer] of this.offers) {
      if (offer.expires <= now || this.offers.size >= 64) this.offers.delete(key);
    }
    this.offers.set(id, { fingerprint: fingerprint(chat, content, selection), expires: now + 5 * 60_000 });
    return id;
  }

  claim(id: string | undefined, chat: string, content: string, selection: RunEvidenceSelection) {
    const offer = id && this.offers.get(id);
    if (!offer || offer.expires <= Date.now() || offer.fingerprint !== fingerprint(chat, content, selection)) {
      throw new Error("Review the selection and confirm this hosted send again.");
    }
    this.offers.delete(id);
  }
}

export function deviceAnswer(question: string, rows: ReturnType<typeof selectDevices>): string | undefined {
  const q = question.trim().replace(/[?.!]+$/, "").toLowerCase();
  // Avoid guessing a complex predicate from a word anywhere in the question.
  if (/^how many (?:devices|rows)(?: are (?:there|selected|in this result))?$/.test(q)) return rows.length + " selected.";
  const match = /^(which|list|show|how many)(?: of (?:these|them|the selected devices))?(?: devices| ones)?(?: are| have)? (company|corporate|personal|unknown)(?:[- ]owned| ownership)?(?: devices| ones)?$/.exec(q);
  if (!match) return undefined;
  const owner = match[2] === "personal" ? "Personal" : match[2] === "unknown" ? "Unknown" : "Company";
  const found = rows.filter(row => row.ownership === owner);
  const names = match[1] !== "how many" && found.length
    ? "\n" + found.map(row => "- " + row.deviceName.replace(/[^\p{L}\p{N} _.:-]/gu, " ")).join("\n") : "";
  const unknown = rows.filter(row => row.ownership === "Unknown").length;
  return found.length + " of " + rows.length + " selected devices have ownership recorded as " + owner + "." +
    (unknown && owner !== "Unknown" ? " Ownership is unknown for " + unknown + "." : "") + names;
}
