---
status: published
title: "Does an AI admin app need a client secret or application permissions in your tenant?"
seo_title: "AI admin app: client secret or application permissions?"
slug: "does-ai-admin-app-need-client-secret-or-application-permissions"
description: "What a security reviewer should know before approving an AI admin app in Microsoft 365: OpenAdminOS signs in as a public client with delegated permissions only, with no client secret, certificate or application permission."
published_at: "2026-12-27"
updated_at: "2026-12-27"
primary_keyword: "AI admin app client secret application permissions"
secondary_keywords:
  - "delegated vs application permissions Microsoft Graph"
  - "public client no client secret Entra"
  - "AI agent Entra app registration security review"
  - "revoke admin consent enterprise application"
  - "Allow public client flows"
---

# Does an AI admin app need a client secret or application permissions in your tenant?

No, not OpenAdminOS. It signs in as a public client with delegated permissions only. No client secret or certificate exists or is accepted, and it has no application permissions, so it cannot act without a signed-in admin. Every Microsoft Graph call runs with the signed-in admin's own roles, and Microsoft grants a request only when both the consented scopes and those roles allow it.

This guide is written for a security reviewer or a change board. It follows the OpenAdminOS authentication documentation as read on 2026-12-27 and the Microsoft Learn pages listed at the end. Permissions, roles and consent screens change, so re-check the linked pages before you build an approval process on them.

## The short version for a change ticket

| Question | Answer | Where to verify |
| --- | --- | --- |
| Client type | Public client (desktop app) | Authentication documentation |
| Client secret or certificate | None exists or is accepted | Authentication documentation; your own registration's **Certificates & secrets** page |
| Sign-in flow | OAuth 2.0 authorization code with PKCE, through MSAL for Node, in the system browser on Microsoft's own sign-in page | Authentication documentation |
| Permission type | Delegated only, no application permissions | Enterprise application's **Permissions** page |
| Default scopes | `openid`, `profile`, `offline_access` and `User.Read`, plus read-only Graph scopes for the services and parts you connect | Microsoft's consent screen |
| Write scopes | None by default; each write agent requests its own scope when it runs | Run review and the consent screen at run time |
| Who can use it | Only a signed-in admin, limited by that admin's roles | Entra and Intune role assignments |
| Where tokens live | On the device, in a cache encrypted with the operating system's secure storage | Authentication documentation |
| How to see it in Entra | Enterprise application named OpenAdminOS (published app) or your own registration's name; sign-ins appear in the Entra sign-in logs under that name | Entra admin center |

## Delegated and application permissions in plain terms

Microsoft Graph has two access models, and they answer different questions.

- **Delegated permissions** let an app act on behalf of a signed-in user. The app cannot access anything that user could not access. The privileges the app has are set by the permissions it was granted and the user's own permissions together.
- **Application permissions** (also called app roles) are for app-only access, without a signed-in user. The app can access any data the permission is associated with. A permission such as `Files.Read.All` as an application permission can read any file in the organization.

Microsoft describes application permissions as highly privileged, because the app can access and modify resources without a signed-in user, and recommends the delegated model whenever it meets the application's requirements. An app that uses application permissions runs as a confidential client and must prove its own identity to Microsoft Entra ID, for example with a client secret, a certificate, a managed identity in Azure or a federated signed assertion. Outside cloud-hosted workloads, that typically means storing a secret or certificate. That is why the two questions in the title belong together for a desktop app: application permissions require a confidential-client identity, which a desktop app cannot safely hold.

OpenAdminOS chooses delegated. The documentation states it directly: it has no application permissions and cannot act without a signed-in admin.

## Why a client secret on a desktop app is a risk

Microsoft's guidance separates two kinds of client. A confidential client runs on a server and can keep a secret out of sight of its users. A public client, such as a desktop app, runs on a device that its user controls. Microsoft says public clients cannot be trusted to keep application secrets safe, because their code can be read, disassembled or inspected on the device, so they can only access web APIs on behalf of the user and cannot have client secrets.

For a reviewer this has a practical meaning. A secret shipped with, or stored by, a desktop app is a credential that lives on every machine that runs the app. OpenAdminOS avoids the problem by not having one. The authentication documentation says no client secret or certificate exists or is accepted, and that, with an own registration, there is no secret to store on the device.

## The two ways to connect

When an admin connects a tenant, the connect dialog offers two equal choices. Neither is preselected, and the admin must choose one before **Approve** is enabled.

### The published OpenAdminOS application

OpenAdminOS publishes a multi-tenant app registration with application (client) ID `d1de0a94-f67a-421d-8804-a235955ffd69`. The first sign-in in a tenant needs tenant-wide admin consent for the delegated read scopes. A Privileged Role Administrator, Cloud Application Administrator, Application Administrator or Global Administrator can grant it. Cloud Application Administrator and Application Administrator can consent because OpenAdminOS requests no Microsoft Graph application permissions.

After consent, the tenant contains an enterprise application (service principal) named OpenAdminOS. The app registration itself stays in the OpenAdminOS publisher tenant.

### Your organization's own app registration

