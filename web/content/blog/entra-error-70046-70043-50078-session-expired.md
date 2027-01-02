---
status: published
title: "Entra sign-in errors 70046, 70043 and 50078: why the session expired and what to check"
seo_title: "Entra error 70046, 70043 and 50078: session expired"
slug: "entra-error-70046-70043-50078-session-expired"
description: "Error code 70046, 70043 and 50078 in the Entra sign-in logs: what each session error means, how to find the policy behind it and what to check."
published_at: "2027-01-02"
updated_at: "2027-01-02"
primary_keyword: "Entra error code 70046"
secondary_keywords:
  - "sign-in error code 70046"
  - "error code 70043"
  - "sign-in error code 50078"
  - "Entra sign-in frequency"
  - "Entra session expired Conditional Access"
---

# Entra sign-in errors 70046, 70043 and 50078: why the session expired and what to check

These codes mean Entra ID wants the user to authenticate again, because the session or refresh token has expired or is invalid under Conditional Access checks, or the earlier MFA result has expired. 70043 and 70044 name sign-in frequency. 70046 names re-authentication checks by Conditional Access. 50078 is an expired MFA result. They are not by themselves a sign of a wrong password or a broken app. Find the policy in the sign-in log entry before you change anything.

We make OpenAdminOS. Microsoft pages and the error lookup were read on 2027-01-02.

## What each session error code means

| Code | What Microsoft says | What to check |
| --- | --- | --- |
| 70046 | The session has expired or is invalid due to re-authentication checks by Conditional Access. | Read the Conditional Access tab and Session Lifetime Policies Applied in the log entry. |
| 70043 | BadTokenDueToSignInFrequency. The refresh token has expired or is invalid due to sign-in frequency checks by Conditional Access. The message also gives the issue date of the token and the maximum allowed lifetime. | Compare the age of the token at the failed request with the maximum allowed lifetime in the message. Then check the sign-in frequency policy that applied. |
| 70044 | The session has expired or is invalid due to sign-in frequency checks by Conditional Access. | Look for a sign-in frequency policy in the log entry. |
| 50078 | UserStrongAuthExpired. Presented multifactor authentication has expired due to policies configured by your administrator. The user must refresh the multifactor authentication to access the named resource. | Check which policy or setting limits the age of the MFA result for that resource. |
| 50133 | SsoArtifactRevoked. The session isn't valid due to password expiration or recent password change. | Check for a password change or reset. Microsoft calls this expected. |
| 50173 | The provided grant has expired because it was revoked, and a fresh auth token is needed. The user might have changed or reset the password. | Check for a password change, an expired refresh token or an admin revocation. |
| 700082 | The refresh token has expired due to inactivity. | Expected part of the token lifecycle. The user did not use the app for an extended period. |
| 70008 | ExpiredOrRevokedGrant. The authorization code or refresh token has expired due to inactivity. | Expected. The app asks the user to sign in again. |
| 50089 | Authentication failed due to flow token expired. | Expected. Auth codes, refresh tokens and sessions expire or are revoked, and the app requests a new login. |

