import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { GraphAccessDeniedError } from "@openadminos/agent-sdk";
import { chatRunStatus, runNeedsDecision } from "../src/shared/chat-runs.js";
import type {
  GraphRequestInput,
  RunGraphApi,
  RunRecord,
  TenantSession,
} from "@openadminos/agent-sdk";

import {
  GATEWAY_PENDING_PROPOSALS_PER_CLIENT,
  GatewayProposalRefusedError,
  RunService,
  type RunPersistedState,
  type RunServiceHost,
} from "./runs.js";

interface HarnessOptions {
  failOnRequestIndex?: number;
  failWith?: Error;
  cancelAfterRequests?: number;
}

function makeHarness(options: HarnessOptions = {}) {
  const requests: GraphRequestInput[] = [];
  const invalidations: Array<{ tenantId: string; resources: string[] }> = [];
  const executions: unknown[] = [];
  let service: RunService | undefined;
  const persisted: RunPersistedState = {
    activeProviderId: "ollama",
    installedAgents: [],
    runs: [],
    tenants: [
      {
        id: "tenant-1",
        displayName: "Contoso",
        username: "admin@contoso.example",
        homeAccountId: "home-1",
        addedAt: "2026-08-29T00:00:00.000Z",
      },
    ],
    activeTenantId: "tenant-1",
  };
  const graph: RunGraphApi = {
    async listManagedDevices() {
      return [];
    },
    async retireManagedDevice() {
      throw new Error("not used");
    },
    async request(input) {
      if (
        options.failOnRequestIndex !== undefined &&
        requests.length === options.failOnRequestIndex
      ) {
        requests.push(input);
        throw options.failWith ?? new Error("Graph responded with HTTP 400 for test purposes.");
      }
      requests.push(input);
      if (options.cancelAfterRequests === requests.length) {
        const runId = persisted.runs[0]?.id;
        if (runId && service) void service.cancelRun(runId);
      }
      return {};
    },
  };
  let tail = Promise.resolve();
  const host = {
    read: async () => persisted,
    write: async (next: RunPersistedState) => {
      persisted.runs = next.runs;
    },
    serialize: <T>(task: () => Promise<T>) => {
      const result = tail.then(task);
      tail = result.then(() => {}, () => {});
      return result;
    },
    listProviders: async () => [],
    providerCanRun: () => true,
    buildLlm: async () => {
      throw new Error("LLM must not be used by rollback apply.");
    },
    buildGraph: async (pinnedTenantId?: string, _scopes?: string[], execution?: unknown) => {
      executions.push(execution);
      return {
        createGraph: (log: (level: "debug", message: string, metadata: Record<string, unknown>) => void) => ({
          ...graph,
          request(input: GraphRequestInput) {
            log("debug", input.path, { method: input.method });
            return graph.request(input);
          },
        }),
        tenantId: pinnedTenantId ?? "tenant-1",
        tenantSession: {} as TenantSession,
      };
    },
    readConnectorConfigs: async () => ({}),
    connectorSecretsFor: () => ({}) as never,
    selfTrainingPromptOverlay: () => undefined,
    recordLearningEventSafely: () => undefined,
    notifyRunFinished: () => undefined,
    emitStateChanged: () => undefined,
    enqueueRunDeliveries: async () => undefined,
    processPendingRunDeliveries: async () => undefined,
    appVersion: "0.5.0-test",
    intelligenceStore: {
      markGraphResourcesStale: (tenantId: string, resources: string[]) => {
        invalidations.push({ tenantId, resources });
        return resources.length;
      },
    },
  } as unknown as RunServiceHost;
  service = new RunService(host);

  return { service, persisted, requests, invalidations, executions };
}

function assertRequestLogs(run: RunRecord, requests: GraphRequestInput[]) {
  const requestLogs = run.logs.filter(log => log.metadata?.method);
  assert.deepEqual(requestLogs.map(log => [log.message, log.metadata?.method]),
    requests.map(request => [request.path, request.method]));
  assert.equal(new Set(run.logs.map(log => log.id)).size, run.logs.length);
}

function planWithActions(count: number) {
  return {
    summary: `${count} objects will be rolled back to their baseline state.`,
    confirmationPhrase: `ROLLBACK ${count} ${count === 1 ? "OBJECT" : "OBJECTS"}`,
    actions: Array.from({ length: count }, (_, index) => ({
      id: `rollback-action-${index}`,
      kind: "graph-write",
      label: `Restore object ${index}`,
      severity: "default" as const,
      request: {
        method: "PATCH" as const,
        path: `/deviceManagement/deviceCompliancePolicies/policy-${index}`,
        body: { setting: `baseline-${index}` },
      },
    })),
  };
}

