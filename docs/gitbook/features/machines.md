---
title: "Paired machines"
description: "Pair two computers, use a model on one of them or pool their memory for a larger GGUF model."
---

# Paired machines

Use **Your machines** to run a model on another computer you control. The computer where you ask the question is the **coordinator**. Each computer that shares its resources is a **worker**. Keep OpenAdminOS open on both.

| What you need | What crosses the encrypted link |
| --- | --- |
| Use a model already installed on a worker | The worker receives the prompt and its context and returns the answer. |
| Run a model that exceeds one computer's memory | A **Preview** pool splits the computation. Workers process intermediate values derived from the prompt. |

Pair only computers you trust with the data in your prompts. Both ends verify each other's identity. Pairing gives the worker no tenant credentials or permission to run agents. To keep model processing on the coordinator alone, choose a model under **On this device** in Chat.

## Pair a worker

1. Connect the computers over a private network or a direct Tailscale link. Open **Settings → Local models → Machines** on each.
2. On the worker, choose the **Network address** the coordinator can reach. Turn on **Share this machine**. If Windows Firewall prompts you, allow OpenAdminOS on private networks. The worker listens on TCP port 8093. Keep the model server itself on loopback.
3. Choose **Copy token** on the worker. Transfer the token privately to the coordinator. It works once and expires after 10 minutes. Use **Create new token** if it expires.
4. On the coordinator, paste the token under **Add machine** and select **Add machine**. In **Paired machines**, check that the worker's name is correct and its status is **Online**.

![Machines settings with sharing off on the coordinator and two online workers](/screenshots/machines.webp "Check the network link, round trip and usable memory for each paired computer.")

Sharing starts off. A worker can have one coordinator. If the switch is locked or **Your machines** is unavailable, check your organization's [managed configuration](../getting-started/managed-configuration.md). IT can restrict sharing and model selection separately.

## Use a model on one worker

On the worker, [install a local model](local-models.md) and start its server. OpenAdminOS checks Ollama on port `11434`, LM Studio on `1234` and Lemonade on `13305`. For LM Studio, load the model. Ollama Cloud models are excluded.

On the coordinator, choose **Settings → Providers → Refresh providers**. In Chat, open the model menu and look under **Paired machines**. Select the row with the model, worker and server you want. Check the worker name in the status strip before sending a question.

## Run a model across machines

Use a pool when you need more memory. Splitting a model adds network traffic and can slow it down. Use wired gigabit Ethernet or faster. Each worker needs a measured **Round trip** under 5 ms. This limit applies only to pools.

All computers in the pool need matching OpenAdminOS and llama.cpp builds. Pooling supports Windows x64, macOS on Apple silicon and Linux x64. Each computer downloads and verifies its required llama.cpp build from GitHub Releases if it lacks a verified copy. If the download is paused, check **Settings → Privacy → Automatic network requests** on the computer named in the message.

1. On the coordinator, open **Run a model across machines (Preview)** under **Machines**.
2. Select **Choose GGUF file** and open the model file on the coordinator. Under **Workers**, select one or more online computers.
3. Check **Pooled capacity** and the estimated layer split. The estimate can change when the model loads. If the file exceeds usable memory, add another worker or choose a smaller model file.
4. Choose **Start**. Once the status reads **Running**, select the **Pooled (Preview)** model in Chat under **Paired machines**. The count in the status strip includes the coordinator.

![A running pool with two selected workers and the estimated layer split](/screenshots/pool.webp "This example uses three computers in total. The Wi-Fi warning identifies the worker to check if the pool slows down.")

If a worker goes offline, the pool stops. Wake the worker or clear its checkbox, check the remaining capacity and choose **Start** again. If you reopened the page after stopping the pool, choose the GGUF file again.

## Stop sharing or remove a computer

Use **Stop** to end a pool. Turn off **Share this machine** on a worker to stop accepting connections while keeping the pairing.

To revoke access, choose **Remove** beside the computer in **Paired machines** and confirm **Remove machine**. Access ends immediately on this computer. An offline peer may still list the pairing until it reconnects. To pair again, use a fresh token.
