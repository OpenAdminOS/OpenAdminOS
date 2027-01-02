---
status: published
title: "Microsoft Graph and AI agents: a practical model for Microsoft 365 admins"
seo_title: "Microsoft Graph AI: connect AI to Intune and Entra"
slug: "microsoft-graph-and-ai-agents"
description: "Three ways to connect AI to Microsoft Graph for Intune and Entra: Microsoft MCP Server for IT Admins, Lokka or OpenAdminOS. Scopes, writes and limits."
primary_keyword: "Microsoft Graph AI"
secondary_keywords:
  - "Microsoft Graph and AI agents"
  - "Microsoft Graph permissions"
  - "Microsoft 365 admin agents"
  - "Graph scopes"
  - "Intune automation"
updated_at: "2026-12-29"
linkedin_angle: "Microsoft Graph gives agents the tenant evidence. The runtime decides whether that evidence becomes a safe admin workflow or a black box."
---

# Microsoft Graph and AI agents: a practical model for Microsoft 365 admins

You can connect AI to Microsoft Graph in three ways: Microsoft's hosted MCP server, the Lokka MCP server, or a desktop app such as OpenAdminOS. In every case Graph supplies the tenant data, and the permissions granted to the app limit what the AI can read or change. With delegated access, the signed-in user's roles apply too. Start in a test tenant with read permissions only, and add a write permission when a specific change needs it.

Microsoft Graph is the control surface that makes Microsoft 365 admin agents useful. It provides the tenant evidence: users, devices, groups, policies, sign-ins, audit logs, app registrations, Intune records and security signals. The agent layer should declare which Graph permissions it needs, explain what evidence it read, and stop before any write changes the tenant.

We checked the facts about Microsoft's server on 2026-12-29 against Microsoft's overview and setup pages. The facts about Lokka and OpenAdminOS come from our comparison post, last checked on 2026-12-28. We make OpenAdminOS, and Microsoft does not endorse it.

## Ways to connect AI to Microsoft Graph

| Option | What it is | Entra and Intune | Before a write |
| --- | --- | --- | --- |
| Microsoft MCP Server for IT Admins | An MCP server that Microsoft hosts. You bring an AI client. It uses delegated permissions only. | Entra read and write. Intune read-only, without the Intune reporting APIs. | You confirm each write in your client. In clients without the required support, reads work and writes are denied. |
| Lokka 2.x | An MCP server that runs on your desktop. It is a personal project, not a Microsoft product, and it also reaches Azure Resource Manager. Sign-in can be interactive, app-only or a supplied token. | Read, and write if permissions are granted. | Optional guardrails, off by default. When on, model calls default to GET only. |
| OpenAdminOS | A desktop app with chat, agents and the model connection built in. It uses delegated permissions only. | Read in Chat. Writes go through write agents. | The run pauses at a diff. Destructive operations need a typed phrase. |

Lokka's FAQ recommends it for test environments and advises against production use. The first two are tools for an AI client that you bring. OpenAdminOS is the client, the model connection and the approval screen in one app. For the trade-offs, read [Microsoft MCP Server for IT Admins vs Lokka vs OpenAdminOS](/blog/microsoft-mcp-server-for-it-admins-vs-lokka-vs-openadminos). To connect Claude or GitHub Copilot to Microsoft's server and fix sign-in errors, read [How to set up Microsoft MCP Server for IT Admins](/blog/set-up-microsoft-mcp-server-for-it-admins).

Microsoft's server needs two Graph permissions on the app, `MCP.Server.Access` and `User.Read`, plus the Graph permissions your questions need. It runs each request with the signed-in user's permissions. Intune is read-only there, so a change such as retiring devices needs another route.

## Why Graph matters for agents

An AI agent without tenant evidence is just advice. It can explain general Microsoft 365 concepts, but it cannot answer what is happening in this tenant.

Microsoft Graph lets a workflow read the objects and events that admins already care about:

- Intune managed devices
- Entra users and groups
- Conditional Access policies
- Sign-in logs
- Directory audit logs
- Secure Score controls
- App registrations
- License assignments
- Device compliance state

That evidence makes agent output specific. "Several devices are stale" is vague. "These 12 corporate-owned Windows devices have not synced in 120 days, have no pending retire action, and have matching inactive Entra device records" is useful. For a read-only Defender example in Tenant Chat, see [How to summarize Defender alerts and incidents in read-only Chat](/blog/summarize-defender-alerts-incidents-read-only).

