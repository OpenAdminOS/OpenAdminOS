---
status: published
title: "Does an AI agent for Intune send your tenant data to the cloud?"
seo_title: "Does an Intune AI agent send tenant data to the cloud?"
slug: "does-ai-agent-for-intune-send-tenant-data-to-cloud"
description: "Where tenant data, prompts and run results go when an AI agent works on Intune, which requests the OpenAdminOS desktop app makes on its own, and how to turn them off."
published_at: "2026-12-25"
updated_at: "2026-12-26"
primary_keyword: "AI agent for Intune tenant data cloud"
secondary_keywords:
  - "do I need an LLM API to use an AI admin agent"
  - "does an AI agent send my data to the cloud"
  - "local AI agent Intune privacy"
  - "Intune AI agent data residency"
  - "OpenAdminOS network calls"
  - "hosted vs local LLM tenant data"
---

# Does an AI agent for Intune send your tenant data to the cloud?

It depends on two choices: which model answers, and which services you connect. With OpenAdminOS and a local model (Ollama, LM Studio, Lemonade or Apple Foundation Models on a compatible Mac), tenant data, prompts and model responses are processed on your computer. With a hosted model, the prompt and the tenant context in it go to that model provider. Either way, the app talks to Microsoft Graph, because that is where the tenant data comes from, and it makes a few automatic requests that carry no tenant content. This page lists each of them, as described in the OpenAdminOS documentation.

## The short answer, by component

| Component | Where tenant data goes |
| --- | --- |
| Microsoft Graph calls | From your device to Microsoft, signed in as you. OpenAdminOS uses delegated permissions only, and sends the sign-in token only to Microsoft |
| Local model | Nowhere. Prompts and responses stay on this device |
| Hosted model | To the provider you selected. The app names the destination before tenant context is sent |
| Run history, cache, settings | Stored on your device in a local database. Secrets use the operating system's secure storage |
| Telemetry | No tenant-content, prompt, run-result or crash-report telemetry |
| Delivery connectors you configure | Run reports go to the service you chose, such as Teams, Slack or Outlook |
| Public references you enable | A filtered query based on your current question goes to the reference host, not Graph or cache data |

The rest of this page expands each row.

## Microsoft Graph: the data comes from Microsoft

An agent for Intune reads data from your tenant, so the app has to call Microsoft Graph. OpenAdminOS signs in with MSAL using the OAuth 2.0 authorization code flow with PKCE, in your system browser, on Microsoft's own sign-in page. It is a public client with no client secret, and it requests delegated permissions only. Every call runs as the signed-in admin, so the effective access is the intersection of the scopes consented for the app and the admin's own roles.

The Microsoft Graph token cache is stored on your device and encrypted with the operating system's secure storage: Keychain on macOS, DPAPI on Windows and libsecret on Linux. For a security review of the client type, the two ways to connect and how to revoke consent, see [Does an AI admin app need a client secret or application permissions in your tenant?](https://www.openadminos.com/blog/does-ai-admin-app-need-client-secret-or-application-permissions).

## The model: local or hosted

This choice decides where the prompt goes. The prompt is built from tenant evidence, such as device names, policy names or sign-in records, so it is tenant data.

| Provider | Local or hosted | Where prompts go |
| --- | --- | --- |
| Ollama | Local | Stay on this device for local models |
| LM Studio | Local | Stay on this device, through the local LM Studio server |
| Lemonade | Local | Stay on this device. Models Lemonade routes to a cloud API are not offered |
| Apple Foundation Models (compatible Macs) | Local | Stay on this device through Apple's on-device framework |
| OpenAI through the Codex CLI | Hosted | Sent to OpenAI through your Codex account |
| Anthropic through the Claude Code CLI | Hosted | Sent through your Claude Code login. The location depends on your account |
| GitHub Copilot CLI | Hosted | Sent through GitHub Copilot to the selected model service; with Copilot Fusion, GitHub picks the models per prompt and several can receive it |
| Google Gemini CLI | Hosted | Sent to Google |
| Azure OpenAI | Hosted | Sent to your configured Azure OpenAI resource. OpenAdminOS stores one encrypted key locally |

Two rules from the documentation matter here. First, a hosted provider is never selected for you: the first-run scan puts models on this device first, then lists signed-in tools with a note about where prompts go, and you choose a hosted tool explicitly. Second, when a provider is hosted, the UI must state that tenant prompts leave the device.

If you choose a hosted provider, the data boundary becomes that provider's terms, your account's settings and your organization's policies. OpenAdminOS does not change those.

## Do you need to pay for an LLM API?

Not for the app, and not for a local model. OpenAdminOS is a free, MIT-licensed desktop app. What you may pay for depends on the provider you pick, as of 2026-12-26 according to the project's documentation. This page states no prices, because the app does not set them.

