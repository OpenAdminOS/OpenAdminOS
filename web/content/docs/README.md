---
title: "OpenAdminOS documentation"
description: "Connect an organization, investigate a question and run your first read-only check."
---

# OpenAdminOS

OpenAdminOS is an open-source desktop app for IT administrators. Use Chat to ask a question about a device or account. Use an agent to repeat a check, save a report or propose a change for review.

![Contoso Chat showing a question about devices that have stopped syncing and a suggested Find inactive devices agent](/app/chat-transcript-light.webp "Chat shows the source of the answer. Starting the suggested agent is a separate step.")

## Get your first report

1. [Install OpenAdminOS](getting-started/installation.md) and [choose a model](getting-started/first-run.md). Check where it processes prompts before sending tenant data.
2. [Connect a tenant](getting-started/connect-tenant.md). Select the services you need and review their read permissions. You can use Chat for general questions without connecting an organization.
3. Choose [Compliance overview](generated/agents/compliance-overview.md) for Intune or [User license overview](generated/agents/user-license-overview.md) for Entra. Review the organization and permissions, then start the report.
4. Open [Runs](features/runs.md) to inspect the result. To repeat the check, [schedule the agent](features/schedules.md).

## Find a workflow

| I want to… | Start here |
| --- | --- |
| Review overnight checks or investigate a device | [Morning brief](features/intune-chat.md#start-with-the-morning-brief) and [device compliance](features/intune-chat.md#investigate-a-noncompliant-device) |
| Track configuration changes | [Changes and drift](features/changes.md) and [Workspaces](features/workspaces.md) |
| Trace a write back to its approval | [Audit log export](trust/audit.md) |
| Give another AI client access to a tenant | [Local MCP gateway](features/gateway.md) |
| Manage more than one organization | [Connections](getting-started/organizations.md) and [Multi-tenant Chat](features/multi-tenant-intune-chat.md) |
| Check a service's access requirements | [Permissions by service](generated/reference/permissions-by-service.md) and [Roles](guides/roles.md) |
| Find another agent | [Marketplace](features/marketplace.md) and [Agent catalog](generated/agent-catalog.md) |
| Send reports to a channel or mailbox | [Connector setup](connectors/README.md) and [Delivery rules](connectors/delivery-rules.md) |

## Check where data goes

An [on-device model](features/local-models.md) processes prompts on this computer. You can also use [paired machines](features/machines.md) over an encrypted link or choose a [hosted provider](trust/hosted-providers.md), including Ollama Cloud. Check the destination in the status strip. Review [redaction](trust/redaction.md) before sending sensitive text.

[Connections](getting-started/organizations.md#connections) shows which services the active organization can read, which public references can receive search terms and where reports can go. A write agent always stops for [confirmation](trust/write-confirmation.md) before changing anything.
