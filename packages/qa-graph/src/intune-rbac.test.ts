import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIONS, PERMISSIONS, buildAudit, coversDevice } from "../../../agents/intune-rbac-auditor/access.mjs";
import { collectEvidence, SOURCES } from "../../../agents/intune-rbac-auditor/collect.mjs";
import { contosoRbacEvidence, contosoRbacEvidenceWithoutPim, observedAt, settings } from "../fixtures/intune-rbac-contoso.mjs";

test("Contoso server evidence resolves all five buckets and MAA app exclusions", () => {
  const report = buildAudit(contosoRbacEvidence(), settings, observedAt);
  const rows = report.access.srv ?? [];
  assert.deepEqual(new Set(rows.map(row => row.bucket)),
    new Set(["entra-bypass", "direct-intune", "scope-merge", "escalation", "non-human"]));
  assert.equal(rows.find(row => row.principal.id === "global-admin")?.assignmentMode, "group");
  assert.equal(rows.find(row => row.principal.id === "eligible")?.assignmentMode, "pimEligible");
  assert.equal(rows.find(row => row.principal.id === "helpdesk")?.activity.status, "active within window");
  assert.equal(rows.find(row => row.principal.id === "helpdesk")?.maaByAction.wipe, "approval required");
  assert.equal(rows.find(row => row.principal.id === "app-sp")?.maaByAction.wipe, "excluded app");
  assert.equal(rows.find(row => row.principal.id === "owner" && row.bucket === "escalation")?.blockedByMaa, true);
  assert.equal(rows.find(row => row.principal.id === "emergency")?.breakGlass, true);
  assert.equal(report.access.mde?.length, 0);
  assert(report.targets.some(target => target.id === "mde" && target.label.endsWith("(MDE only)")));
  assert(report.access["any-tier0"]?.some(row => row.principal.id === "helpdesk"));
  assert(!report.access["any-tier0"]?.some(row => row.principal.id === "merge"));
  assert(report.attackPaths.some(path => path.path.includes("Enterprise app approval exclusion")));
  assert.equal(report.hardeningPlan.at(-1)?.id, "maa-role");
  assert(report.hardeningPlan.filter(step => step.automatable).every(step => step.blueprint));
  const serverRole = report.hardeningPlan.find(step => step.id === "server-operations-role")?.blueprint as { allowedResourceActions: string[] };
  assert(Object.values(ACTIONS).every(action => !serverRole.allowedResourceActions.includes(action)));
});

test("scoped workstations, default tag, all-licensed scope and action-specific results", () => {
  const evidence = contosoRbacEvidence();
  const pc = buildAudit(evidence, settings, observedAt, { target: "pc-01", action: "wipe" });
  assert.equal(pc.selectedTarget, "pc");
  assert(pc.access.pc?.some(row => row.principal.id === "merge" && row.bucket === "direct-intune"));
  const deletion = buildAudit(evidence, settings, observedAt, { target: "srv", action: "delete" });
  assert(!deletion.access.srv?.some(row => row.bucket === "direct-intune" || row.bucket === "scope-merge"));
  const groups = new Map();
  const users = new Map([["licensed", { assignedLicenses: [{ skuId: "contoso-sku" }] }]]);
  const defaults = { scopeType: "allDevices", roleScopeTagIds: ["0"] };
  assert(coversDevice(defaults, {}, groups, users));
  assert(!coversDevice(defaults, { roleScopeTagIds: ["servers"] }, groups, users));
  assert(coversDevice({ scopeType: "allLicensedUsers" }, { userId: "licensed" }, groups, users));
  assert(!coversDevice({ scopeType: "allLicensedUsers" }, { userId: "unlicensed" }, groups, users));
  assert(!coversDevice({ scopeType: "resourceScope", resourceScopes: ["missing"] }, {}, groups, users));
});

test("expired, scoped and untrusted Entra assignments do not bypass Intune", () => {
  const evidence = contosoRbacEvidence();
  const report = buildAudit({
    ...evidence, maaPolicies: undefined,
    entraAssignments: [{ principalId: "emergency", directoryScopeId: "/administrativeUnits/contoso",
      roleDefinitionId: "62e90394-69f5-4237-9190-012177145e10" }],
    entraEligible: [{ principalId: "eligible", directoryScopeId: "/",
      roleDefinitionId: "3a2c62db-5318-420d-8d74-23affee5d9d5", scheduleInfo: { expiration: { endDateTime: "2026-12-01T00:00:00Z" } } }],
  }, {}, observedAt);
  assert(!report.access.srv?.some(row => row.bucket === "entra-bypass"));
  assert.equal(report.summary.maa, "Unknown");
  assert(report.coverageGaps.some(gap => gap.source === "Tier-0 classification"));
  assert.throws(() => buildAudit(evidence, settings, observedAt, { target: "missing", action: "wipe" }), /Device was not found/);
});

