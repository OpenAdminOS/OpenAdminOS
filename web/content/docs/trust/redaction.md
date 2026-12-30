---
title: "Model request redaction"
description: "Choose which identifiers OpenAdminOS replaces in model requests and inspect the text sent for a Chat answer."
---

# Model request redaction

OpenAdminOS replaces recognized identifiers in text sent to [hosted models](hosted-providers.md) by default. For example, a prompt about `adele.vance@contoso.com` can reach the model as a question about `USER_1`. The app uses the same replacement throughout the conversation or run and restores the real value in the answer on your device.

The model still receives the surrounding text. Remove private details you do not need before pasting a question, spreadsheet or report. A role, location or description can identify someone even when their name is hidden.

## Choose what gets replaced

Open **Settings → Privacy → Redaction**, or search Settings for **Redaction**.

| Control | Scope and default |
| --- | --- |
| **Redact for this organization** | On by default for hosted text requests. Select the organization before changing it. Turning it off can send real names and identifiers. In a multi-tenant request, redaction stays on if any included organization requires it. |
| **Also replace identifiers for local models** | Off by default. Turn it on to apply the categories to local text requests, including [paired machines](../features/machines.md). This choice applies across organizations. |
| **What gets replaced** | The category switches apply across organizations. All start on except **Posture and configuration**. Each row shows an example. |

![Privacy settings showing redaction enabled for the organization and disabled for local models](/screenshots/redaction.webp "Use the organization switch for hosted requests. The local model switch and category choices apply across organizations.")

OpenAdminOS removes recognized secrets from hosted text requests even when organization redaction is off. Keep secrets out of prompts. A switch marked **Set by your IT department** follows [managed configuration](../getting-started/managed-configuration.md#redaction-for-model-requests).

## Check the limits before sending

- **Users** uses known fields, the local cache and patterns in text. It can miss single names, lowercase names and names in unfamiliar formats. It can also mistake a label for a person or combine adjacent spreadsheet cells.
- **Scripts and remediations** replaces recognized script bodies with a hash, byte count and line count. Review any script you paste as ordinary text.
- **Posture and configuration** withholds covered fields such as individual MFA registration, passwordless capability and password reset status. A model cannot answer questions that need those fields. Aggregate counts and descriptions you type may still disclose a person's status.

Text redaction does not obscure screenshots or change the values in a [write review](write-confirmation.md). Inspect images and proposed changes separately.

## Inspect a Chat answer

After a hosted answer, expand **View what was sent** when it appears below the answer. Compare the **Prompt** and **System instructions** for each recorded call with the **Pseudonym** and **Real value (on this device only)** columns. The key stays on your device. Close the panel before sharing your screen.

![A synthetic account address shown locally and replaced by USER_1 in the prompt](/screenshots/sent.webp "Compare the local key with the prompt. The model received USER_1 in place of the address.")

The panel records up to 50 calls and 256,000 characters per answer and flags omitted calls. It shows text supplied to the model provider. [Public references](../features/marketplace.md) and [report deliveries](../connectors/delivery-rules.md) have separate controls.

## If a request is blocked

OpenAdminOS checks the text again before sending. If it detects a remaining value from an enabled category, it stops that request. Earlier calls for the same answer may already have completed. Rephrase the question without the flagged information, review the category in **Settings → Privacy → Redaction** or choose a model under **On this device** in Chat.