If your organization does not allow third-party multi-tenant applications, you can create your own registration (single-tenant or multi-tenant) and enter its client ID in the connect dialog. Configure it as a public client with these steps:

- Under **Authentication**, add the platform **Mobile and desktop applications** with the redirect URI `http://localhost`.
- Under **Authentication**, set **Allow public client flows** to **Yes**.
- Under **API permissions**, add the delegated Microsoft Graph permissions for the services you want and select **Grant admin consent**.
- Do not create a client secret or certificate.

For a single-tenant registration you also enter the directory (tenant) ID, so sign-in goes to your directory. A helper script that creates a new single-tenant registration creates no secret and deletes the registration again if consent fails. OpenAdminOS cannot change your registration. For a missing service it shows the exact permissions, a PowerShell script that adds them and extends the tenant-wide grant without removing anything, and a `requiredResourceAccess` JSON snippet you can review before anything is added. After an administrator adds permissions, choose **Check again** in Connections to read the updated grants.

With an own registration, there is no service picker: sign-in requests `https://graph.microsoft.com/.default` and `offline_access`, and the token carries the delegated permissions your registration has been granted. If Microsoft lists only `.default` with the token, OpenAdminOS decodes the access token's `scp` claim locally for that purpose only. See [Own app registration](https://docs.openadminos.com/basics/own-app-registration) for the full steps and permission list.

## Effective access is an intersection

Two things have to allow a request, and Microsoft grants it only when both do:

1. The scopes consented for the OpenAdminOS application in the tenant.
2. The signed-in user's own roles.

An Intune administrator whose role is limited by scope tags sees the same limited set of devices and policies in OpenAdminOS as in the Intune admin center. A user without an Entra or Intune admin role cannot read admin data through OpenAdminOS, even after a Global Administrator has consented to the scopes. Consent never adds rights.

For a change board, the roles of the account that signs in are therefore as important as the consent. The question "what can this app do?" has the answer "what the signed-in admin can do, limited to the scopes consented".

## What it asks for, and when

