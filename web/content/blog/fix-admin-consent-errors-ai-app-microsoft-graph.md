---
status: published
title: "How to fix admin consent errors when you connect an AI app to Microsoft Graph"
seo_title: "Fix AADSTS90094 and 65001 admin consent errors"
slug: "fix-admin-consent-errors-ai-app-microsoft-graph"
description: "Fix AADSTS90094, 90095 and 65001 when an AI admin app asks for admin consent in Microsoft Graph. Roles, steps, checks and the admin consent URL."
published_at: "2027-01-01"
updated_at: "2027-01-01"
primary_keyword: "admin consent error AI app Microsoft Graph"
secondary_keywords:
  - "AADSTS90094"
  - "AADSTS90095"
  - "admin consent is required for the permissions requested by this application"
  - "admin consent url"
  - "grant tenant-wide admin consent"
---

# How to fix admin consent errors when you connect an AI app to Microsoft Graph

The app asks for delegated Microsoft Graph permissions that need an administrator's approval, or your tenant's consent policy stops users from approving them. An administrator with the right role checks the permissions and grants tenant-wide consent once for those permissions. Then the user signs in again. AADSTS90094 and AADSTS90095 mean that administrator consent is required. AADSTS65001 means that consent is missing, and it has the same fix when the permissions need an administrator. AADSTS700016 and AADSTS50105 need other checks first.

We make OpenAdminOS. We checked the facts below against Microsoft's pages and our docs on 2027-01-01.

## Which error do you have?

| Code | What Microsoft says | What to do |
| --- | --- | --- |
| AADSTS65001 | DelegationDoesNotExist. The user or administrator hasn't consented to use the application with the given ID. | Start an interactive sign-in. If the permissions or the tenant policy require administrator approval, an administrator grants consent. |
| AADSTS90094 | AdminConsentRequired. The app needs permission to access resources in your organization that only an admin can grant. | The cause can be an admin-only permission, a request that Microsoft rates as risky, or required user assignment. An administrator reviews the request and grants consent for the organization. |
| AADSTS90095 | AdminConsentRequiredRequestAccess. In the admin consent workflow, an interrupt that tells the user to ask the admin for consent. | The user sends the request. A reviewer with the right role approves it. |
| AADSTS90093 | Two meanings. The app requests permissions you aren't authorized to grant. Or an administrator set a policy that prevents you from granting them. The error list also describes it as Graph returning a forbidden code. | An administrator grants access on behalf of the organization. |
| AADSTS900941 | Administrator consent is required. The app is considered risky. | Users can't consent. Admins can, but should evaluate the app first. |
| AADSTS65004 | User declined to consent to access the app. Also an expected part of the admin consent workflow after the user selects Back to app. | If the user declined, retry the sign-in. If the user selected Back to app after sending a request, wait for the approval and then sign in again. |
| AADSTS700016 | The application wasn't found in the directory. The identifier may be wrong, or the request went to the wrong tenant. | Check the client ID and the tenant first. If both are correct, the app may never have been installed or consented to in that tenant. |
| AADSTS50105 | The signed-in user isn't assigned to a role for the app. | Assign the user to the app. See the checks below. |
| AADSTS7000112 | The application is disabled. | Ask an administrator whether sign-in for the app was turned off in Enterprise apps. |

Microsoft also lists AADSTS900981 for a risky app when the admin consent workflow is on. It is a warning to continue only if you trust the app.

## Why an AI admin app needs admin consent

Delegated permissions let an app act for the signed-in user. Several read-only Graph permissions still need an admin to approve them. Microsoft lists these admin consent requirements:

| Delegated permission | AdminConsentRequired |
| --- | --- |
| DeviceManagementManagedDevices.Read.All | Yes |
| DeviceManagementConfiguration.Read.All | Yes |
| AuditLog.Read.All | Yes |
| Policy.Read.All | Yes |
| User.Read.All | Yes |
| User.Read | No |

Consent does not add rights. A delegated call is limited by the permissions granted to the app and by what the signed-in user can access. An operation that needs an administrator role still needs that role after consent.

## Who can grant admin consent

| Role | Delegated Graph permissions | Graph application permissions |
| --- | --- | --- |
| Privileged Role Administrator | Yes | Yes |
| Cloud Application Administrator | Yes | No |
| Application Administrator | Yes | No |
| AI Administrator | Yes | No |
| Custom directory role with permission to grant permissions to applications | If its consent policy covers them | Microsoft's pages disagree |

For application permissions, the Graph permissions overview names only Privileged Role Administrator and Global Administrator, while the page on custom consent roles also covers app roles. Use one of the two named roles.

