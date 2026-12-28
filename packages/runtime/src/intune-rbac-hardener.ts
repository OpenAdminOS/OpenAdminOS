import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { agentSettingError, settingValues } from "@openadminos/agent-sdk";
import { requestWithReceipt, type GraphWriteReceipt } from "./graph-adapter.js";
import { isRbacObjectId, sameRbacObjectId } from "./rbac-verification.js";
import { directoryChoice, directoryPages, directoryResources, lookupDirectory, type DirectoryRow } from "./directory-settings.js";
import type { AgentRunResult, RunContext, WriteAgentModule, WritePlan } from "@openadminos/agent-sdk";

const scopeTagPath = "/deviceManagement/roleScopeTags";
const rolePath = "/deviceManagement/roleDefinitions";

export type HardenerObjectKind = "role" | "assignment" | "scopeTag" | "scopeTagAssignment" | "approvalPolicy";

export interface HardenerCompletedChange {
  id: string;
  name: string;
  objectId?: string;
  kind?: HardenerObjectKind;
  displayName?: string;
  properties?: Record<string, unknown>;
  attemptId?: string;
  requestId?: string;
}

const createdKinds = new Map<string, HardenerObjectKind>([
  [rolePath, "role"],
  ["/deviceManagement/roleAssignments", "assignment"],
  [scopeTagPath, "scopeTag"],
  ["/deviceManagement/operationApprovalPolicies", "approvalPolicy"],
]);

interface CreateBody {
  displayName?: unknown;
  rolePermissions?: Array<{ resourceActions?: Array<{ allowedResourceActions?: string[] }> }>;
  roleScopeTagIds?: string[];
  members?: string[];
  resourceScopes?: string[];
  assignments?: Array<{ target?: { groupId?: string } }>;
  policyType?: string;
  policyPlatform?: string;
  approverGroupIds?: string[];
}

function withoutUndoSettings(settings: Record<string, unknown>) {
  const { __undoRunId, __undoObjects, ...publicSettings } = settings;
  return publicSettings;
}

export function intuneRbacWritePolicy(agentDir: string, auditorDir: string) {
  const planner = () => import(pathToFileURL(join(agentDir, "plan.mjs")).href) as Promise<
    typeof import("../../../agents/intune-rbac-hardener/plan.mjs") & {
      isUndoSettings(settings: RunContext["settings"]): boolean;
    }
  >;
  const precheck: NonNullable<WriteAgentModule["precheckSettings"]> = async (graph, settings) => {
    try {
      const details: { skipped?: string[]; approvers?: number } = {};
      const { planFromTenant } = await planner();
      const plan = await planFromTenant((input, scopes) => graph.request({ ...input, optionalScopes: scopes }), withoutUndoSettings(settings), details);
      return { ok: true, summary: plan.summary, actionsCount: plan.actions.length, skipped: details.skipped ?? [], approvers: details.approvers };
    } catch (error) {
      return { ok: false, error: agentSettingError(error) };
    }
  };
  const suggest: NonNullable<WriteAgentModule["suggestSettings"]> = async (graph, settings, related) => {
    settings = withoutUndoSettings(settings);
    const { buildPlan, evidenceFromTenant, DEFAULT_STEPS } = await planner();
    const { hasEmergencyAccountName } = await import(pathToFileURL(join(auditorDir, "access.mjs")).href) as {
      hasEmergencyAccountName(name?: string, upn?: string): boolean;
    };
    const groupGraph = { ...graph, request: (input: Parameters<typeof graph.request>[0]) =>
      graph.request({ ...input, optionalScopes: ["GroupMember.Read.All"] }) };
    const steps = settingValues(settings.steps);
    const needsApproval = steps.some(step => step.startsWith("maa-"));
    const serverIds = settingValues(related.serverGroupIds);
    const servers = steps.includes("servers-scope-tag")
      ? await lookupDirectory(groupGraph, "entra-group", serverIds.length ? "" : "server", serverIds.slice(0, 20))
      : [];
    const candidates: DirectoryRow[] = [];
    if (needsApproval) {
      const { path, select } = directoryResources["entra-group"];
      for await (const page of directoryPages(groupGraph, path, {
        $filter: "securityEnabled eq true and mailEnabled eq false", $select: select,
      })) {
        candidates.push(...page.slice(0, 40 - candidates.length));
        if (candidates.length === 40) break;
      }
    }
    const evidence = await evidenceFromTenant((input, scopes) => graph.request({ ...input, optionalScopes: scopes }),
      settings, candidates.map(group => group.id.toLowerCase()));
    const details: { suggestApprovers: boolean; approverGroups?: DirectoryRow[] } = { suggestApprovers: needsApproval };
    if (needsApproval) buildPlan(evidence, { ...settings, steps: DEFAULT_STEPS }, details);
    return {
      approverGroupIds: (details.approverGroups ?? []).map(directoryChoice).slice(0, 6),
      serverDeviceGroupId: servers.slice(0, 6),
      breakGlass: (evidence.users ?? []).filter(user => hasEmergencyAccountName(user.displayName, user.userPrincipalName))
        .map(directoryChoice).slice(0, 6),
    };
  };
  return {
    precheck, suggest,
    readonlyPaths: [auditorDir],
    async validate(plan: WritePlan, ctx: RunContext): Promise<void> {
      // Reconstruct the entire plan from host-owned settings and fresh tenant evidence.
      // Even a valid Graph operation is refused if its body or diff differs.
      const { isUndoSettings, planFromTenant } = await planner();
      const expected = await planFromTenant((input, scopes) => ctx.graph.request(scopes?.length
        ? { ...input, optionalScopes: scopes } : input), ctx.settings ?? {});
      if (!isDeepStrictEqual(plan, expected)) {
        if (isUndoSettings(ctx.settings)) {
          throw new Error("The tenant changed since this undo was planned. Start the undo again and review the new plan.");
        }
        throw new Error("The write plan differs from the verified Intune RBAC changes. Run the hardener again and review the new plan.");
      }
    },
    async apply(ctx: RunContext, plan: WritePlan) {
      const { isUndoSettings } = await planner();
      return isUndoSettings(ctx.settings) ? applyIntuneRbacUndo(ctx, plan) : applyIntuneRbacPlan(ctx, plan);
    },
  };
}

