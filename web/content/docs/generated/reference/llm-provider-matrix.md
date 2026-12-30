---
title: "LLM provider matrix"
description: "Provider trust and data-flow reference for OpenAdminOS."
---


# LLM Provider Matrix

| Provider | Local or hosted | Current status | Data-flow message |
| --- | --- | --- | --- |
| Ollama | Local | Installed on-device models | Tenant prompts and responses stay on this device. Check the selected model before sending. |
| Ollama Cloud | Hosted | Cloud models and aliases on a signed-in Ollama | The local Ollama server forwards prompts and context to Ollama Cloud. Hosted Chat consent applies. |
| [Your machines](../../features/machines.md) | Local, paired | A worker model or a Preview pool | A selected worker receives prompts and context over an encrypted link. Pool workers receive intermediate values. The status strip names the machines. |
| Apple Foundation | Local | Available on compatible Macs | Tenant prompts and responses stay on this device through Apple's on-device Foundation Models framework. |
| Windows AI | Local | Available on compatible Copilot+ PCs with the signed helper | The Windows language model processes text on this device. Windows Update may download the model after approval. |
| LM Studio | Local | Available | Tenant prompts and responses stay on this device through the local LM Studio server. |
| Lemonade | Local | Available with Lemonade Server installed and a chat model downloaded | Tenant prompts and responses stay on this device through the local Lemonade server. Models Lemonade routes to a cloud API are not offered. |
| OpenAI Codex | Hosted | Available through the local Codex CLI | Tenant prompts are sent to OpenAI through the user's Codex account. OpenAdminOS does not store an OpenAI API key. |
| Anthropic | Hosted | Available through the local Claude Code CLI | Tenant prompts are sent to Anthropic through the user's Claude Code login. OpenAdminOS does not store an Anthropic API key. |
| GitHub Copilot | Hosted | Available through Copilot CLI 1.0.83 or newer | Supplied prompts and context go through GitHub Copilot to the selected model service; with Copilot Fusion, GitHub picks the models per prompt and several can receive it. Existing CLI authentication and account limits apply. |
| Google Gemini | Hosted | Available through Gemini CLI 0.59.0 or newer; explicit connection test required | Supplied prompts and context go to Google. Existing CLI authentication and account limits apply. |
| Azure OpenAI | Hosted | Available | Tenant prompts are sent to the configured Azure OpenAI resource. OpenAdminOS stores one encrypted key locally. |