| Provider type | Needs an API key | What costs money |
| --- | --- | --- |
| Local: Ollama, LM Studio, Lemonade, Apple Foundation Models on compatible macOS | No | Your own hardware when you select a model that runs locally on your computer. Lemonade models that route to a cloud API are not offered; Ollama Cloud models on a signed-in Ollama are treated as hosted |
| Vendor CLIs: Codex, Claude Code, GitHub Copilot, Gemini | No stored API key. The app reuses your existing vendor sign-in | Whatever plan, quota or usage that vendor account carries. OpenAdminOS does not change it |
| Azure OpenAI | Yes. One encrypted key, stored locally | Usage on your own deployment is billed through your Azure subscription |

Three points to keep straight:

- **A local model needs no API key.** When you pick a model that runs locally on your computer, you do not need an LLM API key or hosted model account. Local models do need enough memory for the prompt, which is why the context length matters, as described in [How to use a local LLM such as Ollama with Microsoft Graph](https://www.openadminos.com/blog/use-local-llm-ollama-with-microsoft-graph).
- **A vendor CLI follows your vendor account's plan.** The documentation says vendor subscriptions, quotas, organization policies and the selected model still apply. With Copilot, your account's model catalog and plan decide which models and Fusion tiers you can select, and Fusion High or Max can bill each model used at that model's rate. Check your vendor account before you run an agent that makes many model calls.
- **Cost and data boundary are separate questions.** Tenant data stays on the device only when a local model is used. With a vendor CLI or Azure OpenAI, the prompt and tenant context go to that provider, as the table above shows.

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
- **Public references.** After you install and enable a public reference, the app can send it a filtered query based on your current question. Disable the reference in the Marketplace, or restrict the list with a policy key, to stop this.
- **Model discovery and provider tests.** The first-run scan checks local runtimes on loopback and runs installed vendor CLI status commands (for example Claude Code's auth status check, which may contact its configured service without sending a prompt). Outside the scan, the full GitHub Copilot check contacts GitHub for the model catalog if signed in, and **Test** sends a small connection-check prompt without tenant data.
- **Support reports.** These reach the OpenAdminOS website only when you submit them.

## What stays on your device

Run history, tenant configuration, installed agents, the local cache and app state are stored locally in SQLite. Errors are stored locally. Nothing in that data is uploaded as product telemetry.

Disconnecting a tenant deletes its local data and tokens. It does not remove the consent that was granted in the tenant, so revoke that in Microsoft Entra if you want it gone.

## What this does not claim

- Local-first is not a certification. OpenAdminOS does not claim SOC 2 or ISO 27001.
- A local model protects the prompt path only. Graph calls, delivery connectors and update checks still make network requests, as listed above.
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

## Frequently asked questions

### Does OpenAdminOS send my Intune data to the cloud?

Not to OpenAdminOS. It has no tenant-content, prompt, run-result or crash-report telemetry. The data it reads comes from Microsoft Graph, delivery connectors you configure send run reports to the service you chose, and if you select a hosted model provider, the prompt and tenant context go to that provider.

### Is it fully offline with a local model?

No. It still signs in to Microsoft, calls Microsoft Graph, and by default checks for updates and refreshes the agent registry. The requests that carry no tenant data can be turned off with **Automatic network requests**. Signing in and Graph calls are required for it to read your tenant.

### Which model should I choose if I want tenant data to stay on my device?

A local one: Ollama, LM Studio, Lemonade or Apple Foundation Models. See [How to use a local LLM such as Ollama with Microsoft Graph](https://www.openadminos.com/blog/use-local-llm-ollama-with-microsoft-graph) for how that setup works.

### Do I need to pay for an LLM API to use an AI admin agent with Intune?

Not for the app, which is free and MIT licensed, and not for a local model. Ollama, LM Studio, Lemonade and Apple Foundation Models (on compatible macOS) need no API key when you select a model that runs locally, only your own hardware. Codex, Claude Code, GitHub Copilot and Gemini use your existing vendor sign-in with no stored API key, but the plan or usage your vendor account carries still applies. Azure OpenAI uses your own deployment and one encrypted key stored locally, with usage billed through your Azure subscription. Tenant data stays on the device only when a local model is used.

### Can my team control this centrally?

A local policy file can control automatic network requests and registry install counts, restrict allowed AI providers (for example local only) and public references, set a default provider and model, pre-seed your own Entra app registration, and lock those settings so they cannot be changed in the app.

### Where can I read the details?

The trust documentation covers the [local-first guarantee](https://docs.openadminos.com/trust-model/local-first), [network calls](https://docs.openadminos.com/trust-model/network-calls), [hosted providers](https://docs.openadminos.com/trust-model/hosted-providers) and [authentication](https://docs.openadminos.com/trust-model/authentication). For the argument behind the design, see [Why run Microsoft 365 AI agents on your own device?](https://www.openadminos.com/blog/why-run-microsoft-365-ai-agents-on-your-own-device), for what you can ask in read-only Chat see [How to ask questions about your Intune and Entra tenant in plain language, without writing Graph queries](https://www.openadminos.com/blog/ask-intune-entra-questions-plain-language-without-graph-queries), and for a worked example see [How to review Conditional Access policies for coverage gaps and broad exclusions with an AI agent](https://www.openadminos.com/blog/review-conditional-access-policies-coverage-gaps-exclusions).
