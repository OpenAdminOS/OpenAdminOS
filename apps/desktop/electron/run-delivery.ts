import { TenantClosedError } from "./tenant-lifecycle.js";
import { deliveryBlock, deliveryRuleKeyFor } from "../src/shared/delivery-destinations.js";
import {
  assertSignedInAccount,
  createTenantSession,
  findConnectorFactory,
  noSecrets,
  runInteractiveFlow,
  TenantAccountMismatchError,
} from "@openadminos/runtime";
import type {
  AgentDiscordDelivery,
  AgentOutlookDelivery,
  AgentSignalDelivery,
  AgentSlackDelivery,
  AgentSummary,
  AgentTeamsDelivery,
  AgentWhatsAppWebDelivery,
  AppState,
  RunLogLevel,
  RunRecord,
  RunStepStatus,
  SecretAccessor,
  TenantRecord,
  WhatsAppWebSendResult,
  RunInitiator,
} from "@openadminos/agent-sdk";
import { isPortableSkill, runInitiator } from "@openadminos/agent-sdk";
import type { PublicClientApplication } from "@azure/msal-node";
import { WHATSAPP_WEB_CONNECTOR_ID } from "@openadminos/connector-whatsapp-web";

import {
  connectedAccountOf,
  createLocalOnlyTenantSession,
  isTerminalRunStatus,
  signInTargetFor,
} from "./state-helpers.js";
import {
  OUTLOOK_CONNECTOR_ID,
  SLACK_CONNECTOR_ID,
  DISCORD_CONNECTOR_ID,
  SIGNAL_CONNECTOR_ID,
  RUN_DELIVERY_MAX_ATTEMPTS,
  createDeliveryAuditEntry,
  discordDeliveryTargetLabel,
  evaluateRunDeliveryRule,
  formatChatDeliveryMessage,
  formatDeliveryEmailSubject,
  formatOutlookDeliveryMessage,
  formatPlainDeliveryMessage,
  formatTeamsDeliveryMessage,
  formatWhatsAppDeliveryMessage,
  isRetryableDeliveryError,
  outlookDeliveryTargetLabel,
  readConfigLabel,
  removeEmptyDelivery,
  resolveRunTenant,
  resolveWhatsAppDefaultRecipient,
  retryDelayForAttempt,
  sanitizeDeliveryList,
  sanitizeDiscordDelivery,
  sanitizeOutlookDelivery,
  sanitizeSignalDelivery,
  sanitizeSlackDelivery,
  sanitizeTeamsDelivery,
  sanitizeWhatsAppWebDelivery,
  signalDeliveryTargetLabel,
  slackDeliveryTargetLabel,
  teamsDeliveryTargetLabel,
  whatsAppDeliveryTargetLabel,
  type RunDeliveryConnectorId,
  type RunDeliveryQueueItem,
  type RunDeliveryResult,
} from "./run-delivery-format.js";

export interface RunDeliveryPersistedState {
  installedAgents: AgentSummary[];
  runs: RunRecord[];
  tenants: TenantRecord[];
  activeTenantId?: string;
  connectors?: Record<string, { config: Record<string, unknown> }>;
  runDeliveryQueue?: RunDeliveryQueueItem[];
}

interface WhatsAppWebDeliveryClient {
  sendMessage(input: { to: string; text: string }): Promise<WhatsAppWebSendResult>;
}

interface DeliveryAttempt {
  item: RunDeliveryQueueItem;
  stepId?: string;
  accepted?: boolean;
  retryScheduled?: boolean;
}

function sameClaim(entry: RunDeliveryQueueItem, item: RunDeliveryQueueItem): boolean {
  return entry.id === item.id && entry.createdAt === item.createdAt &&
    entry.attempts === item.attempts && entry.lastAttemptAt === item.lastAttemptAt;
}

export interface RunDeliveryHost {
  /** False once a disconnect of this tenant began (see tenant-lifecycle.ts). */
  tenantWritable?(tenantId: string): boolean;
  /** Run a delivery under its tenant's lease, so Disconnect refuses and drains it. */
  tenantLease?<T>(tenantId: string, work: () => Promise<T>): Promise<T>;
  /**
   * The connector transport for a tenant's deliveries: a fetch that refuses
   * every request and retry once the tenant is closing, and the check run
   * right before a send over a transport that is not fetch.
   */
  connectorTransport?(
    tenantId: string,
    audit?: { runId: string; agentSlug: string; initiator: RunInitiator },
  ): { fetch: typeof fetch; assertEgress: () => void };
  read(): Promise<RunDeliveryPersistedState>;
  write(state: RunDeliveryPersistedState): Promise<void>;
  serialize<T>(task: () => Promise<T>): Promise<T>;
  emitStateChanged(reason: "run-step-updated", runId: string): void;
  getAppState(): Promise<AppState>;
  /** The MSAL client that issued this tenant's tokens. */
  msalClientForTenant(tenant: TenantRecord): PublicClientApplication;
  openBrowser(url: string): Promise<void>;
  connectorSecretsFor(connectorId: string): SecretAccessor;
  whatsAppWebClient(): WhatsAppWebDeliveryClient;
  appendRunLog(
    runId: string,
    level: RunLogLevel,
    message: string,
    metadata?: Record<string, unknown>,
  ): Promise<void>;
  appendRunStep(
    runId: string,
    input: {
      label: string;
      status: RunStepStatus;
      detail?: string;
    },
  ): Promise<string>;
  finishRunStep(
    runId: string,
    stepId: string,
    status: Extract<RunStepStatus, "completed" | "failed" | "skipped">,
    detail?: string,
  ): Promise<void>;
}

/** Why Teams and Outlook do not send the report of a run with no organization. */
export const NO_ORGANIZATION_DELIVERY_SKIP =
  "Report delivery skipped. This run had no organization, and Teams and Outlook post with an organization's Microsoft sign-in. Run the agent in an organization to send its report there.";

/** Why a report is not sent once its organization is being disconnected. */
export const DISCONNECTED_DELIVERY =
  "Report delivery stopped: this organization was disconnected, so nothing was sent.";

function assertDeliveryAllowed(agent: AgentSummary, delivery: object | null) {
  if (delivery && isPortableSkill(agent.slug)) {
    throw new Error("PowerShell skill reports stay on this device. Open the run to review the results.");
  }
}

export class RunDeliveryService {
  private deliveryQueueProcessing: Promise<void> | undefined;

  private tenantClosed(run: RunRecord): boolean {
    return Boolean(run.tenantId && this.host.tenantWritable && !this.host.tenantWritable(run.tenantId));
  }

  /** The guarded transport for this run's connector, when it has an organization. */
  private transportFor(run: RunRecord): { fetch?: typeof fetch; assertEgress?: () => void } {
    // Graph writes of a delivery are audited as part of the run that sends the report.
    return run.tenantId && this.host.connectorTransport
      ? this.host.connectorTransport(run.tenantId, { runId: run.id, agentSlug: run.agentSlug, initiator: runInitiator(run) })
      : {};
  }

  constructor(private readonly host: RunDeliveryHost) {}

  async updateAgentTeamsDelivery(
    slug: string,
    delivery: AgentTeamsDelivery | null,
  ): Promise<AppState> {
    const sanitized =
      delivery === null ? null : sanitizeTeamsDelivery(delivery);

    await this.host.serialize(async () => {
      const persisted = await this.host.read();
      const idx = persisted.installedAgents.findIndex(
        (agent) => agent.slug === slug || agent.id === slug,
      );
      if (idx < 0) {
        throw new Error(`updateAgentTeamsDelivery: agent "${slug}" is not installed.`);
      }
      const existing = persisted.installedAgents[idx];
      const nextAgents = [...persisted.installedAgents];
      assertDeliveryAllowed(existing, sanitized);
      const currentDelivery = existing.delivery ?? {};
      const nextDelivery =
        sanitized === null
          ? removeEmptyDelivery({ ...currentDelivery, teams: undefined })
          : removeEmptyDelivery({ ...currentDelivery, teams: sanitized });
      nextAgents[idx] = {
        ...existing,
        ...(nextDelivery ? { delivery: nextDelivery } : { delivery: undefined }),
      };
      await this.host.write({ ...persisted, installedAgents: nextAgents });
    });

    return this.host.getAppState();
  }

