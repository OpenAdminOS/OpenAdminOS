---
title: "Audit log export"
description: "Save a local JSON or CSV audit log, trace a decision or write, and check how long records are kept."
---

# Audit log export

Use the audit log to trace who started a run, whether someone approved a change and what the service returned. An export can include **every organization on this device**, including disconnected organizations. For one report and its findings, use [Runs](../features/runs.md#save-or-copy-a-report).

## Export the log

1. Open **Settings → General → Audit log export**.
2. Choose **json** for the full integrity and filter information or **csv** for a spreadsheet.
3. Leave **Only runs no person started** unchecked for the full log. Select it to focus on schedules, Agent Team assignments, [gateway proposals](../features/gateway.md) that started runs and rollbacks. This excludes events without a run, including refused gateway requests and configuration changes.
4. Choose **Export audit log** and save to a protected local folder. Check the event count and the start of the final hash in the confirmation. OpenAdminOS uploads nothing during export.

![Audit log export with JSON selected and Only runs no person started checked](/screenshots/audit.webp "This selection excludes manual runs. Clear the checkbox to include them and events without a run.")

## Trace a change

In **Runs**, open the run and choose **Run actions → Copy run ID**. Find that `runId` in the JSON events or filter the CSV by it. To narrow the date range, filter a copy by `timestamp`. The original file lists events in recording order.

- Check `initiator` for what started the run. Look for `write.confirmation.accepted` or `write.confirmation.rejected` to see the decision.
- Match `graph.write.attempted` with `graph.write.result` using `attemptId` in `details` or the CSV's `detailsJson`. Approval alone cannot establish that the change succeeded. If the result is missing, check the affected object before retrying.
- For changes to connections, providers or [managed settings](../getting-started/managed-configuration.md), use the full export and filter `source` to `configuration-change`.

Treat exports as sensitive. They can identify administrators, organizations, connector destinations and request paths. The audit log omits typed confirmation phrases and records a digest for Graph request bodies.

## Retention and recovery

Audit events have a **3,650-day** retention period. Disconnecting an organization or pruning run history preserves its audit events. A [local reset](../getting-started/uninstall-and-reset.md) removes the log, so export it first if you need a record.

**Run history retention** in **Settings → General** controls the reports themselves. By default, OpenAdminOS keeps the newest 500 runs plus any queued in the last 180 days. **Prune now** preserves workspace evidence, queued and running work and pending confirmations.

If Settings reports events held only in memory, keep OpenAdminOS open, free disk space and check the app data folder permissions. Reopen **General** and check the notice before exporting again.

OpenAdminOS verifies the stored log before export. If the integrity check fails, it saves no export. Keep copies of `openadminos.db` and `openadminos.db-audit-anchor.json` together for review and notify the device administrator.
