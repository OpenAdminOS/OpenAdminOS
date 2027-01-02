---
status: published
title: "Microsoft MCP Server for IT Admins vs Lokka vs OpenAdminOS: which one fits your tenant?"
seo_title: "Microsoft MCP Server for IT Admins vs Lokka vs OpenAdminOS"
slug: "microsoft-mcp-server-for-it-admins-vs-lokka-vs-openadminos"
description: "A dated, sourced comparison of three ways to use AI with Intune and Entra: Microsoft's hosted MCP server, the Lokka MCP server and the OpenAdminOS desktop app. Covers Intune writes, confirmation, licenses and where data goes."
published_at: "2026-12-28"
updated_at: "2026-12-28"
primary_keyword: "Microsoft MCP Server for IT Admins vs Lokka"
secondary_keywords:
  - "Lokka alternatives"
  - "best MCP server for Intune and Entra"
  - "Microsoft MCP Server for IT Admins alternative"
  - "is Lokka open source"
  - "Graph MCP server vs desktop admin app"
---

# Microsoft MCP Server for IT Admins vs Lokka vs OpenAdminOS: which one fits your tenant?

Choose Microsoft MCP Server for IT Admins if you already work in a supported AI client and mainly need Entra, with Intune read-only. Choose Lokka if you want one flexible MCP server for Microsoft Graph and Azure in a test environment. Choose OpenAdminOS if you want a desktop app with an on-device model of your choice, ready-made agents and Intune changes that stop at a diff.

The first two are MCP servers: they give tools to an AI client that you bring. OpenAdminOS is the client, the model connection and the approval screen in one app. We make OpenAdminOS, so check our claims the same way you would check anyone's. The facts below were read on 2026-12-28 from the sources listed at the end. They cover Microsoft's hosted server, Lokka 2.2.0 and the OpenAdminOS v0.8.1 desktop app. All three products change often.

## The comparison in one table

| Question | Microsoft MCP Server for IT Admins | Lokka 2.x | OpenAdminOS |
| --- | --- | --- | --- |
| What it is | MCP server hosted by Microsoft | MCP server that runs on your desktop | Desktop app with chat and agents |
| AI client | You bring one, such as Visual Studio Code | You bring any compatible MCP client | Built in |
| Entra | Read and write | Read, and write if permissions are granted | Read in Chat; writes through write agents |
| Intune | Read-only, without the Intune reporting APIs | Read, and write if permissions are granted | Read in Chat; writes through write agents |
| Azure Resource Manager | No direct calls; can request access for supported Azure resources | Yes | No |
| Before a write | The user confirms each write; clients without the required support are denied | Optional guardrails, off by default; when enabled, model calls default to GET only | The run pauses at a diff; destructive operations need a typed phrase |
| Sign-in | Delegated permissions only | Interactive, app-only (certificate or secret) or a supplied token | Delegated permissions only |
| Model | Whatever your client uses | Whatever your client uses | On-device model, or a hosted provider you choose |
| License and cost | No extra cost or separate license; Microsoft APIs Terms of Use | Free for personal and commercial use under its own license agreement; not open source | Free, open source under MIT |

## When Microsoft's server is the better choice

Microsoft MCP Server for IT Admins replaces Microsoft MCP Server for Enterprise. The old `/enterprise` endpoint is deprecated, and Microsoft asks you to move clients to `https://mcp.svc.cloud.microsoft/admin`. Older guides that describe a read-only server at the old address are out of date: the current server can also create, update and delete Entra objects.

It fits well when:

- Your work is mostly Entra: users, groups, applications, Conditional Access and sign-in logs.
- Your team already uses a client that Microsoft lists as supporting write actions.
- You want a server that Microsoft runs, with its calls visible in Microsoft Graph activity logs once you enable them.

Know these limits before you plan around it:

- Intune is read-only, and the Intune reporting APIs are excluded.
- Mail, files and Teams are not covered. Microsoft points to Work IQ MCP for those.
- Writes depend on the client. A client must support elicitation, the MCP confirmation step, on protocol version 2026-07-28. Otherwise the server denies the write.
- Only the global service is supported. The US Government L4 and L5 clouds and the China cloud are not available.
- Your client decides where prompts go. Microsoft says the AI client might store prompts and returned data, so review its retention policy.

## When Lokka is the better choice

Lokka is a personal project by Merill Fernando and not a Microsoft product. It exposes Microsoft Graph and Azure Resource Manager through one general tool, so it covers more ground than either of the other two. It also supports app-only sign-in with a certificate or secret. Microsoft's server and the OpenAdminOS desktop app both use the signed-in user's delegated permissions.

Two details matter when you evaluate it:

- Lokka 2.x is not open source. Its FAQ says that versions 0.3.0 and earlier were released under the MIT License, and that 2.x is free to use under its own license agreement, with source code that is not public. The older MIT code on GitHub is not the code that ships as 2.x.
- Lokka has guardrails, but they are off by default. You can turn them on in its settings to limit the HTTP methods, API paths or resources that the model can call. When enabled, they allow only GET by default. Lokka describes them as experimental, and requests you run yourself in its Graph Explorer are not blocked.

