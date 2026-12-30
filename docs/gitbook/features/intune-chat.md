---
title: "Tenant Chat"
description: "Ask read-only questions about a connected tenant and see exactly what ran."
---

# Tenant Chat

Select an organization and ask about a device, user or policy. Chat can use the local cache and make read-only requests to connected services. Open **What ran** to check which sources it used. For a question that spans organizations, use [Multi-tenant Chat](multi-tenant-intune-chat.md).

If you start a chat without an organization, you can continue it after connecting. If an earlier answer used tenant data and the app cannot verify which organization it belongs to, start a new conversation. The app keeps the original chat on the device under **Organization unverified**. Its original title and messages stay out of search.

## Start with the morning brief

Open **New chat** with one organization selected. **Morning brief** shows recent checks and alerts from this desktop. Click a count to open its report. **Baseline run** opens the earlier report with matching settings. The comparison uses the most recent check before the 24-hour window when available, otherwise the earliest comparable check inside it. Both reports can cover samples.

![Morning brief for Contoso showing one completed check and one noncompliant device](/screenshots/brief.webp "Open a count for the saved report. Investigate now makes fresh requests.")

**Monitoring** in the sidebar highlights increases in reported problems, failed checks and local schedules that need attention. Use **Manage schedules** to [change what runs](schedules.md). A new connection needs its own reports before there is a trend. Opening the brief makes no live requests.

Choose **Brief me in Chat** or ask “What changed since yesterday?” to add recorded configuration differences and outstanding decisions. A first snapshot sets a baseline. Only later differences count, and timestamp-only updates are excluded. If the local history is truncated, Chat flags the count as a minimum or tells you it could not establish a count. The app records when it observed a difference. The actual change may have happened earlier.

Choose **Investigate now** for live checks. Chat samples up to 50 sign-ins and 50 directory events from the past 24 hours, plus up to 50 enabled guests. Guest activity uses the last recorded sign-in attempt and the cleanup agent's inactivity threshold, normally 90 days. Missing dates do not establish inactivity. Review any gaps before acting. Both briefing options work without setting up a model or approving a hosted send. Starting a suggested agent is a separate decision.

### Review a proposed fix

If Chat suggests **Stale guest cleanup**, choose **Prepare changes**. The agent checks eligibility again and can find guests outside the sample. Review the settings, each target and the diff. Reject the plan or type the confirmation shown on the review page. A dry run changes nothing.

After an approved disable, the desktop reads the affected guest back from Entra. If Entra still shows the account as enabled, the desktop checks once more to allow for replication. It does not repeat the disable, even if Graph throttles the request. An accepted change may still be propagating when both reads finish. Check the result for each account. Copied and Markdown reports show both the apply result and what Entra returned. If an account is still enabled or could not be verified, inspect it in Entra before retrying. **Mark reviewed** clears the local reminder and preserves the recorded outcome. Return to the conversation from the run page.

### Keep a resolution note

Open **Incident record** on a finished run from this connection. Record what worked and select **Save resolution**. The app keeps the observed outcome alongside your note. **Resolution notes** in a new chat lets you search earlier incidents. A suggested agent also shows notes from its previous runs. **Use as draft** copies an earlier note into an empty incident record for editing.

Notes stay on this device for your organization, account and app registration. They stay out of model prompts. Deleting a conversation or run leaves the note available. Delete it from **Resolution notes** or remove the organization's local data. Leave out secrets.

## Investigate a noncompliant device

Try “Why is device \"FIN-05\" noncompliant?” If the name is shared, use “Investigate compliance for Intune device ID &lt;GUID&gt;” with the managed-device ID from Intune.

Ask about one exact device without attaching workspace or run evidence to use the live check without a model. The question and answer stay out of later model prompts. Questions about groups such as Windows 11 devices use ordinary Chat and its provider settings.

Chat checks the settings for up to four affected policies. The table shows each policy and setting state, including errors and conflicts. It also looks for related configuration deployments, Autopilot events, Entra registration and matching device evidence in a sample of recent Defender alerts. Read the coverage notes. A deployment near a compliance failure does not prove it caused the failure. The alert sample can miss threats.

## Work in two conversations

Start a question and choose **New chat** or another conversation. The sidebar shows which answer is running and where a change needs review. Each conversation accepts one answer at a time. Two answers can use the same provider. You can keep typing while an answer runs. **Stop** affects the selected answer. Adding access in another conversation leaves the running answer on its original permissions. Losing access stops it. Switching the active provider or model stops running answers in other conversations too.

Reloading the window reconnects to running answers. If the desktop process stopped, review the interrupted question before sending it again. The app does not resume writes on restart.

## What Chat Can And Cannot Do

Chat is read-only. It never performs Graph writes and never triggers connector delivery. Questions that imply a change are answered as questions about current state, not carried out. To change tenant configuration you install and run a write agent, which still pauses for typed confirmation.

General questions can be answered without an organization. Tenant reads require a connected organization and the permissions for each source.

## Bounded Tool Calls

Chat works by calling a small set of read-only tools rather than free-forming Graph queries. Tool progress is streamed as the answer is built, and each run persists a "What ran" trace so you can see which tools were called and what they returned. When the model cannot produce a grounded answer, Chat falls back to a deterministic response instead of guessing.

