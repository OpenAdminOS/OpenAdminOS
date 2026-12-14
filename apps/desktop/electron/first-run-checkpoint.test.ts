import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { AppStateStore } from "./state.js";

test("first run checkpoints survive a restart and clear on dismissal or completion", async () => {
  const directory = await mkdtemp(join(tmpdir(), "openadminos-first-run-"));
  const filePath = join(directory, "state.json");
  const seed = { installedAgents: [], tenants: [], runs: [], automaticNetworkRequestsEnabled: false };
  let store: AppStateStore | undefined;
  const open = () => {
    store?.close();
    store = new AppStateStore({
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
    await assert.rejects(reopened.saveFirstRunCheckpoint({ step: "result", agentId: "compliance-overview" }), /invalid/);
    await reopened.saveFirstRunCheckpoint(null);
    assert.equal((await open().getAppState()).firstRunCheckpoint, undefined);

    const run = { id: "run-1", agentSlug: "compliance-overview", status: "completed", queuedAt: new Date().toISOString(), steps: [], logs: [] };
    await writeFile(filePath, JSON.stringify({ ...seed, runs: [run] }));
    const completed = await open().saveFirstRunCheckpoint({ step: "result", agentId: run.agentSlug, runId: run.id });
    assert.equal(completed.firstRunCheckpoint, undefined);
    assert.equal(JSON.parse(await readFile(filePath, "utf8")).firstRunCheckpoint, undefined);
  } finally {
    store?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
