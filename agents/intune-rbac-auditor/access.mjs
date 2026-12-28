const remote = (action) => `Microsoft.Intune_RemoteTasks_${action}`;
const operations = (category, actions) => actions.map((action) => `Microsoft.Intune_${category}_${action}`);

export const ACTIONS = {
  wipe: remote("Wipe"),
  retire: remote("Retire"),
  delete: "Microsoft.Intune_ManagedDevices_Delete",
  freshStart: remote("CleanPC"),
};

export const PERMISSIONS = {
  ...ACTIONS,
  remediation: remote("OnDemandProactiveRemediation"),
  cloudAttachScript: "Microsoft.Intune_CloudAttach_ScriptActions",
  maaApproval: "Microsoft.Intune_MultiAdminApproval_ApprovalForMultiAdminApproval",
  scripts: operations("DeviceConfigurations", ["Create", "Update", "Delete", "Assign"]),
  apps: operations("MobileApps", ["Create", "Update", "Delete", "Assign"]),
  roles: operations("Roles", ["Create", "Update", "Delete", "Assign"]),
  serverOperations: [
    ...operations("ManagedDevices", ["Read", "Update", "ViewReports"]),
    ...operations("Organization", ["Read"]),
    ...["SyncDevice", "RebootNow", "DeviceLogs", "RotateBitLockerKeys",
      "RotateLocalAdminPassword", "WindowsDefender"].map(remote),
  ],
};

export const APP_PERMISSIONS = {
  "DeviceManagementManagedDevices.PrivilegedOperations.All": ["wipe", "retire", "freshStart"],
  "DeviceManagementManagedDevices.ReadWrite.All": ["delete"],
  "DeviceManagementScripts.ReadWrite.All": ["system"],
  "DeviceManagementConfiguration.ReadWrite.All": ["system"],
  "DeviceManagementApps.ReadWrite.All": ["system"],
  "DeviceManagementRBAC.ReadWrite.All": ["roles"],
};

export const ROLE_IDS = {
  "62e90394-69f5-4237-9190-012177145e10": "Global Administrator",
  "3a2c62db-5318-420d-8d74-23affee5d9d5": "Intune Administrator",
  "e8611ab8-c189-46e8-94e1-60213ab1f814": "Privileged Role Administrator",
  "fdd7a751-b60b-444a-984c-02652fe8fa1c": "Groups Administrator",
  "9b895d92-2cd3-44c7-9d02-a6ac2d5ea5c3": "Application Administrator",
  "158c047a-c907-4556-b7ef-446551a6b5f7": "Cloud Application Administrator",
  "7698a772-787b-4ac8-901f-60d6b08affd2": "Cloud Device Administrator",
};
const bypass = ["Global Administrator", "Intune Administrator"];
const appAdmins = ["Application Administrator", "Cloud Application Administrator"];
const directActions = Object.keys(ACTIONS);
const defaultActions = ["wipe", "retire", "delete"];
const category = (value) => value.slice(0, value.lastIndexOf("_")).toLowerCase();
const array = (value) => Array.isArray(value) ? value : [];
const strings = (value) => Array.isArray(value) ? value : String(value ?? "").split(/[,\n]+/).map(x => x.trim()).filter(Boolean);
const typeOf = (record) => record?.["@odata.type"]?.split(".").at(-1) ?? (record?.appId ? "servicePrincipal" : "user");
const unique = (values) => [...new Set(values.filter(Boolean))];
// Graph can return the same GUID in different cases across resources.
// Non-GUID identifiers (including opaque assignment IDs) are case-sensitive.
const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export const canonicalId = id => typeof id === "string" && guid.test(id) ? id.toLowerCase() : id;
export const usableJoinId = id => typeof id === "string" && /^[a-z0-9-]+$/i.test(id) && id !== "00000000-0000-0000-0000-000000000000";
// buildAudit also accepts evidence directly, outside the Graph collector.
function indexById(rows) {
  const index = new Map(array(rows).map(row => [canonicalId(row.id), row]));
  return { get: id => index.get(canonicalId(id)) };
}
const principal = (object) => ({
  id: object.id, displayName: object.displayName ?? object.userPrincipalName ?? object.id,
  ...(object.userPrincipalName ? { upn: object.userPrincipalName } : {}),
  ...(object.appId ? { appId: object.appId } : {}),
  type: typeOf(object),
});

export function normalizeSettings(input = {}) {
  const activityWindowDays = Number(input.activityWindowDays ?? 30);
  return {
    activityWindowDays: Number.isInteger(activityWindowDays) && activityWindowDays > 0
      ? Math.min(activityWindowDays, 90) : 30,
    serverGroupIds: strings(input.serverGroupIds).map(canonicalId),
    serverScopeTagIds: strings(input.serverScopeTagIds).map(canonicalId),
    serverNamePattern: String(input.serverNamePattern ?? ""),
    tier0GroupIds: strings(input.tier0GroupIds).map(canonicalId),
    tier0NamePattern: String(input.tier0NamePattern ?? ""),
    breakGlass: strings(input.breakGlass).map(value => value.toLowerCase()),
    targetDevice: String(input.targetDevice ?? "").trim(),
  };
}

