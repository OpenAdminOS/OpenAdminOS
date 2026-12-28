import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { GraphCacheResourceKind, RunGraphApi } from "@openadminos/agent-sdk";
import type { Action } from "../../../../agents/intune-rbac-auditor/access.mjs";
import { definitionForResource } from "./planner.js";
import type { IntuneChatToolContext } from "./tools.js";

const cacheResources = {
  roleDefinitions: "intuneRoleDefinitions",
  roleAssignments: "intuneRoleAssignments",
  maaPolicies: "operationApprovalPolicies",
  entraEligible: "rbacPimEligible",
  entraActive: "rbacPimActive",
} satisfies Record<string, GraphCacheResourceKind>;

export function auditorUrl(module: string): string {
  const relative = `agents/intune-rbac-auditor/${module}.mjs`;
  // The packaged app ships the same audited sources under extraResources.
  const paths = [
    ...(process.resourcesPath ? [join(process.resourcesPath, relative)] : []),
    fileURLToPath(new URL(`../../../../${relative}`, import.meta.url)),
    fileURLToPath(new URL(`../../../../../${relative}`, import.meta.url)),
  ];
  const path = paths.find(existsSync);
  if (!path) throw new Error("Intune RBAC audit code is unavailable. Reinstall OpenAdminOS.");
  return pathToFileURL(path).href;
}

export async function resolveIntuneAccess(ctx: IntuneChatToolContext, params: unknown) {
  if (!ctx.tenantId || !ctx.grantedScopes.has("DeviceManagementRBAC.Read.All")) {
    throw new Error("Add Intune role and scope access for the active organization in Connections.");
  }
  const input = params && typeof params === "object" ? params as Record<string, unknown> : {};
  const { target, action } = input;
  if (typeof target !== "string" || !target.trim() || target.length > 200 ||
      !["wipe", "retire", "delete", "freshStart"].includes(String(action))) {
    throw new Error("Provide an exact device name or ID, any-server, any-tier0 or any-device, and a supported device action.");
  }
  const settings = {
    targetDevice: target.trim(),
    serverNamePattern: typeof input.serverNamePattern === "string" ? input.serverNamePattern.slice(0, 200) : "",
    tier0NamePattern: typeof input.tier0NamePattern === "string" ? input.tier0NamePattern.slice(0, 200) : "",
    tier0GroupIds: Array.isArray(input.tier0GroupIds)
      ? input.tier0GroupIds.filter((id): id is string => typeof id === "string").slice(0, 40) : [],
  };
  if (target === "any-tier0" && !settings.tier0NamePattern && !settings.tier0GroupIds.length) {
    throw new Error("Supply your Tier-0 device name pattern or Tier-0 Entra group IDs.");
  }
  const [engine, collector] = await Promise.all([
    import(auditorUrl("access")) as Promise<typeof import("../../../../agents/intune-rbac-auditor/access.mjs")>,
    import(auditorUrl("collect")) as Promise<typeof import("../../../../agents/intune-rbac-auditor/collect.mjs")>,
  ]);
  const now = Date.now();
  const cached: Record<string, unknown[]> = {};
  const snapshots: { resource: GraphCacheResourceKind; refreshedAt: string }[] = [];
  for (const [key, resource] of Object.entries(cacheResources)) {
    const definition = definitionForResource(resource);
    if (!definition.scopes.every(scope => ctx.grantedScopes.has(scope))) continue;
    const status = ctx.store.getGraphCacheStatus(ctx.tenantId, [definition])[0];
    if (!status?.refreshedAt || status.lastError || status.pageLimitReached || (status.tenantTotal ?? 0) > status.rows ||
      now - Date.parse(status.refreshedAt) > 15 * 60_000) continue;
    const rows: unknown[] = [];
    let offset = 0;
    while (true) {
      const page = ctx.store.queryGraphCache({ tenantId: ctx.tenantId, resource, offset, limit: 50 });
      rows.push(...page.rows.map(entry => entry.row));
      if (page.nextOffset === null) break;
      offset = page.nextOffset;
    }
    cached[key] = rows;
    snapshots.push({ resource, refreshedAt: status.refreshedAt });
  }
  const sessions = new Map<string, Promise<RunGraphApi>>();
  const evidence = await collector.collectEvidence(async (request, scopes, optional) => {
    ctx.signal?.throwIfAborted();
    if (scopes.some(scope => !ctx.grantedScopes.has(scope))) throw new Error("Read consent was not granted.");
    const key = scopes.join(",");
    // Optional PIM reads use the host's silent path, as in script runs.
    if (!sessions.has(key)) sessions.set(key, ctx.graphForScopes(optional ? ["DeviceManagementRBAC.Read.All"] : scopes));
    return (await sessions.get(key)!).request({ ...request, signal: ctx.signal, ...(optional ? { optionalScopes: scopes } : {}) });
  }, settings, { now, cached });
  ctx.signal?.throwIfAborted();
  const result = engine.buildAudit(evidence, settings, now, { target: target.trim(), action: action as Action });
  const rows = result.access[result.selectedTarget] ?? [];
  return {
    target: result.targets.find(entry => entry.id === result.selectedTarget)?.label ?? target,
    action,
    analyzedAt: new Date(now).toISOString(),
    snapshots,
    coverageGaps: result.coverageGaps,
    paths: rows.slice(0, 50),
    matchedPaths: rows.length,
    truncated: rows.length > 50,
  };
}