  async updateAgentWhatsAppWebDelivery(
    slug: string,
    delivery: AgentWhatsAppWebDelivery | null,
  ): Promise<AppState> {
    const sanitized =
      delivery === null ? null : sanitizeWhatsAppWebDelivery(delivery);

    await this.host.serialize(async () => {
      const persisted = await this.host.read();
      const idx = persisted.installedAgents.findIndex(
        (agent) => agent.slug === slug || agent.id === slug,
      );
      if (idx < 0) {
        throw new Error(`updateAgentWhatsAppWebDelivery: agent "${slug}" is not installed.`);
      }
      const existing = persisted.installedAgents[idx];
      const nextAgents = [...persisted.installedAgents];
      assertDeliveryAllowed(existing, sanitized);
      const currentDelivery = existing.delivery ?? {};
      const nextDelivery =
        sanitized === null
          ? removeEmptyDelivery({ ...currentDelivery, whatsappWeb: undefined })
          : removeEmptyDelivery({ ...currentDelivery, whatsappWeb: sanitized });
      nextAgents[idx] = {
        ...existing,
        ...(nextDelivery ? { delivery: nextDelivery } : { delivery: undefined }),
      };
      await this.host.write({ ...persisted, installedAgents: nextAgents });
    });

    return this.host.getAppState();
  }

  async updateAgentOutlookDelivery(
    slug: string,
    delivery: AgentOutlookDelivery | null,
  ): Promise<AppState> {
    const sanitized =
      delivery === null ? null : sanitizeOutlookDelivery(delivery);

    await this.host.serialize(async () => {
      const persisted = await this.host.read();
      const idx = persisted.installedAgents.findIndex(
        (agent) => agent.slug === slug || agent.id === slug,
      );
      if (idx < 0) {
        throw new Error(`updateAgentOutlookDelivery: agent "${slug}" is not installed.`);
      }
      const existing = persisted.installedAgents[idx];
      const nextAgents = [...persisted.installedAgents];
      assertDeliveryAllowed(existing, sanitized);
      const currentDelivery = existing.delivery ?? {};
      const nextDelivery =
        sanitized === null
          ? removeEmptyDelivery({ ...currentDelivery, outlook: undefined })
          : removeEmptyDelivery({ ...currentDelivery, outlook: sanitized });
      nextAgents[idx] = {
        ...existing,
        ...(nextDelivery ? { delivery: nextDelivery } : { delivery: undefined }),
      };
      await this.host.write({ ...persisted, installedAgents: nextAgents });
    });

    return this.host.getAppState();
  }

  async updateAgentSlackDelivery(
    slug: string,
    delivery: AgentSlackDelivery | null,
  ): Promise<AppState> {
    const sanitized =
      delivery === null ? null : sanitizeSlackDelivery(delivery);

    await this.host.serialize(async () => {
      const persisted = await this.host.read();
      const idx = persisted.installedAgents.findIndex(
        (agent) => agent.slug === slug || agent.id === slug,
      );
      if (idx < 0) {
        throw new Error(`updateAgentSlackDelivery: agent "${slug}" is not installed.`);
      }
      const existing = persisted.installedAgents[idx];
      const nextAgents = [...persisted.installedAgents];
      assertDeliveryAllowed(existing, sanitized);
      const currentDelivery = existing.delivery ?? {};
      const nextDelivery =
        sanitized === null
          ? removeEmptyDelivery({ ...currentDelivery, slack: undefined })
          : removeEmptyDelivery({ ...currentDelivery, slack: sanitized });
      nextAgents[idx] = {
        ...existing,
        ...(nextDelivery ? { delivery: nextDelivery } : { delivery: undefined }),
      };
      await this.host.write({ ...persisted, installedAgents: nextAgents });
    });

    return this.host.getAppState();
  }

  async updateAgentDiscordDelivery(
    slug: string,
    delivery: AgentDiscordDelivery | null,
  ): Promise<AppState> {
    const sanitized =
      delivery === null ? null : sanitizeDiscordDelivery(delivery);

    await this.host.serialize(async () => {
      const persisted = await this.host.read();
      const idx = persisted.installedAgents.findIndex(
        (agent) => agent.slug === slug || agent.id === slug,
      );
      if (idx < 0) {
        throw new Error(`updateAgentDiscordDelivery: agent "${slug}" is not installed.`);
      }
      const existing = persisted.installedAgents[idx];
      const nextAgents = [...persisted.installedAgents];
      assertDeliveryAllowed(existing, sanitized);
      const currentDelivery = existing.delivery ?? {};
      const nextDelivery =
        sanitized === null
          ? removeEmptyDelivery({ ...currentDelivery, discord: undefined })
          : removeEmptyDelivery({ ...currentDelivery, discord: sanitized });
      nextAgents[idx] = {
        ...existing,
        ...(nextDelivery ? { delivery: nextDelivery } : { delivery: undefined }),
      };
      await this.host.write({ ...persisted, installedAgents: nextAgents });
    });

    return this.host.getAppState();
  }

  async updateAgentSignalDelivery(
    slug: string,
    delivery: AgentSignalDelivery | null,
  ): Promise<AppState> {
    const sanitized =
      delivery === null ? null : sanitizeSignalDelivery(delivery);

    await this.host.serialize(async () => {
      const persisted = await this.host.read();
      const idx = persisted.installedAgents.findIndex(
        (agent) => agent.slug === slug || agent.id === slug,
      );
      if (idx < 0) {
        throw new Error(`updateAgentSignalDelivery: agent "${slug}" is not installed.`);
      }
      const existing = persisted.installedAgents[idx];
      const nextAgents = [...persisted.installedAgents];
      assertDeliveryAllowed(existing, sanitized);
      const currentDelivery = existing.delivery ?? {};
      const nextDelivery =
        sanitized === null
          ? removeEmptyDelivery({ ...currentDelivery, signal: undefined })
          : removeEmptyDelivery({ ...currentDelivery, signal: sanitized });
      nextAgents[idx] = {
        ...existing,
        ...(nextDelivery ? { delivery: nextDelivery } : { delivery: undefined }),
      };
      await this.host.write({ ...persisted, installedAgents: nextAgents });
    });

    return this.host.getAppState();
  }

  async processPendingRunDeliveries(): Promise<void> {
    if (this.deliveryQueueProcessing) return this.deliveryQueueProcessing;
    this.deliveryQueueProcessing = this.processRunDeliveryQueue().finally(() => {
      this.deliveryQueueProcessing = undefined;
    });
    return this.deliveryQueueProcessing;
  }

