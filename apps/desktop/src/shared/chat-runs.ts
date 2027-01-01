import type { AppState, ChatRunLink, OfficeFinding, RunRecord, RunStatus } from "@openadminos/agent-sdk";

export function newChatRequestId(): string {
  return `${Date.now()}.${crypto.randomUUID()}`;
}

export function findingOpenNow(finding: OfficeFinding, now: number): boolean {
  return finding.state === "open" ||
    (finding.state === "snoozed" && Date.parse(finding.snoozedUntil ?? "") <= now);
}

const labels: Record<RunStatus, string> = {
  queued: "Queued", running: "Running", "awaiting-confirmation": "Needs review",
  completed: "Completed", planned: "Dry run", rejected: "Rejected", failed: "Failed", cancelled: "Cancelled",
};

export function changeCounts(run: RunRecord) {
  const values = run.result as Record<string, unknown> | null;
  // Older host-generated plans only retained the outcome of each action step.
  const system = run.origin === "baseline-rollback" || run.origin === "external-proposal";
  const steps = system ? run.steps.filter(step => /^step_rollback_\d+$/.test(step.id)) : [];
  const rows = (key: string) => {
    const value = values?.[key];
    return Array.isArray(value) ? value.length : 0;
  };
  const count = (key: string) => {
    const value = values?.[key];
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
  };
  return {
    success: Math.max(count("successCount"), rows("completed"), system ? count("appliedActions") : 0,
      steps.filter(step => step.status === "completed").length),
    failed: Math.max(count("failureCount"), rows("failed"), steps.filter(step => step.status === "failed").length),
    pending: Math.max(count("pendingCount"), count("pendingApprovalCount"), rows("pending") + rows("pendingApproval")),
    unknown: Math.max(count("unknownCount"), rows("unknown")),
  };
}

export function partialSystemApply(run: RunRecord): boolean {
  if (!run.confirmedAt || run.status !== "failed" ||
      (run.origin !== "baseline-rollback" && run.origin !== "external-proposal")) return false;
  const { success } = changeCounts(run);
  return success > 0 && success < (run.plan?.actions.length ?? 0);
}

/** Execution can complete even when some or all confirmed changes did not. */
export function confirmedWriteIssue(run: RunRecord) {
  if (partialSystemApply(run)) return "Partially applied";
  if (run.status !== "completed" || !run.confirmedAt) return undefined;
  const { success, failed, pending, unknown } = changeCounts(run);
  if (success && (failed || pending || unknown)) return "Partially applied";
  if (unknown) return "Outcome unknown";
  if (pending) return "Pending";
  if (failed) return "Failed";
  return undefined;
}

export function chatRunStatus(run: RunRecord) {
  if (run.waitingForSignIn && (run.status === "running" || run.status === "queued")) return "Sign in";
  if (run.rbacVerification?.closedAt && run.rbacVerification.status !== "matched") return "Closed as unverified";
  if (run.uncertainWrite && run.status === "cancelled") return run.writeReview ? "Cancelled · outcome unknown" : "Cancelled · check outcome";
  if (run.uncertainWrite && run.status === "failed") return run.writeReview ? "Interrupted · outcome unknown" : "Interrupted · check outcome";
  const issue = confirmedWriteIssue(run);
  if (issue) return issue;
  if (run.status === "completed" && run.confirmedAt) {
    if (run.guestVerification) {
      if (run.guestVerification.status === "matched") return "Guests verified";
      if (run.guestVerification.status === "different") return "Guest state differs";
      return "Guest state unverified";
    }
    if (run.rbacVerification) {
      switch (run.rbacVerification.status) {
        case "matched": return "Role verified";
        case "different": return "Role differs";
        case "pending": return "Pending";
        case "unknown": return "Outcome unknown";
      }
    }
  }
  return labels[run.status];
}

/** Only the separate role verification flow may close an unresolved pilot. */
export function hasReviewableWriteOutcome(run: RunRecord): boolean {
  if (!run.dryRun && !run.rbacVerification && run.confirmedAt &&
      (run.status === "completed" || run.status === "failed" || run.status === "cancelled")) {
    const { pending, unknown, success, failed } = changeCounts(run);
    return Boolean(pending || unknown || (failed && success) || run.uncertainWrite || partialSystemApply(run) ||
      (run.guestVerification && run.guestVerification.status !== "matched"));
  }
  return false;
}

export function runNeedsDecision(run: RunRecord): boolean {
  if (run.status === "awaiting-confirmation") return true;
  if (run.status === "running" || run.status === "queued") return run.waitingForSignIn === true;
  if (run.rbacVerification) return !run.rbacVerification.closedAt && run.rbacVerification.status !== "matched";
  return !run.writeReview && hasReviewableWriteOutcome(run);
}

/** One source of eligibility for Chat and the sidebar. Team approvals are runs. */
export function chatAttention(state: AppState, now = Date.now()) {
  const tenantId = state.activeTenantId;
  const runs = new Map(state.runs.filter(run => tenantId && run.tenantId === tenantId).map(run => [run.id, run]));
  const decisions = [...runs.values()].filter(runNeedsDecision);
  const teamApprovals = new Set(decisions.filter(run => run.office && run.status === "awaiting-confirmation").map(run => run.id));
  const findings = (state.office?.findings ?? []).filter(finding =>
    tenantId && finding.tenantId === tenantId && findingOpenNow(finding, now) &&
    !finding.runIds?.some(id => teamApprovals.has(id)));
  const links = (state.chatRunLinks ?? []).filter(link => tenantId && link.tenantId === tenantId);
  const byConversation = new Map<string, { link: ChatRunLink; run?: RunRecord; rank: number }>();
  for (const link of links) {
    const run = runs.get(link.runId);
    const rank = run && runNeedsDecision(run) ? 3 : run?.status === "running" || run?.status === "queued" ? 2 : run ? 1 : 0;
    const previous = byConversation.get(link.conversationId);
    if (!previous || previous.rank < rank || (rank === previous.rank && (run?.queuedAt ?? "") > (previous.run?.queuedAt ?? ""))) {
      byConversation.set(link.conversationId, { link, run, rank });
    }
  }
  return { runs, links, decisions, findings, byConversation };
}
