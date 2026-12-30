---
title: "Connect a tenant"
description: "Choose how OpenAdminOS signs in to a Microsoft 365 tenant: the shared OpenAdminOS app or your own app registration."
---

# Connect A Tenant

OpenAdminOS connects to a Microsoft 365 tenant with Microsoft sign-in and delegated Microsoft Graph permissions. Choose one or more services from Intune, Entra and Defender. You can add access later from **Connections**. An agent that needs Microsoft 365 can run only when its required services are connected in the active organization. Agents marked **No service needed** can run without an organization.

The connect dialog offers two ways to sign in. On [first run](first-run.md#connect-microsoft-365), **Sign in with Microsoft** selects the OpenAdminOS app and **Use your own app registration** selects the tenant-owned option.

| Choice | Use it when | Guide |
| --- | --- | --- |
| **OpenAdminOS app** | Your organization allows the published multi-tenant app. You pick services and parts before Microsoft consent. | [Connect with the shared app](connect-shared-app.md) |
| **Your own app registration** | You want a tenant-owned registration. Its granted permissions decide which services are on. | [Own app registration](own-app-registration.md) |

Neither choice uses a client secret, and in both cases tokens are stored on your device only. Connections and the organization menu show which app each tenant is connected with.

## Tenant Scope

Runs are pinned to the selected tenant when they start. If you switch tenants while a run is in progress, the run continues against the tenant it was started with.

## When Sign-In Fails

Every sign-in error names the app that was used and the fix. [Consent and sign-in errors](../troubleshooting/consent-errors.md) lists the AADSTS codes OpenAdminOS recognises.
