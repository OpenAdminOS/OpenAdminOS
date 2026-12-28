import { missingPartsForScopes, partLabel, type ChatDataTable, type GraphCacheResourceKind, type IntuneChatMessage, type IntuneChatSource } from "@openadminos/agent-sdk";
import type { ChatStepRecorder } from "./chat-steps.js";
import { asksHowTo, definitionForResource, planChatContext } from "./planner.js";
import type { IntuneChatToolContext } from "./tools.js";

type Plan = { name?: string; id?: string };
type Answer = Pick<IntuneChatMessage, "content" | "sources" | "dataTables">;
type Row = Record<string, unknown>;
type Page = { rows: Row[]; partial: boolean };
const record = (value: unknown): value is Row => typeof value === "object" && !!value && !Array.isArray(value);
const guid = (value: unknown) => typeof value === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value) &&
  value !== "00000000-0000-0000-0000-000000000000" ? value.toLowerCase() : undefined;
const deviceName = /^[\p{L}\p{N}][\p{L}\p{N} ._'()-]{0,119}$/u;
const clarify = 'Which device should I check? Use one exact Intune name, for example “Why is device "FIN-05" noncompliant?” or “Investigate compliance for Intune device ID <GUID>”. Remove extra filters. No data was read.';

// Consume the entire request. Never reduce "A and B" or "A last week" to a lookup for A.
export function planDeviceInvestigation(question: string): Plan | undefined {
  const q = question.trim().replace(/[.?!]+$/, "").replace(/^(?:(?:can|could|would) you )?(?:please )?/i, "");
  if (!/\b(?:non[ -]?compliant|non[ -]?compliance|not compliant|compliance)\b/i.test(q) ||
      !/\b(?:why|diagnose|investigate|correlate)\b/i.test(q) ||
      /\bsign[ -]?ins?\b/i.test(q) || asksHowTo(q) || planChatContext(q).hasWriteIntent) return;
  const target = /^why is (.+?) (?:marked (?:as )?)?(?:non[ -]?compliant|not compliant)$/i.exec(q)?.[1] ??
    /^(?:diagnose|investigate|correlate) (?:device )?(?:non[ -]?compliance|compliance(?: (?:failure|issues?))?) (?:of|for|on) (.+)$/i.exec(q)?.[1] ??
    /^(?:diagnose|investigate) why (.+?) is (?:non[ -]?compliant|not compliant)$/i.exec(q)?.[1];
  if (!target) {
    if (/\bwhy is .+(?:non[ -]?compliant|not compliant)\b/i.test(q) ||
        /^(?:diagnose|investigate|correlate) (?:device )?(?:non[ -]?compliance|compliance)\b.*\bdevice\b/i.test(q)) return {};
    return;
  }
  const id = /^(?:intune |managed )?device id\s+(.+)$/i.exec(target);
  if (id) return guid(id[1]) ? { id: guid(id[1]) } : {};
  // A collection isn't a device called "groups". Quoting the name or using
  // "device named" stays explicit even for names that are ordinary nouns.
  if (/^(?:the )?(?:intune |managed )?device (?:groups?|collections?|categories|profiles|policies|types|platforms|filters)(?:\s|$)/i.test(target)) return;
  const name = target.replace(/^(?:the )?(?:intune |managed )?device(?: named)? /i, "");
  const quoted = /^"([^"]+)"$/.exec(name);
  if (quoted) return deviceName.test(quoted[1]!) ? { name: quoted[1] } : {};
  if (/^(?:it|that|this|my|our|the|a|an|all|same|previous|last|(?:\w+ )?(?:device|laptop|computer|machine|PC|phone|policy))$/i.test(name)) return {};
  if (guid(name)) return { id: guid(name) };
  if (deviceName.test(name) && !/\s/.test(name) && (name !== target || /[-_.\d]/.test(name))) return { name };
  if (name !== target || target.startsWith('"') || /^[^\s\d_.-]*[\d_.-]\S*\s+(?:and|or)\b/i.test(target)) return {};
  // Fleet descriptions can include versions and trailing filters. Leave
  // the whole question, including a quoted group name, to ordinary Chat.
  if (/(?:^|\s)(?:devices|laptops|computers|machines|PCs|phones|endpoints|desktops|workstations|tablets|servers|Macs|iPads|iPhones)\b/i.test(target)) return;
  if (/["\d_.-]/.test(target)) return {};
  return;
}

const label = (value: unknown) => typeof value === "string" && value.trim()
  ? value.replace(/[\p{C}]+/gu, " ").trim().slice(0, 100) : "unknown";
const code = (v: unknown) => typeof v === "string" && /^[a-z][a-z0-9_-]{0,44}$/i.test(v) ? v : "unknown";
const time = (v: unknown) => typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) && Date.parse(v) > 0
  ? new Date(v).toISOString() : "unknown";
