---
title: "Intune RBAC Hardener"
description: "Creates safer Intune admin roles, scope tags and approval rules. A default run adds one role: Server Operations (No Wipe)."
---


# Intune RBAC Hardener

Creates safer Intune admin roles, scope tags and approval rules. A default run adds one role: Server Operations (No Wipe).

## Classification

| Field | Value |
| --- | --- |
| Agent ID | `intune-rbac-hardener` |
| Version | `0.1.4` |
| Mode | `write` |
| Tier | `agent` |
| Category | `devices` |
| Required Entra tier | `free` |
| Preferred model | `not pinned` |
| Minimum app version | `0.8.2-nightly.20261208092036` |
| Author | OpenAdminOS · verified |
| Last changed | 2026-12-08 · `028780e6` |

## Execution

This agent runs `agent.mjs` inside the experimental `mxc` sandbox. The Graph and LLM steps below are broker permissions, not host-interpreted pipeline steps.

## Tenant Data Access

| Step | Graph call | Scopes |
| --- | --- | --- |
| Read roleDefinitions | `GET /deviceManagement/roleDefinitions` | `DeviceManagementRBAC.Read.All` |
| Read roleAssignments | `GET /deviceManagement/roleAssignments` | `DeviceManagementRBAC.Read.All` |
| Read role assignment details | `GET /deviceManagement/roleAssignments/{id}` | `DeviceManagementRBAC.Read.All` |
| Read scopeTags | `GET /deviceManagement/roleScopeTags` | `DeviceManagementRBAC.Read.All` |
| Read scope tag assignments | `GET /deviceManagement/roleScopeTags/{id}/assignments` | `DeviceManagementRBAC.Read.All` |
| Read managed devices | `GET /deviceManagement/managedDevices` | `DeviceManagementManagedDevices.Read.All` (optional) |
| Read managed device scope tags | `GET /deviceManagement/managedDevices/{id}` | `DeviceManagementManagedDevices.Read.All` (optional) |
| Read maaPolicies | `GET /deviceManagement/operationApprovalPolicies` | `DeviceManagementRBAC.Read.All` |
| Read entraAssignments | `GET /roleManagement/directory/roleAssignments` | `RoleManagement.Read.Directory` |
| Read entraDefinitions | `GET /roleManagement/directory/roleDefinitions` | `RoleManagement.Read.Directory` |
| Read users | `GET /users` | `User.Read.All` |
| Read group | `GET /groups/{id}` | `GroupMember.Read.All` |
| Read groupMembers | `GET /groups/{id}/transitiveMembers` | `GroupMember.Read.All` |
| Read direct approver group members | `GET /groups/{id}/members` | `GroupMember.Read.All` |

## Graph Scopes

- `DeviceManagementRBAC.Read.All`
- `DeviceManagementRBAC.ReadWrite.All`
- `GroupMember.Read.All`
- `RoleManagement.Read.Directory`
- `User.Read.All`

## Write Behavior

At most 8 actions per run (manifest limit). Plans above the limit fail before confirmation and are checked again before any changes are applied.

| Step | Action | Confirmation | Scopes |
| --- | --- | --- | --- |
| Create role | Graph write | `APPLY N RBAC CHANGES` | `DeviceManagementRBAC.ReadWrite.All` |
| Create assignment | Graph write | `APPLY N RBAC CHANGES` | `DeviceManagementRBAC.ReadWrite.All` |
| Create tag | Graph write | `APPLY N RBAC CHANGES` | `DeviceManagementRBAC.ReadWrite.All` |
| Create auto assignment | Graph write | `APPLY N RBAC CHANGES` | `DeviceManagementRBAC.ReadWrite.All` |
| Create policy | Graph write | `APPLY N RBAC CHANGES` | `DeviceManagementRBAC.ReadWrite.All` |
| Delete approval policy | Graph write | `DELETE N RBAC OBJECTS` | `DeviceManagementRBAC.ReadWrite.All` |
| Delete role assignment | Graph write | `DELETE N RBAC OBJECTS` | `DeviceManagementRBAC.ReadWrite.All` |
| Delete scope tag | Graph write | `DELETE N RBAC OBJECTS` | `DeviceManagementRBAC.ReadWrite.All` |
| Delete role | Graph write | `DELETE N RBAC OBJECTS` | `DeviceManagementRBAC.ReadWrite.All` |

Write agents always pause for confirmation in OpenAdminOS. Destructive operations require the typed confirmation phrase shown by the app.

## LLM Use

| Step | Settings |
| --- | --- |
| Summarize the verified change counts | max tokens 120 |

## Settings

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `steps` | string | `server-operations-role` | Hardening steps |
| `memberGroupIds` | string | None | Administrators who will receive the Helpdesk role. |
| `workstationGroupId` | string | None | Workstation device group |
| `workstationScopeTagId` | string | None | Choose an existing tag other than Default. |
| `serverDeviceGroupId` | string | None | Server device group |
| `approverGroupIds` | string | None | Select groups with at least two distinct enabled human approvers. Roles approval requires two qualified direct members in each group. |
| `policyPlatform` | string | `windows10AndLater` | Approval policy platform |
| `breakGlass` | string | None | Protect emergency access accounts from changes to group access. |

## Source

- [Agent source](https://github.com/OpenAdminOS/OpenAdminOS/tree/main/agents/intune-rbac-hardener)
- [Manifest](https://github.com/OpenAdminOS/OpenAdminOS/blob/main/agents/intune-rbac-hardener/manifest.yaml)