  async enqueueRunDeliveries(run: RunRecord): Promise<void> {
    if (isPortableSkill(run.agentSlug)) return;
    const persisted = await this.host.read();
    const agent = persisted.installedAgents.find(
      (candidate) => candidate.slug === run.agentSlug || candidate.id === run.agentSlug,
    );
    if (!agent) return;
    const connectorIds: RunDeliveryConnectorId[] = [];
    if (agent.delivery?.teams?.enabled) connectorIds.push("teams");
    if (agent.delivery?.whatsappWeb?.enabled) {
      connectorIds.push(WHATSAPP_WEB_CONNECTOR_ID);
    }
    if (agent.delivery?.outlook?.enabled) connectorIds.push(OUTLOOK_CONNECTOR_ID);
    if (agent.delivery?.slack?.enabled) connectorIds.push(SLACK_CONNECTOR_ID);
    if (agent.delivery?.discord?.enabled) connectorIds.push(DISCORD_CONNECTOR_ID);
    if (agent.delivery?.signal?.enabled) connectorIds.push(SIGNAL_CONNECTOR_ID);
    if (connectorIds.length === 0) return;

    const now = new Date().toISOString();
    await this.host.serialize(async () => {
      const current = await this.host.read();
      const existing = current.runDeliveryQueue ?? [];
      const existingIds = new Set(existing.map((item) => item.id));
      const additions = connectorIds
        .map((connectorId): RunDeliveryQueueItem => ({
          id: `${run.id}:${connectorId}`,
          runId: run.id,
          connectorId,
          attempts: 0,
          createdAt: now,
          nextAttemptAt: now,
        }))
        .filter((item) => !existingIds.has(item.id));
      if (additions.length === 0) return;
      await this.host.write({
        ...current,
        runDeliveryQueue: [...existing, ...additions],
      });
    });
  }

  private async processRunDeliveryQueue(): Promise<void> {
    for (;;) {
      const item = await this.claimDueRunDelivery();
      if (!item) return;
      const result = await this.processRunDeliveryItem(item);
      // A retryable failure has already restored the schedule saved at claim time.
      if (!result.retryable || item.attempts >= RUN_DELIVERY_MAX_ATTEMPTS) {
        await this.removeRunDelivery(item);
      }
    }
  }

  private async claimDueRunDelivery(): Promise<RunDeliveryQueueItem | undefined> {
    const now = new Date();
    let claimed: RunDeliveryQueueItem | undefined;
    await this.host.serialize(async () => {
      const current = await this.host.read();
      const queue = current.runDeliveryQueue ?? [];
      const index = queue.findIndex((item) => {
        // Never claim a report of an organization that is being disconnected.
        const owner = current.runs.find((candidate) => candidate.id === item.runId);
        if (owner && this.tenantClosed(owner)) return false;
        if (item.sendingStepId) return true;
        if (item.attempts >= RUN_DELIVERY_MAX_ATTEMPTS) return false;
        const dueAt = new Date(item.nextAttemptAt).getTime();
        return !Number.isFinite(dueAt) || dueAt <= now.getTime();
      });
      if (index < 0) return;
      const item = queue[index];
      if (!item) return;
      if (item.sendingStepId) {
        claimed = item;
        return;
      }
      const attempts = item.attempts + 1;
      const claimedItem: RunDeliveryQueueItem = {
        ...item,
        attempts,
        lastAttemptAt: now.toISOString(),
        nextAttemptAt: new Date(
          now.getTime() + retryDelayForAttempt(attempts),
        ).toISOString(),
      };
      const nextQueue = [...queue];
      nextQueue[index] = claimedItem;
      claimed = claimedItem;
      await this.host.write({ ...current, runDeliveryQueue: nextQueue });
    });
    return claimed;
  }

  private async processRunDeliveryItem(
    item: RunDeliveryQueueItem,
  ): Promise<RunDeliveryResult> {
    const persisted = await this.host.read();
    const run = persisted.runs.find((candidate) => candidate.id === item.runId);
    if (!run || isPortableSkill(run.agentSlug) || !isTerminalRunStatus(run.status)) {
      return { retryable: false };
    }
    if (this.tenantClosed(run)) return { retryable: false, error: DISCONNECTED_DELIVERY };
    if (item.sendingStepId) {
      // Only one queue worker runs. An outstanding marker belongs to a
      // previous pass that stopped before recording the outcome or dequeuing.
      const step = run.steps.find((entry) => entry.id === item.sendingStepId);
      if (!step || step.status === "running") {
        const detail = "Report delivery was interrupted. The outcome is unknown. Check the destination before resending.";
        if (step) await this.host.finishRunStep(run.id, step.id, "failed", detail);
        await this.host.appendRunLog(run.id, "warn", detail, { connectorId: item.connectorId });
      }
      return { retryable: false };
    }
    if (!run.tenantId || !this.host.tenantLease) return this.deliverRunReport(item, persisted, run);
    try {
      return await this.host.tenantLease(run.tenantId, () => this.deliverRunReport(item, persisted, run));
    } catch (error) {
      if (error instanceof TenantClosedError) return { retryable: false, error: DISCONNECTED_DELIVERY };
      throw error;
    }
  }

  private async deliverRunReport(
    item: RunDeliveryQueueItem,
    persisted: RunDeliveryPersistedState,
    run: RunRecord,
  ): Promise<RunDeliveryResult> {
    // The decision the Connections page and the run review show: Teams
    // and Outlook post with an organization's Microsoft sign-in, so a run
    // with no organization never borrows the one active now.
    const ruleKey = deliveryRuleKeyFor(item.connectorId);
    const agent = persisted.installedAgents.find(
      (candidate) => candidate.slug === run.agentSlug || candidate.id === run.agentSlug,
    );
    if (
      ruleKey &&
      deliveryBlock(ruleKey, agent?.delivery, persisted.connectors?.[item.connectorId]?.config ?? {}, Boolean(run.tenantId)) ===
        "no-organization"
    ) {
      return this.skipWithoutOrganization(run);
    }
    const attempt: DeliveryAttempt = { item };
    try {
      switch (item.connectorId) {
        case "teams":
          return await this.deliverRunToTeams(run, attempt);
        case WHATSAPP_WEB_CONNECTOR_ID:
          return await this.deliverRunToWhatsAppWeb(run, attempt);
        case OUTLOOK_CONNECTOR_ID:
          return await this.deliverRunToOutlook(run, attempt);
        case SLACK_CONNECTOR_ID:
          return await this.deliverRunToSlack(run, attempt);
        case DISCORD_CONNECTOR_ID:
          return await this.deliverRunToDiscord(run, attempt);
        case SIGNAL_CONNECTOR_ID:
          return await this.deliverRunToSignal(run, attempt);
      }
    } catch (error) {
      if (attempt.retryScheduled) {
        console.warn("[delivery] Could not append the delivery log. The failed step and next retry are saved.");
        return { retryable: true };
      }
      if (attempt.accepted && attempt.stepId) {
        const detail = "The connector accepted the report, but its local record is incomplete. Check the destination before resending.";
        await this.host.finishRunStep(run.id, attempt.stepId, "completed", detail);
        await this.host.appendRunLog(run.id, "warn", detail, { connectorId: item.connectorId });
        return { retryable: false };
      }
      // If saving the failure itself failed, leave the durable marker for recovery.
      if (attempt.stepId) throw error;
      const message = error instanceof Error ? error.message : String(error);
      await this.host.appendRunLog(
        item.runId,
        "warn",
        `Run delivery failed: ${message}`,
      );
      return { retryable: true, error: message };
    }
  }

  private async beginSend(attempt: DeliveryAttempt, stepId: string): Promise<void> {
    const { item } = attempt;
    await this.host.serialize(async () => {
      const current = await this.host.read();
      const queue = current.runDeliveryQueue ?? [];
      const claimed = queue.find((entry) => sameClaim(entry, item));
      if (!claimed || claimed.sendingStepId) {
        throw new Error("The queued report changed before delivery. Nothing was sent.");
      }
      await this.host.write({
        ...current,
        runDeliveryQueue: queue.map((entry) => entry === claimed ? { ...entry, sendingStepId: stepId } : entry),
      });
      attempt.stepId = stepId;
    });
  }

