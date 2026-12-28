import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";

import type { RunRecord, TenantRecord } from "@openadminos/agent-sdk";
import { incidentScope } from "../src/shared/incidents.js";
import { createTestAppStateStore } from "../tests/app-state-store-fixture.js";

const then = "2024-01-01T10:00:00.000Z";
const tenant: TenantRecord = {
  id: "11111111-1111-1111-1111-111111111111", username: "admin@example.invalid", displayName: "Example",
  addedAt: then, homeAccountId: "home-1", connectionId: "connection-1",
  appRegistration: { kind: "custom", clientId: "3c1f6f7e-0a0b-4c5d-9e8f-123456789abc" },
};
// Same account, names and client in a different organization.
const other = { ...tenant, id: "22222222-2222-2222-2222-222222222222" };
const scope = incidentScope(tenant);
const slug = "find-inactive-devices";

function run(id: string, owner = tenant, changes: Partial<RunRecord> = {}): RunRecord {
  return {
    id, tenantId: owner.id, agentSlug: slug, status: "completed", queuedAt: then, finishedAt: then, steps: [], logs: [],
    briefSource: {
      mode: "read", homeAccountId: owner.homeAccountId, connectionId: owner.connectionId,
      clientId: owner.appRegistration?.clientId,
    },
    ...changes,
  };
}

async function profile(t: TestContext, runs: RunRecord[]) {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-incident-notes-"));
  const filePath = join(dir, "state.json");
  const userDataPath = dir;
  const seed = async (active: TenantRecord, history: RunRecord[]) => writeFile(filePath, JSON.stringify({
    activeProviderId: "ollama", activeTenantId: active.id, tenants: [active, other], runs: history, installedAgents: [],
    retrievalAutoInstall: false, automaticNetworkRequestsEnabled: false,
  }));
  const open = () => createTestAppStateStore({
    filePath, userDataPath, statsApiUrl: "", tokenStore: { read: async () => "", write: async () => {} },
    graphFactory: () => assert.fail("Notes should not open Graph."),
    llmFactory: () => assert.fail("Notes should not open a model."),
  });
  await seed(tenant, runs);
  let store = open();
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  return {
    get store() { return store; },
    filePath,
    // Preserve the actual SQLite database across restarts and simulated reconnects.
    async reopen(active?: TenantRecord, history = runs) {
      store.close();
      if (active) await seed(active, history);
      store = open();
    },
    rows() {
      const db = new DatabaseSync(join(dir, "openadminos.db"), { readOnly: true });
      try { return db.prepare("SELECT tenant_id FROM incident_notes ORDER BY tenant_id").all().map(row => row.tenant_id); }
      finally { db.close(); }
    },
  };
}

test("persists local resolutions by source run and workflow, without putting notes in app snapshots", async t => {
  const h = await profile(t, [run("first"), run("second"), run("changed", tenant, {
    agentSlug: "stale-guest-cleanup", confirmedAt: then,
    briefSource: { ...run("first").briefSource!, mode: "write" },
    result: { successCount: 1, failureCount: 1 }, summary: "Everything is fixed.",
  })]);
  const privateText = "Check the enrollment profile before replacing the device.";
  const [original] = await h.store.saveIncidentNote(scope, "first", " " + privateText + " ");
  assert.equal(original!.note, privateText);
  await h.store.saveIncidentNote(scope, "second", "A different resolution.");
  const notes = await h.store.saveIncidentNote(scope, "changed", "The operator considers this resolved.");
  assert.deepEqual(notes.filter(n => n.agentSlug === slug).map(n => n.runId).sort(), ["first", "second"]);
  assert.match(notes.find(n => n.runId === "changed")!.outcome, /Partially applied.*1 completed.*1 failed/);
  await h.reopen();
  assert.deepEqual(await h.store.listIncidentNotes(scope), notes);
  const state = await h.store.getAppState();
  assert.deepEqual(state.incidentSubjects?.sort(), [slug, slug, "stale-guest-cleanup"]);
  for (const payload of [JSON.stringify(state), await readFile(h.filePath, "utf8")]) {
    for (const note of notes) {
      assert.ok(!payload.includes(note.note));
      assert.ok(!payload.includes(note.revision));
    }
  }
});

test("rejects stale edits and deletes, including an old revision after deletion and recreation", async t => {
  const { store } = await profile(t, [run("one")]);
  for (const invalid of [" ", "x".repeat(2001), "a\0b"]) {
    await assert.rejects(store.saveIncidentNote(scope, "one", invalid), /2,000 characters/);
  }
  const [first] = await store.saveIncidentNote(scope, "one", "Original");
  await assert.rejects(store.saveIncidentNote(scope, "one", "Overwrite"), /changed/);
  const edits = await Promise.allSettled(["New A", "New B"].map(text => store.saveIncidentNote(scope, "one", text, first!.revision)));
  assert.equal(edits.filter(result => result.status === "fulfilled").length, 1);
  assert.match(String(edits.find(result => result.status === "rejected")!.reason), /changed/);
  const [current] = await store.listIncidentNotes(scope);
  assert.notEqual(current!.revision, first!.revision);
  await assert.rejects(store.saveIncidentNote(scope, "one", null, first!.revision), /changed/);
  assert.deepEqual(await store.saveIncidentNote(scope, "one", null, current!.revision), []);
  const [replacement] = await store.saveIncidentNote(scope, "one", "Replacement");
  await assert.rejects(store.saveIncidentNote(scope, "one", null, current!.revision), /changed/);
  assert.deepEqual(await store.listIncidentNotes(scope), [replacement]);
});

