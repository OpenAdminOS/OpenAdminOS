---
status: published
title: "What licenses do AI agents for Intune and Entra need?"
seo_title: "Licenses for AI agents in Intune and Entra explained"
slug: "licenses-for-ai-agents-in-intune-and-entra"
description: "Which licenses Security Copilot agents, Microsoft's MCP server and OpenAdminOS need for Intune and Entra data, and what the AI itself costs in SCUs."
published_at: "2026-12-30"
updated_at: "2026-12-30"
primary_keyword: "licenses for AI agents in Intune"
secondary_keywords:
  - "Security Copilot agents Intune license"
  - "Security Copilot SCU pricing"
  - "Is Security Copilot included in Microsoft 365 E5"
  - "Entra ID P1 for AI agent"
  - "Intune Plan 1 requirement"
---

# What licenses do AI agents for Intune and Entra need?

Every AI tool needs the Microsoft license for the tenant data it reads, such as Intune Plan 1 or Entra ID P1 or P2. The AI itself costs extra in some tools. Security Copilot agents use security compute units (SCUs), which Microsoft 365 E5 and E7 partly include. Microsoft's MCP server has no extra cost. OpenAdminOS uses no SCUs. You choose the model, and a hosted provider may charge for it.

We make OpenAdminOS. We checked the facts below against Microsoft's pages on 2026-12-30. This is not licensing advice. Confirm your case with Microsoft or your reseller.

## The short comparison

| Option | What you pay for the AI | Microsoft licenses for the data |
| --- | --- | --- |
| Vulnerability Remediation Agent (Intune, public preview) | SCUs in Security Copilot | Intune Plan 1, Security Copilot with enough SCUs, and Defender Vulnerability Management (through Defender for Endpoint P2 or the standalone product) |
| Conditional Access Optimization Agent (Entra) | SCUs. A run uses less than one on average, says Microsoft. | At least Entra ID P1. Risk-based suggestions need P2. Device-based controls need Intune licenses. |
| Identity Risk Management Agent (Entra, preview) | SCUs. A run uses less than one on average, says Microsoft. | Its setup page says at least Entra ID P2 |
| Microsoft MCP Server for IT Admins | Nothing for the server. Your AI client may have its own cost. | The licenses for the data you access |
| OpenAdminOS | Nothing for the app. The model you select may cost money. | The licenses for the data you read |

The Vulnerability Remediation Agent creates its own agentic user in Entra. Microsoft says that user must be licensed unless your tenant allows admins without an Intune license.

Microsoft's Entra agent overview lists Entra Agent ID, not P2, as the license for the Identity Risk Management Agent. Check both pages.

## How Security Copilot capacity works

Microsoft 365 E5 and E7 include 400 SCUs per month for every 1,000 paid user licenses, up to 10,000 SCUs per month. The amount scales below 1,000 licenses: 400 licenses give 160 SCUs. The allocation resets monthly and does not roll over.

The rollout is phased. Eligible tenants get Security Copilot automatically, but your organization still sets up each agent. To check whether your tenant is enabled, look for:

- Notifications in the Microsoft 365 admin center for roles such as Global Administrator, Message Center Reader, Security Admin and Intune Admin
- In-product banners in the Defender, Purview, Entra and Intune portals or the standalone Security Copilot portal

Without E5 or E7, you provision at least one SCU, billed per hour. Unused SCUs expire at the end of the hour. Overage SCUs are billed as used.

Microsoft's pricing page example, retrieved 2026-12-30, uses $4 per provisioned SCU and $6 per overage SCU. Microsoft calls its prices estimates.

Microsoft says usage beyond the inclusion will be throttled at a future date, with a $6 per SCU pay as you go option.

The inclusion does not cover everything. Some agents need products outside E5 and E7, and Microsoft says those are not covered.

## Which license does each admin question need?

| Question | Data | License | OpenAdminOS agent |
| --- | --- | --- | --- |
| Which devices are non-compliant or stale? | Intune managed devices | An active Intune license for the tenant. Users and devices that benefit from Intune must also be licensed, including access through an API. Entra tier: free. | Compliance overview, Find inactive devices |
| Why do sign-ins fail? | Sign-in logs through Graph | Entra ID P1 or P2 | Sign-in failure explainer |
| Which Conditional Access policies exist? | Conditional Access policies | Entra ID P1. Microsoft 365 Business Premium also includes Conditional Access features. After a license expires, Microsoft still lets you view and delete existing policies. | Conditional Access explainer |
| Which guests have not signed in? | The `signInActivity` user property | Entra ID P1 or P2 | Stale guest cleanup |
| Which users are risky? | Risky users through Graph | Entra ID P2 | Risky user triage |
| Which Secure Score actions matter most? | Secure Score | No separate Secure Score license, per our Defender docs. Microsoft shows recommendations for the supported products you license. | Secure Score prioritizer |

There is a trap in the sign-in row. The Entra admin center shows sign-in logs on Entra ID Free. Reading the same logs through Graph, which is what an agent does, needs P1 or P2. Microsoft's signIn page says you must have a P1 or P2 license to download sign-in logs by using the Graph API. The [sign-in guide](/blog/explain-failed-entra-sign-ins-conditional-access) covers roles and retention.

## Does the admin need an Intune license?

