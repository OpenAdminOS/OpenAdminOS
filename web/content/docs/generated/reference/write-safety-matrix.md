---
title: "Write safety matrix"
description: "Write-operation reference for OpenAdminOS agents."
---


# Write Safety Matrix

OpenAdminOS write agents always pause for human confirmation. This reference lists the current write-mode agents, their declared write actions, and the required confirmation text.

| Agent | Action | Plan limit | Confirmation | Scopes |
| --- | --- | --- | --- | --- |
| [Intune RBAC Hardener](../agents/intune-rbac-hardener.md) | Graph write | 8 actions (manifest) | `APPLY N RBAC CHANGES` | `DeviceManagementRBAC.ReadWrite.All` |
| [Intune RBAC Hardener](../agents/intune-rbac-hardener.md) | Graph write | 8 actions (manifest) | `APPLY N RBAC CHANGES` | `DeviceManagementRBAC.ReadWrite.All` |
| [Intune RBAC Hardener](../agents/intune-rbac-hardener.md) | Graph write | 8 actions (manifest) | `APPLY N RBAC CHANGES` | `DeviceManagementRBAC.ReadWrite.All` |
| [Intune RBAC Hardener](../agents/intune-rbac-hardener.md) | Graph write | 8 actions (manifest) | `APPLY N RBAC CHANGES` | `DeviceManagementRBAC.ReadWrite.All` |
| [Intune RBAC Hardener](../agents/intune-rbac-hardener.md) | Graph write | 8 actions (manifest) | `APPLY N RBAC CHANGES` | `DeviceManagementRBAC.ReadWrite.All` |
| [Intune RBAC Hardener](../agents/intune-rbac-hardener.md) | Graph write | 8 actions (manifest) | `DELETE N RBAC OBJECTS` | `DeviceManagementRBAC.ReadWrite.All` |
| [Intune RBAC Hardener](../agents/intune-rbac-hardener.md) | Graph write | 8 actions (manifest) | `DELETE N RBAC OBJECTS` | `DeviceManagementRBAC.ReadWrite.All` |
| [Intune RBAC Hardener](../agents/intune-rbac-hardener.md) | Graph write | 8 actions (manifest) | `DELETE N RBAC OBJECTS` | `DeviceManagementRBAC.ReadWrite.All` |
| [Intune RBAC Hardener](../agents/intune-rbac-hardener.md) | Graph write | 8 actions (manifest) | `DELETE N RBAC OBJECTS` | `DeviceManagementRBAC.ReadWrite.All` |
| [Offboarding agent](../agents/offboarding-agent.md) | Retire Managed Device | 100 actions (host default) | `OFFBOARD N DEVICES` | `DeviceManagementManagedDevices.PrivilegedOperations.All` |
| [Stale guest cleanup](../agents/stale-guest-cleanup.md) | Graph write | 100 actions (host default) | `DISABLE N GUESTS` | `User.ReadWrite.All` |