## The permission problem

Graph access is also the risk. Every agent that reads tenant data needs permissions. Some are narrow. Others expose high-value administrative context. Write permissions can change tenant state. Scopes are part of the product contract, not an implementation detail.

A credible admin agent should show:

| Permission detail | Why the admin needs it |
| --- | --- |
| Required Graph permissions | Shows which tenant data or operations the workflow needs |
| Read or write mode | Separates investigation from mutation |
| Incremental consent behavior | Makes it clear when a new agent needs additional consent |
| High-risk scopes | Flags permissions that deserve extra review |
| Connector egress | Shows whether results leave the app for Teams, tickets, email, or another service |

If the product waits until runtime to reveal broad access, the admin cannot make a good consent decision.

## The manifest should be visible

For an agent registry, the manifest should be the source of truth. It should answer:

- What is the agent called, and what does it do?
- Which Graph scopes does it need?
- Is it read-only or write-capable?
- Which model requirements does it have, and does it use local or hosted provider capabilities?
- Does it send output through connectors?
- What version is installed, and what app version does it require?

This turns a catalog of community agents into something an organization can review. The alternative is a marketplace of attractive descriptions and hidden behavior. That is not enough for tenant administration.

## A practical example: sign-in failure explanation

Take a sign-in failure explainer. The admin wants to know why a group of users failed to sign in during the last 24 hours. The agent might need sign-in logs, user records, app display names, device context, Conditional Access policy results and risk detail. Reading sign-in logs through Graph needs a Microsoft Entra ID P1 or P2 license, and risk details need P2.

The useful output is not a list of failures. It is clustering: failures by user, app, policy result and client app or device platform, a short explanation of the likely cause, and the next checks an admin should run. The value comes from correlation and explanation, and the workflow may need audit and policy data. Declare that before install or run.

For the evidence a failed sign-in explanation needs, how to read each Conditional Access result, and the two read-only OpenAdminOS agents that cover it, see [How to explain failed Entra sign-ins and Conditional Access results](/blog/explain-failed-entra-sign-ins-conditional-access).

## Mini-case: app registration review

Another useful Graph-backed agent is a dormant app registration review. The raw data is available through Graph, but the decision is rarely one field. An admin may need application owners, credential age, sign-in activity, redirect URI patterns, permission grants, publisher domain, and whether the app still has a business owner.

A well-scoped agent can read the application and sign-in evidence, then group findings:

- Apps with old client secrets and no recent sign-in activity.
- Apps with broad permissions but unclear ownership.
- Apps with redirect URIs that deserve manual review.
- Apps that look active and should be excluded from cleanup.

The agent should not delete or modify anything from that report. It should explain the evidence and produce a review queue. If a later write workflow exists, it should be a separate agent with a diff gate and a much narrower scope. That also gives a second admin a narrow question: does the evidence justify the proposed queue?

