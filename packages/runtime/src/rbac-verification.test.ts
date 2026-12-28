import assert from "node:assert/strict";
import { test } from "node:test";
import { createGraphAdapter } from "./graph-adapter.js";
import { readServerRole } from "./rbac-verification.js";

const expected = {
  objectId: "role-1", displayName: "Server Operations (No Wipe)",
  allowedResourceActions: ["read", "sync"], roleScopeTagIds: ["0"],
};
const role = {
  id: expected.objectId, displayName: expected.displayName, roleScopeTagIds: ["0"], isBuiltIn: false,
  rolePermissions: [{
    actions: ["Read", "Sync"],
    resourceActions: [{ allowedResourceActions: ["Sync", "READ"], notAllowedResourceActions: [] }],
  }],
};
const path = "/beta/deviceManagement/roleDefinitions/role-1";
function transport(...responses: Response[]) {
  const calls: string[] = [];
  const graph = createGraphAdapter({
    tokenProvider: async () => "fixture", retryBackoffMs: 0,
    fetchImpl: async (url, init) => {
      calls.push(init?.method + " " + new URL(String(url)).pathname);
      return responses.shift() ?? Response.json({}, { status: 400 });
    },
  });
  return { calls, graph };
}

test("only independent reads by the reviewed ID can match the unassigned role", async () => {
  const { graph, calls } = transport(Response.json(role), Response.json({ value: [] }));
  const result = await readServerRole(graph, expected);
  assert.equal(result.status, "matched");
  assert.deepEqual(result.observed, { ...expected, assignmentCount: 0 });
  assert.deepEqual(calls, ["GET " + path, "GET " + path + "/roleAssignments"]);
});

test("role GUID casing preserves identity and still requires complete assignment evidence", async () => {
  const guid = "afde22a1-2626-450d-9423-e2f91d741606";
  for (const [objectId, returnedId] of [[guid, guid.toUpperCase()], [guid.toUpperCase(), guid]] as const) {
    const url = "/beta/deviceManagement/roleDefinitions/" + objectId;
    for (const [assignments, status] of [
      [{ value: [] }, "matched"],
      [{ value: [{ id: "assignment" }] }, "different"],
      [{ value: [], "@odata.nextLink": "https://example.invalid/" }, "unknown"],
    ] as const) {
      const { graph, calls } = transport(Response.json({ ...role, id: returnedId }), Response.json(assignments));
      assert.equal((await readServerRole(graph, { ...expected, objectId })).status, status);
      assert.deepEqual(calls, ["GET " + url, "GET " + url + "/roleAssignments"]);
    }
  }
});

test("scope tag comparison folds only GUIDs and preserves opaque tag IDs", async () => {
  for (const [tag, status] of [
    ["16bd3d54-0cc8-430a-b970-4506e0956d31", "matched"], ["tag-A", "different"],
  ] as const) {
    const { graph } = transport(Response.json({ ...role, roleScopeTagIds: [tag.toUpperCase()] }), Response.json({ value: [] }));
    assert.equal((await readServerRole(graph, { ...expected, roleScopeTagIds: [tag] })).status, status);
  }
});

for (const [reason, override, assignments, status] of [
  ["a role with another ID", { id: "another" }, { value: [] }, "unknown"],
  ["case changes to an opaque role ID", { id: expected.objectId.toUpperCase() }, { value: [] }, "unknown"],
  ["a different name", { displayName: "Renamed" }, { value: [] }, "different"],
  ["a built-in role", { isBuiltIn: true }, { value: [] }, "different"],
  ["different tags", { roleScopeTagIds: ["1"] }, { value: [] }, "different"],
  ["missing tags", { roleScopeTagIds: null }, { value: [] }, "unknown"],
  ["extra actions", { rolePermissions: [{ resourceActions: [{ allowedResourceActions: ["read", "sync", "wipe"] }] }] }, { value: [] }, "different"],
  ["contradictory permissions", { rolePermissions: [{ ...role.rolePermissions[0], actions: ["wipe"] }] }, { value: [] }, "unknown"],
  ["unsupported negative rights", { rolePermissions: [{ resourceActions: [{ allowedResourceActions: ["read", "sync"], notAllowedResourceActions: ["read"] }] }] }, { value: [] }, "unknown"],
  ["missing permissions", { rolePermissions: [] }, { value: [] }, "unknown"],
  ["assignment", {}, { value: [{ id: "assignment" }] }, "different"],
  ["partial assignments", {}, { value: [], "@odata.nextLink": "https://example.invalid/" }, "unknown"],
] as const) {
  test("verification refuses " + reason, async () => {
    const { graph, calls } = transport(Response.json({ ...role, ...override }), Response.json(assignments));
    assert.equal((await readServerRole(graph, expected)).status, status);
    assert.ok(calls.every(call => call === "GET " + path || call === "GET " + path + "/roleAssignments"));
  });
}

test("invalid identifier, denied read and interrupted read do not verify", async () => {
  const { graph, calls } = transport(Response.json({}, { status: 403 }));
  assert.equal((await readServerRole(graph, { ...expected, objectId: "../other" })).status, "unknown");
  assert.equal((await readServerRole(graph, { ...expected, objectId: "00000000-0000-0000-0000-000000000000" })).status, "unknown");
  assert.deepEqual(calls, []);
  assert.equal((await readServerRole(graph, expected)).status, "unknown");
  await assert.rejects(readServerRole(graph, expected, AbortSignal.abort()), /aborted/);
  assert.deepEqual(calls, ["GET " + path]);
});

for (const visible of [true, false]) {
  test("a not-yet-visible role gets one bounded retry, visible " + visible, async () => {
    const missing = () => Response.json({}, { status: 404 });
    const { graph, calls } = transport(missing(), visible ? Response.json(role) : missing(), Response.json({ value: [] }));
    assert.equal((await readServerRole(graph, expected)).status, visible ? "matched" : "pending");
    assert.equal(calls.filter(call => call === "GET " + path).length, 2);
  });
}

test("read throttling uses the adapter's bounded retry behavior", async () => {
  const { graph, calls } = transport(Response.json({}, { status: 429, headers: { "Retry-After": "0" } }),
    Response.json(role), Response.json({ value: [] }));
  assert.equal((await readServerRole(graph, expected)).status, "matched");
  assert.equal(calls.length, 3);
});