const pendingApprovalDetail = "A second admin must approve this removal in Intune. Requests expire after 3 days.";
const pendingApprovalError = /\b202\b|multi[\s-]?admin approval|operationApprovalRequest|approval request|requires? approval|pending approval|needs? approval/i;

async function applyIntuneRbacUndo(ctx: RunContext, plan: WritePlan): Promise<AgentRunResult> {
  const completed: HardenerCompletedChange[] = [];
  const pendingApproval: Array<HardenerCompletedChange & { detail: string }> = [];
  const alreadyRemoved: HardenerCompletedChange[] = [];
  const failed: Array<{ id: string; name: string; error: string }> = [];
  const originalObjects = ctx.settings?.__undoObjects as HardenerCompletedChange[];
  const remainingAssignments: HardenerCompletedChange[] = [];
  for (const { id, label, description, request, metadata } of plan.actions) {
    ctx.signal?.throwIfAborted();
    const kind = metadata?.undoKind as HardenerObjectKind;
    const objectId = metadata?.objectId as string;
    const displayName = metadata?.displayName as string;
    const completion = { id, name: label, objectId, kind, displayName };
    const assignment = kind === "assignment" ? originalObjects?.find(entry =>
      entry.kind === "assignment" && sameRbacObjectId(entry.objectId, objectId)) : undefined;
    try {
      const outcome = await ctx.step(label, description, async () => {
        if (!ctx.realWrites) return;
        if (request?.method !== "DELETE") throw new Error("The reviewed undo deletion is missing. Start the undo again.");
        if (kind === "role" && remainingAssignments.some(assignment => sameRbacObjectId(assignment.properties?.roleDefinitionId, objectId))) {
          throw new Error("A related role assignment could not be removed. Review its error before starting the undo again.");
        }
        try {
          const result = await ctx.graph.request({ method: "DELETE", path: request.path }) as
            { status?: unknown; httpStatus?: unknown; approvalStatus?: unknown; "@odata.type"?: string; message?: string } | undefined;
          if (result?.status === 202 || result?.httpStatus === 202 ||
            [result?.status, result?.approvalStatus, result?.["@odata.type"]].some(status => /approval|pending/i.test(String(status))) ||
            pendingApprovalError.test(result?.message ?? "")) return "pending";
          return "deleted";
        } catch (error) {
          ctx.signal?.throwIfAborted();
          const response = error as { status?: unknown; httpStatus?: unknown; graphMessage?: unknown; errorCode?: unknown } | undefined;
          const message = error instanceof Error ? error.message : String(error);
          if (response?.status === 404 || response?.httpStatus === 404 || /^Graph responded with HTTP 404\b/.test(message)) {
            return "alreadyRemoved";
          }
          if (response?.status === 202 || response?.httpStatus === 202 ||
              [message, response?.graphMessage, response?.errorCode]
                .some(value => pendingApprovalError.test(String(value)))) return "pending";
          throw error;
        }
      });
      if (outcome === "pending") {
        pendingApproval.push({ ...completion, detail: pendingApprovalDetail });
        if (assignment) remainingAssignments.push(assignment);
      } else if (outcome === "alreadyRemoved") alreadyRemoved.push(completion);
      else if (outcome === "deleted") completed.push(completion);
    } catch (error) {
      ctx.signal?.throwIfAborted();
      if (assignment) remainingAssignments.push(assignment);
      const reason = error instanceof Error ? error.message : String(error);
      const recovery = "Check Intune for this object and review permissions or pending approvals before starting the undo again.";
      failed.push({ id, name: label, error: `${reason} ${recovery}` });
      ctx.log("error", `${label}: ${reason} ${recovery}`);
    }
  }
  return {
    summary: `Removed ${completed.length} of ${plan.actions.length} Intune RBAC objects.` +
      (alreadyRemoved.length ? ` ${alreadyRemoved.length} already removed.` : "") +
      (pendingApproval.length ? ` ${pendingApproval.length} pending approval in Intune.` : "") +
      (failed.length ? ` ${failed.length} failed. Review each failed removal before retrying.` : ""),
    result: {
      mode: "undo", undoOfRunId: String(ctx.settings?.__undoRunId), completed, pendingApproval, alreadyRemoved,
      skipped: plan.skipped ?? [], failed, total: plan.actions.length, successCount: completed.length,
      pendingApprovalCount: pendingApproval.length, failureCount: failed.length,
    },
  };
}

