import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import type { TokenCacheStorage } from "@openadminos/runtime";
import type {
  AgentSummary,
  PendingConnectorConfirmation,
  RunRecord,
  SecretAccessor,
  WhatsAppWebStatus,
} from "@openadminos/agent-sdk";

import { RunDeliveryService, type RunDeliveryHost, type RunDeliveryPersistedState } from "./run-delivery.js";
import type { RunDeliveryQueueItem } from "./run-delivery-format.js";
import type { AppStateStore } from "./state.js";
import { deliveryIntent, stageRunDeliveries, UNBOUND, UNCONFIRMED } from "./run-delivery-intent.js";
import { installConnectorConfirmBridge, respondConnectorConfirm } from "./connector-confirm-bridge.js";
import { createTestAppStateStore } from "../tests/app-state-store-fixture.js";

const tokenStore: TokenCacheStorage = {
  read: async () => "",
  write: async () => undefined,
};

const now = "2020-01-01T08:00:00.000Z";

function completedRun(id: string): RunRecord {
  return {
    id,
    agentSlug: "delivery-agent",
    status: "completed",
    queuedAt: now,
    startedAt: now,
    finishedAt: now,
    trigger: "manual",
    summary: "Run completed.",
    steps: [],
    logs: [],
  };
}

function deliveryAgent(
  whatsappWeb: NonNullable<AgentSummary["delivery"]>["whatsappWeb"],
): AgentSummary {
  return deliveryAgentWith({ whatsappWeb });
}

function deliveryAgentWith(
  delivery: NonNullable<AgentSummary["delivery"]>,
): AgentSummary {
  return {
    id: "delivery-agent",
    slug: "delivery-agent",
    name: "Delivery agent",
    description: "Tests delivery routing.",
    mode: "read",
    category: "devices",
    tier: "agent",
    requiresEntraTier: "free",
    scopes: [],
    author: { name: "OpenAdminOS" },
    version: "1.0.0",
    installedAt: now,
    delivery,
  };
}

function queueItem(runId: string, nextAttemptAt = now) {
  return {
    id: `${runId}:whatsapp-web`,
    runId,
    connectorId: "whatsapp-web",
    attempts: 0,
    createdAt: now,
    nextAttemptAt,
  };
}

function connectorQueueItem(
  runId: string,
  connectorId: "teams" | "outlook" | "slack" | "discord",
  nextAttemptAt = now,
) {
  return {
    id: `${runId}:${connectorId}`,
    runId,
    connectorId,
    attempts: 0,
    createdAt: now,
    nextAttemptAt,
  };
}

async function readJson(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
}

