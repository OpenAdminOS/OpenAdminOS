---
status: published
title: "Can an AI agent summarize Defender alerts and incidents without changing them?"
seo_title: "Summarize Defender alerts and incidents read-only"
slug: "summarize-defender-alerts-incidents-read-only"
description: "How to summarize Microsoft Defender alerts and incidents with an AI assistant that only reads: the scopes, roles and licences involved, what it can and cannot do, and where the data goes."
published_at: "2026-12-24"
updated_at: "2026-12-24"
primary_keyword: "summarize Defender alerts with AI"
secondary_keywords:
  - "read-only Defender alerts"
  - "Defender incidents summary"
  - "SecurityAlert.Read.All"
  - "SecurityIncident.Read.All"
  - "AI agent for Microsoft Defender"
---

# Can an AI agent summarize Defender alerts and incidents without changing them?

Yes, if the access it holds is read-only. In OpenAdminOS, Tenant Chat can summarize open Defender alerts by severity and service and report incident status, classification and assignment. It does this with two delegated Microsoft Graph read scopes, `SecurityAlert.Read.All` and `SecurityIncident.Read.All`, and it runs as the signed-in admin, so the account needs a read role such as Security Reader. Chat never performs Graph writes, so it does not triage alerts, change incident status or assign anything.

This guide covers what read-only means in practice, what you get from it, what you do not, and where the data goes. The Microsoft behavior mentioned here was checked against Microsoft Learn on 2026-12-24. Microsoft changes these pages, so re-check them before you build a process on them.

## What read-only means here

Read-only is a property of three things together: the scopes consented, the role of the signed-in account, and the tool that makes the call.

- **Scopes.** The Defender "Alerts and incidents" part requests two delegated Graph scopes, `SecurityAlert.Read.All` and `SecurityIncident.Read.All`. Both need admin consent. Their `Read` suffix is the point: Microsoft's Graph reference for listing alerts and for listing incidents names `ReadWrite` variants as the higher privileged permissions for the same operations. OpenAdminOS does not request those when you connect a tenant.
- **Role.** Delegated permissions never add rights. Microsoft's list alerts and list incidents pages both say the signed-in user must be assigned a supported Microsoft Entra role, and name Security Reader, Global Reader, Security Operator and Security Administrator as supported built-in roles. For read-only use, Security Reader or Global Reader is enough, and neither role can change alerts or incidents. OpenAdminOS's own role guidance lists these two as the roles that read Defender alerts and incidents without permission to change them. Global Reader covers alerts and incidents; use Security Reader if you also want Secure Score.
- **Licence.** Alerts and incidents need a Microsoft Defender product, for example Defender for Endpoint, Defender for Office 365 or Microsoft 365 E5. A tenant with none of these has nothing to summarize.
- **Tool.** Tenant Chat is read-only. It calls a small set of bounded read-only tools and never performs Graph writes. A question that implies a change is answered as a question about current state.

Because of the role requirement, effective access is the intersection of the consented scopes and what the signed-in admin can read. Consent given for the tenant does not let an account without a Defender-capable role read alerts through the app.

## What you can ask, and what comes back

The permission reasons in the OpenAdminOS service documentation describe the two parts of the summary:

- Alerts: Chat reads Defender alerts so it can summarize open alerts by severity and service.
- Incidents: Chat reads Defender incidents so it can report incident status, classification and assignment.

A question the service page itself lists for this part is "Which high severity incidents are still open?"

These fields exist in the Graph resources. Microsoft's alert resource documents `severity` with the values `unknown`, `informational`, `low`, `medium` and `high`, a `status`, a `classification`, an `assignedTo` owner (null if none is assigned) and a `serviceSource` described as the service or product that created the alert. Microsoft also states that Microsoft 365 Defender correlates alerts with the same attack techniques or the same attacker into an incident. A summary by severity and service, and an incident view with status, classification and assignment, therefore draws on fields Microsoft documents.

Other prompts that fit the same read access:

- Which incidents are assigned to nobody?
- Which alerts came from a given service?
- What is the classification of the incidents that are still open?

Treat these as examples of the kind of question the read access supports, not as a fixed list of features.

## The "What ran" trace

A summary you cannot check is a risk of its own. Each Chat run keeps a "What ran" trace that shows which tools were called and what they returned. Open it to see the evidence behind a sentence in the answer, for example which alert records fed a severity breakdown. If the model cannot produce a grounded answer, Chat falls back to a deterministic response instead of guessing. Use that trace as the first stop when a number looks wrong, before you act on a summary.

## What it cannot do

Be exact about the boundary, because this is the part a security team will ask about.

