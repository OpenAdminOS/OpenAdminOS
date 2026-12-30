---
title: "Local MCP gateway"
description: "Pair an AI client with one tenant, check read access, review proposed changes and revoke access."
---

# Local MCP gateway

The Model Context Protocol (MCP) gateway lets a client on this computer read one [connected tenant](../getting-started/connect-tenant.md) and propose changes. The gateway starts off. Once paired, a client can read data without waiting for your approval on each request.

Check where the client sends tool results before pairing. The gateway listens only on this computer, but the client may use a hosted model. OpenAdminOS applies the bound organization's [hosted redaction settings](../trust/redaction.md) to text results. Each client has its own pseudonyms.

## Pair a client

1. Open **Settings → Gateway**. Check **Bound tenant**, choose an unused port if needed and turn on **Enable gateway**. Switching organizations in Chat leaves the gateway bound to the tenant you chose.
2. Check for **Running** and copy the **Loopback URL**.
3. Under **Connected clients**, enter a distinct **Client name** and choose **Pair client**. Copy the token now. OpenAdminOS shows it once and keeps only its hash.
4. In the client's MCP settings, use **Streamable HTTP**, the copied URL and the token as a Bearer credential. Keep the token out of prompts and shared configuration files.
5. Refresh the client's tool list. Ask it to call `list_cached_resources` to check row counts, freshness and errors. An empty cache can mean the tenant data needs a [refresh](cache-and-nova.md#prepare-your-tenant-cache).

![Running gateway bound to Contoso with a loopback address and the Pair client button](/screenshots/gateway.webp "Check the bound tenant before pairing. Copy the address shown on your own computer.")

Use `query_cache` for saved rows, `query_drift` for recorded changes and `graph_get` for permitted live Microsoft Graph reads.

## Review a proposal

The client can submit up to 50 actions with `propose_write_plan`. OpenAdminOS checks the endpoints against its Graph catalog. Only a person in the desktop app can apply a proposal.

Open [Runs](runs.md) in the bound organization. Under **Needs review**, find **External proposal from** followed by the client name and choose **Review**. Check the real target values and every action. Choose **Reject plan** or follow the [typed confirmation](../trust/write-confirmation.md) to apply the changes.

A client can check its own proposals with `get_proposal_status`. An identical pending plan returns the existing run. Each client can have five proposals waiting. After rejection, the same client must wait 15 minutes to resubmit that plan.

## Revoke access

In **Connected clients**, choose **Revoke → Revoke client**. If the token was lost, pair again and update the client's settings. **Disable gateway → Disable gateway now** revokes every client. Disconnecting the bound tenant also revokes all clients.

## Desktop access

**Device control** is off for each gateway client. Live portal and desktop control through the gateway are unavailable pending platform verification. Turning on that switch does not unlock them.

For read-only window access on Windows or macOS 14 and later, open **Settings → Gateway → Desktop MCP client setup**. Choose **Add to Cursor** or **Add to Visual Studio Code** and review the installation in that client.

This standalone preset starts the bundled helper directly. It can list windows, read accessibility snapshots and find elements. It has no tenant API access and requires no gateway token. The client controls where results go. On macOS, check the client's own permissions. To remove the preset, delete `oaos-desktop` in the client's MCP settings.
