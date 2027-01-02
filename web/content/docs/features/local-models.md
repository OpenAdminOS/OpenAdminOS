---
title: "Local models"
description: "Find a model that fits your device, download it with Ollama or LM Studio, measure its speed and select it for Chat."
---

# Browse local models

Open **Settings → Local models → Browse local models**. You can also open **Settings → Providers** and choose **Browse all models** under **Recommended for this device**.

Choose **Ollama** or **LM Studio** in the browser. This changes which builds you see. Your Chat model stays selected while you browse.

To use a model on another computer or split a larger model across several computers, see [Paired machines](machines.md). For a stopped server or a failed search, see [Models and documentation search](../troubleshooting/models-and-search.md).

## Set up the runtime

Use a server on this computer. You can check hardware fit before installing Ollama. LM Studio appears once OpenAdminOS detects the installation or its running server.

If a runtime is missing, install it and select **Refresh providers** in **Settings → Providers**. If the server is stopped, choose **Start Ollama** or **Start LM Studio** when offered. You can also start the LM Studio server from its **Developer** tab.

## Find a build that fits

The bundled catalog contains 15 models. Each row represents a build for the selected runtime and processor. A model can have several builds. Both runtimes offer GGUF builds. LM Studio also offers MLX builds on Apple silicon. Searches stay on this device and cover only the catalog.

1. Search by name, family, runtime reference, license, format or quantization. For example, try `llama 3.2 q4_k_m` with **All ratings** and **All builds** selected.
2. Combine **Fits this device** with **Recommended** for a shortlist. Use **Installed** to find models you already have, **Native tools** for builds with a tool-calling template, or **Downloads and tests** to see activity. If nothing matches, choose **Clear filters** or switch runtimes.
3. Open **Fit details** to check the download size and context limit. Compare the memory budget with the estimates for model weights, cached context (KV cache) and runtime overhead. Longer conversations need more memory.

![Fit details for an Ollama build showing model size, context, memory estimate and download size](/screenshots/fit.webp "Compare the estimated memory use with the available budget before reviewing the download.")

| Rating | What to check |
| --- | --- |
| **Runs well** | The build fits the estimated memory budget and meets the speed target. |
| **Tight** | Read the reason under the build. It may need a shorter context, use system RAM, run slowly or lack a hardware reading. |
| **Won't fit** | New downloads are blocked if the build exceeds free disk space or the memory budget at 16,384 tokens, or its context limit is too low. Free disk space or try a smaller build. |

**How this was measured** shows where the hardware readings came from. **Fits this device** includes **Tight** builds but excludes those with unknown memory or disk space. Choose **Measure again** to refresh the readings.

## Download a model

Select **Review download** and check the source, build and size. Choose **Back** to return or **Download and measure** to start. The runtime downloads the files without sending prompts or tenant data.

- **Ollama** downloads from `registry.ollama.ai`. Choose **Cancel** to stop. If **Paused** shows how much data Ollama kept, choose **Resume** in the same session to continue.
- **LM Studio** downloads from Hugging Face. **Stop tracking** stops progress updates while the download continues. To stop the transfer, use LM Studio. Choose **Check download** in OpenAdminOS to see if the model has finished downloading.

After a tracked download, OpenAdminOS asks LM Studio to load the model unless an instance is already running. If an installed model shows **Load in LM Studio**, select it before using the model. If **Loaded context** is below 16,384 tokens, raise **Context Length** to at least 16,384 in LM Studio under **My Models** or **Developer**, then reload the model.

## Measure speed and use the model in Chat

The initial speed estimate uses memory bandwidth and model size. After a download, OpenAdminOS tests generation speed with sample text on this device. Choose **Skip** to keep the model without measuring it.

For an installed model, select **Measure speed** to run the test again or **Cancel** to stop the test. The measured rate in tokens per second (tok/s) replaces the estimate and is saved locally.

Select **Use in Chat** to activate the provider and model. Look for **Selected … for Chat**, then open Chat. If selection is disabled, check the policy message or choose **Refresh providers** if Ollama has yet to list the model.

## Catalog updates

If you see **Bundled catalog** and **Updated with OpenAdminOS**, the catalog updates with the app. OpenAdminOS makes no separate catalog requests.

If the app has a pinned publisher key, you can select **Check for catalog updates**. Finish downloads and speed tests first. This manual check requests one public file from `raw.githubusercontent.com`. Search terms, installed model names and hardware readings stay on the device. There are no automatic catalog checks.

OpenAdminOS verifies the signature and contents before using a new catalog. A failed check leaves the last valid catalog in place. If the saved copy expires or fails verification, the browser uses the bundled catalog. See [Network calls](../trust/network-calls.md) for other connections.
