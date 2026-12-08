import { broker } from "../intune-rbac-auditor/broker.mjs";
import { isUndoSettings, planFromTenant } from "./plan.mjs";

const settings = JSON.parse(process.env.OPENADMINOS_AGENT_SETTINGS ?? "{}");
const plan = await planFromTenant(request => broker("graph.request", request), settings);
await broker("write.plan", plan);
const undo = isUndoSettings(settings);
const counts = undo ? { deletions: plan.actions.length, skipped: plan.skipped?.length ?? 0 } : {
  customRoles: plan.actions.filter(action => action.request.path.endsWith("/roleDefinitions")).length,
  scopeTags: plan.actions.filter(action => action.request.path.endsWith("/roleScopeTags")).length,
  assignments: plan.actions.filter(action => action.id.endsWith("-assignment")).length,
  approvalPolicies: plan.actions.filter(action => action.request.path.endsWith("/operationApprovalPolicies")).length,
};
const answer = await broker("llm.complete", {
  system: undo
    ? "Summarize only the proposed Intune RBAC undo counts in one sentence. Do not recommend further changes."
    : "Summarize only the proposed Intune RBAC change counts in one sentence. Do not recommend further changes.",
  prompt: JSON.stringify(counts),
  maxTokens: 120,
});
if (typeof answer?.text === "string" && answer.text.trim()) {
  await broker("log", { level: "info", message: answer.text.trim() });
}
