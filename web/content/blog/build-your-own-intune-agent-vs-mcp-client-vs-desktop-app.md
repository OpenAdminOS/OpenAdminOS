---
status: published
title: "Build your own Intune agent, connect an MCP client or install a desktop app?"
seo_title: "Build an Intune agent, use MCP or install an app?"
slug: "build-your-own-intune-agent-vs-mcp-client-vs-desktop-app"
description: "Compare building a LangGraph Intune agent, connecting Claude Code to Microsoft's MCP server, or installing OpenAdminOS. Facts, limits and a choice guide."
published_at: "2026-12-29"
updated_at: "2026-12-29"
primary_keyword: "build your own Intune agent vs ready desktop app"
secondary_keywords:
  - "Claude Code Microsoft Graph MCP server"
  - "LangGraph Intune agent"
  - "Microsoft MCP Server for IT Admins Intune"
  - "AI agent approval before write Intune"
  - "Intune agent without coding"
---

# Build your own Intune agent, connect an MCP client or install a desktop app?

Build your own LangGraph agent if you need app-only runs, systems other tools do not cover, or your own approval rules. Connect Claude Code to Microsoft's MCP server if you want interactive Entra work and read-only Intune answers. Install OpenAdminOS if you want ready Intune agents with a diff before every write and no code to write.

We make OpenAdminOS, so check our claims as you would check anyone's. The facts below come from the sources listed at the end, checked on 2026-12-29. All three options change often.

## The three options in one table

| Question | Your own agent (LangGraph) | Claude Code with Microsoft's MCP server | OpenAdminOS |
| --- | --- | --- | --- |
| What you get | An orchestration runtime. You build the rest. | An AI client plus Microsoft's hosted MCP server for Entra and Intune | A desktop app with ready agents, chat and an agent builder |
| Intune changes | Whatever your code calls and your Graph permissions allow | None. Intune is read-only, without the Intune reporting APIs. | Through write agents, such as the offboarding agent |
| Runs without a signed-in user (app-only) | Possible if you build app authentication. Graph offers application permissions for some Intune calls. | No. Delegated permissions only. | No. Delegated permissions only. |
| Scheduled runs | You build the scheduler | Depends on your client. Scheduled reads need a valid existing sign-in and permissions. Entra writes need a person to confirm. | Built in, with an existing sign-in. Scheduled writes wait for a person. |
| Approval before a write | You write it, using interrupts and a checkpointer | The server asks the user to confirm each write | A diff on every write. Destructive operations need a typed phrase. |
| Where prompts go | Wherever your model call goes | To the model your client uses | On-device model, or a hosted model you choose |
| What you maintain | Everything except the LangGraph runtime | Client setup, consent and permission rules | Agent manifests you author yourself, if any |
| License and cost | LangGraph is MIT licensed. Model and hosting costs are yours. | No extra cost or separate license for the server. Limit of 100 requests per minute per user. | Free, open source under MIT. Public preview. |

All three options need the Microsoft licenses for the data they access. AI clients, hosted models and provider subscriptions can have their own costs.

## When to build your own agent

Good reasons exist. You need runs without a signed-in user. You work with systems that other tools do not cover. You have approval rules that no product offers.

LangGraph is a low-level orchestration framework and runtime for long-running, stateful agents. It gives you graphs of state, nodes and edges. It provides human-in-the-loop interrupts and a checkpointer that saves state so a run can pause and resume. It does not prescribe prompts or agent architecture.

It leaves a lot to you:

- Sign-in and token handling
- Graph calls
- Graph permissions
- Paging
- Throttling
- The approval screen

Approval must be enforced in code before the write call, not in the prompt. A prompt that says "ask first" is not a control. An interrupt needs a checkpointer and a thread ID. When the node resumes, it restarts from the beginning, so code before the `interrupt()` call runs again. Put the write after the approval, never before it.

## When to connect an MCP client

Microsoft MCP Server for IT Admins lets an AI client read and manage Entra data and read Intune data. For Claude Code, the Microsoft docs give this command:

`claude mcp add --transport http it-admin-mcp https://mcp.svc.cloud.microsoft/admin`

Then run `/mcp` in Claude Code, select `it-admin-mcp` and sign in. In each tenant, an administrator signs in first to grant admin consent. Claude Code supports Client ID Metadata Documents, so it needs no app registration. The first sign-in covers only `MCP.Server.Access` and `User.Read`. Reading Intune or changing Entra needs more delegated Graph permissions, for example through step-up consent.

Know the limits:

- Intune is read-only, and the Intune reporting APIs are excluded.
- Only delegated permissions are supported. Every request runs with the signed-in user's roles.
- Each user can make up to 100 requests per minute, and Graph throttling also applies.
- The user confirms each Entra write through elicitation, the MCP confirmation step, on protocol version 2026-07-28. The server denies writes if the client lacks that support or the connection falls back to an earlier version.
- Microsoft 365 APIs such as mail, files and Teams are not supported.

