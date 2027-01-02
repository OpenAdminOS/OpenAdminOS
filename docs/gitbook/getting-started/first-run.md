---
title: "First run"
description: "Choose a model, connect Microsoft 365 and review your first read-only report."
---

# First Run

Setup has four steps. **Model** and **Microsoft 365** prepare the connection. **First agent** and **Result** take you through a read-only check on your own organization. You can skip the connection for general Chat questions. The screenshots use a fictional organization for illustration.

## The Model Scan

OpenAdminOS looks for models and signed-in tools on this computer. The scan sends no model prompt. Select **What ran** to see the files, local ports and commands it checked. To go straight to the results, press Escape or choose **Skip scan**.

| What the scan finds | What to do |
| --- | --- |
| A ready model on this device | Check the selected model. Choose **Continue** for the active model or **Use** followed by the name of a different model. |
| An installed server that is stopped | Choose **Start Ollama and continue** or **Start LM Studio and continue** when offered. The server keeps running after OpenAdminOS closes. For Lemonade, use the command shown and scan again. |
| No local model | Choose **Get OpenAdmin 8B** if offered. With Ollama installed, you can also run `ollama run openadminos/openadmin-8b` in a terminal. |
| A signed-in tool | Check where it sends prompts before selecting it. Choose the corresponding action, such as **Use Claude Code**. OpenAdminOS never selects a hosted tool automatically. |
| A check timed out | Choose **Retry** on that row. If the check still fails, see [Models and documentation search](../troubleshooting/models-and-search.md). |

The scan checks Ollama, LM Studio, Lemonade, supported Apple Intelligence or Windows AI models and saved Azure OpenAI settings. It skips Ollama and LM Studio endpoints on other computers. Lemonade models that forward prompts to a cloud API are excluded.

Claude Code and Codex sign-in checks may contact their providers. GitHub Copilot CLI checks sign-in when you select it. Use **Test** to confirm Gemini CLI access. For details about processing locations, see [Hosted providers](../trust/hosted-providers.md).

Choose **Continue without a model** to set one up later. In **Settings → Providers**, choose **Scan again** or [browse local models](../features/local-models.md) to compare hardware requirements, download a model and measure its speed.

## Use Windows AI on a Copilot+ PC

