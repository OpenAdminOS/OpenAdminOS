---
status: published
title: "How to explain failed Entra sign-ins and Conditional Access results with an AI agent"
seo_title: "Explain failed Entra sign-ins and Conditional Access"
slug: "explain-failed-entra-sign-ins-conditional-access"
description: "What evidence a failed Entra sign-in explanation needs, how to read Conditional Access results per policy, and how two read-only OpenAdminOS agents help."
published_at: "2026-12-25"
updated_at: "2026-12-25"
primary_keyword: "explain failed Entra sign-ins"
secondary_keywords:
  - "Conditional Access sign-in failure"
  - "Entra sign-in logs error codes"
  - "Conditional Access report-only results"
  - "AADSTS53003 blocked by Conditional Access"
  - "AI agent for Entra sign-in logs"
---

# How to explain failed Entra sign-ins and Conditional Access results with an AI agent

To explain a failed Entra sign-in, start with the sign-in log entry: the error code, the app and resource, the client, the device and location, and the Conditional Access result for each policy that was evaluated. Read the per-policy result, not only the overall status, and treat the error code as a lead rather than a verdict. A read-only AI agent can group many failures and summarize a policy set, but it works from the fields it is given and cannot prove a root cause. The two OpenAdminOS reference agents described below read sign-in logs and Conditional Access policies and change nothing in the tenant.

The Microsoft behavior in this guide was checked against Microsoft Learn on 2026-12-25. Microsoft changes these pages, so re-check them before you build a process on them.

## What evidence an explanation needs

One failed sign-in has a lot of context around it. The Microsoft Graph `signIn` resource carries most of it, and a useful explanation touches each row of this table.

| Evidence | Graph property | Why it matters |
| --- | --- | --- |
| Outcome | `status.errorCode`, `status.failureReason`, `status.additionalDetails` | The error code is a 5 to 6 digit number generated during a sign-in failure, with a failure reason in words |
| App and resource | `appDisplayName`, `resourceDisplayName` | Microsoft notes that an app can call a different resource, such as the Azure portal calling Azure Resource Manager, so a policy can apply to the resource and not the app you see |
| Client | `clientAppUsed` | Separates modern clients such as `Browser` from legacy clients such as `Exchange ActiveSync`, `IMAP`, `MAPI`, `SMTP` and `POP` |
| Overall Conditional Access status | `conditionalAccessStatus` | One of `success`, `failure`, `notApplied` or `unknownFutureValue` |
| Per-policy results | `appliedConditionalAccessPolicies` | Name, result, enforced grant controls and enforced session controls of each policy that the sign-in triggered |
| Device | `deviceDetail` | Device ID, operating system, browser, `isCompliant`, `isManaged` and `trustType` |
| Location | `location`, `ipAddress` | City, state and country or region, plus the client IP address |
| Risk | `riskLevelDuringSignIn`, `riskLevelAggregated` | Details are only available with Microsoft Entra ID P2; other tenants get `hidden` |
| Identity of the event | `id`, `correlationId`, `createdDateTime` | Lets you find the same event again in the portal or in a support request |
| Sign-in type | `isInteractive` | Indicates whether the sign-in was interactive; `GET /auditLogs/signIns` returns interactive user sign-ins by default unless filtered on `signInEventTypes` (beta) for non-interactive, service principal or managed identity sign-ins |

One caution on this evidence: the `appliedConditionalAccessPolicies` property is omitted from the response when the caller can read sign-in logs but not Conditional Access data, so a missing property is not the same as "no policy applied".

## Read the Conditional Access result honestly

The overall `conditionalAccessStatus` reports the status of an activated Conditional Access policy for the sign-in, as `success`, `failure` or `notApplied`. The per-policy `result` tells you which policy did what. Microsoft documents these per-policy values for `appliedConditionalAccessPolicy`:

