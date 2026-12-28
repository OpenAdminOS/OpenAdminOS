import { createHash } from "node:crypto";
import { availableScopeSet, hardenerReadScopes, missingServicesForAgent, type AgentSummary, type RunGraphApi, type RunRecord, type ServerAccessSnapshot,
  type RbacVerification, type TenantRecord } from "@openadminos/agent-sdk";
import { loadAgentManifestPreview, readServerRole, sameRbacObjectId, type GraphWriteAuditAttempt } from "@openadminos/runtime";
import { auditorUrl } from "./intune-chat/rbac-access.js";
import type { RunPersistedState, RunServiceHost } from "./runs.js";
import { ranOnThisDesktop } from "./sandbox-runs.js";

const actionId = "server-operations-role";
const rolePath = "/deviceManagement/roleDefinitions";
const readRole = "DeviceManagementRBAC.Read.All";

export function isServerRolePilot(run: RunRecord) {
  const action = run.plan?.actions[0];
  return run.agentSlug === "intune-rbac-hardener" && !run.origin && !run.dryRun && !run.undoOfRunId &&
    run.plan?.actions.length === 1 && action?.id === actionId &&
    action.request?.method === "POST" && action.request.path === rolePath;
}

export function checkedTenant(state: RunPersistedState, run: RunRecord): TenantRecord {
  const tenant = state.tenants.find(record => record.id === run.tenantId);
  const binding = run.rbacConnection;
  if (!tenant || !binding || tenant.id !== state.activeTenantId || !tenant.homeAccountId ||
      tenant.homeAccountId !== binding.homeAccountId || tenant.connectionId !== binding.connectionId ||
      tenant.appRegistration?.clientId !== binding.clientId || missingServicesForAgent(tenant, ["intune", "entra"]).length ||
      !availableScopeSet(tenant).has(readRole)) {
    throw new Error("The organization, sign-in or service access changed. Check Intune and Entra in Connections and review a new plan.");
  }
  return tenant;
}

/** Planning, including host validation during apply, never asks for new consent. */
export async function hardenerPlanningGraph(host: RunServiceHost, run: RunRecord, agent: AgentSummary, signal: AbortSignal) {
  const tenant = checkedTenant(await host.read(), run);
  const scopes = hardenerReadScopes(loadAgentManifestPreview(agent)?.manifest);
  const granted = availableScopeSet(tenant);
  if (!scopes.includes(readRole) || scopes.some(scope => !granted.has(scope) || !agent.scopes.includes(scope))) {
    throw new Error("Check the hardener's Intune and Entra read permissions in Connections before preparing a plan.");
  }
  const selection = await host.buildGraph(tenant.id, scopes, { signal, allowInteractive: false, onAuthRequired: async () => {} });
  return {
    ...selection,
    createGraph(log: Parameters<typeof selection.createGraph>[0]): RunGraphApi {
      const graph = selection.createGraph(log);
      return {
        ...graph,
        retireManagedDevice: async () => { throw new Error("Role planning cannot change devices."); },
        request: async input => {
          const current = checkedTenant(await host.read(), run);
          const available = availableScopeSet(current);
          const requested = input.optionalScopes ?? scopes;
          if (input.method !== "GET" || !requested.length || requested.some(scope => !scopes.includes(scope) || !available.has(scope))) {
            throw new Error("Role planning permits only authorized Intune and Entra reads.");
          }
          signal.throwIfAborted();
          return graph.request({ ...input, optionalScopes: requested });
        },
      };
    },
  };
}

function settingsOf(state: RunPersistedState) {
  const values = state.installedAgents.find(agent => agent.slug === "intune-rbac-auditor")?.settings;
  const settings: Record<string, string> = {};
  for (const key of ["serverGroupIds", "serverScopeTagIds", "serverNamePattern", "tier0GroupIds", "tier0NamePattern"]) {
    if (typeof values?.[key] === "string") settings[key] = values[key];
  }
  return settings;
}

// Bound retained evidence independently of the auditor's paging and relationship budgets.
// If this limit is reached we can show examples, but cannot compare the snapshots.
const evidenceLimit = 2000;