A Global Administrator is not needed for an app that uses delegated permissions only. Being designated a reviewer does not add the right to grant consent.

## Grant consent in the Entra admin center

For an app that is already in Enterprise apps:

1. Sign in to the Microsoft Entra admin center as at least a Cloud Application Administrator.
2. Go to **Entra ID** > **Enterprise apps** > **All applications**.
3. Search for the app and select it.
4. Under **Security**, select **Permissions**.
5. Select **Grant admin consent** and review the permissions that the consent prompt lists.
6. Select **Accept** only if you agree to grant them for the whole tenant.

An app is in Enterprise apps once it is provisioned in your tenant, for example after a user consented to it.

For your own registration:

1. Go to **Entra ID** > **App registrations** > **All applications**.
2. Select the registration.
3. Under **Manage**, select **API permissions**.
4. Select **Grant admin consent**, review the permissions and confirm only if you agree.

If you know the client ID, you can build the consent URL yourself:

`https://login.microsoftonline.com/{organization}/adminconsent?client_id={client-id}`

`{client-id}` is the application's client ID, also called the app ID. `{organization}` is the tenant ID or any verified domain of the tenant to consent in. The value `organizations` consents in the home tenant of the user who signs in.

Granting tenant-wide consent may revoke permissions already granted tenant-wide for that application. Permissions users granted for themselves are not affected. By default, all users can then use the app. To restrict it, require user assignment and assign users or groups. The assignment requirement does not apply to Global Administrators.

## Check the request before you approve

Tenant-wide consent is a sensitive step. Check these points first:

- The app name, the publisher and the client ID
- Whether the request is for delegated or application permissions
- Whether each permission reads or writes
- Whether the publisher is verified
- Whether Microsoft shows a risky app warning (AADSTS900941 or AADSTS900981)

Delegated permission descriptions usually end with "on behalf of the signed-in user". Application permission descriptions usually end with "without a signed-in user". If you do not understand who controls the app or why it asks for these permissions, do not grant consent.

## Let users request approval

The admin consent workflow lets users ask for approval. A Global Administrator turns it on:

1. Sign in to the Entra admin center as a Global Administrator.
2. Go to **Entra ID** > **Enterprise apps** > **Consent and permissions** > **Admin consent settings**.
3. Under **Admin consent requests**, select **Yes** for users can request admin consent.
4. Choose reviewers, notifications and the request expiry, then select **Save**.

It can take up to an hour for the workflow to become enabled.

The user then sees an **Approval required** window, enters a justification and selects the request button. Reviewers act on requests under **My pending**. Reviewers can view, deny or block. Only someone with the right to grant consent for those permissions can approve. Microsoft's workflow page adds that only Global Administrators can approve requests for Graph application permissions.

Deny rejects the request, and the user can ask again. Block also stops future requests, and it creates a disabled service principal for the app in your tenant. You cannot approve or deny requests through Microsoft Graph.

## Consent was granted and it still fails

- The app asks for another permission that was not granted. For permissions configured on the registration, select **Grant admin consent** on the Permissions page and compare the requested list with the granted list. Do not select **Accept** unless you mean to grant. Permissions that the app requests dynamically may not appear there. For those, an authorized administrator uses the feature in the app, reviews the consent screen that Microsoft shows and consents on behalf of the organization.
- The tenant or client ID is wrong. AADSTS700016 points here.
- The app requires user assignment. Users cannot consent for themselves, so an admin must consent for the whole directory. AADSTS50105 also appears when the user has no assignment. Do not rely on nested group membership. Assign the user directly, or use a group the user is a direct member of. Group assignment needs Entra ID P1 or P2. Test with the affected user, not with a Global Administrator.
- The user's own role does not allow the read. Consent does not add rights.
- Delegated and application permissions were mixed up. Grant the type the app requests.
- The user has not signed in again. After the approval, the user starts a new sign-in to the app.

## How OpenAdminOS asks for consent

OpenAdminOS uses delegated permissions only, with no client secret and no application permissions. The shared app, with client ID `d1de0a94-f67a-421d-8804-a235955ffd69`, requests read scopes for the services you pick. With your own registration, sign-in requests `https://graph.microsoft.com/.default` and `offline_access`, so the token carries the delegated permissions that the registration was granted. When you start a write agent whose scope was not granted yet, Microsoft asks for consent. Scheduled runs never open a sign-in.

With the shared app, choose **Add access** in Connections for a missing service and complete Microsoft's consent screen. Review existing grants under **Enterprise apps** > **OpenAdminOS** > **Permissions**.

