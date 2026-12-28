---
title: "Changes and drift"
description: "How OpenAdminOS records tenant configuration drift over time."
---

# Changes And Drift

The Changes page is a tenant drift timeline. It shows how the active tenant's configuration has moved over time, computed from local cache snapshots taken as OpenAdminOS reads the tenant.

Changes is a top-level surface and is scoped to the active tenant. Switching tenants shows that tenant's own timeline.

## Snapshots And Diffs

OpenAdminOS keeps versioned configuration snapshots. Each new snapshot is compared field by field against the previous one, so the timeline shows exactly which fields changed rather than a vague "something changed" entry. Newest snapshot changes appear first.

The first snapshot for a tenant is a baseline reference point, not a list of additions. Later snapshots compare against that baseline to detect drift. Each entry carries audit attribution where the underlying Graph data provides it.

Snapshots are built from the local Graph cache, so the timeline reflects what OpenAdminOS has read, with each entry's snapshot id and freshness visible.

## Using Drift In Chat

The read-only `query_drift` tool lets [Tenant Chat](intune-chat.md) answer questions about recorded changes without leaving the app. Like the rest of Chat, it is read-only and never writes back to the tenant.

## Verify a new Intune role

On a compatible desktop with sandboxed agents enabled, the Intune RBAC Hardener can propose an unassigned Server Operations role. You can prepare a dry run with read permissions. Review the proposed permissions and scope, and use the exact confirmation phrase on the live run. A pending or unknown result needs investigation in Intune before another attempt. An approval request ID cannot identify a created role. If Intune returns an invalid ID, OpenAdminOS stops before assigning anything to that object. Verify the result in Intune before retrying.

The run page checks the returned role ID, permissions, scope tags and assignments. Canceling during Microsoft consent before a write is sent leaves an audit record. **Check again** repeats the reads. After reconnecting, use the same account and app registration to check again. If you can no longer read the role, **Close as unverified** records your decision locally and allows history pruning. It does not change Intune. If a role gained another assignment or a related assignment removal is still pending, undo leaves the role in place.

If you deleted the conversation, open the original completed run in **Runs** and choose **Undo changes**. Start a fresh review using the original account and connection. The app checks the role again and requires typed confirmation before removal. The conversation stays deleted. If the connection changed, review removal in the Intune admin center under **Tenant administration**.

The separate server wipe assessment compares the observed paths to enrolled targets. Creating an unassigned role leaves existing grants in place. If either check lacks evidence, the comparison stays incomplete. Check membership, account status, licensing, role permissions and PIM eligibility in Entra and Intune. For multi-admin approval policies, check the operation, platform and excluded applications. Missing policy details can leave the comparison incomplete. For a targeted script, remediation or Win32 app, confirm whether it runs as System and review its scope tags and excluded groups. Run the auditor again to check remaining access. Reversing an eligible change requires a new review.

## Evidence And Export

A drift diff can be split into tenant-scoped [Workspace](workspaces.md) evidence, keeping the snapshot id and freshness with the pinned entry. Individual entries export to a local Markdown record that includes the snapshot reference. Nothing is uploaded.

## Retention

Drift history is stored locally under configurable retention controls, alongside run-history retention in Settings. Pruning is local only and does not touch tenant configuration, chat history, or connector audit records.
