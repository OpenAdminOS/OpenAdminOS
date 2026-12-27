---
status: published
title: "How to use a local LLM such as Ollama with Microsoft Graph"
seo_title: "Use a local LLM (Ollama) with Microsoft Graph"
slug: "use-local-llm-ollama-with-microsoft-graph"
description: "How a local model such as Ollama fits with Microsoft Graph: who makes the Graph calls, how sign-in works, why context length matters, and how OpenAdminOS wires it up."
published_at: "2026-12-25"
updated_at: "2026-12-25"
primary_keyword: "local LLM Microsoft Graph"
secondary_keywords:
  - "Ollama Microsoft Graph"
  - "local LLM Intune"
  - "Ollama context length agents"
  - "local AI Microsoft 365 admin"
  - "OpenAdmin 8B Ollama"
---

# How to use a local LLM such as Ollama with Microsoft Graph

A local model running in Ollama does not talk to Microsoft Graph by itself. The model reads text and writes text. A separate program has to sign in to Microsoft, call Graph, and put the result into the prompt. The practical way to use Ollama with Graph is to let an application own the sign-in and the Graph calls, keep the model's job to reading and explaining, and make sure the prompt fits the model's context window. OpenAdminOS is a desktop app built that way, with Ollama, LM Studio, Lemonade or Apple Foundation Models as local providers.

The Ollama and Microsoft behavior in this guide was checked against their documentation on 2026-12-25. Both change, so re-check before you build on them.

## Three jobs, three owners

| Job | Who does it | Notes |
| --- | --- | --- |
| Sign in and hold the token | The application | Microsoft Graph needs a token from Microsoft Entra, with permissions consented for the app. The model never needs to see it |
| Call Graph and shape the data | The application | Reads are plain HTTP requests, such as `GET /identity/conditionalAccess/policies`, which Microsoft documents with `Policy.Read.All` as the least privileged permission |
| Read, summarize, explain | The model | This is the only part that needs a language model, and the only part that can run on a local one |

Keeping these apart matters for two reasons. The model cannot read your tenant unless the application hands it data, so the application decides what the prompt contains. And a small local model does not have to be good at calling APIs, only at reading evidence it is given.

## Delegated or application permissions

Microsoft Graph has two permission types, and the choice shapes the risk. With delegated permissions, the app acts as the signed-in user, and Microsoft grants a request only when both the consented scopes and the user's own roles allow it. With application permissions, the app acts as itself, with no signed-in user.

OpenAdminOS uses delegated permissions only. It signs in with MSAL through the system browser, using the authorization code flow with PKCE, and it has no client secret. A read agent needs only read scopes, and a write agent requests its own write scope when it runs. If your admin account cannot read something in the Entra admin center, the agent cannot read it either.

## The context window is the real limit

Prompts built from tenant data get long. Ollama sets its default context length from the memory of your GPU: for less than 24 GiB of VRAM the default is 4k tokens, for 24 to 48 GiB it is 32k, and for 48 GiB or more it is 256k. Ollama's documentation says tasks that need large context, such as agents, should be set to at least 64,000 tokens, and warns that a larger context length needs more memory. You can change it in the Ollama app settings or by starting the server with the `OLLAMA_CONTEXT_LENGTH` environment variable, and `ollama ps` shows the allocated context.

This is why dumping raw Graph JSON into a local model often fails. A Conditional Access policy object alone has many nested fields. OpenAdminOS agents reduce the data before the model sees it. For example, the Conditional Access explainer turns each policy into one compact record, and a typical set of about 100 policies fits a 16k context local model with room for the answer. If a set is too large for the selected model, the run stops before anything is sent and says how much context it needs. For Ollama, that limit is the `num_ctx` set in the model's Modelfile, which is 16,384 for OpenAdmin 8B, or the model's maximum when none is set.

## Tool calling, and where it stops

Ollama supports tool calling, which its documentation describes as letting a model invoke tools and incorporate their results into its replies. Tools are passed in a `tools` field of the chat request, each with a name, a description and parameters. The model returns a tool call request, and the application runs the tool and sends the result back in a follow-up message.

