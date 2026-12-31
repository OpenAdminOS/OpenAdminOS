import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { RunGraphApi, RunRecord } from "@openadminos/agent-sdk";
import { RunDeliveryService, type RunDeliveryHost, type RunDeliveryPersistedState } from "./run-delivery.js";
import type { RunDeliveryQueueItem, RunDeliveryResult } from "./run-delivery-format.js";
import { stageRunDeliveries } from "./run-delivery-intent.js";
import { createTestAppStateStore } from "../tests/app-state-store-fixture.js";

it("scheduled Graph access fails with recovery instructions without opening Microsoft sign-in", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-scheduled-auth-"));
  const filePath = join(dir, "state.json");
  await writeFile(filePath, JSON.stringify({ activeProviderId: "ollama", installedAgents: [], runs: [],
    activeTenantId: "tenant-1", tenants: [{ id: "tenant-1", displayName: "Test", username: "test@example.com", homeAccountId: "test", addedAt: new Date().toISOString() }] }));
  let browserCalls = 0;
  const store = createTestAppStateStore({ filePath, userDataPath: dir, statsApiUrl: "",
    tokenStore: { read: async () => "", write: async () => undefined },
    openBrowser: async () => { browserCalls += 1; },
  });
  // Force a missing cached account without contacting Microsoft.
  Object.defineProperty(store, "msalClientForTenant", { value: () => ({
    getTokenCache: () => ({ getAllAccounts: async () => [] }),
  }) });
  try {
    const internal = store as unknown as { buildGraph(tenant: string, scopes: string[], execution: {
      signal: AbortSignal; allowInteractive: boolean; onAuthRequired(): Promise<void>;
    }): Promise<{ createGraph(log: () => void): RunGraphApi }> };
    const selection = await internal.buildGraph("tenant-1", ["Policy.Read.All"], {
      signal: new AbortController().signal, allowInteractive: false,
      onAuthRequired: async () => { throw new Error("Interactive flow must not start"); },
    });
    await assert.rejects(selection.createGraph(() => undefined).request({ method: "GET", path: "/identity/conditionalAccess/policies" }), /Scheduled run needs Microsoft sign-in/);
    assert.equal(browserCalls, 0);
  } finally { store.close(); await rm(dir, { recursive: true, force: true }); }
});

// Use the same stored binding and send guard as the queue. Inspect the
// individual result before the drain consumes it to decide whether to retry.
async function stagedDelivery(fixture: { read(): Promise<unknown>; write?(state: RunDeliveryPersistedState): Promise<void> }, record: unknown) {
  const run = record as RunRecord;
  let state = await fixture.read() as RunDeliveryPersistedState;
  state.runs = [run];
  stageRunDeliveries(state, run);
  const service = new RunDeliveryService({
    ...fixture,
    read: async () => state,
    write: async (next: RunDeliveryPersistedState) => { state = next; await fixture.write?.(state); },
    appendRunStep: async (runId: string, input: Parameters<RunDeliveryHost["appendRunStep"]>[1]) => {
      const current = state.runs.find(entry => entry.id === runId)!;
      const id = `step_delivery_${current.steps.length}`;
      current.steps.push({ ...input, runId, id, startedAt: new Date().toISOString() });
      return id;
    },
    serialize: async <T>(task: () => Promise<T>) => task(),
    notify: () => undefined,
  } as unknown as RunDeliveryHost);
  return (connectorId: "teams" | "outlook") => {
    const item = state.runDeliveryQueue?.find(row => row.connectorId === connectorId);
    assert.ok(item?.binding);
    return (service as unknown as {
      processRunDeliveryItem(attempt: { item: RunDeliveryQueueItem }): Promise<RunDeliveryResult>;
    }).processRunDeliveryItem({ item: { ...item, attempts: 1 } });
  };
}

