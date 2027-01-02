import type { RunRecord, TenantRecord } from "@openadminos/agent-sdk";
import { changeCounts, chatRunStatus } from "./chat-runs.js";
import { briefTenantRun } from "./daily-brief.js";

export function incidentScope(tenant: TenantRecord): string {
  return JSON.stringify([tenant.id, tenant.homeAccountId, tenant.connectionId, tenant.appRegistration?.clientId]);
}

export function canDocumentRun(run: RunRecord, tenant: TenantRecord): boolean {
  return (run.status === "completed" || run.status === "failed" || run.status === "cancelled") &&
    !run.dryRun && !run.origin && !run.office && briefTenantRun(run, tenant);
}

/** Stick to the observed state. Agent prose and the admin's notes cannot declare success. */
export function incidentOutcome(run: RunRecord): string {
  const parts = [chatRunStatus(run)];
  if (run.confirmedAt) {
    const { success, pending, unknown, failed } = changeCounts(run);
    if (success || pending || unknown || failed) {
      parts.push(`${success} completed · ${pending} pending · ${unknown} unknown · ${failed} failed`);
    }
    if (run.uncertainWrite) parts.push("Check affected objects before retrying");
    else if (!run.guestVerification && !run.rbacVerification) parts.push("No independent read-back recorded here");
  }
  return parts.join(" · ");
}
