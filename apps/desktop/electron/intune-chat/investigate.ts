import type { ChatDataTable, IntuneChatSource, IntuneChatMessage } from "@openadminos/agent-sdk";
import type { ChatStepRecorder } from "./chat-steps.js";
import { asksHowTo, definitionForResource, planChatContext } from "./planner.js";
import type { IntuneChatToolContext } from "./tools.js";

interface Investigation { group?: string; days?: number }
type Answer = Pick<IntuneChatMessage, "content" | "sources" | "dataTables">;
const groupName = /^[\p{L}\p{N}][\p{L}\p{N} ._'&()-]{0,119}$/u;
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const guid = (x: unknown): string | undefined =>
  typeof x === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(x) ? x.toLowerCase() : undefined;
const identifier = (x: unknown): string => typeof x === "string" && /^[a-z0-9_-]{1,128}$/i.test(x) ? x : "";
const maxPage = 50;

const dayWindow = /^(?:(?:over|in|during|for|within)\s+)?(?:the\s+)?(?:last|past)\s+([1-9]\d?)\s+days?\b/i;
const rollout = /^after\s+(?:(?:our|the|a)\s+)?(?:device\s+)?(?:rollout|deployment)\b/i;

// Route by the audience in the main clause, independent of how an admin
// describes a membership change. "After we moved Alex from group A to group
// B" supplies context. "After the rollout in group A" limits the audience.
// This test can request clarification. Only the complete grammar below can
// authorize a lookup.
function hasGroupAudience(text: string, followsSubject: boolean): boolean {
  // Keep quoted names, dotted UPNs, hostnames and initials such as J. and U.S.
  // intact. A period after "group" still ends the sentence.
  const tokens = text.toLowerCase().match(/"[^"]*"|[^\s,;:?!()]+|[,;:?!()]/g) ?? [];
  const words = tokens.flatMap(token => token.endsWith(".") && !/^(?:\p{L}\.)+$/u.test(token)
    ? [token.slice(0, -1), "."] : [token]);
  let start = 0;
  for (let i = 0; i <= words.length; i++) {
    if (i < words.length && !/^[.;?!]$/.test(words[i]!)) continue;
    if (i > start && sentenceHasGroupAudience(words.slice(start, i), start === 0 && followsSubject)) return true;
    start = i + 1;
  }
  return false;
}

// A separate statement about membership can come before or after a question.
// Only the question itself and explicit scope fragments constrain the lookup.
function sentenceHasGroupAudience(words: string[], followsSubject: boolean): boolean {
  const text = words.join(" ");
  const command = /^(?:please )?(?:restrict|limit|filter|scope|focus|check|include|use|exclude|investigate|diagnose|correlate)\b/.test(text);
  const fragment = /^(?:only |just )?(?:for|in|within|of|across|among|from|groups?)\b/.test(text);
  if (!followsSubject && !command && !fragment && !/\bsign[ -]?ins?\b/i.test(text)) return false;
  let inContext = false;
  let scoped = command || /^(?:(?:only|just) )?(?:the )?(?:entra )?groups?(?: |$)/.test(text);
  for (const [i, word] of words.entries()) {
    // A comma closes a leading context clause but can also separate group names.
    if (/^(?::|why|investigate|diagnose|correlate)$/.test(word) || (inContext && word === ",")) {
      inContext = false;
      scoped = false;
      continue;
    }
    if (inContext) continue;
    // A nonrestrictive relative clause or appositive describes the person.
    // "Within minutes of" refers to elapsed time.
    if ((word === "," && /^(?:who|whose|whom|which|(?:an? )?(?:member|owner) of)\b/.test(words.slice(i + 1, i + 4).join(" "))) ||
        (word === "within" && /^(?:\d+ )?(?:seconds?|minutes?|hours?|days?) of\b/.test(words.slice(i + 1, i + 4).join(" ")))) {
      inContext = true;
      scoped = false;
      continue;
    }
    if (/^(?:after|before|since|following|when|while|once|upon|because|during|now|though|although|despite|if|unless|as|until|whereas)$/.test(word)) {
      // Only a supported time or rollout phrase can end before a further
      // restriction. Other subordinate clauses stay together until punctuation.
      const phrase = words.slice(i, i + 5).join(" ");
      inContext = !rollout.test(phrase) && !dayWindow.test(phrase);
      scoped = false;
    } else if (word === "group" || word === "groups") {
      if (scoped && !/^(?:polic(?:y|ies)|memberships?)$/.test(words[i + 1] ?? "")) return true;
      scoped = false;
    } else if (/^(?:for|in|within|of|across|among|from)$/.test(word)) {
      scoped = words[i - 1] !== "sign";
    } else if (command && /^(?:to|on|by)$/.test(word)) {
      scoped = true;
    } else if (/^(?:with|to|on|by|which|what)$/.test(word)) {
      scoped = false;
    }
  }
  return false;
}

export function planSignInInvestigation(question: string): Investigation | undefined {
  if (!/\bsign[ -]?ins?\b/i.test(question) || !/\b(fail(?:s|ures?|ed|ing)?|blocked|denied)\b/i.test(question) ||
      !/\b(investigate|diagnose|correlate|why|rollout)\b/i.test(question) ||
      !/\b(groups?|rollout|deployment)\b/i.test(question) ||
      asksHowTo(question) || planChatContext(question).hasWriteIntent) return;
  // Match a whole supported request. Removing arbitrary modifiers could
  // silently widen "on Monday" or "only Alex" to every member and day.
  const normalized = question.trim().replace(/[.?!]+$/, "");
  const subject = /^(?:please\s+)?(?:(?:investigate|diagnose|correlate)\s+(?:why\s+)?|why\s+)(?:(?:did|do|are|were|have)\s+)?(?:(?:failed|blocked|denied)\s+sign[ -]?ins?|sign[ -]?ins?\s+(?:(?:are|were|have|start|started|been)\s+)*(?:fail(?:s|ures?|ed|ing)?|blocked|denied))\s+/i;
  const target = /^(?:(?:for|in|of)\s+)?(?:the\s+)?(?:entra\s+)?group\s+(?:"([^"]+)"|([\p{L}\p{N}_-]+))(?=\s|$)/iu;
  const suffixTarget = /^(?:for|in|of)\s+the\s+(?:"([^"]+)"|([\p{L}\p{N}_-]+))\s+group(?=\s|$)/iu;
  let remaining = normalized.replace(subject, "");
  const followsSubject = remaining !== normalized;
  if (!hasGroupAudience(remaining, followsSubject)) {
    if (/\bgroups?\b/i.test(normalized) || !followsSubject) return;
    // Ask before reads for an unlabeled audience like “for Finance
    // after the device rollout”.
    const audience = /^for\s+(?:"\p{L}+(?:\s+\p{L}+)*"|(?!me\b|us\b)\p{L}+)\s+after\s+(?:(?:our|the|a)\s+)?device\s+(?:rollout|deployment)$/iu;
    return audience.test(remaining) ? {} : undefined;
  }
  if (!followsSubject) return {};
  const plan: Investigation = {};
  let sawRollout = false;
  while (remaining) {
    const prefix = target.exec(remaining);
    const group = prefix ?? suffixTarget.exec(remaining);
    const range = dayWindow.exec(remaining);
    const context = rollout.exec(remaining);
    if (group && !plan.group) {
      const name = group[1] ?? group[2];
      if (!name || !groupName.test(name)) return {};
      // “For the group in the last 7 days” has no name. Require quotes
      // for literal names that otherwise denote a range or a description.
      if (!group[1] && /^(?:in|over|during|for|within|the|after)$/i.test(name)) return {};
      if (!prefix && !group[1] && /^(?:this|that|same|other|affected|entra|device|user|security|dynamic)$/i.test(name)) return {};
      plan.group = name;
    } else if (range && !plan.days && Number(range[1]) <= 30) {
      plan.days = Number(range[1]);
    } else if (context && !sawRollout) {
      sawRollout = true;
    } else return {};
    remaining = remaining.slice((group ?? range ?? context)![0].length).trimStart();
  }
  return plan;
}

