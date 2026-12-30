---
title: "Changes and drift"
description: "Inspect configuration changes, pin a baseline, compare dates or tenants and review a rollback plan."
---

# Changes And Drift

Open **Changes** to investigate an Intune or Entra configuration change. **Timeline** shows what changed between captures. **Baselines** shows what still differs from a reference you chose.

## Snapshots And Diffs

1. Select the organization and open **Changes → Timeline**. Choose **Refresh** or **Refresh data** to read the active tenant into the [local cache](cache-and-nova.md). The first capture of each resource establishes a starting point. Later refreshes record additions, removals and modifications.
2. Filter by **Resource** and **Date range**. Use **Search changes** to find a policy name, Graph object ID or recorded actor. Choose **Load more** for older entries.
3. Open an entry and compare **Before** and **After** under **Field changes**. **Captured** tells you when OpenAdminOS observed the difference. **History** shows earlier versions when available.
4. Check **Attribution** for a matching cached Intune or directory audit event. **Actor unknown** means the app could not identify an actor. If the audit data is stale, refresh it and check again.

![Windows baseline policy showing a minimum password length change from 12 to 14 and an unknown actor](/screenshots/diff.webp "The field changed between captures. No cached audit event identifies who changed it.")

Tracked resources include compliance policies, configuration profiles, Conditional Access policies, named locations and app registrations. Device inventory, sign-ins and Defender alerts stay out of this timeline. Changes between two captures can go unseen.

Check coverage notices before drawing conclusions. A partial collection cannot establish that an unseen object was removed. If a service or permission is missing, earlier snapshots for that resource are excluded from current comparisons. Restore access in [Connections](../getting-started/organizations.md) and refresh again.

## Set a baseline before a rollout

1. Refresh the tenant while it is in the state you want to keep. Open **Changes → Baselines → Create baseline**, enter a name such as `Before laptop rollout` and choose **Create baseline**. This pins the latest locally captured object versions.
2. After the rollout, refresh again. Check **Drift by resource** for totals, then open a row in **Drift entries** to inspect the fields.
3. To replace the reference, use the active baseline's actions menu and choose **Retire → Retire baseline**. A tenant can have one active baseline. Retirement keeps the history but ends comparisons and releases the pinned versions for pruning. **Rename** only changes the label.

![Baselines tab showing the Create baseline button for a tenant with no active baseline](/screenshots/baselines.webp "Refresh before creating the baseline to capture the settings you want to keep.")

## Review a rollback

Refresh before building a plan. OpenAdminOS builds the plan from local snapshots without a model or a fresh read at approval. If another admin has since edited the object, reject the old plan and start again.

1. Under **Drift entries**, check the objects you intend to restore. Verify the count on the button, such as **Roll back 1 selected**, then select it. With no boxes checked, **Roll back drift** covers **all drifted objects**, including any beyond the display limit.
2. Choose **Build rollback plan**. On the [run page](runs.md), inspect each proposed action. A modified object can have its baseline values restored. An added object can be **deleted**. A removed object may be recreated with a new Graph ID. Check references and assignments after recreation.
3. Review unsupported items separately. Directory roles, domains, app registrations and service principals require manual review. If no action can run, the app stops before confirmation.
4. Reject the plan or follow the [write confirmation](../trust/write-confirmation.md) steps and type the exact phrase shown. The first failed action stops the run. Earlier successes remain in effect. Check the applied count in **Runs**, verify the affected objects and refresh before preparing another plan.

![Two modified policies with only Windows baseline checked and Roll back 1 selected available](/screenshots/drift.webp "Only the checked policy will be included in this plan. A separate review follows.")

## Compare dates or tenants

Open **Changes → Compare**. Both modes use saved data. Select a result to inspect its fields.

- **Over time** compares the last known state at midnight UTC on the **From** and **To** dates. Choose **Run compare**. To include a change captured during Monday, set **To** to Tuesday or later. A retention warning means the earlier state may be incomplete.
- **Between tenants** uses the active tenant as **Tenant A**. Select **Tenant B**, optionally check **Include assignments** and choose **Run compare**. Refresh each tenant separately if data is missing. Only resources both tenants can currently read are compared.

If each tenant has one object of a given resource type, the comparison pairs those two. Otherwise it matches unique display names. Check **Ambiguous** for duplicate or missing names before treating **Only in A** or **Only in B** as evidence of a missing policy. Tenant-specific fields such as object IDs are ignored.

## Check all tenants

With at least two connected Microsoft 365 tenants, choose **Changes → All tenants**. Filter by **Tenant group** and compare **Last capture** with each tenant's baseline and drift counts. **Not evaluated** means there is no active baseline. **No drift** applies only to the tracked configuration compared.

**View changes** switches the active tenant and opens its timeline. **Refresh** reads only the active tenant, even in the all-tenant view.

## Using Drift In Chat

Ask [Tenant Chat](intune-chat.md) “Which Conditional Access policies changed this week?” The read-only `query_drift` tool reads local history. Refresh **Changes** first if you need newer evidence.

## Verify a new Intune role

On a compatible desktop with sandboxed agents enabled, the Intune RBAC Hardener can propose an unassigned Server Operations role. You can prepare a dry run with read permissions. Review the proposed permissions and scope, and use the exact confirmation phrase on the live run. A pending or unknown result needs investigation in Intune before another attempt. An approval request ID cannot identify a created role. If Intune returns an invalid ID, OpenAdminOS stops before assigning anything to that object. Verify the result in Intune before retrying.

The run page checks the returned role ID, permissions, scope tags and assignments. Canceling during Microsoft consent before a write is sent leaves an audit record. **Check again** repeats the reads. After reconnecting, use the same account and app registration to check again. If you can no longer read the role, **Close as unverified** records your decision locally and allows history pruning. It does not change Intune. If a role gained another assignment or a related assignment removal is still pending, undo leaves the role in place.

If you deleted the conversation, open the original completed run in **Runs** and choose **Undo changes**. Start a fresh review using the original account and connection. The app checks the role again and requires typed confirmation before removal. The conversation stays deleted. If the connection changed, review removal in the Intune admin center under **Tenant administration**.

The separate server wipe assessment compares the observed paths to enrolled targets. Creating an unassigned role leaves existing grants in place. If either check lacks evidence, the comparison stays incomplete. Check membership, account status, licensing, role permissions and PIM eligibility in Entra and Intune. For multi-admin approval policies, check the operation, platform and excluded applications. Missing policy details can leave the comparison incomplete. For a targeted script, remediation or Win32 app, confirm whether it runs as System and review its scope tags and excluded groups. Run the auditor again to check remaining access. Reversing an eligible change requires a new review.

## Evidence And Export

Open an entry in **Timeline** and use one of the icons at the top of the drawer.

- **Copy change as Markdown** puts the snapshot ID, capture time and available details on the clipboard. Paste into a file to keep a copy. Check for tenant data, including actor names and field values, before sharing.
- **Pin change to workspace** keeps the evidence and capture time in a [workspace](workspaces.md) for this tenant. Select a workspace, review the preview and choose **Pin change**. If none exists, choose **Open Workspaces** to create one.

## Retention

Open **Settings → General → Change history**. Set **Retention days** from 30 to 730 days (default 180) or choose **Never prune**, then **Save**.

**Prune now** applies the saved policy across tenants on this device. Pruning also runs at startup and during scheduler checks. It removes old snapshots and historical versions while keeping current object state and versions pinned by active baselines. Tenant configuration, run history and chats are unaffected.
