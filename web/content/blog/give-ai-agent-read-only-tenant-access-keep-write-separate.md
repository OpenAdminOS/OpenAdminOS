---
status: published
title: "How to give an AI agent read-only access to your tenant and keep write access separate"
seo_title: "Give an AI agent read-only tenant access"
slug: "give-ai-agent-read-only-tenant-access-keep-write-separate"
description: "How OpenAdminOS keeps read and write access to a Microsoft 365 tenant apart: read scopes at connect, write scopes only when a write agent runs, your own roles as the ceiling, and diff confirmation (with a typed phrase for destructive changes)."
published_at: "2026-12-26"
updated_at: "2026-12-26"
primary_keyword: "AI agent read-only access to tenant"
secondary_keywords:
  - "read-only Microsoft Graph permissions AI agent"
  - "separate read and write access Intune"
  - "least privilege AI agent Entra"
  - "delegated permissions AI agent"
  - "AI agent write confirmation"
---

# How to give an AI agent read-only access to your tenant and keep write access separate

Connect the tenant with read scopes only, sign in with an account that holds read roles, and run read agents first. In OpenAdminOS, connecting a service requests delegated read scopes. A write agent asks for its own write scope only when it runs, with its own Microsoft consent screen, and then pauses for diff confirmation (with a typed phrase for destructive operations) before it changes anything. Disconnecting does not remove consent in the tenant, so plan to review and revoke that in Microsoft Entra.

This guide follows the OpenAdminOS documentation as read on 2026-12-26. Permissions, roles and licenses change, so re-check the linked pages before you build a process on them.

## Three layers, not one switch

There is no single "read-only mode" toggle that does all the work. Access is held back by three separate layers, and each one can say no.

| Layer | What it controls | Where it is set |
| --- | --- | --- |
| Consented scopes | Which Microsoft Graph permissions the app has been granted in the tenant | The connect dialog and Microsoft's consent screen |
| Your roles | What the signed-in admin may read or change, regardless of consent | Entra and Intune role assignments |
| Write confirmation | Whether a write plan is applied at all | Diff confirmation every run, plus a typed phrase for destructive actions |

The app uses delegated permissions only. It has no application permissions and cannot act without a signed-in admin. Microsoft grants a request only when both the consented scopes and the signed-in user's roles allow it, so the effective access is the intersection of the two.

## Layer 1: read scopes at connect

When you connect a service, the app requests read scopes for the parts you choose. Connecting Intune requests 10 delegated Microsoft Graph read scopes, Entra requests 14, and Defender requests 3, each on top of the four sign-in scopes (`openid`, `profile`, `offline_access` and `User.Read`); scopes shared across services are requested once. You can choose all of a service's parts or only some of them, and add the rest later.

Three details are useful when you review the consent request:

- **Nothing preselected by default.** With the OpenAdminOS app, the connect dialog needs at least one service and preselects none, except when opened from Chat's not-connected card, which selects the service and part the question needs.
- **Admin consent for the read scopes.** Every service scope needs admin consent, granted once per tenant. A Global Administrator or Privileged Role Administrator can do it, and so can a Cloud Application Administrator or Application Administrator, because the app requests no Graph application permissions.
- **Your own registration is an option.** If your organization does not allow third-party multi-tenant applications, you can connect with your own app registration and decide the permissions yourself. The app cannot change that registration. It shows the permissions it needs and scripts you can review.