This is a design example. The current OpenAdminOS [Dormant app registrations agent](https://docs.openadminos.com/agents/dormant-app-registrations) reads app registration metadata with `Application.Read.All`. It does not check sign-in activity.

## Read agents and write agents are different products

Read agents and write agents may share the same runtime, but they should not feel the same to the admin.

Read agents collect evidence and produce a report. They do not change tenant state, and they can run autonomously once tenant and provider preflight pass.

Write agents collect evidence, prepare a proposed change, show the exact diff and wait for approval. Destructive operations require typed confirmation.

That distinction should be visible in the registry, the install flow and the run screen. An agent that can retire Intune devices or disable guest accounts should not be presented like a reporting tool.

## The model provider is also part of the Graph story

Once an agent reads Graph data, the next question is where that data goes. If the selected model runs on the admin's workstation, tenant evidence and prompts are processed there. If the provider is hosted, relevant tenant context may leave the device for that provider. With an MCP server, your AI client decides, and Microsoft says the client might store prompts and returned data. For a setup by setup comparison, see [where Microsoft Graph data goes with AI](https://www.openadminos.com/blog/does-ai-agent-for-intune-send-tenant-data-to-cloud).

Both modes can be valid. The mistake is treating them as equivalent. Label the provider near the run:

- Local provider: prompts and tenant data are processed on this device. In OpenAdminOS, public references you enable can still receive words from your question.
- Hosted provider: tenant context is sent to the selected model provider.
- Connector output: a report or notification is sent to the selected destination.

Graph data often contains operational detail about the tenant. Device names, user identifiers, policy names, sign-in locations, app registrations and remediation candidates can all be sensitive.

## Best practices for Graph-backed agents

1. Declare every required Graph permission, say whether it is delegated or app-only, and prefer the least privileged one that supports the workflow.
2. Separate read-only investigations from write-capable actions.
3. Explain why high-risk scopes are needed.
4. Keep Graph calls visible in logs or run details.
5. Use the active tenant context explicitly.
6. Stop before every write, and show before and after values where possible.
7. Process local-provider prompts on the device, and label every hosted provider, public reference and connector that can receive data.

If a product cannot answer these points, the issue is not the AI model. The issue is the runtime contract.

## Where OpenAdminOS fits

OpenAdminOS uses Microsoft Graph as the tenant data layer and treats the agent manifest as the review surface. Its design goals are an MSAL tenant connection, declared Graph scopes per agent, read and write classification, local-first model provider support, optional hosted providers with clear egress labeling, registry review before install, and diff confirmation before writes.

It does not suit every job. Exchange, SharePoint and Teams as services are planned and not available. If you want free-form Graph calls from a coding tool, an MCP server is the more direct route. OpenAdminOS does not need either MCP server, because it calls Microsoft Graph directly. Installers are on the [download page](/download).

## FAQ

### How can I use AI with Microsoft Graph?

Use an MCP server such as Microsoft MCP Server for IT Admins or Lokka with an AI client you already have, or use a desktop app such as OpenAdminOS that has the model connection built in. In each case, grant only the Graph permissions your questions need, and start with read access.

### Can Microsoft's MCP server change Intune?

No. As of 2026-12-29, Microsoft documents read-only access to Intune, without the Intune reporting APIs. It can read and write Entra objects such as users and groups, and the user confirms each write.

### Which Graph permissions does an AI agent need?

It depends on the question. Microsoft's server always needs `MCP.Server.Access` and `User.Read`. Add read permissions for your scenarios, such as `User.ReadBasic.All` for basic user profiles, `User.Read.All` for full profiles or `DeviceManagementManagedDevices.Read.All` for Intune devices. The Permissions section on each Graph API page lists what that call requires.

### Where does Graph data go when AI reads it?

That depends on the AI client, the model provider and any integrations. With an on-device model in OpenAdminOS, prompts and tenant data are processed on the device. Public references you enable can receive words from your question, and connectors or delivery rules you configure can send run reports. With a hosted provider, relevant tenant context is sent to that provider. Sign-in and Graph calls still go to Microsoft.

## Related guides and sources

- Setup and sign-in errors: `/blog/set-up-microsoft-mcp-server-for-it-admins`
- Three-way comparison: `/blog/microsoft-mcp-server-for-it-admins-vs-lokka-vs-openadminos`
- Short comparison page: `/compare/microsoft-mcp-server-for-it-admins`
- Read access and write access: `/blog/give-ai-agent-read-only-tenant-access-keep-write-separate`
- Questions without writing Graph queries: `/blog/ask-intune-entra-questions-plain-language-without-graph-queries`

Sources checked on 2026-12-29:

- Microsoft MCP Server for IT Admins, overview: `https://learn.microsoft.com/en-us/graph/mcp-server/overview`
- Microsoft MCP Server for IT Admins, get started: `https://learn.microsoft.com/en-us/graph/mcp-server/get-started`
- Lokka and OpenAdminOS facts: our comparison post above, last checked on 2026-12-28

OpenAdminOS is an independent project and is not made or endorsed by Microsoft or by the author of Lokka.

## Related reading

- Agent registry: `/registry`
- Trust model: `/trust-model`
- Intune use cases: `/use-cases/intune`
- LLM providers: `/llm-providers`

## LinkedIn draft

Microsoft Graph gives AI agents the tenant evidence.

That is also why the runtime matters.

For Microsoft 365 admins, an agent should show:

1. Which Graph scopes it needs
2. Whether it is read-only or write-capable
3. Which tenant is active
4. Where model prompts go
5. What happens before a write operation

The agent layer should not hide Graph permissions behind a friendly prompt.

It should make the workflow easier to review.
