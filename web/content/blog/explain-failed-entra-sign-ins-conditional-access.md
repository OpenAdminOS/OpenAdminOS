---
status: published
title: "Entra sign-in error codes explained: failed sign-ins and Conditional Access results"
seo_title: "Entra sign-in error codes: 53009, 70046, 130004 and more"
slug: "explain-failed-entra-sign-ins-conditional-access"
description: "Look up Entra sign-in error codes such as 53009, 70046, 50097 and AADSTS130004: what Microsoft says, which are only interrupts, and what to check first."
published_at: "2026-12-25"
updated_at: "2027-01-02"
primary_keyword: "explain failed Entra sign-ins"
secondary_keywords:
  - "Conditional Access sign-in failure"
  - "Entra sign-in logs error codes"
  - "AADSTS130004"
  - "Entra error 70046"
  - "error code 53009"
  - "Conditional Access report-only results"
  - "AADSTS53003 blocked by Conditional Access"
  - "AI agent for Entra sign-in logs"
---

# Entra sign-in error codes explained: failed sign-ins and Conditional Access results

To look up an Entra sign-in error code, find the number in the two tables below. They give Microsoft's text for each code and what to check first. Microsoft lists codes 53000 to 53004 and 53009 as Conditional Access codes. Codes such as 50097, 50125 and 90135 are interrupts or user choices, and do not by themselves mean that a Conditional Access policy blocked the user. Then open the sign-in log entry and read the Conditional Access result for each policy, because the code alone does not prove a cause.

The second half of this guide covers the evidence in the log entry and how a read-only AI agent can group many failures. The two OpenAdminOS reference agents described there read sign-in logs and Conditional Access policies and change nothing in the tenant.

The error codes were checked against Microsoft's reference page and error lookup on 2027-01-02. The other Microsoft behavior was checked on 2026-12-25. Microsoft changes these pages, so re-check them before you build a process on them.

## Entra sign-in error codes from Conditional Access

Read a code as a lead, not a verdict. Microsoft writes these codes with the prefix `AADSTS` followed by the number, for example `AADSTS53002`. Microsoft lists these Conditional Access related codes:

| Code | Microsoft's string | Microsoft's description |
| --- | --- | --- |
| 53000 | DeviceNotCompliant | A Conditional Access policy requires a compliant device, and the device isn't compliant |
| 53001 | DeviceNotDomainJoined | A Conditional Access policy requires a domain joined device, and the device isn't domain joined |
| 53002 | ApplicationUsedIsNotAnApprovedApp | The app used isn't an approved app for Conditional Access; the user needs to use an app from the list of approved apps |
| 53003 | BlockedByConditionalAccess | Access has been blocked by Conditional Access policies, and the access policy does not allow token issuance |
| 53004 | ProofUpBlockedDueToRisk | User needs to complete the multifactor authentication registration process before accessing the content. Microsoft's error lookup adds the reason: multifactor authentication methods cannot be configured due to suspicious activity |
| 53009 | Application needs to enforce Intune protection policies | Listed in Microsoft's Conditional Access troubleshooting table. Microsoft's error lookup returns the same message and no remediation. The reference page does not list this code, and no description beyond the message is available |

Other frequent codes in the same log are credential mistakes or authentication prompts rather than hard Conditional Access blocks. Microsoft says `AADSTS50126` (invalid username or password) is expected to show up "due to users making mistakes", and that `AADSTS50158` (an external security challenge) "alone doesn't indicate a failure on your users' part to sign in". `AADSTS50076` and `AADSTS50074` mean that multifactor authentication is required (which can itself come from a Conditional Access policy, per-user enforcement or a new location) or was not passed. A count of failures by code therefore mixes hard blocks with ordinary prompts and credential errors, so read the top codes before drawing a conclusion.

