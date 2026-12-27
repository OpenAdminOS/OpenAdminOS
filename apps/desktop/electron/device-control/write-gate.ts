import type { WriteAction, WritePlan, WritePlanRiskAssessment } from "@openadminos/agent-sdk";
import { assessWritePlanSafely } from "@openadminos/runtime";
import { lookupEndpoint } from "../graph-catalog.js";
import type { CdpEvent } from "./cdp/transport.js";
import { frameNavigationAllowed, hostMatches, isSignIn, navigationAllowed, secureUrl, PORTALS, type PortalId } from "./portals.js";
import { DeviceControlRefusal } from "./refusal.js";
import type { PortalPage } from "./snapshot.js";
import { backendTenantSignals } from "./tenant-check.js";

export const HELD_WRITE_LIMIT = 20;
export const WRITE_REVIEW_TIMEOUT_MS = 5 * 60_000;
const MAX_REQUEST_BODY_BYTES = 256 * 1024;
const GRAPH_HOST = "graph.microsoft.com";

export type WriteDecision = "confirm" | "reject" | "dry-run";
export type WriteOutcome = WriteDecision | "timeout" | "session-stop" | "refused" | "failed";

export interface PortalProposal {
  tenantId: string;
  sessionId: string;
  mcpId: "windows" | "macos";
  dryRun?: boolean;
  portal: PortalId;
  initiator: "device-control" | "gateway";
  clientId?: string;
  clientName?: string;
  plan: WritePlan;
  riskAssessment: WritePlanRiskAssessment;
  requiredScopes: string[];
}

// Implementations park the plan at the standard typed confirmation gate.
// Approval resolves decision only after all host checks. The browser request
// remains the only apply path. Aborting must retire the pending review.
export interface PortalRuns {
  park(input: PortalProposal, signal: AbortSignal): Promise<{
    runId: string;
    decision: Promise<WriteDecision>;
    finish(outcome: WriteOutcome, summary: string): Promise<void>;
  }>;
}

export interface SessionClock {
  now(): number;
  schedule(callback: () => void, delay: number): () => void;
}

export const systemClock: SessionClock = {
  now: Date.now,
  schedule(callback, delay) {
    const timer = setTimeout(callback, delay);
    timer.unref();
    return () => clearTimeout(timer);
  },
};

interface PausedRequest {
  url: string;
  method: string;
  hasPostData?: boolean;
  postData?: string;
  postDataEntries?: { bytes?: string }[];
}

