---
title: "Models and documentation search"
description: "Fix an unavailable Chat model or a failed search of the local Microsoft documentation index."
---

# Models and documentation search

Check where the message appears. **Choose a model to answer with** concerns the model that writes the answer. **Searched the local docs index** concerns a separate search that uses Ollama on this computer. A working Chat model can still have a failed search.

## Get a model ready

Open **Settings → Providers**. Expand **Details** for the affected provider. After correcting the problem, choose **Refresh providers** and check the model in Chat.

| What you see | Next step |
| --- | --- |
| **Could not check** | Read the reason and choose **Retry**. If the check still fails, verify that the server or signed-in tool is running. |
| **Not checked** | The scan skipped an endpoint outside this computer. Check the server address before using it. To share inference between your computers, see [Paired machines](../features/machines.md). |
| **Installed, not running** or **No model yet** | Start the local server. In LM Studio, load a model as well. In Ollama, check installed models with `ollama list`. [Browse local models](../features/local-models.md) to download one. |
| **Unavailable** | Read the reason in **Details**. If your organization has locked a provider or model that you cannot use, ask IT to check [managed configuration](../getting-started/managed-configuration.md). |
| A hosted tool is signed out or needs a test | Sign in with the vendor's tool, then choose **Test** in Providers. The test sends a sample prompt to the [hosted provider](../trust/hosted-providers.md). |
| The model is too small for a report | Choose a model with a larger context window. Review its destination and start the run again. For a Chat question, try a narrower scope or a new conversation. |

## Check the local documentation index

The index contains passages from Microsoft documentation for Intune, Entra and Defender. Ollama turns the question into a numerical representation for local search. This separate model is called the embedding model. The answer still follows your chosen Chat model's [data handling](../trust/local-first.md).

![Documentation grounding in Privacy showing a missing index and an unreachable Ollama server](/screenshots/grounding.webp "Check both messages. Downloading the index supplies the passages. Starting Ollama makes them searchable.")

1. Start Ollama on this computer. If needed, run `ollama serve` in a terminal.
2. Open **Settings → Privacy → Documentation grounding**. Choose **Check for index** or **Refresh**. **Available** shows the index version, build date, passage count and embedding model.
3. If the index is missing, choose **Download index**. For an offline copy, select **Install from folder…** and choose the folder containing the matching `index-meta.json`, `chunks.jsonl` and `embeddings.f32` files.
4. If the embedding model is missing, run `ollama pull nomic-embed-text` against the Ollama server OpenAdminOS uses. Check the status again. If automatic installation is enabled, you can instead restart OpenAdminOS with Ollama running.
5. Ask the question again and expand the steps in Chat. A successful search shows the number of passages or **No passages matched**. For no matches, use a specific product name and setting. For a failed request, follow the message in the step before retrying.

Turning off **Automatic network requests** pauses automatic index and embedding downloads. You can still install the index manually. See [Network calls](../trust/network-calls.md) for destinations and download behavior.

## Check which source answered

A local index is a snapshot. Check its build date before relying on it for a recent product change. A [public reference](../features/marketplace.md) such as Microsoft Learn has a separate connection and can receive words from your question. A question about your own devices or users needs the corresponding [service connection](../getting-started/organizations.md).