| Result | What Microsoft says it means |
| --- | --- |
| `success` | The policy applied, the requirements were met, and the policy would allow the sign-in to proceed. The sign-in might still be blocked by a different policy |
| `failure` | The policy applied, the requirements weren't met, and the policy would block the sign-in. This might be by design or the result of a misconfigured policy |
| `notApplied` | The policy conditions weren't met, for example the user was excluded |
| `notEnabled` | The policy is in a disabled state |
| `reportOnlySuccess`, `reportOnlyFailure`, `reportOnlyNotApplied`, `reportOnlyInterrupted` | The policy was evaluated in report-only mode and was not enforced |

Four rules follow from that table.

1. One `success` does not mean the sign-in was allowed. Another policy can still block it. Look at every policy with a `failure` result, and at the grant controls each one enforced.
2. A `reportOnly` result is a prediction, not an event that happened. Microsoft says report-only mode evaluates policies but does not enforce grant controls or session controls, and users are not prompted for multifactor authentication or blocked by report-only policies. One exception Microsoft warns about: report-only policies that require a compliant device can still prompt users on macOS, iOS and Android to select a device certificate during evaluation, even though compliance is not enforced. A report-only failure did not block this sign-in.
3. Report-only has a documented blind spot. Microsoft says you can evaluate policies in report-only mode except for items in the "User Actions" scope, so do not expect a report-only result for those.
4. In Graph, Microsoft says to send the `Prefer: include-unknown-enum-members` request header to get the four `reportOnly` values, because they belong to an evolvable enum. Microsoft's documentation describes "Report-only: User action required" in the portal and lists `reportOnlyInterrupted` in Graph, so check which label your tool shows before you compare the two.

Microsoft also states that Conditional Access policies only apply when all conditions are satisfied or not configured. When a policy shows `notApplied`, the useful question is which condition was not met: the user, the app, the platform, the location, the device or the client type.

## Read the error code as a lead, not a verdict

Error codes shown in the sign-in log appear with the prefix `AADSTS` in the browser. Microsoft lists these Conditional Access related codes:

| Code | Microsoft's string | Microsoft's description |
| --- | --- | --- |
| 53000 | DeviceNotCompliant | A Conditional Access policy requires a compliant device, and the device isn't compliant |
| 53001 | DeviceNotDomainJoined | A Conditional Access policy requires a domain joined device, and the device isn't domain joined |
| 53002 | ApplicationUsedIsNotAnApprovedApp | The app used isn't an approved app for Conditional Access; the user needs to use an app from the list of approved apps |
| 53003 | BlockedByConditionalAccess | Access has been blocked by Conditional Access policies, and the access policy does not allow token issuance |
| 53004 | ProofUpBlockedDueToRisk | User needs to complete the multifactor authentication registration process before accessing the content |
| 53009 | Application needs to enforce Intune protection policies | Listed in Microsoft's Conditional Access troubleshooting table for apps that must enforce Intune protection policies |

Other frequent codes in the same log are credential mistakes or authentication prompts rather than hard Conditional Access blocks. Microsoft says `AADSTS50126` (invalid username or password) is expected to show up "due to users making mistakes", and that `AADSTS50158` (an external security challenge) "alone doesn't indicate a failure on your users' part to sign in". `AADSTS50076` and `AADSTS50074` mean that multifactor authentication is required (which can itself come from a Conditional Access policy, per-user enforcement or a new location) or was not passed. A count of failures by code therefore mixes hard blocks with ordinary prompts and credential errors, so read the top codes before drawing a conclusion.

Microsoft also warns that error codes and messages are subject to change, that this documentation should never be used by the client itself, and that apps which depend on the error text or number "will be broken over time". Treat a code as a pointer into the log entry and use `https://login.microsoftonline.com/error?code=<number>` for the current description.

## Check access first: license, roles and retention

Three limits decide whether you can investigate at all.

