import { readFileSync } from "node:fs";

import { load as parseYaml } from "js-yaml";

import {
  AVAILABLE_SERVICES,
  scopesNotCoveredByServices,
  scopesRequiringService,
  servicesForScopes,
  type GraphOperation,
  type ServiceId,
} from "@openadminos/agent-sdk";

import type { AgentManifest } from "./load-agents.js";
import type { MsgraphClient } from "./msgraph-client.js";
import { parseProperties, primitiveKind } from "./properties.js";

export type Severity = "pass" | "warn" | "fail";

export interface CheckResult {
  name: string;
  severity: Severity;
  message: string;
  details?: string[];
}

export async function runAgentChecks(
  agent: AgentManifest,
  client: MsgraphClient,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];

  results.push(checkServicesCoverScopes(agent));
  results.push(...(await checkScopesAreKnown(agent, client)));
  const opResults = await checkOperationsExist(agent, client);
  results.push(...opResults.results);
  results.push(...(await checkScopeCoverage(agent, opResults.endpointDocs)));
  results.push(...(await checkSelectProperties(agent, opResults.endpointDocs, client)));
  results.push(...(await checkSampleBacking(agent, client)));
  results.push(checkAgentUsesLlm(agent));

  return results;
}

/**
 * Every declared scope must belong to a declared service, so the app can
 * name the service an agent needs and gate it when that service is not
 * connected.
 */
export function checkServicesCoverScopes(
  agent: Pick<AgentManifest, "scopes" | "services">,
): CheckResult {
  const suggestion = servicesForScopes(agent.scopes);
  const suggest = suggestion.length > 0 ? ` Scopes suggest: [${suggestion.join(", ")}].` : "";
  if (!agent.services) {
    return {
      name: "services-cover-scopes",
      severity: "fail",
      message: `descriptor.services is missing. Declare the services this agent needs.${suggest}`,
    };
  }
  if (agent.services.length === 0) {
    // Baseline sign-in scopes, such as User.Read, need no service.
    const needing = scopesRequiringService(agent.scopes);
    return needing.length === 0
      ? {
          name: "services-cover-scopes",
          severity: "pass",
          message: "The agent declares no Graph scopes beyond sign-in and needs no service.",
        }
      : {
          name: "services-cover-scopes",
          severity: "fail",
          message: `descriptor.services is empty, but the agent declares Graph scopes: ${needing.join(", ")}.${suggest}`,
          details: needing,
        };
  }
  const isAvailable = (service: string): service is ServiceId =>
    AVAILABLE_SERVICES.some((entry) => entry.id === service);
  const unknown = agent.services.filter((service) => !isAvailable(service));
  if (unknown.length > 0) {
    return {
      name: "services-cover-scopes",
      severity: "fail",
      message: `Unknown or planned service(s) in descriptor.services: ${unknown.join(", ")}.`,
      details: unknown,
    };
  }
  const uncovered = scopesNotCoveredByServices(agent.scopes, agent.services.filter(isAvailable));
  if (uncovered.length > 0) {
    return {
      name: "services-cover-scopes",
      severity: "fail",
      message: `Scope(s) not covered by [${agent.services.join(", ")}]: ${uncovered.join(", ")}.${suggest}`,
      details: uncovered,
    };
  }
  return {
    name: "services-cover-scopes",
    severity: "pass",
    message: `Every declared scope belongs to [${agent.services.join(", ")}].`,
  };
}

