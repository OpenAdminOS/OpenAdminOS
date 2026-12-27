---
status: published
title: "How to summarize Defender alerts and incidents in read-only Chat"
seo_title: "Summarize Defender alerts and incidents read-only"
slug: "summarize-defender-alerts-incidents-read-only"
description: "Summarize Microsoft Defender alerts and incidents in OpenAdminOS Tenant Chat. Learn which permissions you need, how to verify the summary, and where the data goes."
published_at: "2026-12-24"
updated_at: "2026-12-24"
primary_keyword: "summarize Defender alerts and incidents"
secondary_keywords:
  - "read-only Defender alerts"
  - "Defender incident summary"
  - "SecurityAlert.Read.All"
  - "SecurityIncident.Read.All"
---

# How to summarize Defender alerts and incidents in read-only Chat

OpenAdminOS Tenant Chat can summarize open Microsoft Defender alerts by severity and service, and report incident status, classification and assignment. Connect the **Alerts and incidents** part for the tenant, sign in with a read role such as Security Reader, and ask in Chat. Chat reads Microsoft Graph and cannot close, reclassify or reassign records.

## Which permissions you need

The **Alerts and incidents** part requests two delegated Microsoft Graph permissions, both of which require admin consent.

| Permission | What Chat reads |
| --- | --- |
| `SecurityAlert.Read.All` | Alerts, including severity, status and the service that generated them |
| `SecurityIncident.Read.All` | Incidents, including status, classification and assignment |

Microsoft lists these as the least-privileged delegated permissions for their respective list operations. OpenAdminOS requests the read scopes when you connect this part. The corresponding write scopes are reserved for agents that declare them at run time.

Delegated access runs as the signed-in user and is limited by both the granted scopes and the user's own access. Microsoft lists Security Reader and Global Reader among the supported roles for these reads. Security Reader is the narrower role. Check the tenant's Defender access and eligible licensing if the account cannot see the data in the Defender portal. Tenant-wide consent alone cannot give the signed-in account access to those records.

## Connect the tenant and ask in Chat

1. In the connect dialog, select **Defender**, then **Alerts and incidents**. Have an account authorized to grant tenant-wide admin consent approve the two scopes. The part is fully enabled once both scopes are granted. To add the part later, open **Connections** and select it under **Defender**. If your organization uses its own app registration, follow the **Add permissions** instructions for that registration.
2. Sign in with an account that can read the Defender records and select the intended organization in OpenAdminOS. Pick a model running on this device if you need local processing.
3. In Tenant Chat, ask "Which high severity incidents are still open?" For an alert summary, ask for open alerts grouped by severity and service. You can also ask to list unassigned incidents or show the classification of open incidents.
4. Open **What ran** to see which tools Chat called and what they returned. Compare unexpected results with the Defender portal before using the summary for triage.

The Graph alert resource describes `serviceSource` as “The service or product that created this alert.” The incident resource describes `assignedTo` as “Owner of the incident, or null if no owner is assigned.” An incident groups correlated alerts and has its own `status` and `classification`.

The Defender setup reference is at `https://docs.openadminos.com/services/defender`. For day-to-day read roles and the roles that can grant consent, see `https://docs.openadminos.com/services/roles`. The Chat reference is at `https://docs.openadminos.com/features/intune-chat`.

## Check what the summary covers

- **Query scope.** Chat uses bounded reads. Ask for a time window or severity when reviewing a busy queue. In **What ran**, check whether the run returned cached or live data and whether the results cover the records you asked about. An empty or partial result does not establish that the tenant has no open alerts or incidents.
- **Retention and paging.** Both Microsoft Graph list operations expose records within the environment's retention policy. Microsoft documents `@odata.nextLink` for additional pages. Use the Defender portal or an export if you need the full queue.
- **Sentinel onboarding.** Microsoft documents onboarding Microsoft Sentinel to the Defender portal as a prerequisite to viewing Sentinel alerts and incidents through this API.
- **Source text.** OpenAdminOS marks tenant content as untrusted when it sends it to a model. This reduces prompt-injection risk. Check the underlying records if a summary repeats questionable text or draws a conclusion the evidence does not support.

## Where the data goes

When your selected model runs on this device, OpenAdminOS processes the prompt and the Defender data used for the summary on this device. With a hosted provider, the prompt and relevant tenant context go to that provider. OpenAdminOS shows a data-flow message before sending tenant context. Microsoft Graph remains the source of the records in either setup.

Sign-in uses delegated Microsoft authentication, and OpenAdminOS stores its token cache on the device. See `/trust-model` for the wider data boundary.

For how Tenant Chat answers questions in plain language and how to read its trace, see `/blog/ask-intune-entra-questions-plain-language-without-graph-queries`. For how read scopes and write scopes are kept apart, see `/blog/give-ai-agent-read-only-tenant-access-keep-write-separate`.

## FAQ

### Can Chat close or reclassify a Defender alert?

Chat can report alert and incident data, including an incident's current classification. Updates must be made through a workflow with write access. OpenAdminOS requires confirmation of each proposed write and a typed phrase for destructive actions. See `https://docs.openadminos.com/trust-model/write-confirmation`.

### Can Chat run advanced hunting queries?

Advanced hunting is listed as planned in the Defender service reference. It requires `ThreatHunting.Read.All` for read-only access, which OpenAdminOS does not request for this workflow.

### Does the summary use application permissions?

OpenAdminOS uses delegated Microsoft Graph permissions, so the reads run on behalf of the signed-in user.

### Do I need to install an agent to summarize alerts?

The read-only workflow is built into Tenant Chat. Connect **Alerts and incidents** and ask there.

## Microsoft Learn sources

Retrieved December 24, 2026.

- List alerts and supported permissions `https://learn.microsoft.com/en-us/graph/api/security-list-alerts_v2?view=graph-rest-beta`
- List incidents and supported permissions `https://learn.microsoft.com/en-us/graph/api/security-list-incidents?view=graph-rest-beta`
- Alert resource and Sentinel onboarding requirement `https://learn.microsoft.com/en-us/graph/api/resources/security-alert?view=graph-rest-beta`
- Incident resource `https://learn.microsoft.com/en-us/graph/api/resources/security-incident?view=graph-rest-beta`
- Delegated access `https://learn.microsoft.com/en-us/graph/permissions-overview`
- Granting tenant-wide consent `https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/grant-admin-consent`
- Admin consent requirements for individual scopes `https://learn.microsoft.com/en-us/graph/permissions-reference`
- Defender licensing and access prerequisites `https://learn.microsoft.com/en-us/defender-xdr/prerequisites`
- Advanced hunting permissions `https://learn.microsoft.com/en-us/graph/api/security-security-runhuntingquery?view=graph-rest-beta`
