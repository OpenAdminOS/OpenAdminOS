---
title: "Agents"
description: "How OpenAdminOS agents are classified and reviewed."
---

# Agents

OpenAdminOS agents are reviewed units of automation for IT administration. Each agent declares what it reads, whether it can write, which permissions it needs (Microsoft Graph scopes for the current Microsoft 365 agents), and which model behavior it expects.

The agent catalog is the fastest way to inspect what an agent can do before installing or running it.

## What To Check

- **Mode** tells you whether the agent is read-only or can prepare write operations.
- **Graph scopes** show the Microsoft permissions the agent may request.
- **Tenant data access** lists the Graph endpoints used by the agent.
- **Write behavior** lists the operation and confirmation requirement for write agents.
- **Required Entra tier** shows whether the tenant needs Entra ID Free, P1, or P2 features.

Choose an agent in the [catalog](../generated/agent-catalog.md), [review its installation](../features/marketplace.md#install-an-agent), then [start a run and inspect the report](../features/runs.md).

Try the [Device health PowerShell skill](powershell-skill.md) with a local model and six sample devices. You can then check Intune devices or export the skill for another host.

## Schedule usage preview

Open **Agents → Installed**, choose an agent and check **Schedule → Expected usage** before enabling automatic runs. The preview uses comparable completed runs on this device. If there are no samples, run the agent manually with a provider that reports token usage.

See [Agent schedules](../features/schedules.md) for intervals, weekdays, one-time checks, background operation and timing changes. [Check expected usage](../features/schedules.md#check-expected-usage) explains how to interpret the range.

## Authoring And Sharing

Use Build your own Agent when you need a local agent that is not already in the catalog. The builder drafts a manifest, validates it, runs a preflight check, and saves it as a local user-authored agent.

User-authored agents can be shared with the community through a reviewed GitHub issue. Sharing does not publish the agent to the Marketplace. Maintainers decide whether it becomes part of the public registry.
