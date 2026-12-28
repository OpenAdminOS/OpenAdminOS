import type { IntuneChatAgentSuggestion, IntuneChatSource } from "@openadminos/agent-sdk";
import { dailyBrief, dailyBriefText, briefTenantRun } from "../../src/shared/daily-brief.js";
import { chatRunStatus, runNeedsDecision } from "../../src/shared/chat-runs.js";
import { DRIFT_TRACKED_RESOURCES } from "./drift/tracked-resources.js";
import { definitionForResource } from "./planner.js";
import type { ChatStepRecorder } from "./chat-steps.js";
import type { ChatPersistedState } from "./service.js";
import type { IntuneChatToolContext } from "./tools.js";

const row = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && !!value && !Array.isArray(value);
const livePageLimit = 50;
// DriftService counts baselines and timestamp-only rows toward its timeline limit.
const driftTimelineLimit = 5_000;
const day = 86_400_000;
const plural = (n: number) => n === 1 ? "" : "s";

// Date.parse alone accepts local times and rolls invalid calendar dates into
// the next month. Neither can establish inactivity or a 24-hour observation.
function observed(value: unknown, now: number): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return false;
  const at = Date.parse(value);
  return at > 0 && at <= now && new Date(value.slice(0, 10)).toISOString().slice(0, 10) === value.slice(0, 10);
}

/** Local history plus, only for the explicit investigation, three bounded
 * Graph collections. Handoffs are suggestions. They contain no action IDs. */