70044 and 70046 appear only in [Microsoft's error lookup](https://login.microsoftonline.com/error?code=70046) and not on the [error reference page](https://learn.microsoft.com/en-us/entra/identity-platform/reference-error-codes). The lookup has no separate remediation text for 70043, 70044, 70046 and 50078. The 50078 message itself tells the user to refresh multifactor authentication. The "What to check" entries for those four codes are our suggestions, not Microsoft guidance.

## Find the policy behind the error

1. Open the failed entry in the Entra sign-in logs.
2. Look in both the interactive and the non-interactive user sign-ins. A client app that uses a refresh token is logged as non-interactive.
3. Open the **Authentication Details** tab and read **Session Lifetime Policies Applied**.
4. Open the **Conditional Access** tab and read the result for each policy.
5. Note the app, the client app and the device.
6. If a detail is unclear, note the **Request ID** and the **Correlation ID**.

The Authentication Details tab can initially show incomplete or inaccurate data until log information is fully aggregated. Read it again later if a row looks wrong.

## Which settings make a session expire

| Setting | What it does |
| --- | --- |
| Default | A rolling window of 90 days for user sign-in frequency. |
| Sign-in frequency, periodic | Asks for reauthentication after a number of hours or days. Applies to the first and second factor. |
| Sign-in frequency, every time | Requires full reauthentication when the session is evaluated. The policy allows five minutes of clock skew, so users are not prompted more often than once every five minutes. |
| Remember multifactor authentication | A value of 1 to 365 days. It sets a persistent cookie when the user selects the option to not be asked again. |
| Persistent browser session | Controls whether users stay signed in after they close and reopen the browser. It needs all cloud apps selected. |

The most restrictive policy decides when the user must reauthenticate.

## Why users are prompted again and again

Microsoft documents these causes:

- Sign-in frequency set to every time, without MFA, can cause sign-in looping.
- Remember multifactor authentication together with sign-in frequency might prompt users unexpectedly. Microsoft says to disable Remember MFA before you use sign-in frequency.
- Different frequencies for Exchange Online and SharePoint Online. Microsoft recommends equal prompt frequency for these apps.
- A device without an identity in Entra ID. Apps there can use refresh tokens that are not shared, so users might see a separate MFA prompt for several apps.
- Entra registered devices. Unlocking the device or signing in does not satisfy sign-in frequency.
- Joined devices. Unlock or interactive sign-in refreshes the Primary Refresh Token every four hours. The prompt can therefore come at a different time than you expect.
- Every time is used for Microsoft 365 apps. Microsoft recommends time-based sign-in frequency for them.

## When it is not sign-in frequency

Error 50133 points to password expiration or a recent password change. Error 50173 points to a password change or reset, an expired refresh token or a revocation by an administrator. Errors 700082 and 70008 point to inactivity. None of these messages names a Conditional Access session control.

Refresh token lifetime is not configurable. For member users, except those who sign in with an email one-time passcode, Microsoft lists these lifetimes:

| Client type | Lifetime |
| --- | --- |
| Confidential client | 90 days |
| Public client (non-SPA) | 90 days |
| Single-page app | 24 hours |

Refresh tokens can also be revoked before they expire. The app should handle this by sending the user to an interactive sign-in to get a new token.

## List your sign-in frequency policies with Microsoft Graph

To list the policies and their session controls, call:

`GET /identity/conditionalAccess/policies?$select=displayName,state,sessionControls`

Read `sessionControls.signInFrequency`. The properties to check are:

- `isEnabled` shows whether the control is on.
- `frequencyInterval` is `timeBased` or `everyTime`. The enum also has `unknownFutureValue`.
- `value` is the number of days or hours for a time-based interval. It can be null for `everyTime`.
- `type` is `days` or `hours` for a time-based interval. It can also be null for `everyTime`.

For delegated access, the call needs Policy.Read.All, and the signed-in user needs a supported role or a custom role with the required permissions. The supported built-in roles are Global Secure Access Administrator, Security Reader, Security Administrator, Global Reader and Conditional Access Administrator. The first three give read access to standard properties only.

When you look for the cause, ignore policies that were disabled or report-only at the time of the failed sign-in. Use the log entry for this, because the policy state may have changed since. Report-only policies are not enforced.

Test a change with the What If tool and with report-only mode first. In the Entra admin center, Microsoft names Conditional Access Administrator as the minimum role for changing these policies. Do not lengthen the frequency only to hide the error. It is a security setting, so decide with whoever owns the policy.

## Group these failures with an AI agent

The OpenAdminOS [sign-in failure explainer](https://docs.openadminos.com/agents/sign-in-failure-explainer) counts failures by error code, app and user before a model sees them. It is read-only and needs AuditLog.Read.All.

It has limits. It reads interactive sign-ins only. It does not read Authentication Details or per-policy results, so you still open the log entry for those.

The [Conditional Access explainer](https://docs.openadminos.com/agents/conditional-access-explainer) reads the policy set, including session controls, with Policy.Read.All. Neither agent changes a policy.

With a model that runs on your device, the prompt is processed there. With a hosted provider, it goes to that provider. Graph calls always go to Microsoft. See [download](/download) and the [trust model](/trust-model).

## Related guides and sources

- [Entra sign-in error codes explained](/blog/explain-failed-entra-sign-ins-conditional-access) covers other common codes, such as 53003, 53009 and 50097
- [Review Conditional Access policies for coverage gaps and exclusions](/blog/review-conditional-access-policies-coverage-gaps-exclusions)
- [Fix admin consent errors when you connect an AI app to Microsoft Graph](/blog/fix-admin-consent-errors-ai-app-microsoft-graph)
- [Licenses for AI agents in Intune and Entra](/blog/licenses-for-ai-agents-in-intune-and-entra)

Microsoft sources, read on 2027-01-02:

- [Conditional Access session lifetime policies](https://learn.microsoft.com/en-us/entra/identity/conditional-access/concept-session-lifetime)
- [Configure session lifetime policies](https://learn.microsoft.com/en-us/entra/identity/conditional-access/howto-conditional-access-session-lifetime)
- [MFA prompts and session lifetime](https://learn.microsoft.com/en-us/entra/identity/authentication/concepts-azure-multi-factor-authentication-prompts-session-lifetime)
- [Refresh tokens](https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens)
- [Sign-in log activity details](https://learn.microsoft.com/en-us/entra/identity/monitoring-health/concept-sign-in-log-activity-details)
- [Non-interactive sign-in logs](https://learn.microsoft.com/en-us/entra/identity/monitoring-health/concept-noninteractive-sign-ins)
- [Error AADSTS50173](https://learn.microsoft.com/en-us/troubleshoot/entra/entra-id/app-integration/error-code-aadsts50173-grant-expired-revoked)
- [Graph: signInFrequencySessionControl](https://learn.microsoft.com/en-us/graph/api/resources/signinfrequencysessioncontrol)
- [Graph: conditionalAccessSessionControls](https://learn.microsoft.com/en-us/graph/api/resources/conditionalaccesssessioncontrols)
- [Graph: list Conditional Access policies](https://learn.microsoft.com/en-us/graph/api/conditionalaccessroot-list-policies)
- [Report-only mode](https://learn.microsoft.com/en-us/entra/identity/conditional-access/concept-conditional-access-report-only)
- [What If tool](https://learn.microsoft.com/en-us/entra/identity/conditional-access/what-if-tool)
- [Error code reference](https://learn.microsoft.com/en-us/entra/identity-platform/reference-error-codes)
- [Microsoft's error lookup](https://login.microsoftonline.com/error)

OpenAdminOS is an independent project and is not made or endorsed by Microsoft.

## FAQ

### What does error 70046 mean?

Microsoft's text in the error lookup is that the session has expired or is invalid due to re-authentication checks by Conditional Access. The lookup has no separate remediation text for it. What to check is the Conditional Access tab and Session Lifetime Policies Applied in the sign-in log entry, to see which policy applied. The code alone does not say the password is wrong.

### What is the difference between 70043 and 70046?

70043 is BadTokenDueToSignInFrequency. The refresh token has expired or is invalid because of sign-in frequency checks by Conditional Access, and the message gives the issue date and the maximum allowed lifetime. 70046 says the session has expired or is invalid due to re-authentication checks by Conditional Access. The 70043 text names sign-in frequency and a refresh token. The 70046 text names a session and re-authentication checks.

### What does error 50078 mean?

It is UserStrongAuthExpired. The MFA result the user presented has expired due to policies configured by the administrator, and the user must refresh the multifactor authentication to access the named resource. What to check is which policy or setting limits the age of the MFA result, such as sign-in frequency or Remember multifactor authentication.

### Is 70043 a sign of an attack?

The code names a refresh token that is expired or invalid under sign-in frequency checks. It does not prove or rule out an attack. To judge a specific entry, check the location, the device and the risk information in the same log entry. Microsoft says an IP address is not a definitive sign of physical location. For non-interactive sign-ins by confidential clients, the log shows the IP address from the original token issuance, not the source of the refresh request.

### How do I stop the repeated prompts?

First find the policy that applied, using the steps above. Then check the documented causes: an every time setting without MFA, Remember multifactor authentication combined with sign-in frequency, unequal frequencies for Exchange Online and SharePoint Online, and devices without an Entra identity. Microsoft recommends time-based frequency for Microsoft 365 apps. Test any change in report-only mode and agree it with the policy owner.
