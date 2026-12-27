---
status: published
title: "How to clean up stale guest accounts in Entra ID with an AI agent"
seo_title: "Clean up stale guest accounts in Entra ID"
slug: "clean-up-stale-guest-accounts-entra-id-ai-agent"
description: "How to decide which Entra guest accounts are stale, why you disable before you delete, and how a write agent builds a capped disable plan behind a typed confirmation."
published_at: "2026-12-26"
updated_at: "2026-12-26"
primary_keyword: "clean up stale guest accounts in Entra ID"
secondary_keywords:
  - "stale guest accounts Entra"
  - "disable inactive guest users"
  - "Entra guest user last sign-in"
  - "externalUserState PendingAcceptance"
  - "AI agent for Entra guest cleanup"
---

# How to clean up stale guest accounts in Entra ID with an AI agent

Before you disable a guest, check three things: when the guest last signed in, whether the invitation was accepted or is still pending, and what the guest still owns or can reach. An old sign-in date is a lead, not a verdict. The OpenAdminOS Stale guest cleanup agent turns that lead into a capped disable plan with one rationale per guest, then pauses and asks you to type `DISABLE N GUESTS` before it changes anything. It disables accounts. It does not delete them.

The Microsoft behavior in this guide was checked against Microsoft Learn on 2026-12-26. Microsoft changes these pages, so re-check them before you build a process on them.

## What counts as a stale guest

"Stale" is not a property in Entra. It is a judgment you build from a few signals, and each signal has a blind spot.

| Signal | Where it lives | What it tells you | Blind spot |
| --- | --- | --- | --- |
| Last interactive sign-in | `signInActivity.lastSignInDateTime` | The last time the guest attempted an interactive sign-in | Microsoft says it records the attempt "whether the attempt was successful or not", so a failed attempt also moves it |
| Last successful sign-in | `signInActivity.lastSuccessfulSignInDateTime` | The most recent successful interactive or non-interactive sign-in | Microsoft says the data is not backfilled before it became available on December 1, 2023 |
| Last non-interactive sign-in | `signInActivity.lastNonInteractiveSignInDateTime` | The last time a client attempted (successfully or unsuccessfully) to sign in to the directory on behalf of the guest | Includes failed attempts, and a guest can use a client without signing in to the tenant directly, so Microsoft suggests reading it together with `lastSignInDateTime` |
| Creation date | `createdDateTime` | How long the account has existed | Says nothing about use |
| Invitation state | `externalUserState` | `PendingAcceptance` or `Accepted` for invited guests, `null` for all other users | Only describes invitation status, not activity |

Two rules follow from that table.

1. Missing sign-in data is not proof of inactivity. Microsoft documents that `signInActivity` is not returned for a user who never signed in or last signed in before April 2020, and that `lastSignInDateTime` can be blank for those users. A blank value means "no record", not "safe to remove".
2. Be honest about what the date measures. Microsoft's own guidance says users might not sign in for a while because they are on vacation, and that many organizations treat 90 to 180 days as a reasonable window for inactive accounts. Pick the window on purpose.

A note on freshness: Microsoft says the last sign-in date is associated with the user object, is retained until the next sign-in, and might take up to 24 hours to update. Do not act on a guest who signed in this morning because the report has not caught up.

Microsoft also has its own view of this. The inactive guest report on the ID Governance dashboard in the Entra admin center (which requires Microsoft Entra ID Governance or Microsoft Entra Suite licenses and updates once per day) uses a 90 day threshold by default (configurable), calculates inactive days from the last sign-in date when the guest has signed in at least once, and from the creation date for guests who never signed in. That is a sensible way to look at never-signed-in guests by hand, which the agent below does not cover.

## Disable first, delete later

Disabling a guest sets `accountEnabled` to `false`. Microsoft describes blocking an account as preventing anyone from using it to sign in and access the services and data in the organization. Setting the same property back to `true` unblocks it. Keep token lifetimes in mind if a guest had recent non-interactive activity: Microsoft documents that Entra access tokens last 1 hour by default before authorization policies are reevaluated, and notes that `revokeSignInSessions` does not revoke sign-in sessions for external users because they sign in through their home tenant.

