---
status: published
title: "How to set up Microsoft MCP Server for IT Admins and fix sign-in errors"
seo_title: "Set up Microsoft MCP Server for IT Admins, fix errors"
slug: "set-up-microsoft-mcp-server-for-it-admins"
description: "Set up Microsoft MCP Server for IT Admins for Intune and Entra, connect Claude or GitHub Copilot, and fix AADSTS and write errors. Checked 2026-12-29."
published_at: "2026-12-29"
updated_at: "2026-12-29"
primary_keyword: "Microsoft MCP Server for IT Admins setup"
secondary_keywords:
  - "connect Claude to Intune and Entra"
  - "GitHub Copilot Microsoft Graph MCP"
  - "Microsoft MCP Server for IT Admins errors"
  - "AADSTS50011 MCP server"
  - "mcp.svc.cloud.microsoft/admin"
---

# How to set up Microsoft MCP Server for IT Admins and fix sign-in errors

To set up Microsoft MCP Server for IT Admins, you need a Microsoft Entra tenant, an admin who can register an app and grant consent, and an MCP client. Most clients need an app registration in your tenant. Claude Code does not, because it supports Client ID Metadata Documents (CIMD). The endpoint is `https://mcp.svc.cloud.microsoft/admin`. Entra access is read and write. Intune access is read-only.

If sign-in fails, check three things first: the redirect URI, the registration platform that your client needs, and admin consent. The error table below maps each code to a fix.

We checked these facts on 2026-12-29 against the Microsoft pages listed at the end. We did not test every client. This guide is based on Microsoft's documentation, so a client can behave differently after an update. We make OpenAdminOS, and Microsoft does not endorse it.

## What you need before you start

- A Microsoft Entra tenant.
- An account with the Cloud Application Administrator or Application Administrator role, to register the app and grant admin consent.
- For each user, the Entra roles that the Graph operations need. The server runs every request with the signed-in user's permissions.
- A client from the table below. Microsoft says the server works with any MCP client that supports OAuth with CIMD or a preregistered client ID. Dynamic Client Registration is not supported.
- Your own app registration for every client except one that supports CIMD.

## Which clients need an app registration

The clients in this table that need an app registration use the platform **Mobile and desktop applications**. Microsoft Entra then treats the app as a public client, so no client secret is needed.

| Client | Redirect URI | Needs your own app registration | Writes work |
| --- | --- | --- | --- |
| Visual Studio Code | `http://localhost` | Yes | Yes |
| GitHub Copilot app | `http://127.0.0.1`, added through the manifest | Yes | Yes |
| GitHub Copilot CLI | `http://127.0.0.1`, added through the manifest | Yes | Yes |
| Claude Code | Not needed | No, it supports CIMD | Yes |
| ChatGPT | `https://chatgpt.com/connector/oauth/<random_chars>` | Yes | Yes |
| Claude on claude.ai, desktop and mobile | `https://claude.ai/api/mcp/auth_callback` | Yes | No, denied because elicitation is not supported yet |

Writes also depend on the client supporting elicitation on MCP protocol version 2026-07-28. Where it is missing, read tools work and the server denies write actions. Microsoft says write actions start working without a change on your side when a client adopts that version.

Copilot Studio and Microsoft Foundry connect from a server-hosted connector. They use a **Web** (confidential client) app registration and are meant for read queries. Microsoft does not list them as supporting write actions. Their setup is on separate Microsoft pages.

Microsoft Entra ignores the port when it matches `localhost` and `127.0.0.1` redirect URIs, so clients can use dynamic ports.

## Set up a read-only connection

These steps are for the clients in the table that need an app registration. Copilot Studio and Microsoft Foundry have separate setup instructions. An administrator does them once per tenant for each client app.