export async function morningAnswer(intent: "local" | "investigate",
  snapshot: ChatPersistedState & { localScheduleIds?: string[] }, ctx: IntuneChatToolContext,
  steps: ChatStepRecorder, now: number, current: () => Promise<void>) {
  const tenant = snapshot.tenants.find(t => t.id === snapshot.activeTenantId);
  const orgs = snapshot.organizations?.filter(o => o.connections.microsoft365?.tenantId === tenant?.id);
  const state = { ...snapshot, runs: snapshot.runs ?? [], activeOrganizationId: orgs?.length === 1 ? orgs[0]!.id : undefined };
  const brief = dailyBrief(state, now);
  if (!tenant || ctx.tenantId !== tenant.id || !brief.active) throw new Error("Open a single connected organization.");
  const parts = [dailyBriefText(state, now)];
  const sources: IntuneChatSource[] = [];
  const agentSuggestions: IntuneChatAgentSuggestion[] = [];
  const checked = async () => {
    ctx.signal?.throwIfAborted();
    await current();
    ctx.signal?.throwIfAborted();
  };
  const suggest = (slug: string, reason: string, mode: "read" | "write" = "read") => {
    const agent = state.installedAgents.find(a => a.slug === slug && a.mode === mode && !a.manifestError);
    if (!agent || agentSuggestions.some(a => a.agentSlug === slug)) return;
    agentSuggestions.push({ agentSlug: slug, agentName: agent.name, mode, scopes: agent.scopes, confidence: 1, reason });
  };
  const decisions = state.runs.filter(r => briefTenantRun(r, tenant) && runNeedsDecision(r));
  for (const r of decisions.slice(0, 5)) {
    parts.push(`- ${r.agentSlug} · ${chatRunStatus(r)} · run ${r.id}. Open Runs to review.`);
  }
  if (decisions.length > 5) parts.push("Open Runs for additional decisions.");
  const from = new Date(now - day).toISOString();
  const to = new Date(now).toISOString();
  await checked();
  // Drift checks the current connection again. Cap it to this turn's grants
  // as well, since an empty resource list means every tracked resource.
  const resources = [...DRIFT_TRACKED_RESOURCES].filter(resource =>
    definitionForResource(resource).scopes.every(scope => ctx.grantedScopes.has(scope)));
  const history = resources.length
    ? await ctx.getDriftTimeline({ tenantId: tenant.id, resources, from, to, limit: driftTimelineLimit }).catch(() => undefined)
    : undefined;
  await checked();
  if (history?.tenantId === tenant.id) {
    const entries = history.entries.filter(e => resources.includes(e.resource) &&
      e.changeKind !== "baseline" && !e.timestampOnly && Date.parse(e.capturedAt) > now - day && Date.parse(e.capturedAt) <= now);
    const counts = new Map<string, number>();
    for (const entry of entries) counts.set(entry.resource, (counts.get(entry.resource) ?? 0) + 1);
    const truncated = history.hasMore || history.historyTruncated;
    const summary = truncated && !entries.length
      ? "The history is truncated, so the change count is inconclusive"
      : `${truncated ? "At least " : ""}${entries.length} recorded configuration difference${plural(entries.length)}`;
    parts.push("Changes · " + summary +
      (entries.length ? " (" + [...counts].map(([key,n]) => key + " " + n).join(", ") + ")" : "") +
      ". Capture times can differ from change times. Open Changes for the recorded evidence." +
      (resources.length < DRIFT_TRACKED_RESOURCES.size || truncated || history.omittedResources?.length ? " Coverage is incomplete." : ""));
    if (entries.length) suggest("tenant-change-audit", "Check recent directory activity alongside the local changes.");
  } else parts.push("Local change history unavailable. Check access in Connections and open Changes.");
  if (intent === "local") {
    parts.push("This summary uses saved activity. Choose Investigate now in a new chat for live checks.");
    return { content: parts.join("\n\n"), agentSuggestions };
  }
  const read = async (label: string, resource: "directoryAudits" | "signIns" | "users", path: string, select: string, filter: string) => {
    const scopes = resource === "users" ? ["User.Read.All", "AuditLog.Read.All"] : ["AuditLog.Read.All"];
    if (scopes.some(scope => !ctx.grantedScopes.has(scope))) {
      parts.push(label + " unavailable. Check " + scopes.join(" and ") + " in Connections.");
      return [];
    }
    const step = steps.start({ kind: "tool", origin: "graph", originLabel: "Microsoft Graph", title: label });
    await checked();
    const graph = await ctx.graphForScopes(scopes).catch(() => undefined);
    await checked();
    const page = await graph?.request({ method: "GET", path, query: { $top: String(livePageLimit), $select: select, $filter: filter }, signal: ctx.signal })
      .catch(() => undefined);
    await checked();
    if (!row(page) || !Array.isArray(page.value)) {
      steps.finish(step, { status: "failed", detail: "Check access in Connections." });
      parts.push(label + " unavailable. Check the connection and permissions, then try again.");
      return [];
    }
    const seen = new Set<string>();
    const rows = page.value.slice(0, livePageLimit).filter(row).filter(item => {
      if (typeof item.id !== "string" || !item.id || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
    const partial = !!page["@odata.nextLink"] || page.value.length !== rows.length;
    sources.push({ label, resource, source: "live", rows: rows.length, path, refreshedAt: to, pages: 1, pageLimitReached: partial });
    steps.finish(step, { detail: rows.length + " sampled" + (partial ? " · incomplete" : "") });
    if (partial) parts.push(label + " coverage is incomplete. Only the first page was sampled.");
    if (!rows.length) parts.push(label + " returned no usable records. Check coverage in Entra.");
    return rows;
  };
  parts.push("Live checks · " + from + " to " + to + ". Up to 50 records per source. Observations alone cannot establish cause.");
  const inWindow = (v: unknown) => observed(v, now) && Date.parse(v) >= now - day;
  const events = await read("Sign-ins", "signIns", "/auditLogs/signIns", "id,createdDateTime,status",
    `createdDateTime ge ${from} and createdDateTime le ${to}`);
  const codes = events.flatMap(e => inWindow(e.createdDateTime) && row(e.status) &&
    typeof e.status.errorCode === "number" && Number.isSafeInteger(e.status.errorCode) && e.status.errorCode >= 0 ? [e.status.errorCode] : []);
  if (events.length) {
    const failed = codes.filter(code => code > 0);
    const policy = failed.filter(code => code === 53000).length;
    parts.push(`Sign-ins · ${failed.length} failure${plural(failed.length)} in ${codes.length} usable event${plural(codes.length)}. ${events.length - codes.length} excluded. ${policy} reported device noncompliance (53000).`);
    if (failed.length) suggest("sign-in-failure-explainer", "Investigate the sampled sign-in failures with a fresh report.");
    if (policy) suggest("compliance-overview", "Compare reported noncompliance with current Intune posture.");
  }
  const audits = await read("Directory audits", "directoryAudits", "/auditLogs/directoryAudits", "id,activityDateTime,result",
    `activityDateTime ge ${from} and activityDateTime le ${to}`);
  if (audits.length) {
    const valid = audits.filter(e => inWindow(e.activityDateTime) && (e.result === "success" || e.result === "failure"));
    const failed = valid.filter(e => e.result === "failure").length;
    parts.push(`Directory audits · ${failed} failure${plural(failed)} in ${valid.length} known outcome${plural(valid.length)}. ${audits.length - valid.length} excluded.`);
    if (failed) suggest("tenant-change-audit", "Review the failed directory operations.");
  }
  const agent = state.installedAgents.find(a => a.slug === "stale-guest-cleanup" && a.mode === "write" && !a.manifestError);
  const threshold = agent?.settings?.inactiveDays ?? 90;
  if (typeof threshold === "number" && Number.isSafeInteger(threshold) && threshold > 0 && threshold <= 3650) {
    const guests = await read("Enabled guests", "users", "/users", "id,userType,accountEnabled,signInActivity",
      "userType eq 'Guest' and accountEnabled eq true");
    const dates = guests.flatMap(g => {
      const t = row(g.signInActivity) && g.signInActivity.lastSignInDateTime;
      return g.userType === "Guest" && g.accountEnabled === true && observed(t, now) ? [Date.parse(t)] : [];
    });
    const stale = dates.filter(t => t <= now - threshold * day).length;
    if (guests.length) parts.push(`Guest review · ${stale} of ${guests.length} sampled account${plural(guests.length)} had a last sign-in attempt at least ${threshold} day${plural(threshold)} ago. ${guests.length - dates.length} had insufficient evidence. This check looks beyond the 24-hour window.`);
    if (stale) {
      if (!agent) parts.push("Review guest activity in Entra or install Stale guest cleanup.");
      else if (state.runs.some(r => briefTenantRun(r, tenant) && r.agentSlug === agent.slug &&
          (runNeedsDecision(r) || r.status === "running" || r.status === "queued"))) {
        parts.push("Guest cleanup is already active or needs review. Open Runs before starting another plan.");
      } else suggest(agent.slug, "Review up to 50 eligible guests in a fresh plan. It can include accounts outside this sample. Check each target.", "write");
    }
  } else parts.push("Review the inactivity threshold in Stale guest cleanup before checking guests.");
  await checked();
  parts.push(agentSuggestions.length
    ? "No changes were made. Review each suggested workflow before starting it. Every write needs your approval."
    : "No changes were made. No matching workflow was suggested from this sample. Review coverage before drawing conclusions.");
  return { content: parts.join("\n\n"), sources, agentSuggestions };
}
