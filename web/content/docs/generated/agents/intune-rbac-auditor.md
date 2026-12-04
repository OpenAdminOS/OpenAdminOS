---
title: "Intune RBAC & Blast-Radius Auditor"
description: "Reviews effective Intune device access, approval coverage, and scoped hardening options."
---


# Intune RBAC & Blast-Radius Auditor

Reviews effective Intune device access, approval coverage, and scoped hardening options.

## Classification

| Field | Value |
| --- | --- |
| Agent ID | `intune-rbac-auditor` |
| Version | `0.1.0` |
| Mode | `read` |
| Tier | `agent` |
| Category | `devices` |
| Required Entra tier | `free` |
| Preferred model | `not pinned` |
| Minimum app version | `0.8.0` |
| Author | OpenAdminOS · verified |
| Last changed | 2026-12-04 · `ac3bc32c` |

## Execution

This agent runs `agent.mjs` inside the experimental `mxc` sandbox. The Graph and LLM steps below are broker permissions, not host-interpreted pipeline steps.

## Tenant Data Access

| Step | Graph call | Scopes |
| --- | --- | --- |
| Read devices | `GET /deviceManagement/managedDevices` | `DeviceManagementManagedDevices.Read.All` |
| Read device scope tags | `GET /deviceManagement/managedDevices/{id}` | `DeviceManagementManagedDevices.Read.All` |
| Read roleDefinitions | `GET /deviceManagement/roleDefinitions` | `DeviceManagementRBAC.Read.All` |
| Read roleAssignments | `GET /deviceManagement/roleAssignments` | `DeviceManagementRBAC.Read.All` |
| Read role assignment details | `GET /deviceManagement/roleAssignments/{id}` | `DeviceManagementRBAC.Read.All` |
| Read scopeTags | `GET /deviceManagement/roleScopeTags` | `DeviceManagementRBAC.Read.All` |
| Read scope tag assignments | `GET /deviceManagement/roleScopeTags/{id}/assignments` | `DeviceManagementRBAC.Read.All` |
| Read maaPolicies | `GET /deviceManagement/operationApprovalPolicies` | `DeviceManagementRBAC.Read.All` |
| Read scriptPolicies | `GET /deviceManagement/deviceManagementScripts` | `DeviceManagementScripts.Read.All` |
| Read remediations | `GET /deviceManagement/deviceHealthScripts` | `DeviceManagementScripts.Read.All` |
| Read win32Apps | `GET /deviceAppManagement/mobileApps` | `DeviceManagementApps.Read.All` |
| Read entraAssignments | `GET /roleManagement/directory/roleAssignments` | `RoleManagement.Read.Directory` |
| Read entraDefinitions | `GET /roleManagement/directory/roleDefinitions` | `RoleManagement.Read.Directory` |
| Read users | `GET /users` | `User.Read.All`<br>`AuditLog.Read.All` |
| Read auditEvents | `GET /deviceManagement/auditEvents` | `DeviceManagementConfiguration.Read.All` |
| Read directoryAudits | `GET /auditLogs/directoryAudits` | `AuditLog.Read.All` |
| Read entraEligible | `GET /roleManagement/directory/roleEligibilitySchedules` | `RoleEligibilitySchedule.Read.Directory` (optional) |
| Read entraActive | `GET /roleManagement/directory/roleAssignmentSchedules` | `RoleAssignmentSchedule.Read.Directory` (optional) |
| Read groupEligibility | `GET /identityGovernance/privilegedAccess/group/eligibilityScheduleInstances` | `PrivilegedEligibilitySchedule.Read.AzureADGroup` (optional) |
| Read group | `GET /groups/{id}` | `GroupMember.Read.All` |
| Read groupMembers | `GET /groups/{id}/transitiveMembers` | `GroupMember.Read.All` |
| Read groupOwners | `GET /groups/{id}/owners` | `GroupMember.Read.All` |
| Read graphApp | `GET /servicePrincipals` | `Application.Read.All` |
| Read intuneGrants | `GET /servicePrincipals/{id}/appRoleAssignedTo` | `Application.Read.All` |
| Read app | `GET /servicePrincipals/{id}` | `Application.Read.All` |
| Read appOwners | `GET /servicePrincipals/{id}/owners` | `Application.Read.All` |

## Graph Scopes

- `Application.Read.All`
- `AuditLog.Read.All`
- `DeviceManagementApps.Read.All`
- `DeviceManagementConfiguration.Read.All`
- `DeviceManagementManagedDevices.Read.All`
- `DeviceManagementRBAC.Read.All`
- `DeviceManagementScripts.Read.All`
- `GroupMember.Read.All`
- `RoleManagement.Read.Directory`
- `User.Read.All`

## Write Behavior

This is a read-only agent. It does not declare write operations.

## LLM Use

| Step | Settings |
| --- | --- |
| Summarize the computed audit figures | max tokens 200 |

## Settings

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `activityWindowDays` | integer | `30` | Days of activity to consider, from 1 to 90. |
| `serverGroupIds` | string | None | Comma-separated Entra object IDs. |
| `serverScopeTagIds` | string | None | Comma-separated Intune scope tag IDs. |
| `serverNamePattern` | string | None | Device name glob, for example SRV-*. |
| `tier0NamePattern` | string | None | Device name glob, for example DC-*. |
| `tier0GroupIds` | string | None | Comma-separated Entra object IDs. |
| `breakGlass` | string | None | Comma-separated user principal names or Entra user object IDs. |
| `targetDevice` | string | None | Optional managed device ID or exact device name. |

## Source

- [Agent source](https://github.com/OpenAdminOS/OpenAdminOS/tree/main/agents/intune-rbac-auditor)
- [Manifest](https://github.com/OpenAdminOS/OpenAdminOS/blob/main/agents/intune-rbac-auditor/manifest.yaml)
