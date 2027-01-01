import { createHash, randomUUID } from "node:crypto";
import { isPortableSkill, organizationForTenant, type RunRecord } from "@openadminos/agent-sdk";
import { deliveryRuleKeyFor } from "../src/shared/delivery-destinations.js";
import type { RunDeliveryPersistedState } from "./run-delivery.js";
import {
  createDeliveryAuditEntry, readConfigLabel, sanitizeDeliveryList, splitDeliveryList, stableStringify,
  type RunDeliveryConnectorId, type RunDeliveryQueueItem,
  discordDeliveryTargetLabel, formatChatDeliveryMessage, formatDeliveryEmailSubject,
  formatOutlookDeliveryMessage, formatPlainDeliveryMessage, formatTeamsDeliveryMessage,
  formatWhatsAppDeliveryMessage, outlookDeliveryTargetLabel, signalDeliveryTargetLabel,
  slackDeliveryTargetLabel, teamsDeliveryTargetLabel, whatsAppDeliveryTargetLabel,
} from "./run-delivery-format.js";

const connectors = ["teams", "whatsapp-web", "outlook", "slack", "discord", "signal"] as const;
const displayNames = {
  teams: "Microsoft Teams", "whatsapp-web": "WhatsApp", outlook: "Outlook",
  slack: "Slack", discord: "Discord", signal: "Signal",
} as const;

export function notificationCapability(id: RunDeliveryConnectorId) {
  return id === "teams" ? "post-channel-message" : id === "outlook" ? "send-mail" : "send-message";
}

export function runningDeliveryStep(run: RunRecord, id: RunDeliveryConnectorId) {
  return run.steps.find(step => step.id.startsWith("step_delivery_") && step.status === "running" &&
    step.label === (id === "outlook" ? "Send run report by Outlook email" : `Send run report to ${displayNames[id]}`));
}

/** A later delivery step must never change the report that was approved. */
export function deliveryReport(run: RunRecord): RunRecord {
  return { ...run, steps: run.steps.filter(step => !step.id.startsWith("step_delivery_")) };
}

export function deliveryIntent(state: RunDeliveryPersistedState, original: RunRecord, id: RunDeliveryConnectorId) {
  const agent = state.installedAgents.find(a => a.slug === original.agentSlug || a.id === original.agentSlug);
  const key = deliveryRuleKeyFor(id);
  const rules = agent?.delivery;
  if (!agent || !key || !rules?.[key]?.enabled || isPortableSkill(agent.slug) || original.executedOn?.kind === "sandbox") return;
  const run = deliveryReport(original);
  const tenant = state.tenants.find(t => t.id === run.tenantId);
  const connector = state.connectors?.[id];
  const config = connector?.config ?? {};
  const [target, body] = (() => {
    switch (id) {
      case "teams": return [teamsDeliveryTargetLabel(rules.teams!, config), tenant ? formatTeamsDeliveryMessage(run, agent, tenant) : ""];
      case "outlook": return [outlookDeliveryTargetLabel(rules.outlook!, config), tenant ? formatOutlookDeliveryMessage(run, agent, tenant) : ""];
      case "whatsapp-web": return [whatsAppDeliveryTargetLabel(rules.whatsappWeb!, config), formatWhatsAppDeliveryMessage(run, agent, tenant)];
      case "slack": return [slackDeliveryTargetLabel(rules.slack!, config), formatChatDeliveryMessage(run, agent, tenant)];
      case "discord": return [discordDeliveryTargetLabel(rules.discord!, config), formatChatDeliveryMessage(run, agent, tenant)];
      case "signal": return [signalDeliveryTargetLabel(rules.signal!, config), formatPlainDeliveryMessage(run, agent, tenant)];
    }
  })();
  const subject = id === "outlook"
    ? [readConfigLabel(config, "defaultSubjectPrefix"), formatDeliveryEmailSubject(run, agent)].filter(Boolean).join(" ")
    : undefined;
  // Include the effective connector defaults, even when the displayed label is unchanged.
  // Never copy the report, address, webhook, token or account identifiers into the queue.
  const snapshot = {
    runId: run.id, agent: agent.slug, connector: id, tenant: run.tenantId,
    organization: organizationForTenant(state.organizations ?? [], run.tenantId)?.id,
    account: tenant?.homeAccountId ?? tenant?.username, connection: tenant?.connectionId,
    registration: tenant?.appRegistration, identity: connector?.deliveryIdentity,
    rule: rules[key], config, body, subject,
  };
  // Match the disk representation, which drops undefined optionals.
  const canonical = stableStringify(JSON.parse(JSON.stringify(snapshot)));
  const binding = createHash("sha256").update(canonical).digest("hex");
  // Show the actual mail recipients only in the local confirmation dialog.
  // WhatsApp's phone numbers and JIDs stay in the main process.
  const recipients = id === "outlook" ? sanitizeDeliveryList(rules.outlook?.useDefaultRecipients === false
    ? rules.outlook.recipients : splitDeliveryList(readConfigLabel(config, "defaultRecipients"))) : [];
  return { binding, target: recipients.length ? recipients.join(", ") : target, body, subject };
}

