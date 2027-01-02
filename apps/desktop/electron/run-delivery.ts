import { randomUUID } from "node:crypto";
import { requestConnectorConfirmation } from "./connector-confirm-bridge.js";
import { CHANGED, deliveryIntent, deliveryReport, holdDelivery, notificationCapability, runningDeliveryStep } from "./run-delivery-intent.js";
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
  OrganizationRecord,
  RunLogLevel,
  RunRecord,
  RunStepStatus,
  SecretAccessor,
  TenantRecord,
  WhatsAppWebSendResult,
  RunInitiator,
} from "@openadminos/agent-sdk";
import { connectorFailedToConnect, isPortableSkill, runInitiator } from "@openadminos/agent-sdk";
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
  type RunDeliveryQueueItem,
  type RunDeliveryResult,
} from "./run-delivery-format.js";

export interface RunDeliveryPersistedState {
  installedAgents: AgentSummary[];
  runs: RunRecord[];
  tenants: TenantRecord[];
  activeTenantId?: string;
  organizations?: OrganizationRecord[];
  connectors?: Record<string, { config: Record<string, unknown>; deliveryIdentity?: string }>;
  runDeliveryQueue?: RunDeliveryQueueItem[];
}

interface Attempt {
  item: RunDeliveryQueueItem;
  stepId?: string;
  signal?: AbortSignal | null;
  responseStatus?: number;
  uncertain?: boolean;
  changed?: boolean;
  settled?: boolean;
}

/** Match both the prepared item and the durable marker for this exact attempt. */
function ownsDelivery(row: RunDeliveryQueueItem, { item, stepId }: Attempt): boolean {
  return row.id === item.id && row.createdAt === item.createdAt && row.binding === item.binding &&
    ((row.phase === "pending" && row.attempts === item.attempts - 1) ||
      (row.phase === "sending" && row.attempts === item.attempts &&
        row.lastAttemptAt === item.lastAttemptAt && row.stepId === stepId));
}

interface WhatsAppWebDeliveryClient {
  restoreSession(timeoutMs: number): Promise<{ state: string }>;
  sendMessage(input: { to: string; text: string }): Promise<WhatsAppWebSendResult>;
}

export interface RunDeliveryHost {
  notify(runId: string): void;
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

  /** Last check after asynchronous secret and token lookups, including connector-owned 429 retries. */
  private transportFor(run: RunRecord, attempt: Attempt) {
    const transport = run.tenantId && this.host.connectorTransport
      ? this.host.connectorTransport(run.tenantId, { runId: run.id, agentSlug: run.agentSlug, initiator: runInitiator(run) })
      : undefined;
    const guarded: typeof fetch = async (input, init) => {
      attempt.signal = init?.signal;
      attempt.responseStatus = undefined;
      await this.beginSend(attempt);
      // The connector's deadline can expire while the disk write is pending.
      // A late continuation must never start a second, untracked request.
      init?.signal?.throwIfAborted();
      try {
        const response = await (transport?.fetch ?? fetch)(input, init);
        attempt.responseStatus = response.status;
        // A definite refusal is safe to retry when the connector classifies it
        // as transient. An HTTP timeout, 5xx or unreadable success is ambiguous.
        if (response.status >= 400 && response.status < 500 && response.status !== 408) attempt.uncertain = false;
        return response;
      } catch (error) {
        if (!init?.signal?.aborted && connectorFailedToConnect(error)) attempt.uncertain = false;
        throw error;
      }
    };
    return { fetch: guarded, assertEgress: transport?.assertEgress };
  }

