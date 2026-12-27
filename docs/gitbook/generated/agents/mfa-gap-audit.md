---
title: "MFA gap audit"
description: "Finds accounts without a usable MFA method, flags admins and guests, and reviews Conditional Access policies for gaps in MFA requirements."
---


# MFA gap audit

Finds accounts without a usable MFA method, flags admins and guests, and reviews Conditional Access policies for gaps in MFA requirements.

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
| Last changed | 2026-12-27 · `3b46f9ca` |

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