const allDevicesTarget = {
  "@odata.type": "#microsoft.graph.allDevicesAssignmentTarget",
  deviceAndAppManagementAssignmentFilterId: "00000000-0000-0000-0000-000000000000",
  deviceAndAppManagementAssignmentFilterType: "none",
};
const deploymentFilter = {
  deviceAndAppManagementAssignmentFilterId: "contoso-filter",
  deviceAndAppManagementAssignmentFilterType: "include",
};

test("a filtered deployment inclusion preserves a possible SYSTEM path", () => {
  const evidence = contosoRbacEvidence();
  const report = buildAudit({
    ...evidence,
    scripts: [{ runAsAccount: "system", assignments: [{ target: { ...allDevicesTarget, ...deploymentFilter } }] }],
  }, settings, observedAt);
  assert(report.access.srv?.some(row => row.principal.id === "helpdesk" && row.path.includes("System-level deployment")));
});

test("only an unfiltered deployment exclusion removes the SYSTEM path", () => {
  const evidence = contosoRbacEvidence();
  const exclusion = {
    "@odata.type": "#microsoft.graph.exclusionGroupAssignmentTarget",
    groupId: "contoso-deployment-exclusions",
  };
  assert(Array.isArray(evidence.groups));
  const groups = [...evidence.groups, { id: exclusion.groupId, members: [{ id: "srv", "@odata.type": "#microsoft.graph.device" }] }];
  for (const [target, expected] of [[{ ...exclusion, ...deploymentFilter }, true], [exclusion, false]] as const) {
    const report = buildAudit({
      ...evidence,
      groups,
      scripts: [{ runAsAccount: "system", assignments: [{ target: allDevicesTarget }, { target }] }],
    }, settings, observedAt);
    assert.equal(report.access.srv?.some(row => row.principal.id === "helpdesk" &&
      row.path.includes("System-level deployment")), expected);
  }
});

test("collector follows beta nextLink, bounds fan-out and keeps optional failures visible", async () => {
  const seen: string[] = [];
  let active = 0;
  let peak = 0;
  const evidence = await collectEvidence(async (request, _scopes, optional) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    seen.push(request.path);
    if (optional) throw new Error("403 missing consent");
    if (request.path === SOURCES.devices![0] && !request.query?.$skiptoken) {
      return { value: [{ id: "srv" }], "@odata.nextLink": `https://graph.microsoft.com/beta${request.path}?$skiptoken=contoso` };
    }
    if (request.path === SOURCES.devices![0]) return { value: [{ id: "pc" }] };
    if (request.path === SOURCES.roleAssignments![0]) return { value: [{
      id: "contoso-assignment", roleDefinition: null,
      members: Array.from({ length: 151 }, (_, index) => `contoso-${index}`),
    }] };
    if (request.path.endsWith("/contoso-assignment")) throw new Error("HTTP 404");
    if (/^\/groups\/[^/]+$/.test(request.path)) return { id: request.path.split("/").at(-1), isAssignableToRole: false };
    return { value: [] };
  }, {}, { now: observedAt });
  assert.equal((evidence.devices as unknown[]).length, 2);
  assert.equal(peak, 4);
  assert.equal((evidence.groups as unknown[]).length, 149);
  assert.equal(seen.filter(path => path.startsWith("/groups/") || path === SOURCES.groupEligibility![0]).length, 596);
  assert(!seen.includes("/groups"));
  assert(evidence.coverageGaps.some(gap => gap.source === "Intune role assignment contoso-assignment" && /404/.test(gap.reason)));
  assert(evidence.coverageGaps.some(gap => gap.source === "PIM eligibility"));
  assert(evidence.coverageGaps.some(gap => gap.reason === "Fan-out capped at 600 relationship reads"));
});