  private async finishFailedDelivery(
    attempt: DeliveryAttempt | undefined,
    runId: string,
    stepId: string,
    detail: string,
    retryable: boolean,
    message: string,
  ): Promise<void> {
    if (!attempt || !retryable || attempt.item.attempts >= RUN_DELIVERY_MAX_ATTEMPTS) {
      return this.host.finishRunStep(runId, stepId, "failed", detail);
    }
    // A confirmed rejection and the decision to retry belong in one save.
    // A crash or log failure afterwards must not turn it into an unknown send.
    const save = () => this.host.serialize(async () => {
      const current = await this.host.read();
      const finishedAt = new Date().toISOString();
      await this.host.write({
        ...current,
        runs: current.runs.map(run => run.id !== runId ? run : {
          ...run,
          steps: run.steps.map(step => step.id !== stepId ? step : {
            ...step, status: "failed" as const, detail, finishedAt,
          }),
        }),
        runDeliveryQueue: current.runDeliveryQueue?.map(queued => sameClaim(queued, attempt.item)
          ? { ...queued, sendingStepId: undefined, lastError: message }
          : queued),
      });
    });
    // Retry just the local transaction after a transient write failure.
    // If storage remains unavailable, keep the original dispatch marker.
    await save().catch(save);
    attempt.retryScheduled = true;
    // Terminal runs no longer poll. Render the saved step even if logging fails.
    this.host.emitStateChanged("run-step-updated", runId);
  }

  private async removeRunDelivery(item: RunDeliveryQueueItem): Promise<void> {
    await this.host.serialize(async () => {
      const current = await this.host.read();
      const nextQueue = (current.runDeliveryQueue ?? []).filter(
        (queued) => !sameClaim(queued, item),
      );
      const nextState: RunDeliveryPersistedState = { ...current };
      if (nextQueue.length > 0) {
        nextState.runDeliveryQueue = nextQueue;
      } else {
        delete nextState.runDeliveryQueue;
      }
      await this.host.write(nextState);
    });
  }

  /** The designed skip for Teams and Outlook delivery of a run with no organization. */
  private async skipWithoutOrganization(run: RunRecord): Promise<RunDeliveryResult> {
    await this.host.appendRunLog(run.id, "warn", NO_ORGANIZATION_DELIVERY_SKIP);
    return { retryable: false, error: NO_ORGANIZATION_DELIVERY_SKIP };
  }

  private async deliverRunToTeams(run: RunRecord, attempt?: DeliveryAttempt): Promise<RunDeliveryResult> {
    if (!run.tenantId) return this.skipWithoutOrganization(run);
    const persisted = await this.host.read();
    const agent = persisted.installedAgents.find(
      (candidate) => candidate.slug === run.agentSlug || candidate.id === run.agentSlug,
    );
    const delivery = agent?.delivery?.teams;
    if (!agent || !delivery?.enabled) return { retryable: false };

    const evaluation = evaluateRunDeliveryRule(run, delivery, "Microsoft Teams");
    if (!evaluation.shouldSend) {
      await this.host.appendRunStep(run.id, {
        label: "Microsoft Teams notification not sent",
        status: "skipped",
        detail: evaluation.detail,
      });
      await this.host.appendRunLog(
        run.id,
        "info",
        `Teams delivery skipped: ${evaluation.detail}`,
        { connectorId: "teams" },
      );
      return { retryable: false };
    }

    // Only the run's own tenant labels its report; a run with no
    // organization never borrows the one active now.
    const tenantId = run.tenantId;
    const tenant = tenantId
      ? persisted.tenants.find((candidate) => candidate.id === tenantId)
      : undefined;
    const baseConfig = persisted.connectors?.teams?.config ?? {};
    const targetLabel = teamsDeliveryTargetLabel(delivery, baseConfig);
    const stepId = await this.host.appendRunStep(run.id, {
      label: "Send run report to Microsoft Teams",
      status: "running",
      detail: `${evaluation.detail} Target: ${targetLabel}.`,
    });

    const teamsBlock = deliveryBlock("teams", agent.delivery, baseConfig, true);
    if (teamsBlock === "no-target" || teamsBlock === "no-default-target") {
      const detail =
        teamsBlock === "no-target"
          ? "No Microsoft Teams team and channel are set on this delivery rule."
          : "No default Microsoft Teams team and channel are configured.";
      await this.host.finishRunStep(run.id, stepId, "failed", detail);
      await this.host.appendRunLog(
        run.id,
        "warn",
        `Teams delivery failed: ${teamsBlock === "no-target" ? "no team and channel on the rule" : "no default team and channel configured"}.`,
        { connectorId: "teams" },
      );
      return { retryable: false, error: detail };
    }

    if (!tenant) {
      await this.host.finishRunStep(
        run.id,
        stepId,
        "failed",
        "No tenant session was available for Microsoft Teams delivery.",
      );
      await this.host.appendRunLog(run.id, "warn", "Teams delivery failed: no tenant session available.", {
        connectorId: "teams",
      });
      return {
        retryable: false,
        error: "No tenant session was available for Microsoft Teams delivery.",
      };
    }

    const factory = findConnectorFactory("teams");
    if (!factory) {
      await this.host.finishRunStep(
        run.id,
        stepId,
        "failed",
        "Microsoft Teams connector is not registered.",
      );
      await this.host.appendRunLog(run.id, "warn", "Teams delivery failed: Teams connector is not registered.", {
        connectorId: "teams",
      });
      return {
        retryable: false,
        error: "Microsoft Teams connector is not registered.",
      };
    }

    const config =
      delivery?.useDefaultTarget === false
        ? {
            ...baseConfig,
            ...(delivery.teamId ? { defaultTeamId: delivery.teamId } : {}),
            ...(delivery.channelId ? { defaultChannelId: delivery.channelId } : {}),
            ...(delivery.teamName ? { defaultTeamName: delivery.teamName } : {}),
            ...(delivery.channelName ? { defaultChannelName: delivery.channelName } : {}),
          }
        : baseConfig;

    const client = this.host.msalClientForTenant(tenant);
    const openBrowser = this.host.openBrowser;
    let scheduledAuthRequired = false;
    const authRecovery = "Scheduled notification needs Microsoft sign-in or additional permissions. Open Connectors and test the connection before retrying delivery.";
    const tenantSession = createTenantSession({
      client,
      tenantId: tenant.id,
      username: tenant.username,
      homeAccountId: tenant.homeAccountId,
      authority: tenant.appRegistration?.authority,
      acquireInteractive: async (scopes) => {
        if (run.trigger === "schedule") {
          scheduledAuthRequired = true;
          throw new Error(authRecovery);
        }
        const result = await runInteractiveFlow({
          client,
          scopes,
          openBrowser,
          ...signInTargetFor(tenant),
        });
        assertSignedInAccount(result, connectedAccountOf(tenant));
        return result;
      },
    });

    let instance: Awaited<ReturnType<typeof factory.build>> | undefined;
    try {
      instance = await factory.build({
        tenant: tenantSession,
        config,
        secrets: noSecrets,
        ...this.transportFor(run),
        log: () => undefined,
        idempotencyKeyFor: (stepId, iteration) =>
          `${run.id}:teams-delivery:${stepId}:${iteration}`,
      });
      const capabilities = instance.capabilities as {
        postChannelMessage?: (args: {
          teamId?: string;
          channelId?: string;
          markdown: string;
        }) => Promise<unknown>;
      };
      if (typeof capabilities.postChannelMessage !== "function") {
        throw new Error("Teams connector does not expose postChannelMessage.");
      }
      const markdown = formatTeamsDeliveryMessage(run, agent, tenant);
      if (attempt) await this.beginSend(attempt, stepId);
      const auditStartedAt = Date.now();
      const result = await capabilities.postChannelMessage({
        ...(delivery?.useDefaultTarget === false && delivery.teamId
          ? { teamId: delivery.teamId }
          : {}),
        ...(delivery?.useDefaultTarget === false && delivery.channelId
          ? { channelId: delivery.channelId }
          : {}),
        markdown,
      });
      if (attempt) attempt.accepted = true;
      const audit = createDeliveryAuditEntry({
        runId: run.id,
        stepId,
        connector: "teams",
        capability: "post-channel-message@1",
        idempotencyKey: `${run.id}:${stepId}:post-channel-message:0`,
        egressTarget: targetLabel,
        args: { target: targetLabel, markdown },
        status: "success",
        startedAt: auditStartedAt,
        result,
      });
      await this.host.finishRunStep(
        run.id,
        stepId,
        "completed",
        `Run report sent to ${targetLabel}.`,
      );
      await this.host.appendRunLog(run.id, "info", "Run report delivered to Microsoft Teams.", {
        connectorId: "teams",
        connectorAudit: audit as unknown as Record<string, unknown>,
      });
      return { retryable: false };
    } catch (error) {
      if (attempt?.accepted) throw error;
      const mismatch = accountMismatchIn(error);
      const message = scheduledAuthRequired
        ? authRecovery
        : mismatch?.message ?? (error instanceof Error ? error.message : String(error));
      const audit = createDeliveryAuditEntry({
        runId: run.id,
        stepId,
        connector: "teams",
        capability: "post-channel-message@1",
        idempotencyKey: `${run.id}:${stepId}:post-channel-message:0`,
        egressTarget: targetLabel,
        args: { target: targetLabel },
        status: "failure",
        startedAt: Date.now(),
        error,
      });
      const retryable = !scheduledAuthRequired && !mismatch && isRetryableDeliveryError(error, Boolean(attempt?.stepId));
      await this.finishFailedDelivery(
        attempt, run.id, stepId, `Microsoft Teams delivery failed: ${message}`, retryable, message,
      );
      await this.host.appendRunLog(
        run.id,
        "warn",
        `Teams delivery failed: ${message}`,
        {
          connectorId: "teams",
          connectorAudit: audit as unknown as Record<string, unknown>,
        },
      );
      return { retryable, error: message };
    } finally {
      await instance?.dispose().catch(() => undefined);
    }
  }