function readBody(request: PausedRequest): { complete: boolean; data?: unknown } {
  let text = request.postData;
  if (request.postDataEntries?.length) {
    const entries = request.postDataEntries;
    if (entries.some((entry) => typeof entry.bytes !== "string") ||
        entries.reduce((sum, entry) => sum + entry.bytes!.length, 0) > Math.ceil(MAX_REQUEST_BODY_BYTES / 3) * 4 + entries.length * 4) {
      return { complete: false };
    }
    const bytes = Buffer.concat(entries.map((entry) => Buffer.from(entry.bytes!, "base64")));
    text = bytes.toString("utf8");
    if (!Buffer.from(text, "utf8").equals(bytes)) return { complete: false };
  }
  if (text === undefined) return { complete: !request.hasPostData };
  if (Buffer.byteLength(text) > MAX_REQUEST_BODY_BYTES) return { complete: false };
  try { return { complete: true, data: JSON.parse(text) }; }
  catch { return { complete: true, data: text }; }
}

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function graphBatch(url: URL, body: unknown): Record<string, unknown>[] | undefined {
  if (url.hostname !== GRAPH_HOST || !/^\/(?:beta|v1\.0)\/\$batch\/?$/i.test(url.pathname)) return undefined;
  const items = object(body)?.requests;
  if (!Array.isArray(items) || items.length < 1 || items.length > 20) return undefined;
  const ids = new Set<string>();
  const entries: Record<string, unknown>[] = [];
  for (const item of items) {
    const entry = object(item);
    if (!entry || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) ||
        typeof entry.method !== "string" || typeof entry.url !== "string" ||
        !/^\/(?!\/)[^\\#\s]+$/.test(entry.url)) return undefined;
    ids.add(entry.id);
    // Browser batch bodies can contain per-request headers. Keep only the
    // request details the confirmation view and risk assessment need.
    entries.push({ id: entry.id, method: entry.method, url: entry.url, body: entry.body });
  }
  return entries;
}

export function isCuratedReadPost(url: URL, body: unknown): boolean {
  const batch = graphBatch(url, body);
  if (batch) return batch.every((entry) => entry.method === "GET" && entry.body === undefined);
  const query = object(body);
  return url.hostname === "management.azure.com" &&
    /^\/providers\/Microsoft\.ResourceGraph\/resources\/?$/i.test(url.pathname) &&
    typeof query?.query === "string" && query.query.trim().length > 0;
}

function graphPath(path: string): string {
  return path.replace(/^\/(?:beta|v1\.0)(?=\/)/i, "");
}

function makeProposal(
  url: URL, method: string, body: ReturnType<typeof readBody>,
): Pick<PortalProposal, "plan" | "requiredScopes" | "riskAssessment"> {
  const requiredScopes = new Set<string>();
  const writeMethods = ["POST", "PUT", "PATCH", "DELETE"] as const;
  const buildAction = (
    id: string, host: string, path: string, verb: string, data: unknown, complete: boolean,
  ): WriteAction => {
    const graphMethod = writeMethods.find((value) => verb === value);
    const isGraph = host === GRAPH_HOST && graphMethod;
    const endpoint = isGraph ? lookupEndpoint(graphMethod, graphPath(path).split("?")[0]!) : null;
    for (const scope of endpoint?.scopesDelegated ?? []) {
      if (/ReadWrite|Write/.test(scope)) requiredScopes.add(scope);
    }
    const action: WriteAction = {
      id, kind: isGraph ? "graph-write" : "portal-request",
      label: endpoint?.summary || `${verb} ${host}`,
      description: `${verb} ${host}${path}`,
      severity: verb === "DELETE" ? "destructive" : "default",
      metadata: { host, path, method: verb, bodyAvailable: complete, ...(isGraph ? { knownEndpoint: !!endpoint } : {}) },
    };
    if (isGraph) action.request = { method: graphMethod, path: graphPath(path), ...(data !== undefined ? { body: data } : {}) };
    else if (data !== undefined) action.metadata!.body = data;
    return action;
  };

  const isBatch = url.hostname === GRAPH_HOST && /^\/(?:beta|v1\.0)\/\$batch\/?$/i.test(url.pathname);
  const batch = isBatch ? graphBatch(url, body.data) : undefined;
  const actions = batch
    ? batch.map((entry, index) => buildAction(`portal-${index}`, url.hostname, String(entry.url), String(entry.method), entry.body, body.complete))
    : [buildAction("portal-0", url.hostname, url.pathname + url.search, method, isBatch ? undefined : body.data, body.complete && !isBatch)];
  const plan: WritePlan = {
    summary: `The managed portal is waiting to send ${method} to ${url.hostname}.`,
    confirmationPhrase: `APPLY ${actions.length} ${actions.length === 1 ? "CHANGE" : "CHANGES"}`,
    actions,
  };
  const riskAssessment = assessWritePlanSafely(plan, {});
  if (riskAssessment.status === "complete") {
    const actionIds = actions.filter((action) => action.kind !== "graph-write" || action.metadata?.knownEndpoint === false).map((action) => action.id);
    if (actionIds.length) riskAssessment.flags.push({
      id: "portal-backend-write", severity: "danger", title: "Portal request needs review",
      explanation: "Review the request in the confirmation. Its effects could not be classified by the Graph catalog.", actionIds,
    });
  }
  return { plan, riskAssessment, requiredScopes: [...requiredScopes].sort() };
}

interface GateOptions {
  page: PortalPage;
  clock: SessionClock;
  runs?: PortalRuns;
  tenantId: string;
  deviceSessionId: string;
  mcpId: "windows" | "macos";
  dryRun?: boolean;
  mode: "read" | "write";
  portal(): PortalId | undefined;
  topFrameId?: () => string | undefined;
  signInActive(): boolean;
  observeTenant(signals: string[]): boolean;
  canWrite(): boolean;
  stillMayWrite(portal: PortalId): Promise<boolean>;
  audit(outcome: string, url: URL | undefined, portal?: PortalId): Promise<void>;
  gateFailed(error?: DeviceControlRefusal): void;
}

interface Held {
  key: string;
  requestId: string;
  sessionId: string | undefined;
  url: URL;
  portal: PortalId;
  abort: AbortController;
  cancelTimer: () => void;
  expiresAt: number;
  settling?: Promise<WriteOutcome>;
}

const OUTCOME_SUMMARY: Record<WriteOutcome, string> = {
  confirm: "The browser released the approved portal request.",
  reject: "The portal request was blocked. Review the portal and try again if needed.",
  "dry-run": "Dry run. The portal would have sent this request.",
  timeout: "The review expired. Re-open the portal and review a new plan.",
  "session-stop": "The session ended. Re-open the portal to prepare a new plan.",
  refused: "The request could not be approved safely. Re-open the portal and review the current page.",
  failed: "The browser disconnected while handling the request. Re-open the portal and verify the current state.",
};

export class WriteGate {
  private held = new Map<string, Held>();
  private inFlight = new Set<Promise<void>>();
  private childSessions = new Set<string>();
  private halted = false;

  constructor(private options: GateOptions) {}

  async enable(): Promise<void> {
    await this.enableSession(this.options.page.sessionId);
  }

  async enableChild(sessionId: string): Promise<void> {
    if (this.halted) {
      throw new DeviceControlRefusal("write-gate", "The write gate stopped before a portal frame or worker could attach. Re-open the portal.");
    }
    this.childSessions.add(sessionId);
    try {
      await this.enableSession(sessionId);
    } catch (error) {
      this.childSessions.delete(sessionId);
      throw error;
    }
  }

  private async enableSession(sessionId: string | undefined): Promise<void> {
    await this.send("Network.enable", {}, sessionId);
    await this.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] }, sessionId);
  }

  detachChild(sessionId: string): void {
    this.childSessions.delete(sessionId);
    for (const held of this.held.values()) {
      if (held.sessionId === sessionId) void this.settle(held, "failed");
    }
  }

  private send(method: string, params: Record<string, unknown>, sessionId: string | undefined): Promise<unknown> {
    return this.options.page.transport.send(method, params, sessionId);
  }

  private fail(requestId: string, sessionId: string | undefined): Promise<unknown> {
    return this.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }, sessionId);
  }

  private continue(requestId: string, sessionId: string | undefined): Promise<unknown> {
    return this.send("Fetch.continueRequest", { requestId }, sessionId);
  }

  async handle(event: CdpEvent): Promise<void> {
    const isMainSession = event.sessionId === this.options.page.sessionId;
    const isChildSession = event.sessionId !== undefined && this.childSessions.has(event.sessionId);
    if (!isMainSession && !isChildSession) return;
    if (event.method === "Network.webSocketCreated") {
      const portal = this.options.portal();
      if (this.halted || !portal || typeof event.params.url !== "string") return;
      let url: URL;
      try { url = new URL(event.params.url); }
      catch { return; }
      if ((url.protocol === "wss:" || url.protocol === "ws:") && hostMatches(url.hostname.replace(/\.$/, ""), PORTALS[portal].backendHosts)) {
        this.halted = true;
        this.options.gateFailed(new DeviceControlRefusal("portal-websocket",
          "This portal page opened a live connection that OpenAdminOS cannot review. The session stopped. Re-open the portal to try again."));
      }
      return;
    }
    if (event.method !== "Fetch.requestPaused") return;
    const requestId = event.params.requestId as string;
    const request = event.params.request as PausedRequest;
    const url = secureUrl(request.url);
    const portal = this.options.portal();
    const document = event.params.resourceType === "Document";
    const topFrameId = this.options.topFrameId?.();
    const frameId = typeof event.params.frameId === "string" ? event.params.frameId : undefined;
    const isSubframe = isChildSession || (topFrameId !== undefined && frameId !== undefined && frameId !== topFrameId);
    const refuse = async (reason: string) => {
      await this.fail(requestId, event.sessionId);
      await this.options.audit(reason, url, portal);
    };
    const allowedDocument = url && portal ? (isSubframe ? frameNavigationAllowed(url.href, [portal]) : navigationAllowed(url.href, [portal])) : false;
    if (this.halted || !url || !portal || (document && !allowedDocument)) {
      await refuse("blocked-navigation");
      return;
    }
    const backend = hostMatches(url.hostname, PORTALS[portal].backendHosts);
    if (backend && !this.options.observeTenant(backendTenantSignals(url))) {
      await refuse("tenant-unconfirmed");
      return;
    }
    if (request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS") {
      await this.continue(requestId, event.sessionId);
      return;
    }
    // Interactive sign-in needs Microsoft sign-in POSTs. Portal tools cannot
    // issue input on sign-in pages, and portal API hosts never use this path.
    if (request.method === "POST" && isSignIn(url) && this.options.signInActive()) {
      await this.continue(requestId, event.sessionId);
      return;
    }
    const body = readBody(request);
    if (backend && request.method === "POST" && body.complete && isCuratedReadPost(url, body.data)) {
      await this.continue(requestId, event.sessionId);
      return;
    }
    if (!backend || this.options.mode !== "write" || !this.options.canWrite()) {
      await refuse("blocked-write");
      return;
    }
    const batchIncomplete = url.hostname === GRAPH_HOST && /^\/(?:beta|v1\.0)\/\$batch\/?$/i.test(url.pathname) && !graphBatch(url, body.data);
    if (!this.options.runs || !body.complete || batchIncomplete || this.held.size + this.inFlight.size >= HELD_WRITE_LIMIT) {
      await refuse(!body.complete || batchIncomplete ? "body-unavailable" : this.options.runs ? "write-limit" : "review-unavailable");
      return;
    }
    const key = `${event.sessionId ?? ""}\0${requestId}`;
    const held: Held = {
      key, requestId, sessionId: event.sessionId, url, portal, abort: new AbortController(),
      expiresAt: this.options.clock.now() + WRITE_REVIEW_TIMEOUT_MS,
      cancelTimer: this.options.clock.schedule(() => this.settle(held, "timeout"), WRITE_REVIEW_TIMEOUT_MS),
    };
    this.held.set(key, held);
    void this.review(held, request, body);
  }

  private async review(held: Held, request: PausedRequest, body: ReturnType<typeof readBody>): Promise<void> {
    try {
      await this.options.audit("held", held.url, held.portal);
      if (held.abort.signal.aborted) return;
      const proposal = makeProposal(held.url, request.method, body);
      const review = await this.options.runs!.park({
        ...proposal, portal: held.portal, tenantId: this.options.tenantId,
        sessionId: this.options.deviceSessionId, mcpId: this.options.mcpId, dryRun: this.options.dryRun, initiator: "device-control",
      }, held.abort.signal);
      const finish = async (outcome: WriteOutcome) => {
        await review.finish(outcome, OUTCOME_SUMMARY[outcome]);
      };
      if (held.abort.signal.aborted) {
        const outcome = held.abort.signal.reason as WriteOutcome;
        await finish(outcome);
        return;
      }
      const decision = this.options.dryRun ? "dry-run" : await new Promise<WriteOutcome>((resolve) => {
        void review.decision.then(resolve, () => resolve("refused"));
        held.abort.signal.addEventListener("abort", () => resolve(held.abort.signal.reason as WriteOutcome), { once: true });
      });
      const outcome = await this.settle(held, ["confirm", "reject", "dry-run"].includes(decision) ? decision : "refused");
      await finish(outcome);
    } catch {
      await this.settle(held, "refused");
      this.options.gateFailed();
    }
  }

  private settle(held: Held, requested: WriteOutcome): Promise<WriteOutcome> {
    if (held.settling) return held.settling;
    this.held.delete(held.key);
    held.cancelTimer();
    // A confirmation can still be waiting on a fresh page check when the
    // session closes. Do not send after the gate has stopped.
    const work = (async (): Promise<WriteOutcome> => {
      let outcome = requested;
      try {
        if (outcome === "confirm" && (this.halted || !await this.options.stillMayWrite(held.portal) || this.halted)) {
          outcome = "refused";
        }
        if (outcome === "confirm") {
          await this.options.audit("approved", held.url, held.portal);
          if (this.options.clock.now() >= held.expiresAt) outcome = "timeout";
          else if (this.halted || !this.options.canWrite()) outcome = "refused";
        }
        if (outcome === "confirm") await this.continue(held.requestId, held.sessionId);
        else await this.fail(held.requestId, held.sessionId);
        await this.options.audit(outcome, held.url, held.portal);
      } catch {
        outcome = "failed";
        await this.fail(held.requestId, held.sessionId).catch(() => undefined);
        this.options.gateFailed();
      } finally {
        held.abort.abort(outcome);
      }
      return outcome;
    })();
    held.settling = work;
    const done = work.then(() => undefined);
    this.inFlight.add(done);
    void done.then(() => this.inFlight.delete(done));
    return work;
  }

  async cancelHeldRequests(): Promise<void> {
    for (const held of this.held.values()) void this.settle(held, "session-stop");
    await Promise.all(this.inFlight);
  }

  async stop(): Promise<void> {
    this.halted = true;
    await this.cancelHeldRequests();
  }
}