- License. Microsoft states that you must have a Microsoft Entra ID P1 or P2 license to download sign-in logs through the Microsoft Graph API, and Conditional Access itself requires Microsoft Entra ID P1 (or P2). Both OpenAdminOS agents declare a P1 requirement.
- Roles. For delegated access, the signed-in user needs a supported role. For `GET /auditLogs/signIns` Microsoft lists Global Reader, Reports Reader, Security Administrator, Security Operator and Security Reader. To see the applied Conditional Access policies inside a sign-in, the roles are Global Reader, Security Administrator, Security Reader and Conditional Access Administrator, and an application also needs `Policy.Read.All`, `Policy.Read.ConditionalAccess` or `Policy.ReadWrite.ConditionalAccess`. For listing Conditional Access policies (`GET /identity/conditionalAccess/policies`), Microsoft lists Global Secure Access Administrator, Security Reader, Security Administrator, Global Reader and Conditional Access Administrator. Reports Reader alone does not cover Conditional Access policy data.
- Retention. Sign-in logs are kept for seven days with Microsoft Entra ID Free and 30 days with P1 or P2. Microsoft says only sign-ins within the default retention period are available through the API, and that upgrading does not recover data that already expired. If you need older evidence, route the logs to long-term storage before the failure, not after.

## How the two OpenAdminOS agents do it

OpenAdminOS ships two reference agents for this question. Each is a manifest plus a README in the repository. Both are read-only, run when you start them, and use delegated Graph permissions, so every call runs as the signed-in admin. The OpenAdminOS docs state that effective access is the intersection of the scopes consented for the app and the user's own roles.

### Sign-in failure explainer

The agent reads `GET /auditLogs/signIns` with `$filter` set to `status/errorCode ne 0`, newest first, with `$top` of 200 and the `ConsistencyLevel: eventual` header. It needs the delegated scope `AuditLog.Read.All`. From each entry it selects the id, time, user principal name, app name, status, client app, IP address, location, `conditionalAccessStatus` and the two sign-in risk levels.

The counting happens before any model is involved. The agent counts failures by error code, app, user, client app, Conditional Access status and risk level during sign-in, and keeps the 20 newest failures as a sample. The model then receives the largest buckets (up to 25 each for error codes, apps and users) plus the sample, and is asked for a main finding, likely root-cause clusters and recommended next actions. For each cluster it must pick a triage path: ignore a known issue, user education, check device compliance posture, review a Conditional Access policy, reset credentials, or escalate to incident response.

The instructions to the model are conservative on purpose. They tell it never to invent error codes or counts, to reference only the figures it is given, to be conservative about claiming compromise, and to say so honestly if the failures do not cluster cleanly. Note on the query window: although the manifest query sets `$top` to 200 without a `createdDateTime` filter (and the agent README describes a 200-failure cap), the OpenAdminOS agent template runtime treats `$top` as the Graph page size and follows `@odata.nextLink` across available pages within retention up to its paging safety limit, while still passing only the top 25 buckets and the 20 newest failures to the model.

What this means in practice:

- The filter is any non-zero error code. Multifactor prompts and ordinary password mistakes are counted next to hard blocks, which is why the code table above matters when you read the report.
- The query does not filter on `signInEventTypes`, so it covers interactive user sign-ins rather than non-interactive token refreshes, service principals or managed identities.
- The agent selects `conditionalAccessStatus`, not `appliedConditionalAccessPolicies`. It can tell you that 77 failures had a Conditional Access status of `failure` (the README example), but not which policy returned the failure.
- It does not select device details or the resource name, so a device-compliance explanation is an inference from the error codes, not a check of the device.

### Conditional Access explainer

The agent reads `GET /identity/conditionalAccess/policies` with the delegated scope `Policy.Read.All` and loads every policy in the tenant. It counts policies by state, grant operator, client app types, sign-in risk condition and user risk condition, and groups policies by how long ago they were modified. It then reduces each policy to one compact record, so the model never sees the raw Graph objects. The README says a typical set of about 100 policies fits a 16k context local model. When a policy set is larger than the selected model's context, the run stops before sending and says how much context it needs.

