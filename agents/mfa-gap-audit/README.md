# MFA gap audit

Run this read-only agent to find accounts that Microsoft Entra reports as
unable to use MFA. It flags admins and guests and reviews Conditional Access
policies for possible MFA gaps. It never changes users, methods or policies.

## Before you run

Use OpenAdminOS 0.8.0 or later with an active model and Microsoft Entra ID
P1 or P2. **Security Reader** can read both the registration report and
Conditional Access policies. Global Reader also works. Reports Reader alone
cannot read the policies.

In **Connections**, connect **Entra** for the organization you want to review.
Select **Sign-in logs** and **Conditional Access and policies**. The agent
uses two delegated Microsoft Graph permissions.

| Permission | What the agent reads |
| --- | --- |
| `AuditLog.Read.All` | [MFA registration and capability](https://learn.microsoft.com/graph/api/authenticationmethodsroot-list-userregistrationdetails) |
| `Policy.Read.All` | [Conditional Access policy states and grants](https://learn.microsoft.com/graph/api/conditionalaccessroot-list-policies) |

The Sign-in logs selection also requests `IdentityRiskyUser.Read.All`.
The agent never queries risky users or sign-in events. If consent is missing,
use **Ask an admin to approve**. A Cloud Application Administrator or
Application Administrator can [grant consent](https://learn.microsoft.com/entra/identity/enterprise-apps/grant-admin-consent).
Then sign in with your own reader account.

In **Marketplace → Agents**, refresh the agent catalog and search for
**MFA gap audit**. Choose **Install**, review the permissions and choose
**Confirm install**. Open the agent, check the active organization and run it.

## Reading the result

- **Overview** counts all rows in the [registration report](https://learn.microsoft.com/entra/identity/authentication/howto-authentication-methods-activity).
  Microsoft excludes disabled accounts. Recent changes can take time to appear.
  An empty report provides no evidence of MFA readiness.
- **Gap breakdown** covers only accounts where `isMfaCapable` is false.
  Admin and guest counts can overlap. The overview and details are separate
  Graph reads. If their gap counts differ, refresh the report and run again.
- **Users without usable MFA** lists each affected account’s Entra object ID, user type,
  admin flag, registration and capability flags, and report update time.
  The table lists admins first and shows eight accounts per page.
  Select **Show account names** to look up current display names or usernames
  in Entra for this view. This requires the original organization, account
  and connection with **Sign-in logs** access. If the connection changed,
  run a new audit. **Unavailable** means the current report has no matching
  name. For example, an account may now have a usable MFA method.
  Select **Hide account names**, leave the result or switch organizations
  to clear the names. The saved result, **Show raw**, exports and deliveries
  still identify accounts by ID. The model receives only counts.
  Treat the export as sensitive.
- **Policy overview** counts enabled, report-only and disabled policies.
  The count of policies with an authentication strength that satisfies MFA
  includes all states. The alternative grants count covers all policies
  offering multiple choices under OR, including policies without MFA.
- **Policies with built-in MFA** counts policies that list MFA as a grant
  in each state. A policy can accept an alternative such as a compliant device.
  Check other applicable policies and authentication strengths before drawing
  conclusions about enforcement.
- **MFA grant policies** lists policy IDs and states for policies with
  the built-in MFA grant. Look up the IDs in Conditional Access to check
  which users and resources are in scope. The model receives only counts
  to suggest one follow-up question. Select a local model for on-device analysis.

| Registration flag in the affected list | What to check |
| --- | --- |
| `false` | No MFA method is registered here. Verify the account owner and enrollment options. |
| `true` | A method is registered but Entra reports no usable MFA method. Compare registered methods with the authentication methods policy. |
| Missing or null | Registration is unknown. Check the user registration details in Entra before acting. |

For guests, verify whether inbound cross-tenant access settings trust MFA from
the home tenant. Check emergency access procedures before changing any exclusions.

## Checking enforcement

An MFA-capable account can still be outside a policy's scope. A user with no
usable method might be blocked or prompted to register. This audit cannot
determine the outcome of an individual sign-in.

Check the suggested follow-up against the policies in Entra. Use
[Conditional Access What If](https://learn.microsoft.com/entra/identity/conditional-access/what-if-tool)
with the relevant user, resource and conditions. Check all applicable policies,
including grant alternatives and authentication strengths. Confirm actual
sign-ins in Entra. The agent does not resolve group memberships or check
security defaults, per-user MFA or sign-in events.
