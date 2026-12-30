---
title: "Organizations and Connections"
description: "How OpenAdminOS groups each company you manage into an organization, and what the Connections page shows."
---

# Organizations and Connections

An organization groups the services you manage for one company. Connect its Microsoft 365 tenant first. You can then connect other services, including [Splashtop](../services/splashtop.md) and [Sophos Central](../services/sophos-central.md). Each organization has its own runs, conversations, cache, change history and schedules.

## Organizations

- **Created by the first connection.** Connecting a Microsoft 365 tenant creates an organization named after the tenant. Rename it in **Connections**, under the **Organizations** tab. Connecting the same tenant again uses the same organization.
- **One active at a time.** The organization menu in the top bar shows each organization with the services it has connected. Choose one to make it active, or choose **No organization**.
- **No organization** is a valid state. Chat still answers from the docs and the public references you added. Agents that read a service wait until an organization with that service is active.
- **No sample data.** OpenAdminOS works only with your own organizations. Updating from a version with pilot mode removes its sample organization once, with its runs, conversations and cache, and says so in one line.
- **Disconnecting** Microsoft 365 removes the organization. Review [what gets deleted](../trust/authentication.md#disconnecting-and-revoking) first. This includes entire multi-tenant conversations and jobs that involve the organization. The [audit log](../trust/audit.md) remains on the device. Tenant data and consent in Microsoft Entra are unchanged.

## Connections

**Connections** is in the sidebar after **Marketplace**, and **Manage connections** in the organization menu opens it. It replaces Settings, Tenants and Settings, Connectors. Old links to those pages open Connections.

The map at the top shows what the active organization reads into this device, what Chat and runs can send, and where the app contacts other services.

![Contoso connections showing Microsoft 365 services, this device and destinations for prompts, search terms and reports](/app/connections-light.webp "Read the map from left to right. In this example no public reference or delivery rule is active.")

| Part of the map | What it lists |
|---|---|
| Read from your services | Each Microsoft 365 service with **Connected**, the number of parts granted, or **Not connected** |
| This device | The model, chat history and cache, and the encrypted sign-in tokens |
| Words from your questions | The hosts of the public references Chat can query. Nothing, when none is on |
| Run reports, by delivery rule | The result connectors that at least one agent sends reports to under a saved delivery rule |
| Prompts and tenant data | The destination for model processing. Check whether the model runs on this computer, on [paired machines](../features/machines.md) or with a [hosted provider](../trust/hosted-providers.md). |
| App traffic | Update checks, registry refresh, docs index, and install counts. See [Network calls](../trust/network-calls.md) for destinations and controls. |

The map uses the same lists as the status strip in the top bar. A screen reader can read the map summary and open the network calls link. App traffic also appears when you have no active organization.

Below the map:

- **Services**: Intune, Entra and Defender with their parts. **Connect** adds a service, **Add** with a part name adds one missing part, and **Check again** reads the permissions of your own app registration again. See [Connect with the shared app](connect-shared-app.md) and [Own app registration](own-app-registration.md).
- **Other services**: connect a supported vendor account to the active organization.
- **Public references**: the reference servers you added from the Marketplace, with the host each one receives question words from. They are used in every organization and receive no Graph or cache data.
- **Results go to**: the result connectors such as Microsoft Teams, Outlook and Slack. See [Connectors](../connectors/README.md).
- **Saved app registrations** you connected with before.

## Agents and organizations

Every agent shows the services it reads. With everything connected the action says **Run**; otherwise it names what is missing, for example **Connect Defender** or **Add sign-in logs**. Starting an agent with no organization opens its run review, which names the services the agent needs. Only an agent that calls no service API at all, not even the Microsoft sign-in, is labeled **No service needed** and runs without an organization.

## Schedules

Each [desktop schedule](../features/schedules.md) belongs to one organization and runs only while that organization is active. A new schedule belongs to the organization that was active when you created it. The schedule card shows its organization, or **Unassigned** with an **Assign** action.

When you update from a version before organizations, schedules move to the organization of the tenant that was active, and the schedules list says so. If no tenant was active, schedules stay paused and unassigned until you assign each one.