// Requiring approval (including a 403 asking for a justification) does not
// establish that Microsoft actually created a request for another admin.
const approvalRecorded = /\b(?:operation)?approvalRequest(?:Pending|Created|Submitted)\b|\b(?:pending|awaiting)[ _-]?approval\b|\bapproval request (?:has been |was )?(?:created|submitted)\b/i;
const pendingCreate = "Check Intune under Tenant administration before starting another run. Do not resubmit the request.";
type UnresolvedCreate = Pick<HardenerCompletedChange, "id" | "name" | "attemptId" | "requestId"> & { detail: string };

function isApprovalResponse(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const body = value as Record<string, unknown>;
  return [body, body.error].some(entry => {
    if (!entry || typeof entry !== "object") return false;
    const data = entry as Record<string, unknown>;
    return data["@odata.type"] === "#microsoft.graph.operationApprovalRequest" ||
      (typeof data.approvalStatus === "string" && /^pending$/i.test(data.approvalStatus)) ||
      ["approvalStatus", "status", "code", "errorCode", "message", "graphMessage"].some(key =>
        typeof data[key] === "string" && approvalRecorded.test(data[key])) ||
      [data.approvalRequestId, data.operationApprovalRequestId, (data.operationApprovalRequest as { id?: unknown })?.id]
        .some(id => typeof id === "string" && id.trim().length > 0);
  });
}