test("refuses other owners, dry runs, live work, stale IDs, and imported sandbox results", async t => {
  const ineligible = [
    run("pending", tenant, { status: "awaiting-confirmation" }), run("dry", tenant, { dryRun: true }),
    run("team", tenant, { office: { missionId: "task", step: 0, personaId: "member" } }),
    run("unknown", tenant, { briefSource: undefined }), run("foreign", other),
    run("old-account", { ...tenant, homeAccountId: "someone-else" }),
    run("old-client", { ...tenant, appRegistration: undefined }), run("old-connection", { ...tenant, connectionId: "old" }),
  ];
  const { store } = await profile(t, ineligible);
  const [imported] = await store.importSandboxRuns([run("imported", tenant, {
    executedOn: {
      kind: "sandbox", sandboxId: "remote", name: "Remote", organizationId: "org-" + tenant.id,
      pairingKeyFingerprint: "A".repeat(52), model: "fixture",
    },
  })]);
  assert.equal(imported?.id, "imported");
  for (const id of ["missing", "imported", ...ineligible.map(r => r.id)]) {
    await assert.rejects(store.saveIncidentNote(scope, id, "Must not save"), /finished run/);
  }
  assert.deepEqual(await store.listIncidentNotes(scope), []);
});

test("disconnect purges every local owner for that tenant and leaves the other tenant intact", async t => {
  const h = await profile(t, [run("first"), run("second", other)]);
  const [note] = await h.store.saveIncidentNote(scope, "first", "First account");
  for (const owner of [
    { ...tenant, homeAccountId: "home-2" },
    { ...tenant, appRegistration: { kind: "custom" as const, clientId: "3c1f6f7e-0a0b-4c5d-9e8f-123456789abd" } },
  ]) {
    await h.reopen(owner, [run("first", owner), run("second", other)]);
    const here = incidentScope(owner);
    await assert.rejects(h.store.listIncidentNotes(scope), /organization or account changed/);
    await assert.rejects(h.store.saveIncidentNote(scope, "first", null, note!.revision), /organization or account changed/);
    assert.deepEqual(await h.store.listIncidentNotes(here), []);
    assert.deepEqual((await h.store.getAppState()).incidentSubjects, []);
    await assert.rejects(h.store.saveIncidentNote(here, "first", null, note!.revision), /changed/);
    await h.store.saveIncidentNote(here, "first", "Another owner");
  }
  await h.reopen(tenant);
  assert.deepEqual(await h.store.listIncidentNotes(scope), [note]);
  await h.store.setActiveTenant(other.id);
  await assert.rejects(h.store.listIncidentNotes(scope), /organization or account changed/);
  assert.deepEqual(await h.store.listIncidentNotes(incidentScope(other)), []);
  const saved = await h.store.saveIncidentNote(incidentScope(other), "second", "Other organization");
  assert.deepEqual(h.rows(), [tenant.id, tenant.id, tenant.id, other.id]);
  await h.store.disconnectTenant(tenant.id);
  assert.deepEqual(h.rows(), [other.id]);
  assert.deepEqual(await h.store.listIncidentNotes(incidentScope(other)), saved);
});

test("reconnection preserves owner history, invalidates the old scope and permits only erasure of old notes", async t => {
  const h = await profile(t, [run("old")]);
  const [saved] = await h.store.saveIncidentNote(scope, "old", "Old connection");
  const fresh = { ...tenant, connectionId: "new" };
  const here = incidentScope(fresh);
  await h.reopen(fresh, [run("old"), run("new", fresh)]);
  await assert.rejects(h.store.listIncidentNotes(scope), /organization or account changed/);
  await assert.rejects(h.store.saveIncidentNote(scope, "old", null, saved!.revision), /organization or account changed/);
  assert.deepEqual(await h.store.listIncidentNotes(here), [saved]);
  await assert.rejects(h.store.saveIncidentNote(here, "old", "Stale edit", saved!.revision), /finished run/);
  assert.deepEqual(await h.store.saveIncidentNote(here, "old", null, saved!.revision), []);
  assert.equal((await h.store.saveIncidentNote(here, "new", saved!.note))[0]?.runId, "new");
});

test("pruning a source run preserves the note and its deletion path without permitting edits or rebinding", async t => {
  const h = await profile(t, [run("recent", tenant, { finishedAt: new Date().toISOString() }), run("old")]);
  const [note] = await h.store.saveIncidentNote(scope, "old", "Archived incident");
  await h.store.setRunHistoryRetentionSettings({ neverPrune: false, keepLastRuns: 1, keepDays: 30 });
  await h.store.pruneRunHistoryNow();
  assert.equal(await h.store.getRun("old"), undefined);
  assert.deepEqual(await h.store.listIncidentNotes(scope), [note]);
  await assert.rejects(h.store.saveIncidentNote(scope, "old", "Rewrite", note!.revision), /finished run/);
  await h.reopen(tenant, [run("old", tenant, { agentSlug: "unrelated" })]);
  await assert.rejects(h.store.saveIncidentNote(scope, "old", "Rewrite", note!.revision), /changed/);
  assert.deepEqual(await h.store.saveIncidentNote(scope, "old", null, note!.revision), []);
  await h.reopen();
  assert.deepEqual(await h.store.listIncidentNotes(scope), []);
  assert.deepEqual(h.rows(), []);
});
