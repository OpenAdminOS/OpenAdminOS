import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphOperation } from "@openadminos/agent-sdk";
import { runAgentChecks } from "./checks.js";
import { loadAgentManifests } from "./load-agents.js";
import type { MsgraphClient } from "./msgraph-client.js";

const basic = "GroupMember.ReadBasic.All";
const read = "GroupMember.Read.All";
const hardener = loadAgentManifests().find(agent => agent.slug === "intune-rbac-hardener")!;

async function coverage(operation: GraphOperation, scope: string, indexed = basic) {
  let lookedUp = false;
  const client: Pick<MsgraphClient, "scopeIsKnown" | "resolveOperation" | "sampleForPath"> = {
    async scopeIsKnown() { return true; },
    async resolveOperation(path: string, method: string) {
      lookedUp = true;
      return { doc: { method, path, permissions: { application: [indexed], delegatedWork: [indexed] } } };
    },
    async sampleForPath() { return undefined; },
  };
  const checks = await runAgentChecks({ ...hardener, graphOperations: [operation], scopes: [scope] }, client as MsgraphClient);
  assert.ok(lookedUp, "Endpoint resolution must still consult the Graph index.");
  return checks.find(check => check.name === "scope-coverage")!;
}

for (const path of ["/groups/{id}/members", "/groups/{id}/transitiveMembers"]) {
  test(`GET ${path} accepts GroupMember.Read.All when the index lists only the basic permission`, async () => {
    const operation = { method: "GET", path } as const;
    assert.equal((await coverage(operation, read)).severity, "pass");
    assert.equal((await coverage(operation, basic)).severity, "pass");
    assert.equal((await coverage(operation, "User.Read.All")).severity, "fail");
    assert.equal((await coverage({ ...operation, optionalScopes: ["User.Read.All"] }, read)).severity, "fail");
  });
}

test("group membership read coverage does not apply to other paths, methods or permission requirements", async () => {
  const path = "/groups/{id}/members";
  assert.equal((await coverage({ method: "GET", path: "/groups/{id}/owners" }, read)).severity, "fail");
  assert.equal((await coverage({ method: "POST", path }, read)).severity, "fail");
  assert.equal((await coverage({ method: "GET", path }, read, "Member.Read.Hidden")).severity, "fail");
});
