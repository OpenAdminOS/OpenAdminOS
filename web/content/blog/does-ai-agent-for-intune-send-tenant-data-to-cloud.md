---
status: published
title: "Does an AI agent for Intune send your tenant data to the cloud?"
seo_title: "Does an Intune AI agent send tenant data to the cloud?"
slug: "does-ai-agent-for-intune-send-tenant-data-to-cloud"
description: "Graph calls always go to Microsoft. Whether an AI service also gets tenant data depends on the model, client and integrations. Compare five setups."
published_at: "2026-12-25"
updated_at: "2026-12-31"
primary_keyword: "AI agent for Intune tenant data cloud"
secondary_keywords:
  - "do I need an LLM API to use an AI admin agent"
  - "does an AI agent send my data to the cloud"
  - "local AI agent Intune privacy"
  - "Intune AI agent data residency"
  - "use AI on Microsoft Graph data without sending tenant data to the cloud"
  - "OpenAdminOS network calls"
  - "hosted vs local LLM tenant data"
---

# Does an AI agent for Intune send your tenant data to the cloud?

Your tenant data already sits in Microsoft's cloud, and Microsoft Graph calls always go to Microsoft. What you can control is whether a separate AI service also receives it. That depends on where the model runs and what your client and integrations send. With a hosted model, the Graph results in the prompt go to that provider. With a model on your own hardware, the prompt is processed there.

We make OpenAdminOS, a free MIT-licensed desktop app that works with either kind of model. This page compares the common setups, then lists what OpenAdminOS itself sends. We checked the vendor documentation on 2026-12-31. Product behavior is described for release 0.8.1.

## Where Microsoft Graph data goes in five AI setups

