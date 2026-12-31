import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { createTestAppStateStore } from "../../tests/app-state-store-fixture.js";
import { GraphAccessDeniedError, type RunGraphApi } from "@openadminos/agent-sdk";

it("preloads all pages and preserves the complete snapshot after a paging failure or cancellation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "oaos-preload-"));
  const filePath = join(dir, "state.json");
  await writeFile(
    filePath,
    JSON.stringify({
      activeProviderId: "ollama",
      tenants: [
        {
          id: "tenant-1",
          displayName: "Test",
          homeAccountId: "test",
          username: "test@example.invalid",
          addedAt: new Date().toISOString(),
        },
      ],
      activeTenantId: "tenant-1",
      installedAgents: [],
      runs: [],
    }),
  );
  let mode = "success",
    requests = 0;
  const graph = {
    request: async (input: {
      query?: Record<string, string>;
      signal?: AbortSignal;
    }) => {
      requests++;
      const page = Number(input.query?.$skiptoken || 0);
      if (mode === "failure" && page === 1)
        throw new GraphAccessDeniedError({});
      if (mode === "cancel") {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 10000);
          input.signal?.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              reject(new Error("Cancelled"));
            },
            { once: true },
          );
        });
      }
      return {
        value: Array.from({ length: 100 }, (_, i) => ({
          id: String(page * 100 + i),
          operatingSystem: "Windows",
          osVersion: "test",
          isEncrypted: true,
        })),
        ...(page < 11
          ? {
              "@odata.nextLink": `https://graph.microsoft.com/beta/deviceManagement/managedDevices?$skiptoken=${page + 1}`,
            }
          : {}),
      };
    },
  } as unknown as RunGraphApi;
  const store = createTestAppStateStore({
    filePath,
    userDataPath: dir,
    statsApiUrl: "",
    tokenStore: { read: async () => "", write: async () => {} },
    graphFactory: () => graph,
  });
  async function waitForDone() {
    for (let i = 0; i < 500; i++) {
      const status = await store.getGraphCacheStatus("tenant-1");
      if (status.preload?.status !== "running") return status;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("Preload timeout");
  }
  try {
    await store.startGraphCachePreload({
      resources: ["managedDevices"],
      tenantId: "tenant-1",
    });
    let status = await waitForDone();
    assert.equal(status.preload?.status, "complete");
    let cached = status.resources.find((r) => r.resource === "managedDevices")!;
    assert.equal(cached.rows, 1200);
    assert.equal(cached.pageLimitReached, false);
    const refreshedAt = cached.refreshedAt;
    mode = "failure";
    await store.startGraphCachePreload({
      resources: ["managedDevices"],
      tenantId: "tenant-1",
    });
    status = await waitForDone();
    assert.equal(status.preload?.status, "incomplete");
    cached = status.resources.find((r) => r.resource === "managedDevices")!;
    assert.equal(cached.rows, 1200);
    assert.equal(cached.refreshedAt, refreshedAt);
    assert.match(cached.lastError!, /cannot determine the cause/);
    assert.doesNotMatch(cached.lastError!, /reconnect/i);
    mode = "cancel";
    const before = requests;
    await store.startGraphCachePreload({
      resources: ["managedDevices"],
      tenantId: "tenant-1",
    });
    while (requests === before) await new Promise((r) => setTimeout(r, 5));
    await store.cancelGraphCachePreload("tenant-1");
    status = await waitForDone();
    assert.equal(status.preload?.status, "cancelled");
    assert.equal(
      status.resources.find((r) => r.resource === "managedDevices")!.rows,
      1200,
    );
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it('preloads incidents within their 50-row endpoint limit and follows the next page', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'incidents-preload-'));
  const filePath = join(dir, 'state.json');
  await writeFile(filePath, JSON.stringify({ activeTenantId: 'tenant-1', activeProviderId: 'ollama', tenants: [{ id: 'tenant-1', displayName: 'Test', homeAccountId: 'test', username: 'test@example.invalid', addedAt: new Date().toISOString() }], installedAgents: [], runs: [] }));
  const requests: string[] = [];
  const store = createTestAppStateStore({ filePath, userDataPath: dir, statsApiUrl: '', tokenStore: { read: async () => '', write: async () => {} }, graphFactory: () => ({
    request: async (input: { path: string; query?: Record<string, string> }) => {
      assert.equal(input.path, '/security/incidents');
      if (Number(input.query?.$top) > 50) throw Error("The limit of '50' for Top query has been exceeded.");
      requests.push(input.query?.$skiptoken ?? 'first');
      return input.query?.$skiptoken ? { value: [{ id: 'incident-last' }] } : {
        value: Array.from({ length: 50 }, (_, i) => ({ id: `incident-${i}` })),
        '@odata.nextLink': 'https://graph.microsoft.com/beta/security/incidents?$top=50&$skiptoken=next',
      };
    },
  } as unknown as RunGraphApi) });
  try {
    await store.startGraphCachePreload({ tenantId: 'tenant-1', resources: ['securityIncidents'] });
    for (let i = 0; i < 500; i++) {
      const status = await store.getGraphCacheStatus('tenant-1');
      if (status.preload?.status !== 'running') {
        assert.equal(status.preload?.status, 'complete');
        const incidents = status.resources.find(r => r.resource === 'securityIncidents')!;
        assert.equal(incidents.rows, 51);
        assert.equal(incidents.pageLimitReached, false);
        assert.equal(incidents.lastError, undefined);
        assert.deepEqual(requests, ['first', 'next']);
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail('Incident preload did not complete');
  } finally { store.close(); await rm(dir, { recursive: true, force: true }); }
});

it("skips cache resources outside the tenant granted set", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ungranted-preload-"));
  const filePath = join(dir, "state.json");
  await writeFile(
    filePath,
    JSON.stringify({
      activeTenantId: "tenant-1",
      activeProviderId: "ollama",
      tenants: [
        {
          id: "tenant-1",
          displayName: "Directory only",
          homeAccountId: "test",
          username: "test@example.invalid",
          addedAt: new Date().toISOString(),
          grantedScopes: [
            "User.Read.All",
            "GroupMember.Read.All",
            "Directory.Read.All",
            "Organization.Read.All",
          ],
        },
      ],
      installedAgents: [],
      runs: [],
    }),
  );
  const graphPaths: string[] = [];
  const store = createTestAppStateStore({
    filePath,
    userDataPath: dir,
    statsApiUrl: "",
    tokenStore: { read: async () => "", write: async () => {} },
    graphFactory: () => ({
      request: async (input: { path?: string }) => {
        graphPaths.push(input.path ?? "unknown");
        return { value: [] };
      },
    } as unknown as RunGraphApi),
  });
  try {
    await store.startGraphCachePreload({
      tenantId: "tenant-1",
      resources: ["managedDevices"],
    });
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const status = await store.getGraphCacheStatus("tenant-1");
      if (status.preload?.status !== "running") {
        assert.equal(
          graphPaths.includes("/deviceManagement/managedDevices"),
          false,
        );
        // The resource is reported as skipped with the service to add,
        // and a skip does not make the preload incomplete.
        assert.equal(status.preload?.total, 1);
        assert.equal(status.preload?.status, "complete");
        assert.equal(status.preload?.results[0]?.skipped, "not-connected");
        assert.equal(status.preload?.results[0]?.error, undefined);
        const managedDevices = status.resources.find(
          (resource) => resource.resource === "managedDevices",
        );
        assert.deepEqual(managedDevices?.notGrantedService, {
          serviceId: "intune",
          service: "Intune",
          partId: "intune.devices",
          part: "Intune devices and configuration",
          serviceMissing: false,
        });
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail("Ungrant preload did not finish");
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("refresh reports resources of an unconnected service as skipped, not failed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "unconnected-refresh-"));
  const filePath = join(dir, "state.json");
  await writeFile(
    filePath,
    JSON.stringify({
      activeTenantId: "tenant-1",
      activeProviderId: "ollama",
      tenants: [
        {
          id: "tenant-1",
          displayName: "Intune only",
          homeAccountId: "test",
          username: "test@example.invalid",
          addedAt: new Date().toISOString(),
          grantedScopes: [
            "graph:User.Read.All",
            "graph:GroupMember.Read.All",
            "graph:Organization.Read.All",
            "graph:DeviceManagementManagedDevices.Read.All",
            "graph:DeviceManagementConfiguration.Read.All",
            "graph:DeviceManagementServiceConfig.Read.All",
            "graph:DeviceManagementScripts.Read.All",
            "graph:DeviceManagementRBAC.Read.All",
            "graph:Device.Read.All",
          ],
        },
      ],
      installedAgents: [],
      runs: [],
    }),
  );
  const graphPaths: string[] = [];
  const store = createTestAppStateStore({
    filePath,
    userDataPath: dir,
    statsApiUrl: "",
    tokenStore: { read: async () => "", write: async () => {} },
    graphFactory: () => ({
      request: async (input: { path?: string }) => {
        graphPaths.push(input.path ?? "unknown");
        return { value: [] };
      },
    } as unknown as RunGraphApi),
  });
  try {
    const result = await store.refreshGraphCache({
      tenantId: "tenant-1",
      resources: ["securityAlerts", "managedDevices"],
    });
    assert.deepEqual(
      result.resources.map((entry) => [entry.resource, entry.ok, entry.skipped]),
      [
        ["securityAlerts", false, "not-connected"],
        ["managedDevices", true, undefined],
      ],
    );
    const alerts = result.resources[0]!;
    assert.equal(alerts.error, undefined);
    assert.equal(alerts.notGrantedService?.service, "Defender");
    assert.equal(alerts.notGrantedService?.serviceMissing, true);
    assert.deepEqual(graphPaths, ["/deviceManagement/managedDevices"]);
    // A skip is not stored as a refresh error on the resource.
    const status = await store.getGraphCacheStatus("tenant-1");
    const cached = status.resources.find((entry) => entry.resource === "securityAlerts");
    assert.equal(cached?.lastError, undefined);
    assert.equal(cached?.notGrantedService?.serviceId, "defender");
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("refresh skips alerts when only one scope of the Defender part is granted", async () => {
  const dir = await mkdtemp(join(tmpdir(), "alert-only-refresh-"));
  const filePath = join(dir, "state.json");
  await writeFile(
    filePath,
    JSON.stringify({
      activeTenantId: "tenant-1",
      activeProviderId: "ollama",
      tenants: [
        {
          id: "tenant-1",
          displayName: "Alerts only",
          homeAccountId: "test",
          username: "test@example.invalid",
          addedAt: new Date().toISOString(),
          grantedScopes: ["graph:User.Read", "graph:SecurityAlert.Read.All"],
        },
      ],
      installedAgents: [],
      runs: [],
    }),
  );
  const graphPaths: string[] = [];
  const store = createTestAppStateStore({
    filePath,
    userDataPath: dir,
    statsApiUrl: "",
    tokenStore: { read: async () => "", write: async () => {} },
    graphFactory: () => ({
      request: async (input: { path?: string }) => {
        graphPaths.push(input.path ?? "unknown");
        return { value: [] };
      },
    } as unknown as RunGraphApi),
  });
  try {
    const result = await store.refreshGraphCache({ tenantId: "tenant-1", resources: ["securityAlerts"] });
    assert.deepEqual(
      result.resources.map((entry) => [entry.resource, entry.ok, entry.skipped]),
      [["securityAlerts", false, "not-connected"]],
    );
    assert.equal(result.resources[0]?.notGrantedService?.partId, "defender.incidents");
    assert.equal(result.resources[0]?.notGrantedService?.serviceMissing, true);
    assert.deepEqual(graphPaths, []);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("reserves each due tenant once, drains in order and lets a queued preload cancel before its first read", async () => {
  const dir = await mkdtemp(join(tmpdir(), "oaos-refresh-queue-"));
  const filePath = join(dir, "state.json");
  const now = "2020-01-01T00:00:00.000Z";
  const tenants = ["a", "b"].map(id => ({
    id, displayName: id, username: id + "@example.invalid", homeAccountId: id, addedAt: now,
  }));
  await writeFile(filePath, JSON.stringify({ tenants, activeTenantId: "a", activeProviderId: "ollama", installedAgents: [], runs: [] }));
  const cycles: string[] = [];
  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const began = new Promise<void>(resolve => { entered = resolve; });
  const store = createTestAppStateStore({
    filePath, userDataPath: dir, statsApiUrl: "", tokenStore: { read: async () => "", write: async () => {} },
    graphFactory: ({ tenantId }) => {
      cycles.push(tenantId);
      return { request: async () => {
        entered();
        await gate;
        return { value: [] };
      } } as unknown as RunGraphApi;
    },
  });
  const { intelligenceStore: db } = store as unknown as { intelligenceStore: import("./sqlite-store.js").IntelligenceSqliteStore };
  const makeDue = (tenantId: string) => db.setGraphCacheRefreshSchedule({ tenantId, enabled: true, intervalMinutes: 60, now });
  makeDue("a");
  const first = store.refreshDueGraphCaches();
  const ticks: Promise<void>[] = [first];
  try {
    await began;
    await store.startGraphCachePreload({ tenantId: "a", resources: ["managedDevices"] });
    await store.cancelGraphCachePreload("a");
    await new Promise(resolve => setImmediate(resolve));
    const status = await store.getGraphCacheStatus("a");
    assert.equal(status.preload?.status, "cancelled");
    assert.equal(status.preload.completed, 0);
    makeDue("b");
    ticks.push(store.refreshDueGraphCaches(), store.refreshDueGraphCaches(), store.refreshDueGraphCaches());
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(cycles, ["a"], "cancellation cannot let other work jump the queue");
    release();
    await Promise.all(ticks);
    assert.deepEqual(cycles, ["a", "b"]);
    for (const { id } of tenants) assert.ok(db.getGraphCacheRefreshSchedule(id).lastRunAt);
    await store.refreshDueGraphCaches();
    assert.deepEqual(cycles, ["a", "b"]);
  } finally {
    release();
    await Promise.allSettled(ticks);
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("releases a scheduled reservation after a failure or a closing tenant", async () => {
  const { IntuneChatService } = await import("./service.js");
  let writable = true;
  let attempts = 0;
  const marks: boolean[] = [];
  const service = new IntuneChatService({
    read: async () => ({ tenants: [{ id: "a" }] }),
    tenantWritable: () => writable,
    intelligenceStore: {
      isGraphCacheRefreshDue: () => true,
      markGraphCacheRefreshScheduleRun: ({ success }: { success: boolean }) => marks.push(success),
    },
  } as unknown as import("./service.js").ChatServiceHost);
  service.refreshGraphCache = async () => {
    attempts++;
    if (attempts === 1) throw new Error("fixture unavailable");
    if (attempts === 2) writable = false;
    return { tenantId: "a", startedAt: "", finishedAt: "", resources: [] };
  };
  await service.refreshDueGraphCaches();
  await service.refreshDueGraphCaches();
  writable = true;
  await service.refreshDueGraphCaches();
  assert.equal(attempts, 3);
  assert.deepEqual(marks, [false, true]);
});