function checkAgentUsesLlm(agent: AgentManifest): CheckResult {
  type Skill = { format?: string; id?: string; settings?: { do?: Skill[] } };
  let parsed: { skills?: Skill[] };
  try {
    const raw = readFileSync(agent.manifestPath, "utf8");
    parsed = parseYaml(raw) as { skills?: Skill[] };
  } catch (error) {
    return {
      name: "uses-llm",
      severity: "warn",
      message: `Could not read manifest.yaml to verify LLM use: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
  let count = 0;
  const walk = (list: Skill[] | undefined): void => {
    if (!Array.isArray(list)) return;
    for (const skill of list) {
      if (skill?.format === "llm") count++;
      if (skill?.format === "map" && Array.isArray(skill?.settings?.do)) {
        walk(skill.settings.do);
      }
    }
  };
  walk(parsed?.skills);
  if (count === 0) {
    return {
      name: "uses-llm",
      severity: "fail",
      message:
        "Agent has no `llm` step. Every OpenAdminOS agent is LLM-augmented by contract — add at least one `format: llm` step.",
    };
  }
  return {
    name: "uses-llm",
    severity: "pass",
    message: `Agent invokes the LLM in ${count} step${count === 1 ? "" : "s"}.`,
  };
}

async function checkScopesAreKnown(
  agent: AgentManifest,
  client: MsgraphClient,
): Promise<CheckResult[]> {
  if (agent.scopes.length === 0) {
    return [
      {
        name: "scopes-declared",
        severity: "warn",
        message: "Agent declares no scopes.",
      },
    ];
  }

  const failures: string[] = [];
  for (const scope of agent.scopes) {
    if (WELL_KNOWN_GRAPH_SCOPES.has(scope)) continue;
    const known = await client.scopeIsKnown(scope);
    if (!known) {
      failures.push(scope);
    }
  }

  if (failures.length === 0) {
    return [
      {
        name: "scopes-known",
        severity: "pass",
        message: `All ${agent.scopes.length} scopes recognized by Graph.`,
      },
    ];
  }

  return [
    {
      name: "scopes-known",
      severity: "fail",
      message: `Scope(s) not known to Graph: ${failures.join(", ")}.`,
      details: failures,
    },
  ];
}

/**
 * Allow-list of Graph scopes that the merill/msgraph FTS index does
 * not surface from per-endpoint permission docs but are documented and
 * load-bearing for several agents. Adding to this list is a tool-gap
 * workaround, not an invitation to use scopes loosely — every entry
 * here should be linkable to Microsoft's official Graph permissions
 * reference.
 */
/**
 * Local endpoint metadata for valid Graph collection paths that the
 * merill/msgraph search index can miss or return without permission docs.
 * Keep these narrow: every entry must match an endpoint used by a bundled
 * agent and must include only scopes that satisfy that endpoint.
 */
const WELL_KNOWN_GRAPH_ENDPOINT_DOCS = new Map<string, EndpointDocLite>([
  // The Beta assign action is documented but absent from the bundled OpenAPI export.
  // https://learn.microsoft.com/graph/api/intune-rbac-rolescopetag-assign?view=graph-rest-beta
  ["POST /deviceManagement/roleScopeTags/{createdScopeTagId}/assign",
    endpointDoc("/deviceManagement/roleScopeTags/{createdScopeTagId}/assign", "POST", ["DeviceManagementRBAC.ReadWrite.All"])],
  [
    "GET /users",
    endpointDoc("/users", "GET", ["User.Read.All", "Directory.Read.All"]),
  ],
  [
    "PATCH /users/{id}",
    endpointDoc("/users/{id}", "PATCH", ["User.ReadWrite.All", "Directory.ReadWrite.All"]),
  ],
  ["GET /applications", endpointDoc("/applications", "GET", ["Application.Read.All"])],
  ["GET /servicePrincipals", endpointDoc("/servicePrincipals", "GET", ["Application.Read.All"])],
  ["GET /groups/{id}", endpointDoc("/groups/{id}", "GET", ["GroupMember.Read.All", "Group.Read.All"])],
  ["GET /auditLogs/signIns", endpointDoc("/auditLogs/signIns", "GET", ["AuditLog.Read.All"])],
  [
    "GET /auditLogs/directoryAudits",
    endpointDoc("/auditLogs/directoryAudits", "GET", ["AuditLog.Read.All"]),
  ],
  [
    "GET /identity/conditionalAccess/policies",
    endpointDoc("/identity/conditionalAccess/policies", "GET", ["Policy.Read.All"]),
  ],
  [
    "GET /identityProtection/riskyUsers",
    endpointDoc("/identityProtection/riskyUsers", "GET", [
      "IdentityRiskyUser.Read.All",
    ]),
  ],
  [
    "GET /security/secureScoreControlProfiles",
    endpointDoc("/security/secureScoreControlProfiles", "GET", [
      "SecurityEvents.Read.All",
    ]),
  ],
  [
    "GET /security/secureScores",
    endpointDoc("/security/secureScores", "GET", ["SecurityEvents.Read.All"]),
  ],
  [
    "GET /deviceManagement/managedDevices/{id}",
    endpointDoc("/deviceManagement/managedDevices/{id}", "GET", ["DeviceManagementManagedDevices.Read.All"]),
  ],
  [
    "GET /deviceManagement/roleAssignments/{id}",
    endpointDoc("/deviceManagement/roleAssignments/{id}", "GET", ["DeviceManagementRBAC.Read.All"]),
  ],
  [
    "GET /deviceManagement/roleScopeTags/{id}/assignments",
    endpointDoc("/deviceManagement/roleScopeTags/{id}/assignments", "GET", ["DeviceManagementRBAC.Read.All"]),
  ],
  ["GET /devices", endpointDoc("/devices", "GET", ["Device.Read.All"])],
]);

const WELL_KNOWN_GRAPH_SCOPES = new Set<string>([
  "User.Read.All",
  "User.ReadWrite.All",
  "Directory.Read.All",
  "Directory.ReadWrite.All",
  "AuditLog.Read.All",
  "Policy.Read.All",
  "SecurityEvents.Read.All",
  "IdentityRiskyUser.Read.All",
  "Application.Read.All",
  "Application.ReadWrite.All",
  "Device.Read.All",
  "DeviceManagementManagedDevices.Read.All",
  "DeviceManagementManagedDevices.PrivilegedOperations.All",
  "DeviceManagementConfiguration.Read.All",
]);

interface OperationCheckResult {
  results: CheckResult[];
  endpointDocs: Map<string, EndpointDocLite | undefined>;
}

export interface EndpointDocLite {
  path: string;
  method: string;
  permissions?: {
    application?: string[];
    delegatedWork?: string[];
    delegatedPersonal?: string[];
  };
}

function endpointDoc(
  path: string,
  method: string,
  delegatedWork: string[],
): EndpointDocLite {
  return {
    path,
    method,
    permissions: {
      delegatedWork,
      application: delegatedWork,
    },
  };
}

async function checkOperationsExist(
  agent: AgentManifest,
  client: MsgraphClient,
): Promise<OperationCheckResult> {
  if (agent.graphOperations.length === 0) {
    // Evidence-only team workflows deliberately do not reread the tenant. This
    // exception is structural: read mode, no connectors, only LLM/transforms,
    // and an explicit reference to the host's bounded evidence input.
    let evidenceOnly = false;
    try {
      const raw = readFileSync(agent.manifestPath,"utf8");
      const manifest = parseYaml(raw) as {skills?:{format?:string}[];descriptor?:{mode?:string};connectors?:unknown;definition?:{connectors?:unknown}};
      evidenceOnly = agent.mode === "read" && agent.scopes.length === 0 && manifest.descriptor?.mode === "read" && !manifest.connectors && !manifest.definition?.connectors && Boolean(manifest.skills?.length) && manifest.skills!.every(s=>s.format === "llm" || s.format === "transform") && raw.includes("task.evidenceJson");
    } catch { /* Schema and manifest checks explain malformed inputs. */ }
    if (evidenceOnly) return {results:[{name:"operations-declared",severity:"pass",message:"Read-only evidence workflow consumes host task evidence without Graph calls."}],endpointDocs:new Map()};
    return {
      results: [
        {
          name: "operations-declared",
          severity: "fail",
          message: "Agent declares no graphOperations. Every agent must declare at least one.",
        },
      ],
      endpointDocs: new Map(),
    };
  }

  const results: CheckResult[] = [];
  const endpointDocs = new Map<string, EndpointDocLite | undefined>();

  for (const op of agent.graphOperations) {
    const key = `${op.method} ${op.path}`;
    const knownDoc = WELL_KNOWN_GRAPH_ENDPOINT_DOCS.get(key);
    if (knownDoc) {
      endpointDocs.set(key, knownDoc);
      results.push({
        name: "operation-exists",
        severity: "pass",
        message: `${key} resolved (bundled Graph QA metadata).`,
      });
      continue;
    }
    const resolved = await client.resolveOperation(op.path, op.method);
    if (!resolved.doc && !resolved.openapi) {
      results.push({
        name: "operation-exists",
        severity: "fail",
        message: `${key} not found in Graph OpenAPI index.`,
      });
      endpointDocs.set(key, undefined);
      continue;
    }

    if (resolved.doc) {
      endpointDocs.set(key, {
        path: resolved.doc.path,
        method: resolved.doc.method,
        ...(resolved.doc.permissions ? { permissions: resolved.doc.permissions } : {}),
      });
      results.push({
        name: "operation-exists",
        severity: "pass",
        message: `${key} resolved (documented endpoint).`,
      });
    } else {
      endpointDocs.set(key, undefined);
      results.push({
        name: "operation-exists",
        severity: "warn",
        message: `${key} exists in OpenAPI but has no detailed permissions doc.`,
      });
    }
  }

  return { results, endpointDocs };
}

async function checkScopeCoverage(
  agent: AgentManifest,
  endpointDocs: Map<string, EndpointDocLite | undefined>,
): Promise<CheckResult[]> {
  const requiredCandidates: { op: string; scopes: string[]; optionalScopes?: string[] }[] = [];
  for (const op of agent.graphOperations) {
    const key = `${op.method} ${op.path}`;
    const doc = endpointDocs.get(key);
    if (!doc?.permissions) continue;
    const scopes = new Set([
      ...(doc.permissions.application ?? []),
      ...(doc.permissions.delegatedWork ?? []),
    ]);
    // The msgraph index lists only the least privileged permission here.
    // Microsoft also accepts GroupMember.Read.All for both kinds of callers.
    // https://learn.microsoft.com/graph/api/group-list-members?view=graph-rest-beta#permissions
    // https://learn.microsoft.com/graph/api/group-list-transitivemembers?view=graph-rest-beta#permissions
    if (scopes.has("GroupMember.ReadBasic.All") &&
        (key === "GET /groups/{id}/members" || key === "GET /groups/{id}/transitiveMembers")) {
      scopes.add("GroupMember.Read.All");
    }
    if (scopes.size > 0) {
      requiredCandidates.push({ op: key, scopes: [...scopes], ...(op.optionalScopes ? { optionalScopes: op.optionalScopes } : {}) });
    }
  }

  if (requiredCandidates.length === 0) {
    return [
      {
        name: "scope-coverage",
        severity: "warn",
        message: "No documented permissions to cross-check declared scopes.",
      },
    ];
  }

  const declared = new Set(agent.scopes);
  const missing: string[] = [];

  for (const { op, scopes, optionalScopes } of requiredCandidates) {
    const intersects = scopes.some((scope) => optionalScopes ? optionalScopes.includes(scope) : declared.has(scope));
    if (!intersects) {
      missing.push(`${op} requires one of [${scopes.join(", ")}], none declared.`);
    }
  }

  if (missing.length === 0) {
    return [
      {
        name: "scope-coverage",
        severity: "pass",
        message: "Every operation has at least one accepted scope in the manifest.",
      },
    ];
  }

  return [
    {
      name: "scope-coverage",
      severity: "fail",
      message: `Operation(s) missing a declared scope.`,
      details: missing,
    },
  ];
}

async function checkSelectProperties(
  agent: AgentManifest,
  endpointDocs: Map<string, EndpointDocLite | undefined>,
  client: MsgraphClient,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];

  for (const op of agent.graphOperations) {
    if (!op.select || op.select.length === 0) continue;
    const resourceName = inferResourceName(op);
    if (!resourceName) {
      results.push({
        name: "select-properties",
        severity: "warn",
        message: `Cannot infer resource type for ${op.method} ${op.path}; skipped select check.`,
      });
      continue;
    }

    const resource = await client.findResource(resourceName);
    if (!resource) {
      const knownProperties = SELECT_PROPERTY_OVERRIDES.get(resourceName);
      if (knownProperties) {
        const missing = op.select.filter((field) => !knownProperties.has(field));
        if (missing.length > 0) {
          results.push({
            name: "select-properties",
            severity: "fail",
            message: `select fields not on ${resourceName}: ${missing.join(", ")} (${op.method} ${op.path}).`,
            details: missing,
          });
        } else {
          results.push({
            name: "select-properties",
            severity: "pass",
            message: `All ${op.select.length} select fields exist on ${resourceName}.`,
          });
        }
        continue;
      }
      results.push({
        name: "select-properties",
        severity: "warn",
        message: `Resource type "${resourceName}" not found; skipped select check for ${op.path}.`,
      });
      continue;
    }

    const props = new Map(
      parseProperties(resource.properties).map((property) => [property.name, property]),
    );
    const missing = op.select.filter((field) => !props.has(field));
    if (missing.length > 0) {
      results.push({
        name: "select-properties",
        severity: "fail",
        message: `select fields not on ${resourceName}: ${missing.join(", ")} (${op.method} ${op.path}).`,
        details: missing,
      });
    } else {
      results.push({
        name: "select-properties",
        severity: "pass",
        message: `All ${op.select.length} select fields exist on ${resourceName}.`,
      });
    }
  }

  return results;
}

async function checkSampleBacking(
  agent: AgentManifest,
  client: MsgraphClient,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const op of agent.graphOperations) {
    if (op.method !== "GET") continue;
    const knownSample = SAMPLE_BACKING_OVERRIDES.get(op.path);
    if (knownSample) {
      results.push({
        name: "sample-backing",
        severity: "pass",
        message: `Sample backing found: ${knownSample}.`,
      });
      continue;
    }
    const sample = await client.sampleForPath(op.path);
    if (sample) {
      results.push({
        name: "sample-backing",
        severity: "pass",
        message: `Sample backing found: ${sample.file}.`,
      });
    } else {
      results.push({
        name: "sample-backing",
        severity: "warn",
        message: `No curated sample for ${op.method} ${op.path}.`,
      });
    }
  }
  return results;
}

const SAMPLE_BACKING_OVERRIDES = new Map<string, string>([
  ["/auditLogs/directoryAudits", "entra/list-directory-audit-events.yaml"],
  ["/auditLogs/signIns", "entra/list-sign-in-failures.yaml"],
  ["/devices", "entra/list-devices.yaml"],
  ["/identityProtection/riskyUsers", "entra/list-risky-users.yaml"],
  ["/security/secureScoreControlProfiles", "security/list-secure-score-control-profiles.yaml"],
]);

function inferResourceName(op: GraphOperation): string | undefined {
  if (op.method !== "GET") return undefined;
  const override = SELECT_RESOURCE_OVERRIDES.get(op.path);
  if (override) return override;
  // Match the last path segment that names a top-level collection.
  // e.g. /deviceManagement/managedDevices -> managedDevice
  const segments = op.path
    .split("/")
    .filter((segment) => segment.length > 0 && !segment.startsWith("{") && !segment.endsWith(")"));
  const last = segments[segments.length - 1];
  if (!last) return undefined;
  if (last.endsWith("ies")) return `${last.slice(0, -3)}y`;
  if (last.endsWith("s")) return last.slice(0, -1);
  return last;
}

const SELECT_RESOURCE_OVERRIDES = new Map<string, string>([
  ["/auditLogs/signIns", "signIn"],
  ["/devices", "device"],
  ["/identity/conditionalAccess/policies", "conditionalAccessPolicy"],
  ["/reports/authenticationMethods/userRegistrationDetails", "userRegistrationDetails"],
  ["/users", "user"],
]);

const SELECT_PROPERTY_OVERRIDES = new Map<string, Set<string>>([
  [
    "device",
    new Set([
      "accountEnabled",
      "approximateLastSignInDateTime",
      "deviceId",
      "displayName",
      "id",
      "isManaged",
      "operatingSystem",
      "trustType",
    ]),
  ],
  [
    "user",
    new Set([
      "accountEnabled",
      "assignedLicenses",
      "createdDateTime",
      "displayName",
      "externalUserState",
      "externalUserStateChangeDateTime",
      "id",
      "mail",
      "signInActivity",
      "usageLocation",
      "userPrincipalName",
      "userType",
    ]),
  ],
]);

export interface FixtureField {
  name: string;
  primitiveKind: string;
}

export interface FixtureSpec {
  resourceName: string;
  fixtureName: string;
  fields: FixtureField[];
}

export async function checkFixtureAgainstResource(
  fixture: FixtureSpec,
  client: MsgraphClient,
): Promise<CheckResult[]> {
  const resource = await client.findResource(fixture.resourceName);
  if (!resource) {
    return [
      {
        name: "fixture-resource",
        severity: "fail",
        message: `Resource "${fixture.resourceName}" not found in Graph schema index.`,
      },
    ];
  }

  const graphProperties = new Map(
    parseProperties(resource.properties).map((property) => [property.name, property]),
  );

  const missing: string[] = [];
  const typeMismatches: string[] = [];

  for (const field of fixture.fields) {
    const graphProp = graphProperties.get(field.name);
    if (!graphProp) {
      missing.push(field.name);
      continue;
    }
    const expected = field.primitiveKind;
    const actual = primitiveKind(graphProp.type);
    if (expected !== "complex" && actual !== "complex" && expected !== actual) {
      typeMismatches.push(`${field.name}: fixture ${expected} vs Graph ${actual}`);
    }
  }

  const results: CheckResult[] = [];

  if (missing.length === 0) {
    results.push({
      name: "fixture-fields",
      severity: "pass",
      message: `All ${fixture.fields.length} ${fixture.fixtureName} fields exist on ${fixture.resourceName}.`,
    });
  } else {
    results.push({
      name: "fixture-fields",
      severity: "fail",
      message: `${fixture.fixtureName} fields not on ${fixture.resourceName}: ${missing.join(", ")}.`,
      details: missing,
    });
  }

  if (typeMismatches.length > 0) {
    results.push({
      name: "fixture-types",
      severity: "fail",
      message: `${fixture.fixtureName} type mismatches against ${fixture.resourceName}.`,
      details: typeMismatches,
    });
  } else {
    results.push({
      name: "fixture-types",
      severity: "pass",
      message: `${fixture.fixtureName} primitive kinds align with ${fixture.resourceName}.`,
    });
  }

  return results;
}
