---
status: published
title: "How to ask questions about your Intune and Entra tenant in plain language, without writing Graph queries"
seo_title: "Ask Intune and Entra questions in plain language"
slug: "ask-intune-entra-questions-plain-language-without-graph-queries"
description: "How to ask an Intune and Entra tenant questions in plain language with read-only Tenant Chat in OpenAdminOS, what the What ran trace shows, and where the answers stop being reliable."
published_at: "2026-12-26"
updated_at: "2026-12-26"
primary_keyword: "ask Intune questions in plain language"
secondary_keywords:
  - "natural language Intune queries"
  - "ask Entra questions without Graph queries"
  - "Intune chat read-only"
  - "query Intune without PowerShell"
  - "Tenant Chat What ran trace"
---

# How to ask questions about your Intune and Entra tenant in plain language, without writing Graph queries

Connect your tenant to OpenAdminOS, open Tenant Chat and type the question the way you would say it to a colleague, for example "Which devices have not synced in 30 days?". Chat makes a small number of bounded, read-only Microsoft Graph calls as your signed-in admin account, then explains what came back. It never changes the tenant, and each answer keeps a **What ran** trace that shows which tools were called and what they returned. The answer is a lead to check against that trace, not a verdict.

This guide follows the OpenAdminOS documentation as read on 2026-12-26. Features change, so check the linked documentation pages for the current behavior.

## What you need first

Chat answers against the active tenant, so there are a few preconditions.

- **A connected tenant.** For tenant questions, if no tenant is connected or the session has expired, Chat cannot start a run.
- **The service connected.** Chat reads only from the parts you consented to. If a question needs a service that is not connected, Chat says so, for example "Defender is not connected for this tenant. Add it in Connections.", and does not call Microsoft Graph or ask for consent.
- **A model.** Chat uses the active provider, which can be a local model or a hosted one. See the data section below.

Sign-in uses delegated permissions only, so every call runs as you. The scopes consented for the app and your own roles both have to allow a read before Microsoft returns data. The authentication documentation gives an example: an Intune administrator limited by scope tags sees the same limited set of devices and policies in OpenAdminOS as in the Intune admin center.

## Questions you can type

The service reference pages list example questions for each part of a service. These are taken from them.

| Area | Example questions |
| --- | --- |
| Intune devices | Which devices have not synced in 30 days? Why is this device noncompliant? Which configuration profiles are assigned to All devices? |
| Intune apps | Which apps are required for all users? Which app protection policies apply to iOS? |
| Intune assignments | Which groups is this policy assigned to? Which devices belong to members of the Sales group? |
| Entra users and roles | Which guests have not signed in for 90 days? Which users have no licence assigned? Who holds the Global Administrator role? |
| Entra policies and sign-ins | Which Conditional Access policies exclude break-glass accounts? Why did this user's sign-in fail? What changed in the directory yesterday? |
| Entra apps and devices | Which app registrations have credentials that expire this month? Which Entra devices have been inactive for 90 days? |
| Defender | Which high severity incidents are still open? Which Secure Score actions would raise the score most? |