Claude Code permission rules can deny or ask per MCP tool. To block deletes, deny `mcp__it-admin-mcp__microsoft_graph_delete`. The same form works in an ask rule.

Your client decides where prompts go. Microsoft says the client might store prompts and returned data, so review its retention policy.

## When to install OpenAdminOS

OpenAdminOS is a desktop app for Windows, macOS and Linux. It ships ready agents for Intune, Entra and Defender. Agents use YAML manifests to declare their Graph scopes, read or write mode and model needs. Most use YAML alone, and three also include script files. You can draft your own agent inside the app without code. The app asks the active model to draft a manifest, validates it, and opens it for review before you save.

You choose the model. Choose an on-device model in Ollama or LM Studio to process prompts and tenant data on your computer. Ollama also offers cloud models, so check which one you select. Sign-in and Graph calls still go to Microsoft. Public references that you enable can receive words from your question, and delivery rules that you configure can send run reports. Hosted options include Anthropic through the Claude Code CLI. The app reuses your Claude Code login and stores no Anthropic API key.

Write safety is built in:

- Every write shows a diff and pauses for confirmation
- Write plans default to a cap of 100 actions, and a manifest can raise it to at most 1,000
- Dry run is available for write agents that you start manually
- Schedules are available for repeatable work

The limits are real:

- OpenAdminOS is in public preview.
- It uses delegated sign-in only, so it cannot do app-only runs. Schedules need an existing sign-in.
- Exchange, SharePoint and Teams as services are not available.
- Scheduled writes still wait for a person.
- On Linux, schedules run only while the app is open.

## Can you combine them?

Yes. OpenAdminOS has an optional local MCP gateway, off by default. When you turn it on, an external AI client can read one connected tenant and propose changes. You confirm each proposal in the app. That client can send the data it reads to its own model provider, so check its data handling first.

## How to choose

1. Must the agent run as an app, with no signed-in admin? If yes, build your own. The other two options use delegated sign-in only.
2. Do you need to change Intune settings? Microsoft's server cannot. A custom agent or OpenAdminOS can.
3. Do you have your own approval rules, or systems no tool covers? If yes, build your own. If the standard diff and typed confirmation are enough, use a ready app.
4. Do you want to write and maintain code? If not, choose between the MCP client for interactive Entra work and the desktop app for reviewed agents.

## Related guides and sources

- [How to build your own Microsoft 365 admin agent](/blog/how-to-build-your-own-microsoft-365-admin-agent)
- [Microsoft MCP Server for IT Admins vs Lokka vs OpenAdminOS](/blog/microsoft-mcp-server-for-it-admins-vs-lokka-vs-openadminos)
- [Compare OpenAdminOS with Microsoft MCP Server for IT Admins](/compare/microsoft-mcp-server-for-it-admins)
- [Download OpenAdminOS](/download)

Sources checked on 2026-12-29:

- [Microsoft MCP Server for IT Admins overview](https://learn.microsoft.com/en-us/graph/mcp-server/overview)
- [Get started with Microsoft MCP Server for IT Admins](https://learn.microsoft.com/en-us/graph/mcp-server/get-started)
- [Graph API: list managedDevices](https://learn.microsoft.com/en-us/graph/api/intune-devices-manageddevice-list?view=graph-rest-1.0)
- [LangGraph overview](https://docs.langchain.com/oss/python/langgraph/overview)
- [LangGraph persistence](https://docs.langchain.com/oss/python/langgraph/persistence)
- [LangGraph interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)
- [Claude Code permissions](https://code.claude.com/docs/en/permissions)
- [OpenAdminOS write confirmation](https://docs.openadminos.com/trust-model/write-confirmation)
- [OpenAdminOS repository](https://github.com/OpenAdminOS/OpenAdminOS)

OpenAdminOS is an independent project and is not made or endorsed by Microsoft, Anthropic or LangChain.

## FAQ

### Can I use Claude Code to change Intune settings through Microsoft's MCP server?

No. Microsoft documents Intune as read-only on this server, without the Intune reporting APIs. Claude Code can make confirmed writes to Entra objects. For Intune changes, use your own agent or a write agent in a tool built for it.

### Do I need to code to build an Intune agent?

With LangGraph, yes. You write the graph, the Graph calls and the approval step. OpenAdminOS lets you draft an agent in the app without code. You review the YAML manifest before you save it.

### Can a custom agent run without a signed-in admin?

It can, if you build it that way. Graph offers application permissions for some Intune calls, but you then own the sign-in, permissions and approval design. Microsoft's MCP server and OpenAdminOS use delegated permissions only.

### Does OpenAdminOS replace a custom agent?

Not always. It covers ready agents and no-code drafts for Intune, Entra and Defender. It does not offer app-only runs, and Exchange, SharePoint and Teams are not available as managed services. If you need either, a custom agent still fits.