The per-scope reasons are in the generated reference pages for [Intune](https://docs.openadminos.com/services/intune), [Entra](https://docs.openadminos.com/services/entra) and [Defender](https://docs.openadminos.com/services/defender), and the full list is in the [Graph scope matrix](https://docs.openadminos.com/agents/graph-scope-matrix).

## Layer 2: your roles set the ceiling

Consent never adds rights. A user without an Entra or Intune admin role cannot read admin data through OpenAdminOS, even after a Global Administrator has consented to the scopes. An Intune administrator whose role is limited by scope tags sees the same limited set of devices and policies in the app as in the Intune admin center.

That makes the account you sign in with the second control. The roles documentation suggests this setup:

1. A Global Administrator or Privileged Role Administrator connects the tenant once and grants consent for the services the team uses.
2. Admins sign in with daily accounts that hold a read role, for example Global Reader, plus Security Reader when Defender is connected and Reports Reader when audit logs matter.
3. Intune teams that use scope tags use an Intune Read Only Operator assignment with the right scope tags, so the app sees what they see in Intune.

The documentation warns against using Intune Administrator as a daily read role: it has global read and write across Intune and is a privileged role. The same logic applies to the write side. If the account you sign in with has no write role, a write agent's request will not succeed for it, whatever was consented.

## Layer 3: write scopes arrive with the write agent

Write permissions are not part of the connect step. The documentation says there are none by default, and each write agent requests its own scope when it runs, with its own Microsoft consent screen. The run review says so before the run starts. Scheduled runs never open a sign-in, so a write scope that was not already granted is not requested in the background.

The Graph scope matrix shows these as run-time-only scopes. For example, the Offboarding agent uses `DeviceManagementManagedDevices.PrivilegedOperations.All`, the Intune RBAC Hardener uses `DeviceManagementRBAC.ReadWrite.All`, and Stale guest cleanup uses `User.ReadWrite.All`. The write safety matrix lists each write agent with its confirmation phrase, for example `OFFBOARD N DEVICES`, `DISABLE N GUESTS` and `APPLY N RBAC CHANGES`.

The catalog classifies every agent as `read` or `write` from its reviewed metadata, so you can see the mode before you install anything. See the [agent catalog](https://docs.openadminos.com/agents/agent-catalog) and the [write safety matrix](https://docs.openadminos.com/agents/write-safety-matrix).

## What a write run still has to pass

Even with the write scope granted and a role that allows the change, a write agent does not just run. The write confirmation documentation describes these controls.

- **A diff and a typed phrase.** Write agents always pause before applying changes. Destructive operations need a typed phrase, such as `RETIRE 47 DEVICES`.
- **No skip and no trust.** There is no trust-this-agent bypass and no skip toggle.
- **A cap on the plan.** A plan is limited to 100 actions per run unless the manifest declares a different limit, and a manifest can allow at most 1,000. Plans above the limit fail before confirmation, and nothing is changed when a plan is refused.
- **Dry run.** On a manually started write agent, **Dry run** prepares the same proposed actions and diff, labels the result **Dry run: not applied**, and blocks Graph writes. A dry-run plan can never be applied directly. **Run for real** builds a fresh plan.
- **Risk flags.** A local rule check flags things like Conditional Access and privileged role changes, destructive device actions and deletions. Danger flags require an extra review checkbox before Apply is available. A plan without flags still needs your review.
- **Per run, per tenant.** Dry runs are available only for write agents started manually, while schedules and Agent Team assignments continue to use their normal run flow. Across tenants, write agents still need per-run plan review and typed confirmation, and there is no confirm-all-tenants shortcut.

## Tenant Chat is read-only on its own

If you only want to ask questions, you do not need a write agent at all. Tenant Chat never performs Graph writes and never triggers connector delivery. A question that implies a change is answered as a question about current state. See [How to ask questions about your Intune and Entra tenant in plain language](https://www.openadminos.com/blog/ask-intune-entra-questions-plain-language-without-graph-queries) for how it works and how to read its **What ran** trace.

## A practical checklist

Before the first connection:

- Create or pick a dedicated admin account for this use, not a shared or break-glass account.
- Give it the narrowest read roles that cover the services you connect, such as Global Reader and, where needed, Security Reader and Reports Reader. Do not give it a write role until you need one.
- Decide whether to use the published OpenAdminOS app or your own app registration. If third-party multi-tenant apps are not allowed in your tenant, use your own.

At consent:

- Connect only the services and parts you need. Add more later.
- Read the scopes on Microsoft's consent screen. Apart from the four sign-in scopes, everything on it at connect time should be a read scope.
- Have the consent granted by a role that is allowed to grant it, once, and then sign in daily with the read account.

Before trusting any agent:

- Run read agents first and check the results against the admin center.
- Check the agent's mode in the catalog. If it is `write`, find its scopes and its confirmation phrase in the write safety matrix.
- Use **Dry run** on a write agent first, and review the diff.

When a write agent asks for a scope:

- Read what it asks for on the run review and on Microsoft's consent screen. Ask whether the scope matches the change.
- Sign in as an account that has the role the change needs, and no broader one.
- At the confirmation, read the diff and the risk flags. Type the phrase yourself. Do not approve a plan you cannot fully stand behind.

## Limits to be honest about

- **Disconnecting does not remove consent.** Disconnecting an organization deletes its local data and tokens, but the app registration and the admin consent stay in the tenant, and tokens already issued stay valid until they expire. Revoke access in Microsoft Entra to remove it.
- **Revoking affects everyone.** With the published app, the OpenAdminOS enterprise application is shared by every OpenAdminOS user in the tenant. Deleting it or removing its permissions signs out all of them. In the Entra admin center, go to Enterprise applications, select OpenAdminOS, and remove its permissions or delete it. To end sessions that already have tokens, revoke the user's sessions as well.
- **Consent stays until you remove it.** The documentation says the admin consent stays in the tenant after a disconnect. Review the permissions granted to the app in Entra from time to time, including any scope a write agent asked for.
- **Read scopes still expose data.** Read-only is not harmless. The agent reads names, policies and sign-in records. With a hosted model, that context goes to the provider. Tenant data stays on the device only when a local model is used. See [Does an AI agent for Intune send your tenant data to the cloud?](https://www.openadminos.com/blog/does-ai-agent-for-intune-send-tenant-data-to-cloud).
- **Confirmation does not replace judgment.** The typed phrase makes a person approve each change. It does not check that the plan is right, and the risk rules do not cover every risk.
- **Roles are your responsibility.** The app cannot grant itself more than your account has, and it cannot make a broad account safe. If the daily account holds a privileged write role, the ceiling is higher than you may want.

For the reasoning behind scopes and read and write modes, see [Microsoft Graph and AI agents](https://www.openadminos.com/blog/microsoft-graph-and-ai-agents). The authentication reference is at [docs.openadminos.com/trust-model/authentication](https://docs.openadminos.com/trust-model/authentication), write confirmation is at [docs.openadminos.com/trust-model/write-confirmation](https://docs.openadminos.com/trust-model/write-confirmation), roles are at [docs.openadminos.com/services/roles](https://docs.openadminos.com/services/roles), and the installers are at [/download](https://www.openadminos.com/download).

OpenAdminOS is an independent project and is not made or endorsed by Microsoft.

## FAQ

### How do I give an AI agent read-only access to my tenant and keep write access separate?

Connect with read scopes only, sign in with an account that holds read roles, and run read agents first. In OpenAdminOS, connecting a service requests delegated read scopes. A write agent requests its own write scope only when it runs, and then pauses for diff confirmation, with a typed phrase for destructive operations, before it changes anything.

### Does OpenAdminOS ask for write permissions when I connect a tenant?

No. The documentation says there are no write permissions by default. Connecting Intune requests 10 delegated read scopes, Entra 14, and Defender 3, on top of four sign-in scopes (shared scopes are requested once). Each write agent requests its own scope when it runs, and the run review says so first.

### Can an agent do more than my own account can?

No. Permissions are delegated, so every call runs as the signed-in admin. Microsoft grants a request only when both the consented scopes and your roles allow it. Consent cannot add rights your account does not have.

### Can I turn off the confirmation for an agent I trust?

No. There is no trust-this-agent bypass and no skip toggle. Every write run pauses for a diff, and destructive operations need a typed phrase.

### Does disconnecting a tenant remove the app's access?

Not in the tenant. Disconnecting deletes the organization's local data and tokens, but the app registration and admin consent stay in the tenant. To remove access, revoke the permissions or delete the enterprise application in the Entra admin center, and revoke the user's sessions to end tokens already issued.

### Is read-only access safe to give a hosted model?

Read-only limits what the app can change, not what a model sees. With a hosted provider, the prompt and the tenant context in it go to that provider. Tenant data stays on the device only when a local model is used.