// A closed sequence. Nothing in a row or model response becomes a path, scope,
// nextLink, command, permission request or tool. No continuation after a lost lease.
export async function investigateSignIns(
  plan: Investigation, ctx: IntuneChatToolContext, steps: ChatStepRecorder, now: Date, assertCurrent: () => Promise<void>,
): Promise<Answer> {
  const sources: IntuneChatSource[] = [];
  const checked = async () => {
    ctx.signal?.throwIfAborted();
    await assertCurrent();
    ctx.signal?.throwIfAborted();
  };
  await checked();
  if (!plan.group || !groupName.test(plan.group) || !plan.days || !Number.isInteger(plan.days) || plan.days < 1 || plan.days > 30) {
    return { content: 'Which exact Entra group and how many days (1–30) should I check? This check covers the whole group and date range. Remove extra filters and include both, for example “Investigate sign-in failures for group "Finance" over the last 7 days”. I’ll check live membership and sign-ins, then available device and policy history on this device. No data was read.' };
  }
  const required = ["GroupMember.Read.All", "AuditLog.Read.All"];
  const missing = required.filter(scope => !ctx.grantedScopes.has(scope));
  if (!ctx.tenantId || missing.length) {
    return { content: "Connect the organization’s Entra group and sign-in services in Settings. Missing access includes " + (missing.join(", ") || "the active organization") + ". No data was read." };
  }
  const from = new Date(now.getTime() - plan.days * 86_400_000).toISOString();
  const to = now.toISOString();
  const inWindow = (t: unknown): t is string => typeof t === "string" && Date.parse(t) >= Date.parse(from) && Date.parse(t) <= now.getTime();
  const read = async (label: string, resource: "groups" | "signIns", path: string, select: string, filter?: string, cap = maxPage) => {
    const id = steps.start({ kind: "tool", origin: "graph", originLabel: "Microsoft Graph", title: label });
    const query = { $select: select, $top: String(cap), ...(filter ? { $filter: filter } : {}) };
    const scope = resource === "groups" ? "GroupMember.Read.All" : "AuditLog.Read.All";
    try {
      await checked();
      const graph = await ctx.graphForScopes([scope]);
      await checked();
      const body = await graph.request({ method: "GET", path, query, signal: ctx.signal });
      await checked();
      if (!record(body) || !Array.isArray(body.value)) throw Error("Invalid collection");
      const rows = body.value.slice(0, cap).filter(record);
      const partial = !!body["@odata.nextLink"] || rows.length !== body.value.length;
      sources.push({ resource, label, rows: rows.length, pages: 1, pageLimitReached: partial, source: "live", path, refreshedAt: to });
      steps.finish(id, { detail: rows.length + " rows · 1 page · limit " + cap + (partial ? " · incomplete" : "") });
      return { rows, partial };
    } catch {
      steps.finish(id, { status: "failed", detail: "Read unavailable. Check the connection and permissions." });
      await checked();
      return undefined;
    }
  };
  const groups = await read("Resolve group", "groups", "/groups", "id,displayName", "displayName eq '" + plan.group.replaceAll("'", "''") + "'", 2);
  if (!groups) return { sources, content: "Could not read the group. Check the Entra group connection and try again." };
  const group = groups.rows[0];
  const groupId = guid(group?.id);
  if (!groupId || groups.partial || groups.rows.length !== 1 || typeof group?.displayName !== "string" ||
      group.displayName.toLowerCase() !== plan.group.toLowerCase()) {
    return { sources, content: "I could not identify one exact group. Check for duplicate names in Entra and use a unique display name. No sign-ins were read." };
  }
  const members = await read("Read current transitive members", "groups", "/groups/" + groupId + "/transitiveMembers", "id");
  if (!members) return { sources, content: "Group membership was unavailable. Check Entra group access. No sign-ins were read." };
  const ids = new Set(members.rows.map(row => guid(row.id)).filter((id): id is string => !!id));
  if (!ids.size) return { sources, content: "No usable member IDs in the first page. Check group membership and visibility in Entra. No sign-ins were read." };
  const events = await read("Sample sign-ins in the requested period", "signIns", "/auditLogs/signIns",
    "id,createdDateTime,userId,status,deviceDetail,conditionalAccessStatus", "createdDateTime ge " + from + " and createdDateTime le " + to);
  if (!events) return { sources, content: "Could not read sign-ins. Check the Entra sign-in log license, retention and AuditLog.Read.All access. No conclusions were drawn." };
  let partial = members.partial || events.partial || ids.size !== members.rows.length;
  const seen = new Set<string>();
  const failures = events.rows.flatMap(row => {
    const user = guid(row.userId);
    if (!user || !inWindow(row.createdDateTime)) { partial = true; return []; }
    if (!ids.has(user)) return [];
    const event = identifier(row.id);
    const code = record(row.status) ? row.status.errorCode : undefined;
    if (!event || seen.has(event) || typeof code !== "number" || !Number.isSafeInteger(code) || code < 0) { partial = true; return []; }
    seen.add(event);
    if (!code) return [];
    const device = record(row.deviceDetail) ? guid(row.deviceDetail.deviceId) : undefined;
    return [{ event, time: new Date(row.createdDateTime).toISOString(), code, device, ca: identifier(row.conditionalAccessStatus) || "unknown" }];
  });
  const scope = from + " to " + to + " · current membership of " + groupId;
  const summary = failures.length + (failures.length === 1 ? " failed sign-in among " : " failed sign-ins among ") + seen.size + " linked events. I checked " + ids.size +
    " current member IDs and " + events.rows.length + " tenant events (one page each, up to 50). " + scope +
    ". Membership at sign-in and the start of the rollout are unknown.";
  if (!failures.length) return { sources, content: summary + " Coverage may be incomplete. Try a shorter period or check the group in Entra sign-in logs." };
  const step = steps.start({ kind: "tool", title: "Compare saved device posture and policy changes", origin: "device", originLabel: "On device" });
  await checked();
  const deviceIds = [...new Set(failures.flatMap(f => f.device ? [f.device] : []))];
  const posture = new Map<string, string>();
  const notes: string[] = [];
  if (deviceIds.length && ctx.grantedScopes.has("DeviceManagementManagedDevices.Read.All")) {
    const status = ctx.store.getGraphCacheStatus(ctx.tenantId, [definitionForResource("managedDevices")])[0];
    if (status?.refreshedAt && Date.parse(status.refreshedAt) > 0 && !status.notGrantedService && !status.lastError && !status.accessDenial) {
      const devices = ctx.store.queryGraphCache({ tenantId: ctx.tenantId, resource: "managedDevices",
        filters: [{ field: "azureADDeviceId", op: "in", value: deviceIds.slice(0, 20) }], limit: 50 });
      const truncated = !!status.pageLimitReached || deviceIds.length > 20 || devices.totalCount > devices.rows.length;
      partial ||= truncated;
      sources.push({ resource: "managedDevices", label: "Device posture", source: "cache", rows: devices.rows.length,
        refreshedAt: status.refreshedAt, pageLimitReached: truncated });
      for (const { row } of devices.rows) {
        const key = record(row) && guid(row.azureADDeviceId);
        if (!key || !deviceIds.includes(key) || !record(row)) continue;
        posture.set(key, posture.has(key) || truncated ? "ambiguous" : identifier(row.complianceState) || "unknown");
      }
      notes.push("Device snapshot " + status.refreshedAt + " (up to 20 device IDs and 50 records).");
    } else notes.push("Device snapshot unavailable. Refresh managed devices in Data.");
  } else notes.push(deviceIds.length ? "Intune device access unavailable." : "No device IDs were available to link.");
  if (failures.some(f => !f.device || !posture.has(f.device))) notes.push("Some events have no matching device evidence.");
  const tables: ChatDataTable[] = [];
  if (ctx.grantedScopes.has("Policy.Read.All")) {
    await checked();
    const history = await ctx.getDriftTimeline({ tenantId: ctx.tenantId, resources: ["conditionalAccessPolicies"], from, to, limit: 50 }).catch(() => undefined);
    await checked();
    if (history && history.tenantId === ctx.tenantId && !history.omittedResources?.length) {
      const changes = history.entries.slice(0, 50).filter(e => e.resource === "conditionalAccessPolicies" && !e.timestampOnly && inWindow(e.capturedAt));
      const truncated = !!history.historyTruncated || history.hasMore || history.entries.length > 50;
      sources.push({ resource: "conditionalAccessPolicies", source: "cache", label: "Policy change history", rows: changes.length, pageLimitReached: truncated });
      const first = Math.min(...failures.map(f => Date.parse(f.time)));
      const before = changes.filter(e => Date.parse(e.capturedAt) <= first).length;
      notes.push(changes.length + " recorded Conditional Access changes in the period, " + before +
        " captured by the first sampled failure. " + (truncated ? "History is incomplete. " : "") + "Capture time may differ from enforcement time.");
      if (changes.length) tables.push({ resource: "conditionalAccessPolicies", filters: "Recorded changes · " + scope, totalCount: changes.length,
        columns: ["Captured", "Change", "Policy ID", "Record"], partial: truncated, refreshedAt: changes[0]!.capturedAt,
        rows: changes.map(e => [e.capturedAt, e.changeKind, identifier(e.graphId) || "unknown", identifier(e.id) || "unknown"]) });
    } else notes.push("Policy history unavailable. Check Changes for this organization.");
  } else notes.push("Conditional Access policy history requires Policy.Read.All.");
  await checked();
  steps.finish(step, { detail: posture.size + " linked device IDs · counting recorded changes only" });
  tables.unshift({ resource: "signIns", source: "live", filters: scope, totalCount: failures.length, partial, refreshedAt: to,
    columns: ["Sign-in", "Time", "Error", "Conditional Access", "Device ID", "Cached compliance"],
    rows: failures.map(f => [f.event, f.time, String(f.code), f.ca, f.device ?? "unknown", f.device && posture.get(f.device) || "unknown"]) });
  const compliance = failures.filter(f => f.code === 53000);
  if (compliance.length) notes.push(compliance.length + (compliance.length === 1 ? " event reported " : " events reported ") + "device noncompliance (53000). " +
    compliance.filter(f => f.device && posture.get(f.device) === "compliant").length +
    " linked to a compliant device in the saved snapshot. A different snapshot cannot establish posture at sign-in.");
  return { sources, dataTables: tables, content: [summary, partial ? "Coverage is incomplete." : "Log retention may limit coverage.", ...notes,
    "The sample cannot establish a rollout cause. Compare policy results, device registration and authentication details for the listed event IDs in Entra."].join("\n\n") };
}