Deletion is a different step with a different recovery story. Microsoft's own access review flow for inactive guests works in two stages: guests who do not sign in for the configured number of days are disabled for 30 days and then deleted, and after deletion you can restore guests for up to 30 days, after which a new invitation is needed. The point to take from this is the order. Disable, wait, and only then decide about deletion.

The OpenAdminOS agent stops at the first stage. Its README states that the cleanup is disable, not delete, and that it is reversible through the same endpoint with `accountEnabled` set back to `true`.

## The review cutoff

The agent has one setting, `inactiveDays`, an integer that defaults to 90. Enabled guests inactive at least that many days are considered for disable. You can change it in the agent's settings before a run. A shorter cutoff produces a longer list and more guests who are simply quiet; a longer cutoff produces a shorter, safer list. Start at the default or higher on the first run and read the results before you tighten it.

## What the agent does, step by step

The agent is a write agent, and every run follows the same pipeline.

1. Load enabled guests. It calls `GET /users` with `$filter=userType eq 'Guest' and accountEnabled eq true` and `$top=500`, selecting the id, display name, user principal name, mail, enabled state, creation date, `signInActivity`, `externalUserState` and `externalUserStateChangeDateTime`. Guests that are already disabled are not loaded, so guests you disabled on an earlier run drop out of the next one.
2. Filter by age. It keeps guests whose `signInActivity.lastSignInDateTime` is at least `inactiveDays` old. Guests with no sign-in timestamp do not match this filter, and the README says the agent will not disable anyone based on missing evidence.
3. Count by invitation state. A transform step counts the stale guests by `externalUserState` (such as `Accepted` and `PendingAcceptance`) and logs the breakdown.
4. Sort and cap. It sorts by oldest sign-in first and keeps at most 50 candidates. The README calls this a cost and blast-radius cap: 50 disable actions per run, each with a matching rationale. If more than 50 guests qualify, the step logs record the total stale count alongside the 50 candidates selected, so you can see how many remain for a later run.
5. Write a rationale for each candidate. For every candidate the model produces one sentence (temperature 0.1, max 80 tokens) during the planning pipeline. The instructions tell it to be terse and factual, never to invent dates or facts, and to treat stale sign-in as "a cleanup signal, not proof that the guest is safe to remove", mentioning the check to make when a record is ambiguous.
6. Plan and confirm. The agent builds one disable action per candidate and pauses. You review the proposed changes and type the confirmation phrase.
7. Apply. Only after you confirm, it sends `PATCH /users/{id}` with `accountEnabled: false`, one request per guest.

In Graph, `$top=500` is the maximum page size when `$select=signInActivity` is set. OpenAdminOS uses `$top=500` as the page size and follows `@odata.nextLink` across pages up to its runtime paging limit (1,000 pages or 100,000 items), failing instead of acting on partial data if a tenant exceeds that limit. The step logs record how many enabled guests were loaded, how many matched the age filter and how many entered the plan.

## The permissions it needs, and why

All three are delegated Microsoft Graph permissions, so every call runs as the admin who signed in. Effective access is the intersection of the scopes consented for the app and that admin's own Entra roles.

| Permission | Used for | What Microsoft says |
| --- | --- | --- |
| `User.Read.All` | Reading the guest list | Listing users needs a delegated read permission, and `User.Read.All` is one of the permissions Microsoft lists |
| `AuditLog.Read.All` | Reading `signInActivity` on each user | Details for `signInActivity` "require a Microsoft Entra ID P1 or P2 license and the `AuditLog.Read.All` permission" |
| `User.ReadWrite.All` | Applying the disable | Microsoft lists it among the permissions that can update a user |

Three details are worth knowing. First, the agent declares a Microsoft Entra ID P1 requirement, in line with Microsoft's license note for `signInActivity`. Second, your own Entra roles still govern what succeeds: Microsoft lists `Reports Reader` as the least privileged role for sign-in activity logs, `User Administrator` for disabling non-admin user accounts, and `Privileged Authentication Administrator` as the least privileged role to update `accountEnabled` for administrator accounts. Third, `User.ReadWrite.All` is broader than the task. For the `accountEnabled` property, Microsoft names `User.EnableDisableAccount.All` together with `User.Read.All` as the least privileged combination. If you review the consent request closely, that is a fair question to ask about any write agent: does the scope match the change? The write step is gated by the typed confirmation either way.

