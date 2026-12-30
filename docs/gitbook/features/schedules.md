---
title: "Agent schedules"
description: "Run an installed agent at intervals, on selected days or once. Check the next run, change notifications and recover a paused schedule."
---

# Schedule an agent

Use **Agents → Schedules** to check when an agent will run, which organization it belongs to and where its reports can go. A desktop schedule waits while another [organization](../getting-started/organizations.md) is active.

## Get a report every weekday

1. Select the organization you want to check. Open **Agents → Installed** and choose a read-only agent such as [Compliance overview](../generated/agents/compliance-overview.md). If necessary, install it from the [Marketplace](marketplace.md).
2. Check the agent's [delivery rules](../connectors/delivery-rules.md) for any channels or mailboxes that could receive the report. Run the agent manually to check access and review a sample report. Scheduled runs cannot open a sign-in prompt.
3. Return to the agent and choose **Schedule → Weekdays**. Select **Mon** through **Fri**, set **Local time** to 09:00 and check **Time zone**. The report follows that zone even when you travel. You can also select weekends.
4. Check **First run**, **Scheduled model** and **Expected usage**. If the agent uses a [hosted provider](../trust/hosted-providers.md), its prompts go to that provider on each automatic run.
5. Turn on **Automatic runs** to save. Check the next run in **Agents → Schedules** and open [Runs](runs.md) to review the result.

![Weekdays selected from Monday through Friday at 09:00 in Europe/Berlin, with the first run and expected usage below](/screenshots/weekdays.webp "The preview follows the selected time zone. Turn on Automatic runs to save it.")

Under **Notifications**, choose whether to get a desktop notification on success or failure. **Only when findings change** suppresses unchanged successes. You can still receive failure notifications. These switches leave connector delivery rules unchanged.

## Change the timing or stop a schedule

Open **Agents → Schedules → Edit**. Choose **Save schedule** for calendar changes or **Save interval** for an interval change. Turn off **Automatic runs** to remove a desktop schedule. A separate manual run leaves calendar dates unchanged.

![Schedules tab showing Compliance overview, its next run, result destination and Edit action](/screenshots/scheduled.webp "The schedule belongs to Contoso. This computer needs the app to stay open.")

- **Interval** starts after one full interval. Choose a preset or enter whole minutes or hours under **Custom**, from one minute to 365 days. Write agents can prepare changes on an interval. Applying them always requires [confirmation](../trust/write-confirmation.md).
- **Weekdays** and **Once** are for read-only agents on this computer. For **Once**, pick a future date and time. One attempt turns the schedule off, even if the run fails to start. To try again, open the agent under **Installed**, pick a new date and turn **Automatic runs** back on.

Under **Schedule actions**, **Run due now** starts due checks for the active organization. **Run all scheduled** can also start intervals early. Future calendar runs stay scheduled. The menu calls this **Run intervals and due calendar schedules** when it excludes future dates. A busy agent is skipped and the others can still start.

## Check expected usage

The preview covers the next 30 days or one run for **Once**. It uses up to 20 recent completed runs for the same agent, tenant, provider and model. The range goes from the median to the 90th percentile. Only runs with comparable usage count. One sample gives equal bounds.

On-device models and paired machines have no API charges. Check your Ollama account for Ollama Cloud usage. Subscription tools show token usage against your plan. Azure OpenAI shows a dollar range only when the provider reported costs. Actual usage can vary. The preview uses local history and sets no spending limit.

## If a check did not run

| What you see | What to do |
| --- | --- |
| **Unassigned** | Choose **Edit**, select the organization and choose **Assign**. Make that organization active. |
| **Background runs are off** | Keep OpenAdminOS open. On installed Windows and macOS builds, use **Turn on** or **Settings → General → OS scheduler**. Stay signed in with the computer awake. Linux and development builds require the app to stay open. |
| **Due since** | A missed check runs once when the computer and organization are available. Several missed days produce one report. Check **Runs** for an earlier run still in progress or awaiting approval. |
| **Schedule paused** after a model change | Choose **Review schedule**. Use **Review provider settings** to check where prompts will go. Choose **Use** beside the model you accept. The next run is one interval away or at the next future calendar time. |
| The saved time no longer matches the calendar | Review the new time and choose **Save schedule**. Replace a past one-time date. A clock change skips a missing weekday time and uses the first occurrence of a repeated time. For **Once**, choose a time that exists. |
| A run failed to start | Open the failed run in **Runs**. If access expired, [sign in again from Connections](../troubleshooting/consent-errors.md) and test the agent manually. |

[Agent Team](office.md) has separate schedules and quiet hours. If **Where it runs** offers a paired sandbox, only eligible read-only agents with a saved interval of 15 minutes to 31 days can move there. Check the current location before moving a schedule back to this computer to avoid duplicate runs.