Questions that imply a change, such as "retire these devices", are answered as questions about current state and are not carried out. To change the tenant you install and run a write agent, which pauses for diff confirmation, with a typed phrase for destructive operations. For how that boundary works, see [How to give an AI agent read-only access to your tenant and keep write access separate](https://www.openadminos.com/blog/give-ai-agent-read-only-tenant-access-keep-write-separate).

## What happens when you press enter

Chat does not write free-form Graph queries. It calls a small set of read-only tools. Tool progress streams while the answer is built, and the model then explains the result in plain language. Two behaviors are worth knowing:

- **Bounded calls.** The tools are a small fixed set and all of them are read-only. Chat does not free-form Graph queries.
- **A deterministic fallback.** When the model cannot produce a grounded answer, Chat falls back to a deterministic response instead of guessing.

Chat can also read the tenant drift timeline through the read-only `query_drift` tool to answer questions about recorded configuration changes computed from local cache snapshots. See [Changes and drift](https://docs.openadminos.com/features/changes) for how that history is recorded.

## Read the What ran trace

Every run persists a **What ran** trace. It lists which tools were called and what they returned. Use it as the first check on any answer that you plan to act on.

- Did the call match the question? If you asked about iOS app protection and the trace shows Android policies, the answer is about something else.
- Was the result complete or limited? Your own roles, including Intune scope tags, can narrow what a call returns, and a narrower result still reads like an answer.
- Does the number in the explanation match the number in the tool result? The trace is the evidence. The sentence around it is the model's summary of that evidence.

## How this differs from writing the query yourself

Writing a Graph request or a PowerShell script by hand gives you an exact, repeatable query. You pick the endpoint, the filter and the properties, and the result is the same each time you run it. It also needs you to know the endpoint, the property names, how paging and permissions work, and how to join results from more than one call.

Chat trades some of that exactness for speed. You describe the question, the app picks from its bounded tools, and a model writes the explanation. The consequences:

- You do not need to know the endpoint or property names for the questions it covers.
- The wording of your question can change which tools are called, so check the trace instead of assuming.
- A hand-written script is still the better choice for a deterministic export you will run on a schedule or hand to someone else.
- Chat is not the right place for a change. It is read-only by design.

When a question maps to an installed agent, Chat can show a dismissible hint pointing to that agent. The hint is matched locally by keywords and synonyms. It never installs or runs anything on its own.

## Across more than one tenant

The default scope is the active tenant. When a prompt asks for all tenants, every connected tenant, selected tenants or all customers, OpenAdminOS opens a scope review before it refreshes cached Graph data or builds a model prompt. The review shows the resolved tenant list, the planned Graph resources, cache freshness, the provider and model, missing scopes, expired sessions and any tenant that will be skipped. One expired or failed tenant does not fail the whole answer, and failed and skipped tenants stay visible in the result. With a hosted provider, OpenAdminOS also requires a fresh batch confirmation naming the selected tenants and provider before retrieved tenant context is sent. For details, see [Multi-tenant Chat](https://docs.openadminos.com/features/multi-tenant-intune-chat).

## Where your data goes

Chat uses the active LLM provider. When a local model is used, tenant data and prompts stay on the device. With a hosted provider, OpenAdminOS shows the hosted-provider data-flow message before tenant context is sent. In both cases the Graph calls go from your device to Microsoft. For the full list of requests the app makes, see [Does an AI agent for Intune send your tenant data to the cloud?](https://www.openadminos.com/blog/does-ai-agent-for-intune-send-tenant-data-to-cloud). For running a local model, see [How to use a local LLM such as Ollama with Microsoft Graph](https://www.openadminos.com/blog/use-local-llm-ollama-with-microsoft-graph).

## Limits to keep in mind

- **Read-only.** Chat never performs Graph writes and never triggers connector delivery.
- **Bounded.** It can only answer what its tools can read. When the model cannot produce a grounded answer, Chat falls back to a deterministic response instead of guessing.
- **Your access, not more.** Answers depend on the scopes consented for the app and on your own roles. A user without an admin role cannot read admin data through the app, even after an administrator consented.
- **Models can be wrong.** A model can misread evidence or summarize it badly. Check the trace before you act on a number or a name.
- **Tenant text is data.** Names and descriptions in the tenant can contain instructions written by someone else. OpenAdminOS marks that content as untrusted data in prompts. The documentation says this reduces the risk of prompt injection and is not a guarantee.
- **Freshness across tenants.** In multi-tenant Chat, the scope review shows cache freshness before the run. Read it when the answer needs current data.

## Checklist for a good question

- Name the object: devices, a specific policy, a group, a user.
- Add a window when time matters, such as 30 days or this month.
- Ask for state, not for a change.
- Open the **What ran** trace and confirm the tools match the question.
- Compare one or two items from the answer with the Intune or Entra admin center before you act.
- If the answer says a service is not connected, add it in Connections instead of rewording the question.

For a worked read-only example, see [How to summarize Defender alerts and incidents in read-only Chat](https://www.openadminos.com/blog/summarize-defender-alerts-incidents-read-only). The Chat reference is at [docs.openadminos.com/features/intune-chat](https://docs.openadminos.com/features/intune-chat), the roles to use for daily reading are at [docs.openadminos.com/services/roles](https://docs.openadminos.com/services/roles), and the installers are at [/download](https://www.openadminos.com/download).

OpenAdminOS is an independent project and is not made or endorsed by Microsoft.

## FAQ

### How do I ask questions about my Intune and Entra tenant in plain language without writing Graph queries?

Connect your tenant in OpenAdminOS, open Tenant Chat and type the question, for example "Which devices have not synced in 30 days?". Chat makes bounded, read-only Microsoft Graph calls as your signed-in account and explains the result. Open the **What ran** trace to see which tools were called and what they returned.

### Can Tenant Chat change anything in my tenant?

No. Chat is read-only. It never performs Graph writes and never triggers connector delivery. A question that implies a change is answered as a question about current state. Changes go through a write agent, which pauses for diff confirmation, with a typed phrase for destructive operations.

### What does the What ran trace show?

Each run keeps a trace of which tools Chat called and what they returned. Use it to confirm that the answer came from the right data, and to see when a result was limited.

### Can Chat see more than I can see in the Intune admin center?

No. Calls run as the signed-in admin, and Microsoft grants a request only when both the consented scopes and your own roles allow it. An account limited by scope tags sees the same limited set in OpenAdminOS as in Intune.

### Can the answer be wrong?

Yes. A model can misread or oversimplify the evidence. When the model cannot produce a grounded answer, Chat falls back to a deterministic response, but that does not make every answer correct. Check the trace and spot-check in the admin center before you act.

### Does my tenant data leave my computer when I ask a question?

The Graph calls go from your device to Microsoft. When a local model is used, tenant data and prompts stay on the device. With a hosted provider, the prompt and tenant context go to that provider, and the app shows a data-flow message before they are sent.