const flag = (v: unknown) => v === true ? "yes" : v === false ? "no" : "unknown";
const issue = (state: unknown) => /^(?:noncompliant|conflict|error|failed)$/i.test(code(state));
function issueSummary(rows: Row[]): string {
  const states = rows.map(row => code(row.state).toLowerCase());
  return ["noncompliant", "error", "conflict", "failed"].flatMap(state => {
    const count = states.filter(s => s === state).length;
    const suffix = count > 1 && (state === "error" || state === "conflict") ? "s" : "";
    return count ? [count + " " + state + suffix] : [];
  }).join(" · ");
}
const root = "/deviceManagement/managedDevices";
const select = "id,deviceName,azureADDeviceId,complianceState,lastSyncDateTime,partnerReportedThreatState";
const maxPolicies = 4;

// One live page per source, up to four failed policies. Only validated Intune GUIDs
// reach resource paths. Graph continuation links and evidence text never drive calls.
export async function investigateDevice(
  plan: Plan, ctx: IntuneChatToolContext, steps: ChatStepRecorder, now: Date, assertCurrent: () => Promise<void>,
): Promise<Answer> {
  const checked = async () => {
    ctx.signal?.throwIfAborted();
    await assertCurrent();
    ctx.signal?.throwIfAborted();
  };
  await checked();
  const id = guid(plan.id);
  if (!ctx.tenantId || (plan.id !== undefined ? !id || plan.name !== undefined : !plan.name || !deviceName.test(plan.name))) {
    return { content: clarify };
  }
  const sources: IntuneChatSource[] = [];
  const tables: ChatDataTable[] = [];
  const notes: string[] = [];
  const gaps: string[] = [];
  const stamp = now.toISOString();
  const read = async (resource: GraphCacheResourceKind, title: string, path: string, limit: number,
    query: Record<string, string> = {}): Promise<Page | undefined> => {
    const scopes = definitionForResource(resource).scopes;
    const missing = scopes.filter(scope => !ctx.grantedScopes.has(scope));
    if (missing.length) {
      const parts = missingPartsForScopes(missing, ctx.grantedScopes, resource === "entraDevices" ? ["entra"] : []);
      gaps.push(title + " requires " + missing.join(", ") + ". Check all permissions for " +
        (parts.map(partLabel).join(", ") || "the service") + " in Connections.");
      return;
    }
    const step = steps.start({ kind: "tool", origin: "graph", originLabel: "Microsoft Graph", title });
    // Transport failures leave a documented gap. A failed authority check must
    // terminate the investigation even if the original account returns later.
    await checked();
    const graph = await ctx.graphForScopes([...scopes]).catch(() => undefined);
    await checked();
    const body = await graph?.request({ method: "GET", path, query: limit ? { ...query, $top: String(limit) } : query, signal: ctx.signal })
      .catch(() => undefined);
    await checked();
    if (!record(body) || (limit && !Array.isArray(body.value))) {
      steps.finish(step, { status: "failed", detail: "Read failed. Check access and try again." });
      gaps.push(title + " unavailable. Check access or retry later.");
      return;
    }
    const values: unknown[] = limit ? body.value as unknown[] : [body];
    const rows = values.slice(0, limit || 1).filter(record);
    const partial = body["@odata.nextLink"] != null || rows.length !== values.length;
    sources.push({ resource, source: "live", label: title, path, rows: rows.length, pages: 1, refreshedAt: stamp, pageLimitReached: partial });
    if (partial) gaps.push(title + " returned incomplete results.");
    steps.finish(step, { detail: rows.length + (rows.length === 1 ? " record" : " records") + (partial ? " · incomplete" : "") });
    return { rows, partial };
  };
  const lookup = id
    ? await read("managedDevices", "Intune device", root + "/" + id, 0, { $select: select })
    : await read("managedDevices", "Intune device", root, 2, { $select: select, $filter: "deviceName eq '" + plan.name!.replaceAll("'", "''") + "'" });
  if (!lookup) return { sources, content: gaps.join(" ") + " The device could not be verified. No other sources were read." };
  const device = lookup.rows[0];
  const managedId = guid(device?.id);
  if (!device || !managedId || lookup.partial || lookup.rows.length !== 1 || (id ? managedId !== id :
    typeof device.deviceName !== "string" || device.deviceName.toLowerCase() !== plan.name!.toLowerCase())) {
    return { sources, content: "I could not identify one exact Intune device. Check the name or use “Investigate compliance for Intune device ID <GUID>”. No other sources were read." };
  }
  const path = root + "/" + managedId;
  const directoryId = guid(device.azureADDeviceId);
  const table = (resource: GraphCacheResourceKind, columns: string[], rows: string[][], partial: boolean) => {
    if (rows.length) tables.push({ source: "live", resource, columns, rows, partial, refreshedAt: stamp,
      filters: "Intune device " + managedId, totalCount: rows.length });
  };
  const policies = await read("deviceCompliancePolicies", "Compliance policies", path + "/deviceCompliancePolicyStates", 20,
    { $select: "id,displayName,state" });
  const affectedSettings: Row[] = [];
  if (policies) {
    const failures = policies.rows.filter(row => issue(row.state));
    const details: string[][] = [];
    if (failures.length > maxPolicies) gaps.push("Only the first four failing policies were checked for setting details.");
    let incomplete = policies.partial || failures.length > maxPolicies;
    for (const [index, policy] of failures.entries()) {
      const policyId = guid(policy.id);
      const prefix = [label(policy.displayName), policyId ?? "unknown", code(policy.state)];
      if (index >= maxPolicies) {
        details.push([...prefix, "Not checked", "unknown"]);
        continue;
      }
      if (!policyId || policies.rows.filter(p => guid(p.id) === policyId).length !== 1) {
        gaps.push("A policy had no unique ID. Its settings were skipped.");
        details.push([...prefix, "No unique policy ID", "unknown"]);
        incomplete = true;
        continue;
      }
      // Intune rejects $select here. Only persist labels and states for affected settings.
      const page = await read("deviceCompliancePolicies", "Compliance settings", path + "/deviceCompliancePolicyStates/" + policyId + "/settingStates", 25);
      const affected = page?.rows.filter(row => issue(row.state)) ?? [];
      incomplete ||= !page || page.partial || !affected.length;
      if (!affected.length) {
        if (page) gaps.push("Intune returned no affected setting for at least one policy with an issue.");
        details.push([...prefix, page ? "No affected setting returned" : "Unavailable", "unknown"]);
      }
      for (const row of affected) {
        affectedSettings.push(row);
        details.push([...prefix, label(row.settingName || row.setting), code(row.state)]);
      }
    }
    table("deviceCompliancePolicies", ["Policy", "Policy ID", "Policy state", "Setting", "Setting state"], details, incomplete);
    notes.push("Intune compliance policies · " + policies.rows.length + " checked · " +
      (issueSummary(failures) || "no reported failures, conflicts or errors") + ".");
  }
  const config = await read("deviceConfigurations", "Configuration deployments", path + "/deviceConfigurationStates", 20,
    { $select: "id,displayName,state" });
  if (config) {
    const affected = config.rows.filter(row => issue(row.state));
    notes.push("Configuration deployments · " + affected.length + " of " + config.rows.length + " reported an issue.");
    table("deviceConfigurations", ["Profile", "Profile ID", "State"], affected.map(r => [label(r.displayName), guid(r.id) ?? "unknown", code(r.state)]), config.partial);
  }
  const identifiers = new Set([managedId, ...(directoryId ? [directoryId] : [])]);
  const events = await read("autopilotEvents", "Autopilot deployment history", "/deviceManagement/autopilotEvents", 10,
    { $select: "id,deviceId,deploymentState,eventDateTime,deploymentStartDateTime,deploymentEndDateTime",
      $filter: [...identifiers].map(value => "deviceId eq '" + value + "'").join(" or ") });
  if (events) {
    const matches = events.rows.filter(row => identifiers.has(guid(row.deviceId) ?? ""));
    if (matches.length !== events.rows.length) gaps.push("Unmatched deployment events were discarded.");
    notes.push("Autopilot deployment events matched to this device · " + matches.length + ".");
    table("autopilotEvents", ["Matched ID", "Event", "Deployment", "Started", "Ended"], matches.map(row => [
      guid(row.deviceId)!, time(row.eventDateTime), code(row.deploymentState), time(row.deploymentStartDateTime), time(row.deploymentEndDateTime),
    ]), events.partial || matches.length !== events.rows.length);
  }
  if (!directoryId) {
    gaps.push("Intune returned no usable Entra device ID. Registration and Defender alerts could not be linked.");
  } else {
    const registration = await read("entraDevices", "Entra registration", "/devices", 2,
      { $select: "id,deviceId,accountEnabled,trustType,isManaged,isCompliant", $filter: "deviceId eq '" + directoryId + "'" });
    const row = registration?.rows[0];
    if (registration && !registration.partial && registration.rows.length === 1 && guid(row?.id) && guid(row?.deviceId) === directoryId) {
      notes.push("Entra " + directoryId + " · enabled " + flag(row?.accountEnabled) + " · managed " + flag(row?.isManaged) +
        " · compliant " + flag(row?.isCompliant) + " · trust " + code(row?.trustType) + ".");
    } else if (registration) gaps.push("No unique Entra registration matched this device ID.");
    // alerts_v2 fails with a projection containing evidence. Persist only linked IDs, dates and status.
    const alerts = await read("securityAlerts", "Defender alerts", "/security/alerts_v2", 25, { $orderby: "createdDateTime desc" });
    if (alerts) {
      const linked: string[][] = [];
      let incomplete = alerts.partial;
      for (const alert of alerts.rows) {
        if ((alert.tenantId != null && (!guid(alert.tenantId) || guid(alert.tenantId) !== guid(ctx.tenantId))) || !Array.isArray(alert.evidence) ||
            alert.evidence.length > 200) { incomplete = true; continue; }
        if (!alert.evidence.some(e => record(e) && e["@odata.type"] === "#microsoft.graph.security.deviceEvidence" &&
            guid(e.azureAdDeviceId) === directoryId)) continue;
        const alertId = typeof alert.id === "string" && /^[\w.-]{1,160}$/.test(alert.id) ? alert.id : "unknown";
        linked.push([alertId, time(alert.createdDateTime), code(alert.severity), code(alert.status)]);
      }
      notes.push(linked.length + " matching Defender alert" + (linked.length === 1 ? "" : "s") + " among " + alerts.rows.length +
        " recent tenant alerts. This sample cannot rule out other threats.");
      if (incomplete && !alerts.partial) gaps.push("Some alerts could not be checked for matching device evidence.");
      table("securityAlerts", ["Alert", "Created", "Severity", "Status"], linked, incomplete);
    }
  }
  await checked();
  let result = "No failed compliance setting was confirmed. Check device compliance details in Intune before choosing a fix.";
  if (affectedSettings.length) {
    result = affectedSettings.every(row => code(row.state).toLowerCase() === "noncompliant")
      ? "Intune reported " + affectedSettings.length + " failed compliance setting" + (affectedSettings.length === 1 ? "" : "s") + "."
      : "Compliance settings · " + issueSummary(affectedSettings) + ".";
    result += " Open the compliance table for policy and setting names.";
  }
  const context = "Intune device " + managedId + " · " + code(device.complianceState) + " · last sync " +
    time(device.lastSyncDateTime) + " · partner threat state " + code(device.partnerReportedThreatState) + ".";
  return { sources, dataTables: tables, content: [result, context, ...notes,
    ...(gaps.length ? ["Coverage gaps · " + [...new Set(gaps)].join(" ")] : []),
    "Live check " + stamp + ". One page per source. Registration, threat and deployment records provide context. They do not prove a cause."].join("\n\n") };
}