Lokka's own FAQ recommends it for test environments and says it should not be used in production.

## When OpenAdminOS is the better choice

OpenAdminOS puts chat, agent workflows and approval screens in one desktop app. You connect an on-device or hosted model.

- On-device model. Choose an on-device model in Ollama or LM Studio to process prompts and tenant data on your computer. Check the model you pick, because Ollama also offers cloud models. Public references that you enable can receive words from your question. With a hosted provider, the app states where data goes before anything is sent.
- Intune changes. Write agents can change Intune. For example, the offboarding agent identifies stale devices, shows the proposed retirements and asks you to type `OFFBOARD` followed by the device count and `DEVICES`.
- Repeatable work. Agents declare their Graph scopes and read or write mode in a manifest that you can read before you run them. They can also run on a schedule. Scheduled runs need an existing sign-in and permissions that were already granted, and on Linux they run only while the app is open. A scheduled write still waits for your confirmation.

Microsoft does not support OpenAdminOS. Exchange, SharePoint and Teams are planned as services but not available. The desktop app does not manage Azure resources, and it calls Graph only with the signed-in user's delegated permissions. If you want free-form Graph calls from a coding tool, an MCP server is the more direct route.

## Can you use them together?

Yes. They are separate tools, and each has its own sign-in and consent. One possible setup is Microsoft's server for Entra questions in the client you already use, and OpenAdminOS for on-device model work and reviewed Intune changes.

OpenAdminOS calls Microsoft Graph directly and does not need either MCP server. It also includes its own local MCP gateway, which is off by default. When you turn it on, an external AI client can read one connected tenant and propose changes, and you still confirm each proposal in the app. That client can send the tenant data it reads to its own hosted model provider, so review its data-handling settings before you connect it.

## How to choose in four questions

1. Do you need to change Intune? Microsoft's server cannot. Lokka can if you grant the permissions. OpenAdminOS can through write agents.
2. Must prompts stay on your computer? With the MCP servers, that depends on your client and its model. In OpenAdminOS, choose an on-device model and turn off public references that send search terms.
3. Do you need Azure Resource Manager or app-only sign-in? Lokka supports both.
4. Do you need open source code to review? OpenAdminOS is under MIT. Lokka 2.x can be inspected as a published package, but its source is not public.

Whichever you pick, start in a test tenant with read permissions only. Add a write permission when you have a specific change that needs it.

## Related guides and sources

- Read access and write access: `/blog/give-ai-agent-read-only-tenant-access-keep-write-separate`
- Local models: `/blog/use-local-llm-ollama-with-microsoft-graph`
- Building your own agent instead: `/blog/build-your-own-intune-agent-vs-mcp-client-vs-desktop-app`
- Installers: `/download`

Sources checked on 2026-12-28:

- Microsoft MCP Server for IT Admins, overview: `https://learn.microsoft.com/en-us/graph/mcp-server/overview`
- Microsoft MCP Server for IT Admins, setup and supported clients: `https://learn.microsoft.com/en-us/graph/mcp-server/get-started`
- Lokka FAQ: `https://lokka.dev/docs/faq`
- Lokka interactive apps and guardrails: `https://lokka.dev/docs/apps`
- Lokka 2.2.0 package and license: `https://registry.npmjs.org/@merill/lokka/2.2.0`
- OpenAdminOS repository: `https://github.com/OpenAdminOS/OpenAdminOS`
- OpenAdminOS write confirmation: `https://docs.openadminos.com/trust-model/write-confirmation`
- OpenAdminOS authentication: `https://docs.openadminos.com/trust-model/authentication`

OpenAdminOS is an independent project and is not made or endorsed by Microsoft or by the author of Lokka.

## FAQ

### What are the alternatives to Lokka for Microsoft Graph?

For Entra, and for reading Intune, Microsoft MCP Server for IT Admins is the first-party option. If you want a desktop app instead of an MCP server, OpenAdminOS covers Intune, Entra and Defender with an on-device or hosted model. For Azure Resource Manager or general app-only Graph access, Lokka is the option among these three.

### Is Lokka open source?

Not since version 2.0. Lokka 2.x is free for personal and commercial use under its own license agreement, and its source code is not public. Versions 0.3.0 and earlier remain available under the MIT License. This was checked on 2026-12-28.

### Can Microsoft MCP Server for IT Admins change Intune settings?

No. As of 2026-12-28, Microsoft documents read-only access to Intune, without the Intune reporting APIs. Its write tools apply to Entra, and the user confirms each write.

### Does Microsoft MCP Server for IT Admins cost extra?

No. Microsoft says it does not cost extra or need a separate license. You still need licenses for the data you access, and your AI client or model can have its own cost.

### Do I need an MCP server to use OpenAdminOS?

No. OpenAdminOS signs in to Microsoft and calls Microsoft Graph directly. Its own MCP gateway is optional and off by default.