With your own registration, confirm that the delegated permissions show as granted under **App registrations** > **API permissions**, then choose **Check again** in Connections. If Microsoft returns no new permissions, wait a minute and try again.

Disconnecting in OpenAdminOS does not remove consent in the tenant. Remove it under Enterprise apps. For the shared app, that affects everyone in the tenant who uses the shared app. Access tokens that were already issued stay valid until they expire.

Our docs cover the details:

- [Consent and sign-in errors](https://docs.openadminos.com/troubleshooting/consent-errors)
- [Own app registration](https://docs.openadminos.com/basics/own-app-registration)
- [Connect with the shared app](https://docs.openadminos.com/basics/connect-shared-app)

## Related guides and sources

- [Does an AI admin app need a client secret or application permissions?](/blog/does-ai-admin-app-need-client-secret-or-application-permissions)
- [Give an AI agent read-only tenant access and keep write separate](/blog/give-ai-agent-read-only-tenant-access-keep-write-separate)
- [How to explain failed Entra sign-ins](/blog/explain-failed-entra-sign-ins-conditional-access)
- [Set up the Microsoft MCP server for IT admins](/blog/set-up-microsoft-mcp-server-for-it-admins)
- [Trust model](/trust-model)
- [Download OpenAdminOS](/download)

Microsoft sources, checked on 2027-01-01:

- [Grant tenant-wide admin consent to an application](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/grant-admin-consent)
- [Unexpected error when performing consent to an application](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/application-sign-in-unexpected-user-consent-error)
- [Unexpected consent prompt when signing in to an application](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/application-sign-in-unexpected-user-consent-prompt)
- [Configure the admin consent workflow](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/configure-admin-consent-workflow)
- [Overview of admin consent workflow](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/admin-consent-workflow-overview)
- [Review and take action on admin consent requests](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/review-admin-consent-requests)
- [Application consent management and evaluation of consent requests](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/manage-consent-requests)
- [Overview of user and admin consent](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/user-admin-consent-overview)
- [Review permissions granted to enterprise applications](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/manage-application-permissions)
- [Configure risk-based step-up consent](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/configure-risk-based-step-up-consent)
- [Consent types for developers](https://learn.microsoft.com/en-us/entra/identity-platform/consent-types-developer)
- [Custom role permissions for app consent](https://learn.microsoft.com/en-us/entra/identity/role-based-access-control/custom-consent-permissions)
- [Microsoft Graph permissions overview](https://learn.microsoft.com/en-us/graph/permissions-overview)
- [Microsoft Graph permissions reference](https://learn.microsoft.com/en-us/graph/permissions-reference)
- [Entra authentication and authorization error codes](https://learn.microsoft.com/en-us/entra/identity-platform/reference-error-codes)
- [Error AADSTS50105](https://learn.microsoft.com/en-us/troubleshoot/entra/entra-id/app-integration/error-code-aadsts50105-user-not-assigned-role)

OpenAdminOS is an independent project and is not made or endorsed by Microsoft.

## FAQ

### What does AADSTS90094 mean?

Microsoft's text is that the app needs permission to access resources in your organization that only an admin can grant. It occurs when a user who is not an administrator uses an app that requests admin-only permissions. It can also occur when Microsoft detects the request as risky, or when the app requires user assignment and no admin consent exists. An administrator grants access on behalf of the organization.

### What is the difference between AADSTS90094 and AADSTS90095?

Both mean admin consent is needed. AADSTS90094 is the plain error: administrator consent is required. AADSTS90095 appears in the admin consent workflow, as the interrupt that tells the user to ask the admin for consent. With the workflow on, the user can send a request. For a request that Microsoft rates as risky, Microsoft also documents AADSTS900941 with the workflow off and AADSTS900981 with it on.

### Do I need a Global Administrator?

Not for an app that uses delegated permissions only. Privileged Role Administrator, Cloud Application Administrator, Application Administrator and AI Administrator can grant consent for delegated Graph permissions. A custom directory role with permission to grant permissions to applications also works, for the permissions the app requires. A Global Administrator is needed to turn on the admin consent workflow.

### Does admin consent give every user admin data?

No. With delegated permissions, the app cannot access anything that the signed-in user could not access. Consent does not give the user an administrator role, so an operation that needs one still needs it. Consent does mean all users can use the app by default, unless you require user assignment.

### How do I remove consent again?

Open the Entra admin center, go to **Entra ID** > **Enterprise apps** > **All applications**, and select the app. Select **Permissions**, open the **Admin consent** tab, select the **...** control on a permission and choose **Revoke permission**. Permissions shown on the **User consent** tab cannot be revoked in the portal. You can use Graph API calls or PowerShell for those.
