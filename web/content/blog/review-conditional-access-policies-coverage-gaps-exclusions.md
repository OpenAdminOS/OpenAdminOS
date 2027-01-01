---
status: published
title: "How to review Conditional Access policies for coverage gaps and broad exclusions with an AI agent"
seo_title: "Review Conditional Access coverage gaps and exclusions"
slug: "review-conditional-access-policies-coverage-gaps-exclusions"
description: "Compare AI and rule-based tools that review Conditional Access policies for coverage gaps and broad exclusions, and see what each one cannot prove."
published_at: "2026-12-25"
updated_at: "2027-01-01"
primary_keyword: "review Conditional Access policies"
secondary_keywords:
  - "Conditional Access coverage gaps"
  - "Conditional Access exclusions review"
  - "Conditional Access report-only policies"
  - "AI agent for Conditional Access"
  - "AI tool to review Conditional Access policies"
  - "Conditional Access Optimization Agent alternative"
  - "Policy.Read.All Conditional Access"
---

# How to review Conditional Access policies for coverage gaps and broad exclusions with an AI agent

Yes, an AI tool can review Conditional Access policies for coverage gaps and broad exclusions, but treat the result as a list of leads and not as proof. If you have Security Copilot capacity, start with Microsoft's Conditional Access Optimization Agent, which looks for users without MFA coverage and for policies with too many exceptions. If you want to choose the model yourself, including one that runs on your own computer, the free OpenAdminOS Conditional Access explainer agent reviews the policy records read-only. For repeatable checks without AI, use Maester or Policy Analyzer.

Whichever you choose, resolve the members of every excluded group, simulate sign-ins for some of those users with the What If tool and check the sign-in logs before you change a policy.

The tools and the Microsoft behavior in this guide were checked against their own documentation on 2027-01-01. We publish OpenAdminOS. We did not test the other tools, so the comparison describes what their documentation says.

## Which tools review Conditional Access policies for gaps and exclusions?

