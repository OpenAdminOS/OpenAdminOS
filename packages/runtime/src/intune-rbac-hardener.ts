import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { agentSettingError, settingValues } from "@openadminos/agent-sdk";
import { directoryChoice, directoryPages, directoryResources, lookupDirectory, type DirectoryRow } from "./directory-settings.js";
import type { AgentRunResult, RunContext, WriteAgentModule, WritePlan } from "@openadminos/agent-sdk";

const scopeTagPath = "/deviceManagement/roleScopeTags";
const rolePath = "/deviceManagement/roleDefinitions";
const resourceId = /^[a-z0-9-]+$/i;

export function intuneRbacWritePolicy(agentDir: string, auditorDir: string) {
  const planner = () => import(pathToFileURL(join(agentDir, "plan.mjs")).href) as Promise<typeof import("../../../agents/intune-rbac-hardener/plan.mjs")>;
  const precheck: NonNullable<WriteAgentModule["precheckSettings"]> = async (graph, settings) => {
    try {
      const details: { skipped?: string[]; approvers?: number } = {};
      const { planFromTenant } = await planner();
      const plan = await planFromTenant((input, scopes) => graph.request({ ...input, optionalScopes: scopes }), settings, details);
      return { ok: true, summary: plan.summary, actionsCount: plan.actions.length, skipped: details.skipped ?? [], approvers: details.approvers };
    } catch (error) {
      return { ok: false, error: agentSettingError(error) };
    }
  };
  const suggest: NonNullable<WriteAgentModule["suggestSettings"]> = async (graph, settings, related) => {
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
      const { planFromTenant } = await planner();
      const expected = await planFromTenant(input => ctx.graph.request(input), ctx.settings ?? {});
      if (!isDeepStrictEqual(plan, expected)) {
        throw new Error("The write plan differs from the verified Intune RBAC changes. Run the hardener again and review the new plan.");
      }
    },
    apply: applyIntuneRbacPlan,
  };
}

async function applyIntuneRbacPlan(ctx: RunContext, plan: WritePlan): Promise<AgentRunResult> {
  const created = new Map<string, string>();
  const failed: Array<{ id: string; name: string; error: string }> = [];
  const completed: Array<{ id: string; name: string }> = [];

  for (const { id, label, description, request } of plan.actions) {
    ctx.signal?.throwIfAborted();
    try {
      await ctx.step(label, description, async () => {
        if (!ctx.realWrites) return;
        if (!request) throw new Error("The reviewed request is missing.");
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
        const result = await ctx.graph.request({ method: "POST", path, body }) as { id?: string } | undefined;
        if (result?.id && resourceId.test(result.id)) created.set(id, result.id);
      });
      completed.push({ id, name: label });
    } catch (error) {
      ctx.signal?.throwIfAborted();
      const reason = error instanceof Error ? error.message : String(error);
      const recovery = "Check Intune for this object and review permissions or pending approvals before starting a new run.";
      failed.push({ id, name: label, error: `${reason} ${recovery}` });
      ctx.log("error", `${label}: ${reason} ${recovery}`);
    }
  }

  return {
    summary: `${ctx.realWrites ? "Applied" : "Simulated"} ${completed.length} of ${plan.actions.length} Intune RBAC changes.${failed.length ? ` ${failed.length} failed. Review each failed change before retrying.` : ""}`,
    result: { completed, failed, total: plan.actions.length, successCount: completed.length, failureCount: failed.length },
  };
}