Consent is split by service and part. With the published OpenAdminOS app, the connect dialog requires at least one service and preselects none (unless opened from Chat's not-connected card, which selects the service and part the question needs). Microsoft's consent screen lists the publisher and the four sign-in scopes plus the read-only scopes of the parts you selected, and nothing else. `Directory.Read.All` is not part of any service and is requested only when an agent that declares it runs.

Write permissions are not part of connecting. Each write agent requests its own scope when it runs, with its own Microsoft consent screen, and the run review says so first. Scheduled runs never open a sign-in, so a scope that has not been granted is not requested in the background.

Requesting a write scope does not make a write run automatic. Write agents always pause for diff confirmation, and destructive operations need a typed phrase such as `RETIRE 47 DEVICES`. There is no trust-this-agent bypass and no skip toggle. See [How to give an AI agent read-only access to your tenant and keep write access separate](https://www.openadminos.com/blog/give-ai-agent-read-only-tenant-access-keep-write-separate) for how the layers fit together.

## Where tokens are stored and where they go

The Microsoft Graph token cache stays on the device. It is encrypted with the operating system's secure storage: Keychain on macOS, DPAPI on Windows and libsecret on Linux. Tokens are sent only to Microsoft; Graph requests go to `https://graph.microsoft.com/beta`. Each custom registration gets its own token cache, separate from the default application's.

Sign-in happens in the system browser, on Microsoft's own page, using an `http://localhost` loopback redirect on a random free port. OpenAdminOS never sees the password or the MFA challenge.

## What to look for in Entra

After a connection, a reviewer can check these places in the Entra admin center:

- **Enterprise applications, OpenAdminOS.** With the published app, this is the service principal created by consent, with application (client) ID `d1de0a94-f67a-421d-8804-a235955ffd69`. Open **Permissions** and compare what is listed with what the documentation says. The documentation says OpenAdminOS has no application permissions, so treat any application permission listed there as a discrepancy to resolve before you approve.
- **Sign-in logs.** Sign-ins by the app appear in the Entra sign-in logs under the name OpenAdminOS (published app) or your own registration's name. Filter by that application name to see who signed in and when.
- **Your own registration.** If you connected with your own app registration, check that it is a public client, that **Allow public client flows** is **Yes**, that **Certificates & secrets** has no client secret or certificate, and that **API permissions** lists delegated permissions only.

## How to revoke access

Disconnecting an organization in OpenAdminOS removes it at once and stops everything still working for it. OpenAdminOS then removes the organization's account and tokens from the local cache and deletes its local data. Configuration audit entries are kept.

Disconnecting does not change anything in the tenant. The app registration and the admin consent stay, and tokens that were already issued stay valid until they expire. To remove access in the tenant:

- **Published app:** in the Entra admin center, go to Enterprise applications, select OpenAdminOS, and delete it or remove its permissions under **Permissions**. The enterprise application is shared by every OpenAdminOS user in the tenant, so deleting it or removing its permissions signs out every admin who uses OpenAdminOS, not only one.
- **Your own registration:** go to Enterprise applications, select your registration by name or application (client) ID, and remove the granted permissions or delete it. Delete the app registration under App registrations if nothing else uses it.
- **Sessions already issued:** revoke the user's sessions (Users, select the user, **Revoke sessions**) to end tokens that were already issued.

## A checklist for the reviewer

Before approving:

- Confirm the client type is public and that you accept a desktop app that signs in as the admin.
- Decide whether the published multi-tenant app is allowed in your tenant. If not, use your own registration.
- Choose who grants consent. The roles that can grant it are listed above, and one tenant-wide consent covers every admin in the tenant. If sign-in stops with a code such as AADSTS90094, see [how to fix admin consent errors](/blog/fix-admin-consent-errors-ai-app-microsoft-graph).
- Decide which services and parts to connect. Connect only what you need and add more later.
- Decide which accounts will sign in. Give them the narrowest roles that cover the services, because roles set the ceiling.

After connecting:

- Open the enterprise application and review **Permissions**. Expect delegated permissions only.
- With the published app, check that the consent screen listed only the four sign-in scopes and read scopes for the selected parts.
- Find the sign-ins in the Entra sign-in logs under the OpenAdminOS name (or your own registration's name).
- Put the revocation steps above into your offboarding runbook, including the fact that disconnecting in the app does not remove consent.

When a write agent asks for a scope:

- Read the scope on the run review and on Microsoft's consent screen, and ask whether it matches the change.
- Sign in with an account that has the role the change needs, and no broader one.
- Read the diff and confirm the plan yourself, including typing the confirmation phrase when the action is destructive.

## Limits to be honest about

- **No secret does not mean no data movement.** The authentication model governs access to Microsoft. It does not decide where prompts go. Tenant data stays on the device only when a local model is used. With a hosted provider, prompts and relevant tenant context go to the selected provider, and the app states this. See [Does an AI agent for Intune send your tenant data to the cloud?](https://www.openadminos.com/blog/does-ai-agent-for-intune-send-tenant-data-to-cloud).
- **Read scopes still expose data.** Delegated read access can show names, policies and sign-in records to the admin and to the model they use.
- **Consent covers the tenant.** Admin consent for service scopes is tenant-wide (both with the published app and when granted for your own registration). Consent does not add rights, but it makes the consented scopes available to every admin in the tenant who can sign in to the app, limited by each admin's roles.
- **Roles are your responsibility.** If the signing-in account holds a privileged write role, the ceiling is as high as that role.
- **No signed-in admin, no access.** The app cannot act without a signed-in admin. Scheduled runs never open a sign-in.

For the reasoning behind scopes and read and write modes, see [Microsoft Graph and AI agents](https://www.openadminos.com/blog/microsoft-graph-and-ai-agents). The authentication reference is at [docs.openadminos.com/trust-model/authentication](https://docs.openadminos.com/trust-model/authentication), write confirmation is at [docs.openadminos.com/trust-model/write-confirmation](https://docs.openadminos.com/trust-model/write-confirmation), hosted providers are at [docs.openadminos.com/trust-model/hosted-providers](https://docs.openadminos.com/trust-model/hosted-providers), and the installers are at [/download](https://www.openadminos.com/download).

Microsoft references checked on 2026-12-27:

- `https://learn.microsoft.com/en-us/entra/identity-platform/permissions-consent-overview`
- `https://learn.microsoft.com/en-us/graph/permissions-overview`
- `https://learn.microsoft.com/en-us/entra/identity-platform/delegated-access-primer`
- `https://learn.microsoft.com/en-us/entra/identity-platform/msal-client-applications`
- `https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/grant-admin-consent`

OpenAdminOS is an independent project and is not made or endorsed by Microsoft.

## FAQ

### Does an AI admin app need a client secret or application permissions in my tenant?

Not OpenAdminOS. It is a public client, no client secret or certificate exists or is accepted, and it uses delegated permissions only. It has no application permissions and cannot act without a signed-in admin, so every call runs with that admin's own roles.

### Why is a client secret on a desktop app a risk?

Microsoft says public clients, such as desktop apps, cannot be trusted to keep secrets safe, because their code can be read, disassembled or inspected on the device. A secret in a desktop app would be a credential on every device that runs it. OpenAdminOS has no secret to store, with either the published app or your own registration.

### Can the app do more than the admin who signed in?

No. Permissions are delegated, so Microsoft grants a request only when both the consented scopes and the signed-in user's roles allow it. A user without an Entra or Intune admin role cannot read admin data through OpenAdminOS, even after a Global Administrator has consented to the scopes.

### Does disconnecting a tenant in the app remove its consent in my tenant?

No. Disconnecting removes the organization's local data and tokens, but the app registration and the admin consent stay in the tenant, and tokens already issued stay valid until they expire. To remove access, delete the enterprise application or remove its permissions in the Entra admin center, and revoke the user's sessions.

### Does "no client secret" mean my tenant data stays on my device?

No, that is a separate question. The authentication model controls access to Microsoft. Tenant data stays on the device only when a local model is used. With a hosted provider, prompts and relevant tenant context go to that provider.
