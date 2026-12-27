---
status: published
title: "How do I make an AI agent show a diff and ask for confirmation before it changes my tenant?"
seo_title: "AI agent diff and confirmation before tenant changes"
slug: "make-ai-agent-show-diff-and-confirm-before-changing-tenant"
description: "The plan, diff, human confirmation, execute and record pattern for AI agents that change a Microsoft 365 tenant, and how OpenAdminOS applies it: a diff on every write run, a typed phrase for destructive changes, no skip toggle, plan caps and dry runs."
published_at: "2026-12-27"
updated_at: "2026-12-27"
primary_keyword: "AI agent diff confirmation before changing tenant"
secondary_keywords:
  - "human in the loop AI agent Intune"
  - "AI agent write confirmation Microsoft 365"
  - "typed confirmation destructive actions"
  - "dry run AI agent tenant changes"
  - "AI agent approval before write"
---

# How do I make an AI agent show a diff and ask for confirmation before it changes my tenant?

Split the work into a plan and an execution, and put a person between them. The agent reads the tenant and proposes a list of changes. You see that list as a diff. You confirm it, in a way that cannot be done by accident. Only then does anything run, and the run is kept in a record. OpenAdminOS works this way for every write agent: it always pauses for a diff, destructive operations need a typed phrase such as `RETIRE 47 DEVICES`, and there is no trust-this-agent bypass and no skip toggle.

This guide follows the OpenAdminOS documentation as read on 2026-12-27. Agents, limits and screens change, so re-check the linked pages before you build a process on them.

## The pattern: plan, diff, confirm, execute, record

Any agent that can change a tenant should pass through five steps, in this order.

| Step | What happens | What to check |
| --- | --- | --- |
| Plan | The agent reads the tenant and builds a list of proposed actions. It changes nothing yet. | The plan is a data structure you can inspect, not a stream of live calls. |
| Diff | The plan is shown as what will change: which objects, from what, to what. | You can read every action, not only a summary. |
| Confirm | A person approves. For destructive actions, the person types an exact phrase. | There is no setting that skips this step for an agent you trust. |
| Execute | The approved plan is applied. | What is applied is what was approved, and plans over a limit are refused. |
| Record | The run and its decisions are kept in run history. | You can see later what was proposed, flagged and approved or rejected. |

Two properties make the pattern hold up. First, planning and executing are separate, so a bad proposal can be refused before it touches the tenant. Second, the confirmation is a human act that cannot be turned into a habit: a prompt you can switch off for trusted agents will, over time, be switched off.

Confirmation does not check that the plan is right. It makes a person look at it. The risk rules below help, but they do not cover every risk.

## How OpenAdminOS does it

### Every write run pauses

Write agents always pause before applying changes. In an agent's pipeline, a `write` step emits one action per source item and pauses for typed-phrase confirmation. Every write operation gets a confirmation step, every run, and a plan can only be applied while its organization is the active organization (there is no confirm-all-tenants shortcut). The write confirmation documentation states that there is no trust-this-agent bypass and no skip toggle. If filters match zero items, the run completes as a no-op with nothing to apply.

### A typed phrase for destructive operations

Destructive operations require a typed phrase, such as `RETIRE 47 DEVICES`. The phrase includes a count (47 in that example), so it restates the size of the change. The write safety matrix lists the phrase for each write agent. At the time of reading it included `OFFBOARD N DEVICES` for the Offboarding agent, `DISABLE N GUESTS` for Stale guest cleanup, and `APPLY N RBAC CHANGES` and `DELETE N RBAC OBJECTS` for the Intune RBAC Hardener.

### A cap on the size of the plan

Write plans are limited to 100 actions per run unless the agent's manifest declares a different limit. A manifest can allow at most 1,000 actions and can set tighter limits for individual action kinds. The permissions preview shows the declared limit or the host default before you install or run the agent.

Plans above a limit fail before confirmation. The whole plan is checked again before changes are applied. Nothing is changed when a plan is refused, and the host does not silently truncate it: you narrow the selection and run the agent again. An agent update that raises or removes a declared limit requires trust review.

### Dry run before the real run

On a write agent started manually, choose **Dry run** beside **Prepare changes** on the agent's detail page, or on its suggestion in Chat. The dry run reads the tenant and prepares the same proposed actions and diff as a normal run. The result is labeled **Dry run: not applied** and states which tenant was left unchanged (an empty dry-run plan keeps the same label). There is no Apply button and no phrase to enter, and the host blocks Graph writes, connector changes and notifications, and automatic result delivery while it runs. Tenant prompts during a dry run still follow the selected local or hosted provider's data handling.

**Run for real** then starts a new run, reads current tenant data and builds a fresh plan for normal review and confirmation. A dry-run plan can never be applied directly. Dry runs are available only for write agents started manually. Schedules and Agent Team assignments continue to use their normal run flow, which still pauses for human diff review and typed confirmation rather than applying changes unattended (Agent Team approval proposals also expire after their configured window, one day by default).

### Local risk flags and an extra checkbox

Before showing a plan, OpenAdminOS checks the proposed actions locally with a fixed set of rules. A summary appears above the diff, and affected actions carry markers. The check flags Conditional Access and privileged role changes, destructive managed-device actions, deletion of users, groups, applications or service principals, application credential changes, and requests outside an agent's declared Graph operations. Warnings identify assignments that target All users or All devices, and plans with more than three times the agent's historical confirmed-plan median action count in the same tenant (without confirmed-plan history, there is no size warning).