- **No triage.** The alerts scope description says triage actions are never taken. Chat does not resolve, classify or reassign an alert.
- **No incident changes.** The incidents scope description says incidents are never changed. Status, classification and assignment are reported, not edited.
- **No advanced hunting today.** Advanced hunting, which needs `ThreatHunting.Read.All`, is documented as a planned part. OpenAdminOS never requests that scope today, so Chat does not run hunting queries.
- **No Defender write agent.** Write scopes for Defender alerts and incidents (`SecurityAlert.ReadWrite.All` and `SecurityIncident.ReadWrite.All`) are run-time scopes. They are never requested when a tenant is connected. They are requested only when an agent that declares them runs, and writes always pause for diff confirmation, with a typed phrase for destructive operations. No agent in the registry uses them today. The only Defender agent in the registry is the Secure Score prioritizer, which is read-only.
- **No coverage beyond alerts and incidents.** The summary is about the two resources above. It is not a statement about every Defender signal.

If a write agent for Defender appears in the registry later, it will not be Chat that changes your alerts. It will be an installed agent that requests its own scope, shows the exact change and waits for your confirmation each time. There is no setting that skips that prompt.

## Where the data goes

Chat uses the active model provider, and the answer to "does my alert data leave the machine" depends on that choice.

- **A model that runs on this device.** Tenant data and prompts stay on the device when a local model is used. Alert titles, descriptions and the like are processed on your computer.
- **A hosted provider.** Prompts and relevant tenant context go to the selected provider. OpenAdminOS shows a data-flow message before tenant context is sent. Alert and incident text can include account names, host names and other details, so decide whether your policies allow that before you choose a hosted model for security data.

Sign-in uses Microsoft's delegated flow with tokens stored on your device. The wider boundary is in `/trust-model` and `/blog/why-run-microsoft-365-ai-agents-on-your-own-device`.

## Honest limits

- **A summary is a model's reading of records.** It can miss something or phrase it too confidently. The trace shows the underlying records, and the Defender portal remains the system of record.
- **Text in alerts is not always trustworthy.** Names, descriptions and other fields can carry text written by someone else. OpenAdminOS marks such content as untrusted when it sends it to a model, and its documentation says this reduces prompt-injection risk but is not a guarantee. The control that protects the tenant is that Chat cannot write.
- **Retention applies.** Microsoft documents that the alerts list and the incidents list expose records within the time range you specified in your environment's retention policy. Records outside that range are outside the source, so a summary cannot cover them.
- **Sentinel needs an extra step.** Microsoft notes that to view Sentinel alerts and incidents through this API, you must onboard Sentinel to the Defender portal.
- **Permissions can be partial.** A part is on only when every one of its scopes is granted. If only one of the two scopes was consented, the part is not enabled.
- **Licences decide what exists.** With no Defender product in the tenant, there are no alerts to read.
- **A summary is not an export.** Microsoft's reference says to use `@odata.nextLink` for pagination, so large queues come back in pages. Chat works from bounded read-only tools. If you need every record, use the Defender portal or your own export tooling.

## How to set it up

1. Connect the tenant and choose the Defender "Alerts and incidents" part in the connect dialog. A Global Administrator, Privileged Role Administrator, Cloud Application Administrator or Application Administrator can grant the admin consent once.
2. Sign in day to day with an account that holds Security Reader or Global Reader.
3. Pick a model provider. Use a local model if alert text must stay on the device.
4. Ask the question in Tenant Chat, then open "What ran" to check the evidence.

The service reference is at `https://docs.openadminos.com/services/defender`, the Chat reference is at `https://docs.openadminos.com/features/intune-chat`, and role guidance is at `https://docs.openadminos.com/services/roles`. For the write boundary, see `https://docs.openadminos.com/trust-model/write-confirmation`.

## FAQ

### Can Chat close or reclassify a Defender alert?

No. The alerts scope is read-only and the scope description states that triage actions are never taken. Chat never performs Graph writes.

### Which permissions does the read-only summary need?

Two delegated Graph scopes, `SecurityAlert.Read.All` and `SecurityIncident.Read.All`, both with admin consent, plus an account with a role such as Security Reader or Global Reader.

### Does it use application permissions?

OpenAdminOS uses delegated permissions only, so every call runs as the signed-in admin.

### Can it run advanced hunting queries?

Not today. Advanced hunting is a planned part that needs `ThreatHunting.Read.All`, and OpenAdminOS does not request that scope.

### Is there an agent that updates Defender alerts?

Not in the registry today. The write scopes exist as run-time scopes, requested only when a write agent that declares them runs, and every write would pause for diff confirmation.

### Does alert data leave my computer?

Not when a local model is used: tenant data and prompts stay on the device. With a hosted provider, prompts and relevant tenant context go to that provider, and OpenAdminOS shows a data-flow message before it sends them.

### How do I check that a summary is right?

Open the "What ran" trace for the run to see which tools were called and what they returned, then compare with the Defender portal.

## Related reading

- Finding inactive, stale and orphaned Intune devices: `/blog/find-inactive-stale-orphaned-devices-intune`
- What is an AI agent for Microsoft 365 admins: `/blog/what-is-an-ai-agent-for-microsoft-365-admins`
- Microsoft Graph and AI agents: `/blog/microsoft-graph-and-ai-agents`
- Trust model: `/trust-model`
