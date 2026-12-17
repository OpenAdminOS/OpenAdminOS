import type { GraphRequestInput, WritePlan } from "@openadminos/agent-sdk";

export const DEFAULT_STEPS: "server-operations-role";
interface NamedPrincipal { id: string; displayName?: string; userPrincipalName?: string }
interface Evidence extends Record<string, unknown> { groups?: NamedPrincipal[]; users?: NamedPrincipal[] }
interface PlanDetails {
  skipped?: string[];
  approvers?: number;
  suggestApprovers?: boolean;
  approverGroups?: NamedPrincipal[];
}
type Request = (input: GraphRequestInput, scopes: string[]) => Promise<unknown>;

export function planFromTenant(request: Request, settings: Record<string, unknown>, details?: PlanDetails): Promise<WritePlan>;
export function evidenceFromTenant(request: Request, settings: Record<string, unknown>, candidateIds?: string[]): Promise<Evidence>;
export function buildPlan(evidence: Record<string, unknown>, settings: Record<string, unknown>, details?: PlanDetails): WritePlan;