| Tool | Uses AI | What it checks | What to know first |
| --- | --- | --- | --- |
| [Conditional Access Optimization Agent](https://learn.microsoft.com/en-us/entra/security-copilot/conditional-access-agent-optimization) | Yes, Microsoft Security Copilot | Users without MFA coverage, policies with too many or no exceptions, legacy authentication, device code flow and policies to consolidate | Needs at least Microsoft Entra ID P1 and available security compute units. A Security Administrator must activate it. One run reviews up to 300 users and 150 applications, while its MFA gap analysis evaluates the whole tenant configuration |
| [OpenAdminOS Conditional Access explainer](https://docs.openadminos.com/agents/conditional-access-explainer) | Yes, a local or hosted model you select | Coverage by area, exclusions, report-only and disabled policies, overlaps and conflicts | Reads policy records with `Policy.Read.All`. It does not resolve group members or read sign-in logs |
| [Policy Analyzer](https://github.com/Jhope188/ca-policy-analyzer) | No for the analysis. An optional MCP server connects it to an AI client | Configuration risks, known bypasses, CIS alignment and exclusions that Microsoft documents | Runs in the browser with delegated Graph permissions, or on an offline export. Connecting a tenant or creating the export needs `Directory.Read.All` |
| [Maester](https://maester.dev/docs/tests/MT.1036) | No | Test MT.1036 flags excluded objects that no other enabled policy includes explicitly. [What-If tests](https://maester.dev/docs/ca-what-if) simulate sign-ins | PowerShell framework. In MT.1036 an include of `All` does not count as a fallback, and some exclusions are skipped. A pass does not prove equal protection |
| [Conditional Access gap analyzer workbook](https://learn.microsoft.com/en-us/entra/identity/monitoring-health/workbook-conditional-access-gap-analyzer) | No | Sign-ins that no Conditional Access policy applied to, including legacy authentication | Needs Microsoft Entra ID P1, a Log Analytics workspace and roles in Azure Monitor and Entra |

### How to choose

- **You have Security Copilot:** use Microsoft's agent first. It works at user level, which a review of policy records alone cannot do. Microsoft says it makes no changes to existing policies unless an administrator approves the suggestion. It can create new policies in report-only mode.
- **You want to control where the model runs:** use OpenAdminOS with a local model. It explains the policy set in plain language, but it works from policy records only.
- **You want the same check every time:** use Maester or Policy Analyzer. Rule-based checks do not depend on how a model reads a record.
- **You want evidence from real sign-ins:** use the gap analyzer workbook or the sign-in logs.

These tools can complement each other. An AI review explains and ranks, a rule-based check repeats, and sign-in data shows what happened.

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

## How do you find broad exclusions in Conditional Access policies?

Every Conditional Access exclusion removes someone or something from a policy, and some exclusions are required. Microsoft recommends excluding emergency access (break-glass) accounts and considering service accounts and service principals, such as the Microsoft Entra Connect Sync account (or the Directory Synchronization Accounts role for hybrid sync). It also says to create a dedicated security group for emergency access accounts and to validate that those accounts work at least every 90 days.

So the useful question is not "does this policy have exclusions", it is "who is excluded, and is each exclusion intended". A review should list, per policy:

1. Which users, groups and roles are excluded.
2. Whether the exclusion looks like an emergency access group or like something that grew over time.
3. Whether the same exclusion repeats across policies, which leaves a gap if no other enabled policy applies the required control to that group.
4. Which apps, locations, platforms and client app types are excluded.

One limit applies here. Graph policy records contain object IDs rather than group memberships, and compact policy records reduce those to counts. A policy that says "all users except 1 group" does not tell you who is in that group. A review that reads policies alone can flag the exclusion and ask you to check the group, but it cannot name the people.

For each excluded group, check these points in Entra:

- **Size:** how many users it contains, including members of nested groups.
- **Control:** who can add members or change a dynamic membership rule.
- **Fallback:** whether another enabled policy applies the same control to those users. A report-only policy does not enforce anything.
- **Reason:** who owns the exclusion and when it will be reviewed again.

## Why report-only and disabled policies change the answer

A policy in report-only mode evaluates and logs, but it does not enforce its grant or session controls. A disabled policy does nothing. Both can look like coverage on a list of policy names. A good review keeps the three states apart: enforcing, report-only and disabled. Graph reports them as the `state` values `enabled`, `enabledForReportingButNotEnforced` and `disabled`.

Microsoft's guidance for rolling out a policy is to create it in report-only mode first, review the impact, and only then move the toggle to On. Microsoft also warns that editing an existing policy from On to Report-only disables its enforcement. A review should therefore never suggest flipping an enforced policy to report-only to test a change. Test a proposed edit as a new report-only copy instead, and keep the enforced policy in place while you check. A report-only policy that requires a compliant device can still prompt users on macOS, iOS and Android to select a device certificate. Note that Microsoft documents one blind spot: report-only mode does not evaluate policies scoped to User Actions, such as registering security info, so test those with a separately scoped pilot group instead.

For the sign-in side of this, see [How to explain failed Entra sign-ins and Conditional Access results with an AI agent](https://www.openadminos.com/blog/explain-failed-entra-sign-ins-conditional-access), which covers per-policy results and report-only results in the sign-in logs.

## How policies add up

Policies that apply to the same sign-in are cumulative. Each enforced policy that has grant controls must be satisfied by its own grant operator, and a block in any one of them blocks the sign-in. Within one policy, an `OR` grant operator means any one listed requirement is enough, so a policy that lists MFA and a compliant device with `OR` does not require MFA on its own. That can create apparent coverage that is not real coverage, and it is worth checking policy by policy.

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

- It is an advisor, not a simulator. It does not enumerate every user, app and device combination. To estimate which policies apply to a specific user and sign-in, use the What If tool in Entra. It does not test service dependencies.
- It does not know group membership, named location definitions or real sign-in traffic.
- It cannot say whether enforcing a policy is safe. Check report-only results or the sign-in logs first.
- A model can still misread a record. Treat each finding as a lead and confirm it in the Entra admin center before you change a policy.

Reading policies does not change anything. You make any change yourself in Entra. None of the three write agents in the OpenAdminOS registry changes Conditional Access policies.

## Where your data goes

OpenAdminOS reads the policies from Microsoft Graph, so that request always goes to Microsoft. The review prompt contains your policy names and settings. With a model that runs on your computer, the prompt is processed there. With a hosted provider, the prompt goes to that provider, and the app names the destination before it sends anything. Some providers pass the prompt on: GitHub Copilot, for example, sends it to the selected model service, and Copilot Fusion can send it to several models. Recognized identifiers are replaced in hosted requests by default, but policy names and settings can still reach the provider. A report delivery you configure can also send the result to another service.

See [Does an AI agent for Intune send your tenant data to the cloud?](https://www.openadminos.com/blog/does-ai-agent-for-intune-send-tenant-data-to-cloud) for the full list of network calls. The agent reference is at `https://docs.openadminos.com/agents/conditional-access-explainer`, and the Graph model behind the permission is in [Microsoft Graph and AI agents](https://www.openadminos.com/blog/microsoft-graph-and-ai-agents).

## Checklist

- Does one policy require MFA for all users and all resources, with only documented exceptions such as emergency access accounts (and hybrid sync accounts where applicable) excluded?
- Is legacy authentication blocked, and by an enforcing policy?
- Is device code flow blocked or limited to documented cases?
- Are emergency access accounts excluded from every enforced policy that blocks or restricts sign-in, and tested regularly?
- Which policies are report-only or disabled, and why?
- Does any policy use `OR` where you expected MFA to be required?
- Which exclusions repeat across policies, and who is in those groups?
- Which policies have not been modified for over a year?

## FAQ

### What AI tool can review Conditional Access policies for gaps and broad exclusions?

Microsoft's Conditional Access Optimization Agent does this in the Entra admin center and needs Security Copilot capacity. The free OpenAdminOS Conditional Access explainer agent reviews the policy records read-only with a local or hosted model. Maester and Policy Analyzer are rule-based alternatives. None of them replaces a check of who is in each excluded group.

### Can I review Conditional Access policies without Security Copilot?

Yes. The OpenAdminOS agent, Maester and Policy Analyzer do not need Security Copilot. Microsoft's What If tool and gap analyzer workbook do not list it as a requirement either, although the workbook needs Microsoft Entra ID P1, access to a Log Analytics workspace and roles in Azure Monitor and Entra.

### Can an AI agent review my Conditional Access policies?

Yes, as an advisor. The OpenAdminOS Conditional Access explainer agent reads every policy through Microsoft Graph with the `Policy.Read.All` permission and reports coverage, exclusions, report-only policies and gaps. It cannot prove coverage from policy records alone, and it does not change the tenant.

### Does the review change my Conditional Access policies?

No. The OpenAdminOS agent is read-only. You make changes yourself in Entra.

### Does the review tell me whether a policy is safe to enforce?

No. The policy records contain no sign-in logs. Use report-only results, the sign-in logs and the What If tool before you enforce a change. Report-only mode does not cover policies scoped to User Actions, so test those with a separate pilot group.

### Do I need a license for this?

The agent's manifest marks it as needing Microsoft Entra ID P1, which is the minimum tier Conditional Access itself needs (risk-based policies need Microsoft Entra ID P2).

### Does my policy data leave my device?

The policies are read from Microsoft Graph, so that request goes to Microsoft. With a model that runs on your computer, the prompt and the answer are processed there. With a hosted provider, the prompt, which contains policy names and settings, goes to that provider, and the app names it before the run. A report delivery you configure can also send the result.