Danger flags require you to select **I have reviewed the flagged actions** as well as type the exact confirmation phrase before Apply is available. Warnings are informational. Flags remain in the run's history after approval or rejection. If the check cannot run, the screen says **Risk check could not run** and asks you to review every action manually; typed confirmation remains available. A plan without flags still needs your review.

### Write scopes only when a write agent runs

Connecting a tenant requests the four sign-in scopes (`openid`, `profile`, `offline_access`, `User.Read`) plus read-only Graph scopes for the services and parts you connect, not write permissions. Write permissions are not part of connecting: each write agent requests its own scope when it runs, with its own Microsoft consent screen, and the run review says so first. Scheduled runs never open a sign-in, so a write scope that has not been granted is not requested in the background. Permissions are delegated, so a write also needs a signed-in admin whose own roles allow it. See [How to give an AI agent read-only access to your tenant and keep write access separate](https://www.openadminos.com/blog/give-ai-agent-read-only-tenant-access-keep-write-separate).

## What a review looks like

For a write agent such as the Offboarding agent, the sequence is:

1. Start with **Dry run**. Read the diff and the risk summary. Nothing in the tenant changes.
2. Narrow the selection if the plan is larger than you expected, and dry-run again.
3. Choose **Run for real**. The agent builds a fresh plan from current data.
4. Read the diff again. If danger flags appear, select **I have reviewed the flagged actions**.
5. Type the exact confirmation phrase yourself, as shown on the screen (for the Offboarding agent, `OFFBOARD N DEVICES` with N replaced by the count), then apply.

## If you build your own approval layer

If you are putting this pattern around your own scripts or agents, these are the properties worth keeping:

- Make the plan a stored, inspectable object, and apply exactly that object.
- Refuse oversized plans before the confirmation, and do not truncate them quietly.
- Show the diff at object level, with the before and after values.
- Make the confirmation phrase include the count, so it restates the scale of the change.
- Offer a dry run that cannot write, enforced by the host and not by the agent's good behavior.
- Do not offer a setting that skips confirmation for trusted agents.
- Keep the plan, the flags and the decision in the run history.

## Limits to be honest about

- **Confirmation is not correctness.** The typed phrase makes a person approve each change. It does not check that the plan is right, and the risk rules do not cover every risk.
- **Roles still set the ceiling.** If the signed-in account holds a privileged write role, the ceiling is as high as that role.
- **Models see tenant data.** Reading the tenant to build a plan still involves a model. Tenant data stays on the device only when a local model is used. With a hosted provider, prompts and the relevant tenant context go to that provider. See [Does an AI agent for Intune send your tenant data to the cloud?](https://www.openadminos.com/blog/does-ai-agent-for-intune-send-tenant-data-to-cloud).
- **Dry run is manual only.** Scheduled runs and Agent Team assignments use their normal run flow (they still pause for human confirmation before any write is applied).
- **Run history, not a central audit log.** OpenAdminOS stores the run, proposed plan, risk flags and your approval or rejection in local run history on the device. An activity dashboard and audit log for governance is listed as planned in the README, not shipped yet.
- **Revoking is separate.** Disconnecting a tenant in the app does not remove consent in the tenant. See the revocation section of [the read-only access guide](https://www.openadminos.com/blog/give-ai-agent-read-only-tenant-access-keep-write-separate).

For the reasoning behind scopes and read and write modes, see [Microsoft Graph and AI agents](https://www.openadminos.com/blog/microsoft-graph-and-ai-agents). A worked example of a write agent is [How to clean up stale guest accounts in Entra ID with an AI agent](https://www.openadminos.com/blog/clean-up-stale-guest-accounts-entra-id-ai-agent). The write confirmation reference is at [docs.openadminos.com/trust-model/write-confirmation](https://docs.openadminos.com/trust-model/write-confirmation), the authentication reference is at [docs.openadminos.com/trust-model/authentication](https://docs.openadminos.com/trust-model/authentication), the write safety matrix is at [docs.openadminos.com/agents/write-safety-matrix](https://docs.openadminos.com/agents/write-safety-matrix), and the installers are at [/download](https://www.openadminos.com/download).

OpenAdminOS is an independent project and is not made or endorsed by Microsoft.

## FAQ

### How do I make an AI agent show a diff and ask for confirmation before it changes my tenant?

Separate planning from executing: the agent proposes a list of changes, you see them as a diff, you confirm, and only then is the plan applied and recorded. In OpenAdminOS every write agent works this way. It always pauses for a diff, and destructive operations need a typed phrase such as `RETIRE 47 DEVICES`.

### Can I turn off the confirmation for an agent I trust?

No. There is no trust-this-agent bypass and no skip toggle. Every write run pauses for confirmation, every time.

### Can I preview what a write agent would do without changing anything?

Yes, for a write agent started manually. **Dry run** prepares the same proposed actions and diff, labels the result **Dry run: not applied**, and blocks Graph writes. A dry-run plan can never be applied directly; **Run for real** builds a fresh plan.

### How many changes can one write run make?

Up to 100 actions by default. An agent's manifest can declare a different limit, up to 1,000. A plan over the limit fails before confirmation, and nothing is changed.

### Does the app ask for write permissions when I connect a tenant?

No. Connecting requests sign-in and read scopes only. Each write agent requests its own write scope when it runs, with its own Microsoft consent screen.
