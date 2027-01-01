---
title: "Dormant app registrations"
description: "Reviews app registrations for stale experiments, risky exposure, credentials, and cleanup candidates with evidence-backed recommendations."
---


# Dormant app registrations

Reviews app registrations for stale experiments, risky exposure, credentials, and cleanup candidates with evidence-backed recommendations.

## Classification

| Field | Value |
| --- | --- |
| Agent ID | `dormant-app-registrations` |
| Agent version | `1.2.1` |
| Mode | `read` |
| Tier | `agent` |
| Category | `apps` |
| Required Entra tier | `free` |
| Preferred model | `llama3.1:8b` |
| Author | OpenAdminOS · verified |
| Last changed | 2026-12-31 · `66e2e615` |

## Execution

This agent runs through the host-side Agent Template interpreter.

## Tenant Data Access

| Step | Graph call | Scopes |
| --- | --- | --- |
| Load app registrations | `GET /applications` | `Application.Read.All` |

## Graph Scopes

- `Application.Read.All`

## Write Behavior

This is a read-only agent. It does not declare write operations.

## LLM Use

| Step | Settings |
| --- | --- |
| Review app registration cleanup posture | temperature 0.2 · max tokens 1000 |

## Settings

No user-configurable settings are declared.

## Source

- [Agent source](https://github.com/OpenAdminOS/OpenAdminOS/tree/main/agents/dormant-app-registrations)
- [Manifest](https://github.com/OpenAdminOS/OpenAdminOS/blob/main/agents/dormant-app-registrations/manifest.yaml)