export async function freshServerAccess(host: RunServiceHost, run: RunRecord, signal: AbortSignal): Promise<ServerAccessSnapshot> {
  const state = await host.read();
  const tenant = checkedTenant(state, run);
  const available = availableScopeSet(tenant);
  const settings = settingsOf(state);
  const snapshot: ServerAccessSnapshot = {
    capturedAt: new Date().toISOString(), action: "wipe", settings, serverIds: [], defenderOnlyIds: [],
    scopes: [], targetScopes: [], paths: [], gaps: [],
  };
  if (!state.installedAgents.some(agent => agent.slug === "intune-rbac-auditor")) {
    snapshot.gaps.push("The Intune RBAC Auditor was not installed. Run an access audit to assess remaining exposure.");
    return snapshot;
  }
  const gaps = new Set<string>();
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
  try {
    const [collector, engine] = await Promise.all([
      import(auditorUrl("collect")) as Promise<typeof import("../../../agents/intune-rbac-auditor/collect.mjs")>,
      import(auditorUrl("access")) as Promise<typeof import("../../../agents/intune-rbac-auditor/access.mjs")>,
    ]);
    const applicable = new Set(Object.values(collector.SOURCES).flatMap(([, scopes]) => scopes));
    snapshot.scopes = [...available].filter(scope => applicable.has(scope)).sort();
    const selection = await host.buildGraph(tenant.id, [readRole], {
      signal: deadline, allowInteractive: false, onAuthRequired: async () => {},
    });
    const graph = selection.createGraph(() => {});
    const evidence = await collector.collectEvidence(async (request, scopes) => {
      deadline.throwIfAborted();
      if (request.method !== "GET" || !scopes.length || scopes.some(scope => !available.has(scope))) {
        throw new Error("Read consent was not granted.");
      }
      const current = checkedTenant(await host.read(), run);
      if (scopes.some(scope => !availableScopeSet(current).has(scope))) throw new Error("Read consent changed.");
      deadline.throwIfAborted();
      return graph.request({ ...request, optionalScopes: scopes, signal: deadline });
    }, settings);
    deadline.throwIfAborted();
    // Keep an explicit source gap even if malformed data also stops the
    // downstream access calculation. A failed calculation cannot prove loss.
    for (const gap of evidence.coverageGaps) gaps.add(`${gap.source} · ${gap.reason}`);
    const seen = new Set<string>();
    const result = engine.buildAudit(evidence, settings, Date.now(), {
      target: "any-server", action: "wipe",
      onServers: servers => {
        if (servers.length > evidenceLimit) gaps.add("Server inventory exceeds the evidence limit.");
        for (const server of servers.slice(0, evidenceLimit)) {
          if (!server.id || typeof server.id !== "string") gaps.add("A server has no stable ID.");
          else {
            (server.mdeOnly ? snapshot.defenderOnlyIds : snapshot.serverIds).push(server.id);
            snapshot.targetScopes.push({ targetId: server.id, scopeTagIds: [...server.scopeTagIds].sort() });
          }
        }
      },
      onGrant: ({ sourceIds, ...path }) => {
        if (snapshot.paths.length >= evidenceLimit) {
          gaps.add("Access paths exceed the evidence limit.");
          return;
        }
        if (!path.principalId || !path.targetId || !sourceIds.every(id => typeof id === "string" && id.length)) {
          gaps.add("An access path has incomplete identifiers.");
          return;
        }
        if (path.kind === "scope-merge") gaps.add("Possible merged scope. Confirm Scoped permissions in Intune.");
        if (/unknown/i.test(path.approval)) gaps.add("Approval coverage is incomplete.");
        const pathId = createHash("sha256").update(JSON.stringify([path, sourceIds])).digest("hex");
        if (seen.has(pathId)) return;
        seen.add(pathId);
        snapshot.paths.push({ ...path, sourceIds, pathId });
      },
    });
    for (const gap of result.coverageGaps) gaps.add(`${gap.source} · ${gap.reason}`);
    if (!snapshot.serverIds.length) gaps.add("No enrolled server was identified. Check server groups and scope tags.");
    snapshot.serverIds.sort();
    snapshot.defenderOnlyIds.sort();
    snapshot.targetScopes.sort((a, b) => a.targetId.localeCompare(b.targetId));
  } catch {
    signal.throwIfAborted();
    gaps.add("The live access assessment did not finish. Check Connections and run the auditor.");
  }
  snapshot.gaps = [...gaps].slice(0, 100);
  if (gaps.size > 100) snapshot.gaps.push(`${gaps.size - 100} more coverage gaps. Run the full audit for details.`);
  snapshot.capturedAt = new Date().toISOString();
  return snapshot;
}