async function writeQueuedState(path: string, value: unknown): Promise<void> {
  const state = value as RunDeliveryPersistedState;
  for (const item of state.runDeliveryQueue ?? []) {
    if (item.binding) continue;
    const run = state.runs.find(r => r.id === item.runId)!;
    item.binding = deliveryIntent(state, run, item.connectorId)?.binding;
    item.phase = "pending";
  }
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function appendStepTo(state: RunDeliveryPersistedState, runId: string, step: Parameters<RunDeliveryHost["appendRunStep"]>[1]) {
  const run = state.runs.find(run => run.id === runId)!;
  const id = `step_delivery_${runId}_${run.steps.length}`;
  run.steps.push({ ...step, id, runId, startedAt: now });
  return id;
}

function createStore(input: {
  statePath: string;
  sendMessage: (args: { to?: string; text: string }) => Promise<{ messageId: string }>;
  disconnect?: () => Promise<WhatsAppWebStatus>;
  restore?: () => Promise<WhatsAppWebStatus>;
}): AppStateStore {
  const connected: WhatsAppWebStatus = {
    state: "connected",
    message: "Linked and ready.",
  };
  return createTestAppStateStore({
    filePath: input.statePath,
    tokenStore,
    userDataPath: join(input.statePath, ".."),
    statsApiUrl: "",
    whatsAppWebClientFactory: () => ({
      getStatus: () => connected,
      restoreSession: input.restore ?? (async () => connected),
      startLogin: async () => connected,
      disconnect:
        input.disconnect ??
        (async () => ({
          state: "not-linked",
          message: "WhatsApp Web was disconnected on this device.",
        })),
      listGroups: async () => [],
      sendMessage: async (args) => ({
        ...(await input.sendMessage(args)),
        to: "My WhatsApp",
        targetType: "self",
      }),
      dispose: () => undefined,
    }),
  });
}

describe("delivery response deadlines", () => {
  for (const connector of ["teams", "outlook", "slack", "discord"] as const) {
    it(`continues the ${connector} queue without repeating uncertain sends`, async (t) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const account = { homeAccountId: "home", tenantId: "tenant-1", username: "admin@example.test" };
      // Outlook only needs HTTP 202. The other send APIs return a message reference.
      const ids = ["slow-marker", "slow-success", "slow-error", "service-error", "mixed-connection-errors"];
      if (connector !== "outlook") ids.push("missing-reference");
      ids.push("next");
      const runs = ids.map((id) => ({
        ...completedRun(id), tenantId: account.tenantId,
      }));
      let state: RunDeliveryPersistedState = {
        runs,
        tenants: [{ ...account, id: account.tenantId, displayName: "Example", addedAt: now }],
        installedAgents: [deliveryAgentWith({ [connector]: { enabled: true } })],
        connectors: {
          teams: { config: { defaultTeamId: "team", defaultChannelId: "channel" } },
          outlook: { config: { defaultRecipients: "fixture@example.test" } },
          slack: { config: { defaultChannel: "C123" } },
          discord: { config: {} },
        },
      };
      for (const run of runs) stageRunDeliveries(state, run);
      const posted: string[] = [];
      let serialized = Promise.resolve();
      const host = {
        notify: () => undefined,
        read: async () => state,
        write: async (next: RunDeliveryPersistedState) => {
          if (next.runDeliveryQueue?.some(item => item.runId === "slow-marker" && item.phase === "sending")) {
            // Let the connector's deadline win while the durable dispatch
            // marker is still being written. The transport must never start.
            t.mock.timers.tick(30_001);
            await new Promise<void>(resolve => setImmediate(resolve));
          }
          state = next;
        },
        serialize: <T>(task: () => Promise<T>) => {
          const result = serialized.then(task);
          serialized = result.then(() => undefined, () => undefined);
          return result;
        },
        appendRunStep: async (...args: Parameters<RunDeliveryHost["appendRunStep"]>) => appendStepTo(state, ...args),
        finishRunStep: () => assert.fail("Uncertain sends and acknowledgements must update the queue and step together."),
        appendRunLog: async () => undefined,
        msalClientForTenant: () => ({
          getTokenCache: () => ({ getAllAccounts: async () => [account] }),
          acquireTokenSilent: async ({ scopes }: { scopes: string[] }) => ({
            account, scopes, accessToken: "fixture", tenantId: account.tenantId,
            expiresOn: new Date(Date.now() + 3_600_000),
          }),
        }),
        connectorSecretsFor: () => ({
          get: async (key: string) => key === "webhookUrl" ? "https://discord.com/api/webhooks/fixture" : "fixture",
        }),
        connectorTransport: (_tenant: string, { runId }: { runId: string }) => ({
          fetch: async (_url: string, init?: RequestInit) => {
            posted.push(runId);
            const payload = { ok: true, id: "message", webUrl: "https://teams.example.test/m", channel: "C123", ts: "1.2" };
            if (runId === "next") return Response.json(payload);
            if (runId === "mixed-connection-errors") {
              throw new TypeError("fetch failed", { cause: Object.assign(new AggregateError([
                Object.assign(new Error(), { code: "ECONNREFUSED" }),
                Object.assign(new Error(), { code: "ECONNRESET" }),
              ]), { code: "ECONNREFUSED" }) });
            }
            if (runId === "service-error") return new Response("sensitive connector response", { status: 503 });
            if (runId === "missing-reference") return Response.json(null);
            // Advance only once the client starts reading after receiving headers.
            const body = new ReadableStream<Uint8Array>({
              pull(controller) {
                t.mock.timers.tick(30_001);
                // Simulate an injected fetch whose error body ignores the abort.
                if (runId === "slow-error") return;
                if (init?.signal?.aborted) controller.error(init.signal.reason);
                else {
                  controller.enqueue(new TextEncoder().encode(JSON.stringify(payload)));
                  controller.close();
                }
              },
            }, { highWaterMark: 0 });
            const success = connector === "outlook" ? 202 : 200;
            return new Response(body, { status: runId === "slow-error" ? 502 : success });
          },
        }),
      };
      const service = new RunDeliveryService(host as unknown as RunDeliveryHost);
      await service.processPendingRunDeliveries();
      await new RunDeliveryService(host as unknown as RunDeliveryHost).processPendingRunDeliveries();
      assert.deepEqual(posted, ids.filter(id => id !== "slow-marker"));
      assert.deepEqual(state.runDeliveryQueue?.map(item => item.runId), ids.slice(0, -1));
      for (const run of state.runs) {
        assert.equal(run.steps.length, 1);
        const step = run.steps[0];
        assert.ok(step.finishedAt);
        if (run.id === "next") {
          assert.equal(step.status, "completed");
          continue;
        }
        assert.equal(step.status, "failed");
        assert.equal(step.deliveryIssue, "unconfirmed");
        const detail = step.detail ?? "";
        assert.ok(detail.endsWith(UNCONFIRMED));
        if (run.id === "service-error") assert.match(detail, /HTTP 503/);
        if (run.id.startsWith("slow-")) assert.match(detail, /timed out.*before resending/);
        const item: RunDeliveryQueueItem | undefined = state.runDeliveryQueue?.find(row => row.runId === run.id);
        assert.equal(item?.stepId, step.id);
        assert.equal(item?.phase, "review");
      }
      assert.doesNotMatch(JSON.stringify(state), /sensitive connector response/);
    });
  }
});