// A glob matcher avoids running arbitrary regular expressions in the Chat host.
function matchesPattern(value, pattern) {
  if (!pattern) return false;
  const name = value.toLowerCase();
  const glob = pattern.toLowerCase();
  let index = 0;
  let token = 0;
  let star = -1;
  let retry = 0;
  while (index < name.length) {
    if (glob[token] === "?" || (glob[token] !== "*" && glob[token] === name[index])) {
      index++;
      token++;
    } else if (glob[token] === "*") {
      star = token++;
      retry = index;
    } else if (star >= 0) {
      token = star + 1;
      index = ++retry;
    } else return false;
  }
  return /^\**$/.test(glob.slice(token));
}

function scopeTags(record) {
  if (record.roleScopeTagIds === null) return [];
  return array(record.roleScopeTagIds).length ? record.roleScopeTagIds : ["0"];
}

export function classifyDevices(devices, groups, settings, scopeGaps) {
  return devices.map(device => {
    const name = device.deviceName ?? device.id;
    const inGroup = (ids) => ids.some(id => memberInScope(device, groups.get(id), scopeGaps, true));
    const tier0 = inGroup(settings.tier0GroupIds) || matchesPattern(name, settings.tier0NamePattern);
    return {
      ...device, name, tier0,
      server: tier0 || /server/i.test([device.operatingSystem, device.osVersion, device.skuFamily].join(" ")) ||
        inGroup(settings.serverGroupIds) || scopeTags(device).some(tag => settings.serverScopeTagIds.includes(tag)) ||
        matchesPattern(name, settings.serverNamePattern),
      mdeOnly: /^(msSense|mde|microsoftDefenderForEndpoint)$/i.test(device.managementAgent ?? ""),
    };
  });
}

// Missing join keys cannot establish that a previous access path disappeared.
// Check the fields required by the actual scope, keeping other paths usable.
function memberInScope(device, group, scopeGaps, deviceOnly = false) {
  if (!Array.isArray(group?.members)) {
    scopeGaps?.add("A target group's membership is unavailable");
    return false;
  }
  return group.members.some(member => {
    if (!member["@odata.type"]) scopeGaps?.add("A target group member has no directory object type");
    const type = typeOf(member);
    if (type === "device") {
      const identifiable = usableJoinId(device.azureADDeviceId) && usableJoinId(member.deviceId);
      if (!identifiable) scopeGaps?.add("Intune or the target group omitted an Entra device ID");
      return (usableJoinId(member.id) && canonicalId(member.id) === canonicalId(device.id)) ||
        (identifiable && canonicalId(member.deviceId) === canonicalId(device.azureADDeviceId));
    }
    if (deviceOnly || type !== "user") return false;
    if (!usableJoinId(device.userId)) {
      scopeGaps?.add("A device has no user ID for its target group");
      return false;
    }
    return canonicalId(member.id) === canonicalId(device.userId);
  });
}

function licensedUserInScope(device, users, scopeGaps) {
  const licenses = usableJoinId(device.userId) ? users.get(canonicalId(device.userId))?.assignedLicenses : undefined;
  if (!Array.isArray(licenses)) {
    scopeGaps?.add("The device user or their assigned licenses are unavailable");
    return false;
  }
  return licenses.length > 0;
}

export function coversDevice(assignment, device, groups, users, scopeGaps) {
  const tags = array(assignment.roleScopeTagIds);
  if (tags.length && device.roleScopeTagIds !== null && !tags.some(tag => scopeTags(device).includes(tag))) return false;
  if (["allDevices", "allDevicesAndLicensedUsers"].includes(assignment.scopeType)) return true;
  if (assignment.scopeType === "allLicensedUsers") return licensedUserInScope(device, users, scopeGaps);
  return array(assignment.resourceScopes).some(id => memberInScope(device, groups.get(canonicalId(id)), scopeGaps));
}

export function permissionsFor(role) {
  const values = [...array(role?.permissions), ...array(role?.rolePermissions)];
  const entries = values.filter(Boolean).flatMap(permission => typeof permission === "string"
    ? [{ allowedResourceActions: [permission] }]
    : [permission, ...array(permission.resourceActions).filter(Boolean)]);
  const actions = field => entries.flatMap(entry => array(entry[field])).filter(value => typeof value === "string").map(value => value.toLowerCase());
  const denied = new Set(actions("notAllowedResourceActions"));
  return unique(actions("allowedResourceActions"))
    .filter(value => !denied.has(value));
}

const policyTypes = { wipe: "deviceWipe", retire: "deviceRetire", delete: "deviceDelete", freshStart: "deviceCleanPC" };
// Graph beta enums plus the deviceAction and deviceCleanPC forms used by Intune.
const approvalTypes = new Set([...Object.values(policyTypes), "deviceAction", "deviceDeprovision",
  "app", "script", "role", "tenantConfiguration"]);
