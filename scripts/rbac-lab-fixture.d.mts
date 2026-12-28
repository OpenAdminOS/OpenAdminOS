import type { AgentSummary } from "@openadminos/agent-sdk";

export function withIsolatedRbacBlueprint<T>(test: (input: {
  roleName: string;
  agentsRoot: string;
  installedAgents: AgentSummary[];
}) => Promise<T>): Promise<T>;