## What the confirmation shows

When the plan is ready, the app shows the proposed changes before anything is sent. Each action is labeled "Disable" followed by the guest's display name and user principal name, is marked as destructive, and includes the `PATCH /users/{id}` request summary and an expandable request preview showing `accountEnabled: false`. Each planned action also records the guest's user id, user principal name, invitation state and last sign-in date in its metadata. If you want to inspect a plan with no Apply button or confirmation phrase, run the agent in Dry run mode first; Graph writes are blocked during a dry run.

To proceed you type `DISABLE N GUESTS`, where N is the number of planned actions. There is no setting that skips this prompt and no way to mark the agent as trusted. The agent does not run unattended: a person approves every run that changes the tenant. For the general pattern, see [How to make an AI agent show a diff and ask for confirmation before it changes your tenant](https://www.openadminos.com/blog/make-ai-agent-show-diff-and-confirm-before-changing-tenant).

Read the rationale with care. The model sees the guest's name, user principal name, invitation state, the date that state last changed, the last sign-in and the creation date. It does not see which groups the guest belongs to, which apps or groups the guest owns, who sponsors the guest or what project the guest is working on. The sentence is a summary of those few fields, not a risk assessment.

## What to check by hand before you approve

Run through this list for anything on the plan that is not obviously abandoned. It takes a few minutes and is the part an agent cannot do for you.

- Ownership. Does the guest still own a group, an app registration or an enterprise application? Find out who else can manage the resource before its owner is disabled.
- Sponsor. Microsoft describes the Sponsors field as the person or group who manages and monitors the lifecycle of the guest, and says the person who sends the invitation becomes the sponsor by default. Ask the sponsor whether the guest is still needed.
- Active project. A guest on a quarterly or annual engagement can look idle for months. Ask the business owner before you disable.
- Pending invitations. A guest with `externalUserState` of `PendingAcceptance` has an account in your tenant without credentials, because authentication happens at the guest's own identity provider. Handle these as invitation hygiene, using `createdDateTime` and `externalUserStateChangeDateTime`, rather than as inactive users.
- Guests who rarely sign in by design. An auditor, a yearly reviewer or a seasonal contractor will fail any short cutoff. Cancel the run, raise `inactiveDays` and run again.
- Interactive only. The agent filters on `lastSignInDateTime`, which is the interactive timestamp. If a guest uses a client that signs in non-interactively, look at `lastNonInteractiveSignInDateTime` and `lastSuccessfulSignInDateTime` in the Entra admin center or Graph before you decide.

If you are unsure about even one guest, do not approve the batch. Adjust the cutoff, rerun and get a plan you can fully stand behind.

## How to roll back

If you disabled a guest who was still needed, set `accountEnabled` back to `true`. That is the same `PATCH /users/{id}` request the agent used, with the opposite value, and Microsoft's own documentation shows the same property being switched back with `accountEnabled = $true` in Microsoft Graph PowerShell.

Keep the list of user principal names from the diff when you approve, so you know exactly what to re-enable if someone calls. Because the agent loads enabled guests only, a re-enabled guest becomes eligible again on the next run unless they have signed in by then.

## Where model prompts go

The rationale step sends a prompt to the model provider you selected, one prompt per candidate. Each prompt contains the guest's display name, user principal name, invitation state, the date that state changed, the last sign-in and the creation date.

- When a local model is used, OpenAdminOS processes the prompts, tenant data and model responses on your computer. The agent's preferred model is a local one.
- With a hosted provider, those prompts (including guest names, user principal names, invitation states, creation dates and sign-in dates) go to that provider. OpenAdminOS shows which kind of provider is selected before the run.

Guest names and user principal names are personal data about people outside your organization, which is a good reason to consider the local path for this agent.

## When Microsoft's own tooling fits better

Microsoft offers a built-in route for the same problem. Access reviews can review inactive guests, and Microsoft's documented pattern disables them and deletes them later. Microsoft states that this feature requires Microsoft Entra ID Governance or Microsoft Entra Suite licenses. It also says the inactivity time you configure does not affect recently created users, so guests who were invited less than the configured number of days ago are not in scope. If you want a recurring, policy-driven review, that is the place to look. The OpenAdminOS agent fits when you want a one-off, human-reviewed pass with a per-guest rationale and a hard cap.

For the device equivalent of this guide, see `/blog/find-inactive-stale-orphaned-devices-intune`. For what an agent is in this context, see `/blog/what-is-an-ai-agent-for-microsoft-365-admins`. For the Graph model behind the scopes, see `/blog/microsoft-graph-and-ai-agents`. For the data boundary, see `/trust-model` and `/blog/why-run-microsoft-365-ai-agents-on-your-own-device`. The agent reference is at `https://docs.openadminos.com/agents/stale-guest-cleanup`, more agents are on `/examples`, and the installers are at `/download`.

## Microsoft sources

These Microsoft Learn pages were read on 2026-12-26:

- `https://learn.microsoft.com/en-us/graph/api/resources/signinactivity`
- `https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0`
- `https://learn.microsoft.com/en-us/graph/api/user-update?view=graph-rest-1.0`
- `https://learn.microsoft.com/en-us/graph/api/resources/user?view=graph-rest-1.0`
- `https://learn.microsoft.com/en-us/entra/identity/monitoring-health/howto-manage-inactive-user-accounts`
- `https://learn.microsoft.com/en-us/entra/identity/users/clean-up-stale-guest-accounts`
- `https://learn.microsoft.com/en-us/entra/external-id/user-properties`
- `https://learn.microsoft.com/en-us/entra/external-id/redemption-experience`
- `https://learn.microsoft.com/en-us/entra/external-id/b2b-sponsors`
- `https://learn.microsoft.com/en-us/microsoft-365/identity/block-user-accounts-with-microsoft-365-powershell`
- `https://learn.microsoft.com/en-us/entra/identity/users/users-revoke-access`
- `https://learn.microsoft.com/en-us/graph/api/user-revokesigninsessions?view=graph-rest-1.0`

OpenAdminOS is an independent project and is not made or endorsed by Microsoft.

## FAQ

### How do I clean up stale guest accounts in Entra ID with an AI agent?

Decide what stale means first: a sign-in cutoff, the invitation state and who still depends on the guest. Then let an agent build the list and a rationale per guest, and review it yourself. The OpenAdminOS Stale guest cleanup agent loads enabled guests, keeps those whose last sign-in is at least your cutoff old (90 days by default), caps the plan at 50, and disables them only after you type `DISABLE N GUESTS`.

### How do I find guests who have not signed in for 90 days?

Request `signInActivity` for guest users and compare `lastSignInDateTime` with your cutoff. For a review on December 26, 2026, the 90 day cutoff is September 27, 2026. In Graph, `signInActivity` must be requested with `$select`, and Microsoft notes that its `$filter` support does not combine with other filterable properties, which is why the agent filters on age after loading the guests. Reading it needs Microsoft Entra ID P1 or P2 and the `AuditLog.Read.All` permission.

### Should I disable or delete stale guests?

Disable first. A disabled guest cannot sign in, and you can switch the account back on by setting `accountEnabled` to `true`. Microsoft's own access review flow disables inactive guests for 30 days before it deletes them, and deleted guests can be restored for up to 30 days. The OpenAdminOS agent only disables.

### How do I undo a guest cleanup?

Send the same update the agent sent, with `accountEnabled` set to `true`, for each guest you need back. Keep the list of user principal names from the confirmation diff so you can find them quickly.

### Does my tenant data leave my computer when I run the agent?

When a local model is used, prompts and tenant data are processed on your computer. With a hosted provider, the prompts (including guest names, user principal names, invitation states, creation dates and sign-in dates) go to that provider, and the app labels the provider before the run.