In OpenAdminOS, Tenant Chat uses a small set of bounded, read-only tools, not free-form Graph queries. Each run keeps a **What ran** trace that lists which tools were called and what they returned. When the model cannot produce a grounded answer, Chat falls back to a deterministic response instead of guessing. Most agents work differently: they are YAML manifests with `graph`, `transform`, `llm`, `map`, `write` and `connector` steps, run top to bottom. The app makes the Graph calls, shapes the data, and passes it to the model in an `llm` step. Every agent has at least one `llm` step. For what to type into Chat and how to read the trace, see [How to ask questions about your Intune and Entra tenant in plain language, without writing Graph queries](https://www.openadminos.com/blog/ask-intune-entra-questions-plain-language-without-graph-queries).

## Set it up in OpenAdminOS

1. Install Ollama and start it. OpenAdminOS can start an installed Ollama for you when the first-run scan finds it stopped.
2. Pull a model. The project's own fine-tuned model is `openadminos/openadmin-8b`: run `ollama run openadminos/openadmin-8b`. Open models through Ollama, LM Studio or Lemonade work too, within the context limit above.
3. Open OpenAdminOS. The first-run scan checks Ollama, LM Studio and Lemonade on this device and the Apple Foundation helper, and runs version and sign-in status commands for installed vendor CLIs where supported, which may check the sign-in with their provider. It sends no prompt to any model. Models on this device are listed first, and a hosted tool is never selected for you.
4. Connect your tenant through the browser sign-in and approve the read scopes for the services you use. Connecting all Intune parts requests 10 delegated Graph read scopes, plus the four sign-in scopes.
5. Ask a question in Chat, or install and run a read agent. Check the **What ran** trace to see what was called.

The first-run scan does not contact an Ollama or LM Studio endpoint on another machine. If you run a model on a different machine, anything sent to it travels over your network, so apply your own controls there and do not assume the local-only message covers it.

## What stays local, and what does not

With a local model, the prompt, tenant data and model responses stay on this device. The Graph calls still go to Microsoft, because that is where the data lives. Optional delivery connectors and enabled public references also contact their configured hosts, and the app makes a few automatic requests that carry no tenant content, such as update checks and the agent registry refresh, which you can turn off. The full list is in [Does an AI agent for Intune send your tenant data to the cloud?](https://www.openadminos.com/blog/does-ai-agent-for-intune-send-tenant-data-to-cloud).

A local model is also not a substitute for review. Any model can misread evidence, so treat its output as a lead to verify. OpenAdminOS write agents pause for a diff and a typed confirmation for destructive changes, whichever model drafted the plan. For the reasoning behind running locally, see [Why run Microsoft 365 AI agents on your own device?](https://www.openadminos.com/blog/why-run-microsoft-365-ai-agents-on-your-own-device). For how Graph, permissions and agents fit together, see [Microsoft Graph and AI agents](https://www.openadminos.com/blog/microsoft-graph-and-ai-agents).

## Checklist

- Who signs in to Graph, and with which permission type?
- Are the Graph scopes read-only for read tasks?
- What is the context length of the model as you run it, not as it is advertised?
- Does the application shrink the data before it reaches the model?
- Can you see what ran, including the tools called?
- Does a failure say what is missing, for example not enough context, instead of returning a weaker answer silently?
- Is a hosted model ever selected without your choice?

## Frequently asked questions

### Can Ollama call Microsoft Graph directly?

Not on its own. Ollama serves the model. A separate application has to sign in to Microsoft, call Graph and put the data in the prompt. In OpenAdminOS the app makes the Graph calls and the model reads the result.

### Which Ollama model should I use for Intune and Entra questions?

OpenAdminOS publishes a fine-tuned model for Microsoft 365 administration, OpenAdmin 8B, which you run with `ollama run openadminos/openadmin-8b`. Its published benchmark is a vendor-run test with stated caveats, so judge it on your own tenant. Other open models work within their context limits.

### Why does my local model cut off or ignore part of the data?

The prompt may be longer than the context window. Ollama's default context depends on your GPU memory and can be as low as 4k tokens. Raise it with `OLLAMA_CONTEXT_LENGTH` or the app setting, or reduce the data before it reaches the model.

### Does my tenant data leave the device with Ollama?

With a local Ollama model, the prompt and the model's answer do not leave your device. Graph requests still go to Microsoft, enabled public references receive filtered queries from your question, and optional connectors you configure send their reports to the services you choose.

### Does it need an internet connection?

It needs one to sign in and to reach Microsoft Graph. The model itself runs on your device.
