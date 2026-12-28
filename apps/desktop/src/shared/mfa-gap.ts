import { availableScopeSet, type RunRecord, type TenantRecord } from "@openadminos/agent-sdk";
import { briefTenantRun } from "./daily-brief.js";

export const mfaReportScope = "AuditLog.Read.All";

export function mfaNameAccess(run: RunRecord, tenant: TenantRecord | undefined) {
  if (!tenant || run.agentSlug !== "mfa-gap-audit" || run.status !== "completed" ||
      !run.finishedAt || !Number.isFinite(Date.parse(run.finishedAt)) ||
      run.dryRun || run.plan || run.confirmedAt || run.origin || run.office || run.officeContext ||
      run.briefSource?.mode !== "read" || !briefTenantRun(run, tenant)) return "unavailable";
  // This read needs only the Entra sign-in reports part. No directory search or policy read.
  return availableScopeSet(tenant).has(mfaReportScope) ? "ready" : "permission";
}

export function mfaGapId(row: unknown): string | undefined {
  if (!row || typeof row !== "object" || !("isMfaCapable" in row) || row.isMfaCapable !== false ||
      !("id" in row) || typeof row.id !== "string" || !row.id.trim()) return;
  return row.id;
}
