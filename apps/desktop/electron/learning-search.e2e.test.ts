import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { providerCatalog, type LlmOptions } from "@openadminos/agent-sdk";
import { createTestAppStateStore } from "../tests/app-state-store-fixture.js";
import { IntelligenceSqliteStore } from "./intune-chat/sqlite-store.js";
import { hashTenantId } from "./state-helpers.js";

test("search and instruction review stay in the active organization and only the retained instruction reaches the agent", async t => {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-review-"));
  const filePath = join(dir, "state.json");
  const now = "2026-06-01T10:00:00.000Z";
  const slug = "team-script-draft";
  const agent = { id: slug, slug, name: "Team PowerShell draft", mode: "read", description: "Test", category: "devices",
    tier: "agent", requiresEntraTier: "free", version: "1.0.1", services: [], scopes: [],
    author: { name: "OpenAdminOS" }, installedAt: now };
  const tenants = ["first", "second"].map(id => ({
    id, displayName: id, username: id + "@example.test", homeAccountId: "account-" + id, addedAt: now,
  }));
  await writeFile(filePath, JSON.stringify({
    activeTenantId: "first", tenants, activeProviderId: "lm-studio", installedAgents: [agent], runs: [],
    providerChosenByUser: true, automaticNetworkRequestsEnabled: false,
  }));
  const db = new IntelligenceSqliteStore(join(dir, "openadminos.db"));
  try {
    for (const { id } of tenants) {
      db.createConversation({ id, title: "Device review", tenantId: id, now });
      db.insertMessage({ id: id + "-turn", conversationId: id, role: "user", status: "completed", createdAt: now,
        content: "Where is LAPTOP-051? Contact " + id + "@example.test." });
      for (const key of ["one", "two"]) {
        db.createSelfTrainingSuggestion({ id: id + "-" + key, tenantId: id, agentSlug: slug, status: "pending",
          text: "Instruction " + id + "-" + key, reason: "Preference", source: "chat", createdAt: now });
      }
    }
  } finally { db.close(); }
  const sent: LlmOptions[] = [];
  const model = "fixture";
  let checkWindow = async () => 128;
  const store = createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "", appVersion: "0.8.1",
    tokenStore: { read: async () => "", write: async () => {} },
    providerListFactory: () => providerCatalog.filter(p => p.id === "lm-studio")
      .map(p => ({ ...p, status: "connected" as const, models: [model], defaultModel: model })),
    graphFactory: () => ({
      async listManagedDevices() { assert.fail("Unexpected service read"); },
      async request() { assert.fail("Unexpected service request"); },
      async retireManagedDevice() { assert.fail("Unexpected service write"); },
    }),
    llmFactory: () => ({
      available: true, defaultModel: model, contextWindow: () => checkWindow(),
      async complete(options) { sent.push(options); return { text: "Report.", model }; },
      async *stream(options) { sent.push(options); yield { delta: "Report.", accumulated: "Report.", done: true, model }; },
    }),
  });
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  const result = await store.searchIntuneChatConversations("LAPTOP-051");
  assert.deepEqual(result.map(c => c.searchMatch?.messageId), ["first-turn"]);
  assert.doesNotMatch(result[0]!.searchMatch!.excerpt, /first@example/);
  await store.setActiveTenant("second");
  await assert.rejects(store.getIntuneChatMessages(result[0]!.id), /organization|tenant/i);
  assert.deepEqual((await store.searchIntuneChatConversations("LAPTOP-051")).map(c => c.searchMatch?.messageId), ["second-turn"]);
  assert.equal((await store.getIntuneChatMessages("second"))[0]?.id, "second-turn");
  await store.setSelfTrainingEnabled(true);
  await assert.rejects(store.approveSelfTrainingSuggestion("first-one"), /active organization/);
  await assert.rejects(store.resetSelfTrainingSuggestions({ tenantId: "first", agentSlug: slug }), /organization/);
  await Promise.all(["second-one", "second-two"].map(id => store.approveSelfTrainingSuggestion(id)));
  const approved = await store.listSelfTrainingSuggestions();
  assert.equal(approved.length, 2);
  assert.ok(approved.every(s => s.status === "accepted" && s.lastIncludedAt === undefined));
  const runAgent = async () => {
    const started = await store.startRun(slug, { tenantId: "second" }, { activeOrganizationOnly: true });
    for (let i = 0; i < 200; i++) {
      const run = await store.getRun(started.id);
      if (run?.status === "failed" || run?.status === "completed") return run;
      await delay(25);
    }
    assert.fail("The test run did not finish.");
  };
  // The model's window is too small. Fit estimates do not count as use.
  assert.equal((await runAgent()).status, "failed");
  assert.ok((await store.listSelfTrainingSuggestions()).every(s => !s.lastIncludedAt));
  // Withdraw while the fit check is in progress, after the overlay was prepared.
  checkWindow = async () => {
    await store.resetSelfTrainingSuggestions({ tenantId: "second", agentSlug: slug, suggestionId: "second-one" });
    return 65_536;
  };
  const stale = await runAgent();
  assert.equal(stale.status, "failed");
  assert.match(stale.error ?? stale.summary ?? "", /instructions changed/i);
  assert.ok((await store.listSelfTrainingSuggestions()).every(s => !s.lastIncludedAt));
  const yaml = await readFile(join(dir, "agent-learning", "tenants", hashTenantId("second"), "agents", slug, "self-training.yaml"), "utf8");
  assert.doesNotMatch(yaml, /second-one/);
  assert.match(yaml, /second-two/);
  assert.equal(sent.length, 0);
  checkWindow = async () => 65_536;
  assert.equal((await runAgent()).status, "completed");
  assert.equal(sent.length, 1);
  assert.match(sent[0]!.system!, /Instruction second-two/);
  assert.doesNotMatch(JSON.stringify(sent), /second-one|Instruction first-|LAPTOP-051/);
  assert.ok((await store.listSelfTrainingSuggestions("accepted"))[0]?.lastIncludedAt);
  assert.equal((await store.listSelfTrainingSuggestions("reset"))[0]?.lastIncludedAt, undefined);
});