const approvalPlatforms = new Set(["notApplicable", "androidDeviceAdministrator", "androidEnterprise",
  "iOSiPadOS", "macOS", "windows10AndLater", "windows81AndLater", "windows10X"]);
const exclusionFields = ["excludedAppIds", "excludedEnterpriseAppIds", "excludedServicePrincipalIds"];

// A policy set describes one complete restriction. Never construct it from
// two partial responses, or guess which of two conflicting copies applies.
export function approvalScope(policy) {
  const scope = policy?.policySet ?? policy;
  if (!approvalTypes.has(scope?.policyType) || !approvalPlatforms.has(scope.policyPlatform)) return;
  if (scope !== policy && (Object.hasOwn(policy, "policyType") || Object.hasOwn(policy, "policyPlatform")) &&
      (policy.policyType !== scope.policyType || policy.policyPlatform !== scope.policyPlatform)) return;
  return scope;
}

export function hasCompleteExclusions(policy) {
  if (!policy) return false;
  const fields = exclusionFields.filter(key => Object.hasOwn(policy, key));
  return fields.length > 0 && fields.every(key => Array.isArray(policy[key]) && policy[key].every(usableJoinId) &&
    !policy[key + "@odata.nextLink"]);
}

export function excludedApps(policy) {
  return unique(exclusionFields.flatMap(key => array(policy?.[key])).filter(usableJoinId).map(canonicalId));
}

function maaFor(policies, device, action, app) {
  if (!Array.isArray(policies)) return "unknown";
  let outcome = "not covered";
  for (const policy of policies) {
    const scope = approvalScope(policy);
    if (!scope) return "unknown";
    if (scope.policyType !== policyTypes[action] && scope.policyType !== "deviceAction") continue;
    const platform = scope.policyPlatform;
    if (platform !== "notApplicable") {
      const os = device.operatingSystem;
      if (typeof os !== "string" || !/windows|android|mac|ios|ipados|linux|chrome/i.test(os)) return "unknown";
      if (!((platform.startsWith("windows") && /windows/i.test(os)) ||
            (platform.startsWith("android") && /android/i.test(os)) ||
            (platform === "macOS" && /mac/i.test(os)) ||
            (platform === "iOSiPadOS" && /ios|ipados/i.test(os)))) continue;
    }
    if (app) {
      if (!hasCompleteExclusions(policy)) return "app exclusion unknown";
      const ids = excludedApps(policy);
      if (ids.includes(canonicalId(app.id)) || ids.includes(canonicalId(app.appId))) {
        if (outcome === "not covered") outcome = "excluded app";
        continue;
      }
      if (ids.length && !usableJoinId(app.appId)) return "app exclusion unknown";
    }
    outcome = "approval required";
  }
  return outcome;
}

function activityFor(person, evidence, start, end) {
  const byId = evidence.get(person.id);
  const byName = evidence.get(person.upn?.toLowerCase());
  const last = (byName?.time ?? -Infinity) > (byId?.time ?? -Infinity) ? byName : byId;
  if (!last) return { status: "unknown", source: "No activity evidence" };
  return {
    status: last.time >= start && last.time <= end ? "active within window" : "dormant",
    source: last.source,
  };
}

function activityEvidence(input) {
  const evidence = new Map();
  const add = (id, iso, source) => {
    const time = Date.parse(iso);
    if (id && Number.isFinite(time) && time > (evidence.get(id)?.time ?? -Infinity)) evidence.set(id, { time, source });
  };
  for (const user of array(input.users)) add(user.id, user.signInActivity?.lastSignInDateTime, "Entra sign-in");
  for (const event of array(input.auditEvents)) {
    add(event.actor?.userId, event.activityDateTime, "Intune audit");
    add(event.actor?.userPrincipalName?.toLowerCase(), event.activityDateTime, "Intune audit");
  }
  for (const event of array(input.directoryAudits)) {
    if (event.result !== "success" || !/PIM activation|Add member to role completed \(PIM activation\)/i.test(event.activityDisplayName ?? "")) continue;
    for (const target of array(event.targetResources).filter(record => record.type === "User")) {
      add(target.id, event.activityDateTime, "PIM activation audit");
    }
  }
  return evidence;
}

