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

Start with the agent catalog for the current list.

Try the [Device health PowerShell skill](powershell-skill.md) with a local model and six sample devices. You can then check Intune devices or export the skill for another host.

## Schedule usage preview

Open **Agents**, choose an installed agent and find **Schedule**. Choose an
**Interval** or, for a read-only agent, choose **Weekdays** and select the days
to run, or **Once** and pick a date on the calendar. Set the local time and time
zone. Check the first run and expected usage, then turn on **Automatic runs**.
To change a schedule, open **Agents → Schedules → Edit** and choose **Save
schedule** or **Save interval** after editing.

Calendar schedules run on this computer while their organization is active.
Keep OpenAdminOS open on Linux and in development builds. Installed Windows
and macOS builds can run in the background while you are signed in with the
computer awake. Sandboxes accept intervals only.

A missed date runs once when available. Several missed weekdays result in one
run. A one-time schedule turns off after its attempt, including a failed start.
Check **Runs** for the result. A clock change that skips the chosen time skips
that weekday. For a one-time run, choose a time that exists on that date.
A repeated time runs only at its first occurrence.

If time zone rules change and the saved time no longer matches the calendar,
automatic runs pause. Review the proposed next run and choose **Save schedule**.
Choose a new date if the original date has passed. When you run several due
agents together, a busy agent is skipped and the others can still start.

Usage estimates use the latest 20 completed runs for that agent, tenant, provider,
and selected model. The range runs from typical usage (median) to the 90th
percentile, scaled to the next 30 days for recurring schedules or a single run
for a specific date. The preview shows its sample count. One run gives equal
bounds. More runs make the history more representative. Older runs without
complete usage remain readable but cannot supply an estimate. Run the agent once
with a provider that reports tokens to start collecting usage.

Local providers have no API charges. Subscription CLI providers show tokens and
subscription-limit guidance without currency. Per-token providers show a currency
estimate only when previous runs include provider-reported USD cost. Otherwise,
check the vendor's pricing. There is no built-in price table. Actual usage depends
on future data, provider settings, and computer availability; the forecast is not
a spending limit. History and forecasts stay on this device.

## Authoring And Sharing

Use Build your own Agent when you need a local agent that is not already in the catalog. The builder drafts a manifest, validates it, runs a preflight check, and saves it as a local user-authored agent.

User-authored agents can be shared with the community through a reviewed GitHub issue. Sharing does not publish the agent to Agent Hub. Maintainers decide whether it becomes part of the public registry.
