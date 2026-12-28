---
title: "Tenant Chat"
description: "Ask read-only questions about a connected tenant and see exactly what ran."
---

# Tenant Chat

Tenant Chat is the front door for investigating a connected tenant in plain language. It answers read-only questions about Intune and Entra by making bounded Microsoft Graph calls against the active tenant, then explaining the result.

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

Start an agent from a suggestion or its slash command in an existing organization conversation. Check the settings on the review screen. For example, asking about 45 days of inactivity does not change the agent's thresholds. A shortcut in a new, unsaved chat opens the run in **Runs**.

Use **Open run** or **Review changes** on the conversation card. **Back to conversation** returns to the source. A dry run and a later live run have separate cards. Review or reject a proposed change on its run page. You can cancel queued or running work in its original organization. Pending decisions require approval or rejection. A pending decision stays in Runs even if you delete the conversation. The Runs badge covers all organizations.

If the outcome is partial or uncertain, check the affected objects in the service. **Mark reviewed** records your decision locally and clears the reminder. The original outcome stays visible. Role checks have their own [verification steps](changes.md#verify-a-new-intune-role).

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

Chat uses the active LLM provider. With a local provider, tenant data and prompts stay on the device. With a hosted provider, OpenAdminOS shows the hosted-provider data-flow message before tenant context is sent. See [Hosted providers](../trust/hosted-providers.md) and the LLM provider matrix.

For read-only investigations that span more than one connected tenant, see [Multi-tenant Chat](multi-tenant-intune-chat.md).