export function hardeningPlan(settings, policies) {
  const step = (id, title, detail, blueprint) => ({ id, title, detail, automatable: Boolean(blueprint), ...(blueprint ? { blueprint } : {}) });
  const policyStep = (kind, title, detail) => step(`maa-${kind}`, title, detail,
    { kind: "operationApprovalPolicy", policyType: kind, requires: ["approverGroupIds", "policyPlatform"] });
  return [
    step("server-operations-role", "Server Operations (No Wipe)", "Use a dedicated role for routine server operations.",
      { kind: "customRole", displayName: "Server Operations (No Wipe)", allowedResourceActions: PERMISSIONS.serverOperations }),
    step("workstation-helpdesk-role", "Helpdesk - Workstations Only", "Limit helpdesk assignments to an explicit workstation device group and scope tag.",
      { kind: "scopedCustomRole", displayName: "Helpdesk - Workstations Only",
        allowedResourceActions: [...Object.values(ACTIONS), PERMISSIONS.remediation], scopeType: "resourceScope",
        requires: ["memberGroupIds", "workstationGroupId", "workstationScopeTagId"] }),
    step("servers-scope-tag", "Dedicated Servers scope tag", "Auto-assign the Servers tag to the server device group and review Default tag use on servers.",
      { kind: "scopeTag", displayName: "Servers", targetGroupIds: settings.serverGroupIds, requires: ["serverDeviceGroupId"] }),
    step("role-assignable-admin-groups", "Review Intune admin groups", "Use role-assignable groups where supported and review existing group ownership."),
    ...[["deviceAction", "Device actions"], ["script", "Scripts"]].filter(([kind]) =>
      !policies?.some(policy => (policy?.policySet?.policyType ?? policy?.policyType) === kind))
      .map(([kind, label]) => policyStep(kind, `Require approval for ${label.toLowerCase()}`, "Verify approvers and review enterprise app exclusions.")),
    step("maa-app-exclusions", "Review enterprise app exclusions", "Review each excluded app and its Intune permissions."),
    step("scoped-permissions", "Review Scoped permissions", "Run the Permissions Assessment Report before enabling the irreversible tenant setting."),
    step("unlicensed-admins", "Review Allow unlicensed admins", "Assess the effect of this tenant setting before changing it."),
    step("break-glass", "Preserve emergency access", "Review emergency access separately. Keep break-glass principals out of remediation."),
    step("maa-requests", "Review approval requests", "Review pending requests manually. Requests expire after three days and Microsoft sends no notifications."),
    ...(!policies?.some(policy => (policy?.policySet?.policyType ?? policy?.policyType) === "role")
      ? [policyStep("role", "Require approval for role changes last", "Verify approver RBAC first to avoid blocking further role administration.")]
      : []),
  ];
}

export function resolveTarget(devices, target) {
  if (target === "any-server") return devices.filter(device => device.server);
  if (target === "any-tier0") return devices.filter(device => device.tier0);
  if (target === "any-device") return devices;
  const value = target.toLowerCase();
  const ids = devices.filter(device => device.id.toLowerCase() === value);
  const matches = ids.length ? ids : devices.filter(device => device.name.toLowerCase() === value);
  if (matches.length > 1) throw new Error("More than one device has that name. Use the managed device ID.");
  if (!matches.length) throw new Error("Device was not found in the managed device evidence. Verify the name or ID and refresh the audit.");
  return matches;
}

export function hasEmergencyAccountName(displayName, upn) {
  return /break[ ._-]*glass|emergency/i.test(`${displayName ?? ""} ${upn ?? ""}`);
}

