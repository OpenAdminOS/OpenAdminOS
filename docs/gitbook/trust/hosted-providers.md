---
title: "Hosted providers"
description: "How OpenAdminOS handles providers where prompts leave the device."
---

# Hosted Providers

Hosted providers send prompts and relevant tenant context to the selected model provider. Check the destination in the status strip. Review [which identifiers are replaced](redaction.md) before sending.

## Available Hosted Providers

- **Ollama Cloud** processes prompts on `ollama.com`. This includes models ending in `-cloud` or `:cloud` and aliases that Ollama reports as remote. The same Ollama installation can offer on-device models. Check the selected model in Chat or run review.
- **OpenAI (Codex)** runs through the locally installed Codex CLI. OpenAdminOS checks the CLI and auth state, then invokes Codex without storing an OpenAI API key.
- **Anthropic** runs through the locally installed Claude Code CLI and reuses the user's Claude Code login. OpenAdminOS does not store an Anthropic API key.
- **GitHub Copilot** runs through Copilot CLI 1.0.83 or newer. Sign in with `copilot login`, refresh providers, and use **Test** to check model access. Your account and organization must permit Copilot CLI.
- **Google Gemini** runs through Gemini CLI 0.59.0 or newer. Run `gemini` in a terminal to sign in, then use **Test** in OpenAdminOS. Discovery alone shows **Test required**, because Gemini has no authentication-status command.
- **Azure OpenAI** connects to a configured deployment. This is the one hosted provider where OpenAdminOS stores a single encrypted API key locally.

The CLI-backed providers reuse existing vendor authentication. OpenAdminOS does not ask for an additional key for them. Vendor subscriptions, quotas, organization policies, and the selected model still apply. Copilot sends supplied context through GitHub Copilot to the selected model service; with Copilot Fusion, GitHub picks the models for each prompt and several models can receive it. Gemini sends it to Google. Vendor CLIs may retain local session history according to their own settings.

## Review a hosted send

Before confirming, check the organization, model, destination and context shown above the Chat composer. Cancel if the scope is wrong. If you edit a pending draft, review the new send. When you allow Chat to remember a choice, consent for Ollama Cloud stays separate from consent for a remote Ollama server.

To keep model processing on this computer, choose **On this device**. Compare destinations in the [LLM provider matrix](../generated/reference/llm-provider-matrix.md).

## Setup and troubleshooting

In **Settings → Providers**, refresh discovery after installing or signing in to a CLI. The provider card shows its detected executable and version. **Signed out**, **Access denied**, **Update required**, and **Request failed** have separate recovery instructions. A discovered executable does not prove that a model request will succeed; **Test** sends a small connection-check prompt without tenant data.

Copilot offers the models returned by your account's CLI catalog, under their catalog names (for example MAI Code 2 and MAI Code 2 Flash, Microsoft's MAI models), followed by the Copilot Fusion tiers it lists: Copilot Fusion Standard, High and Max. Fusion routes each prompt itself: Standard uses one model per task, while High and Max can have one model draft and others review, and each model it uses is billed at that model's rate. For High and Max, OpenAdminOS shows only Fusion's final answer. A tier your plan or organization does not include is shown greyed out with the reason and cannot be selected (High and Max need a Copilot Pro+, Max, Business or Enterprise plan). A model your organization's Copilot policy turns off is shown the same way. Copilot Free lists only Fusion Standard. See [Copilot Fusion](https://docs.github.com/en/copilot/concepts/models/copilot-fusion). Gemini uses the CLI's configured default model. After a successful test, either provider can be selected for Chat, Agent Team, scheduled runs, or Nova reasoning. Nova's microphone, transcription, and speech provider remain separate from its reasoning provider. Unattended runs need the CLI's existing sign-in and model access to remain valid.

OpenAdminOS uses these CLIs for model responses. Copilot and Gemini's own tools, hooks, extensions, and project instructions are disabled for these requests. Tenant actions still use OpenAdminOS's normal review and confirmation flow.

Official setup guides: [Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/authenticate-copilot-cli) and [Gemini CLI](https://geminicli.com/docs/get-started/authentication/).