1. Sign in to the Microsoft Entra admin center with an account that has the Cloud Application Administrator or Application Administrator role.
2. Register an app for your MCP client. Under **Supported account types**, select **Accounts in this organizational directory only**.
3. Add the client's redirect URI from the table above under **Mobile and desktop applications**. Do not add it under **Web**, because Entra then treats the app as a confidential client and asks for a secret at sign-in.
4. For `http://127.0.0.1`, open the app's **Manifest** and add it to `publicClient.redirectUris`. Keep the existing entries. The **Redirect URIs** box in the admin center does not accept it.
5. Go to **API permissions**, select **Add a permission**, then **Microsoft Graph**, then **Delegated permissions**. Add the two required permissions, `MCP.Server.Access` and `User.Read`.
6. Add read permissions for the questions you want to ask. Use the table further down as a starting point. Leave out every permission with `ReadWrite` in its name for now.
7. Select **Grant admin consent** for your tenant on the **API permissions** page. Do not rely on **Consent on behalf of your organization** at client sign-in. The client requests only the two required permissions, so that consent does not cover the others.
8. Optional: to allow only selected users, open the app in **Enterprise applications**, set **Assignment required?** to **Yes**, and assign users or groups. Assigning groups needs Microsoft Entra ID P1 or P2, and nested group members do not count.
9. Configure the client with the endpoint `https://mcp.svc.cloud.microsoft/admin` and the app's **Application (client) ID**. The next section has the steps for Claude and GitHub Copilot.
10. If the client lets you choose tools, enable only the read tools. `microsoft_graph_get` runs read-only calls. `microsoft_graph_suggest_queries` and `microsoft_graph_list_properties` help the model build queries. Leave `microsoft_graph_post`, `microsoft_graph_put`, `microsoft_graph_patch` and `microsoft_graph_delete` off.
11. Sign in with a work account from your tenant when the client prompts you.

Microsoft describes access in layers: the app's permissions, the user's roles, optional user assignment, tool selection and a confirmation for every write. Tool selection narrows what an agent can do. It never grants more than the app's permissions and the user's roles allow.

If your client asks you to enter scopes, Microsoft gives this value: `https://mcp.svc.cloud.microsoft/admin/MCP.Server.Access https://mcp.svc.cloud.microsoft/admin/User.Read`. Most clients discover it automatically. Do not add scenario permissions such as `User.Read.All` to it. The server calls Graph with the permissions you consented to on the app registration.

Some clients, such as ChatGPT, require the token endpoint auth method `client_secret_post`, even though the app is a public client. Keep that value and leave the client secret empty.

## Connect Claude or GitHub Copilot