  private async deliverRunToWhatsAppWeb(run: RunRecord, attempt: DeliveryAttempt): Promise<RunDeliveryResult> {
    const persisted = await this.host.read();
    const agent = persisted.installedAgents.find(
      (candidate) => candidate.slug === run.agentSlug || candidate.id === run.agentSlug,
    );
    const delivery = agent?.delivery?.whatsappWeb;
    if (!agent || !delivery?.enabled) return { retryable: false };

    const evaluation = evaluateRunDeliveryRule(run, delivery, "WhatsApp");
    if (!evaluation.shouldSend) {
      await this.host.appendRunStep(run.id, {
        label: "WhatsApp notification not sent",
        status: "skipped",
        detail: evaluation.detail,
      });
      await this.host.appendRunLog(
        run.id,
        "info",
        `WhatsApp delivery skipped: ${evaluation.detail}`,
        { connectorId: WHATSAPP_WEB_CONNECTOR_ID },
      );
      return { retryable: false };
    }

    const config = persisted.connectors?.[WHATSAPP_WEB_CONNECTOR_ID]?.config ?? {};
    const recipient =
      delivery.useDefaultRecipient === false
        ? delivery.recipient
        : resolveWhatsAppDefaultRecipient(config);
    const targetLabel = whatsAppDeliveryTargetLabel(delivery, config);
    const stepId = await this.host.appendRunStep(run.id, {
      label: "Send run report to WhatsApp",
      status: "running",
      detail: `${evaluation.detail} Target: ${targetLabel}.`,
    });

    if (!recipient || deliveryBlock("whatsappWeb", agent.delivery, config, true)) {
      await this.host.finishRunStep(
        run.id,
        stepId,
        "failed",
        "No WhatsApp notification target is configured.",
      );
      await this.host.appendRunLog(
        run.id,
        "warn",
        "WhatsApp delivery failed: no target configured.",
        { connectorId: WHATSAPP_WEB_CONNECTOR_ID },
      );
      return {
        retryable: false,
        error: "No WhatsApp notification target is configured.",
      };
    }

    // Only the run's own tenant labels its report; a run with no
    // organization never borrows the one active now.
    const tenantId = run.tenantId;
    const tenant = tenantId
      ? persisted.tenants.find((candidate) => candidate.id === tenantId)
      : undefined;

    try {
      const text = formatWhatsAppDeliveryMessage(run, agent, tenant);
      await this.beginSend(attempt, stepId);
      const auditStartedAt = Date.now();
      // The socket is not fetch: its transport check runs right before the send.
      this.transportFor(run).assertEgress?.();
      const result = await this.host.whatsAppWebClient().sendMessage({
        to: recipient,
        text,
      });
      attempt.accepted = true;
      const audit = createDeliveryAuditEntry({
        runId: run.id,
        stepId,
        connector: WHATSAPP_WEB_CONNECTOR_ID,
        capability: "send-message@1",
        idempotencyKey: `${run.id}:${stepId}:send-message:0`,
        egressTarget: `${WHATSAPP_WEB_CONNECTOR_ID}:to=redacted`,
        args: { to: "redacted", text },
        status: "success",
        startedAt: auditStartedAt,
        result,
      });
      await this.host.finishRunStep(
        run.id,
        stepId,
        "completed",
        `Run report sent to ${targetLabel}.`,
      );
      await this.host.appendRunLog(
        run.id,
        "info",
        "Run report delivered to WhatsApp Web.",
        {
          connectorId: WHATSAPP_WEB_CONNECTOR_ID,
          messageId: result.messageId,
          connectorAudit: audit as unknown as Record<string, unknown>,
        },
      );
      return { retryable: false };
    } catch (error) {
      if (attempt.accepted) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const audit = createDeliveryAuditEntry({
        runId: run.id,
        stepId,
        connector: WHATSAPP_WEB_CONNECTOR_ID,
        capability: "send-message@1",
        idempotencyKey: `${run.id}:${stepId}:send-message:0`,
        egressTarget: `${WHATSAPP_WEB_CONNECTOR_ID}:to=redacted`,
        args: { to: "redacted" },
        status: "failure",
        startedAt: Date.now(),
        error,
      });
      const retryable = true;
      await this.finishFailedDelivery(
        attempt, run.id, stepId, `WhatsApp delivery failed: ${message}`, retryable, message,
      );
      await this.host.appendRunLog(
        run.id,
        "warn",
        `WhatsApp delivery failed: ${message}`,
        {
          connectorId: WHATSAPP_WEB_CONNECTOR_ID,
          connectorAudit: audit as unknown as Record<string, unknown>,
        },
      );
      return { retryable, error: message };
    }
  }