it("scheduled Teams and Outlook deliveries never open an unattended sign-in", async () => {
  let browserCalls = 0;
  const run = { id: "scheduled", agentSlug: "test", status: "completed", trigger: "schedule",
    queuedAt: new Date().toISOString(), summary: "Test completed", logs: [], steps: [], tenantId: "tenant-1" } as const;
  const settings = { enabled: true, includeScheduledRuns: true, notifyOnSuccess: true };
  const host = {
    read: async () => ({ installedAgents: [{ id: "test", slug: "test", name: "Test", delivery: {
      teams: { ...settings, useDefaultTarget: true }, outlook: { ...settings, useDefaultRecipients: true },
    } }], tenants: [{ id: "tenant-1", displayName: "Test", homeAccountId: "test", username: "test@example.com" }],
    connectors: { teams: { config: { defaultTeamId: "team", defaultChannelId: "channel" } },
      outlook: { config: { defaultRecipients: "test@example.com" } } }, runs: [],
    }),
    msalClientForTenant: () => ({ getTokenCache: () => ({ getAllAccounts: async () => [] }) }),
    openBrowser: async () => { browserCalls += 1; },
    connectorSecretsFor: () => ({ get: async () => undefined }),
    finishRunStep: async () => undefined, appendRunLog: async () => undefined,
  };
  const deliver = await stagedDelivery(host, run);
  assert.match((await deliver("teams")).error ?? "", /Scheduled notification needs Microsoft sign-in/);
  assert.match((await deliver("outlook")).error ?? "", /Scheduled notification needs Microsoft sign-in/);
  assert.equal(browserCalls, 0);
});