Microsoft's page has JSON for the configuration files. We describe the values here and leave the full JSON to [Microsoft's get started page](https://learn.microsoft.com/en-us/graph/mcp-server/get-started).

### Claude Code

Claude Code needs no app registration. Run `claude mcp add --transport http it-admin-mcp https://mcp.svc.cloud.microsoft/admin`. Then run `/mcp` in Claude Code, select `it-admin-mcp` and sign in with an account from your tenant.

In each tenant, an administrator signs in first and selects **Consent on behalf of your organization** for the required permissions. Users can then request other Graph permissions with the `request_access` tool. The tenant's consent settings decide whether they can approve the request themselves or need an administrator. Administrators can also set the client's Graph permissions on its **Agent identity** page in the Entra admin center. Microsoft says clients that connect through CIMD are registered as agent identities, so some high-risk Graph permissions cannot be granted to them.

### Claude on claude.ai, desktop and mobile

These Claude clients need an app registration with `https://claude.ai/api/mcp/auth_callback` as the redirect URI under **Mobile and desktop applications**. In Claude, go to **Customize**, then **Connectors**, select **+**, then **Add custom connector**. Enter a name and the URL `https://mcp.svc.cloud.microsoft/admin`. Open **Advanced settings**, enter your app's client ID and leave the client secret empty. Save the connector, select **Connect** and sign in.

Only read tools work in these clients today. Microsoft says they do not support MCP elicitation yet, so the server denies write actions. For writes, Microsoft points to Claude Code.

### GitHub Copilot and Visual Studio Code

All three Copilot-related clients need an app registration.

- **Visual Studio Code:** register the app with `http://localhost` as the redirect URI. Run **MCP: Open User Configuration** from the Command Palette and add an HTTP server to `mcp.json`. The values are the type `http`, the URL `https://mcp.svc.cloud.microsoft/admin` and your client ID under `oauth`. Start the server and sign in.
- **GitHub Copilot app:** register the app with `http://127.0.0.1`. Go to **Customize**, then **MCP**, then **Add server**. Select **HTTP** and enter the name `mcp-admin`, the URL and your client ID as the **OAuth Client ID**. Select **Sign in**.
- **GitHub Copilot CLI:** register the app with `http://127.0.0.1`. Add the server to `~/.copilot/mcp-config.json` with the type `http`, the URL, your client ID in `oauthClientId` and `oauthPublicClient` set to `true`. You can also run `/mcp add` and then add those two fields to the new entry.

### ChatGPT

ChatGPT also needs an app registration. Its redirect URI is the callback URL that ChatGPT shows under **Registration method**, **User-Defined OAuth Client**. Microsoft's page has the steps.

## Why Claude cannot connect

Work through these checks in order.

1. Which Claude is it? Claude Code connects without an app registration, so skip checks 2 to 5. Confirm that an administrator signed in first and gave consent for the organization. Claude on claude.ai, desktop and mobile needs your own app registration.
2. Is the redirect URI exactly `https://claude.ai/api/mcp/auth_callback`, and is it under **Mobile and desktop applications**? A wrong value gives `AADSTS50011`. A value under **Web** gives `AADSTS7000218`.
3. Did you enter the client ID of your own app registration in the connector's **Advanced settings**, and leave the secret empty? Using a vendor's app can cause `AADSTS650057` if that registration lacks the requested permissions.
4. Did an administrator grant admin consent for `MCP.Server.Access` and `User.Read` on the **API permissions** page? If not, expect `AADSTS65001`.
5. Is **Assignment required?** set to **Yes**? If so, assign the user or a group, or you get `AADSTS50105`.
6. Does sign-in work but a change fail? That is expected in claude.ai, Claude Desktop and the Claude mobile app. They read only.

The same registration checks apply to the other clients in the client table that need an app registration, with their own redirect URIs. Copilot Studio and Microsoft Foundry are different, because they use a **Web** registration. The error table further down lists the other errors.

## Pick read permissions for your questions

The server runs your questions as Microsoft Graph calls. This table maps common admin questions to a sensible starting delegated permission. Each pairing comes from the Microsoft Graph API reference page for the call that answers the question. The model may choose a different call, so treat the table as a starting point. If Graph returns `403 Forbidden`, find the cause first, and add a permission only when you have confirmed that the call needs it.

| Admin question | Starting read permission | Notes from Microsoft's reference |
| --- | --- | --- |
| How many users are in the tenant? | `User.Read.All` | The list users page also lists the lower `User.ReadBasic.All`. Microsoft's setup page uses `User.Read.All` as its example. |
| Who are the direct members of this group? | `GroupMember.ReadBasic.All` | Least privileged on the list group members page. The call does not expand nested groups, and hidden membership also needs `Member.Read.Hidden`. Microsoft documents a v1.0 issue where service principals are not listed. `Group.Read.All` and `GroupMember.Read.All` are listed as higher privileged. |
| Which Conditional Access policies exist? | `Policy.Read.All` | The user needs a supported role, such as Global Reader, Security Reader or Conditional Access Administrator. |
| Which sign-ins failed? | `AuditLog.Read.All` | Needs a Microsoft Entra ID P1 or P2 license and a supported role: Global Reader, Reports Reader, Security Administrator, Security Operator or Security Reader. Applied Conditional Access details also need a permission such as `Policy.Read.ConditionalAccess` or `Policy.Read.All`, and a role that can read Conditional Access data. |
| What changed in the directory? | `AuditLog.Read.All` | Roles named on the page: Reports Reader, Security Administrator and Security Reader. |
| Who has which directory role assignments? | `RoleManagement.Read.Directory` | Roles named on the page: Directory Readers, Global Reader and Privileged Role Administrator. |
| Which app registrations exist? | `Application.Read.All` | Roles named on the page include Global Reader, Application Administrator and Cloud Application Administrator. |
| Which devices are registered in Entra? | `Device.Read.All` | Roles named on the page include Directory Readers and Security Reader. |
| Which devices does Intune manage, and what is their compliance state? | `DeviceManagementManagedDevices.Read.All` | The Graph API for Intune needs an active Intune license for the tenant. The managed device response includes a compliance state. |
| Which Intune compliance policies exist? | `DeviceManagementConfiguration.Read.All` | The same Intune license note applies. |
| How many licenses are unassigned? | `LicenseAssignment.Read.All` | Least privileged on the list subscribed SKUs page. `Organization.Read.All` and `Directory.Read.All` are listed as higher privileged. |

Many of these pages also list `Directory.Read.All` as a higher privileged option. It covers a lot of data, so we would not start with it. Some data also needs a license. Microsoft says PIM data requires Microsoft Entra ID Governance or Microsoft Entra ID P2.

## Check that it works

1. Confirm the client shows the server as connected. In Claude Code, run `/mcp` and look for `it-admin-mcp`.
2. Ask a read question that your app has permission for. Microsoft's own check is "How many users are in my tenant?" Microsoft's overview walks through a similar question that runs `GET /users/$count`.
3. Ask the client to show the Graph call it ran. Microsoft says the server shows the API calls it runs, so you can reuse them in scripts.
4. If the call returns `403 Forbidden`, compare the permission it needs with the app's **API permissions** page. For Claude Code, check the client's **Agent identity** page instead. Then check the user's Entra role and PIM activation, the license for that data and any Conditional Access requirement.
5. If you want to see the call on the Microsoft side, use the activity logs described next.

## Find the calls in Microsoft Graph activity logs

Microsoft Graph activity logs record the Graph calls that the server makes for your users. They are off until a tenant admin turns them on.

- You need a Microsoft Entra ID P1 or P2 license and an admin with a supported Entra role. Security Administrator is the least privileged role for setting up diagnostic settings.
- You need an Azure subscription, a destination and permission to use it. The destination is a Log Analytics workspace, an Azure Storage account (with List Keys permissions) or an Azure Event Hubs namespace. Azure can charge for it.
- Turn on log collection with diagnostic settings in Azure Monitor.

Every request from the server uses the application ID `e8c77dc2-69b3-43f4-bc51-3213c9d915b4` and a dedicated user agent. In Log Analytics, query the `MicrosoftGraphActivityLogs` table and filter with `where AppId == "e8c77dc2-69b3-43f4-bc51-3213c9d915b4"`. Useful columns are `RequestId`, `ClientRequestId`, `TimeGenerated`, `UserId`, `RequestMethod`, `RequestUri`, `Scopes` and `ResponseStatusCode`. Microsoft's overview has the full query.

To review changes, filter on `RequestMethod`. The `Scopes` column lists the permissions in the token. It does not show which permission authorized a given operation. You do not provision this application ID in your tenant. The server uses standard Graph telemetry and does not log request payloads, but your AI client might store prompts and returned data, so review its retention policy.

## Fix sign-in and connection errors

Find the symptom, then check the cause. The first five rows are Microsoft's documented AADSTS codes.

| Symptom | Cause | Fix |
| --- | --- | --- |
| `AADSTS50011`, redirect URI mismatch | The client's redirect URI is not on the app registration. | Add the URI from the client table under **Mobile and desktop applications**. Add `http://127.0.0.1` through the manifest. For Copilot Studio and Foundry, add the redirect URL that the connector shows under **Web**. |
| `AADSTS7000218`, request body must contain `client_assertion` or `client_secret` | The redirect URI is under **Web**, so Entra expects a secret. | Move it to **Mobile and desktop applications**. For Copilot Studio and Foundry, keep it under **Web** and check the connector's client secret or federated credential. |
| `AADSTS650057`, invalid resource | The app registration does not list the permissions that the client requests. | Configure the client with the client ID of your own app, not a vendor's app. Check that the app has `MCP.Server.Access` and `User.Read`. |
| `AADSTS65001`, consent required | Admin consent is missing. | Grant admin consent for `MCP.Server.Access` and the other permissions that need it, on the **API permissions** page. For Claude Code, an administrator signs in first and consents for the organization. |
| `AADSTS50105`, user not assigned | **Assignment required?** is **Yes** and the user is not assigned. | Assign the user, or one of their groups, to the app. |
| Invalid scope error | The client still uses the old Microsoft MCP Server for Enterprise setup, with the `api://e8c77dc2-69b3-43f4-bc51-3213c9d915b4/.default` scope or `MCP.*` scopes such as `MCP.User.Read.All`. | Remove the server, add it again with the `/admin` URL and sign in again. |
| Graph returns `403 Forbidden` | The app lacks the Graph permission, or the user lacks the role or a required license. A Conditional Access policy can also cause it, with the error `insufficient_claims`. | Read the error details first. Check the app's consented permissions, the user's role and PIM activation, the license and Conditional Access. If a permission is missing, add it and grant consent, or let the agent call `request_access`. Your consent settings decide who can approve it. |
| Write action denied, or no confirmation prompt | The client does not support elicitation on MCP protocol version 2026-07-28. | Use a client that the table lists as supporting writes. Claude on claude.ai, desktop and mobile cannot write today. |
| Write action denied in a client that supports writes | The client fell back to an earlier MCP protocol version when it connected. | Check the client's MCP logs for the negotiated protocol version. Update the client and restart the server connection. |
| The client has no field for a client ID and sign-in fails | The server works only with OAuth clients that support CIMD or a preregistered client ID. Dynamic Client Registration is not supported. | Use a client from the table, or one that accepts a client ID. |
| The client asks for a token endpoint auth method | Some clients, such as ChatGPT, require `client_secret_post` even for a public client. | Keep `client_secret_post` and leave the client secret empty. |

If you connect OpenAdminOS instead of an MCP client, its own sign-in errors are in the [consent and sign-in errors page](https://docs.openadminos.com/troubleshooting/consent-errors). For consent codes in general, see [how to fix admin consent errors](/blog/fix-admin-consent-errors-ai-app-microsoft-graph).

## What it cannot do

- **Change Intune.** Intune access is read-only, and the Intune reporting APIs are excluded.
- **Reach Microsoft 365 content.** Mail, files and Teams are not supported. Microsoft points to Work IQ MCP for those.
- **Use application permissions.** It supports delegated permissions only. A request succeeds only if both the consented permissions and the user's roles allow it.
- **Write from every client.** Writes need elicitation on MCP protocol version 2026-07-28, and Claude on claude.ai, desktop and mobile is denied today.
- **Run outside the global cloud.** US Government L4, US Government L5 (DOD) and China operated by 21Vianet are not available. Microsoft says sovereign cloud support is planned.
- **Bypass throttling.** Each user can make up to 100 requests per minute to the server, and Microsoft Graph throttling limits also apply.
- **Skip licensing.** It costs nothing extra, but you need licenses for the data you read.
- **Control where prompts go.** That depends on your AI client, which might store prompts and returned data.

## Move from the deprecated /enterprise endpoint

Microsoft MCP Server for Enterprise at `https://mcp.svc.cloud.microsoft/enterprise` is deprecated. It is now Microsoft MCP Server for IT Admins at `/admin`. Microsoft says the old endpoint keeps working for a few months, so you can move one client at a time.

1. Prepare an app registration as described above. You can reuse a custom app if its redirect URI matches the client table. The Visual Studio Code default app is not supported. Clients that support CIMD need no registration.
2. Map your permissions. For each `MCP.<permission>` scope that you still need, add the matching Graph delegated permission. `MCP.User.Read.All` becomes `User.Read.All`. Also add the two required permissions.
3. Grant admin consent for the new permissions.
4. Change the client's URL to `https://mcp.svc.cloud.microsoft/admin` and, unless the client supports CIMD, set your app's client ID.
5. Sign in again, so the client gets a token with the new permissions.
6. Verify with a read question that the app has permission for.
7. Remove the `/enterprise` entry from the client. After all clients are moved, delete only the delegated permission grants whose resource is Microsoft MCP Server for Enterprise. Keep the Microsoft Graph `MCP.Server.Access` permission. Microsoft provides a Microsoft Graph PowerShell script for that on its get started page.

## When a desktop app fits better

Microsoft's server fits well when you already work in a supported client and mostly need Entra. A desktop app fits better in a few cases. We make OpenAdminOS, so weigh this section with that in mind.

- **You need to change Intune.** The server is read-only for Intune. OpenAdminOS write agents can change Intune. Each write pauses at a diff, and destructive operations need a typed phrase.
- **You want the model on your computer.** With an on-device model such as Ollama or LM Studio, OpenAdminOS processes prompts and tenant data on the device. Public references you enable can receive words from your question, and connectors you configure can send run reports. Check the model you pick, because Ollama also offers cloud models. With an MCP server, your client decides.
- **You want fewer moving parts.** OpenAdminOS calls Microsoft Graph directly, so it needs no MCP server and no per-client app registration. It signs in with delegated permissions only and needs no client secret.

OpenAdminOS has limits. Exchange, SharePoint and Teams as services are planned and not available. It does not manage Azure resources. If you want free-form Graph calls from a coding tool, an MCP server is the more direct route. It also includes an optional local MCP gateway, off by default, if you want an external client to read one connected tenant and propose changes that you confirm in the app.

For a side-by-side view, read [Microsoft MCP Server for IT Admins vs Lokka vs OpenAdminOS](/blog/microsoft-mcp-server-for-it-admins-vs-lokka-vs-openadminos) and the [short comparison](/compare/microsoft-mcp-server-for-it-admins). Installers are on the [download page](/download).

## FAQ

### Do I need to register an app to use Microsoft MCP Server for IT Admins?

Usually, yes. Clients that support Client ID Metadata Documents (CIMD), such as Claude Code, need no app registration. The other clients in our table need one in your Entra tenant, with the redirect URI under Mobile and desktop applications and admin consent for the required permissions. Copilot Studio and Microsoft Foundry use a Web registration instead. Dynamic Client Registration is not supported.

### Can I connect Claude to Intune and Entra data?

Yes, with limits. Claude Code connects without an app registration and can make Entra changes after confirmation. Claude on claude.ai, desktop and mobile needs your own app registration and can only read, because it does not support elicitation yet. Intune is read-only in every client.

### Can Microsoft MCP Server for IT Admins change Intune settings?

No. As of 2026-12-29, Microsoft documents read-only access to Intune, without the Intune reporting APIs. The write tools apply to Entra objects such as users and groups, and the user confirms each change.

### Why do I get AADSTS50011 or AADSTS7000218?

`AADSTS50011` means the redirect URI the client sends is not on your app registration. `AADSTS7000218` means Entra expected a client secret or assertion that the client did not send. For clients in the table, the documented cause is a redirect URI under Web, so move it to Mobile and desktop applications. Copilot Studio and Microsoft Foundry keep their Web registration, so check their credentials instead.

### How do I see what the server did in my tenant?

Turn on Microsoft Graph activity logs for the tenant. Then filter the log by the application ID `e8c77dc2-69b3-43f4-bc51-3213c9d915b4`, which all server requests use. The logs need a Microsoft Entra ID P1 or P2 license and an Azure destination such as a Log Analytics workspace.

## Related guides and sources

- Comparison of the three options: `/blog/microsoft-mcp-server-for-it-admins-vs-lokka-vs-openadminos`
- Short comparison page: `/compare/microsoft-mcp-server-for-it-admins`
- Read access and write access: `/blog/give-ai-agent-read-only-tenant-access-keep-write-separate`
- Installers: `/download`
- OpenAdminOS consent and sign-in errors: `https://docs.openadminos.com/troubleshooting/consent-errors`

Sources checked on 2026-12-29:

- Microsoft MCP Server for IT Admins, get started: `https://learn.microsoft.com/en-us/graph/mcp-server/get-started`
- Microsoft MCP Server for IT Admins, overview: `https://learn.microsoft.com/en-us/graph/mcp-server/overview`
- Microsoft Graph activity logs: `https://learn.microsoft.com/en-us/graph/microsoft-graph-activity-logs-overview`
- Assign users and groups to an application: `https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/assign-user-or-group-access-portal`
- Microsoft Graph error responses: `https://learn.microsoft.com/en-us/graph/errors`
- Sign-in log license requirement: `https://learn.microsoft.com/en-us/graph/api/resources/signin`
- List users: `https://learn.microsoft.com/en-us/graph/api/user-list`
- List group members: `https://learn.microsoft.com/en-us/graph/api/group-list-members`
- List Conditional Access policies: `https://learn.microsoft.com/en-us/graph/api/conditionalaccessroot-list-policies`
- List sign-ins: `https://learn.microsoft.com/en-us/graph/api/signin-list`
- List directory audits: `https://learn.microsoft.com/en-us/graph/api/directoryaudit-list`
- List role assignments: `https://learn.microsoft.com/en-us/graph/api/rbacapplication-list-roleassignments`
- List applications: `https://learn.microsoft.com/en-us/graph/api/application-list`
- List devices: `https://learn.microsoft.com/en-us/graph/api/device-list`
- List managed devices: `https://learn.microsoft.com/en-us/graph/api/intune-devices-manageddevice-list`
- List device compliance policies: `https://learn.microsoft.com/en-us/graph/api/intune-deviceconfig-devicecompliancepolicy-list`
- List subscribed SKUs: `https://learn.microsoft.com/en-us/graph/api/subscribedsku-list`
- OpenAdminOS repository: `https://github.com/OpenAdminOS/OpenAdminOS`

The guide is based on Microsoft's documentation. We did not test every client. OpenAdminOS is an independent project and is not made or endorsed by Microsoft.