test("collector refuses nextLink that changes the endpoint or version", async () => {
  const evidence = await collectEvidence(async (request) => ({
    value: [],
    ...(request.path === SOURCES.devices![0]
      ? { "@odata.nextLink": "https://graph.microsoft.com/v1.0/deviceManagement/managedDevices?$skiptoken=contoso" } : {}),
  }));
  assert(evidence.coverageGaps.some(gap => gap.reason === "Unexpected beta paging URL"));
});

test("collector pages scope tag assignments, skips the default tag and expands target groups", async () => {
  const assignmentPath = "/deviceManagement/roleScopeTags/contoso-tag/assignments";
  const requests: string[] = [];
  const evidence = await collectEvidence(async ({ path, query }, scopes) => {
    requests.push(path);
    if (path === "/deviceManagement/roleScopeTags") {
      assert.equal(query?.$expand, undefined);
      return { value: [{ id: "0", assignments: [] }, { id: "contoso-tag", assignments: [] }] };
    }
    if (path === assignmentPath) {
      assert.deepEqual(scopes, ["DeviceManagementRBAC.Read.All"]);
      if (!query?.$skiptoken) {
        return {
          value: [],
          "@odata.nextLink": `https://graph.microsoft.com/beta${assignmentPath}?$skiptoken=contoso`,
        };
      }
      return { value: [{ id: "contoso-target_0", target: { groupId: "contoso-target" } }] };
    }
    if (path === "/groups/contoso-target") return { id: "contoso-target" };
    return { value: [] };
  });
  assert.deepEqual(requests.filter(path => path.endsWith("/assignments")), [assignmentPath, assignmentPath]);
  assert.deepEqual(requests.filter(path => path.startsWith("/groups/")), [
    "/groups/contoso-target",
    "/groups/contoso-target/transitiveMembers",
    "/groups/contoso-target/owners",
  ]);
  assert.deepEqual(evidence.scopeTags, [
    { id: "0", assignments: [] },
    { id: "contoso-tag", assignments: [{ id: "contoso-target_0", target: { groupId: "contoso-target" } }] },
  ]);
});

test("uses activated PIM evidence without double counting its live assignment", () => {
  const snapshot = contosoRbacEvidence();
  const active = {
    principalId: "eligible", directoryScopeId: "/",
    roleDefinitionId: "3a2c62db-5318-420d-8d74-23affee5d9d5",
  };
  const report = buildAudit({
    ...snapshot,
    entraAssignments: [active, {
      principalId: "owner", directoryScopeId: "/",
      roleDefinitionId: "7698a772-787b-4ac8-901f-60d6b08affd2",
    }],
    entraEligible: [],
    entraActive: [{ ...active, assignmentType: "Activated" }],
    maaPolicies: [{ policyType: "deviceWipe", policyPlatform: "windows10AndLater" }],
  }, settings, observedAt);
  const principalRows = report.access.srv?.filter(row => row.principal.id === "eligible");
  assert.deepEqual(principalRows?.map(row => row.assignmentMode), ["pimActive"]);
  assert.equal(principalRows?.[0]?.maaByAction.wipe, "approval required");
  assert.equal(principalRows?.[0]?.maaByAction.delete, "not covered");
  assert.equal(report.access.srv?.find(row => row.principal.id === "app-sp")?.maaByAction.wipe, "app exclusion unknown");
  assert(report.attackPaths.some(path => path.severity === "low" && path.path.includes("Entra device object deletion or disablement")));
});

test("collector reports unavailable PIM licensing separately from consent", async () => {
  const evidence = await collectEvidence(async (_request, _scopes, optional) => {
    if (optional) throw new Error("HTTP 400 AadPremiumLicenseRequired");
    return { value: [] };
  });
  assert(evidence.coverageGaps.some(gap => gap.source === "PIM eligibility" && /license/.test(gap.reason)));
});


test("Intune actions and audited hardening blueprints use resource operation IDs", () => {
  const valid = new Set(JSON.parse(readFileSync(new URL("../fixtures/intune-resource-operations.json", import.meta.url), "utf8")));
  const report = buildAudit(contosoRbacEvidence(), settings, observedAt);
  const blueprints = report.hardeningPlan.flatMap(step =>
    (step.blueprint as { allowedResourceActions?: string[] } | undefined)?.allowedResourceActions ?? []);
  assert(blueprints.length > 0);
  for (const action of [...Object.values(ACTIONS), ...Object.values(PERMISSIONS).flat(), ...blueprints]) {
    assert(valid.has(action), `Unknown Intune resource operation: ${action}`);
  }
});