it("Teams and Outlook deliveries sign in with the tenant's own app registration", async () => {
  const run = { id: "scheduled", agentSlug: "test", status: "completed", trigger: "schedule",
    queuedAt: new Date().toISOString(), summary: "Test completed", logs: [], steps: [], tenantId: "tenant-byo" } as const;
  const settings = { enabled: true, includeScheduledRuns: true, notifyOnSuccess: true };
  const byoRegistration = { kind: "custom", clientId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    authority: "https://login.microsoftonline.com/contoso.onmicrosoft.com" } as const;
  const resolvedFor: Array<{ tenantId: string; clientId?: string }> = [];
  const accountLookups: string[] = [];
  const authorities: Array<string | undefined> = [];
  const host = {
    read: async () => ({ installedAgents: [{ id: "test", slug: "test", name: "Test", delivery: {
      teams: { ...settings, useDefaultTarget: true }, outlook: { ...settings, useDefaultRecipients: true },
    } }], tenants: [
      { id: "tenant-default", displayName: "Default", homeAccountId: "default-home", username: "admin@default.example" },
      { id: "tenant-byo", displayName: "Contoso", homeAccountId: "byo-home", username: "admin@contoso.example",
        appRegistration: byoRegistration },
    ],
    activeTenantId: "tenant-default",
    connectors: { teams: { config: { defaultTeamId: "team", defaultChannelId: "channel" } },
      outlook: { config: { defaultRecipients: "test@example.com" } } }, runs: [],
    }),
    msalClientForTenant: (tenant: { id: string; homeAccountId: string; appRegistration?: { clientId: string } }) => {
      resolvedFor.push({ tenantId: tenant.id, ...(tenant.appRegistration ? { clientId: tenant.appRegistration.clientId } : {}) });
      const clientId = tenant.appRegistration?.clientId ?? "default";
      return {
        getTokenCache: () => ({ getAllAccounts: async () => {
          accountLookups.push(`${clientId}:${tenant.homeAccountId}`);
          return [{ homeAccountId: tenant.homeAccountId, tenantId: tenant.id, username: "admin@contoso.example" }];
        } }),
        acquireTokenSilent: async (request: { scopes: string[]; authority?: string }) => {
          authorities.push(request.authority);
          return {
            accessToken: `token-${clientId}`,
            scopes: request.scopes,
            expiresOn: new Date(Date.now() + 3_600_000),
            account: { homeAccountId: "byo-home", tenantId: "tenant-byo", username: "admin@contoso.example" },
            tenantId: "tenant-byo",
          };
        },
      };
    },
    openBrowser: async () => undefined,
    connectorSecretsFor: () => ({ get: async () => undefined }),
    finishRunStep: async () => undefined, appendRunLog: async () => undefined,
  };
  const deliver = await stagedDelivery(host, run);
  const graphCalls: Array<{ url: string; authorization: string | null }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    graphCalls.push({ url, authorization: new Headers(init?.headers).get("authorization") });
    if (url.endsWith("/sendMail")) return new Response(null, { status: 202 });
    return new Response(JSON.stringify({ id: "message-1", webUrl: "https://teams.example/message-1" }), {
      status: 201,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  let teamsResult: { error?: string };
  let outlookResult: { error?: string };
  try {
    teamsResult = await deliver("teams");
    outlookResult = await deliver("outlook");
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(teamsResult.error, undefined);
  assert.equal(outlookResult.error, undefined);
  assert.ok(graphCalls.some((call) => call.url.endsWith("/teams/team/channels/channel/messages")));
  assert.ok(graphCalls.some((call) => call.url.endsWith("/me/sendMail")));
  assert.ok(graphCalls.every((call) => call.authorization === `Bearer token-${byoRegistration.clientId}`));
  assert.deepEqual(resolvedFor, [
    { tenantId: "tenant-byo", clientId: byoRegistration.clientId },
    { tenantId: "tenant-byo", clientId: byoRegistration.clientId },
  ]);
  assert.ok(accountLookups.length > 0);
  assert.ok(accountLookups.every((entry) => entry === `${byoRegistration.clientId}:byo-home`));
  // The registration's host, with the stored directory.
  assert.ok(authorities.length > 0);
  assert.ok(authorities.every((authority) => authority === "https://login.microsoftonline.com/tenant-byo"));
});

it("the delivery host resolves the MSAL client that connected the tenant", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-delivery-client-"));
  const filePath = join(dir, "state.json");
  const byoRegistration = { kind: "custom", clientId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    authority: "https://login.microsoftonline.com/contoso.onmicrosoft.com" } as const;
  await writeFile(filePath, JSON.stringify({ activeProviderId: "ollama", installedAgents: [], runs: [],
    activeTenantId: "tenant-byo", tenants: [{ id: "tenant-byo", displayName: "Contoso", username: "admin@contoso.example",
      homeAccountId: "byo-home", addedAt: new Date().toISOString(), appRegistration: byoRegistration }] }));
  const storesFor: string[] = [];
  const store = createTestAppStateStore({ filePath, userDataPath: dir, statsApiUrl: "",
    tokenStore: { read: async () => "", write: async () => undefined },
    tokenStoreFor: (clientId) => {
      storesFor.push(clientId);
      return { read: async () => "", write: async () => undefined };
    },
  });
  try {
    const internal = store as unknown as {
      runDeliveryService: { host: { msalClientForTenant(tenant: unknown): { getTokenCache(): unknown } } };
      msalClientFor(registration: unknown): { getTokenCache(): unknown };
    };
    const tenant = (await store.getAppState()).tenants[0]!;
    // The tenant's client is wrapped by the token choke point; its token
    // cache is the one of the client that connected the tenant.
    const deliveryClient = internal.runDeliveryService.host.msalClientForTenant(tenant);
    assert.equal(deliveryClient.getTokenCache(), internal.msalClientFor(byoRegistration).getTokenCache());
    assert.notEqual(deliveryClient.getTokenCache(), internal.msalClientFor(undefined).getTokenCache());
    assert.deepEqual(storesFor, [byoRegistration.clientId]);
  } finally { store.close(); await rm(dir, { recursive: true, force: true }); }
});

it("Chat and cache Graph access never widens consent beyond the tenant's granted scopes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-granted-auth-"));
  const filePath = join(dir, "state.json");
  await writeFile(filePath, JSON.stringify({ activeProviderId: "ollama", installedAgents: [], runs: [],
    activeTenantId: "tenant-1", tenants: [{ id: "tenant-1", displayName: "Test", username: "test@example.com", homeAccountId: "test", addedAt: new Date().toISOString(),
      grantedScopes: ["User.Read.All", "GroupMember.Read.All", "Directory.Read.All", "Organization.Read.All"] }] }));
  let browserCalls = 0;
  const store = createTestAppStateStore({ filePath, userDataPath: dir, statsApiUrl: "",
    tokenStore: { read: async () => "", write: async () => undefined },
    openBrowser: async () => { browserCalls += 1; },
  });
  Object.defineProperty(store, "msalClientForTenant", { value: () => ({
    getTokenCache: () => ({ getAllAccounts: async () => [] }),
  }) });
  try {
    const internal = store as unknown as { buildGraph(tenant: string, scopes: string[]): Promise<{ createGraph(log: () => void): RunGraphApi }> };
    const selection = await internal.buildGraph("tenant-1", ["Policy.Read.All"]);
    await assert.rejects(
      selection.createGraph(() => undefined).request({ method: "GET", path: "/identity/conditionalAccess/policies" }),
      /This needs Entra Conditional Access and policies, which is not granted for Test\. Add it in Connections\./,
    );
    assert.equal(browserCalls, 0);
  } finally { store.close(); await rm(dir, { recursive: true, force: true }); }
});

