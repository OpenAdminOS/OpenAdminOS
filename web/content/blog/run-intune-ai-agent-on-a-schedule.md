---
status: published
title: "How to run an Intune AI agent on a schedule"
seo_title: "Run an Intune AI agent on a schedule: your options"
slug: "run-intune-ai-agent-on-a-schedule"
description: "Schedule an Intune AI agent with Security Copilot, Azure Automation, Logic Apps or OpenAdminOS, and check which identity runs while nobody is signed in."
published_at: "2026-12-31"
updated_at: "2026-12-31"
primary_keyword: "run an Intune AI agent on a schedule"
secondary_keywords:
  - "schedule Security Copilot agent"
  - "Intune Vulnerability Remediation Agent schedule"
  - "Azure Automation runbook for Intune"
  - "scheduled AI agent without signed-in user"
  - "Intune report automation"
---

# How to run an Intune AI agent on a schedule

To run an Intune AI agent on a schedule, pick where the schedule lives: Security Copilot, Azure (Automation or Logic Apps) or a desktop app such as OpenAdminOS. The deciding question is which identity runs while nobody is signed in.

We make OpenAdminOS, and we checked the facts below on 2026-12-31.

## The short comparison

| Option | What starts the run | Identity | Documented limit |
| --- | --- | --- | --- |
| Vulnerability Remediation Agent (Intune, preview) | Manual start; Microsoft's pages disagree about scheduling | The agent's own agentic identity; instances set up with a human identity must be switched first | Public cloud only |
| Custom Security Copilot agent | A trigger with an interval in seconds | Depends on the agent's setup and the authentication its skills declare | Triggers do not prevent concurrent executions |
| Azure Automation runbook | An Automation schedule | Managed identity, when configured | One schedule repeats at most once an hour; 3 hour limit in Azure sandboxes |
| Logic Apps workflow | Recurrence trigger | Managed identity, for actions that support it | Missed recurrences are not processed |
| Microsoft MCP Server for IT Admins | Your MCP client; the overview lists no scheduler | Signed-in user, delegated permissions only | Read-only for Intune, without the Intune reporting APIs |
| OpenAdminOS 0.8.1 | An interval schedule in the app | Your sign-in, delegated permissions only | Runs on your computer, for the active organization |

## Can the built-in Intune agent run on a schedule?

Check the agent page in your tenant. Microsoft's pages do not give one answer.

The Vulnerability Remediation Agent is the only agent that Microsoft's Intune agents page lists as available. It is in public preview. Its setup page says that a passed readiness check enables the **Run** button and "the option to schedule runs". The same page says under operational considerations: "An admin must manually start the agent." The usage page documents only a manual run.

The agent needs Intune Plan 1, Security Copilot with enough security compute units (SCUs) and Defender Vulnerability Management. It takes no action on devices.

The agent runs under a Microsoft Entra agentic identity. Older instances were set up with a human user identity. Microsoft announced the agentic identity in June 2026 and says human user identity authentication expires 90 days after its release. After that date, an instance that was not switched cannot run.

In Entra, the Conditional Access Optimization Agent has a setting to run automatically every 24 hours. It works on Conditional Access policies, which can include Intune device compliance and app protection. It does not manage Intune devices.

## Schedule a custom Security Copilot agent

The schedule is part of the agent manifest. To schedule a trigger, set `DefaultPeriodSeconds` to the interval in seconds. The value 0 disables scheduled execution.

Microsoft says triggers do not prevent concurrent executions. Choose an interval that is longer than a run, or two runs can overlap.

On the agent page, an agent whose trigger is on runs as scheduled. **One time** starts a manual run, and you can pause the agent to stop it temporarily.

## Schedule it in Azure

Azure Automation runs a runbook from a linked schedule, which can run once or repeat hourly, daily, weekly or monthly, and it supports daylight saving time. One schedule can repeat at most once an hour. For more frequent runs, Microsoft describes linking several staggered schedules or calling the runbook from Logic Apps. In Azure sandboxes, a job that runs for more than three hours is unloaded or stopped. The runbook can sign in with a managed identity, so you store no secret.

Logic Apps starts a workflow with the Recurrence trigger, which is not available for stateless workflows in Standard logic apps. Set a start time and a time zone. Without a time zone, the start time can shift when daylight saving time starts or ends. The Recurrence trigger does not process missed recurrences. The Sliding Window trigger does, but it has no advanced schedules such as specific weekdays. In both services, you supply the prompt, the model call and the report.

Reading Intune devices unattended through Graph uses the application permission `DeviceManagementManagedDevices.Read.All`. Microsoft describes it as reading device properties without a signed-in user. Treat that identity as privileged and limit who can edit the runbook or workflow.

## Schedule it in OpenAdminOS

These steps apply to the stable release, 0.8.1.

1. Install a read-only agent from the Marketplace.
2. Check the agent's [delivery rules](https://docs.openadminos.com/connectors/delivery-rules). Manual and scheduled runs can post the report to Teams, Slack, Discord, Outlook, WhatsApp Web or Signal, and that report leaves your computer.
3. Run the agent once by hand and check the report.
4. On the agent's schedule card, choose an interval: 15m, 1h, 4h, 24h or a custom number of minutes or hours.
5. Check the expected usage and the scheduled model, then turn on **Automatic runs**. The first run starts one full interval later.
6. To run while the app is closed, open Settings, then General, and turn on **OS scheduler**. This works on installed macOS and Windows builds.

