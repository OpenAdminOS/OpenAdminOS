import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { IntelligenceSqliteStore } from "./sqlite-store.js";

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "oa-result-chat-"));
  const path = join(dir, "test.db");
  const store = new IntelligenceSqliteStore(path);
  const raw = new DatabaseSync(path);
  t.after(() => {
    raw.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { store, path, raw };
}

test("reopens the same report chat after restart without fabricating a launch or an answer", t => {
  const { store, path, raw } = fixture(t);
  const chat = store.getOrCreateResultChat("a", "audit", "MFA gap audit");
  assert.equal(chat.scopeKind, "single-tenant");
  assert.equal(chat.tenantId, "a");
  assert.deepEqual(store.listMessages(chat.id), []);
  assert.deepEqual(store.listToolCalls(chat.id), []);
  assert.equal(raw.prepare("SELECT count(*) AS n FROM chat_run_requests").get()?.n, 0);
  const updated = store.renameConversation(chat.id, "Review administrators", new Date().toISOString());
  const reopened = new IntelligenceSqliteStore(path);
  try {
    assert.deepEqual(reopened.getOrCreateResultChat("a", "audit", "Original title"), updated);
    assert.equal(reopened.isResultChat("a", "audit", chat.id), true);
    assert.equal(reopened.isResultChat("b", "audit", chat.id), false);
    assert.equal(reopened.isResultChat("a", "other", chat.id), false);
    assert.equal(reopened.listConversations("a").length, 1);
    assert.equal(raw.prepare("SELECT name FROM schema_migrations WHERE id = 7").get()?.name, "chat-result-conversations");
  } finally { reopened.close(); }
});

test("deleting a conversation, purging an organization and clearing history remove only their report bindings", t => {
  const { store, raw } = fixture(t);
  const a = store.getOrCreateResultChat("a", "report", "First");
  const b = store.getOrCreateResultChat("b", "report", "Second");
  assert.notEqual(a.id, b.id);
  assert.equal(store.isResultChat("a", "report", b.id), false);
  store.deleteConversation(a.id);
  const next = store.getOrCreateResultChat("a", "report", "Fresh");
  assert.notEqual(a.id, next.id);
  assert.equal(store.isResultChat("a", "report", a.id), false);
  store.purgeTenant("a");
  assert.equal(store.getConversation(next.id), undefined);
  assert.equal(store.isResultChat("a", "report", next.id), false);
  assert.equal(store.isResultChat("b", "report", b.id), true);
  store.clearChatHistory();
  assert.equal(raw.prepare("SELECT count(*) AS n FROM chat_result_conversations").get()?.n, 0);
  assert.notEqual(store.getOrCreateResultChat("b", "report", "Fresh").id, b.id);
});

test("rejects cross-organization and multi-tenant mappings, including malformed scope data", t => {
  const { store, raw } = fixture(t);
  const chat = store.getOrCreateResultChat("a", "report", "Test");
  for (const [tenant, kind, scope, job] of [
    ["b", "single-tenant", null, null],
    ["a", "multi-tenant", null, null],
    ["a", "single-tenant", null, "job"],
    ["a", "single-tenant", "invalid", null],
    ["a", null, null, null],
  ] as const) {
    raw.prepare("UPDATE chat_conversations SET tenant_id = ?, scope_kind = ?, scope_json = ?, multi_tenant_job_id = ? WHERE id = ?")
      .run(tenant, kind, scope, job, chat.id);
    assert.equal(store.isResultChat("a", "report", chat.id), false);
    assert.throws(() => store.getOrCreateResultChat("a", "report", "Test"), /no longer matches/);
  }
});

test("guards disconnected tenants and rolls back a failed binding without leaving an empty conversation", t => {
  const { store, raw } = fixture(t);
  store.setTenantWriteGuard(() => { throw Error("Disconnecting"); });
  assert.throws(() => store.getOrCreateResultChat("a", "report", "Test"), /Disconnecting/);
  store.setTenantWriteGuard(undefined);
  assert.throws(() => store.getOrCreateResultChat("", "report", "Test"), /organization/);
  assert.throws(() => store.getOrCreateResultChat("a", "", "Test"), /organization/);
  raw.exec("CREATE TRIGGER reject_binding BEFORE INSERT ON chat_result_conversations BEGIN SELECT RAISE(ABORT, 'Denied'); END");
  assert.throws(() => store.getOrCreateResultChat("a", "report", "Test"), /Denied/);
  assert.deepEqual(store.listConversations("a"), []);
});
