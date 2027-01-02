---
title: "Local-first guarantee"
description: "What stays on the device when OpenAdminOS runs locally."
---

# Local-First Guarantee

Selecting **On this device** keeps model processing on this computer. If you choose [Your machines](../features/machines.md), the status strip names the paired computers that take part over an encrypted link.

Check other destinations separately in [Connections](../getting-started/organizations.md#connections). A [public reference](../features/marketplace.md) can receive words from your question. A [delivery rule](../connectors/delivery-rules.md) can send reports. A client you pair with the [local MCP gateway](../features/gateway.md) can send its results to its own provider.

The app sends no tenant-content, prompt, run-result, or crash-report telemetry. Registry install counts are on by default in packaged builds and can be turned off in **Settings > Privacy**. A count sends the public agent slug, app version, and platform. See [Network calls](network-calls.md) for hosts, timing, and controls.

## Tenant Content in Prompts

Names, descriptions, records, connector responses, and saved evidence can contain instructions written by someone in the tenant. OpenAdminOS marks this content as untrusted data when sending it to a model. The model is told to ignore those instructions, keep the admin's task and tools, and report embedded instructions as a finding. These markers are hidden from answers and do not change the records shown in the app.

These markers reduce prompt-injection risk. Check every proposed action during [write confirmation](write-confirmation.md), particularly destructive actions that require a typed phrase.

## Local Storage

OpenAdminOS stores run history, error details, tenant configuration, installed agents and app state locally. Secrets are stored through the operating system keychain.

## Local Providers

Ollama, LM Studio and Lemonade can run models on this computer. Apple Intelligence and Windows AI use supported on-device hardware. Check the model as well as the runtime. **Ollama Cloud** uses hosted processing even when the Ollama server is local. See the [provider matrix](../generated/reference/llm-provider-matrix.md) and [model request redaction](redaction.md).