After you turn it on, the card has three notification switches: **Notify on success**, **Notify on failure** and **Only when findings change**. A schedule pauses for review when the model destination changes.

Weekday and one-time schedules are in nightly builds since 2026-12-28, not in 0.8.1. The [schedules page](https://docs.openadminos.com/features/schedules) describes that newer version.

The limits of the desktop schedule:

- The computer must be on and awake, and you must be signed in.
- The schedule's organization must be active.
- On Linux, the app must be open.
- It is not a server.

Scheduled runs cannot open a sign-in prompt. If access expired, sign in again from Connections. If you need runs while no admin computer is on, use Azure or Security Copilot.

## What to schedule and what to keep manual

Schedule read-only checks. Four OpenAdminOS agents for Intune fit:

- [Compliance overview](https://docs.openadminos.com/agents/compliance-overview)
- [Find inactive devices](https://docs.openadminos.com/agents/find-inactive-devices)
- [OS update posture](https://docs.openadminos.com/agents/os-update-posture)
- [Tenant health report](https://docs.openadminos.com/agents/tenant-health-report)

Never let a schedule apply writes. An OpenAdminOS write agent can prepare changes on an interval, but applying them always requires confirmation by a person. Apply the same rule to your own runbooks.

## Checks before you turn it on

- Identity and permissions: which identity runs, what it can read, what it can change and who can edit it.
- Data: where prompts and reports go. In OpenAdminOS, a hosted provider receives the prompts on every automatic run. With a model on the device, they are processed there.
- Usage: each run can use model tokens or SCUs.
- Missed runs: what happens after an outage or sleep.
- Failures: who reads them.

## Related guides and sources

- [What licenses do AI agents for Intune and Entra need?](/blog/licenses-for-ai-agents-in-intune-and-entra)
- [PowerShell vs Logic Apps vs AI agents](/blog/powershell-vs-logic-apps-vs-ai-agents)
- [How to find inactive, stale and orphaned devices in Intune](/blog/find-inactive-stale-orphaned-devices-intune)
- [OpenAdminOS vs Security Copilot agents in Intune](/compare/security-copilot-agents-intune)
- [Download OpenAdminOS](/download)

Microsoft sources, checked on 2026-12-31:

- [Security Copilot agents in Intune](https://learn.microsoft.com/en-us/intune/copilot/agents/)
- [Vulnerability Remediation Agent](https://learn.microsoft.com/en-us/intune/copilot/agents/vulnerability-remediation-agent)
- [Use the Vulnerability Remediation Agent](https://learn.microsoft.com/en-us/intune/copilot/agents/manage-vulnerability-remediation-agent)
- [Conditional Access Optimization Agent](https://learn.microsoft.com/en-us/entra/security-copilot/conditional-access-agent-optimization)
- [Set up and manage Security Copilot agents](https://learn.microsoft.com/en-us/copilot/security/agents-manage)
- [Security Copilot agent manifest](https://learn.microsoft.com/en-us/copilot/security/developer/agent-manifest)
- [Azure Automation schedules](https://learn.microsoft.com/en-us/azure/automation/shared-resources/schedules)
- [Azure Automation runbook execution](https://learn.microsoft.com/en-us/azure/automation/automation-runbook-execution)
- [Azure Automation authentication](https://learn.microsoft.com/en-us/azure/automation/automation-security-overview)
- [Logic Apps schedules](https://learn.microsoft.com/en-us/azure/logic-apps/concepts-schedule-automated-recurring-tasks-workflows)
- [Logic Apps Recurrence trigger](https://learn.microsoft.com/en-us/azure/connectors/connectors-native-recurrence)
- [Logic Apps managed identities](https://learn.microsoft.com/en-us/azure/logic-apps/authenticate-with-managed-identity)
- [Graph permissions reference](https://learn.microsoft.com/en-us/graph/permissions-reference)
- [Microsoft MCP Server for IT Admins](https://learn.microsoft.com/en-us/graph/mcp-server/overview)

OpenAdminOS is an independent project and is not made or endorsed by Microsoft.

## FAQ

### Can Security Copilot agents in Intune run on a schedule?

Custom agents can, through a trigger interval. For the Vulnerability Remediation Agent, Microsoft's setup page mentions scheduled runs and also says that an admin must start it manually. Check your tenant.

### How do I schedule an AI agent without a signed-in user?

Use an Azure Automation runbook or a Logic Apps workflow with a managed identity. To list Intune managed devices, the least privileged application permission is `DeviceManagementManagedDevices.Read.All`.

### Can Microsoft MCP Server for IT Admins run on a schedule?

Its overview lists no scheduler, so your MCP client must start the work. It supports delegated permissions only: requests run with the signed-in user's roles and the client's consented permissions.

### Does OpenAdminOS run schedules when the app is closed?

On installed macOS and Windows builds, yes, after you turn on the OS scheduler in Settings. Linux needs the app open. The computer must be on and awake, you must be signed in and the organization must be active.

### Can a scheduled agent change devices by itself?

Not in OpenAdminOS, where a person confirms every write. Microsoft says the Vulnerability Remediation Agent takes no action on devices. Your own runbook can change what its identity permits, unless an Intune policy such as Multi Admin Approval requires a person to approve. Give it read permissions only.