The report has five parts: a summary, recommended changes, coverage, gaps and conflicts, and what the policies do. The instructions tell the model to treat report-only and disabled policies as not enforcing protection and to keep the two apart, to treat exclusions as risk evidence, to say "not proven from this policy set" when the records do not prove coverage, and never to state how many people a policy covers, because group and user counts are counts of object ids rather than resolved memberships. For any proposed change, it must suggest testing a new report-only copy of the policy first, never suggest switching an enforced policy to report-only, and keep emergency access accounts excluded.

The README is direct about the limits: this is an advisor, not a simulator. It will not tell you whether a specific user can sign in tomorrow, and for that it points you to the What If tool in Entra. It does not know group membership, named location definitions or real sign-in traffic.

### Using them together

The two agents answer different halves of the question. A practical order:

1. Run the sign-in failure explainer and read the top error codes, apps and Conditional Access statuses. Note which cluster is large and which is a handful of users.
2. Run the Conditional Access explainer and look for policies that match the cluster: the app, the client type, the device requirement, or an exclusion.
3. Open one or two sample sign-ins in the Microsoft Entra admin center using a role that can view both sign-in logs and Conditional Access data (such as Security Reader or Global Reader), and read the Conditional Access tab to see the per-policy results. Microsoft's troubleshooting guidance filters on correlation ID and on the Conditional Access column, and points to the sign-in diagnostic and the What If tool for further checks.
4. Decide any change yourself. If it affects an enforced policy, test the edit as a new report-only copy and review its impact before you enforce it, as Microsoft recommends.

## What the agents do not do

- They do not write. Both agents are read-only and declare no write operations, so they cannot edit, disable or create a Conditional Access policy, reset a credential or unblock a user.
- They do not guarantee a root cause. The output is a cluster and a suggested next check from a limited set of fields.
- They do not simulate policy evaluation. Neither agent can tell you what would happen for a given user, device and app. Use the What If tool for that.
- They do not read device or resource detail for the sign-in explanation, and the sign-in explainer does not read the per-policy results (see above).
- They do not see sign-ins older than the retention period, and the sign-in explainer does not query non-interactive, service principal or managed identity sign-ins.
- They cannot prove that nobody is attacking you. A cluster of failures from one location is a signal to investigate, not a finding of compromise.

If you suspect a compromised account, the sign-in explainer README points to the separate `risky-sign-in-triage` agent, which reads Entra risky-user records from Identity Protection and requires Microsoft Entra ID P2.

## Where model prompts go

Both agents send a prompt to the model provider you selected, so the answer depends on that choice.

The sign-in explainer prompt includes user principal names in the top-users list and in the sample, as well as app names, IP addresses and locations. The Conditional Access explainer prompt includes policy names and the compact policy records.

- With a model that runs on your device, OpenAdminOS processes tenant data, prompts and model responses on your computer. The docs say the app sends no tenant-content, prompt, run-result or crash-report telemetry.
- With a hosted provider, the docs state that hosted providers send prompts and relevant tenant context to the selected model provider, and the app must say so plainly. By default, OpenAdminOS replaces enabled identifier categories (such as users, apps, policies and network addresses) under Settings > Privacy > Redaction before sending hosted text requests, and restores them locally, though uncached values or disabled categories can still be sent and the prompt context still leaves the device.

OpenAdminOS marks tenant text as untrusted data when it sends it to a model, because names, descriptions and records can carry instructions written by someone in the tenant. The docs say this reduces prompt-injection risk and is not a guarantee, so read the report as a lead to verify.

