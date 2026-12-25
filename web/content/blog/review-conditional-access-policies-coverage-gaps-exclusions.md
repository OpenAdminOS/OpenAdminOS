---
status: published
title: "How to review Conditional Access policies for coverage gaps and broad exclusions with an AI agent"
seo_title: "Review Conditional Access coverage gaps and exclusions"
slug: "review-conditional-access-policies-coverage-gaps-exclusions"
description: "What a Conditional Access policy review should check, why exclusions and report-only policies matter, and how a read-only OpenAdminOS agent reviews the policy set."
published_at: "2026-12-25"
updated_at: "2026-12-25"
primary_keyword: "review Conditional Access policies"
secondary_keywords:
  - "Conditional Access coverage gaps"
  - "Conditional Access exclusions review"
  - "Conditional Access report-only policies"
  - "AI agent for Conditional Access"
  - "Policy.Read.All Conditional Access"
---

# How to review Conditional Access policies for coverage gaps and broad exclusions with an AI agent

Yes, an AI agent can review a Conditional Access policy set for coverage gaps and broad exclusions, as long as you read the result as an advisor's review and not as proof. The agent reads every policy, groups them by purpose, and points at what looks uncovered, what is excluded, and what is not enforcing. It cannot see group membership or real sign-in traffic, so it cannot prove that a user is covered or that enforcing a change is safe. The read-only OpenAdminOS Conditional Access explainer agent works this way and changes nothing in the tenant.

The Microsoft behavior in this guide was checked against Microsoft Learn on 2026-12-25. Microsoft changes these pages, so re-check them before you build a process on them.

## What a coverage review should check

Microsoft's own baseline guidance gives a useful checklist. Each row below is a question the policy set should be able to answer.

| Area | What to look for | Microsoft Learn source |
| --- | --- | --- |
| All-user MFA | A policy that targets all users and all resources, with no app exclusions, and requires multifactor authentication. Microsoft recommends every organization create this baseline | Require multifactor authentication for all users |
| Legacy authentication | A policy that blocks the client app types `Exchange ActiveSync clients` and `Other clients`. Microsoft recommends blocking legacy protocols that do not support multifactor authentication | Block legacy authentication with Conditional Access |
| Emergency access accounts | These accounts are excluded from policies that block or restrict sign-in, so a misconfigured policy cannot lock everyone out | Manage emergency access accounts in Microsoft Entra ID |
| Service accounts and service principals | Calls made by service principals are not blocked by policies scoped to users, so they need their own design, such as Conditional Access for workload identities | Block legacy authentication with Conditional Access |
| Device code flow | Microsoft recommends getting as close as possible to a unilateral block on device code flow, and allowing it only in documented, secured cases | Block authentication flows with Conditional Access policy |
| Policy state | Which policies are enforcing, which are report-only and which are disabled | Plan a Conditional Access deployment; Conditional Access insights and reporting |

A review that cannot answer one of these rows from the policy records should say "not proven" for that row. That wording is deliberate, and the last section explains why.

## Why exclusions deserve their own pass

Every Conditional Access exclusion is a hole in a policy, and some holes are required. Microsoft recommends excluding emergency access (break-glass) accounts and considering service accounts and service principals, such as the Microsoft Entra Connect Sync account (or the Directory Synchronization Accounts role for hybrid sync). It also says to create a dedicated security group for emergency access accounts and to test those accounts regularly, for example every quarter.

So the useful question is not "does this policy have exclusions", it is "who is excluded, and is each exclusion intended". A review should list, per policy:

1. Which users, groups and roles are excluded.
2. Whether the exclusion looks like an emergency access group or like something that grew over time.
3. Whether the same exclusion repeats across policies, which makes one group a hole in the whole set.
4. Which apps, locations, platforms and client app types are excluded.

One limit applies here. Graph policy records contain object IDs rather than group memberships, and compact policy records reduce those to counts. A policy that says "all users except 1 group" does not tell you who is in that group. A review that reads policies alone can flag the exclusion and ask you to check the group, but it cannot name the people.

## Why report-only and disabled policies change the answer

A policy in report-only mode evaluates and logs, but it does not enforce its grant or session controls. A disabled policy does nothing. Both can look like coverage on a list of policy names. A good review keeps the three states apart: enforcing, report-only and disabled. Graph reports them as the `state` values `enabled`, `enabledForReportingButNotEnforced` and `disabled`.

Microsoft's guidance for rolling out a policy is to create it in report-only mode first, review the impact, and only then move the toggle to On. Microsoft also warns that editing an existing policy from On to Report-only disables its enforcement. A review should therefore never suggest flipping an enforced policy to report-only to test a change. Test a proposed edit as a new report-only copy instead, and keep the enforced policy in place while you check. Note that Microsoft documents one blind spot: report-only mode does not evaluate policies scoped to User Actions, such as registering security info, so test those with a separately scoped pilot group instead.