/** Called inside the terminal run's write transaction. No second read or write. */
export function stageRunDeliveries(state: RunDeliveryPersistedState, run: RunRecord): void {
  if (run.tenantId && !state.tenants.some(t => t.id === run.tenantId)) return;
  const now = new Date().toISOString();
  for (const connectorId of connectors) {
    const intent = deliveryIntent(state, run, connectorId);
    if (!intent) continue;
    const id = `${run.id}:${connectorId}`;
    if (state.runDeliveryQueue?.some(item => item.id === id)) continue;
    state.runDeliveryQueue = [...(state.runDeliveryQueue ?? []), {
      id, runId: run.id, connectorId, attempts: 0, createdAt: now, nextAttemptAt: now,
      binding: intent.binding, phase: "pending",
    }];
  }
}

export const UNCONFIRMED = "Delivery unconfirmed. Check the original destination before resending.";
export const CHANGED = "Delivery stopped. The report, organization, account or destination changed. Check the delivery rule in the agent settings.";
export const UNBOUND = "The original delivery settings cannot be verified. Check the original destination and share this report manually if needed.";

/** Reconcile the queue and timeline together. A lost acknowledgement must never
 * become an automatic retry, even after the last allowed attempt. */
export function holdDelivery(
  state: RunDeliveryPersistedState,
  item: RunDeliveryQueueItem,
  uncertain: boolean,
  disconnected = false,
  reason?: string,
): void {
  const run = state.runs.find(r => r.id === item.runId);
  const previous = run && (run.steps.find(s => s.id === item.stepId) ?? runningDeliveryStep(run, item.connectorId));
  const rest = (state.runDeliveryQueue ?? []).filter(i => i.id !== item.id);
  if (run && previous?.status !== "completed") {
    const finishedAt = new Date().toISOString();
    const id = previous?.id ?? `step_delivery_${randomUUID()}`;
    const issue = !item.binding ? "unbound" : uncertain && !disconnected ? "unconfirmed" : "changed";
    const detail = issue === "unbound" ? UNBOUND : disconnected
      ? `${uncertain ? UNCONFIRMED + " " : ""}WhatsApp was disconnected. Share this report manually if needed.`
      : uncertain ? [reason, UNCONFIRMED].filter(Boolean).join(" ") : CHANGED;
    const step = {
      ...(previous ?? { id, runId: run.id, label: `Run report to ${displayNames[item.connectorId]}`, startedAt: finishedAt }),
      status: "failed" as const, finishedAt, detail, deliveryIssue: issue,
    } satisfies RunRecord["steps"][number];
    if (issue === "unconfirmed") rest.push({ ...item, phase: "review", stepId: id });
    const capability = notificationCapability(item.connectorId);
    const connectorAudit = uncertain && item.phase !== "review" ? createDeliveryAuditEntry({
      runId: run.id, stepId: id, connector: item.connectorId, capability: `${capability}@1`,
      idempotencyKey: `${run.id}:${id}:${capability}:0`, egressTarget: `${item.connectorId}:redacted`,
      args: { binding: item.binding }, status: "failure", error: detail,
      startedAt: Date.parse(previous?.startedAt ?? finishedAt),
    }) : undefined;
    state.runs = state.runs.map(r => r.id === run.id ? {
      ...r,
      steps: previous ? r.steps.map(s => s.id === id ? step : s) : [...r.steps, step],
      logs: [...r.logs, {
        id: `log_${randomUUID()}`, runId: r.id, level: "warn", timestamp: finishedAt,
        message: detail, metadata: { connectorId: item.connectorId, stepId: id, deliveryIssue: issue, connectorAudit },
      }],
    } : r);
  }
  if (rest.length) state.runDeliveryQueue = rest;
  else delete state.runDeliveryQueue;
}
