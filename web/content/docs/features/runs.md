---
title: "Run an agent and review results"
description: "Start an installed agent, find a past run, check failures and approvals, export a report and save a resolution."
---

# Run an agent and review results

Use **Agents** to start a check and **Runs** to follow it, review a proposed change or retrieve a report. A run stays with the organization where it started, even if you switch organizations.

## Start a run

1. Select the organization you want to check. Open **Agents → Installed** and search for a read-only agent such as [Compliance overview](../generated/agents/compliance-overview.md). If it is missing, install it from [Marketplace](marketplace.md).
2. Select the agent's name to inspect its settings and [delivery rules](../connectors/delivery-rules.md). A read-only check can still send a report to a configured destination.
3. Choose **Start run** in the agent details or **Run** in the list. In **Review run**, check the organization, services, permissions, model and where prompts go. If access is missing, follow the prompt to connect the service or add the required access.
4. Choose **Start run** to begin. **Run in background** lets you leave the progress page. Return through **Runs → Running**. To stop queued or running work, open it in the original organization and choose **Cancel run**.

![Review run for Compliance overview showing Contoso, read-only Intune access and the Ollama model](/screenshots/review.webp "Verify the organization, model and permissions before selecting Start run.")

For a write agent, choose **Dry run** and then **Start dry run** to inspect a plan without applying changes or delivering results. **Prepare changes** starts a live review. If the agent proposes changes, you must [review the diff and confirm](../trust/write-confirmation.md) before it can apply them.

## Find a run

**Runs** opens on the active organization. With **No organization** selected, it shows only runs without an organization. The sidebar badge counts reviews across all organizations.

![Runs for Contoso showing an offboarding plan awaiting review above completed compliance reports](/screenshots/runs.webp "Pending decisions appear above History. Use Filter to check the selected organization and trigger.")

| What you need | Where to look |
| --- | --- |
| A pending approval | Choose **Needs review** and then **Review**. If another organization has a pending decision, choose **Show all reviews**. Switch to the owning organization before approving. |
| A previous report | Under **History**, search by agent name, run ID, organization or a phrase from the summary. |
| A missed or failed check | Use **Filter** to choose the agent and the **Scheduled** trigger. Select **Failed** to isolate failures. If no run started, check the [schedule](schedules.md). |
| A test plan | Choose **Dry runs**. Select **All** to see live runs again. |

If a result is missing, clear the search and check **Filter**. The organization, trigger, execution location and agent filters still apply when you select **All**.

## Investigate a result

Open the run and check its date, organization and status. Expand **Run details** to inspect **Pipeline** and **Logs**. For a failed run, start with **Where it stopped** and the recovery message. Check connector failures separately before rerunning an agent that already produced a report.

If a write only partly succeeded or its outcome is uncertain, check the affected objects in the service before retrying. **Mark reviewed** records your review on this device and clears the reminder. The recorded outcome stays unchanged.

On a supported read-only desktop report, choose **Ask about this result** to [review the saved evidence in Chat](intune-chat.md#ask-about-a-saved-report). Check the selected counts or devices and the destination before sending. Use the original account and connection. To read current data, choose **Run again**.

## Save or copy a report

Open **Run actions** (•••) at the top of the run.

![Run actions menu on a completed Compliance overview report showing Copy report, Export, Share and Copy run ID](/screenshots/run-report.webp "Use the menu beside Run again to save the report or copy its ID.")

| Action | Result |
| --- | --- |
| **Copy report** | Copies a plain-text report, including available steps and logs. |
| **Export** | Saves the full run record as JSON. |
| **Share** | Saves a Markdown file, including the result when available. You choose where to send the file. |
| **Copy run ID** | Copies just the identifier. Paste it into **Search runs** to find the same run again. |

Review files and clipboard text for tenant data before sharing them. To trace a write, use the run ID in the [audit log export](../trust/audit.md#trace-a-change).

## Record a resolution

On an eligible finished desktop run, open **Incident record**. Describe what happened and what worked, omit secrets and choose **Save resolution**. The note stays on this device alongside the observed outcome. It stays out of model prompts, exported reports and connector deliveries.

In a new chat, open **Resolution notes** to search previous incidents. In an empty incident record for the same agent, **Use as draft** copies an earlier note for editing. Deleting the chat or run leaves the note in place. To remove it, choose **Delete note** and **Confirm deletion**.