  private async beginSend(attempt: Attempt): Promise<void> {
    const { item, stepId } = attempt;
    if (!stepId || attempt.uncertain) throw new Error("Cannot verify the delivery step. Check the original destination.");
    // Keep an outstanding marker write out of the automatic retry path if
    // the connector returns early via its deadline.
    attempt.uncertain = true;
    await this.host.serialize(async () => {
      const current = await this.host.read();
      const run = current.runs.find(r => r.id === item.runId);
      const queue = current.runDeliveryQueue ?? [];
      const row = queue.find(entry => ownsDelivery(entry, attempt));
      if (!run || this.tenantClosed(run) || (run.tenantId && !current.tenants.some(t => t.id === run.tenantId)) || !row ||
          !item.binding || deliveryIntent(current, run, item.connectorId)?.binding !== item.binding) {
        attempt.changed = true;
        attempt.uncertain = false;
        throw new Error(CHANGED);
      }
      await this.host.write({ ...current, runDeliveryQueue: queue.map(entry =>
        entry === row ? { ...item, phase: "sending", stepId } : entry) });
    });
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

  /** Review the exact host-owned target and body. Never rebuild a run or accept a target over IPC. */
  async reviewRunDelivery(runId: string, stepId: string): Promise<void> {
    const review = (state: RunDeliveryPersistedState) => {
      const run = state.runs.find(r => r.id === runId);
      const item = state.runDeliveryQueue?.find(i => i.runId === runId && i.stepId === stepId && i.phase === "review");
      if (!run || !item?.binding || !run.steps.some(step => step.id === stepId && step.deliveryIssue === "unconfirmed")) {
        throw new Error("This delivery is no longer waiting for review. Check the run activity.");
      }
      if (run.tenantId && (state.activeTenantId !== run.tenantId || this.tenantClosed(run) ||
          !state.tenants.some(t => t.id === run.tenantId))) {
        throw new Error("Select the original organization and open the report again.");
      }
      const intent = deliveryIntent(state, run, item.connectorId);
      if (!intent || item.binding !== intent.binding || !intent.body) throw new Error(CHANGED);
      return { item, intent };
    };
    const { item, intent } = review(await this.host.read());
    const capability = findConnectorFactory(item.connectorId)?.descriptor.capabilities.find(c => c.kind === "notify" &&
      c.id === notificationCapability(item.connectorId));
    if (!capability) throw new Error("This connector is unavailable. Check Connections and try again.");
    const { approved } = await requestConnectorConfirmation({
      connectorId: item.connectorId, capability, args: { text: intent.subject ? `Subject: ${intent.subject}\n\n${intent.body}` : intent.body }, egressTarget: intent.target,
      idempotencyKey: `${runId}:${stepId}:review`,
    }, undefined, { target: intent.target });
    if (!approved) return;
    await this.host.serialize(async () => {
      const state = await this.host.read();
      const current = review(state);
      if (current.item.binding !== item.binding) throw new Error(CHANGED);
      const now = new Date().toISOString();
      await this.host.write({
        ...state,
        runDeliveryQueue: state.runDeliveryQueue!.map(row => row === current.item ? {
          id: row.id, runId, connectorId: row.connectorId, binding: row.binding, phase: "pending",
          attempts: 0, createdAt: now, nextAttemptAt: now,
        } : row),
        runs: state.runs.map(r => r.id === runId ? { ...r, steps: r.steps.map(step => step.id === stepId
          ? { ...step, deliveryIssue: undefined, detail: "Delivery unconfirmed. A resend was approved after review." }
          : step) } : r),
      });
    });
    this.host.notify(runId);
    await this.processPendingRunDeliveries();
  }

  private async processRunDeliveryQueue(): Promise<void> {
    for (;;) {
      const item = await this.claimDueRunDelivery();
      if (!item) return;
      const attempt: Attempt = { item };
      const result = await this.processRunDeliveryItem(attempt);
      if (attempt.settled) continue;
      if (attempt.uncertain || attempt.changed) {
        await this.host.serialize(async () => {
          const state = { ...await this.host.read() };
          const row = state.runDeliveryQueue?.find(entry => ownsDelivery(entry, attempt));
          if (!row) return;
          // Keep the useful diagnosis without copying a response body or URL.
          const reason = attempt.signal?.aborted ? "The request timed out."
            : attempt.responseStatus && attempt.responseStatus >= 400 ? `HTTP ${attempt.responseStatus}.` : undefined;
          holdDelivery(state, { ...row, stepId: attempt.stepId }, Boolean(attempt.uncertain), false, reason);
          await this.host.write(state);
        });
        this.host.notify(item.runId);
      } else if (result.retryable && item.attempts < RUN_DELIVERY_MAX_ATTEMPTS) {
        await this.saveFailure(attempt, true, result.error);
      } else {
        await this.removeRunDelivery(attempt);
      }
    }
  }

  private async claimDueRunDelivery(): Promise<RunDeliveryQueueItem | undefined> {
    const now = new Date();
    let claimed: RunDeliveryQueueItem | undefined;
    await this.host.serialize(async () => {
      const current = { ...await this.host.read() };
      // Only this drain can own a live send. A persisted 'sending' row is
      // therefore an abandoned attempt, regardless of delay or retry count.
      const recovered = new Set<string>();
      for (const row of current.runDeliveryQueue ?? []) {
        if (row.phase === "review") continue;
        const run = current.runs.find(r => r.id === row.runId);
        if (!row.binding || row.phase === "sending" || !run ||
            row.binding !== deliveryIntent(current, run, row.connectorId)?.binding) {
          holdDelivery(current, row, row.phase === "sending");
          recovered.add(row.runId);
        } else {
          const stale = runningDeliveryStep(run, row.connectorId);
          if (!stale) continue;
          current.runs = current.runs.map(r => r === run ? { ...r,
            steps: r.steps.map(step => step !== stale ? step : { ...step,
              status: "skipped" as const, finishedAt: now.toISOString(),
              detail: "Delivery preparation stopped before anything was sent.",
            }),
          } : r);
          recovered.add(row.runId);
        }
      }
      if (recovered.size) {
        await this.host.write(current);
        for (const id of recovered) this.host.notify(id);
      }
      const queue = current.runDeliveryQueue ?? [];
      const index = queue.findIndex((item) => {
        if (item.phase !== "pending" || item.attempts >= RUN_DELIVERY_MAX_ATTEMPTS) return false;
        // Never claim a report of an organization that is being disconnected.
        const owner = current.runs.find((candidate) => candidate.id === item.runId);
        if (owner && this.tenantClosed(owner)) return false;
        const dueAt = new Date(item.nextAttemptAt).getTime();
        return !Number.isFinite(dueAt) || dueAt <= now.getTime();
      });
      if (index < 0) return;
      const item = queue[index];
      if (!item) return;
      const attempts = item.attempts + 1;
      const claimedItem: RunDeliveryQueueItem = {
        ...item,
        attempts,
        lastAttemptAt: now.toISOString(),
        nextAttemptAt: new Date(
          now.getTime() + retryDelayForAttempt(attempts),
        ).toISOString(),
      };
      // The single drain owns preparation. Count only dispatched or rescheduled
      // attempts, so a crash before dispatch never strands the final attempt.
      claimed = claimedItem;
    });
    return claimed;
  }

  private async processRunDeliveryItem(attempt: Attempt): Promise<RunDeliveryResult> {
    const { item } = attempt;
    const persisted = await this.host.read();
    const run = persisted.runs.find((candidate) => candidate.id === item.runId);
    if (!run || isPortableSkill(run.agentSlug) || !isTerminalRunStatus(run.status)) {
      return { retryable: false };
    }
    if (item.binding !== deliveryIntent(persisted, run, item.connectorId)?.binding) {
      attempt.changed = true;
      return { retryable: false };
    }
    if (this.tenantClosed(run)) return { retryable: false, error: DISCONNECTED_DELIVERY };
    if (!run.tenantId || !this.host.tenantLease) return this.deliverRunReport(attempt, persisted, deliveryReport(run));
    try {
      return await this.host.tenantLease(run.tenantId, () => this.deliverRunReport(attempt, persisted, deliveryReport(run)));
    } catch (error) {
      if (error instanceof TenantClosedError) return { retryable: false, error: DISCONNECTED_DELIVERY };
      throw error;
    }
  }

  private async deliverRunReport(
    attempt: Attempt,
    persisted: RunDeliveryPersistedState,
    run: RunRecord,
  ): Promise<RunDeliveryResult> {
    const { item } = attempt;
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
    try {
      switch (item.connectorId) {
        case "teams":
          return await this.deliverRunToTeams(run, persisted, attempt);
        case WHATSAPP_WEB_CONNECTOR_ID:
          return await this.deliverRunToWhatsAppWeb(run, persisted, attempt);
        case OUTLOOK_CONNECTOR_ID:
          return await this.deliverRunToOutlook(run, persisted, attempt);
        case SLACK_CONNECTOR_ID:
          return await this.deliverRunToSlack(run, persisted, attempt);
        case DISCORD_CONNECTOR_ID:
          return await this.deliverRunToDiscord(run, persisted, attempt);
        case SIGNAL_CONNECTOR_ID:
          return await this.deliverRunToSignal(run, persisted, attempt);
      }
    } catch (error) {
      if (attempt.settled) {
        console.warn("[delivery] Could not append the delivery log. The delivery decision was saved.");
        return { retryable: false };
      }
      if (attempt.uncertain || attempt.changed) return { retryable: false };
      // A failure saving a decision must leave the durable marker in place.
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

  /** The acknowledgement, activity and removal must survive or fail together. */
  private async completeDelivery(
    attempt: Attempt,
    targetLabel: string,
    message: string,
    audit: ReturnType<typeof createDeliveryAuditEntry>,
  ): Promise<void> {
    const { item, stepId } = attempt;
    // Once the connector accepted the report, only retry the local write.
    attempt.uncertain = true;
    const save = () => this.host.serialize(async () => {
      const current = await this.host.read();
      if (!current.runDeliveryQueue?.some(row => ownsDelivery(row, attempt))) return;
      const state = { ...current };
      const queue = current.runDeliveryQueue.filter(row => !ownsDelivery(row, attempt));
      if (queue.length) state.runDeliveryQueue = queue;
      else delete state.runDeliveryQueue;
      const timestamp = new Date().toISOString();
      state.runs = current.runs.map(run => run.id !== item.runId ? run : {
        ...run,
        steps: run.steps.map(step => step.id !== stepId ? step : {
          ...step, status: "completed", finishedAt: timestamp, detail: `Run report sent to ${targetLabel}.`,
        }),
        logs: [...run.logs, {
          runId: run.id, id: `log_${randomUUID()}`, timestamp, level: "info", message,
          metadata: {
            connectorId: item.connectorId, connectorAudit: audit,
            ...(item.connectorId === WHATSAPP_WEB_CONNECTOR_ID ? { messageId: audit.externalId } : {}),
          },
        }],
      });
      await this.host.write(state);
    });
    await save().catch(save);
    attempt.settled = true;
    attempt.uncertain = false;
    this.host.notify(item.runId);
  }

  /** A known rejection and the retry decision must survive together. */
  private async saveFailure(
    attempt: Attempt,
    retryable: boolean,
    error?: string,
    detail?: string,
  ): Promise<void> {
    const { item, stepId } = attempt;
    const retry = retryable && item.attempts < RUN_DELIVERY_MAX_ATTEMPTS;
    const save = () => this.host.serialize(async () => {
      const current = await this.host.read();
      const entries = current.runDeliveryQueue ?? [];
      const row = entries.find(entry => ownsDelivery(entry, attempt));
      if (!row) return;
      const queue = retry
        ? entries.map(entry => entry === row ? { ...item, phase: "pending" as const, stepId: undefined, lastError: error } : entry)
        : entries.filter(entry => entry !== row);
      const state = { ...current };
      if (queue.length) state.runDeliveryQueue = queue;
      else delete state.runDeliveryQueue;
      if (stepId && detail) {
        const finishedAt = new Date().toISOString();
        state.runs = current.runs.map(run => run.id !== item.runId ? run : {
          ...run,
          steps: run.steps.map(step => step.id !== stepId ? step : {
            ...step, status: "failed", detail, finishedAt,
          }),
        });
      }
      await this.host.write(state);
    });
    await save().catch(save);
    attempt.settled = true;
    // Terminal runs no longer poll. Refresh even if the following log write fails.
    if (stepId) this.host.notify(item.runId);
  }

  private async removeRunDelivery(attempt: Attempt): Promise<void> {
    await this.host.serialize(async () => {
      const current = await this.host.read();
      const queue = (current.runDeliveryQueue ?? []).filter(row => !ownsDelivery(row, attempt));
      const state = { ...current };
      if (queue.length) state.runDeliveryQueue = queue;
      else delete state.runDeliveryQueue;
      await this.host.write(state);
    });
  }

  /** The designed skip for Teams and Outlook delivery of a run with no organization. */
  private async skipWithoutOrganization(run: RunRecord): Promise<RunDeliveryResult> {
    await this.host.appendRunLog(run.id, "warn", NO_ORGANIZATION_DELIVERY_SKIP);
    return { retryable: false, error: NO_ORGANIZATION_DELIVERY_SKIP };
  }

  private async deliverRunToTeams(run: RunRecord, persisted: RunDeliveryPersistedState, attempt: Attempt): Promise<RunDeliveryResult> {
    if (!run.tenantId) return this.skipWithoutOrganization(run);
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
    const stepId = attempt.stepId = await this.host.appendRunStep(run.id, {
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
        ...this.transportFor(run, attempt),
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
      await this.completeDelivery(attempt, targetLabel, "Run report delivered to Microsoft Teams.", audit);
      return { retryable: false };
    } catch (error) {
      if (attempt.uncertain || attempt.changed) return { retryable: false };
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
      const retryable = !scheduledAuthRequired && !mismatch && isRetryableDeliveryError(error, attempt.responseStatus !== undefined);
      await this.saveFailure(attempt, retryable, message, `Microsoft Teams delivery failed: ${message}`);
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

  private async deliverRunToWhatsAppWeb(run: RunRecord, persisted: RunDeliveryPersistedState, attempt: Attempt): Promise<RunDeliveryResult> {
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
    const stepId = attempt.stepId = await this.host.appendRunStep(run.id, {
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
      const auditStartedAt = Date.now();
      // A failed connection check precedes dispatch and can be retried safely.
      const client = this.host.whatsAppWebClient();
      if ((await client.restoreSession(30_000)).state !== "connected") {
        throw new Error("WhatsApp Web is offline. Check the linked device in Connections.");
      }
      await this.beginSend(attempt);
      this.transportFor(run, attempt).assertEgress?.();
      const result = await client.sendMessage({
        to: recipient,
        text,
      });
      if (!result.messageId) throw new Error("WhatsApp did not confirm delivery.");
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
      await this.completeDelivery(attempt, targetLabel, "Run report delivered to WhatsApp Web.", audit);
      return { retryable: false };
    } catch (error) {
      if (attempt.uncertain || attempt.changed) return { retryable: false };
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
      await this.saveFailure(attempt, retryable, message, `WhatsApp delivery failed: ${message}`);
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

  private async deliverRunToOutlook(run: RunRecord, persisted: RunDeliveryPersistedState, attempt: Attempt): Promise<RunDeliveryResult> {
    if (!run.tenantId) return this.skipWithoutOrganization(run);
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
    const stepId = attempt.stepId = await this.host.appendRunStep(run.id, {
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
        ...this.transportFor(run, attempt),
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
      const auditStartedAt = Date.now();
      const result = await capabilities.sendMail(args);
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
      await this.completeDelivery(attempt, targetLabel, "Run report delivered by Outlook.", audit);
      return { retryable: false };
    } catch (error) {
      if (attempt.uncertain || attempt.changed) return { retryable: false };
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
      const retryable = !scheduledAuthRequired && !mismatch && isRetryableDeliveryError(error, attempt.responseStatus !== undefined);
      await this.saveFailure(attempt, retryable, message, `Outlook delivery failed: ${message}`);
      await this.host.appendRunLog(run.id, "warn", `Outlook delivery failed: ${message}`, {
        connectorId: OUTLOOK_CONNECTOR_ID,
        connectorAudit: audit as unknown as Record<string, unknown>,
      });
      return { retryable, error: message };
    } finally {
      await instance?.dispose().catch(() => undefined);
    }
  }

  private async deliverRunToSlack(run: RunRecord, persisted: RunDeliveryPersistedState, attempt: Attempt): Promise<RunDeliveryResult> {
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
    const stepId = attempt.stepId = await this.host.appendRunStep(run.id, {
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
        ...this.transportFor(run, attempt),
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
      const auditStartedAt = Date.now();
      const result = await capabilities.sendMessage(args);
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
      await this.completeDelivery(attempt, targetLabel, "Run report delivered to Slack.", audit);
      return { retryable: false };
    } catch (error) {
      if (attempt.uncertain || attempt.changed) return { retryable: false };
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
      const retryable = isRetryableDeliveryError(error, attempt.responseStatus !== undefined);
      await this.saveFailure(attempt, retryable, message, `Slack delivery failed: ${message}`);
      await this.host.appendRunLog(run.id, "warn", `Slack delivery failed: ${message}`, {
        connectorId: SLACK_CONNECTOR_ID,
        connectorAudit: audit as unknown as Record<string, unknown>,
      });
      return { retryable, error: message };
    } finally {
      await instance?.dispose().catch(() => undefined);
    }
  }

  private async deliverRunToDiscord(run: RunRecord, persisted: RunDeliveryPersistedState, attempt: Attempt): Promise<RunDeliveryResult> {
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
    const stepId = attempt.stepId = await this.host.appendRunStep(run.id, {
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
        ...this.transportFor(run, attempt),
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
      const auditStartedAt = Date.now();
      const result = await capabilities.sendMessage(args);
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
      await this.completeDelivery(attempt, targetLabel, "Run report delivered to Discord.", audit);
      return { retryable: false };
    } catch (error) {
      if (attempt.uncertain || attempt.changed) return { retryable: false };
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
      const retryable = isRetryableDeliveryError(error, attempt.responseStatus !== undefined);
      await this.saveFailure(attempt, retryable, message, `Discord delivery failed: ${message}`);
      await this.host.appendRunLog(run.id, "warn", `Discord delivery failed: ${message}`, {
        connectorId: DISCORD_CONNECTOR_ID,
        connectorAudit: audit as unknown as Record<string, unknown>,
      });
      return { retryable, error: message };
    } finally {
      await instance?.dispose().catch(() => undefined);
    }
  }

  private async deliverRunToSignal(run: RunRecord, persisted: RunDeliveryPersistedState, attempt: Attempt): Promise<RunDeliveryResult> {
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
    const stepId = attempt.stepId = await this.host.appendRunStep(run.id, {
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
        ...this.transportFor(run, attempt),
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
      // signal-cli uses a subprocess rather than the guarded HTTP transport.
      if (!readConfigLabel(baseConfig, "httpUrl")) await this.beginSend(attempt);
      const auditStartedAt = Date.now();
      const result = await capabilities.sendMessage(args);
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
      await this.completeDelivery(attempt, targetLabel, "Run report delivered to Signal.", audit);
      return { retryable: false };
    } catch (error) {
      if (attempt.uncertain || attempt.changed) return { retryable: false };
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
      const retryable = isRetryableDeliveryError(error, attempt.responseStatus !== undefined);
      await this.saveFailure(attempt, retryable, message, `Signal delivery failed: ${message}`);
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