Chat can also read the tenant drift timeline through the read-only `query_drift` tool. See [Changes and drift](changes.md) for how that history is recorded.

## Related Agents

When a question maps to an installed agent, Chat surfaces a conservative, locally matched hint pointing to that agent. The hint is deterministic keyword and synonym matching against your installed agents, shown as a dismissible card in the transcript. It never installs or runs anything on its own.

## Follow a run

[Runs](runs.md) opens on the active organization. With **No organization** selected you see only runs without an organization. Choose **Filter** to view another organization or all organizations. **Show all reviews** lists pending decisions across organizations. Switch to the owning organization before approving a change.

Start an agent from a suggestion or its slash command in an existing organization conversation. Check the settings on the review screen. For example, asking about 45 days of inactivity does not change the agent's thresholds. A shortcut in a new, unsaved chat opens the run in **Runs**.

Use **Open run** or **Review changes** on the conversation card. **Back to conversation** returns to the source. A dry run and a later live run have separate cards. Review or reject a proposed change on its run page. You can cancel queued or running work in its original organization. Pending decisions require approval or rejection. A pending decision stays in Runs even if you delete the conversation. The Runs badge covers all organizations.

If the outcome is partial or uncertain, check the affected objects in the service. **Mark reviewed** records your decision locally and clears the reminder. The original outcome stays visible. Role checks have their own [verification steps](changes.md#verify-a-new-intune-role).

## Ask about a saved report

Open **Runs**, choose a completed report and click **Ask about this result** beside **Run again**. If the run started in Chat, it opens the original conversation. Other supported reports get a conversation of their own. Opening the preview sends nothing.

For **MFA gap audit**, review the organization, report date and destination. Keep the counts you want to discuss, such as accounts without usable MFA, admins and guests. Click a suggested question to edit it or type your own. For example, “Which groups should I prioritize, and what should I check before enforcing MFA?” Choose **Send** when ready.

The attachment includes the report title, date and selected counts with their labels. Account lists, IDs, logs and report prose stay out of the attachment. Counts can overlap. They cannot establish which individual accounts a policy protects. A hosted model requires a fresh confirmation for each question. Review anything you type separately.

The selection applies to one question. Choose **Ask about this result** below the answer to attach the report again, or **Open run** to inspect the tables. Chat uses the saved snapshot and excludes the exchange from later prompts. For current data, choose **Run again**.

This works for supported read-only desktop reports in their original organization and connection. If an older report has no saved account and connection, choose **Run again** and use the new result. If the conversation has an unrelated draft, finish or clear it before attaching a report.

## Ask about inactive devices

On a completed **Find inactive devices** card, choose **Ask about this result**. Check the date, thresholds, destination and selected devices. The preview includes up to 20 distinct devices. Deselect any rows to omit, or choose **Remove** to detach the result.

Ask “Which of these are company-owned?” for a local filter. Missing ownership stays unknown. Other questions may send selected device names, ownership, last sync, thresholds and the report date to your chosen model. Hosted sends use your redaction settings and require a fresh confirmation for that question and selection. If the confirmation expires, review the rows and send again. The question and answer stay visible in the conversation. Chat excludes both from later model prompts. For current data, run the agent again.

## Investigate sign-in failures

Try “Investigate sign-in failures for group "Finance" over the last 7 days after our device rollout”. You can also write “for the Finance group”. Put multi-word names in quotation marks, as in “for group "Field Services" over the last 7 days”.

If an installed workflow covers the request, Chat offers it for review first. Broader keyword matches appear as suggestions while Chat answers.

The group check needs one unique Entra group and a window of 1–30 days. If you list multiple groups or windows, or add a filter such as a weekday or a person, Chat asks you to narrow the question before reading data.

An individual question like “Why did Alex’s sign-in fail? He was removed from the Finance group yesterday.” stays in ordinary Chat. Adding “Only in the Finance group” instead makes the group a filter. You can also ask which groups were affected. Mentioning Group Policy or a device named GROUP-LT-42 does not start a group check.

Chat can mistake background details such as “For context, Alex left the Finance group” for a filter. If Chat asks for a group unnecessarily, ask about the individual first. For a group check, quote names containing periods, such as "St. Louis". Unquoted abbreviations can send the full question to ordinary Chat.

The check samples up to 50 current group members and 50 tenant sign-ins. Only matched failures appear in the evidence table. Sort by clicking a column heading. Use **Pin response to workspace** to save the answer and its evidence tables.

A sample can miss events. Current membership, cached device posture and recorded policy changes cannot establish why an earlier sign-in failed. Check the listed event IDs in Entra before making changes.

## Providers And Data Flow

For questions that use a model, check the selected destination. **On this device** keeps model processing here. [Paired machines](machines.md) share processing over an encrypted link. For a [hosted model](../trust/hosted-providers.md), check the confirmation and your [redaction settings](../trust/redaction.md). Public references have [separate query rules](marketplace.md#what-leaves-the-device).

For read-only investigations that span more than one connected tenant, see [Multi-tenant Chat](multi-tenant-intune-chat.md).