async function waitForTerminal(
  persisted: RunPersistedState,
  runId: string,
): Promise<RunRecord | undefined> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const run = persisted.runs.find((existing) => existing.id === runId);
    if (run && ["completed", "failed"].includes(run.status)) return run;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return persisted.runs.find((existing) => existing.id === runId);
}

describe("rollback apply", () => {
  it("applies confirmed actions strictly in order and records each step", async () => {
    const { service, persisted, requests, invalidations, executions } = makeHarness();
    const queued = await service.startRollbackRun({
      tenantId: "tenant-1",
      baselineId: "baseline-1",
      plan: planWithActions(2),
      requiredScopes: ["DeviceManagementConfiguration.ReadWrite.All"],
      manualCount: 1,
    });
    assert.equal(queued.status, "awaiting-confirmation");
    assert.equal(queued.initiator, "rollback");
    assert.equal(requests.length, 0, "nothing applies before confirmation");

    await service.confirmRun(queued.id, "ROLLBACK 2 OBJECTS");
    const run = await waitForTerminal(persisted, queued.id);

    assert.equal(run?.status, "completed");
    assertRequestLogs(run, requests);
    assert.deepEqual(
      requests.map((request) => request.path),
      [
        "/deviceManagement/deviceCompliancePolicies/policy-0",
        "/deviceManagement/deviceCompliancePolicies/policy-1",
      ],
    );
    assert.deepEqual(
      run?.steps.map((step) => step.status),
      ["completed", "completed"],
    );
    assert.match(run?.summary ?? "", /2 objects rolled back/);
    // Its Graph writes are audited under the run and its initiator.
    assert.deepEqual((executions[0] as { audit?: unknown }).audit, { runId: queued.id, agentSlug: "baseline-rollback", initiator: "rollback" });
    assert.match(run?.summary ?? "", /1 change still need/);
    // System runs pass their write scopes to invalidation, so the
    // scope family is stale-marked, not only the resources whose
    // paths were attempted.
    assert.equal(invalidations.length, 1);
    assert.ok(invalidations[0]?.resources.includes("deviceCompliancePolicies"));
    assert.ok(invalidations[0]?.resources.includes("assignmentFilters"));
  });

  it("stops at the first failed action and never fires later requests", async () => {
    const { service, persisted, requests } = makeHarness({ failOnRequestIndex: 1 });
    const queued = await service.startRollbackRun({
      tenantId: "tenant-1",
      baselineId: "baseline-1",
      plan: planWithActions(3),
      requiredScopes: [],
      manualCount: 0,
    });
    await service.confirmRun(queued.id, "ROLLBACK 3 OBJECTS");
    const run = await waitForTerminal(persisted, queued.id);

    assert.equal(run?.status, "failed");
    assertRequestLogs(run, requests);
    assert.equal(requests.length, 2, "third request must never fire");
    assert.match(run?.summary ?? "", /applying 1 of 3 actions/);
    assert.deepEqual(run?.result, { appliedActions: 1, totalActions: 3, failureCount: 1, unattemptedActions: 1, manualItems: 0 });
    assert.equal(chatRunStatus(run!), "Partially applied");
    assert.equal(runNeedsDecision(run!), true);
    assert.equal(runNeedsDecision({ ...run!, result: undefined }), true, "older failed runs retain their step outcomes");
    await service.markRunReviewed(queued.id);
    const reviewed = await service.getRun(queued.id);
    assert.equal(runNeedsDecision(reviewed!), false);
    assert.equal(chatRunStatus(reviewed!), "Partially applied");
    assert.deepEqual(reviewed?.result, run?.result);
    assert.equal(requests.length, 2);
    assert.deepEqual(
      run?.steps.map((step) => step.status),
      ["completed", "failed"],
    );
  });

  it("keeps the Graph denial of the action that stopped the rollback", async () => {
    const denied = new GraphAccessDeniedError({ method: "PATCH", path: "/deviceManagement/assignmentFilters/1", requiredScopes: ["DeviceManagementConfiguration.ReadWrite.All"], grantedScopes: ["DeviceManagementConfiguration.ReadWrite.All"] });
    const { service, persisted } = makeHarness({ failOnRequestIndex: 1, failWith: denied });
    const queued = await service.startRollbackRun({
      tenantId: "tenant-1",
      baselineId: "baseline-1",
      plan: planWithActions(3),
      requiredScopes: [],
      manualCount: 0,
    });
    await service.confirmRun(queued.id, "ROLLBACK 3 OBJECTS");
    const run = await waitForTerminal(persisted, queued.id);
    assert.equal(run?.status, "failed");
    assert.match(run?.summary ?? "", /applying 1 of 3 actions/);
    assert.equal(run?.accessDenial?.cause, "missing-role");
    assert.equal(run?.graphDenialChecked, true);
  });

  it("invalidates attempted writes when cancelled between actions", async () => {
    const { service, persisted, requests, invalidations } = makeHarness({ cancelAfterRequests: 1 });
    const queued = await service.startRollbackRun({
      tenantId: "tenant-1",
      baselineId: "baseline-1",
      plan: planWithActions(2),
      requiredScopes: [],
      manualCount: 0,
    });
    await service.confirmRun(queued.id, "ROLLBACK 2 OBJECTS");
    for (let attempt = 0; attempt < 200 && invalidations.length === 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const run = persisted.runs.find((existing) => existing.id === queued.id);

    assert.equal(requests.length, 1, "second request must not fire after cancel");
    assertRequestLogs(run!, requests);
    assert.ok(run?.status === "cancelled" || run?.status === "failed", `unexpected status ${run?.status}`);
    assert.equal(invalidations.length, 1);
    assert.equal(invalidations[0]?.tenantId, "tenant-1");
    assert.ok(invalidations[0]?.resources.includes("deviceCompliancePolicies"));
  });

  it("invalidates a write whose response was lost on the first request", async () => {
    const { service, persisted, invalidations } = makeHarness({ failOnRequestIndex: 0 });
    const queued = await service.startRollbackRun({
      tenantId: "tenant-1",
      baselineId: "baseline-1",
      plan: planWithActions(2),
      requiredScopes: [],
      manualCount: 0,
    });
    await service.confirmRun(queued.id, "ROLLBACK 2 OBJECTS");
    const run = await waitForTerminal(persisted, queued.id);

    assert.equal(run?.status, "failed");
    assert.equal(chatRunStatus(run!), "Failed");
    assert.equal(invalidations.length, 1);
    assert.ok(invalidations[0]?.resources.includes("deviceCompliancePolicies"));
  });

  it("refuses to queue a rollback with no automatable actions", async () => {
    const { service } = makeHarness();
    await assert.rejects(
      service.startRollbackRun({
        tenantId: "tenant-1",
        baselineId: "baseline-1",
        plan: { summary: "s", confirmationPhrase: "ROLLBACK 0 OBJECTS", actions: [] },
        requiredScopes: [],
        manualCount: 3,
      }),
      /No drifted objects can be rolled back automatically/,
    );
  });
});

describe("external gateway proposal apply", () => {
  it("keeps a failed partial proposal visible for local review without counting unattempted requests as failures", async () => {
    const { service, persisted, requests } = makeHarness({ failOnRequestIndex: 1 });
    const plan = { ...planWithActions(3), confirmationPhrase: "APPLY 3 CHANGES" };
    const { run } = await service.startExternalProposalRun({
      tenantId: "tenant-1", clientId: "client-1", clientName: "Example", requiredScopes: [], plan,
    });
    await service.confirmRun(run.id, plan.confirmationPhrase);
    const stopped = await waitForTerminal(persisted, run.id);
    assert.equal(stopped?.status, "failed");
    assertRequestLogs(stopped, requests);
    assert.deepEqual(stopped?.result, { appliedActions: 1, totalActions: 3, failureCount: 1, unattemptedActions: 1, manualItems: 0 });
    assert.equal(chatRunStatus(stopped!), "Partially applied");
    assert.equal(runNeedsDecision(stopped!), true);
    await service.markRunReviewed(run.id);
    assert.equal(runNeedsDecision((await service.getRun(run.id))!), false);
    assert.equal(requests.length, 2);
  });

  it("queues, gates, and applies an external proposal through the same path", async () => {
    const { service, persisted, requests, executions } = makeHarness();
    const { run: queued } = await service.startExternalProposalRun({
      tenantId: "tenant-1",
      clientId: "client-1",
      clientName: "Claude Code",
      requiredScopes: ["DeviceManagementConfiguration.ReadWrite.All"],
      plan: {
        summary: "Claude Code proposes 1 change: rename",
        confirmationPhrase: "APPLY 1 CHANGE",
        actions: [
          {
            id: "proposal-0",
            kind: "graph-write",
            label: "Rename policy",
            severity: "default",
            request: {
              method: "PATCH",
              path: "/deviceManagement/deviceCompliancePolicies/policy-1",
              body: { displayName: "Renamed" },
            },
          },
        ],
      },
    });
    assert.equal(queued.status, "awaiting-confirmation");
    assert.equal(queued.origin, "external-proposal");
    // A gateway client started it, not a person in the app.
    assert.equal(queued.initiator, "gateway");
    assert.equal(requests.length, 0, "external proposals never self-apply");

    // A wrong phrase must not apply anything.
    await assert.rejects(
      service.confirmRun(queued.id, "apply 1 change"),
      /Confirmation phrase does not match/,
    );
    assert.equal(requests.length, 0);

    await service.confirmRun(queued.id, "APPLY 1 CHANGE");
    const run = await waitForTerminal(persisted, queued.id);
    assert.equal(run?.status, "completed");
    assert.equal(requests.length, 1);
    assertRequestLogs(run, requests);
    assert.match(run?.summary ?? "", /1 proposed change applied/);
    assert.deepEqual((executions[0] as { audit?: unknown }).audit, { runId: queued.id, agentSlug: "external-proposal", initiator: "gateway" });
  });

  const proposal = (path: string, label = "Rename policy") => ({
    tenantId: "tenant-1",
    clientId: "client-1",
    clientName: "Claude Code",
    requiredScopes: [],
    plan: {
      summary: `Claude Code proposes 1 change: ${label}`,
      confirmationPhrase: "APPLY 1 CHANGE",
      actions: [{
        id: "proposal-0",
        kind: "graph-write",
        label,
        severity: "default" as const,
        request: { method: "PATCH" as const, path, body: { displayName: "Renamed" } },
      }],
    },
  });

  it("returns the waiting run for an identical proposal instead of queueing another", async () => {
    const { service, persisted } = makeHarness();
    const first = await service.startExternalProposalRun(proposal("/deviceManagement/deviceCompliancePolicies/p1"));
    // A new title or label is still the same change.
    const again = await service.startExternalProposalRun(proposal("/deviceManagement/deviceCompliancePolicies/p1", "Renamed label"));
    assert.equal(first.alreadyWaiting, false);
    assert.equal(again.alreadyWaiting, true);
    assert.equal(again.run.id, first.run.id);
    assert.equal(persisted.runs.length, 1);
    // Another client proposing the same change gets its own run.
    const other = await service.startExternalProposalRun({ ...proposal("/deviceManagement/deviceCompliancePolicies/p1"), clientId: "client-2", clientName: "Codex" });
    assert.equal(other.alreadyWaiting, false);
    assert.equal(persisted.runs.length, 2);
  });

  it("refuses a proposal past the per-client pending limit", async () => {
    const { service, persisted } = makeHarness();
    for (let index = 0; index < GATEWAY_PENDING_PROPOSALS_PER_CLIENT; index += 1) {
      await service.startExternalProposalRun(proposal(`/deviceManagement/deviceCompliancePolicies/p${index}`));
    }
    await assert.rejects(
      service.startExternalProposalRun(proposal("/deviceManagement/deviceCompliancePolicies/one-more")),
      (error: unknown) =>
        error instanceof GatewayProposalRefusedError &&
        error.reason === "pending-limit" &&
        /Claude Code already has 5 proposals waiting for review/.test(error.message),
    );
    assert.equal(persisted.runs.length, GATEWAY_PENDING_PROPOSALS_PER_CLIENT);
    // Rejecting one frees a slot.
    await service.rejectRun(persisted.runs[0]!.id);
    await service.startExternalProposalRun(proposal("/deviceManagement/deviceCompliancePolicies/one-more"));
    assert.equal(persisted.runs.length, GATEWAY_PENDING_PROPOSALS_PER_CLIENT + 1);
  });

  it("refuses an identical re-proposal inside the cooldown after a rejection", async () => {
    const { service, persisted } = makeHarness();
    const { run } = await service.startExternalProposalRun(proposal("/deviceManagement/deviceCompliancePolicies/p1"));
    await service.rejectRun(run.id);
    await assert.rejects(
      service.startExternalProposalRun(proposal("/deviceManagement/deviceCompliancePolicies/p1", "Same change, new words")),
      (error: unknown) =>
        error instanceof GatewayProposalRefusedError &&
        error.reason === "rejected-cooldown" &&
        /rejected an identical proposal from Claude Code/.test(error.message) &&
        typeof error.details.retryAfter === "string",
    );
    assert.equal(persisted.runs.length, 1);
    // A different change is not held back.
    await service.startExternalProposalRun(proposal("/deviceManagement/deviceCompliancePolicies/p2"));
    // Past the window the same change can be proposed again.
    persisted.runs = persisted.runs.map((candidate) =>
      candidate.id === run.id ? { ...candidate, rejectedAt: "2020-01-01T00:00:00.000Z" } : candidate,
    );
    const later = await service.startExternalProposalRun(proposal("/deviceManagement/deviceCompliancePolicies/p1"));
    assert.equal(later.alreadyWaiting, false);
  });

  it("refuses to queue an empty proposal", async () => {
    const { service } = makeHarness();
    await assert.rejects(
      service.startExternalProposalRun({
        tenantId: "tenant-1",
        clientId: "client-1",
        clientName: "Claude Code",
        requiredScopes: [],
        plan: { summary: "s", confirmationPhrase: "APPLY 0 CHANGES", actions: [] },
      }),
      /needs at least one action/,
    );
  });
});
