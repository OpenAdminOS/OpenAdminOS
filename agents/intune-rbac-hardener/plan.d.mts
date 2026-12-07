import type { GraphRequestInput, WritePlan } from "@openadminos/agent-sdk";

export const DEFAULT_STEPS: "server-operations-role";

export function planFromTenant(
  request: (input: GraphRequestInput) => Promise<unknown>,
  settings: Record<string, unknown>,
): Promise<WritePlan>;

export function buildPlan(
  evidence: Record<string, unknown>,
  settings: Record<string, unknown>,
): WritePlan;