Microsoft also warns that error codes and messages are subject to change, that this documentation should never be used by the client itself, and that apps which depend on the error text or number "will be broken over time". Treat a code as a pointer into the log entry and use [Microsoft's error lookup](https://login.microsoftonline.com/error) for the current description. Add `?code=<number>` to its address, for example [error?code=130004](https://login.microsoftonline.com/error?code=130004).

### Sign-in error codes that are easy to misread

The table below uses Microsoft's [error code reference](https://learn.microsoft.com/en-us/entra/identity-platform/reference-error-codes) and Microsoft's own lookup. Error 70046 and error 90135 are only in the lookup, not on the reference page. Both were read on 2027-01-02. The last column states only what follows from Microsoft's text. Where Microsoft gives no remediation, the table says so.

| Code | What Microsoft says | What to check first |
| --- | --- | --- |
| 130004 | NgcKeyNotFound: the user principal doesn't have the NGC ID key configured | Microsoft gives no remediation. Open the failed entry and note the user, the app and the device. |
| 70046 | The session has expired or is invalid due to re-authentication checks by Conditional Access | Microsoft gives no remediation. Read the Conditional Access tab of the entry for the policies that were evaluated. See [errors 70046, 70043 and 50078](/blog/entra-error-70046-70043-50078-session-expired). |
| 70043 | BadTokenDueToSignInFrequency: the refresh token has expired or is invalid due to sign-in frequency checks by Conditional Access | Microsoft gives no remediation. Check which sign-in frequency policy applied to the user and the app. |
| 50078 | UserStrongAuthExpired: the presented multifactor authentication has expired due to policies configured by the administrator, and the user must refresh it | Check whether the user completed multifactor authentication afterwards, and whether a session policy applied. |
| 50142 | Password change is required due to a Conditional Access policy | Microsoft gives no remediation. Read the Conditional Access tab for the policy that requires the password change. |
| 50125 | PasswordResetRegistrationRequiredInterrupt: sign-in was interrupted because of a password reset or password registration entry. Authentication was blocked because the user needs to provide password reset information, and the next interactive sign-in asks for it. | Check whether an interactive sign-in by the same user follows. Microsoft says the app should trigger it next. |
| 50097 | DeviceAuthenticationRequired: device authentication is required. Microsoft says this is not an error but an interrupt, caused by a Conditional Access policy or by an app or resource that requested the device ID in a token. | Check the log for whether the device authentication challenge passed or failed. The code alone is not a failure by the user. |
| 90135 | The user decided not to continue the authentication. No remediation is required. | Nothing to fix. Microsoft says no remediation is required, so read it as a choice by the user and not as a policy block. |
| 90094 | AdminConsentRequired: administrator consent is required | Check whether an admin has granted consent to the app. See [how to fix admin consent errors](/blog/fix-admin-consent-errors-ai-app-microsoft-graph) and [consent and sign-in errors](https://docs.openadminos.com/troubleshooting/consent-errors). |
| 90095 | AdminConsentRequiredRequestAccess: in the admin consent workflow, an interrupt that tells the user to ask the admin for consent | Microsoft gives no remediation. Check whether the user submitted an admin consent request. See [consent and sign-in errors](https://docs.openadminos.com/troubleshooting/consent-errors). |
| 530035 | BlockedBySecurityDefaults: access was blocked by security defaults because the request used legacy authentication or was deemed unsafe by the security defaults policies | Check the `clientAppUsed` value of the entry for a legacy client, and check whether security defaults are on for the tenant. |
| 50053 | Two possible reasons: IdsLocked, where the account is locked after too many sign-ins with an incorrect user ID or password, or a sign-in from an IP address with malicious activity | Microsoft says to find the failed sign-in with error code 50053 in the sign-in logs and read its **Failure reason**. The error code reference names Cloud Application Administrator as the minimum role for this check, while Microsoft's activity log page names Reports Reader as the least privileged role for the logs. |

## What evidence an explanation needs

One failed sign-in has a lot of context around it. The Microsoft Graph `signIn` resource carries most of it, and a useful explanation touches each row of this table.

| Evidence | Graph property | Why it matters |
| --- | --- | --- |
| Outcome | `status.errorCode`, `status.failureReason`, `status.additionalDetails` | The numeric error code generated during a sign-in failure, with a failure reason in words. Most codes have five or six digits, and some are longer |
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

The overall `conditionalAccessStatus` reports the status of an activated Conditional Access policy for the sign-in, as `success`, `failure` or `notApplied`. The per-policy `result` tells you which policy did what. These are the main per-policy values that Microsoft documents for `appliedConditionalAccessPolicy`:

| Result | What Microsoft says it means |
| --- | --- |
| `success` | The policy applied, the requirements were met, and the policy would allow the sign-in to proceed. The sign-in might still be blocked by a different policy |
| `failure` | The policy applied, the requirements weren't met, and the policy would block the sign-in. This might be by design or the result of a misconfigured policy |
| `notApplied` | The policy conditions weren't met, for example the user was excluded |
| `notEnabled` | The policy is in a disabled state |
| `reportOnlySuccess`, `reportOnlyFailure`, `reportOnlyNotApplied`, `reportOnlyInterrupted` | The policy was evaluated in report-only mode and was not enforced |
| `unknown`, `unknownFutureValue` | Do not read these as a success, a failure or a policy that did not apply |

Four rules follow from that table.

1. One `success` does not mean the sign-in was allowed. Another policy can still block it. Look at every policy with a `failure` result, and at the grant controls each one enforced.
2. A `reportOnly` result is a prediction, not an event that happened. Microsoft says report-only mode evaluates policies but does not enforce grant controls or session controls, and users are not prompted for multifactor authentication or blocked by report-only policies. One exception Microsoft warns about: report-only policies that require a compliant device can still prompt users on macOS, iOS and Android to select a device certificate during evaluation, even though compliance is not enforced. A report-only failure did not block this sign-in.
3. Report-only has a documented blind spot. Microsoft says you can evaluate policies in report-only mode except for items in the "User Actions" scope, so do not expect a report-only result for those.
4. In Graph, Microsoft says to send the `Prefer: include-unknown-enum-members` request header to get the four `reportOnly` values, because they belong to an evolvable enum. Microsoft's documentation describes "Report-only: User action required" in the portal and lists `reportOnlyInterrupted` in Graph, so check which label your tool shows before you compare the two.

Microsoft also states that Conditional Access policies only apply when all conditions are satisfied or not configured. When a policy shows `notApplied`, the useful question is which condition was not met: the user, the app, the platform, the location, the device or the client type.

## Check access first: license, roles and retention

Three limits decide whether you can investigate at all.

- License. Microsoft states that you must have a Microsoft Entra ID P1 or P2 license to download sign-in logs through the Microsoft Graph API, and Conditional Access itself requires Microsoft Entra ID P1 (or P2). Both OpenAdminOS agents declare a P1 requirement. For the other licenses an AI agent can need, see [licenses for AI agents in Intune and Entra](/blog/licenses-for-ai-agents-in-intune-and-entra).
- Roles. For delegated access, the signed-in user needs a supported role. For `GET /auditLogs/signIns` Microsoft lists Global Reader, Reports Reader, Security Administrator, Security Operator and Security Reader. To see the applied Conditional Access policies inside a sign-in, the roles are Global Reader, Security Administrator, Security Reader and Conditional Access Administrator, and an application also needs `Policy.Read.All`, `Policy.Read.ConditionalAccess` or `Policy.ReadWrite.ConditionalAccess`. For listing Conditional Access policies (`GET /identity/conditionalAccess/policies`), Microsoft lists Global Secure Access Administrator, Security Reader, Security Administrator, Global Reader and Conditional Access Administrator. Reports Reader alone does not cover Conditional Access policy data.
- Retention. Sign-in logs are kept for seven days with Microsoft Entra ID Free and 30 days with P1 or P2. Microsoft says only sign-ins within the default retention period are available through the API, and that upgrading does not recover data that already expired. If you need older evidence, route the logs to long-term storage before the failure, not after.

## How the two OpenAdminOS agents do it

OpenAdminOS ships two reference agents for this question. Each is a manifest plus a README in the repository. Both are read-only, run when you start them, and use delegated Graph permissions, so every call runs as the signed-in admin. The OpenAdminOS docs state that effective access is the intersection of the scopes consented for the app and the user's own roles.

### Sign-in failure explainer

The agent reads `GET /auditLogs/signIns` with `$filter` set to `status/errorCode ne 0`, newest first, with `$top` of 200 and the `ConsistencyLevel: eventual` header. It needs the delegated scope `AuditLog.Read.All`. From each entry it selects the id, time, user principal name, app name, status, client app, IP address, location, `conditionalAccessStatus` and the two sign-in risk levels.

The counting happens before any model is involved. The agent counts failures by error code, app, user, client app, Conditional Access status and risk level during sign-in, and keeps the 20 newest failures as a sample. The model then receives the largest buckets (up to 25 each for error codes, apps and users) plus the sample, and is asked for a main finding, likely root-cause clusters and recommended next actions. For each cluster it must pick a triage path: ignore a known issue, user education, check device compliance posture, review a Conditional Access policy, reset credentials, or escalate to incident response.

The instructions to the model are conservative on purpose. They tell it never to invent error codes or counts, to reference only the figures it is given, to be conservative about claiming compromise, and to say so honestly if the failures do not cluster cleanly. Note on the query window: although the manifest query sets `$top` to 200 without a `createdDateTime` filter (and the agent README describes a 200-failure cap), the OpenAdminOS agent template runtime treats `$top` as the Graph page size and follows `@odata.nextLink` across available pages within retention up to its paging safety limit, while passing the model the total count, the top 25 error codes, apps and users, the counts by client app, Conditional Access status and risk, and the 20 newest failures. The current manifest also tells the model that these failures are from the last 24 hours, although the query does not limit the time range. Do not rely on a 24-hour label in the report. Check the timestamps before you compare volumes.

Microsoft's signIn page lists only `eq` as a supported filter operator for `errorCode`, while the manifest uses `ne`. Test that filter in your own tenant before you reuse it elsewhere.

What this means in practice:

- The filter is any non-zero error code. Multifactor prompts and ordinary password mistakes are counted next to hard blocks, which is why the code table above matters when you read the report.
- The query does not filter on `signInEventTypes`, so it covers interactive user sign-ins rather than non-interactive token refreshes, service principals or managed identities.
- The agent selects `conditionalAccessStatus`, not `appliedConditionalAccessPolicies`. It can tell you that 77 failures had a Conditional Access status of `failure` (the README example), but not which policy returned the failure.
- It does not select device details or the resource name, so a device-compliance explanation is an inference from the error codes, not a check of the device.

### Conditional Access explainer

The agent reads `GET /identity/conditionalAccess/policies` with the delegated scope `Policy.Read.All` and loads every policy in the tenant. It counts policies by state, grant operator, client app types, sign-in risk condition and user risk condition, and groups policies by how long ago they were modified. It then reduces each policy to one compact record, so the model never sees the raw Graph objects. The README says a typical set of about 100 policies fits a 16k context local model. When a policy set is larger than the selected model's context, the run stops before sending and says how much context it needs.

The report has five parts: a summary, recommended changes, coverage, gaps and conflicts, and what the policies do. The instructions tell the model to treat report-only and disabled policies as not enforcing protection and to keep the two apart, to treat exclusions as risk evidence, to say "not proven from this policy set" when the records do not prove coverage, and never to state how many people a policy covers, because group and user counts are counts of object ids rather than resolved memberships. For a proposed change, it must suggest testing a new report-only copy of the policy first. For user actions such as registering security info, which report-only does not show, it must suggest a separately scoped, approved pilot group. It must never suggest switching an enforced policy to report-only, and it must keep emergency access accounts excluded.

The README is direct about the limits: this is an advisor, not a simulator. It will not tell you whether a specific user can sign in tomorrow, and for that it points you to the What If tool in Entra. It does not know group membership, named location definitions or real sign-in traffic.

### Using them together

The two agents answer different halves of the question. A practical order:

1. Run the sign-in failure explainer and read the top error codes, apps and Conditional Access statuses. Note which cluster is large and which is a handful of users.
2. Run the Conditional Access explainer and look for policies that match the cluster: the app, the client type, the device requirement, or an exclusion.
3. Open one or two sample sign-ins in the Microsoft Entra admin center using a role that can view both sign-in logs and Conditional Access data (such as Security Reader or Global Reader), and read the Conditional Access tab to see the per-policy results. Microsoft's troubleshooting guidance filters on correlation ID and on the Conditional Access column, and points to the sign-in diagnostic and the What If tool for further checks.
4. Decide any change yourself. If it affects an enforced policy, test the edit as a new report-only copy and review its impact before you enforce it, as Microsoft recommends. Report-only does not cover the User Actions scope, so test those changes with a separate pilot group.

## What the agents do not do

- They do not write. Both agents are read-only and declare no write operations, so they cannot edit, disable or create a Conditional Access policy, reset a credential or unblock a user.
- They do not guarantee a root cause. The output is a cluster and a suggested next check from a limited set of fields.
- They do not simulate policy evaluation. Neither agent can tell you what would happen for a given user, device and app. Use the What If tool to estimate which policies would apply. It does not test service dependencies or guarantee a sign-in.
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

To review the whole policy set for coverage gaps and exclusions, see [Review Conditional Access policies for coverage gaps and exclusions](/blog/review-conditional-access-policies-coverage-gaps-exclusions). For the data boundary in more detail, see [Why run Microsoft 365 AI agents on your own device](/blog/why-run-microsoft-365-ai-agents-on-your-own-device) and the [trust model](/trust-model). For the Graph model behind the scopes, see [Microsoft Graph and AI agents](/blog/microsoft-graph-and-ai-agents). For what an agent is in this context, see [What is an AI agent for Microsoft 365 admins](/blog/what-is-an-ai-agent-for-microsoft-365-admins). The agent references are the [sign-in failure explainer](https://docs.openadminos.com/agents/sign-in-failure-explainer) and the [Conditional Access explainer](https://docs.openadminos.com/agents/conditional-access-explainer), and the installers are on the [download page](/download).

## Microsoft sources

These Microsoft Learn pages were read on 2026-12-25. The error code reference, the Conditional Access troubleshooting page and Microsoft's error lookup were read again on 2027-01-02.

- [Graph: signIn resource](https://learn.microsoft.com/en-us/graph/api/resources/signin)
- [Graph: signInStatus resource](https://learn.microsoft.com/en-us/graph/api/resources/signinstatus)
- [Graph: deviceDetail resource](https://learn.microsoft.com/en-us/graph/api/resources/devicedetail)
- [Graph: appliedConditionalAccessPolicy resource](https://learn.microsoft.com/en-us/graph/api/resources/appliedconditionalaccesspolicy)
- [Graph: list signIns](https://learn.microsoft.com/en-us/graph/api/signin-list)
- [Graph: list signIns (beta)](https://learn.microsoft.com/en-us/graph/api/signin-list?view=graph-rest-beta)
- [Graph: list Conditional Access policies](https://learn.microsoft.com/en-us/graph/api/conditionalaccessroot-list-policies)
- [Conditional Access overview](https://learn.microsoft.com/en-us/entra/identity/conditional-access/overview)
- [Conditional Access report-only mode](https://learn.microsoft.com/en-us/entra/identity/conditional-access/concept-conditional-access-report-only)
- [Troubleshoot Conditional Access](https://learn.microsoft.com/en-us/entra/identity/conditional-access/troubleshoot-conditional-access)
- [Entra authentication and authorization error codes](https://learn.microsoft.com/en-us/entra/identity-platform/reference-error-codes)
- [Microsoft's error lookup](https://login.microsoftonline.com/error)
- [Data retention for Entra reports](https://learn.microsoft.com/en-us/entra/identity/monitoring-health/reference-reports-data-retention)

OpenAdminOS is an independent project and is not made or endorsed by Microsoft.

## FAQ

### How do I use AI to explain failed Entra sign-ins and Conditional Access results?

Give the model the sign-in log fields (error code, app, client, location, Conditional Access status) and, ideally, the per-policy results, and ask it to group the failures and name the next check. Do the counting outside the model so the figures are exact. Then verify one or two sample sign-ins in the Entra sign-in logs. The OpenAdminOS sign-in failure explainer does the counting first and asks the model only to cluster and suggest triage.

### What does AADSTS53003 mean?

Microsoft lists it as BlockedByConditionalAccess: access has been blocked by Conditional Access policies and the access policy does not allow token issuance. Microsoft points you to the Conditional Access policy that applied to the request; the code alone does not say which one. Open the sign-in entry, go to the Conditional Access tab, and look for the policy with a `failure` result.

### What does AADSTS130004 mean?

Microsoft's reference page lists it as NgcKeyNotFound: the user principal doesn't have the NGC ID key configured. Microsoft's error lookup returns a similar message and gives no remediation, either. Start with the failed sign-in entry and note the user, the app and the device.

### What does error code 53009 mean?

Microsoft's text is: application needs to enforce Intune protection policies. It is listed in Microsoft's Conditional Access troubleshooting table and in the error lookup, without a remediation. Open the Conditional Access tab of the sign-in entry, find the policy with a `failure` result and read its grant controls. Our suggestion for the next check is whether an Intune app protection policy covers that app and user.

### What does error 70046 mean?

Microsoft's error lookup says: the session has expired or is invalid due to re-authentication checks by Conditional Access. The code is not on Microsoft's reference page, and the lookup gives no remediation. Open the Conditional Access tab of the sign-in entry and read the per-policy results. For the related session codes, see [Entra sign-in errors 70046, 70043 and 50078](/blog/entra-error-70046-70043-50078-session-expired).

### Does a report-only failure mean the user was blocked?

No. Report-only policies are evaluated but not enforced, so a `reportOnlyFailure` result shows what the policy would have done. Check the enforced policies and the failure reason in the entry to see what stopped the sign-in.

### Which Graph permissions do the two agents use?

The sign-in failure explainer declares `AuditLog.Read.All`. The Conditional Access explainer declares `Policy.Read.All`. Both are delegated, so the signed-in admin also needs a supported Entra role, and both sign-in log downloads via Graph and Conditional Access require Entra ID P1 or P2.

### How far back can I explain a failed sign-in?

In Microsoft Entra ID itself, sign-in logs are kept for seven days with Entra ID Free and 30 days with P1 or P2, unless you previously routed them to long-term storage via Azure Monitor. Downloading sign-in logs through Microsoft Graph requires Entra ID P1 or P2, and the sign-in failure explainer queries within available retention (up to the runtime paging limit) before it sends the counts and the 20 newest failures to the model.

### Can the agent fix the Conditional Access policy for me?

No. Both agents are read-only. They suggest checks and, for policy changes, recommend testing a report-only copy first, or a pilot group for user actions. Any change is yours to make in Entra.

### Does my tenant data leave my computer when I run these agents?

With a model that runs on your device, prompts and tenant data are processed on your computer. Sign-in and Graph calls still go to Microsoft, public references you enable can receive words from a question, and delivery rules or connector steps you configure can send run reports. With a hosted provider, the prompt and relevant tenant context go to that provider; OpenAdminOS replaces enabled identifier categories (such as users, apps, policies and network addresses) by default under Settings > Privacy > Redaction unless turned off, and shows which kind of provider is selected before a run.
