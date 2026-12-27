---
title: "Graph scope matrix"
description: "Microsoft Graph permission matrix for OpenAdminOS agents, grouped by service."
---


# Graph Scope Matrix

This reference shows which agents require each Microsoft Graph scope, grouped by service. A scope that two services share, such as `User.Read.All`, is listed under both. Run-time scopes are never requested when a tenant is connected; they are requested when an agent that declares them runs. See [Permissions by service](permissions-by-service.md) for the reason behind each scope.

## Intune

| Scope | Part | Agents |
| --- | --- | --- |
| `User.Read.All` | Users and groups | [Intune RBAC & Blast-Radius Auditor](../agents/intune-rbac-auditor.md)<br>[Intune RBAC Hardener](../agents/intune-rbac-hardener.md)<br>[Stale guest cleanup](../agents/stale-guest-cleanup.md)<br>[User license overview](../agents/user-license-overview.md) |
| `GroupMember.Read.All` | Users and groups | [Intune RBAC & Blast-Radius Auditor](../agents/intune-rbac-auditor.md)<br>[Intune RBAC Hardener](../agents/intune-rbac-hardener.md) |
| `Organization.Read.All` | Users and groups | None |
| `DeviceManagementManagedDevices.Read.All` | Devices and configuration | [Compliance overview](../agents/compliance-overview.md)<br>[Find inactive devices](../agents/find-inactive-devices.md)<br>[Intune Device Posture Auditor](../agents/intune-device-posture-auditor.md)<br>[Intune RBAC & Blast-Radius Auditor](../agents/intune-rbac-auditor.md)<br>[Offboarding agent](../agents/offboarding-agent.md)<br>[OS update posture](../agents/os-update-posture.md)<br>[Tenant health report](../agents/tenant-health-report.md) |
| `DeviceManagementConfiguration.Read.All` | Devices and configuration | [Intune RBAC & Blast-Radius Auditor](../agents/intune-rbac-auditor.md) |
| `DeviceManagementServiceConfig.Read.All` | Devices and configuration | None |
| `DeviceManagementScripts.Read.All` | Devices and configuration | [Intune RBAC & Blast-Radius Auditor](../agents/intune-rbac-auditor.md) |
| `DeviceManagementRBAC.Read.All` | Devices and configuration | [Intune RBAC & Blast-Radius Auditor](../agents/intune-rbac-auditor.md)<br>[Intune RBAC Hardener](../agents/intune-rbac-hardener.md) |
| `Device.Read.All` | Devices and configuration | [Offboarding agent](../agents/offboarding-agent.md) |
| `DeviceManagementApps.Read.All` | Apps | [Intune RBAC & Blast-Radius Auditor](../agents/intune-rbac-auditor.md) |
| `DeviceManagementManagedDevices.PrivilegedOperations.All` | Run time only | [Offboarding agent](../agents/offboarding-agent.md) |
| `DeviceManagementRBAC.ReadWrite.All` | Run time only | [Intune RBAC Hardener](../agents/intune-rbac-hardener.md) |

## Entra

| Scope | Part | Agents |
| --- | --- | --- |
| `User.Read.All` | Users and groups | [Intune RBAC & Blast-Radius Auditor](../agents/intune-rbac-auditor.md)<br>[Intune RBAC Hardener](../agents/intune-rbac-hardener.md)<br>[Stale guest cleanup](../agents/stale-guest-cleanup.md)<br>[User license overview](../agents/user-license-overview.md) |
| `GroupMember.Read.All` | Users and groups | [Intune RBAC & Blast-Radius Auditor](../agents/intune-rbac-auditor.md)<br>[Intune RBAC Hardener](../agents/intune-rbac-hardener.md) |
| `Organization.Read.All` | Users and groups | None |
| `RoleEligibilitySchedule.Read.Directory` | PIM eligibility reads | None |
| `RoleAssignmentSchedule.Read.Directory` | PIM eligibility reads | None |
| `PrivilegedEligibilitySchedule.Read.AzureADGroup` | PIM eligibility reads | None |
| `Device.Read.All` | Devices | [Offboarding agent](../agents/offboarding-agent.md) |
| `Application.Read.All` | App registrations | [Dormant app registrations](../agents/dormant-app-registrations.md)<br>[Intune RBAC & Blast-Radius Auditor](../agents/intune-rbac-auditor.md) |
| `RoleManagement.Read.Directory` | Roles and domains | [Intune RBAC & Blast-Radius Auditor](../agents/intune-rbac-auditor.md)<br>[Intune RBAC Hardener](../agents/intune-rbac-hardener.md) |
| `AdministrativeUnit.Read.All` | Roles and domains | None |
| `Domain.Read.All` | Roles and domains | None |
| `Policy.Read.All` | Conditional Access and policies | [Conditional Access explainer](../agents/conditional-access-explainer.md)<br>[MFA gap audit](../agents/mfa-gap-audit.md) |
| `AuditLog.Read.All` | Sign-in logs | [Intune RBAC & Blast-Radius Auditor](../agents/intune-rbac-auditor.md)<br>[MFA gap audit](../agents/mfa-gap-audit.md)<br>[Sign-in failure explainer](../agents/sign-in-failure-explainer.md)<br>[Stale guest cleanup](../agents/stale-guest-cleanup.md)<br>[Tenant change audit](../agents/tenant-change-audit.md) |
| `IdentityRiskyUser.Read.All` | Sign-in logs | [Risky user triage](../agents/risky-sign-in-triage.md) |
| `Directory.Read.All` | Run time only | [Tenant change audit](../agents/tenant-change-audit.md) |
| `User.ReadWrite.All` | Run time only | [Stale guest cleanup](../agents/stale-guest-cleanup.md) |

## Defender

| Scope | Part | Agents |
| --- | --- | --- |
| `SecurityAlert.Read.All` | Alerts and incidents | None |
| `SecurityIncident.Read.All` | Alerts and incidents | None |
| `SecurityEvents.Read.All` | Secure Score | [Secure Score prioritizer](../agents/secure-score-prioritizer.md) |
| `ThreatHunting.Read.All` | Advanced hunting (planned) | None |