export function buildAudit(input, rawSettings = {}, now = Date.now(), { target, action, onGrant, onServers } = {}) {
  const settings = normalizeSettings(rawSettings);
  const groups = indexById(input.groups);
  const users = indexById(input.users);
  const definitions = indexById(input.roleDefinitions);
  const entraDefinitions = indexById(input.entraDefinitions);
  const scopeGaps = new Set();
  const devices = classifyDevices(array(input.devices), groups, settings, scopeGaps);
  // A workstation with no associated user does not affect a server-only check.
  const gapsFor = device => target === "any-server" && !device.server ? undefined : scopeGaps;
  onServers?.(devices.filter(device => device.server).map(device => ({
    id: device.id, mdeOnly: device.mdeOnly, scopeTagIds: scopeTags(device),
  })));
  const deployable = devices.filter(device => !device.mdeOnly);
  const evidence = activityEvidence(input);
  const activity = (person) => activityFor(person, evidence, now - settings.activityWindowDays * 86400000, now);
  const coverageGaps = [...array(input.coverageGaps)];
  let unresolvedAccount = false;
  const unreadTags = devices.filter(device => device.roleScopeTagIds === null).length;
  if (unreadTags) {
    coverageGaps.push({
      source: "Device scope tags",
      reason: `${unreadTags} ${unreadTags === 1 ? "device has" : "devices have"} unread scope tags. Tag-scoped results for these devices are upper bounds` +
        (settings.serverScopeTagIds.length ? ". Server classification by scope tag could not be evaluated for these devices" : ""),
      recovery: "Verify device scope tags in Intune. To prioritize a specific device, select it and rerun the audit.",
    });
  }
  const named = (id) => groups.get(id)?.displayName ?? users.get(id)?.displayName ?? id;
  const rows = new Map();
  const accessByTargets = new WeakMap();
  const admins = new Map();
  const assignmentByUser = new Map();
  const protectedIds = new Set(settings.breakGlass);
  const isProtected = person => protectedIds.has(person.id.toLowerCase()) ||
    protectedIds.has(person.upn?.toLowerCase());
  const resolvedPrincipal = (object) => principal({ ...users.get(object.id), ...object });
  function addAdmin(person, role, mode) {
    const entry = admins.get(person.id) ?? { principal: person, roles: [], assignmentModes: [], activity: activity(person) };
    entry.roles = unique([...entry.roles, role]);
    entry.assignmentModes = unique([...entry.assignmentModes, mode]);
    admins.set(person.id, entry);
  }
  function add(person, bucket, path, mode, actions, targets, sourceIds, app) {
    if (!targets.length || !actions.length || !person.id || users.get(person.id)?.accountEnabled === false) return;
    const key = JSON.stringify([person.id, bucket, path, mode]);
    const byGrant = accessByTargets.get(targets) ?? new Map();
    accessByTargets.set(targets, byGrant);
    const grantKey = JSON.stringify([actions, app?.id]);
    let grant = byGrant.get(grantKey);
    if (!grant) {
      grant = new Map(targets.map(device => [
        device.id, Object.fromEntries(actions.map(action => [action, maaFor(input.maaPolicies, device, action, app)])),
      ]));
      byGrant.set(grantKey, grant);
    }
    // The host can compare grants before label-based display grouping.
    // Avoid display names as identity and preserve each target and grant.
    if (onGrant && actions.includes("wipe")) {
      // An omitted user row can hide a disabled account. Keep the possible
      // path visible, but do not use it as proof of a later reduction.
      if (person.type === "user" && !users.get(person.id) && targets.some(device => device.server)) unresolvedAccount = true;
      for (const device of targets) if (device.server) onGrant({
        principalId: person.id, targetId: device.id, kind: bucket, assignmentMode: mode,
        approval: grant.get(device.id).wipe, sourceIds,
      });
    }
    const row = rows.get(key);
    if (row) {
      if (row.sharedGrant) {
        row.access = new Map(row.access);
        row.sharedGrant = false;
      }
      for (const [id, byAction] of grant) {
        row.access.set(id, { ...row.access.get(id), ...byAction });
      }
    } else {
      rows.set(key, { principal: person, bucket, path, assignmentMode: mode, activity: activity(person),
        severity: bucket === "scope-merge" ? "high" : "critical", access: grant, sharedGrant: true });
    }
  }
  function members(groupId) {
    const group = groups.get(groupId);
    return array(group?.members).filter(object => typeOf(object) === "user");
  }
  const assignmentPrincipals = (ids) => array(ids).flatMap(id =>
    [...members(id).map(object => [resolvedPrincipal(object), "group", [named(id)], id]),
      ...array(input.groupEligibility).filter(schedule => canonicalId(schedule.groupId) === canonicalId(id) && schedule.accessId === "member" &&
        currentSchedule(schedule, now))
        .map(schedule => [resolvedPrincipal({ id: schedule.principalId }), "pimEligible", [named(id), "Eligible group member"], id])]);
  const roleMembers = new Map();
  const activePim = array(input.entraActive).filter(row => currentSchedule(row, now) && row.assignmentType === "Activated");
  const assignmentKey = row => JSON.stringify([row.principalId, row.roleDefinitionId, row.directoryScopeId, row.appScopeId ?? null]);
  const activePimKeys = new Set(activePim.map(assignmentKey));
  const currentRoles = [
    ...array(input.entraAssignments).filter(row => !activePimKeys.has(assignmentKey(row))).map(row => ({ row, mode: "direct" })),
    ...activePim
      .map(row => ({ row, mode: "pimActive" })),
    ...array(input.entraEligible).filter(row => currentSchedule(row, now))
      .map(row => ({ row, mode: "pimEligible" })),
  ];
  for (const { row, mode } of currentRoles) {
    if (row.directoryScopeId !== "/" || row.appScopeId) continue;
    const definition = entraDefinitions.get(row.roleDefinitionId);
    const role = ROLE_IDS[canonicalId(definition?.templateId ?? row.roleDefinitionId)];
    if (!role || !row.principalId) continue;
    const group = groups.get(row.principalId);
    const object = row.principal ?? users.get(row.principalId) ?? array(input.apps).find(app => app.id === row.principalId);
    const people = group?.isAssignableToRole
      ? assignmentPrincipals([group.id])
      : (!group && object && typeOf(object) === "user" ? [[resolvedPrincipal(object), "direct", []]] : []);
    for (const [person, via, hops] of people) {
      const assignmentMode = via === "pimEligible" ? via : mode === "direct" ? via : mode;
      const path = [...hops, role];
      addAdmin(person, role, assignmentMode);
      const entries = roleMembers.get(role) ?? [];
      const sourceIds = [row.principalId, row.roleDefinitionId, row.id ?? assignmentKey(row)];
      entries.push({ person, path, mode: assignmentMode, sourceIds });
      roleMembers.set(role, entries);
      if (role === bypass[0] && activity(person).status === "unknown" &&
        hasEmergencyAccountName(person.displayName, person.upn)) protectedIds.add(person.id.toLowerCase());
      if (bypass.includes(role)) add(person, "entra-bypass", path, assignmentMode, directActions, deployable, sourceIds);
      if (role === "Privileged Role Administrator") add(person, "escalation", path, assignmentMode, directActions, deployable, sourceIds);
    }
  }

  for (const assignment of array(input.roleAssignments)) {
    const definitionId = assignment.roleDefinition?.id ?? assignment.roleDefinitionId;
    const role = assignment.roleDefinition ?? definitions.get(definitionId);
    if (!role || (!Array.isArray(role.rolePermissions) && !Array.isArray(role.permissions))) {
      coverageGaps.push({ source: `Intune role assignment ${assignment.id ?? "(missing ID)"}`, reason: "Role permissions missing", recovery: "Refresh Intune role definitions and assignments." });
      continue;
    }
    const roleName = role.displayName ?? definitionId;
    const permissions = permissionsFor(role);
    const targets = deployable.filter(device => coversDevice(assignment, device, groups, users, gapsFor(device)));
    const actions = directActions.filter(action => permissions.includes(ACTIONS[action].toLowerCase()));
    const canGrant = PERMISSIONS.roles.filter(value => /_(Update|Assign)$/.test(value))
      .some(value => permissions.includes(value.toLowerCase()));
    const canDeploy = deploymentTargets(permissions, targets, input, groups, users, gapsFor);
    for (const [person, mode, hops, groupId] of assignmentPrincipals(assignment.members)) {
      addAdmin(person, roleName, mode);
      const path = [...hops, roleName, assignment.displayName ?? assignment.id];
      const grants = assignmentByUser.get(person.id) ?? [];
      const sourceIds = [assignment.id, definitionId, groupId];
      grants.push({ person, mode, path, permissions, targets, actions, sourceIds });
      assignmentByUser.set(person.id, grants);
      add(person, "direct-intune", path, mode, actions, targets, sourceIds);
      if (canGrant) add(person, "escalation", [...path, "Intune role administration"], mode, directActions, targets, [...sourceIds, "admin"]);
      if (canDeploy.length) add(person, "escalation", [...path, "System-level deployment"], mode, directActions, canDeploy, [...sourceIds, "deploy"]);
    }
    if (actions.length || canGrant || canDeploy.length) {
      const exposureActions = canGrant || canDeploy.length ? directActions : actions;
      for (const id of unique([...array(assignment.members), ...array(assignment.resourceScopes)])) {
        const group = groups.get(id);
        if (group?.isAssignableToRole !== false) continue;
        const isAdminGroup = array(assignment.members).includes(id);
        // Scope-group controllers also need to hold the associated Intune assignment.
        const controllers = [
          ...array(group.owners).map(owner => ({ person: resolvedPrincipal(owner), path: ["Group owner"], mode: "direct" })),
          ...array(roleMembers.get("Groups Administrator")),
        ];
        for (const { person, path, mode, sourceIds } of controllers) {
          if (!isAdminGroup && !assignmentPrincipals(assignment.members).some(([member]) => member.id === person.id)) continue;
          const affected = isAdminGroup ? targets : deployable.filter(device =>
            coversDevice({ ...assignment, scopeType: "allDevices" }, device, groups, users));
          add(person, "escalation", [...path, named(id), roleName], mode, exposureActions, affected, [assignment.id, definitionId, id, ...(sourceIds ?? ["owner"])]);
        }
      }
    }
  }

  for (const grants of assignmentByUser.values()) {
    for (const source of grants) {
      for (const action of source.actions) {
        const current = new Set(grants.filter(grant => grant.mode !== "pimEligible" && grant.actions.includes(action))
          .flatMap(grant => grant.targets.map(device => device.id)));
        for (const destination of grants) {
          if (destination === source || !destination.permissions.some(permission => category(permission) === category(ACTIONS[action]))) continue;
          add(source.person, "scope-merge", [...source.path, "Possible unless Scoped permissions is on", ...destination.path],
            source.mode === "pimEligible" || destination.mode === "pimEligible" ? "pimEligible" : source.mode,
            [action], destination.targets.filter(device => !current.has(device.id) && !source.targets.includes(device)),
            [...source.sourceIds, ...destination.sourceIds]);
        }
      }
    }
  }

  for (const app of array(input.apps)) {
    const actions = unique(array(app.permissions).flatMap(permission => APP_PERMISSIONS[permission] ?? []));
    if (!actions.length || app.accountEnabled === false) continue;
    const effective = actions.includes("system") || actions.includes("roles") ? directActions : actions;
    const path = [app.displayName ?? app.id, ...array(app.permissions).filter(permission => APP_PERMISSIONS[permission])];
    const sourceIds = [app.id, ...array(app.permissions).filter(permission => APP_PERMISSIONS[permission]).sort()];
    add(principal(app), "non-human", path, "direct", effective, deployable, sourceIds, app);
    for (const owner of array(app.owners)) {
      add(resolvedPrincipal(owner), "non-human", ["Service principal owner", ...path], "direct", effective, deployable, [...sourceIds, "owner"], app);
    }
    for (const role of appAdmins) {
      for (const member of array(roleMembers.get(role))) {
        add(member.person, "non-human", [...member.path, ...path], member.mode, effective, deployable, [...sourceIds, ...member.sourceIds], app);
      }
    }
  }

  if (unresolvedAccount) coverageGaps.push({ source: "Directory accounts", reason: "A server administrator's user record is unavailable",
    recovery: "Verify account status and user read access in Entra before comparing server access." });
  for (const reason of scopeGaps) {
    coverageGaps.push({ source: "Device scope membership", reason,
      recovery: /deployment|execution account/i.test(reason)
        ? "Check assignments and execution accounts for the affected scripts, remediations and apps in Intune."
        : "Check Intune device identities, group membership and assigned licenses in Entra before comparing access." });
  }
  const targets = [
    { id: "any-server", label: "Any server" }, { id: "any-tier0", label: "Any Tier-0" },
    { id: "any-device", label: "Any device" },
    ...devices.filter(device => device.server).map(device => ({
      id: device.id, label: device.mdeOnly ? `${device.name} (MDE only)` : device.name,
    })),
  ];
  let selectedTarget = settings.targetDevice || "any-server";
  if (target) selectedTarget = target;
  if (!settings.tier0GroupIds.length && !settings.tier0NamePattern && !target) {
    coverageGaps.push({ source: "Tier-0 classification", reason: "No Tier-0 criteria configured", recovery: "Set a Tier-0 name pattern or group IDs." });
  }
  try {
    const match = resolveTarget(devices, selectedTarget);
    if (!targets.some(entry => entry.id === selectedTarget)) {
      selectedTarget = match[0].id;
      if (!targets.some(entry => entry.id === selectedTarget)) targets.push({ id: selectedTarget, label: match[0].name });
    }
  } catch (error) {
    if (target) throw error;
    coverageGaps.push({ source: "Target device", reason: error.message, recovery: "Update the optional target device and run again." });
    selectedTarget = "any-server";
  }
  const serialize = (row, selected, actions) => {
    const outcomes = selected.flatMap(device => Object.entries(row.access.get(device.id) ?? {})
      .filter(([kind]) => actions.includes(kind)));
    if (!outcomes.length) return [];
    const { access, sharedGrant, ...view } = row;
    const maa = unique(outcomes.map(([, status]) => status));
    const actionsFound = unique(outcomes.map(([kind]) => kind));
    const maaByAction = Object.fromEntries(actionsFound.map(kind => [kind,
      unique(outcomes.filter(([action]) => action === kind).map(([, status]) => status)).join(", ")]));
    return [{ ...view, breakGlass: isProtected(row.principal), actions: actionsFound, maaByAction,
      maa: maa.join(", "), blockedByMaa: maa.every(status => status === "approval required") }];
  };
  const access = Object.fromEntries((target ? targets.filter(entry => entry.id === selectedTarget) : targets).map(entry => {
    const selected = resolveTarget(devices, entry.id);
    return [entry.id, [...rows.values()].flatMap(row => serialize(row, selected, action ? [action] : directActions))];
  }));
  const attackPaths = (access["any-device"] ?? [])
    .filter(row => ["scope-merge", "escalation", "non-human"].includes(row.bucket))
    .map(row => ({ ...row, mitigation: row.breakGlass ? "Review through the emergency access process." :
      { "scope-merge": "Review overlapping assignments and assess Scoped permissions.",
        escalation: "Review group ownership, role administration and deployment access.",
        "non-human": "Review app grants, ownership and MAA app exclusions." }[row.bucket] }));
  for (const member of array(roleMembers.get("Cloud Device Administrator"))) {
    attackPaths.push({ principal: member.person, path: [...member.path, "Entra device object deletion or disablement"],
      severity: "low", mitigation: "Review directory device administration separately from Intune device actions." });
  }
  for (const policy of array(input.maaPolicies)) {
    for (const id of excludedApps(policy)) {
      const app = array(input.apps).find(app => app.id === id || app.appId === id);
      attackPaths.push({ principal: principal(app ?? { id, "@odata.type": "#microsoft.graph.servicePrincipal" }),
        path: [policy.displayName ?? policy.policyType ?? policy.id, "Enterprise app approval exclusion"],
        severity: "high", mitigation: "Verify the app still requires an approval exclusion." });
    }
  }
  attackPaths.sort((a, b) => ["critical", "high", "low"].indexOf(a.severity) - ["critical", "high", "low"].indexOf(b.severity));
  return {
    kind: "intune-rbac-audit", version: 1, targets, selectedTarget, access, defaultActions,
    activityWindowDays: settings.activityWindowDays,
    coverageGaps: [...new Map(coverageGaps.map(gap => [JSON.stringify(gap), gap])).values()],
    activeAdmins: [...admins.values()].map(admin => ({ ...admin, breakGlass: isProtected(admin.principal) }))
      .sort((a, b) => a.principal.displayName.localeCompare(b.principal.displayName)),
    attackPaths,
    hardeningPlan: hardeningPlan(settings, input.maaPolicies),
    summary: {
      serverWipePrincipals: unique(array(access["any-server"]).filter(row => row.actions.includes("wipe")).map(row => row.principal.id)).length,
      criticalPaths: attackPaths.filter(row => row.severity === "critical").length,
      maa: input.maaPolicies === undefined ? "Unknown" : input.maaPolicies.length ? "Policies present" : "No policies found",
      coverageGaps: new Set(coverageGaps.map(gap => JSON.stringify(gap))).size,
    },
  };
}

