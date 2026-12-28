import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";

import { DEFAULT_GRAPH_READ_SCOPE_NAMES, providerCatalog, type IntuneChatMessage, type RunLlmApi, type TenantRecord } from "@openadminos/agent-sdk";
import { createTestAppStateStore } from "../../tests/app-state-store-fixture.js";
import { chatAuthority } from "./attempts.js";
import { IntelligenceSqliteStore } from "./sqlite-store.js";

const now = "2026-12-01T10:00:00.000Z";
const tenant = (id: string): TenantRecord => ({
  id, displayName: "Shared name", username: "test@example.invalid", homeAccountId: "home-" + id,
  connectionId: "connection-" + id, addedAt: now,
});
const message = (id: string, conversationId: string): IntuneChatMessage => ({
  id, conversationId, role: "user", status: "completed", createdAt: now, content: "Investigate the example",
});

it("adds the journal to an old profile twice and interrupts exactly once, skipping tenants being cleaned up", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-chat-upgrade-"));
  const file = join(dir, "openadminos.db");
  try {
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE chat_conversations (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, tenant_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      INSERT INTO chat_conversations VALUES ('old','No tenant',NULL,'2026-01-01','2026-01-02');`);
    old.close();
    const store = new IntelligenceSqliteStore(file);
    const legacy = store.getConversation("old")!;
    assert.equal(legacy.tenantId, undefined);
    const multi = store.createConversation({ id: "batch", title: "Batch", tenantId: null, scopeKind: "multi-tenant", now });
    assert.throws(() => store.beginChatAttempt("multi", multi, message("m", multi.id), "test", false), /changed/);
    const closing = store.createConversation({ id: "closed", title: "Review", tenantId: "a", now });
    store.beginChatAttempt("unscoped", legacy, message("global", "old"), "digest", false);
    store.beginChatAttempt("one", closing, message("user", closing.id), "digest", false);
    assert.throws(() => store.beginChatAttempt("two", closing, message("dupe", closing.id), "digest", false), /already running/);
    const fresh = { id: "new", title: "New", createdAt: now, updatedAt: now, tenantId: "a" };
    assert.throws(() => store.beginChatAttempt("one", fresh, message("other", fresh.id), "digest", true), /UNIQUE/);
    assert.equal(store.getConversation("new"), undefined);
    assert.equal(store.listMessages("closed").length, 1);
    store.close();
    const restored = new IntelligenceSqliteStore(file);
    assert.equal(restored.interruptChatAttempts(undefined, id => id !== "a"), 1);
    assert.equal(restored.interruptChatAttempts(undefined, id => id !== "a"), 0);
    assert.equal(restored.getConversation("old")?.tenantId, undefined);
    assert.equal(restored.getConversation("batch")?.scopeKind, "multi-tenant");
    assert.equal(restored.listMessages("old")[1]?.status, "failed");
    assert.match(restored.listMessages("old")[1]!.content, /interrupted/);
    assert.equal(restored.listMessages("closed").length, 1);
    restored.purgeTenant("a");
    restored.close();
    const previous = new DatabaseSync(file);
    assert.equal(previous.prepare("SELECT COUNT(*) AS n FROM chat_attempts").get()?.n, 1);
    assert.equal(previous.prepare("SELECT state FROM chat_attempts").get()?.state, "interrupted");
    assert.equal(previous.prepare("SELECT title FROM chat_conversations WHERE id = 'old'").get()?.title, "No tenant");
    assert.deepEqual(previous.prepare("PRAGMA foreign_key_check").all(), []);
    previous.close();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it("rolls a terminal write back on failure, protects the active turn and cascades chat deletion", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-chat-db-"));
  const file = join(dir, "openadminos.db");
  const store = new IntelligenceSqliteStore(file);
  const db = new DatabaseSync(file);
  try {
    const chat = store.createConversation({ id: "chat", title: "Question", tenantId: "a", now });
    store.beginChatAttempt("one", chat, message("user", chat.id), "scope", false);
    const answer = { ...message("final", chat.id), role: "assistant" as const };
    db.exec("CREATE TRIGGER fail_finish BEFORE UPDATE ON chat_attempts BEGIN SELECT RAISE(FAIL,'disk failure'); END;");
    assert.throws(() => store.finishChatAttempt("one", answer), /disk failure/);
    assert.equal(store.listMessages(chat.id).length, 1);
    db.exec("DROP TRIGGER fail_finish;");
    store.finishChatAttempt("one", answer);
    assert.equal(store.listMessages(chat.id).length, 2);
    assert.equal(db.prepare("SELECT revision FROM chat_attempts").get()?.revision, 2);
    assert.throws(() => store.finishChatAttempt("one", { ...answer, id: "late" }), /has ended/);
    assert.equal(store.listMessages(chat.id).length, 2);
    store.deleteConversation(chat.id);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM chat_attempts").get()?.n, 0);
  } finally {
    db.close();
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("binds the account, connection, registration, model and destination exactly", () => {
  const state = { activeTenantId: "a", activeProviderId: "ollama" as const, tenants: [tenant("a")], installedAgents: [] };
  const expected = chatAuthority(state, "ollama", "local");
  for (const change of [{ homeAccountId: "other" }, { connectionId: "other" },
    { appRegistration: { kind: "openadminos" as const, clientId: "another" } }]) {
    const changed = { ...state, tenants: [{ ...tenant("a"), ...change }] };
    assert.equal(expected.current(changed, "local"), false);
    assert.notEqual(expected.fingerprint, chatAuthority(changed, "ollama", "local").fingerprint);
  }
  for (const intuneLicensed of [true, false]) {
    assert.equal(expected.current({ ...state, tenants: [{ ...tenant("a"), intuneLicensed }] }, "local"), true);
  }
  assert.equal(expected.current({ ...state, activeModelByProviderId: { ollama: "another" } }, "local"), false);
  assert.equal(expected.current({ ...state, activeProviderId: "openai" }, "local"), false);
  assert.equal(expected.current(state, "different"), false);
});

it("accepts additive grants without widening an admitted turn and distinguishes legacy defaults from no grants", () => {
  const profile = (grantedScopes?: string[]) => ({ activeTenantId: "a", activeProviderId: "ollama" as const,
    tenants: [{ ...tenant("a"), grantedScopes }], installedAgents: [] });
  const admitted = chatAuthority(profile(["User.Read"]), "ollama", "local");
  const expanded = profile(["Directory.Read.All", "https://graph.microsoft.com/User.Read"]);
  assert.equal(admitted.current(expanded, "local"), true);
  assert.deepEqual(admitted.grantedScopes, ["graph:User.Read"]);
  assert.notEqual(admitted.fingerprint, chatAuthority(expanded, "ollama", "local").fingerprint);
  assert.equal(admitted.current(profile(["Directory.Read.All"]), "local"), false);
  const legacy = chatAuthority(profile(), "ollama", "local");
  assert.equal(legacy.current(profile([...DEFAULT_GRAPH_READ_SCOPE_NAMES].reverse()), "local"), true);
  assert.equal(legacy.current(profile([]), "local"), false);
  assert.deepEqual(chatAuthority(profile([]), "ollama", "local").grantedScopes, []);
});

function gate() {
  let open!: () => void;
  const wait = new Promise<void>(resolve => { open = resolve; });
  return { wait, open };
}

it("finishes an active answer when adding people access discovers the Intune license", async t => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-chat-licenses-"));
  const filePath = join(dir, "state.json");
  const account = tenant("a");
  await writeFile(filePath, JSON.stringify({
    activeProviderId: "ollama", activeModelByProviderId: { ollama: "fixture" }, installedAgents: [],
    runs: [], tenants: [{ ...account, grantedScopes: DEFAULT_GRAPH_READ_SCOPE_NAMES.filter(name => name !== "Organization.Read.All") }],
    activeTenantId: account.id,
  }));
  const ready = gate();
  const finish = gate();
  const store = createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "",
    tokenStore: { read: async () => "", write: async () => undefined },
    interactiveSignIn: async ({ scopes }) => ({
      account: { ...account, tenantId: account.id }, scopes: [...(scopes ?? [])], accessToken: "fixture",
    } as never),
    providerListFactory: () => providerCatalog.map(p => p.id === "ollama"
      ? { ...p, status: "connected", models: ["fixture"], defaultModel: "fixture" } : p),
    llmFactory: () => ({
      available: true, defaultModel: "fixture",
      async complete() { return assert.fail("Unexpected completion"); },
      async *stream(options) {
        yield { delta: "Part", accumulated: "Part", done: false, model: "fixture" };
        ready.open();
        await finish.wait;
        options.signal?.throwIfAborted();
        yield { delta: " done", accumulated: "Part done", done: true, model: "fixture" };
      },
    }),
  });
  Object.defineProperty(store, "msalClientForTenant", { value: () => ({
    getTokenCache: () => ({ getAllAccounts: async () => [], getAccountByHomeId: async () => null }),
  }) });
  let probes = 0;
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request) => {
    if (!String(url).endsWith("/subscribedSkus")) return Response.json({ value: [] });
    probes++;
    return Response.json({ value: [{ skuPartNumber: "SPE_E5", capabilityStatus: "Enabled",
      servicePlans: [{ servicePlanName: "INTUNE_A", provisioningStatus: "Success" }] }] });
  });
  try {
    assert.equal((await store.getAppState()).tenants[0]?.intuneLicensed, undefined);
    await store.setChatInvestigationMode("always-deterministic");
    const answer = store.startWindowChat(1, "license", {
      content: "How do I configure Autopilot?", refreshIfStale: false,
    }, () => {}, () => {});
    await Promise.race([ready.wait, answer.then(() => assert.fail("The answer ended before the probe."))]);
    const updated = await store.addTenantAccess(account.id, ["entra.people"]);
    finish.open();
    const result = await answer;
    assert.equal(probes, 1);
    assert.equal(updated.tenants[0]?.intuneLicensed, true);
    assert.equal(result.assistantMessage.status, "completed");
    assert.equal((await store.getIntuneChatMessages(result.conversation.id)).at(-1)?.content, "Part done");
  } finally {
    finish.open();
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("keeps the first reservation's grants through async discovery, then uses new access on the next investigation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-chat-consent-"));
  const filePath = join(dir, "state.json");
  const save = (grantedScopes: string[]) => writeFile(filePath, JSON.stringify({
    activeProviderId: "ollama", activeModelByProviderId: { ollama: "fixture" }, installedAgents: [],
    runs: [], tenants: [{ ...tenant("a"), grantedScopes }], activeTenantId: "a",
  }));
  const original = ["User.Read"];
  const expanded = [...original, ...DEFAULT_GRAPH_READ_SCOPE_NAMES];
  await save(original);
  const reads: string[] = [];
  const store = createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "",
    tokenStore: { read: async () => "", write: async () => undefined },
    providerListFactory: () => providerCatalog.map(provider => provider.id === "ollama"
      ? { ...provider, status: "connected", models: ["fixture"], defaultModel: "fixture" } : provider),
    graphFactory: () => ({
      listManagedDevices: async () => assert.fail("Unexpected inventory refresh"),
      retireManagedDevice: async () => assert.fail("Unexpected mutation"),
      request: async ({ method, path }) => {
        reads.push(method + " " + path);
        // A token from the first Graph request can carry additional grants.
        await save([...expanded, "Directory.Read.All"]);
        return { value: [] };
      },
    }),
    llmFactory: () => assert.fail("Investigation must not use a model."),
  });
  const ask = (id: string) => store.startWindowChat(3, id, {
    content: 'Investigate sign-in failures for group "Finance" over the last 7 days',
  }, () => {}, () => {});
  try {
    await store.getAppState();
    // The host last observed "original", but the async profile read will see "expanded".
    await save(expanded);
    const first = await ask("before");
    assert.match(first.assistantMessage.content, /Missing access.*AuditLog.Read.All/);
    assert.deepEqual(reads, []);
    const next = await ask("after");
    assert.equal(next.assistantMessage.status, "completed");
    assert.match(next.assistantMessage.content, /one exact group/);
    assert.deepEqual(reads, ["GET /groups"]);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("runs independent main-owned answers, restores live state and stops only the selected turn", { timeout: 15_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-chat-host-attempts-"));
  const filePath = join(dir, "state.json");
  await writeFile(filePath, JSON.stringify({
    activeProviderId: "ollama", activeModelByProviderId: { ollama: "fixture" }, installedAgents: [],
    runs: [], tenants: [tenant("a"), tenant("b")], activeTenantId: "a",
  }));
  const ready = Array.from({ length: 5 }, gate);
  const gates = Array.from({ length: 5 }, gate);
  const signals: Array<AbortSignal | undefined> = [];
  let calls = 0;
  const llm: RunLlmApi = {
    available: true, defaultModel: "fixture",
    async complete() { throw new Error("Unexpected completion."); },
    async *stream(options) {
      const index = calls++;
      signals.push(options.signal);
      yield { accumulated: "Only in " + index, delta: "Only in " + index, done: false, model: "fixture" };
      ready[index]!.open();
      await gates[index]!.wait;
      options.signal?.throwIfAborted();
      yield { accumulated: "Only in " + index + " complete", delta: " complete", done: true, model: "fixture" };
    },
  };
  const store = createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "",
    tokenStore: { read: async () => "", write: async () => undefined },
    providerListFactory: () => providerCatalog.map(provider => provider.id === "ollama"
      ? { ...provider, status: "connected", models: ["fixture"], defaultModel: "fixture" } : provider),
    graphFactory: () => { throw new Error("Documentation only."); },
    llmFactory: () => llm,
  });
  const changes: number[] = [];
  const start = (id: string, conversationId?: string) =>
    store.startWindowChat(3, id, { content: "How do I configure Autopilot " + id + "?", conversationId, refreshIfStale: false },
      () => undefined, revision => changes.push(revision));
  try {
    await store.getAppState();
    await store.setChatInvestigationMode("always-deterministic");
    const a = start("alpha");
    await ready[0]!.wait;
    const alpha = store.chatAttempts.snapshot(3).attempts[0]!;
    assert.equal(alpha.streamId, "alpha");
    await assert.rejects(start("duplicate", alpha.conversationId), /already running/);
    const b = start("beta");
    await ready[1]!.wait;
    const reload = store.chatAttempts.snapshot(3);
    assert.deepEqual(reload.attempts.map(row => row.streamId), ["alpha", "beta"]);
    await assert.rejects(start("overflow"), /Two answers are already running/);
    assert.equal(calls, 2);
    assert.notEqual(reload.attempts[0]!.conversationId, reload.attempts[1]!.conversationId);
    assert.equal(store.chatAttempts.snapshot(4).attempts.length, 0);
    assert.throws(() => store.chatAttempts.cancel(4, "alpha"), /no longer active/);
    assert.throws(() => store.chatAttempts.cancel(3, ""), /no longer active/);
    store.chatAttempts.cancel(3, "alpha");
    gates[0]!.open();
    assert.equal((await a).assistantMessage.status, "cancelled");
    assert.deepEqual(store.chatAttempts.snapshot(3).attempts.map(row => row.streamId), ["beta"]);
    gates[1]!.open();
    const result = await b;
    assert.equal(result.assistantMessage.status, "completed");
    assert.match(result.assistantMessage.content, /Only in 1 complete/);
    assert.equal((await store.getIntuneChatMessages(alpha.conversationId)).length, 2);
    assert.equal((await store.getIntuneChatMessages(result.conversation.id)).length, 2);
    assert.equal(store.chatAttempts.snapshot(3).attempts.length, 0);
    assert.ok(changes.every((value, i) => value > (changes[i - 1] ?? 0)));

    const pending = start("third");
    await ready[2]!.wait;
    const third = store.chatAttempts.snapshot(3).attempts[0]!;
    await store.setActiveTenant("b");
    assert.equal(store.chatAttempts.snapshot(3).attempts.length, 0);
    gates[2]!.open();
    await assert.rejects(pending, /organization, connection or model changed/);
    await assert.rejects(store.getIntuneChatMessages(third.conversationId), /different tenant/);
    await store.setActiveTenant("a");
    assert.match((await store.getIntuneChatMessages(third.conversationId))[1]!.content, /interrupted/);

    const deleted = start("erase");
    await ready[3]!.wait;
    const erase = store.chatAttempts.snapshot(3).attempts[0]!;
    await store.deleteIntuneChatConversation(erase.conversationId);
    gates[3]!.open();
    await assert.rejects(deleted);
    assert.deepEqual(await store.getIntuneChatMessages(erase.conversationId), []);
    const lostGrant = start("revoke");
    await ready[4]!.wait;
    const profile = JSON.parse(await readFile(filePath, "utf8"));
    const grants = async (scopes: string[]) => {
      profile.tenants.find((row: TenantRecord) => row.id === "a").grantedScopes = scopes;
      await writeFile(filePath, JSON.stringify(profile));
      await store.getAppState();
    };
    const expanded = [...DEFAULT_GRAPH_READ_SCOPE_NAMES, "Directory.Read.All"];
    await grants(expanded);
    assert.equal(signals[4]?.aborted, false);
    assert.equal(store.chatAttempts.snapshot(3).attempts[0]?.streamId, "revoke");
    await grants(expanded.filter(name => name !== "GroupMember.Read.All"));
    assert.equal(signals[4]?.aborted, true);
    await grants(expanded);
    assert.equal(store.chatAttempts.snapshot(3).attempts.length, 0);
    gates[4]!.open();
    await assert.rejects(lostGrant, /organization, connection or model changed/);
    assert.equal(calls, 5);
  } finally {
    for (const pending of gates) pending.open();
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