async function applyIntuneRbacPlan(ctx: RunContext, plan: WritePlan): Promise<AgentRunResult> {
  const created = new Map<string, string>();
  const failed: Array<{ id: string; name: string; error: string }> = [];
  const completed: HardenerCompletedChange[] = [];
  const pendingApproval: UnresolvedCreate[] = [];
  const pending: UnresolvedCreate[] = [];
  const unknown: UnresolvedCreate[] = [];

  for (const { id, label, description, request } of plan.actions) {
    ctx.signal?.throwIfAborted();
    const receipt: GraphWriteReceipt = { actionId: id };
    const refs = () => ({
      id, name: label,
      ...(receipt.attemptId ? { attemptId: receipt.attemptId } : {}),
      ...(receipt.requestId ? { requestId: receipt.requestId } : {}),
    });
    const unconfirmed = (items: UnresolvedCreate[], reason: string) => {
      const detail = `${reason} ${pendingCreate}`;
      items.push({ ...refs(), detail });
      ctx.log("warn", `${label}: ${detail}`);
      return false;
    };
    try {
      const completion: HardenerCompletedChange = { id, name: label };
      const applied = await ctx.step(label, description, async () => {
        if (!ctx.realWrites) return true;
        if (request?.method !== "POST") throw new Error("The reviewed create request is missing.");
        let { path, body } = request;
        if (path === scopeTagPath + "/{createdScopeTagId}/assign") {
          const tagId = created.get("servers-scope-tag");
          if (!tagId) throw new Error("The Servers tag could not be created in this run.");
          path = path.replace("{createdScopeTagId}", tagId);
        }
        if (id === "workstation-helpdesk-role-assignment") {
          const roleId = created.get("workstation-helpdesk-role");
          if (!roleId) throw new Error("The Helpdesk role could not be created in this run.");
          const assignment = body as Record<string, unknown>;
          body = { ...assignment, "roleDefinition@odata.bind": `https://graph.microsoft.com/beta${rolePath}/${roleId}` };
        }
        const autoAssignment = path.startsWith(scopeTagPath + "/") && path.endsWith("/assign");
        const kind = autoAssignment ? "scopeTagAssignment" : createdKinds.get(path);
        if (!kind) throw new Error("Unsupported Intune create request.");
        const result = await requestWithReceipt(ctx.graph, { method: "POST", path, body }, receipt) as
          { id?: unknown; value?: Array<{ id?: unknown }>; status?: unknown; approvalStatus?: unknown } | undefined;
        if (receipt.auditFailed) return unconfirmed(unknown, "The write result could not be recorded.");
        if (isApprovalResponse(result)) return unconfirmed(pendingApproval, "Review the approval request in Intune.");
        if (receipt.status === 202 || /^(accepted|pending|inProgress)$/i.test(String(result?.status ?? result?.approvalStatus))) {
          return unconfirmed(pending, "Intune accepted the request. Completion is pending.");
        }
        // A scope-tag assign action returns a collection. Only the single
        // reviewed assignment can establish identity, never an arbitrary first row.
        const objectId = autoAssignment
          ? Array.isArray(result?.value) && result.value.length === 1 ? result.value[0]?.id : undefined
          : result?.id;
        // The reserved Default scope tag cannot be the new Servers tag.
        if ((receipt.status !== 201 && receipt.status !== 200) || !isRbacObjectId(objectId, autoAssignment) ||
            (kind === "scopeTag" && objectId === "0")) {
          return unconfirmed(unknown, "Intune did not return a confirmed object ID.");
        }
        if (!autoAssignment) created.set(id, objectId);

        const reviewed = body as CreateBody | undefined;
        const displayName = !autoAssignment && typeof reviewed?.displayName === "string" ? reviewed.displayName : label;
        Object.assign(completion, refs(), { objectId, kind, displayName });
        if (kind === "role") completion.properties = {
          allowedResourceActions: reviewed?.rolePermissions?.[0]?.resourceActions?.[0]?.allowedResourceActions ?? [],
          ...(Array.isArray(reviewed?.roleScopeTagIds) ? { roleScopeTagIds: reviewed.roleScopeTagIds } : {}),
        };
        if (kind === "assignment") completion.properties = {
          roleDefinitionId: created.get("workstation-helpdesk-role"),
          members: reviewed?.members ?? [], resourceScopes: reviewed?.resourceScopes ?? [],
          roleScopeTagIds: reviewed?.roleScopeTagIds ?? [],
        };
        if (kind === "scopeTagAssignment") completion.properties = {
          scopeTagId: created.get("servers-scope-tag"), groupId: reviewed?.assignments?.[0]?.target?.groupId,
        };
        if (kind === "approvalPolicy") completion.properties = {
          policyType: reviewed?.policyType, policyPlatform: reviewed?.policyPlatform,
          approverGroupIds: reviewed?.approverGroupIds ?? [],
        };
        return true;
      });
      if (applied) completed.push(completion);
    } catch (error) {
      if (receipt.auditFailed || ["cancelled", "timeout", "network-error"].includes(receipt.errorClass ?? "") ||
          (receipt.status !== undefined && (receipt.status < 400 || receipt.status >= 500 || receipt.status === 408))) {
        unconfirmed(unknown, "Intune may have received this change. Its result is unknown.");
        continue;
      }
      if (isApprovalResponse(error)) {
        unconfirmed(pendingApproval, "Review the approval request in Intune.");
        continue;
      }
      ctx.signal?.throwIfAborted();
      const reason = error instanceof Error ? error.message : String(error);
      const recovery = "Check Intune for this object and review permissions or pending approvals before starting a new run.";
      failed.push({ ...refs(), error: `${reason} ${recovery}` });
      ctx.log("error", `${label}: ${reason} ${recovery}`);
    }
  }

  return {
    summary: `${ctx.realWrites ? "Applied" : "Simulated"} ${completed.length} of ${plan.actions.length} Intune RBAC changes.` +
      (pendingApproval.length ? ` ${pendingApproval.length} pending approval in Intune.` : "") +
      (pending.length ? ` ${pending.length} pending completion.` : "") +
      (unknown.length ? ` ${unknown.length} with unknown effect.` : "") +
      (pendingApproval.length || pending.length || unknown.length ? ` ${pendingCreate}` : "") +
      (failed.length ? ` ${failed.length} failed. Review each failed change before retrying.` : ""),
    result: {
      completed, failed, pending, pendingApproval, unknown, total: plan.actions.length,
      successCount: completed.length, failureCount: failed.length, unknownCount: unknown.length,
      pendingCount: pending.length + pendingApproval.length, pendingApprovalCount: pendingApproval.length,
    },
  };
}
