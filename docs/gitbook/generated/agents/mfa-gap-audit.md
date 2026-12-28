---
title: "MFA gap audit"
description: "Finds accounts without a usable MFA method, flags admins and guests, and reviews Conditional Access policies for gaps in MFA requirements."
---


# MFA gap audit

Finds accounts without a usable MFA method, flags admins and guests, and reviews Conditional Access policies for gaps in MFA requirements.

## Show and hide account names

OpenAdminOS 0.8.1 doesn't include the account name controls. You can try them in [nightly builds](../../getting-started/installation.md#nightly-builds).

The audit requires Microsoft Entra ID P1 or P2. In **Connections**, select **Sign-in logs** and **Conditional Access and policies** for Entra. A Security Reader can read the registration report (`AuditLog.Read.All`) and the policies (`Policy.Read.All`).

The name lookup reuses `AuditLog.Read.All`. **Sign-in logs** also requests `IdentityRiskyUser.Read.All`, but this agent never reads risky users or sign-in events.

1. In **Runs**, open a completed **MFA gap audit** from this desktop. Use the same organization, account and connection you used for the audit. If the account or connection changed, run a new audit.
2. In the table of users without usable MFA, select **Show account names**. OpenAdminOS reads the current Entra registration report and matches affected accounts by object ID on this device. The **Account name** column shows the current display name or, if missing, the username.
3. Select **Hide account names** to clear the names. Leaving the result or switching organizations also clears them.

**Unavailable** means Entra returned no matching name in the current report. The account may have dropped out of the list. Check its registration in Entra before concluding that the MFA gap is resolved.

Names stay out of saved results, logs, **Show raw**, copied reports, exports and deliveries. The model receives only counts. Treat exports as sensitive because they still contain object IDs.

## Classification

| Field | Value |
| --- | --- |
| Agent ID | `mfa-gap-audit` |
| Version | `1.0.0` |
| Mode | `read` |
| Tier | `agent` |
| Category | `policies` |
| Required Entra tier | `p1` |
| Preferred model | `not pinned` |
| Minimum app version | `0.8.0` |
| Author | OpenAdminOS · verified |
| Last changed | 2026-12-28 · `81f496b8` |

## Execution

This agent runs through the host-side Agent Template interpreter.

## Tenant Data Access

| Step | Graph call | Scopes |
| --- | --- | --- |
| Read MFA capability for all reported accounts | `GET /reports/authenticationMethods/userRegistrationDetails` | `AuditLog.Read.All` |
| Identify accounts without a usable MFA method | `GET /reports/authenticationMethods/userRegistrationDetails` | `AuditLog.Read.All` |
| Read Conditional Access policies | `GET /identity/conditionalAccess/policies` | `Policy.Read.All` |
| Find policies that list MFA as a built-in grant | `GET /identity/conditionalAccess/policies` | `Policy.Read.All` |

## Graph Scopes

- `AuditLog.Read.All`
- `Policy.Read.All`

## Write Behavior

This is a read-only agent. It does not declare write operations.

## LLM Use

| Step | Settings |
| --- | --- |
| Choose a policy question to investigate | temperature 0 · max tokens 200 |

## Settings

No user-configurable settings are declared.

## Source

- [Agent source](https://github.com/OpenAdminOS/OpenAdminOS/tree/main/agents/mfa-gap-audit)
- [Manifest](https://github.com/OpenAdminOS/OpenAdminOS/blob/main/agents/mfa-gap-audit/manifest.yaml)
