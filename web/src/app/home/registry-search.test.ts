import assert from "node:assert/strict";
import test from "node:test";

import { REGISTRY_AGENTS } from "./agents";
import { searchRegistry } from "./registry-search";

const reader = {
  name: "Check devices",
  description: "Report on inactive devices.",
  mode: "read",
  services: ["intune"],
  scopes: ["Device.Read.All", "AuditLog.Read.All"],
} as const;
const writer = {
  name: "Guest cleanup",
  description: "Disable inactive guest accounts.",
  mode: "write",
  services: ["entra"],
  scopes: ["User.ReadWrite.All"],
} as const;
const agents = [reader, writer];

test("blank searches preserve registry order and respect the access filter", () => {
  assert.deepEqual(searchRegistry(agents, "all", "  "), agents);
  assert.deepEqual(searchRegistry(agents, "write", ""), [writer]);
});

test("registry searches match across names, descriptions and all permissions", () => {
  assert.deepEqual(searchRegistry(agents, "all", "  AUDITLog.Read.All  check inactive "), [reader]);
  assert.deepEqual(searchRegistry(agents, "read", "inactive"), [reader]);
  assert.deepEqual(searchRegistry(agents, "write", "inactive"), [writer]);
  assert.deepEqual(searchRegistry(agents, "read", "user.readwrite.all"), []);
  assert.deepEqual(searchRegistry(agents, "all", "ReadWrite"), [writer]);
  assert.deepEqual(searchRegistry(agents, "all", "active"), []);
  assert.deepEqual(searchRegistry(agents, "all", "guest devices"), []);
});

test("sign-in spellings find the same tasks without matching inventory signals", () => {
  const matches = searchRegistry(REGISTRY_AGENTS, "all", "sign in");
  assert.ok(matches.some((agent) => agent.name === "Sign-in failure explainer"));
  assert.ok(!matches.some((agent) => agent.name === "OS update posture"));
  assert.ok(!matches.some((agent) => agent.name === "User license overview"));
  for (const query of ["sign-in", "signins", "SIGN   IN"]) {
    assert.deepEqual(searchRegistry(REGISTRY_AGENTS, "all", query), matches);
  }
  assert.deepEqual(
    searchRegistry(REGISTRY_AGENTS, "read", "sign-in failures").map((agent) => agent.name),
    ["Sign-in failure explainer"],
  );
});

test("full service names and comma-separated terms retain access and permission filters", () => {
  assert.deepEqual(searchRegistry(agents, "read", "Microsoft Intune"), [reader]);
  assert.deepEqual(searchRegistry(agents, "write", "Microsoft Entra ID"), [writer]);
  assert.deepEqual(searchRegistry(agents, "all", "Microsoft Graph, AuditLog.Read.All"), [reader]);
  assert.deepEqual(
    searchRegistry(REGISTRY_AGENTS, "all", "Microsoft Graph"),
    REGISTRY_AGENTS.filter((agent) => agent.scopes.length > 0),
  );
  const both = searchRegistry(REGISTRY_AGENTS, "all", "Intune, Entra");
  assert.ok(both.length > 0);
  assert.deepEqual(both, searchRegistry(REGISTRY_AGENTS, "all", "Intune Entra"));
});

test("service searches include agents that only declare the service in the registry", () => {
  const matches = searchRegistry(REGISTRY_AGENTS, "read", "Entra sign-in");
  assert.ok(matches.some((agent) => agent.name === "Sign-in failure explainer"));
  for (const service of ["intune", "entra", "defender"]) {
    const results = searchRegistry(REGISTRY_AGENTS, "all", service);
    assert.deepEqual(searchRegistry(REGISTRY_AGENTS, "all", `Microsoft ${service}`), results);
    for (const agent of REGISTRY_AGENTS) {
      if (agent.services.includes(service)) assert.ok(results.includes(agent), agent.name);
    }
  }
  assert.deepEqual(searchRegistry(agents, "write", "intune"), []);
});