Not always. Microsoft says administrators can sign in to and manage Intune without an Intune license. This is on by default for tenants created after July 2021. Older tenants must turn on **Allow access to unlicensed admins**, and Microsoft says that setting can't be undone. Admins who get their role through a nested security group still need an Intune license.

It covers the Intune admin center and does not replace licenses for other features. We did not test it with OpenAdminOS, and Microsoft's page does not say that it applies to Graph apps.

## What OpenAdminOS needs

OpenAdminOS is free and MIT licensed. It uses no SCUs. You pick the model: one on your device, or a hosted provider with its own account, subscription and limits. Azure OpenAI uses your own deployment.

Each agent shows the Entra tier it needs, and the app reads your tenant's licenses to badge agents that need P1 or P2. It does not replace Microsoft's license requirements. What it can read also depends on your permissions and on what Microsoft Graph returns.

One limit: OpenAdminOS has no equivalent to the Vulnerability Remediation Agent.

## How to check what you have

1. In the Intune admin center, select **Tenant administration** > **Tenant status**. The **Tenant details** tab shows the MDM authority, total licensed users and total Intune licenses.
2. In the Azure portal, select **Microsoft Entra ID** > **Overview**. Under **Basic information**, view your license.
3. Look for the Security Copilot notifications and banners listed above.
4. In the Security Copilot portal, a Copilot owner can select **Home menu** > **Owner settings** > **Usage monitoring** to see SCU use.
5. Read the prerequisites on Microsoft's page for each agent.

## Related guides and sources

- [OpenAdminOS vs Security Copilot agents in Intune](/compare/security-copilot-agents-intune)
- [Microsoft MCP Server for IT Admins vs Lokka vs OpenAdminOS](/blog/microsoft-mcp-server-for-it-admins-vs-lokka-vs-openadminos)
- [How to explain failed Entra sign-ins](/blog/explain-failed-entra-sign-ins-conditional-access)
- [LLM providers](/llm-providers)
- [Download OpenAdminOS](/download)

Microsoft sources, checked on 2026-12-30:

- [Security Copilot for Microsoft 365 E5 and E7](https://learn.microsoft.com/en-us/copilot/security/security-copilot-inclusion)
- [Security Compute Units and capacity](https://learn.microsoft.com/en-us/copilot/security/security-compute-units-capacity)
- [Manage SCU usage](https://learn.microsoft.com/en-us/copilot/security/manage-usage)
- [Security Copilot pricing](https://www.microsoft.com/en-us/security/pricing/microsoft-security-copilot)
- [Vulnerability Remediation Agent](https://learn.microsoft.com/en-us/intune/copilot/agents/vulnerability-remediation-agent)
- [Conditional Access Optimization Agent](https://learn.microsoft.com/en-us/entra/security-copilot/conditional-access-agent-optimization)
- [Identity Risk Management Agent](https://learn.microsoft.com/en-us/entra/id-protection/identity-risk-management-agent-get-started)
- [Security Copilot agents in Entra](https://learn.microsoft.com/en-us/entra/security-copilot/entra-agents)
- [Microsoft Intune licensing](https://learn.microsoft.com/en-us/intune/fundamentals/licensing)
- [Conditional Access overview](https://learn.microsoft.com/en-us/entra/identity/conditional-access/overview)
- [Access Entra activity logs](https://learn.microsoft.com/en-us/entra/identity/monitoring-health/howto-access-activity-logs)
- [Graph: signIn resource](https://learn.microsoft.com/en-us/graph/api/resources/signin?view=graph-rest-1.0)
- [Microsoft Secure Score](https://learn.microsoft.com/en-us/defender-xdr/microsoft-secure-score)
- [Graph: list managedDevices](https://learn.microsoft.com/en-us/graph/api/intune-devices-manageddevice-list?view=graph-rest-1.0)
- [Graph: list users](https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0)
- [Graph: riskyUser](https://learn.microsoft.com/en-us/graph/api/resources/riskyuser?view=graph-rest-1.0)
- [Microsoft MCP Server for IT Admins](https://learn.microsoft.com/en-us/graph/mcp-server/overview)

OpenAdminOS is an independent project and is not made or endorsed by Microsoft.

## FAQ

### Which licenses do Security Copilot agents in Intune need?

For the Vulnerability Remediation Agent, Microsoft lists Intune Plan 1, Security Copilot with enough SCUs and Defender Vulnerability Management. The agent's own agentic user also needs a license unless your tenant allows admins without an Intune license.

### Is Security Copilot included in Microsoft 365 E5?

Yes, with a monthly SCU allowance. E5 and E7 include 400 SCUs per month for every 1,000 paid user licenses, up to 10,000. The rollout is phased.

### Can I use an AI agent for Intune without Security Copilot?

Yes. Microsoft's MCP server has no extra cost and can read Intune data. OpenAdminOS runs its own agents with a model you choose. Both need the Microsoft licenses for the data they read.

### Do I need Entra ID P1 for an Intune AI agent?

Not for basic Intune device data. The tenant needs an active Intune license, and the users and devices that benefit from Intune must be licensed. Sign-in logs through Graph, Conditional Access and `signInActivity` need P1 or P2.

### Is OpenAdminOS free?

Yes. It is open source under the MIT license and uses no SCUs. A hosted model provider may charge for its own use.