export function compareServerAccess(before: ServerAccessSnapshot, after: ServerAccessSnapshot): NonNullable<RbacVerification["access"]> {
  if (JSON.stringify(before.scopes) !== JSON.stringify(after.scopes)) {
    return { status: "incomplete", detail: "Read permissions changed between checks. Run a fresh access audit." };
  }
  if (JSON.stringify(before.settings) !== JSON.stringify(after.settings) ||
      JSON.stringify(before.targetScopes) !== JSON.stringify(after.targetScopes) ||
      JSON.stringify(before.serverIds) !== JSON.stringify(after.serverIds) ||
      JSON.stringify(before.defenderOnlyIds) !== JSON.stringify(after.defenderOnlyIds)) {
    return { status: "incomplete", detail: "Server selection or scope changed. Run a new audit with the same targets." };
  }
  const incomplete = (snapshot: ServerAccessSnapshot) => {
    const enrolled = new Set(snapshot.serverIds);
    const targets = new Set([...snapshot.serverIds, ...snapshot.defenderOnlyIds]);
    const valid = (value: string) => typeof value === "string" && value.trim().length > 0;
    return snapshot.gaps.length > 0 || !snapshot.scopes.length || !enrolled.size ||
      targets.size !== snapshot.serverIds.length + snapshot.defenderOnlyIds.length ||
      !snapshot.targetScopes || snapshot.targetScopes.length !== targets.size ||
      snapshot.targetScopes.some(item => !valid(item.targetId) || !targets.delete(item.targetId) ||
        !item.scopeTagIds.length || !item.scopeTagIds.every(valid)) ||
      snapshot.paths.some(path => !enrolled.has(path.targetId) || !path.sourceIds?.length ||
        ![path.principalId, path.pathId, path.kind, path.assignmentMode, path.approval, ...path.sourceIds].every(valid));
  };
  if (incomplete(before) || incomplete(after)) {
    return { status: "incomplete", detail: "Coverage is incomplete. Keep the access finding open and review the missing sources." };
  }
  const keys = (value: ServerAccessSnapshot) => new Set(value.paths.map(path =>
    JSON.stringify([path.principalId, path.targetId, path.kind, path.assignmentMode, path.approval, path.pathId])));
  const previous = keys(before);
  const current = keys(after);
  const removed = [...previous].filter(key => !current.has(key)).length;
  const added = [...current].filter(key => !previous.has(key)).length;
  if (!removed && !added) return { status: "unchanged", detail: "The same server wipe paths remain. An unassigned role does not revoke access." };
  const stillExposed = new Set(after.paths.map(path => JSON.stringify([path.principalId, path.targetId])));
  const lostAccess = before.paths.some(path => !stillExposed.has(JSON.stringify([path.principalId, path.targetId])));
  return {
    status: !added && lostAccess ? "reduced" : "changed",
    detail: `${removed} ${removed === 1 ? "path" : "paths"} removed and ${added} added. Review remaining access. This check cannot attribute the change to this run.`,
  };
}

/** Observe the existing read-only replan. No extra collection query or name-based object selection. */
export function rolePreflight(host: RunServiceHost, run: RunRecord, before: ServerAccessSnapshot) {
  const body = run.plan?.actions[0]?.request?.body as { displayName: string };
  let inventory: RbacVerification["inventory"];
  let complete = false;
  return {
    observe(graph: RunGraphApi): RunGraphApi {
      return { ...graph, request: async input => {
        const page = await graph.request(input);
        if (input.method !== "GET" || input.path !== rolePath) return page;
        if (!inventory || complete) inventory = { capturedAt: new Date().toISOString(), roleIds: [], matchingNameIds: [] };
        const data = page as { value?: Array<{ id?: string; displayName?: string }>; "@odata.nextLink"?: string };
        if (!Array.isArray(data?.value) || inventory.roleIds.length + data.value.length > 25_000) {
          throw new Error("The role inventory was incomplete. Check your Intune read access and prepare a fresh plan.");
        }
        for (const role of data.value) {
          if (typeof role?.id !== "string" || !role.id || typeof role.displayName !== "string") {
            throw new Error("A role was missing its ID or name. Review role definitions in Intune before retrying.");
          }
          inventory.roleIds.push(role.id);
          if (role.displayName.trim().toLowerCase() === body.displayName.trim().toLowerCase()) {
            inventory.matchingNameIds.push(role.id);
          }
        }
        complete = !data["@odata.nextLink"];
        return page;
      } };
    },
    beforeWrite(attempt: GraphWriteAuditAttempt) {
      if (!complete || !inventory || inventory.matchingNameIds.length) {
        throw new Error("The role inventory changed or could not be verified. Prepare a fresh plan.");
      }
      return recordRoleAttempt(host, run, before, inventory, attempt);
    },
  };
}

/** Stored before dispatch. Interrupted attempts stay explicitly unresolved. */
async function recordRoleAttempt(host: RunServiceHost, run: RunRecord, before: ServerAccessSnapshot,
  inventory: NonNullable<RbacVerification["inventory"]>, attempt: GraphWriteAuditAttempt) {
  await host.serialize(async () => {
    const state = await host.read();
    checkedTenant(state, run);
    const current = state.runs.find(item => item.id === run.id);
    if (!current || current.status !== "running" || !current.confirmedAt || !isServerRolePilot(current) ||
        current.rbacVerification || attempt.actionId !== actionId || attempt.method !== "POST" || attempt.path !== rolePath ||
        JSON.stringify(settingsOf(state)) !== JSON.stringify(before.settings)) {
      throw new Error("The approved role or access scope changed. Prepare and review a fresh role plan.");
    }
    const verification: RbacVerification = {
      actionId, attemptId: attempt.attemptId, inventory, status: "unknown", checkedAt: new Date().toISOString(),
      detail: "This request may have been sent. Check the role and pending approvals in Intune before retrying.", before,
    };
    await host.write({ ...state, runs: state.runs.map(item => item.id === run.id ? { ...item, rbacVerification: verification } : item) });
  });
}

