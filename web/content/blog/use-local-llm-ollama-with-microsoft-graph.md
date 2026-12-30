---
status: published
title: "How to use a local LLM such as Ollama with Microsoft Graph"
seo_title: "Use a local LLM (Ollama) with Microsoft Graph"
slug: "use-local-llm-ollama-with-microsoft-graph"
description: "Ollama cannot call Microsoft Graph by itself. Compare a script, an MCP client with a Graph server and a desktop app, plus context and data limits."
published_at: "2026-12-25"
updated_at: "2026-12-30"
primary_keyword: "local LLM Microsoft Graph"
secondary_keywords:
  - "Ollama Microsoft Graph"
  - "local LLM Intune"
  - "Ollama context length agents"
  - "local AI Microsoft 365 admin"
  - "OpenAdmin 8B Ollama"
---

# How to use a local LLM such as Ollama with Microsoft Graph

Ollama serves the model. A separate program has to sign in to Microsoft, call Microsoft Graph and pass the results to the model. You can supply that program in three ways: write your own script, use an MCP client with a Graph MCP server, or install a desktop app such as OpenAdminOS. The choice decides who controls sign-in, permissions, prompt data and tenant changes.

We make OpenAdminOS. The Ollama and Microsoft documentation used in this post was checked on 2026-12-30.

## Three ways to connect Ollama to Microsoft Graph

| Question | Your own script | MCP client and Graph MCP server | OpenAdminOS |
| --- | --- | --- | --- |
| Who signs in and calls Graph | Your code | The client and server. With Microsoft's server, you sign in from the client and the server calls Graph | The app |
| What the model does | Reads the data you pass, and requests the tools you define | Picks tools and reads their results | Reads reduced data in agents, and uses bounded read-only tools in Chat |
| What you set up | App registration, sign-in, Graph calls and tool definitions | A client, a local model, a server and the sign-in that server requires | Ollama, a model, the app, browser sign-in and scope approval |
| Changes to the tenant | What your code and granted permissions allow | Depends on the server, client and permissions. Microsoft's server asks you to confirm each change, and denies writes if the connection lacks MCP elicitation on protocol version 2026-07-28 | Write agents stop at a diff before applying changes |
| When it fits | A narrow task where you want to define every operation | Open questions from an MCP client | You want a ready app instead of writing code |

### Your own script

Send a chat request to Ollama with a `tools` field. Give each tool a name, a description and parameters. When the model returns a tool call, your code runs it and sends the result back in a follow-up message. For sign-in, register a desktop public client, which needs no client secret. Microsoft's [desktop app configuration guide](https://learn.microsoft.com/en-us/entra/identity-platform/scenario-desktop-app-configuration) covers the redirect URI. Your code decides which Graph operations are allowed.

### MCP client and Graph MCP server