describe("delivery recovery", () => {
  for (const stage of ["dispatch", "completed", "legacy dispatch", "legacy completed"] as const) {
    it(`does not repeat a report after restarting at ${stage}`, async (t) => {
      const dir = await mkdtemp(join(tmpdir(), "openadminos-delivery-reopen-"));
      t.after(() => rm(dir, { recursive: true, force: true }));
      const statePath = join(dir, "state.json");
      await writeQueuedState(statePath, {
        activeProviderId: "ollama",
        installedAgents: [deliveryAgent({ enabled: true, useDefaultRecipient: true })],
        runs: [completedRun("first")],
        tenants: [],
        connectors: { "whatsapp-web": { config: {} } },
        runDeliveryQueue: [{ ...queueItem("first"), attempts: 2 }],
      });
      let interrupted!: RunDeliveryPersistedState;
      let sends = 0;
      const sendMessage = async () => {
        sends++;
        interrupted = JSON.parse(await readFile(statePath, "utf8"));
        return { messageId: "accepted" };
      };
      const store = createStore({ statePath, sendMessage });
      try {
        await store.processPendingRunDeliveries();
      } finally {
        store.close();
      }
      const step = interrupted.runs[0].steps.at(-1)!;
      const item = interrupted.runDeliveryQueue![0];
      assert.equal(item.stepId, step.id);
      assert.equal(item.phase, "sending");
      assert.equal(item.attempts, 3);
      const completed = stage.endsWith("completed");
      const legacy = stage.startsWith("legacy");
      if (completed) {
        step.status = "completed";
        step.detail = "Report accepted.";
      }
      // Older versions saved the step ID without a binding or phase. Use a
      // different label to prove recovery uses the ID, even after copy changes.
      if (legacy) {
        step.label = "Send report";
        delete item.binding;
        delete item.phase;
        delete item.stepId;
        Object.assign(item, { sendingStepId: step.id });
      }
      await writeFile(statePath, JSON.stringify(interrupted));
      const reopened = createStore({ statePath, sendMessage });
      try {
        await reopened.recoverInterruptedRuns();
        await reopened.processPendingRunDeliveries();
        const state = JSON.parse(await readFile(statePath, "utf8")) as RunDeliveryPersistedState;
        const run = state.runs[0];
        assert.equal(sends, 1);
        if (completed || legacy) {
          assert.equal(state.runDeliveryQueue, undefined);
        } else {
          assert.equal(state.runDeliveryQueue?.[0].phase, "review");
          assert.equal(state.runDeliveryQueue?.[0].stepId, step.id);
        }
        assert.equal(run.steps.length, 1);
        assert.equal(run.steps[0].id, step.id);
        assert.equal(run.steps[0].status, completed ? "completed" : "failed");
        assert.equal(run.steps[0].detail, completed ? "Report accepted." : legacy ? UNBOUND : UNCONFIRMED);
        if (!completed) {
          assert.equal(run.steps[0].deliveryIssue, legacy ? "unbound" : "unconfirmed");
          assert.equal(run.logs.at(-1)?.message, run.steps[0].detail);
        }
      } finally {
        reopened.close();
      }
    });
  }

  for (const fault of [
    "connection refused", "rate limited", "save acknowledgement", "persistently fail acknowledgement",
    "refusal then failed log", "refusal then failed retry save",
  ] as const) {
    it(`retries only known rejections and continues the queue after ${fault}`, async () => {
      const runs = ["first", "next"].map(id => ({ ...completedRun(id), tenantId: "tenant-1" }));
      let state: RunDeliveryPersistedState = {
        runs, tenants: [{ id: "tenant-1", displayName: "Example", username: "admin@example.test", homeAccountId: "home", addedAt: now }],
        installedAgents: [deliveryAgentWith({ slack: { enabled: true } })],
        connectors: { slack: { config: { defaultChannel: "C123" } } },
      };
      for (const run of runs) stageRunDeliveries(state, run);
      const requests: string[] = [];
      const logs: string[] = [];
      const updates: Array<{ id: string; status: string; logCount: number }> = [];
      let failed = false;
      let acknowledgementSaves = 0;
      const unexpected = () => assert.fail("Slack delivery must only use its connector.");
      const host: RunDeliveryHost = {
        getAppState: unexpected,
        msalClientForTenant: unexpected,
        openBrowser: unexpected,
        whatsAppWebClient: unexpected,
        notify: (id) => {
          updates.push({ id, status: state.runs.find(run => run.id === id)!.steps.at(-1)!.status, logCount: logs.length });
        },
        read: async () => structuredClone(state),
        write: async (next) => {
          if (state.runs[0].steps[0]?.status === "running" && next.runs[0].steps[0]?.status === "completed") {
            acknowledgementSaves++;
            if (fault === "persistently fail acknowledgement" || (fault === "save acknowledgement" && !failed)) {
              failed = true;
              throw new Error("Cannot save the accepted delivery and log.");
            }
          }
          if (!failed && fault === "refusal then failed retry save" &&
              next.runDeliveryQueue?.some(item => item.runId === "first" && item.lastError)) {
            failed = true;
            throw new Error("Cannot save retry.");
          }
          state = structuredClone(next);
        },
        serialize: async (task) => task(),
        appendRunStep: async (id, step) => appendStepTo(state, id, step),
        finishRunStep: async () => assert.fail("Persist the delivery outcome together with the queue decision."),
        appendRunLog: async (_id, _level, message) => {
          if (!failed && fault === "refusal then failed log") {
            failed = true;
            throw new Error("Cannot save log.");
          }
          logs.push(message);
        },
        connectorSecretsFor: () => ({ get: async () => "fixture", set: async () => {}, remove: async () => {} }),
        connectorTransport: (_tenant, audit) => ({
          assertEgress: () => {},
          fetch: async () => {
            requests.push(audit!.runId);
            if (requests.length === 1 && (fault === "connection refused" || fault.startsWith("refusal"))) {
              throw new TypeError("fetch failed", { cause: Object.assign(new Error(), { code: "ECONNREFUSED" }) });
            }
            if (requests.length === 1 && fault === "rate limited") return new Response(null, { status: 429 });
            return Response.json({ ok: true, channel: "C123", ts: "1.2" });
          },
        }),
      };
      await new RunDeliveryService(host).processPendingRunDeliveries();
      assert.deepEqual(requests, ["first", "next"]);
      const retry = !fault.endsWith("acknowledgement");
      const review = fault === "persistently fail acknowledgement";
      if (retry) {
        assert.deepEqual(updates[0], { id: "first", status: "failed", logCount: 0 });
        if (fault.startsWith("refusal")) assert.ok(failed);
        assert.equal(state.runs[0].steps[0].status, "failed");
        assert.ok(state.runs[0].steps[0].finishedAt);
        assert.equal(state.runDeliveryQueue?.length, 1);
        const pending = state.runDeliveryQueue![0];
        assert.equal(pending.phase, "pending");
        assert.equal(pending.stepId, undefined);
        assert.equal(pending.binding, deliveryIntent(state, state.runs[0], "slack")?.binding);
        assert.match(pending.lastError ?? "", /could not connect|rate-limited/);
        assert.equal(pending.attempts, 1);
        pending.nextAttemptAt = now;
      } else {
        assert.ok(failed);
        assert.equal(acknowledgementSaves, 2);
        if (!review) {
          assert.equal(state.runDeliveryQueue, undefined);
          assert.equal(state.runs[0].logs.length, 1);
          assert.equal(state.runs[0].logs[0].level, "info");
        }
      }
      await new RunDeliveryService(host).processPendingRunDeliveries();
      assert.deepEqual(requests, retry ? ["first", "next", "first"] : ["first", "next"]);
      if (review) {
        assert.equal(state.runDeliveryQueue?.length, 1);
        assert.equal(state.runDeliveryQueue?.[0].phase, "review");
        assert.equal(state.runs[0].steps[0].deliveryIssue, "unconfirmed");
      } else {
        assert.equal(state.runDeliveryQueue, undefined);
      }
      assert.deepEqual(state.runs.map(run => run.steps.at(-1)?.status), [review ? "failed" : "completed", "completed"]);
    });
  }
});