  private async deliverRunToOutlook(run: RunRecord, attempt?: DeliveryAttempt): Promise<RunDeliveryResult> {
    if (!run.tenantId) return this.skipWithoutOrganization(run);
    const persisted = await this.host.read();
    const agent = persisted.installedAgents.find(
      (candidate) => candidate.slug === run.agentSlug || candidate.id === run.agentSlug,
    );
    const delivery = agent?.delivery?.outlook;
    if (!agent || !delivery?.enabled) return { retryable: false };

    const evaluation = evaluateRunDeliveryRule(run, delivery, "Outlook");
    if (!evaluation.shouldSend) {
      await this.host.appendRunStep(run.id, {
        label: "Outlook notification not sent",
        status: "skipped",
        detail: evaluation.detail,
      });
      await this.host.appendRunLog(run.id, "info", `Outlook delivery skipped: ${evaluation.detail}`, {
        connectorId: OUTLOOK_CONNECTOR_ID,
      });
      return { retryable: false };
    }

    // Only the run's own tenant labels its report; a run with no
    // organization never borrows the one active now.
    const tenantId = run.tenantId;
    const tenant = tenantId
      ? persisted.tenants.find((candidate) => candidate.id === tenantId)
      : undefined;
    const baseConfig = persisted.connectors?.[OUTLOOK_CONNECTOR_ID]?.config ?? {};
    const recipients =
      delivery.useDefaultRecipients === false
        ? sanitizeDeliveryList(delivery.recipients)
        : undefined;
    const targetLabel = outlookDeliveryTargetLabel(delivery, baseConfig);
    const stepId = await this.host.appendRunStep(run.id, {
      label: "Send run report by Outlook email",
      status: "running",
      detail: `${evaluation.detail} Target: ${targetLabel}.`,
    });

    const outlookBlock = deliveryBlock("outlook", agent.delivery, baseConfig, true);
    if (outlookBlock === "no-target") {
      await this.host.finishRunStep(
        run.id,
        stepId,
        "failed",
        "No Outlook notification recipients are configured.",
      );
      await this.host.appendRunLog(
        run.id,
        "warn",
        "Outlook delivery failed: no recipients configured.",
        { connectorId: OUTLOOK_CONNECTOR_ID },
      );
      return {
        retryable: false,
        error: "No Outlook notification recipients are configured.",
      };
    }
    if (outlookBlock === "no-default-target") {
      await this.host.finishRunStep(
        run.id,
        stepId,
        "failed",
        "No default Outlook notification recipients are configured.",
      );
      await this.host.appendRunLog(
        run.id,
        "warn",
        "Outlook delivery failed: no default recipients configured.",
        { connectorId: OUTLOOK_CONNECTOR_ID },
      );
      return {
        retryable: false,
        error: "No default Outlook notification recipients are configured.",
      };
    }

    if (!tenant) {
      await this.host.finishRunStep(
        run.id,
        stepId,
        "failed",
        "No tenant session was available for Outlook delivery.",
      );
      await this.host.appendRunLog(run.id, "warn", "Outlook delivery failed: no tenant session available.", {
        connectorId: OUTLOOK_CONNECTOR_ID,
      });
      return {
        retryable: false,
        error: "No tenant session was available for Outlook delivery.",
      };
    }
    const factory = findConnectorFactory(OUTLOOK_CONNECTOR_ID);
    if (!factory) {
      await this.host.finishRunStep(
        run.id,
        stepId,
        "failed",
        "Outlook connector is not registered.",
      );
      await this.host.appendRunLog(run.id, "warn", "Outlook delivery failed: connector is not registered.", {
        connectorId: OUTLOOK_CONNECTOR_ID,
      });
      return { retryable: false, error: "Outlook connector is not registered." };
    }

    const client = this.host.msalClientForTenant(tenant);
    const openBrowser = this.host.openBrowser;
    let scheduledAuthRequired = false;
    const authRecovery = "Scheduled notification needs Microsoft sign-in or additional permissions. Open Connectors and test the connection before retrying delivery.";
    const tenantSession = createTenantSession({
      client,
      tenantId: tenant.id,
      username: tenant.username,
      homeAccountId: tenant.homeAccountId,
      authority: tenant.appRegistration?.authority,
      acquireInteractive: async (scopes) => {
        if (run.trigger === "schedule") {
          scheduledAuthRequired = true;
          throw new Error(authRecovery);
        }
        const result = await runInteractiveFlow({
          client,
          scopes,
          openBrowser,
          ...signInTargetFor(tenant),
        });
        assertSignedInAccount(result, connectedAccountOf(tenant));
        return result;
      },
    });

    let instance: Awaited<ReturnType<typeof factory.build>> | undefined;
    try {
      instance = await factory.build({
        tenant: tenantSession,
        config: baseConfig,
        secrets: this.host.connectorSecretsFor(OUTLOOK_CONNECTOR_ID),
        ...this.transportFor(run),
        log: () => undefined,
        idempotencyKeyFor: (stepId, iteration) =>
          `${run.id}:outlook-delivery:${stepId}:${iteration}`,
      });
      const capabilities = instance.capabilities as {
        sendMail?: (args: {
          to?: string[];
          subject: string;
          markdown: string;
          idempotencyKey: string;
        }) => Promise<unknown>;
      };
      if (typeof capabilities.sendMail !== "function") {
        throw new Error("Outlook connector does not expose sendMail.");
      }
      const markdown = formatOutlookDeliveryMessage(run, agent, tenant);
      const subject = formatDeliveryEmailSubject(run, agent);
      const idempotencyKey = `${run.id}:${stepId}:send-mail:0`;
      const args: {
        to?: string[];
        subject: string;
        markdown: string;
        idempotencyKey: string;
      } = { subject, markdown, idempotencyKey };
      if (recipients && recipients.length > 0) args.to = recipients;
      if (attempt) await this.beginSend(attempt, stepId);
      const auditStartedAt = Date.now();
      const result = await capabilities.sendMail(args);
      if (attempt) attempt.accepted = true;
      const audit = createDeliveryAuditEntry({
        runId: run.id,
        stepId,
        connector: OUTLOOK_CONNECTOR_ID,
        capability: "send-mail@1",
        idempotencyKey,
        egressTarget: "outlook:recipients=redacted",
        args: { target: targetLabel, subject, markdown },
        status: "success",
        startedAt: auditStartedAt,
        result,
      });
      await this.host.finishRunStep(
        run.id,
        stepId,
        "completed",
        `Run report sent to ${targetLabel}.`,
      );
      await this.host.appendRunLog(run.id, "info", "Run report delivered by Outlook.", {
        connectorId: OUTLOOK_CONNECTOR_ID,
        connectorAudit: audit as unknown as Record<string, unknown>,
      });
      return { retryable: false };
    } catch (error) {
      if (attempt?.accepted) throw error;
      const mismatch = accountMismatchIn(error);
      const message = scheduledAuthRequired
        ? authRecovery
        : mismatch?.message ?? (error instanceof Error ? error.message : String(error));
      const audit = createDeliveryAuditEntry({
        runId: run.id,
        stepId,
        connector: OUTLOOK_CONNECTOR_ID,
        capability: "send-mail@1",
        idempotencyKey: `${run.id}:${stepId}:send-mail:0`,
        egressTarget: "outlook:recipients=redacted",
        args: { target: targetLabel },
        status: "failure",
        startedAt: Date.now(),
        error,
      });
      const retryable = !scheduledAuthRequired && !mismatch && isRetryableDeliveryError(error, Boolean(attempt?.stepId));
      await this.finishFailedDelivery(
        attempt, run.id, stepId, `Outlook delivery failed: ${message}`, retryable, message,
      );
      await this.host.appendRunLog(run.id, "warn", `Outlook delivery failed: ${message}`, {
        connectorId: OUTLOOK_CONNECTOR_ID,
        connectorAudit: audit as unknown as Record<string, unknown>,
      });
      return { retryable, error: message };
    } finally {
      await instance?.dispose().catch(() => undefined);
    }
  }