Use the signed Windows release on a compatible Copilot+ PC with [Windows 11 version 25H2, build 26200.7309 or later](https://learn.microsoft.com/en-us/windows/ai/apis/troubleshooting). Windows manages the language model (Phi Silica or its successor). You can use it for text Chat and agent runs without a hosted model account.

1. Open **Settings → Providers → Windows AI**. Select **Install helper** and confirm to install the bundled **OpenAdminOS Windows AI** package for your Windows account. The helper asks Windows whether the model is supported.
2. If **Prepare model** appears, confirm separately to let Windows download or prepare the model. The download can use several GB. Check progress in **Windows Update**. You can manage the model under **System → AI components** in Windows Settings.
3. When the status is **Ready**, select **Active** and choose **Test**. If Windows reports a hardware, policy or update requirement, follow the message and refresh providers or choose a different local model.

The model scan never starts either installation. You can remove the helper separately in Windows Settings under **Apps → Installed apps**. Windows AI accepts text only. If a request exceeds the context window, shorten it or choose a model with more room.

## Connect Microsoft 365

The second step shows Intune, Entra and Defender around your device. A dashed line indicates a disconnected service.

1. Pick the services you manage. Nothing is picked for you. The step lists the read-only Microsoft Graph permissions those services need, plus the four sign-in permissions.
2. Choose how to connect.
   - **Sign in with Microsoft** opens the dialog with the [OpenAdminOS app](connect-shared-app.md) and your services selected. Check the permissions before continuing to your system browser.
   - **Use your own app registration** opens the same dialog with your own app registration chosen.
   - **Ask an admin to approve** copies a message with the admin consent link for an admin who can grant the permissions. If the clipboard refuses, the message is shown to copy yourself.
3. Check the organization, account and connected parts after sign-in. Select **Choose a first agent** for a guided report or **Open Chat** to ask your own question.

![Intune and Entra selected in the Microsoft 365 step with Defender left unselected](/screenshots/connect.webp "Select only the services you manage. The permission list changes with your selection.")

**Not now** opens Chat without connecting anything. If sign-in cannot reach Microsoft, for example offline or behind a proxy, the connect dialog names the host, whether a proxy was in the path and what to do next, and the step stays open. To return, open **Connections** and choose **Connect Microsoft 365** or, for an existing connection, **Set up Microsoft 365**.

## Choose a first agent

1. Select [Compliance overview](../generated/agents/compliance-overview.md) to check Intune devices or [User license overview](../generated/agents/user-license-overview.md) to check Entra users. Your connected services determine which reports appear. If neither appears, choose **Open Connections** and check the organization and services.
2. Select **Install and review**. Check the organization, read access and model destination. If **Permissions** opens, review the additional access the report needs. After consent you return to the review.
3. Choose **Start run** when ready. A hosted model also requires confirmation before the send.

![First agent step offering Compliance overview and User license overview](/screenshots/first-agent.webp "Install and review opens the report details. You decide when to start it.")

## Read the result or resume later

**Result** shows the organization and the device or user count when available. Choose **Open Chat** to ask a question or **Schedule this agent** to [repeat the check](../features/schedules.md). The full report is in [Runs](../features/runs.md). If the report stops, use the recovery action to check access, change the model or review the run again.

![First run result for Compliance overview with three devices read from Contoso](/screenshots/first-result.webp "Open Chat to ask a question or choose Schedule this agent to repeat the report.")

**Finish later** saves your place on this device. Open **New chat** and choose **Resume first run**. If you already picked a report, select the same organization first. Resuming a result opens the saved run without starting another one. **Dismiss** clears the saved step.

## Chat Without an Organization

Choose **Not now** to ask general questions about products, KQL, PowerShell or documentation. Chat can use the model, the local documentation index and [public references](../features/marketplace.md#add-a-public-reference) you enable. A reference such as Microsoft Learn can receive words from your question. Check the host before enabling it.

When a question needs your own devices or users, Chat keeps the question and shows which service and read permissions it needs. Choose the connection action, such as **Connect Intune**, **Use your own app registration** or **Ask an admin to approve**. After connecting, select **Ask again**. Chat waits for you before reading tenant data.

With a hosted model, check the destination and the conversation and reference results included in the first send. You can remember that choice for questions without an organization. After you connect a tenant, Chat asks again before sending its data.

If a sign-in, the Marketplace or a model download cannot reach the internet, the message names the host that could not be reached, whether this device has a system proxy (OpenAdminOS connects directly; Ollama uses the proxy set in its own environment) and what to do next.

## Connecting Your Tenant

When you connect from the Connect Microsoft 365 step, Chat's card, the organization menu or Connections, or start an agent without an active organization:

1. Choose the app that signs in (the OpenAdminOS app or your own app registration), then review the read-only Microsoft Graph permissions by service. See [Authentication and permissions](../trust/authentication.md).
2. Complete Microsoft sign-in in your system browser.
3. Pick or repair an LLM provider if the action needs one.
4. Review and explicitly resume the original action.

After sign-in, OpenAdminOS shows which enterprise application was added to your tenant and how many delegated permissions it holds. Canceling keeps a Chat draft but discards the pending action. OpenAdminOS never sends a question or starts an agent automatically after sign-in, and an agent that reads a service cannot start until that service is connected in the active organization.

## Provider Choice

For processing on this computer, choose **On this device**. [Your machines](../features/machines.md) can use other computers you pair. [Hosted providers](../trust/hosted-providers.md), including Ollama Cloud, process prompts off this device. Check the selected model and the status strip before sending.

If you have not picked a provider, OpenAdminOS selects a ready local provider automatically. A detected hosted provider is suggested with a note about where data goes, and you choose it explicitly. The UI changes its data-residency messaging based on the active provider.