| Setup | Where the model runs | Who receives Graph results | Source |
| --- | --- | --- | --- |
| Microsoft MCP Server for IT Admins with an AI client | Wherever the AI client's model runs. The MCP server itself is hosted by Microsoft | The AI client, and its model when the client includes the results in a prompt. Microsoft says the client might store prompts and returned data, and tells you to review its policies | [Microsoft Learn](https://learn.microsoft.com/en-us/graph/mcp-server/overview) |
| Lokka with an AI client | Wherever the AI client's model runs. In the documented setup, the client starts Lokka as a local process | The AI client, and its model when the client includes the results in a prompt | [Lokka README](https://github.com/merill/lokka) |
| Your own script with a local model | On your hardware, for example with Foundry Local, LM Studio or Ollama with a local model | Your script and the local runtime | [Foundry Local](https://learn.microsoft.com/en-us/azure/foundry-local/what-is-foundry-local), [Ollama](https://docs.ollama.com/faq), [LM Studio](https://lmstudio.ai/docs/app/offline) |
| Security Copilot | In Azure datacenters | The Security Copilot service, which stores and processes it as Customer Data. Microsoft says that data you opt in to share with Microsoft is not shared with OpenAI | [Microsoft Learn](https://learn.microsoft.com/en-us/copilot/security/privacy-data-security) |
| OpenAdminOS | On your computer, or at the hosted provider you select | The app on your computer. A hosted provider also receives the prompt and tenant context, with recognized identifiers replaced by default | [Local-first](https://docs.openadminos.com/trust-model/local-first), [Hosted providers](https://docs.openadminos.com/trust-model/hosted-providers) |

### A local MCP server does not keep data local by itself

An MCP server returns tool results to the AI client, and the client decides what goes into the model's prompt. If it puts Graph results in a prompt for a hosted model, that provider receives them, even when the MCP server runs on your computer. Check both where the server runs and where the client's model runs. See the [MCP architecture overview](https://modelcontextprotocol.io/docs/learn/architecture) for local and remote servers.

## How to keep Graph data away from a hosted model

1. Pick a model that runs on your hardware and check that it is not a cloud model. Ollama can run cloud models, and `OLLAMA_NO_CLOUD=1` turns its cloud features off after a restart.
2. Use a client or app that sends prompts only to that model. Check how it handles Graph results before they reach the model.
3. Request delegated, read-only Graph permissions and only the properties you need.
4. Check the other exits: hosted voice, telemetry, web search tools, report delivery and other paired clients. Turning off Ollama cloud features also turns off its web search.
5. Confirm with outbound network logs or a firewall that only the Microsoft sign-in and Graph endpoints and the hosts you expect are contacted.

Fully offline is not possible for live tenant data, because sign-in and Graph need a connection.

## What OpenAdminOS sends, by component

| Component | Where tenant data goes |
| --- | --- |
| Microsoft Graph calls | From your device to Microsoft, signed in as you. OpenAdminOS uses delegated permissions only, and sends the sign-in token only to Microsoft |
| Local model | Prompts and responses are processed on this device |
| OpenAI voice in Nova (optional, needs your own API key) | Audio, tenant answers you share, public research queries, your instructions and the organization's confirmed notes go to OpenAI, even when the reasoning model is local |
| Hosted model | To the provider you selected. The app names the destination before tenant context is sent and replaces recognized identifiers by default |
| Run history, cache, settings | Stored on your device in a local database. Secrets use the operating system's secure storage |
| Telemetry | No tenant-content, prompt, run-result or crash-report telemetry |
| Delivery connectors you configure | Run reports go to the service you chose, such as Teams, Slack or Outlook |
| AI clients you pair with the local MCP gateway (off by default) | To the paired client, which can pass results to its own model provider |
| Public references you enable | A filtered query based on your current question goes to the reference host, not Graph or cache data |

The rest of this page expands each row.

## Microsoft Graph: the data comes from Microsoft

An agent for Intune reads data from your tenant, so the app has to call Microsoft Graph. OpenAdminOS signs in with MSAL using the OAuth 2.0 authorization code flow with PKCE, in your system browser, on Microsoft's own sign-in page. It is a public client with no client secret, and it requests delegated permissions only. Every call runs as the signed-in admin, so the effective access is the intersection of the scopes consented for the app and the admin's own roles.

The Microsoft Graph token cache is stored on your device and encrypted with the operating system's secure storage: Keychain on macOS, DPAPI on Windows and libsecret on Linux. For a security review of the client type, the two ways to connect and how to revoke consent, see [Does an AI admin app need a client secret or application permissions in your tenant?](https://www.openadminos.com/blog/does-ai-admin-app-need-client-secret-or-application-permissions).

## The model: local or hosted

This choice decides where the prompt goes. When you ask about your tenant, the prompt can include evidence such as device names, policy names or sign-in records, so treat it as tenant data. Voice in Nova has its own provider setting.

| Provider | Local or hosted | Where prompts go |
| --- | --- | --- |
| Ollama | Local | Stay on this device for local models |
| LM Studio | Local for models on this device | Stay on this device when the selected model runs here. LM Studio's own [LM Link](https://lmstudio.ai/docs/developer/core/lmlink) feature can serve local requests from another computer |
| Lemonade | Local | Stay on this device. Models Lemonade routes to a cloud API are not offered |
| Apple Foundation Models (compatible Macs) | Local | Stay on this device through Apple's on-device framework |
| Ollama Cloud models | Hosted | Forwarded by the local Ollama server to Ollama Cloud. OpenAdminOS labels these models as hosted |
| OpenAI through the Codex CLI | Hosted | Sent to OpenAI through your Codex account |
| Anthropic through the Claude Code CLI | Hosted | Sent through your Claude Code login. The location depends on your account |
| GitHub Copilot CLI | Hosted | Sent through GitHub Copilot to the selected model service; with Copilot Fusion, GitHub picks the models per prompt and several can receive it |
| Google Gemini CLI | Hosted | Sent to Google |
| Azure OpenAI | Hosted | Sent to your configured Azure OpenAI resource. OpenAdminOS stores one encrypted key locally |

Two rules from the documentation matter here. First, on a device without a managed policy, you choose a hosted provider yourself: the first-run scan puts models on this device first, then lists signed-in tools with a note about where prompts go, and you select a hosted tool explicitly. On managed devices, IT can preset and lock the provider and model. Second, when a provider is hosted, the UI must state that tenant prompts leave the device.

Since release 0.8.1, OpenAdminOS replaces recognized identifiers, such as account names, in text sent to hosted models by default. The surrounding text still reaches the provider, and names in unfamiliar formats can be missed. See [model request redaction](https://docs.openadminos.com/trust-model/redaction) for the categories and limits.

If you choose a hosted provider, the data boundary becomes that provider's terms, your account's settings and your organization's policies. OpenAdminOS does not change those.

## Do you need to pay for an LLM API?

Not for the app, and not for a local model. OpenAdminOS is a free, MIT-licensed desktop app. What you may pay for depends on the provider you pick, as of 2026-12-31 according to the project's documentation. This page states no prices, because the app does not set them.

| Provider type | Needs an API key | What costs money |
| --- | --- | --- |
| Local: Ollama, LM Studio, Lemonade, Apple Foundation Models on compatible macOS | No | Your own hardware when you select a model that runs locally on your computer. Lemonade models that route to a cloud API are not offered; Ollama Cloud models on a signed-in Ollama are treated as hosted |
| Vendor CLIs: Codex, Claude Code, GitHub Copilot, Gemini | No stored API key. The app reuses your existing vendor sign-in | Whatever plan, quota or usage that vendor account carries. OpenAdminOS does not change it |
| Azure OpenAI | Yes. One encrypted key, stored locally | Usage on your own deployment is billed through your Azure subscription |

OpenAI voice in Nova is separate. It needs its own OpenAI API key, and that usage is billed apart from a ChatGPT or Codex subscription.

Three points to keep straight:

- **A local model needs no API key.** When you pick a model that runs locally on your computer, you do not need an LLM API key or hosted model account. Local models do need enough memory for the prompt, which is why the context length matters, as described in [How to use a local LLM such as Ollama with Microsoft Graph](https://www.openadminos.com/blog/use-local-llm-ollama-with-microsoft-graph).
- **A vendor CLI follows your vendor account's plan.** The documentation says vendor subscriptions, quotas, organization policies and the selected model still apply. With Copilot, your account's model catalog and plan decide which models and Fusion tiers you can select, and Fusion High or Max can bill each model used at that model's rate. Check your vendor account before you run an agent that makes many model calls.
- **Cost and data boundary are separate questions.** Prompts are processed on the device only when a local model is used. With a vendor CLI or Azure OpenAI, the prompt and tenant context go to that provider, as the table above shows.

Microsoft Graph access is a separate matter. The app signs in with your own admin account, and what that account can read depends on the licenses and roles in your tenant. For which scopes are requested and when, see [How to give an AI agent read-only access to your tenant and keep write access separate](https://www.openadminos.com/blog/give-ai-agent-read-only-tenant-access-keep-write-separate).

## What the app requests on its own

Even with a local model, the desktop app can contact a few hosts. The documentation lists them, with the setting that controls them. None of these requests carries tenant content, prompts or run results.

| Activity | Host | What is sent |
| --- | --- | --- |
| Update checks | GitHub (OpenAdminOS releases) | A release metadata request with a randomly generated ID saved on the device, and background download of an available update. Packaged Windows and macOS builds only. Linux packages, Microsoft Store builds and development builds skip these checks |
| Agent registry refresh | `raw.githubusercontent.com` by default | A request for the public agent catalog |
| Documentation index download | GitHub Releases, and the Ollama registry through your local Ollama server | Index requests, and an embedding model pull if needed. The download is about 264 MB, with at most one automatic attempt per 24 hours. Questions are embedded on your device |
| Registry install counts | The OpenAdminOS website | The agent slug, app version and platform, when you install a public registry agent in a packaged build. The server derives a short-lived rate-limit key from the IP address, and daily totals are stored by agent slug with Supabase in Frankfurt, Germany, without a per-install identifier |

Each remote host receives your IP address and standard request headers. The setting **Settings > Privacy > Automatic network requests** controls all four activities, and **Automatically install the documentation index** and **Registry install counts** can each be turned off separately in the same place. Manual update checks, registry refreshes and documentation index installs remain available when automatic requests are off. An IT team can manage these settings with a policy file. The desktop app has no analytics or crash-reporting SDK and no crash upload.

## Requests that follow your own choices

Some network activity happens only because you set something up:

- **Connected services.** Microsoft 365, Sophos Central, Splashtop and delivery connectors contact their services after you connect them. This includes background work you enable, such as scheduled runs, cache refreshes for connected organizations and saved delivery rules.
- **Delivery connectors.** Connectors such as Teams, Slack and Outlook send run reports to the destination you configure. Treat a report as tenant data when you pick the destination.
- **Local MCP gateway.** It is off until you turn it on. An AI client that you pair can read tenant data through the app, including live Graph reads, without your approval for each request. It can pass results to its own model provider. OpenAdminOS applies the organization's hosted redaction settings to text results. Check where the client sends data before you pair it. See [Local MCP gateway](https://docs.openadminos.com/features/gateway).
- **Public references.** After you install and enable a public reference, the app can send it a filtered query based on your current question. Disable the reference in the Marketplace, or restrict the list with a policy key, to stop this.
- **Model discovery and provider tests.** The first-run scan checks local runtimes on loopback and runs installed vendor CLI status commands (for example Claude Code's auth status check, which may contact its configured service without sending a prompt). Outside the scan, the full GitHub Copilot check contacts GitHub for the model catalog if signed in, and **Test** sends a small connection-check prompt without tenant data.
- **Support reports.** These reach the OpenAdminOS website only when you submit them. The website then forwards the content to GitHub to open a public issue, so remove tenant details first.

## What stays on your device

Run history, tenant configuration, installed agents, the local cache and app state are stored on your device. Errors are stored locally. Nothing in that data is uploaded as product telemetry.

Disconnecting a tenant removes its tokens from the local cache and deletes its local data. Chats and jobs that also cover other tenants are deleted whole. The audit log keeps its events. If part of the cleanup cannot finish, the app shows that it is pending. Disconnecting does not remove the consent granted in the tenant, and tokens already issued stay valid until they expire. Removing tenant-wide consent for the shared OpenAdminOS app in Microsoft Entra affects every admin who relies on it, and access tokens already issued can still work until they expire. For the steps, including your own app registration, see [authentication](https://docs.openadminos.com/trust-model/authentication).

## What this does not claim

- Local-first is not a certification. OpenAdminOS does not claim SOC 2 or ISO 27001.
- A local model protects the prompt path only. Graph calls, delivery connectors, paired gateway clients, OpenAI voice and update checks can still send or request data, as listed above.
- Tenant text is marked as untrusted data in prompts, and the documentation says this reduces the risk of prompt injection and is not a guarantee. Changes to the tenant still go through write confirmation, which pauses for a diff and a typed phrase for destructive actions.
- A hosted model brings its own retention and logging terms. Read them before you choose one.

## Checklist for any AI agent that touches Intune

Ask these questions of any product:

- Which model answers, and where does that model run?
- Is a hosted model ever selected without your choice?
- Does the UI say where prompts go before tenant data is sent?
- Which requests does the app make on its own, and can you turn them off?
- Is there telemetry that includes prompts, tenant content or run results?
- Where are run history and tokens stored?
- Does it use delegated permissions, so access is limited by the signed-in admin's roles?
- What reaches a delivery connector, and who chooses the destination?

## FAQ

### How can I use AI on Microsoft Graph data without sending tenant data to a hosted AI service?

Run the model on your own hardware and use a client that sends prompts only to it. Ollama can also run cloud models, so check the model. Graph calls still go to Microsoft, because that is where the data is. Request read-only delegated permissions and check telemetry, web search tools and report delivery. Confirm with network logs that only expected hosts are contacted.

### Does a local MCP server keep my tenant data on my device?

Not by itself. A local server runs on your computer, but the AI client decides which results go into the model's prompt. If it sends Graph results to a hosted model, that provider receives them. The Graph call itself still goes to Microsoft. Pair a local server with a local model, and check the client's data handling.

### Does OpenAdminOS send my Intune data to the cloud?

Not to OpenAdminOS. It has no tenant-content, prompt, run-result or crash-report telemetry. The data it reads comes from Microsoft Graph, delivery connectors you configure send run reports to the service you chose, AI clients you pair with the local gateway can pass data to their own provider. OpenAI voice, if you set it up, sends audio, shared answers, your instructions and the organization's confirmed notes to OpenAI. If you select a hosted model provider, the prompt and tenant context go to that provider.

### Is it fully offline with a local model?

No. It still signs in to Microsoft, calls Microsoft Graph, and by default refreshes the agent registry and, in packaged Windows and macOS builds, checks for updates. You can turn off the automatic update checks, registry refreshes, documentation index downloads and install counts with **Automatic network requests**. Manual actions and provider checks can still contact outside services. Signing in and Graph calls are required for it to read your tenant.

### Which model should I choose if I want prompts processed on my device?

A model that runs locally in Ollama, LM Studio, Lemonade or Apple Foundation Models. See [How to use a local LLM such as Ollama with Microsoft Graph](https://www.openadminos.com/blog/use-local-llm-ollama-with-microsoft-graph) for how that setup works.

### Do I need to pay for an LLM API to use an AI admin agent with Intune?

Not for the app, which is free and MIT licensed, and not for a local model. Ollama, LM Studio, Lemonade and Apple Foundation Models (on compatible macOS) need no API key when you select a model that runs locally, only your own hardware. Codex, Claude Code, GitHub Copilot and Gemini use your existing vendor sign-in with no stored API key, but the plan or usage your vendor account carries still applies. Azure OpenAI uses your own deployment and one encrypted key stored locally, with usage billed through your Azure subscription. OpenAI voice in Nova needs its own OpenAI key and is billed separately. Prompts are processed on the device only when a local model is used.

### Can my team control this centrally?

A local policy file can control automatic network requests and registry install counts, restrict allowed AI providers (for example local only) and public references, set a default provider and model, pre-seed your own Entra app registration, and lock those settings so they cannot be changed in the app. Allowing Ollama also allows Ollama Cloud models. To keep Ollama local, set it as the default provider and lock the default model to one that runs on the device. Provider limits do not turn off OpenAI voice. Set `novaVoiceModes` to `["local"]` to allow only local voice, or `[]` to turn voice off. See [managed configuration](https://docs.openadminos.com/basics/managed-configuration).

### Where can I read the details?

The trust documentation covers the [local-first guarantee](https://docs.openadminos.com/trust-model/local-first), [network calls](https://docs.openadminos.com/trust-model/network-calls), [hosted providers](https://docs.openadminos.com/trust-model/hosted-providers) and [authentication](https://docs.openadminos.com/trust-model/authentication). For the argument behind the design, see [Why run Microsoft 365 AI agents on your own device?](https://www.openadminos.com/blog/why-run-microsoft-365-ai-agents-on-your-own-device), for what you can ask in read-only Chat see [How to ask questions about your Intune and Entra tenant in plain language, without writing Graph queries](https://www.openadminos.com/blog/ask-intune-entra-questions-plain-language-without-graph-queries), and for a worked example see [How to review Conditional Access policies for coverage gaps and broad exclusions with an AI agent](https://www.openadminos.com/blog/review-conditional-access-policies-coverage-gaps-exclusions).