  private async deliverRunToSlack(run: RunRecord, attempt: DeliveryAttempt): Promise<RunDeliveryResult> {
    const persisted = await this.host.read();
    const agent = persisted.installedAgents.find(
      (candidate) => candidate.slug === run.agentSlug || candidate.id === run.agentSlug,
    );
    const delivery = agent?.delivery?.slack;
    if (!agent || !delivery?.enabled) return { retryable: false };

    const evaluation = evaluateRunDeliveryRule(run, delivery, "Slack");
    if (!evaluation.shouldSend) {
      await this.host.appendRunStep(run.id, {
        label: "Slack notification not sent",
        status: "skipped",
        detail: evaluation.detail,
      });
      await this.host.appendRunLog(run.id, "info", `Slack delivery skipped: ${evaluation.detail}`, {
        connectorId: SLACK_CONNECTOR_ID,
      });
      return { retryable: false };
    }

    const baseConfig = persisted.connectors?.[SLACK_CONNECTOR_ID]?.config ?? {};
    const channel =
      delivery.useDefaultChannel === false ? delivery.channel?.trim() : undefined;
    const targetLabel = slackDeliveryTargetLabel(delivery, baseConfig);
    const stepId = await this.host.appendRunStep(run.id, {
      label: "Send run report to Slack",
      status: "running",
      detail: `${evaluation.detail} Target: ${targetLabel}.`,
    });

    const slackBlock = deliveryBlock("slack", agent.delivery, baseConfig, true);
    if (slackBlock === "no-target") {
      await this.host.finishRunStep(
        run.id,
        stepId,
        "failed",
        "No Slack notification channel is configured.",
      );
      await this.host.appendRunLog(run.id, "warn", "Slack delivery failed: no channel configured.", {
        connectorId: SLACK_CONNECTOR_ID,
      });
      return { retryable: false, error: "No Slack notification channel is configured." };
    }
    if (slackBlock === "no-default-target") {
      await this.host.finishRunStep(
        run.id,
        stepId,
        "failed",
        "No default Slack notification channel is configured.",
      );
      await this.host.appendRunLog(
        run.id,
        "warn",
        "Slack delivery failed: no default channel configured.",
        { connectorId: SLACK_CONNECTOR_ID },
      );
      return {
        retryable: false,
        error: "No default Slack notification channel is configured.",
      };
    }

    const factory = findConnectorFactory(SLACK_CONNECTOR_ID);
    if (!factory) {
      await this.host.finishRunStep(
        run.id,
        stepId,
        "failed",
        "Slack connector is not registered.",
      );
      await this.host.appendRunLog(run.id, "warn", "Slack delivery failed: connector is not registered.", {
        connectorId: SLACK_CONNECTOR_ID,
      });
      return { retryable: false, error: "Slack connector is not registered." };
    }

    const tenant = resolveRunTenant(persisted, run);
    let instance: Awaited<ReturnType<typeof factory.build>> | undefined;
    try {
      instance = await factory.build({
        tenant: createLocalOnlyTenantSession(),
        config: baseConfig,
        secrets: this.host.connectorSecretsFor(SLACK_CONNECTOR_ID),
        ...this.transportFor(run),
        log: () => undefined,
        idempotencyKeyFor: (stepId, iteration) =>
          `${run.id}:slack-delivery:${stepId}:${iteration}`,
      });
      const capabilities = instance.capabilities as {
        sendMessage?: (args: {
          channel?: string;
          text: string;
          idempotencyKey: string;
        }) => Promise<unknown>;
      };
      if (typeof capabilities.sendMessage !== "function") {
        throw new Error("Slack connector does not expose sendMessage.");
      }
      const text = formatChatDeliveryMessage(run, agent, tenant);
      const idempotencyKey = `${run.id}:${stepId}:send-message:0`;
      const args: { channel?: string; text: string; idempotencyKey: string } = {
        text,
        idempotencyKey,
      };
      if (channel) args.channel = channel;
      await this.beginSend(attempt, stepId);
      const auditStartedAt = Date.now();
      const result = await capabilities.sendMessage(args);
      attempt.accepted = true;
      const audit = createDeliveryAuditEntry({
        runId: run.id,
        stepId,
        connector: SLACK_CONNECTOR_ID,
        capability: "send-message@1",
        idempotencyKey,
        egressTarget: `slack:${targetLabel}`,
        args: { target: targetLabel, text },
        status: "success",
        startedAt: auditStartedAt,
        result,
      });
      await this.host.finishRunStep(
        run.id,
        stepId,
        "completed",
        `Run report sent to ${targetLabel}.`,
      );
      await this.host.appendRunLog(run.id, "info", "Run report delivered to Slack.", {
        connectorId: SLACK_CONNECTOR_ID,
        connectorAudit: audit as unknown as Record<string, unknown>,
      });
      return { retryable: false };
    } catch (error) {
      if (attempt.accepted) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const audit = createDeliveryAuditEntry({
        runId: run.id,
        stepId,
        connector: SLACK_CONNECTOR_ID,
        capability: "send-message@1",
        idempotencyKey: `${run.id}:${stepId}:send-message:0`,
        egressTarget: `slack:${targetLabel}`,
        args: { target: targetLabel },
        status: "failure",
        startedAt: Date.now(),
        error,
      });
      const retryable = isRetryableDeliveryError(error, Boolean(attempt.stepId));
      await this.finishFailedDelivery(
        attempt, run.id, stepId, `Slack delivery failed: ${message}`, retryable, message,
      );
      await this.host.appendRunLog(run.id, "warn", `Slack delivery failed: ${message}`, {
        connectorId: SLACK_CONNECTOR_ID,
        connectorAudit: audit as unknown as Record<string, unknown>,
      });
      return { retryable, error: message };
    } finally {
      await instance?.dispose().catch(() => undefined);
    }
  }

  private async deliverRunToDiscord(run: RunRecord, attempt: DeliveryAttempt): Promise<RunDeliveryResult> {
    const persisted = await this.host.read();
    const agent = persisted.installedAgents.find(
      (candidate) => candidate.slug === run.agentSlug || candidate.id === run.agentSlug,
    );
    const delivery = agent?.delivery?.discord;
    if (!agent || !delivery?.enabled) return { retryable: false };

    const evaluation = evaluateRunDeliveryRule(run, delivery, "Discord");
    if (!evaluation.shouldSend) {
      await this.host.appendRunStep(run.id, {
        label: "Discord notification not sent",
        status: "skipped",
        detail: evaluation.detail,
      });
      await this.host.appendRunLog(run.id, "info", `Discord delivery skipped: ${evaluation.detail}`, {
        connectorId: DISCORD_CONNECTOR_ID,
      });
      return { retryable: false };
    }

    const baseConfig = persisted.connectors?.[DISCORD_CONNECTOR_ID]?.config ?? {};
    const threadId =
      delivery.useDefaultWebhook === false ? delivery.threadId?.trim() : undefined;
    const targetLabel = discordDeliveryTargetLabel(delivery, baseConfig);
    const stepId = await this.host.appendRunStep(run.id, {
      label: "Send run report to Discord",
      status: "running",
      detail: `${evaluation.detail} Target: ${targetLabel}.`,
    });

    const factory = findConnectorFactory(DISCORD_CONNECTOR_ID);
    if (!factory) {
      await this.host.finishRunStep(
        run.id,
        stepId,
        "failed",
        "Discord connector is not registered.",
      );
      await this.host.appendRunLog(
        run.id,
        "warn",
        "Discord delivery failed: connector is not registered.",
        { connectorId: DISCORD_CONNECTOR_ID },
      );
      return { retryable: false, error: "Discord connector is not registered." };
    }

    const tenant = resolveRunTenant(persisted, run);
    let instance: Awaited<ReturnType<typeof factory.build>> | undefined;
    try {
      instance = await factory.build({
        tenant: createLocalOnlyTenantSession(),
        config: baseConfig,
        secrets: this.host.connectorSecretsFor(DISCORD_CONNECTOR_ID),
        ...this.transportFor(run),
        log: () => undefined,
        idempotencyKeyFor: (stepId, iteration) =>
          `${run.id}:discord-delivery:${stepId}:${iteration}`,
      });
      const capabilities = instance.capabilities as {
        sendMessage?: (args: {
          text: string;
          threadId?: string;
          idempotencyKey: string;
        }) => Promise<unknown>;
      };
      if (typeof capabilities.sendMessage !== "function") {
        throw new Error("Discord connector does not expose sendMessage.");
      }
      const text = formatChatDeliveryMessage(run, agent, tenant);
      const idempotencyKey = `${run.id}:${stepId}:send-message:0`;
      const args: { text: string; threadId?: string; idempotencyKey: string } = {
        text,
        idempotencyKey,
      };
      if (threadId) args.threadId = threadId;
      await this.beginSend(attempt, stepId);
      const auditStartedAt = Date.now();
      const result = await capabilities.sendMessage(args);
      attempt.accepted = true;
      const audit = createDeliveryAuditEntry({
        runId: run.id,
        stepId,
        connector: DISCORD_CONNECTOR_ID,
        capability: "send-message@1",
        idempotencyKey,
        egressTarget: `discord:${targetLabel}`,
        args: { target: targetLabel, text },
        status: "success",
        startedAt: auditStartedAt,
        result,
      });
      await this.host.finishRunStep(
        run.id,
        stepId,
        "completed",
        `Run report sent to ${targetLabel}.`,
      );
      await this.host.appendRunLog(run.id, "info", "Run report delivered to Discord.", {
        connectorId: DISCORD_CONNECTOR_ID,
        connectorAudit: audit as unknown as Record<string, unknown>,
      });
      return { retryable: false };
    } catch (error) {
      if (attempt.accepted) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const audit = createDeliveryAuditEntry({
        runId: run.id,
        stepId,
        connector: DISCORD_CONNECTOR_ID,
        capability: "send-message@1",
        idempotencyKey: `${run.id}:${stepId}:send-message:0`,
        egressTarget: `discord:${targetLabel}`,
        args: { target: targetLabel },
        status: "failure",
        startedAt: Date.now(),
        error,
      });
      const retryable = isRetryableDeliveryError(error, Boolean(attempt.stepId));
      await this.finishFailedDelivery(
        attempt, run.id, stepId, `Discord delivery failed: ${message}`, retryable, message,
      );
      await this.host.appendRunLog(run.id, "warn", `Discord delivery failed: ${message}`, {
        connectorId: DISCORD_CONNECTOR_ID,
        connectorAudit: audit as unknown as Record<string, unknown>,
      });
      return { retryable, error: message };
    } finally {
      await instance?.dispose().catch(() => undefined);
    }
  }

