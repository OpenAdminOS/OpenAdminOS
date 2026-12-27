import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { organizationIdForTenant } from "@openadminos/agent-sdk";

import type { AppStateStore } from "./state.js";
import { createTestAppStateStore } from "../tests/app-state-store-fixture.js";

const tenant = {
  id: "tenant-1",
  displayName: "Example organization",
  username: "admin@example.invalid",
  homeAccountId: "test-account",
  addedAt: "2026-12-14T08:00:00Z",
};
const otherTenant = { ...tenant, id: "tenant-2", homeAccountId: "other-test-account" };
const organizationId = organizationIdForTenant(tenant.id);

test("first run checkpoints survive a restart and clear on dismissal, completion or disconnect", async () => {
  const directory = await mkdtemp(join(tmpdir(), "openadminos-first-run-"));
  const filePath = join(directory, "state.json");
  const seed = { installedAgents: [], tenants: [], runs: [], automaticNetworkRequestsEnabled: false };
  let store: AppStateStore | undefined;
  const open = () => {
    store?.close();
    store = createTestAppStateStore({
      filePath,
      userDataPath: directory,
      statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => undefined },
      providerListFactory: () => [],
    });
    return store;
  };
  try {
    await writeFile(filePath, JSON.stringify({ ...seed, firstRunScan: "pending" }));
    const deferred = await open().saveFirstRunCheckpoint({ step: "model" });
    assert.deepEqual(deferred.firstRunCheckpoint, { step: "model" });
    assert.equal(deferred.firstRunScanPending, undefined);
    const reopened = open();
    assert.deepEqual((await reopened.getAppState()).firstRunCheckpoint, { step: "model" });
    await assert.rejects(reopened.saveFirstRunCheckpoint({ step: "result", organizationId, agentId: "compliance-overview" }), /invalid/);
    for (const invalidId of [undefined, "", " \t", "a".repeat(129)]) {
      await assert.rejects(reopened.saveFirstRunCheckpoint({ step: "agent", organizationId: invalidId }), /invalid/);
    }
    await reopened.saveFirstRunCheckpoint(null);
    assert.equal((await open().getAppState()).firstRunCheckpoint, undefined);

    const run = { id: "run-1", agentSlug: "compliance-overview", tenantId: tenant.id, status: "completed", queuedAt: new Date().toISOString(), steps: [], logs: [] };
    await writeFile(filePath, JSON.stringify({ ...seed, tenants: [tenant, otherTenant], activeTenantId: tenant.id, runs: [run] }));
    const current = open();
    const completed = await current.saveFirstRunCheckpoint({ step: "result", organizationId, agentId: run.agentSlug, runId: run.id });
    assert.equal(completed.firstRunCheckpoint, undefined);
    assert.equal(JSON.parse(await readFile(filePath, "utf8")).firstRunCheckpoint, undefined);

    const review = { step: "review", organizationId, agentId: run.agentSlug };
    assert.deepEqual((await current.saveFirstRunCheckpoint(review)).firstRunCheckpoint, review);
    assert.deepEqual((await current.setActiveTenant(otherTenant.id)).firstRunCheckpoint, review);
    const disconnected = await current.disconnectTenant(tenant.id);
    assert.equal(disconnected.activeTenantId, otherTenant.id);
    assert.equal(disconnected.firstRunCheckpoint, undefined);
    assert.equal(JSON.parse(await readFile(filePath, "utf8")).firstRunCheckpoint, undefined);
  } finally {
    store?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