test("unknown device tags preserve possible access and qualify tag-based classification", () => {
  const evidence = contosoRbacEvidence();
  assert(Array.isArray(evidence.devices));
  const report = buildAudit({
    ...evidence, devices: evidence.devices.map(device => device.id === "pc" ? { ...device, roleScopeTagIds: null } : device),
  }, { ...settings, serverScopeTagIds: ["0"] }, observedAt, { target: "pc", action: "wipe" });
  assert(coversDevice({ scopeType: "allDevices", roleScopeTagIds: ["0"] }, { roleScopeTagIds: null }, new Map(), new Map()));
  assert(report.access.pc?.some(row => row.principal.id === "merge" && row.bucket === "direct-intune"));
  assert(!report.access["any-server"]?.some(row => row.principal.id === "merge" && row.bucket === "direct-intune"));
  assert.match(report.coverageGaps.find(gap => gap.source === "Device scope tags")?.reason ?? "",
    /1 device.*unread scope tags.*upper bounds.*Server classification by scope tag/);
});

test("device tag reads use a separate cap and prioritize the exact target and servers", async () => {
  const devices = Array.from({ length: 1002 }, (_, index) => ({
    id: `contoso-${index}`, deviceName: `Contoso PC ${index}`, roleScopeTagIds: [],
    skuFamily: index === 1000 ? "Server" : "Enterprise",
  }));
  const reads: string[] = [];
  const evidence = await collectEvidence(async ({ path, query }) => {
    if (path === SOURCES.devices![0]) return { value: devices };
    if (path === SOURCES.win32Apps![0]) {
      assert.equal(query?.$filter, "isof('microsoft.graph.win32LobApp')");
    }
    if (path.startsWith("/deviceManagement/managedDevices/")) {
      const id = path.split("/").at(-1)!;
      reads.push(id);
      assert.equal(query?.$select, "id,roleScopeTagIds");
      return { id, roleScopeTagIds: ["contoso-tag"] };
    }
    return { value: [] };
  }, { targetDevice: "Contoso PC 1001" });
  assert.equal(reads.length, 1000);
  assert.deepEqual(reads.slice(0, 2), ["contoso-1001", "contoso-1000"]);
  const tagged = evidence.devices as Array<{ roleScopeTagIds: string[] | null }>;
  assert.deepEqual(tagged[1000]?.roleScopeTagIds, ["contoso-tag"]);
  assert.equal(tagged[999]?.roleScopeTagIds, null);
});

test("cloud-attach script permission grants a possible SYSTEM path on Configuration Manager devices", () => {
  const evidence = contosoRbacEvidence();
  assert(Array.isArray(evidence.devices));
  const report = buildAudit({
    ...evidence,
    devices: evidence.devices.map(device => device.id === "srv" ? { ...device, managementAgent: "configurationManagerClient" } : device),
    roleAssignments: [{
      id: "contoso-cloud-attach", members: ["helpdesk-operators"], scopeType: "allDevices",
      roleDefinition: { id: "contoso-cloud-attach-role", rolePermissions: [
        { resourceActions: [{ allowedResourceActions: [PERMISSIONS.cloudAttachScript] }] },
      ] },
    }],
  }, settings, observedAt);
  assert(report.access.srv?.some(row => row.principal.id === "helpdesk" && row.bucket === "escalation"));
  assert(!report.access["any-tier0"]?.some(row => row.principal.id === "helpdesk" && row.bucket === "escalation"));
});

test("Contoso Graph responses resolve role definitions and report unread scope tag evidence", async () => {
  const evidence = await contosoRbacEvidenceWithoutPim();
  const report = buildAudit(evidence, settings, observedAt);
  assert(report.access.srv?.some(row => row.principal.id === "helpdesk" && row.bucket === "direct-intune"));
  assert.match(report.coverageGaps.find(gap => gap.source === "Device scope tags")?.reason ?? "", /1 device has unread/);
  assert(!report.coverageGaps.some(gap => gap.source.startsWith("Intune role assignment")));
  assert((evidence.groups as { id: string }[]).some(group => group.id === "contoso-tag-targets"));
  assert.equal(report.coverageGaps.find(gap => gap.source === "Intune scope tag assignments workstations")?.reason,
    "Microsoft Graph returned HTTP 403");
});