/** An accepted request is not a role. Never fall back to a name or an approval ID. */
export function withRoleReceipt(run: RunRecord, previous: RbacVerification): RunRecord {
  if (run.status !== "completed" || previous.expected || previous.closedAt) return { ...run, rbacVerification: previous };
  const result = run.result as {
    completed?: Array<{ id: string; kind: string; attemptId: string; objectId: string; requestId?: string }>;
    pendingCount?: number; failureCount?: number; pendingApprovalCount?: number;
  } | undefined;
  const change = result?.completed?.find(item => item.id === actionId && item.kind === "role" && item.attemptId === previous.attemptId);
  if (result?.failureCount === 1) return run;
  if (!change?.objectId) return { ...run, rbacVerification: result?.pendingCount ? {
    ...previous, status: "pending", detail: result.pendingApprovalCount
      ? "Pending approval in Intune. Check approval requests before retrying."
      : "Intune accepted the request. Check the role in Intune before retrying.",
  } : previous };
  if (previous.inventory?.roleIds.some(id => sameRbacObjectId(id, change.objectId))) {
    const detail = "Intune returned a role ID that existed before this request. Check the original change in Intune. Do not retry it.";
    return {
      ...run, summary: detail, rbacVerification: { ...previous, detail, requestId: change.requestId },
      result: { ...result, completed: [], successCount: 0, unknownCount: 1, unknown: [{
        id: actionId, name: run.plan?.actions[0]?.label, attemptId: previous.attemptId, detail,
      }] },
    };
  }
  const body = run.plan?.actions[0]?.request?.body as {
    displayName: string; rolePermissions: Array<{ resourceActions: Array<{ allowedResourceActions: string[] }> }>; roleScopeTagIds?: string[];
  };
  const expected = {
    objectId: change.objectId, displayName: body.displayName, roleScopeTagIds: body.roleScopeTagIds ?? ["0"],
    allowedResourceActions: body.rolePermissions[0]!.resourceActions[0]!.allowedResourceActions,
  };
  return { ...run, rbacVerification: {
    ...previous, expected, requestId: change.requestId, detail: "Intune returned a role ID. The live role still needs verification.",
  } };
}

async function readCreatedRole(host: RunServiceHost, run: RunRecord, signal: AbortSignal) {
  const prior = run.rbacVerification;
  if (!prior?.expected || !isServerRolePilot(run) || run.status !== "completed") {
    throw new Error("This run has no confirmed role ID. Check the original request in Intune.");
  }
  const tenant = checkedTenant(await host.read(), run);
  const selection = await host.buildGraph(tenant.id, [readRole], {
    signal, allowInteractive: false, onAuthRequired: async () => {},
  });
  const graph = selection.createGraph(() => {});
  return readServerRole({
    request: async request => {
      if (request.method !== "GET") throw new Error("Role verification permits only reads.");
      checkedTenant(await host.read(), run);
      signal.throwIfAborted();
      return graph.request(request);
    },
  }, prior.expected, signal);
}

/** Recheck the pilot independently of the undo planner's collection read. */
export async function assertRoleUndo(host: RunServiceHost, undo: RunRecord, signal: AbortSignal) {
  const state = await host.read();
  const original = state.runs.find(run => run.id === undo.undoOfRunId);
  if (!original || !ranOnThisDesktop(original) || original.tenantId !== undo.tenantId) throw new Error("Open the original run and prepare a fresh undo.");
  if (!original.rbacVerification) return;
  const { expected, status, closedAt } = original.rbacVerification;
  const request = undo.plan?.actions[0]?.request;
  if (status !== "matched" || closedAt || !expected || undo.plan?.actions.length !== 1 ||
      request?.method !== "DELETE" || request.path !== rolePath + "/" + expected.objectId ||
      (await readCreatedRole(host, original, signal)).status !== "matched") {
    throw new Error("The unassigned role could not be verified. Open the original run, check the role again and review its assignments in Intune.");
  }
}

export async function verifyRole(host: RunServiceHost, run: RunRecord, signal: AbortSignal): Promise<RbacVerification> {
  const read = await readCreatedRole(host, run, signal);
  const prior = run.rbacVerification!;
  const after = prior.before && await freshServerAccess(host, run, signal);
  const access = prior.before && after ? compareServerAccess(prior.before, after) : undefined;
  return { ...prior, ...read, observed: read.observed, after, access };
}