  private async deliverRunToSignal(run: RunRecord, attempt: DeliveryAttempt): Promise<RunDeliveryResult> {
    const persisted = await this.host.read();
    const agent = persisted.installedAgents.find(
      (candidate) => candidate.slug === run.agentSlug || candidate.id === run.agentSlug,
    );
    const delivery = agent?.delivery?.signal;
    if (!agent || !delivery?.enabled) return { retryable: false };

    const evaluation = evaluateRunDeliveryRule(run, delivery, "Signal");
    if (!evaluation.shouldSend) {
      await this.host.appendRunStep(run.id, {
        label: "Signal notification not sent",
        status: "skipped",
        detail: evaluation.detail,
      });
      await this.host.appendRunLog(run.id, "info", `Signal delivery skipped: ${evaluation.detail}`, {
        connectorId: SIGNAL_CONNECTOR_ID,
      });
      return { retryable: false };
    }

    const baseConfig = persisted.connectors?.[SIGNAL_CONNECTOR_ID]?.config ?? {};
    const recipient =
      delivery.useDefaultRecipient === false
        ? delivery.recipient?.trim()
        : readConfigLabel(baseConfig, "defaultRecipient");
    const targetLabel = signalDeliveryTargetLabel(delivery, baseConfig);
    const stepId = await this.host.appendRunStep(run.id, {
      label: "Send run report to Signal",
      status: "running",
      detail: `${evaluation.detail} Target: ${targetLabel}.`,
    });

    if (deliveryBlock("signal", agent.delivery, baseConfig, true)) {
      await this.host.finishRunStep(
        run.id,
        stepId,
        "failed",
        "No Signal notification recipient is configured.",
      );
      await this.host.appendRunLog(
        run.id,
        "warn",
        "Signal delivery failed: no recipient configured.",
        { connectorId: SIGNAL_CONNECTOR_ID },
      );
      return { retryable: false, error: "No Signal notification recipient is configured." };
    }

    const factory = findConnectorFactory(SIGNAL_CONNECTOR_ID);
    if (!factory) {
      await this.host.finishRunStep(
        run.id,
        stepId,
        "failed",
        "Signal connector is not registered.",
      );
      await this.host.appendRunLog(run.id, "warn", "Signal delivery failed: connector is not registered.", {
        connectorId: SIGNAL_CONNECTOR_ID,
      });
      return { retryable: false, error: "Signal connector is not registered." };
    }

    const tenant = resolveRunTenant(persisted, run);
    let instance: Awaited<ReturnType<typeof factory.build>> | undefined;
    try {
      instance = await factory.build({
        tenant: createLocalOnlyTenantSession(),
        config: baseConfig,
        secrets: this.host.connectorSecretsFor(SIGNAL_CONNECTOR_ID),
        ...this.transportFor(run),
        log: () => undefined,
        idempotencyKeyFor: (stepId, iteration) =>
          `${run.id}:signal-delivery:${stepId}:${iteration}`,
      });
      const capabilities = instance.capabilities as {
        sendMessage?: (args: {
          to?: string;
          text: string;
          idempotencyKey: string;
        }) => Promise<unknown>;
      };
      if (typeof capabilities.sendMessage !== "function") {
        throw new Error("Signal connector does not expose sendMessage.");
      }
      const text = formatPlainDeliveryMessage(run, agent, tenant);
      const idempotencyKey = `${run.id}:${stepId}:send-message:0`;
      const args: { to?: string; text: string; idempotencyKey: string } = {
        text,
        idempotencyKey,
      };
      if (delivery.useDefaultRecipient === false) args.to = recipient;
      await this.beginSend(attempt, stepId);
      const auditStartedAt = Date.now();
      const result = await capabilities.sendMessage(args);
      attempt.accepted = true;
      const audit = createDeliveryAuditEntry({
        runId: run.id,
        stepId,
        connector: SIGNAL_CONNECTOR_ID,
        capability: "send-message@1",
        idempotencyKey,
        egressTarget: "signal:to=redacted",
        args: { target: targetLabel, text },
        status: "success",
        startedAt: auditStartedAt,
        result,
      });
      await this.host.finishRunStep(
        run.id,
        stepId,
        "completed",
        `Run report sent to ${targetLabel}.`,
      );
      await this.host.appendRunLog(run.id, "info", "Run report delivered to Signal.", {
        connectorId: SIGNAL_CONNECTOR_ID,
        connectorAudit: audit as unknown as Record<string, unknown>,
      });
      return { retryable: false };
    } catch (error) {
      if (attempt.accepted) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const audit = createDeliveryAuditEntry({
        runId: run.id,
        stepId,
        connector: SIGNAL_CONNECTOR_ID,
        capability: "send-message@1",
        idempotencyKey: `${run.id}:${stepId}:send-message:0`,
        egressTarget: "signal:to=redacted",
        args: { target: targetLabel },
        status: "failure",
        startedAt: Date.now(),
        error,
      });
      const retryable = isRetryableDeliveryError(error);
      await this.finishFailedDelivery(
        attempt, run.id, stepId, `Signal delivery failed: ${message}`, retryable, message,
      );
      await this.host.appendRunLog(run.id, "warn", `Signal delivery failed: ${message}`, {
        connectorId: SIGNAL_CONNECTOR_ID,
        connectorAudit: audit as unknown as Record<string, unknown>,
      });
      return { retryable, error: message };
    } finally {
      await instance?.dispose().catch(() => undefined);
    }
  }
}

/**
 * Connectors wrap token errors in their own auth error. Another account or
 * directory signing in has its own recovery copy, and retrying would only
 * open the same sign-in again.
 */
function accountMismatchIn(error: unknown): TenantAccountMismatchError | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (current instanceof TenantAccountMismatchError) return current;
    current = current.cause;
  }
  return undefined;
}