For the sign-in side of this, see [How to explain failed Entra sign-ins and Conditional Access results with an AI agent](https://www.openadminos.com/blog/explain-failed-entra-sign-ins-conditional-access), which covers per-policy results and report-only results in the sign-in logs.

## How policies add up

Policies that apply to the same sign-in are cumulative. Each enforced policy must be satisfied by its own grant operator, and a block in any one of them blocks the sign-in. Within one policy, an `OR` grant operator means any one listed requirement is enough, so a policy that lists MFA and a compliant device with `OR` does not require MFA on its own. That can create apparent coverage that is not real coverage, and it is worth checking policy by policy.

## What the OpenAdminOS agent does

The Conditional Access explainer agent is a read-only agent. Its manifest declares one Microsoft Graph read, `GET /identity/conditionalAccess/policies`, with the `Policy.Read.All` permission. Microsoft lists `Policy.Read.All` as the least privileged delegated permission for that API, and says a signed-in user acting on the tenant needs a supported Entra role, for example Security Reader, Global Reader or Conditional Access Administrator. The agent's manifest marks it as needing Microsoft Entra ID P1.

The steps are:

1. Load every Conditional Access policy in the tenant.
2. Count policies by state, grant operator, client app types, sign-in risk and user risk, and group policy names by age since last modification.
3. Reduce each policy to one compact record: scope as counts or `All`, built-in role names, client app types, platforms, locations, risk levels, grant controls, authentication strength and session controls. The model sees these records, not the raw Graph objects.
4. Ask the model for a review in a fixed shape: a summary, up to five recommended changes, coverage for each area, gaps and conflicts, and what the policies do.

The model is told to use only the policy records it is given, to treat report-only and disabled policies as not enforcing, to treat exclusions as risk evidence, to keep emergency access accounts excluded, and to say "not proven from this policy set" when the records do not prove coverage. It is also told that group, user, app and location counts are counts of object IDs, never to state how many people a policy covers, and never to claim a change is safe to enforce.

Because the records are compact, a typical set of about 100 policies fits a 16k context local model. When a policy set is larger than the selected model's context, the run stops before anything is sent and tells you how much context it needs.

## What the review cannot tell you

The agent's own documentation is direct about the limits, and so should any review process:

- It is an advisor, not a simulator. It does not enumerate every user, app and device combination. To test whether a specific user can sign in, use the What If tool in Entra.
- It does not know group membership, named location definitions or real sign-in traffic.
- It cannot say whether enforcing a policy is safe. Check report-only results or the sign-in logs first.
- A model can still misread a record. Treat each finding as a lead and confirm it in the Entra admin center before you change a policy.

Reading policies does not change anything. Any change is made by you, in Entra, or by a separate write agent that pauses for diff confirmation (and a typed phrase for destructive actions) before it touches the tenant.

## Where your data goes

The review prompt contains your policy names and settings. With a local model through Ollama, LM Studio, Lemonade or Apple Foundation Models on a compatible Mac, the prompt and the answer stay on your device. With a hosted provider, the prompt goes to that provider, and the app says so before it sends anything. See [Does an AI agent for Intune send your tenant data to the cloud?](https://www.openadminos.com/blog/does-ai-agent-for-intune-send-tenant-data-to-cloud) for the full list of network calls. The agent reference is at `https://docs.openadminos.com/agents/conditional-access-explainer`, and the Graph model behind the permission is in [Microsoft Graph and AI agents](https://www.openadminos.com/blog/microsoft-graph-and-ai-agents).

## Checklist

- Does one policy require MFA for all users and all resources, with only documented exceptions such as emergency access accounts (and hybrid sync accounts where applicable) excluded?
- Is legacy authentication blocked, and by an enforcing policy?
- Is device code flow blocked or limited to documented cases?
- Are emergency access accounts excluded from every enforced policy that blocks or restricts sign-in, and tested regularly?
- Which policies are report-only or disabled, and why?
- Does any policy use `OR` where you expected MFA to be required?
- Which exclusions repeat across policies, and who is in those groups?
- Which policies have not been modified for over a year?

## Frequently asked questions

### Can an AI agent review my Conditional Access policies?

Yes, as an advisor. The OpenAdminOS Conditional Access explainer agent reads every policy through Microsoft Graph with the `Policy.Read.All` permission and reports coverage, exclusions, report-only policies and gaps. It cannot prove coverage from policy records alone, and it does not change the tenant.

### Does the review change my Conditional Access policies?

No. The agent is read-only. Changes are made by you in Entra, or by a separate write agent that pauses for diff confirmation, with a typed phrase for destructive actions.

### Does the review tell me whether a policy is safe to enforce?

No. The policy records contain no sign-in logs. Use report-only results, the sign-in logs and the What If tool before you enforce a change.

### Do I need a license for this?

The agent's manifest marks it as needing Microsoft Entra ID P1, which is the minimum tier Conditional Access itself needs (risk-based policies need Microsoft Entra ID P2).

### Does my policy data leave my device?

Not to a third-party model provider when a local model is selected: the policies are read from Microsoft Graph, and the prompt and answer stay on your device unless you configure a delivery connector to send the run report. With a hosted provider, the prompt, which contains policy names and settings, goes to that provider, and the app states this before the run.