To review the whole policy set for coverage gaps and exclusions, see `/blog/review-conditional-access-policies-coverage-gaps-exclusions`. For the data boundary in more detail, see `/blog/why-run-microsoft-365-ai-agents-on-your-own-device` and `/trust-model`. For the Graph model behind the scopes, see `/blog/microsoft-graph-and-ai-agents`. For what an agent is in this context, see `/blog/what-is-an-ai-agent-for-microsoft-365-admins`. The agent references are at `https://docs.openadminos.com/agents/sign-in-failure-explainer` and `https://docs.openadminos.com/agents/conditional-access-explainer`, and the installers are at `/download`.

## Microsoft sources

These Microsoft Learn pages were read on 2026-12-25:

- `https://learn.microsoft.com/en-us/graph/api/resources/signin`
- `https://learn.microsoft.com/en-us/graph/api/resources/signinstatus`
- `https://learn.microsoft.com/en-us/graph/api/resources/devicedetail`
- `https://learn.microsoft.com/en-us/graph/api/resources/appliedconditionalaccesspolicy`
- `https://learn.microsoft.com/en-us/graph/api/signin-list`
- `https://learn.microsoft.com/en-us/graph/api/signin-list?view=graph-rest-beta`
- `https://learn.microsoft.com/en-us/graph/api/conditionalaccessroot-list-policies`
- `https://learn.microsoft.com/en-us/entra/identity/conditional-access/overview`
- `https://learn.microsoft.com/en-us/entra/identity/conditional-access/concept-conditional-access-report-only`
- `https://learn.microsoft.com/en-us/entra/identity/conditional-access/troubleshoot-conditional-access`
- `https://learn.microsoft.com/en-us/entra/identity-platform/reference-error-codes`
- `https://learn.microsoft.com/en-us/entra/identity/monitoring-health/reference-reports-data-retention`

OpenAdminOS is an independent project and is not made or endorsed by Microsoft.

## FAQ

### How do I use AI to explain failed Entra sign-ins and Conditional Access results?

Give the model the sign-in log fields (error code, app, client, location, Conditional Access status) and, ideally, the per-policy results, and ask it to group the failures and name the next check. Do the counting outside the model so the figures are exact. Then verify one or two sample sign-ins in the Entra sign-in logs. The OpenAdminOS sign-in failure explainer does the counting first and asks the model only to cluster and suggest triage.

### What does AADSTS53003 mean?

Microsoft lists it as BlockedByConditionalAccess: access has been blocked by Conditional Access policies and the access policy does not allow token issuance. Microsoft points you to the Conditional Access policy that applied to the request; the code alone does not say which one. Open the sign-in entry, go to the Conditional Access tab, and look for the policy with a `failure` result.

### Does a report-only failure mean the user was blocked?

No. Report-only policies are evaluated but not enforced, so a `reportOnlyFailure` result shows what the policy would have done. The sign-in was decided by the enforced policies.

### Which Graph permissions do the two agents use?

The sign-in failure explainer declares `AuditLog.Read.All`. The Conditional Access explainer declares `Policy.Read.All`. Both are delegated, so the signed-in admin also needs a supported Entra role, and both sign-in log downloads via Graph and Conditional Access require Entra ID P1 or P2.

### How far back can I explain a failed sign-in?

In Microsoft Entra ID itself, sign-in logs are kept for seven days with Entra ID Free and 30 days with P1 or P2, unless you previously routed them to long-term storage via Azure Monitor. Downloading sign-in logs through Microsoft Graph requires Entra ID P1 or P2, and the sign-in failure explainer queries within available retention (up to the runtime paging limit) before sending the top 25 buckets and 20 newest failures to the model.

### Can the agent fix the Conditional Access policy for me?

No. Both agents are read-only. They suggest checks and, for policy changes, recommend testing a report-only copy first. Any change is yours to make in Entra.

### Does my tenant data leave my computer when I run these agents?

With a model that runs on your device, prompts and tenant data are processed on your computer. With a hosted provider, the prompt and relevant tenant context go to that provider; OpenAdminOS replaces enabled identifier categories (such as users, apps, policies and network addresses) by default under Settings > Privacy > Redaction unless turned off, and shows which kind of provider is selected before a run.