function currentSchedule(row, now) {
  const start = row.scheduleInfo?.startDateTime ?? row.startDateTime;
  const end = row.scheduleInfo?.expiration?.endDateTime ?? row.endDateTime;
  return (!start || Date.parse(start) <= now) && (!end || Date.parse(end) >= now);
}

function deploymentTargets(permissions, targets, input, groups, users, gapsFor) {
  const has = (permission) => permissions.includes(permission.toLowerCase());
  const canCreateAndAssign = (category) => category.some(value => value.endsWith("_Create") && has(value)) &&
    category.some(value => value.endsWith("_Assign") && has(value));
  if (canCreateAndAssign(PERMISSIONS.scripts) || canCreateAndAssign(PERMISSIONS.apps)) return targets;
  const scriptTargets = has(PERMISSIONS.remediation) || PERMISSIONS.scripts.some(value => value.endsWith("_Update") && has(value))
    ? array(input.scripts) : [];
  const appTargets = PERMISSIONS.apps.some(value => value.endsWith("_Update") && has(value)) ? array(input.win32Apps) : [];
  const allDevices = "#microsoft.graph.allDevicesAssignmentTarget";
  const licensed = "#microsoft.graph.allLicensedUsersAssignmentTarget";
  const group = "#microsoft.graph.groupAssignmentTarget";
  const exclusion = "#microsoft.graph.exclusionGroupAssignmentTarget";
  const deployments = [
    ...scriptTargets.map(item => ({ item, account: item?.runAsAccount, kind: "script or remediation" })),
    ...appTargets.map(item => ({ item, account: item?.installExperience?.runAsAccount, kind: "Win32 app" })),
  ].filter(({ account }) => account !== "user").map(({ item, account, kind }) => {
    const tags = item?.roleScopeTagIds;
    const validTags = Array.isArray(tags) && tags.every(usableJoinId) && !item["roleScopeTagIds@odata.nextLink"];
    const includes = [];
    const excludes = [];
    let unknownTarget = !Array.isArray(item?.assignments) || !!item["assignments@odata.nextLink"];
    for (const assignment of array(item?.assignments)) {
      const target = assignment?.target;
      const type = target?.["@odata.type"];
      const filter = target?.deviceAndAppManagementAssignmentFilterType;
      const filterId = target?.deviceAndAppManagementAssignmentFilterId;
      if (filter && filter !== "none" && !usableJoinId(filterId)) {
        unknownTarget = true;
        continue;
      }
      if (type === allDevices || type === licensed) includes.push(target);
      else if ((type === group || type === exclusion) && usableJoinId(target.groupId) &&
          Array.isArray(groups.get(target.groupId)?.members)) {
        // Keep possible inclusions but apply only definite exclusions.
        if (type === group) includes.push(target);
        else if (!filterId || filter === "none") excludes.push(target);
      } else unknownTarget = true;
    }
    return { account, kind, tags: validTags ? tags : undefined, includes, excludes, unknownTarget };
  });
  return targets.filter(device => {
    if (has(PERMISSIONS.cloudAttachScript) && /configManager|configurationManager/i.test(device.managementAgent ?? "")) return true;
    const scopeGaps = gapsFor(device);
    const matches = target => {
      const type = target["@odata.type"];
      if (type === allDevices) return true;
      if (type === licensed) return licensedUserInScope(device, users, scopeGaps);
      return memberInScope(device, groups.get(target.groupId), scopeGaps);
    };
    let canDeploy = false;
    for (const { account, kind, tags, includes, excludes, unknownTarget } of deployments) {
      if (tags?.length && device.roleScopeTagIds !== null && !tags.some(tag => scopeTags(device).includes(tag))) continue;
      if ((!unknownTarget && !includes.some(matches)) || excludes.some(matches)) continue;
      // An unknown target could be an exclusion. Never turn partial scope into a grant.
      if (unknownTarget) scopeGaps?.add("A deployment has missing or invalid assignment targets");
      if (!tags) scopeGaps?.add("A deployment has missing or invalid scope tags");
      if (unknownTarget || !tags) continue;
      // Preserve known paths alongside gaps, regardless of the order Graph returns deployments.
      if (account === "system") canDeploy = true;
      else scopeGaps?.add(`The execution account for a targeted ${kind} is missing or unrecognized in Intune`);
    }
    return canDeploy;
  });
}
