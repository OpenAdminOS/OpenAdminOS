import assert from "node:assert/strict";
import { test } from "node:test";
import type { GraphRequestInput, RunGraphApi } from "@openadminos/agent-sdk";
import { lookupDirectory } from "./directory-settings.js";

function graph(request: (input: GraphRequestInput) => Promise<unknown>): RunGraphApi {
  return {
    request, listManagedDevices: async () => { throw new Error("Unexpected device listing"); },
    retireManagedDevice: async () => { throw new Error("Unexpected write"); },
  };
}

test("directory group search uses eventual consistency across beta pages", async () => {
  const requests: GraphRequestInput[] = [];
  const instance = graph(async input => {
    requests.push(input);
    return requests.length === 1
      ? { value: [], "@odata.nextLink": "https://graph.microsoft.com/beta/groups?$skiptoken=two" }
      : { value: [{ id: "fixture-1", displayName: "Contoso Operators", securityEnabled: true }] };
  });
  assert.deepEqual(await lookupDirectory(instance, "entra-group", "Contoso", []),
    [{ id: "fixture-1", label: "Contoso Operators", detail: "Security group" }]);
  assert.equal(requests[0]?.query?.$search, '"displayName:Contoso"');
  assert.equal(requests[1]?.query?.$skiptoken, "two");
  assert.ok(requests.every(input => input.method === "GET" && input.headers?.ConsistencyLevel === "eventual"));
});

test("directory lookup refuses foreign continuation links", async () => {
  const instance = graph(async () => ({ value: [], "@odata.nextLink": "https://contoso.invalid/beta/groups" }));
  await assert.rejects(lookupDirectory(instance, "entra-group", "Contoso", []), /invalid continuation/);
});