describe("post-run WhatsApp delivery", () => {
  it("sends queued run reports and appends activity plus audit metadata", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-delivery-success-"));
    const statePath = join(dir, "state.json");
    const sent: Array<{ to?: string; text: string }> = [];
    await writeQueuedState(statePath, {
      activeProviderId: "ollama",
      installedAgents: [
        deliveryAgent({ enabled: true, useDefaultRecipient: true }),
      ],
      runs: [completedRun("run-success")],
      tenants: [],
      connectors: {
        "whatsapp-web": {
          config: {
            defaultRecipientType: "self",
            defaultRecipient: "self",
            defaultRecipientLabel: "My WhatsApp",
          },
        },
      },
      runDeliveryQueue: [queueItem("run-success")],
    });
    const store = createStore({
      statePath,
      sendMessage: async (args) => {
        sent.push(args);
        return { messageId: "wa-success" };
      },
    });

    try {
      await store.processPendingRunDeliveries();
      const state = await readJson(statePath);
      const run = (state.runs as RunRecord[])[0];
      assert.equal(sent.length, 1);
      assert.equal(sent[0]?.to, "self");
      assert.equal(state.runDeliveryQueue, undefined);
      assert.equal(run?.steps.at(-1)?.status, "completed");
      assert.match(run?.steps.at(-1)?.label ?? "", /WhatsApp/);
      const audit = run?.logs.at(-1)?.metadata?.connectorAudit as
        | Record<string, unknown>
        | undefined;
      assert.equal(audit?.connector, "whatsapp-web");
      assert.equal(audit?.status, "success");
      assert.equal(audit?.externalId, "wa-success");
      assert.equal(audit?.egressTarget, "whatsapp-web:to=redacted");
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("uses My WhatsApp when no explicit default target was saved", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-delivery-implicit-self-"));
    const statePath = join(dir, "state.json");
    const sent: Array<{ to?: string; text: string }> = [];
    await writeQueuedState(statePath, {
      activeProviderId: "ollama",
      installedAgents: [
        deliveryAgent({ enabled: true, useDefaultRecipient: true }),
      ],
      runs: [completedRun("run-implicit-self")],
      tenants: [],
      connectors: {
        "whatsapp-web": {
          config: {},
        },
      },
      runDeliveryQueue: [queueItem("run-implicit-self")],
    });
    const store = createStore({
      statePath,
      sendMessage: async (args) => {
        sent.push(args);
        return { messageId: "wa-implicit-self" };
      },
    });

    try {
      await store.processPendingRunDeliveries();
      const state = await readJson(statePath);
      const run = (state.runs as RunRecord[])[0];
      assert.equal(sent.length, 1);
      assert.equal(sent[0]?.to, "self");
      assert.equal(state.runDeliveryQueue, undefined);
      assert.equal(run?.steps.at(-1)?.status, "completed");
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("records skipped delivery rules without sending", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-delivery-skip-"));
    const statePath = join(dir, "state.json");
    let sendCount = 0;
    await writeQueuedState(statePath, {
      activeProviderId: "ollama",
      installedAgents: [
        deliveryAgent({
          enabled: true,
          useDefaultRecipient: true,
          notifyOnSuccess: false,
          notifyOnFailure: true,
        }),
      ],
      runs: [completedRun("run-skip")],
      tenants: [],
      connectors: {
        "whatsapp-web": {
          config: {
            defaultRecipientType: "self",
            defaultRecipient: "self",
            defaultRecipientLabel: "My WhatsApp",
          },
        },
      },
      runDeliveryQueue: [queueItem("run-skip")],
    });
    const store = createStore({
      statePath,
      sendMessage: async () => {
        sendCount += 1;
        return { messageId: "must-not-send" };
      },
    });

    try {
      await store.processPendingRunDeliveries();
      const state = await readJson(statePath);
      const run = (state.runs as RunRecord[])[0];
      assert.equal(sendCount, 0);
      assert.equal(state.runDeliveryQueue, undefined);
      assert.equal(run?.steps.at(-1)?.status, "skipped");
      assert.match(run?.steps.at(-1)?.detail ?? "", /failed runs only/);
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("sends queued Slack run reports with connector secrets and audit metadata", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-delivery-slack-"));
    const statePath = join(dir, "state.json");
    const posted: Array<{ authorization: string | null; body: Record<string, unknown> }> =
      [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      posted.push({
        authorization: new Headers(init?.headers).get("authorization"),
        body,
      });
      return new Response(
        JSON.stringify({ ok: true, channel: body.channel, ts: "123.456" }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    }) as typeof fetch;
    const secrets: SecretAccessor = {
      get: async (key) => (key === "botToken" ? "xoxb-test" : undefined),
      set: async () => undefined,
      remove: async () => undefined,
    };
    await writeQueuedState(statePath, {
      activeProviderId: "ollama",
      installedAgents: [
        deliveryAgentWith({
          slack: { enabled: true, useDefaultChannel: true },
        }),
      ],
      runs: [completedRun("run-slack")],
      tenants: [],
      connectors: {
        slack: {
          config: {
            defaultChannel: "C123",
            defaultChannelLabel: "#intune-alerts",
          },
        },
      },
      runDeliveryQueue: [connectorQueueItem("run-slack", "slack")],
    });
    const store = createTestAppStateStore({
      filePath: statePath,
      tokenStore,
      userDataPath: dir,
      statsApiUrl: "",
      connectorSecretsFor: (connectorId) =>
        connectorId === "slack"
          ? secrets
          : {
              get: async () => undefined,
              set: async () => undefined,
              remove: async () => undefined,
            },
    });

    try {
      await store.processPendingRunDeliveries();
      const state = await readJson(statePath);
      const run = (state.runs as RunRecord[])[0];
      assert.equal(posted.length, 1);
      assert.equal(posted[0]?.authorization, "Bearer xoxb-test");
      assert.equal(posted[0]?.body.channel, "C123");
      assert.match(String(posted[0]?.body.text), /Run completed/);
      assert.equal(state.runDeliveryQueue, undefined);
      assert.equal(run?.steps.at(-1)?.status, "completed");
      assert.match(run?.steps.at(-1)?.label ?? "", /Slack/);
      const audit = run?.logs.at(-1)?.metadata?.connectorAudit as
        | Record<string, unknown>
        | undefined;
      assert.equal(audit?.connector, "slack");
      assert.equal(audit?.status, "success");
      assert.equal(audit?.externalId, "C123:123.456");
      assert.equal(audit?.egressTarget, "slack:#intune-alerts");
    } finally {
      globalThis.fetch = originalFetch;
      store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps transient failures queued and succeeds on a later due retry", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-delivery-retry-"));
    const statePath = join(dir, "state.json");
    let attempts = 0;
    await writeQueuedState(statePath, {
      activeProviderId: "ollama",
      installedAgents: [
        deliveryAgent({ enabled: true, useDefaultRecipient: true }),
      ],
      runs: [completedRun("run-retry")],
      tenants: [],
      connectors: {
        "whatsapp-web": {
          config: {
            defaultRecipientType: "self",
            defaultRecipient: "self",
            defaultRecipientLabel: "My WhatsApp",
          },
        },
      },
      runDeliveryQueue: [queueItem("run-retry")],
    });
    const store = createStore({
      statePath,
      restore: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("Temporary WhatsApp failure.");
        return { state: "connected", message: "Ready." };
      },
      sendMessage: async () => ({ messageId: "wa-retry" }),
    });

    try {
      await store.processPendingRunDeliveries();
      let state = await readJson(statePath);
      let queue = state.runDeliveryQueue as Array<Record<string, unknown>>;
      assert.equal(queue.length, 1);
      assert.equal(queue[0]?.attempts, 1);
      assert.equal(queue[0]?.lastError, "Temporary WhatsApp failure.");

      queue[0] = { ...queue[0], nextAttemptAt: "2020-01-01T07:59:00.000Z" };
      await writeQueuedState(statePath, { ...state, runDeliveryQueue: queue });

      await store.processPendingRunDeliveries();
      state = await readJson(statePath);
      const run = (state.runs as RunRecord[])[0];
      assert.equal(attempts, 2);
      assert.equal(state.runDeliveryQueue, undefined);
      assert.equal(run?.steps.at(-1)?.status, "completed");
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("clears stale WhatsApp targets and queued WhatsApp deliveries on disconnect", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-delivery-disconnect-"));
    const statePath = join(dir, "state.json");
    await writeQueuedState(statePath, {
      activeProviderId: "ollama",
      installedAgents: [
        deliveryAgent({
          enabled: true,
          useDefaultRecipient: false,
          recipientType: "group",
          recipient: "999999999999@g.us",
          recipientLabel: "Old group",
        }),
      ],
      runs: [completedRun("run-disconnect")],
      tenants: [],
      connectors: {
        "whatsapp-web": {
          config: {
            defaultRecipientType: "group",
            defaultRecipient: "999999999999@g.us",
            defaultRecipientLabel: "Old group",
          },
        },
      },
      runDeliveryQueue: [queueItem("run-disconnect")],
    });
    const store = createStore({
      statePath,
      sendMessage: async () => ({ messageId: "unused" }),
    });

    try {
      await store.disconnectWhatsAppWeb();
      const state = await readJson(statePath);
      const connector = (state.connectors as Record<string, { config: Record<string, unknown> }>)[
        "whatsapp-web"
      ];
      const agent = (state.installedAgents as AgentSummary[])[0];
      assert.equal(connector?.config.defaultRecipientType, "self");
      assert.equal(connector?.config.defaultRecipient, "self");
      assert.equal(agent?.delivery?.whatsappWeb?.useDefaultRecipient, true);
      assert.equal(agent?.delivery?.whatsappWeb?.recipient, undefined);
      assert.equal(state.runDeliveryQueue, undefined);
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("reports of a run with no organization (review round 1)", () => {
  const customerB = {
    id: "tenant-b",
    displayName: "Customer B",
    username: "admin@customer-b.example",
    homeAccountId: "home-b",
    addedAt: now,
  };

  it("labels a Slack report No organization even when another organization is active now", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-delivery-noorg-"));
    const statePath = join(dir, "state.json");
    const posted: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      posted.push(String(body.text));
      return new Response(JSON.stringify({ ok: true, channel: body.channel, ts: "1.2" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    await writeQueuedState(statePath, {
      activeProviderId: "ollama",
      installedAgents: [deliveryAgentWith({ slack: { enabled: true, useDefaultChannel: true } })],
      runs: [completedRun("run-noorg")],
      tenants: [customerB],
      activeTenantId: customerB.id,
      connectors: { slack: { config: { defaultChannel: "C123", defaultChannelLabel: "#alerts" } } },
      runDeliveryQueue: [connectorQueueItem("run-noorg", "slack")],
    });
    const store = createTestAppStateStore({
      filePath: statePath,
      tokenStore,
      userDataPath: dir,
      statsApiUrl: "",
      connectorSecretsFor: () => ({
        get: async (key) => (key === "botToken" ? "xoxb-test" : undefined),
        set: async () => undefined,
        remove: async () => undefined,
      }),
    });
    try {
      await store.processPendingRunDeliveries();
      assert.equal(posted.length, 1);
      assert.match(posted[0]!, /\*Organization:\* none/);
      assert.doesNotMatch(posted[0]!, /Tenant:/);
      assert.doesNotMatch(posted[0]!, /Customer B/);
    } finally {
      globalThis.fetch = originalFetch;
      store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  for (const connectorId of ["teams", "outlook"] as const) {
    it(`skips ${connectorId} delivery for a run with no organization and says why`, async () => {
      const dir = await mkdtemp(join(tmpdir(), `openadminos-delivery-noorg-${connectorId}-`));
      const statePath = join(dir, "state.json");
      const originalFetch = globalThis.fetch;
      let calls = 0;
      globalThis.fetch = (async () => {
        calls += 1;
        throw new Error("No request may be sent.");
      }) as typeof fetch;
      await writeQueuedState(statePath, {
        activeProviderId: "ollama",
        installedAgents: [deliveryAgentWith({ [connectorId]: { enabled: true, useDefaultTarget: true, useDefaultRecipients: true } })],
        runs: [completedRun("run-noorg")],
        tenants: [customerB],
        activeTenantId: customerB.id,
        runDeliveryQueue: [{ id: `run-noorg:${connectorId}`, runId: "run-noorg", connectorId, attempts: 0, createdAt: now, nextAttemptAt: now }],
      });
      const store = createTestAppStateStore({ filePath: statePath, tokenStore, userDataPath: dir, statsApiUrl: "" });
      try {
        await store.processPendingRunDeliveries();
        const state = await readJson(statePath);
        const run = (state.runs as RunRecord[])[0];
        assert.equal(calls, 0);
        assert.equal(state.runDeliveryQueue, undefined);
        assert.ok(run?.logs.some((log) => log.message.startsWith("Report delivery skipped. This run had no organization")));
      } finally {
        globalThis.fetch = originalFetch;
        store.close();
        await rm(dir, { recursive: true, force: true });
      }
    });
  }
});

describe("direct Teams and Outlook delivery of a run with no organization (Muse round 2)", () => {
  it("uses the designed skip instead of a failed step", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-delivery-direct-"));
    const statePath = join(dir, "state.json");
    await writeQueuedState(statePath, {
      activeProviderId: "ollama",
      installedAgents: [deliveryAgentWith({ teams: { enabled: true, useDefaultTarget: true }, outlook: { enabled: true, useDefaultRecipients: true } })],
      runs: [completedRun("run-noorg")],
      tenants: [],
    });
    const store = createTestAppStateStore({ filePath: statePath, tokenStore, userDataPath: dir, statsApiUrl: "" });
    const internal = (store as unknown as { runDeliveryService: {
      deliverRunToTeams(run: RunRecord): Promise<{ retryable: boolean; error?: string }>;
      deliverRunToOutlook(run: RunRecord): Promise<{ retryable: boolean; error?: string }>;
    } }).runDeliveryService;
    try {
      for (const deliver of [internal.deliverRunToTeams.bind(internal), internal.deliverRunToOutlook.bind(internal)]) {
        const result = await deliver(completedRun("run-noorg"));
        assert.equal(result.retryable, false);
        assert.match(result.error ?? "", /^Report delivery skipped\. This run had no organization/);
      }
      const run = ((await readJson(statePath)).runs as RunRecord[])[0];
      assert.equal(run?.steps.some((step) => step.status === "failed"), false);
    } finally {
      store.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("delivery decision parity with the destination list (review round 4)", () => {
  type Fixture = {
    name: string;
    delivery: NonNullable<AgentSummary["delivery"]>;
    connectorId: "slack" | "discord" | "teams" | "outlook";
    connectorName: string;
    config: Record<string, unknown>;
    /** The health status the renderer shows; the host never reads it. */
    status: "unknown" | "error" | "needs-setup" | "connected";
    tenantless?: boolean;
    /** The run belongs to an organization, so Teams and Outlook reach their own checks. */
    tenantId?: string;
    /** The designed step message when the host refuses before sending. */
    stepDetail?: RegExp;
  };
  const fixtures: Fixture[] = [
    {
      name: "a saved Slack token with no global configuration and a channel on the agent rule",
      delivery: { slack: { enabled: true, useDefaultChannel: false, channel: "C999" } },
      connectorId: "slack", connectorName: "Slack", config: {}, status: "unknown",
    },
    {
      name: "Slack with a stale error status and a default channel",
      delivery: { slack: { enabled: true, useDefaultChannel: true } },
      connectorId: "slack", connectorName: "Slack", config: { defaultChannel: "C123" }, status: "error",
    },
    {
      name: "Slack whose rule uses the default channel when none is saved",
      delivery: { slack: { enabled: true, useDefaultChannel: true } },
      connectorId: "slack", connectorName: "Slack", config: {}, status: "connected",
    },
    {
      name: "Slack whose rule names an empty channel",
      delivery: { slack: { enabled: true, useDefaultChannel: false, channel: "  " } },
      connectorId: "slack", connectorName: "Slack", config: { defaultChannel: "C123" }, status: "connected",
    },
    {
      name: "a Discord webhook saved without a test",
      delivery: { discord: { enabled: true } },
      connectorId: "discord", connectorName: "Discord", config: {}, status: "needs-setup",
    },
    {
      name: "Teams for a run with no organization",
      delivery: { teams: { enabled: true } },
      connectorId: "teams", connectorName: "Microsoft Teams", config: {}, status: "connected", tenantless: true,
    },
    {
      name: "Teams whose rule uses the default target when no team and channel are saved (Muse round 5)",
      delivery: { teams: { enabled: true } },
      connectorId: "teams", connectorName: "Microsoft Teams", config: { defaultTeamId: "team-1" }, status: "connected",
      tenantId: "tenant-parity", stepDetail: /No default Microsoft Teams team and channel are configured\./,
    },
    {
      name: "Teams whose rule names a team but no channel (Muse round 5)",
      delivery: { teams: { enabled: true, useDefaultTarget: false, teamId: "team-1" } },
      connectorId: "teams", connectorName: "Microsoft Teams", config: { defaultTeamId: "team-1", defaultChannelId: "channel-1" }, status: "connected",
      tenantId: "tenant-parity", stepDetail: /No Microsoft Teams team and channel are set on this delivery rule\./,
    },
    {
      name: "Outlook whose rule uses default recipients when none are saved (Muse round 5)",
      delivery: { outlook: { enabled: true } },
      connectorId: "outlook", connectorName: "Outlook", config: { defaultRecipients: " ; " }, status: "connected",
      tenantId: "tenant-parity", stepDetail: /No default Outlook notification recipients are configured\./,
    },
  ];

  for (const fixture of fixtures) {
    it(`sends exactly when the list says it may: ${fixture.name}`, async () => {
      const { manualRunReportDestinations, reportDestinations, resultDestinations } = await import(
        "../src/shared/delivery-destinations.js"
      );
      const dir = await mkdtemp(join(tmpdir(), "openadminos-delivery-parity-"));
      const statePath = join(dir, "state.json");
      const requests: string[] = [];
      const originalFetch = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push(String(input instanceof Request ? input.url : input));
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return new Response(JSON.stringify({ ok: true, channel: body.channel, ts: "1.2", id: "1", channel_id: "2" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }) as typeof fetch;
      const agent = deliveryAgentWith(fixture.delivery);
      await writeQueuedState(statePath, {
        activeProviderId: "ollama",
        installedAgents: [agent],
        runs: [{ ...completedRun("run-parity"), ...(fixture.tenantId ? { tenantId: fixture.tenantId } : {}) }],
        tenants: [],
        connectors: { [fixture.connectorId]: { config: fixture.config } },
        runDeliveryQueue: [{ ...connectorQueueItem("run-parity", "slack"), id: `run-parity:${fixture.connectorId}`, connectorId: fixture.connectorId }],
      });
      const store = createTestAppStateStore({
        filePath: statePath,
        tokenStore,
        userDataPath: dir,
        statsApiUrl: "",
        connectorSecretsFor: () => ({
          get: async (key) =>
            key === "botToken" ? "xoxb-test" : key === "webhookUrl" ? "https://discord.com/api/webhooks/123/abc" : undefined,
          set: async () => undefined,
          remove: async () => undefined,
        }),
      });
      try {
        await store.processPendingRunDeliveries();
        const summary = {
          descriptor: { id: fixture.connectorId, name: fixture.connectorName },
          config: fixture.config,
          status: fixture.status,
        } as never;
        const listed = fixture.tenantless
          ? manualRunReportDestinations(agent, false, [summary]).mayGo.includes(fixture.connectorName)
          : reportDestinations(resultDestinations([agent], [summary])).includes(fixture.connectorName);
        assert.equal(requests.length > 0, listed, `host sent ${requests.length} request(s), list says ${listed ? "may send" : "nothing is sent"}`);
        if (fixture.stepDetail) {
          const stored = (JSON.parse(await readFile(statePath, "utf8")) as { runs: RunRecord[] }).runs[0];
          const step = stored?.steps.at(-1);
          assert.equal(step?.status, "failed");
          assert.match(step?.detail ?? "", fixture.stepDetail);
          assert.equal((JSON.parse(await readFile(statePath, "utf8")) as { runDeliveryQueue?: unknown }).runDeliveryQueue, undefined);
        }
      } finally {
        globalThis.fetch = originalFetch;
        store.close();
        await rm(dir, { recursive: true, force: true });
      }
    });
  }
});

describe("report delivery ownership and recovery", () => {
  function pending(): RunDeliveryPersistedState {
    const run = completedRun("run-recovery");
    const state: RunDeliveryPersistedState = {
      installedAgents: [deliveryAgent({ enabled: true, useDefaultRecipient: true })],
      runs: [run], tenants: [],
    };
    stageRunDeliveries(state, run);
    stageRunDeliveries(state, run);
    assert.equal(state.runDeliveryQueue?.length, 1);
    return state;
  }

  for (const change of [false, true]) {
    it(`never replays a send abandoned before acknowledgement (destination changed: ${change})`, async t => {
      const dir = await mkdtemp(join(tmpdir(), "openadminos-report-abandoned-"));
      const statePath = join(dir, "state.json");
      const state = pending();
      state.runDeliveryQueue![0]!.attempts = 2;
      await writeFile(statePath, JSON.stringify(state));
      const sent: string[] = [];
      let snapshot = "";
      const sendMessage = async ({ to }: { to?: string }) => {
        snapshot = await readFile(statePath, "utf8");
        sent.push(to ?? "");
        throw new Error("Lost acknowledgement with sensitive details.");
      };
      const first = createStore({ statePath, sendMessage });
      t.after(async () => { await rm(dir, { recursive: true, force: true }); });
      try {
        await first.processPendingRunDeliveries();
        const interrupted = JSON.parse(snapshot) as RunDeliveryPersistedState;
        assert.equal(interrupted.runDeliveryQueue?.[0]?.phase, "sending");
        assert.equal(interrupted.runDeliveryQueue?.[0]?.attempts, 3);
        assert.equal(interrupted.runDeliveryQueue?.[0]?.stepId, interrupted.runs[0]?.steps[0]?.id);
        assert.equal(interrupted.runs[0]?.steps[0]?.status, "running");
        assert.doesNotMatch(await readFile(statePath, "utf8"), /sensitive details/);
      } finally { first.close(); }
      // Restore the exact bytes that were on disk when the connector accepted.
      await writeFile(statePath, snapshot);
      const reopened = createStore({ statePath, sendMessage });
      t.after(() => reopened.close());
      if (change) await reopened.updateAgentWhatsAppWebDelivery("delivery-agent", {
        enabled: true, useDefaultRecipient: false, recipient: "new-group@g.us", recipientType: "group", recipientLabel: "New group",
      });
      await reopened.processPendingRunDeliveries();
      await reopened.processPendingRunDeliveries();
      const recovered = JSON.parse(await readFile(statePath, "utf8")) as RunDeliveryPersistedState;
      assert.deepEqual(sent, ["self"]);
      assert.equal(recovered.runDeliveryQueue?.[0]?.phase, "review");
      assert.equal(recovered.runs[0]?.steps.length, 1);
      const step = recovered.runs[0]!.steps[0]!;
      assert.equal(step.status, "failed");
      assert.equal(step.detail, UNCONFIRMED);
      assert.equal(step.deliveryIssue, "unconfirmed");
      assert.ok(step.finishedAt);
      assert.doesNotMatch(JSON.stringify([recovered.runDeliveryQueue, recovered.runs[0]?.logs]), /new-group@g.us/);
      if (change) await assert.rejects(reopened.reviewRunDelivery("run-recovery", step.id), /changed/);
    });
  }

  it("keeps a cancelled review on hold and sends the reviewed report once on approval", async t => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-report-review-"));
    const statePath = join(dir, "state.json");
    await writeFile(statePath, JSON.stringify(pending()));
    const sent: Array<{ to?: string; text: string }> = [];
    const store = createStore({ statePath, sendMessage: async args => {
      sent.push(args);
      if (sent.length === 1) throw new Error("Delivery timed out.");
      return { messageId: "accepted" };
    } });
    const bridge = { connectorNameLookup: (id: string) => id, connectorConfigLookup: () => ({}) };
    t.after(async () => {
      installConnectorConfirmBridge({ ...bridge, getMainWindow: () => null });
      store.close();
      await rm(dir, { recursive: true, force: true });
    });
    await store.processPendingRunDeliveries();
    const before = JSON.parse(await readFile(statePath, "utf8")) as RunDeliveryPersistedState;
    const step = before.runs[0]!.steps[0]!;
    assert.equal(step.deliveryIssue, "unconfirmed");
    const requests: PendingConnectorConfirmation[] = [];
    let approved = false;
    installConnectorConfirmBridge({
      ...bridge,
      getMainWindow: () => ({
        isDestroyed: () => false, webContents: { send(_channel: string, request: PendingConnectorConfirmation) {
          requests.push(request);
          respondConnectorConfirm(request.requestId, approved ? { approved: true } : { approved: false, reason: "Cancelled" });
        } },
      }) as never,
    });
    await store.reviewRunDelivery(step.runId, step.id);
    assert.equal(sent.length, 1);
    assert.equal(requests[0]?.reportResend, true);
    assert.equal(requests[0]?.bodyPreview, sent[0]?.text);
    assert.equal(requests[0]?.targetLabel, "My WhatsApp");
    approved = true;
    await store.reviewRunDelivery(step.runId, step.id);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1], sent[0]);
    const after = JSON.parse(await readFile(statePath, "utf8")) as RunDeliveryPersistedState;
    assert.equal(after.runDeliveryQueue, undefined);
    assert.equal(after.runs.length, 1);
    assert.equal(after.runs[0]?.steps[0]?.deliveryIssue, undefined);
    assert.equal(after.runs[0]?.steps[1]?.status, "completed");
    await assert.rejects(store.reviewRunDelivery(step.runId, step.id), /no longer waiting/);
    assert.equal(sent.length, 2);
  });

  it("retries a definite rate-limit rejection but holds an ambiguous Slack error", async t => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-report-network-"));
    const statePath = join(dir, "state.json");
    const run = completedRun("run-network");
    const state: RunDeliveryPersistedState = {
      installedAgents: [deliveryAgentWith({ slack: { enabled: true, useDefaultChannel: true } })],
      connectors: { slack: { config: { defaultChannel: "C123", defaultChannelLabel: "#reports" } } },
      runs: [run], tenants: [],
    };
    stageRunDeliveries(state, run);
    await writeFile(statePath, JSON.stringify(state));
    const originalFetch = globalThis.fetch;
    let sends = 0;
    globalThis.fetch = async () => {
      sends++;
      return new Response("sensitive response", { status: sends === 1 ? 429 : 503 });
    };
    const store = createTestAppStateStore({
      filePath: statePath, userDataPath: dir, statsApiUrl: "", tokenStore,
      connectorSecretsFor: () => ({ get: async () => "xoxb-test", set: async () => {}, remove: async () => {} }),
    });
    t.after(async () => { globalThis.fetch = originalFetch; store.close(); await rm(dir, { recursive: true, force: true }); });
    await store.processPendingRunDeliveries();
    const retry = JSON.parse(await readFile(statePath, "utf8")) as RunDeliveryPersistedState;
    assert.equal(retry.runDeliveryQueue?.[0]?.phase, "pending");
    assert.equal(retry.runDeliveryQueue?.[0]?.attempts, 1);
    retry.runDeliveryQueue![0]!.nextAttemptAt = now;
    await writeFile(statePath, JSON.stringify(retry));
    await store.processPendingRunDeliveries();
    await store.processPendingRunDeliveries();
    const raw = await readFile(statePath, "utf8");
    assert.equal(sends, 2);
    assert.equal(JSON.parse(raw).runDeliveryQueue[0].phase, "review");
    assert.doesNotMatch(raw, /sensitive response|xoxb-test/);
  });

  it("rechecks the destination after the review opens", async t => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-report-changed-"));
    const statePath = join(dir, "state.json");
    await writeFile(statePath, JSON.stringify(pending()));
    let sent = 0;
    const store = createStore({ statePath, sendMessage: async () => { sent++; throw new Error("Delivery timed out."); } });
    const bridge = { connectorNameLookup: (id: string) => id, connectorConfigLookup: () => ({}) };
    t.after(async () => {
      installConnectorConfirmBridge({ ...bridge, getMainWindow: () => null });
      store.close();
      await rm(dir, { recursive: true, force: true });
    });
    await store.processPendingRunDeliveries();
    const before = JSON.parse(await readFile(statePath, "utf8")) as RunDeliveryPersistedState;
    const step = before.runs[0]!.steps[0]!;
    let resolve!: (request: PendingConnectorConfirmation) => void;
    const opened = new Promise<PendingConnectorConfirmation>(accept => { resolve = accept; });
    installConnectorConfirmBridge({ ...bridge, getMainWindow: () => ({
      isDestroyed: () => false, webContents: { send: (_channel: string, request: PendingConnectorConfirmation) => resolve(request) },
    }) as never });
    const review = store.reviewRunDelivery(step.runId, step.id);
    const request = await opened;
    await store.setConnectorConfig("whatsapp-web", { defaultRecipient: "other@g.us" });
    respondConnectorConfirm(request.requestId, { approved: true });
    await assert.rejects(review, /changed/);
    assert.equal(sent, 1);
  });

  for (const cause of ["legacy", "destination", "connector account", "report"] as const) {
    it(`stops a pending report when the original intent cannot be verified (${cause})`, async t => {
      const dir = await mkdtemp(join(tmpdir(), "openadminos-report-hold-"));
      const statePath = join(dir, "state.json");
      const state = pending();
      if (cause === "legacy") {
        delete state.runDeliveryQueue![0]!.binding;
        state.runs[0]!.steps = [{
          runId: "run-recovery", id: "step_delivery_old", label: "Send run report to WhatsApp", status: "running", startedAt: now,
        }];
      }
      if (cause === "destination") state.connectors = { "whatsapp-web": { config: { defaultRecipient: "changed@g.us" } } };
      if (cause === "report") state.runs[0]!.summary = "New report";
      await writeFile(statePath, JSON.stringify(state));
      let calls = 0;
      const store = createStore({ statePath, sendMessage: async () => { calls++; return { messageId: "unexpected" }; } });
      t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
      if (cause === "connector account") await store.startWhatsAppWebLogin();
      await store.processPendingRunDeliveries();
      const after = JSON.parse(await readFile(statePath, "utf8")) as RunDeliveryPersistedState;
      assert.equal(calls, 0);
      assert.equal(after.runDeliveryQueue, undefined);
      assert.equal(after.runs[0]?.steps.length, 1);
      assert.equal(after.runs[0]?.steps[0]?.deliveryIssue, cause === "legacy" ? "unbound" : "changed");
    });
  }
});