Ollama documents running GitHub Copilot CLI with a local model through `ollama launch copilot`, and recommends at least 64k tokens of context. Copilot CLI is in the supported client table for [Microsoft MCP Server for IT Admins](https://learn.microsoft.com/en-us/graph/mcp-server/get-started). It needs an app registration with the redirect URI from that table. The server reads and writes Entra data, reads Intune data without the reporting APIs, and does not cover mail, files or Teams. [Lokka](https://lokka.dev) is another MCP server for Graph. This Copilot CLI, Ollama and Microsoft server combination is assembled from two vendors' documentation. We have not tested it.

### OpenAdminOS

[OpenAdminOS](https://www.openadminos.com/download) is a desktop app that does the Microsoft sign-in and the Graph calls itself. You select an Ollama model as the provider. Agents reduce the Graph data before passing it to the model. Write agents stop at a diff of the proposed actions, and destructive operations also require a typed phrase. There is no setting that skips this confirmation.

## Three jobs, three owners

| Job | Who does it | Notes |
| --- | --- | --- |
| Sign in and hold the token | The application | Microsoft Graph needs a token from Microsoft Entra, with permissions consented for the app. The model never needs to see it |
| Call Graph and shape the data | The application | Reads are plain HTTP requests, such as `GET /identity/conditionalAccess/policies`, which Microsoft documents with `Policy.Read.All` as the least privileged permission |
| Read, summarize, explain | The model | This is the only part that needs a language model, and the only part that can run on a local one |

Keeping these apart matters for two reasons. The model cannot read your tenant unless the application hands it data, so the application decides what the prompt contains. And when the application decides the Graph calls in advance, a small local model only has to read the evidence it is given. In tool-calling setups, the model also has to pick tools and supply valid arguments.

## Delegated or application permissions

Microsoft Graph has two permission types, and the choice shapes the risk. With delegated permissions, the app acts on behalf of the signed-in user. Both the permissions granted to the app and the user's own permissions, including any required admin roles, must allow the request. With application permissions, the app acts as itself, with no signed-in user.

OpenAdminOS uses delegated permissions only. It signs in with MSAL through the system browser, using the authorization code flow with PKCE, and it has no client secret. With the default OpenAdminOS app registration, a read agent needs only read scopes, and a write agent requests its write scopes when it runs. If you use your own app registration, the sign-in token carries the delegated Graph permissions already granted to it. In both cases the agent cannot read what your account is not authorized to read through Graph, and writes still need your confirmation.

## The context window is the real limit

Prompts built from tenant data get long. Ollama sets its default context length from the memory of your GPU: for less than 24 GiB of VRAM the default is 4k tokens, for 24 to 48 GiB it is 32k, and for 48 GiB or more it is 256k. Ollama's documentation says tasks that need large context, such as agents, should be set to at least 64,000 tokens, and warns that a larger context length needs more memory. You can change it in the Ollama app settings or by starting the server with the `OLLAMA_CONTEXT_LENGTH` environment variable, and `ollama ps` shows the allocated context.

This is why dumping raw Graph JSON into a local model often fails. A Conditional Access policy object alone has many nested fields. OpenAdminOS agents reduce the data before the model sees it. For example, the Conditional Access explainer turns each policy into one compact record, and in the project's synthetic test 100 policies needed about 14,100 estimated tokens including the answer, which fits a 16k context. Real policies vary. When OpenAdminOS knows the model's context window and estimates that the prompt and answer will not fit, it stops the run before sending the prompt to the model and says how much context it needs. If the window is unknown, this check does not block the run. For agent runs through Ollama, OpenAdminOS uses the `num_ctx` pinned in the model's Modelfile, which is 16,384 for OpenAdmin 8B. For a model without one, it can request more context, up to the model's reported maximum.

## Tool calling, and where it stops

Ollama supports tool calling, which its documentation describes as letting a model invoke tools and incorporate their results into its replies. Tools are passed in a `tools` field of the chat request, each with a name, a description and parameters. The model returns a tool call request, and the application runs the tool and sends the result back in a follow-up message.

In OpenAdminOS, Tenant Chat uses a small set of bounded, read-only tools, not free-form Graph queries. Each run keeps a **What ran** trace that lists which tools were called and what they returned. When the model cannot produce a grounded answer, Chat falls back to a deterministic response instead of guessing. Most agents work differently: they are YAML manifests with `graph`, `transform`, `llm`, `map`, `write` and `connector` steps, run top to bottom. The app makes the Graph calls, shapes the data, and passes it to the model in an `llm` step. Every agent has at least one `llm` step. For what to type into Chat and how to read the trace, see [How to ask questions about your Intune and Entra tenant in plain language, without writing Graph queries](https://www.openadminos.com/blog/ask-intune-entra-questions-plain-language-without-graph-queries).

## Set it up in OpenAdminOS

1. Install Ollama and start it. OpenAdminOS can start an installed Ollama for you when the first-run scan finds it stopped.
2. Pull a model. The project's own fine-tuned model is `openadminos/openadmin-8b`: run `ollama run openadminos/openadmin-8b`. Open models through Ollama, LM Studio or Lemonade work too, within the context limit above.
3. Open OpenAdminOS. The first-run scan checks Ollama, LM Studio and Lemonade on this device and the Apple Foundation helper, and runs version and sign-in status commands for installed vendor CLIs where supported, which may check the sign-in with their provider. It sends no prompt to any model. Models on this device are listed first, and a hosted tool is never selected for you.
4. Connect your tenant through the browser sign-in. With the default app registration, the first sign-in in a tenant needs tenant-wide admin consent for the read scopes of the services you select. If you cannot grant it, choose **Ask an admin to approve**. With the default app registration, connecting all Intune parts requests 10 delegated Graph read scopes, plus the four sign-in scopes.
5. Ask a question in Chat and open **What ran** to see which tools were called. Or install and run a read agent, then open its report in **Runs**.

The first-run scan does not contact an Ollama or LM Studio endpoint on another machine. If you run a model on a different machine, anything sent to it travels over your network, so apply your own controls there and do not assume the local-only message covers it.

## Check that the Ollama model is really local

Ollama can also run cloud models. You can call them through the local server, but Ollama's cloud service processes the prompt. Ollama's examples mark these models with a `:cloud` tag, so check the model name before you send tenant data. Aliases can also point to cloud models.

To turn cloud features off, set `OLLAMA_NO_CLOUD=1`, or set `disable_ollama_cloud` to `true` in `~/.ollama/server.json`. Restart Ollama. This also removes Ollama's web search.

OpenAdminOS lists Ollama Cloud, including cloud aliases, as a hosted provider. Hosted Chat consent applies.

## What stays local, and what does not

With a model that runs on this device in OpenAdminOS, the model processes prompts and tenant data here. The Graph calls still go to Microsoft, because that is where the data lives. Enabled public references can receive words from your question, delivery connectors you configure can send reports, and an AI client you pair with the optional local MCP gateway can pass tenant results to its own model provider. The app makes a few automatic requests that carry no tenant content, such as update checks and the agent registry refresh, which you can turn off. The full list is in [Does an AI agent for Intune send your tenant data to the cloud?](https://www.openadminos.com/blog/does-ai-agent-for-intune-send-tenant-data-to-cloud).

A local model is also not a substitute for review. Any model can misread evidence, so treat its output as a lead to verify. OpenAdminOS write agents pause for a diff and a typed confirmation for destructive changes, whichever model drafted the plan. For the reasoning behind running locally, see [Why run Microsoft 365 AI agents on your own device?](https://www.openadminos.com/blog/why-run-microsoft-365-ai-agents-on-your-own-device). For how Graph, permissions and agents fit together, see [Microsoft Graph and AI agents](https://www.openadminos.com/blog/microsoft-graph-and-ai-agents).

## Checklist

- Who signs in to Graph, and with which permission type?
- Are the Graph scopes read-only for read tasks?
- What is the context length of the model as you run it, not as it is advertised?
- Does the application shrink the data before it reaches the model?
- Can you see what ran, including the tools called?
- Does a failure say what is missing, for example not enough context, instead of returning a weaker answer silently?
- Is a hosted model ever selected without your choice?

## FAQ

### Can Ollama call Microsoft Graph directly?

Not on its own. Ollama serves the model. A separate application has to sign in to Microsoft, call Graph and put the data in the prompt. In OpenAdminOS the app makes the Graph calls and the model reads the result.

### Can I use Ollama with Microsoft MCP Server for IT Admins?

Yes on paper, through an MCP client. Ollama serves the model and does not replace the client. Ollama documents GitHub Copilot CLI with local models, and Microsoft lists Copilot CLI as a supported client of its server. Entra writes also need a connection that supports MCP elicitation on protocol version 2026-07-28, or the server denies them. Choose an Ollama model that supports tool calling and streaming, which Copilot CLI requires. You need an app registration, delegated Graph permissions and admin consent where required. We have not tested this combination.

### Is Ollama always local?

No. Ollama runs local models on your hardware, but it also offers cloud models that run on Ollama's cloud service. A request to the local server can still be forwarded there. Check the selected model, or disable Ollama's cloud features and restart Ollama. Local inference also does not make Graph local: Graph requests still go to Microsoft.

### Which Ollama model should I use for Intune and Entra questions?

OpenAdminOS publishes a fine-tuned model for Microsoft 365 administration, OpenAdmin 8B, which you run with `ollama run openadminos/openadmin-8b`. Its published benchmark is a vendor-run test with stated caveats, so judge it on your own tenant. Other open models work within their context limits.

### Why does my local model cut off or ignore part of the data?

The prompt may be longer than the context window. Ollama's default context depends on your GPU memory and can be as low as 4k tokens. For a model that uses the default, raise it with `OLLAMA_CONTEXT_LENGTH` or the Ollama app setting. OpenAdminOS agent runs keep to a model's pinned `num_ctx`, such as 16,384 for OpenAdmin 8B. In that case, reduce the data or choose a model with a larger context.

### Does my tenant data leave the device with Ollama?

With an on-device Ollama model, the model processes the prompt on your computer. Graph requests still go to Microsoft. In OpenAdminOS, enabled public references can receive filtered queries, connectors you configure can send reports, and a client paired with the local MCP gateway can pass results to its own provider. Other programs that use Ollama have their own data handling, so check theirs.

### Does it need an internet connection?

It needs one to sign in and to reach Microsoft Graph. The model itself runs on your device.