for (const [label, account] of [
  ["a different account", { homeAccountId: "other.fabrikam-tenant-id", tenantId: "fabrikam-tenant-id", username: "it@fabrikam.example" }],
  ["the same account in another directory", { homeAccountId: "home.contoso-tenant-id", tenantId: "fabrikam-tenant-id", username: "admin@contoso.example" }],
] as const) {
  it(`Teams and Outlook deliveries reject ${label} before any Graph request`, async () => {
    const run = { id: "manual", agentSlug: "test", status: "completed", trigger: "manual",
      queuedAt: new Date().toISOString(), summary: "Test completed", logs: [], steps: [], tenantId: "contoso-tenant-id" } as const;
    const settings = { enabled: true, notifyOnSuccess: true };
    const tenant = { id: "contoso-tenant-id", displayName: "Contoso", homeAccountId: "home.contoso-tenant-id",
      username: "admin@contoso.example", grantedScopes: ["graph:User.Read"] };
    const writes: RunDeliveryPersistedState[] = [];
    const signIns: Array<{ loginHint?: string; authority?: string }> = [];
    const host = {
      read: async () => ({ installedAgents: [{ id: "test", slug: "test", name: "Test", delivery: {
        teams: { ...settings, useDefaultTarget: true }, outlook: { ...settings, useDefaultRecipients: true },
      } }], tenants: [tenant], activeTenantId: tenant.id,
      connectors: { teams: { config: { defaultTeamId: "team", defaultChannelId: "channel" } },
        outlook: { config: { defaultRecipients: "test@example.com" } } }, runs: [],
      }),
      write: async (state: RunDeliveryPersistedState) => { writes.push(structuredClone(state)); },
      // No cached profile for this directory, so every token comes from
      // the interactive fallback, which returns the wrong account.
      msalClientForTenant: () => ({
        getTokenCache: () => ({ getAllAccounts: async () => [] }),
        acquireTokenInteractive: async (request: { loginHint?: string; authority?: string }) => {
          signIns.push({ ...(request.loginHint ? { loginHint: request.loginHint } : {}),
            ...(request.authority ? { authority: request.authority } : {}) });
          return { accessToken: "wrong-token", scopes: ["ChannelMessage.Send", "Mail.Send"], account, tenantId: account.tenantId };
        },
      }),
      openBrowser: async () => undefined,
      connectorSecretsFor: () => ({ get: async () => undefined }),
      finishRunStep: async () => undefined, appendRunLog: async () => undefined,
    };
    const { runs: _runs, ...original } = structuredClone(await host.read());
    const deliver = await stagedDelivery(host, run);
    const graphCalls: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      graphCalls.push(String(input));
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    let teams: { error?: string; retryable?: boolean };
    let outlook: { error?: string; retryable?: boolean };
    try {
      teams = await deliver("teams");
      outlook = await deliver("outlook");
    } finally {
      globalThis.fetch = originalFetch;
    }
    // The connector's generic token error must not hide the account copy,
    // and an automatic retry would only open the same sign-in again.
    assert.match(teams.error ?? "", /^Signed in as .+ Sign in as admin@contoso\.example( to that directory)? and try again\.$/);
    assert.match(outlook.error ?? "", /^Signed in as .+ Sign in as admin@contoso\.example( to that directory)? and try again\.$/);
    assert.equal(teams.retryable, false);
    assert.equal(outlook.retryable, false);
    assert.ok(signIns.length >= 2);
    assert.ok(signIns.every((entry) => entry.loginHint === "admin@contoso.example"
      && entry.authority === "https://login.microsoftonline.com/contoso-tenant-id"));
    assert.deepEqual(graphCalls, []);
    // Both failures must close their own queue entries. No write can change
    // the connected tenant, its grants or the configured destinations.
    assert.deepEqual(writes.map(state => state.runDeliveryQueue?.map(item => item.connectorId) ?? []), [["outlook"], []]);
    for (const [index, { runs, runDeliveryQueue: _queue, ...configuration }] of writes.entries()) {
      assert.deepEqual(configuration, original);
      assert.equal(runs[0].steps.length, index + 1);
      assert.ok(runs[0].steps.every(step => step.status === "failed" && step.finishedAt && step.detail?.includes("Signed in as")));
    }
  });
}
