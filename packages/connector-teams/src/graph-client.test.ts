import assert from "node:assert/strict";
import test from "node:test";

import { createTeamsGraphClient } from "./graph-client.js";

function tenant() {
  return {
    tenantId: "tenant-1",
    username: "admin@example.com",
    async acquireTokenForScopes(scopes: string[]) {
      assert.ok(scopes.every((scope) => scope.startsWith("https://graph.microsoft.com/")));
      return "token-1";
    },
  };
}

test("Teams Graph client uses the required beta endpoint", async () => {
  const urls: string[] = [];
  const client = createTeamsGraphClient({
    tenant: tenant(),
    fetchImpl: (async (url) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ value: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch,
  });
  await client.fetch({
    method: "GET",
    path: "/me/joinedTeams",
    scopes: ["Team.ReadBasic.All"],
    capabilityId: "list-teams",
  });
  assert.deepEqual(urls, ["https://graph.microsoft.com/beta/me/joinedTeams"]);
});

test("Teams Graph client does not retry message POST after a 5xx response", async () => {
  let calls = 0;
  const client = createTeamsGraphClient({
    tenant: tenant(),
    maxRetries: 5,
    fetchImpl: (async () => {
      calls += 1;
      return new Response("failed", { status: 503 });
    }) as typeof fetch,
  });
  await assert.rejects(
    () => client.fetch({
      method: "POST",
      path: "/chats/chat-1/messages",
      scopes: ["ChatMessage.Send"],
      capabilityId: "post-chat-message",
      body: { body: { content: "hello" } },
    }),
    /HTTP 503/,
  );
  assert.equal(calls, 1);
});

test("Teams marks only explicit connect timeouts as retryable when sending", async () => {
  for (const code of ["UND_ERR_CONNECT_TIMEOUT", "ETIMEDOUT"]) {
    const client = createTeamsGraphClient({
      tenant: tenant(),
      fetchImpl: async (_url, init) => {
        assert.equal(init?.redirect, "error");
        throw new TypeError("fetch failed", { cause: { code } });
      },
    });
    await assert.rejects(client.fetch({
      method: "POST", path: "/chats/chat-1/messages", scopes: ["ChatMessage.Send"],
      capabilityId: "post-chat-message", body: { body: { content: "hello" } },
    }), {
      recovery: code === "UND_ERR_CONNECT_TIMEOUT" ? "retry" : "fatal",
      message: code === "UND_ERR_CONNECT_TIMEOUT" ? /could not connect \(.*\)\.$/ : /before resending/,
    });
  }
});

test("Teams keeps safe read retries and honors explicit throttling for sends", async () => {
  for (const method of ["GET", "POST"] as const) {
    let calls = 0;
    const client = createTeamsGraphClient({
      tenant: tenant(),
      fetchImpl: async () => {
        if (++calls === 1) {
          return new Response(null, {
            status: method === "GET" ? 503 : 429,
            headers: { "retry-after": "0" },
          });
        }
        return Response.json({ id: "result" });
      },
    });
    const result = await client.fetch({
      method,
      path: method === "GET" ? "/me/joinedTeams" : "/chats/chat-1/messages",
      scopes: [method === "GET" ? "Team.ReadBasic.All" : "ChatMessage.Send"],
      capabilityId: method === "GET" ? "list-teams" : "post-chat-message",
    });
    assert.equal(calls, 2);
    assert.deepEqual(result, { id: "result" });
  }
});
