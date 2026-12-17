import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { checkServicesCoverScopes } from "./checks.js";
import { loadAgentManifests } from "./load-agents.js";

describe("services-cover-scopes", () => {
  it("passes when the declared services cover every scope, agent-only scopes included", () => {
    const result = checkServicesCoverScopes({
      scopes: ["DeviceManagementManagedDevices.Read.All", "Device.Read.All", "DeviceManagementManagedDevices.PrivilegedOperations.All"],
      services: ["intune"],
    });
    assert.equal(result.name, "services-cover-scopes");
    assert.equal(result.severity, "pass");
  });

  it("fails and names the scope a declared service does not cover", () => {
    const result = checkServicesCoverScopes({
      scopes: ["AuditLog.Read.All", "SecurityAlert.Read.All"],
      services: ["entra"],
    });
    assert.equal(result.severity, "fail");
    assert.deepEqual(result.details, ["SecurityAlert.Read.All"]);
    assert.match(result.message, /Scopes suggest: \[entra, defender\]/);
  });

  it("fails when services is missing or names an unknown service", () => {
    const missing = checkServicesCoverScopes({ scopes: ["Policy.Read.All"] });
    assert.equal(missing.severity, "fail");
    assert.match(missing.message, /descriptor\.services is missing\. .*Scopes suggest: \[entra\]/);
    const unknown = checkServicesCoverScopes({ scopes: [], services: ["exchange-online", "exchange"] });
    assert.equal(unknown.severity, "fail");
    assert.deepEqual(unknown.details, ["exchange-online", "exchange"]);
  });

  it("accepts an empty list only when the agent declares no Graph scopes beyond sign-in", () => {
    const none = checkServicesCoverScopes({ scopes: [], services: [] });
    assert.equal(none.severity, "pass");
    assert.equal(none.message, "The agent declares no Graph scopes beyond sign-in and needs no service.");
    // Baseline sign-in scopes need no service, matching scopesNotCoveredByServices.
    const baseline = checkServicesCoverScopes({ scopes: ["User.Read", "openid", "offline_access"], services: [] });
    assert.equal(baseline.severity, "pass");
    const mixed = checkServicesCoverScopes({ scopes: ["User.Read", "Policy.Read.All"], services: [] });
    assert.equal(mixed.severity, "fail");
    assert.deepEqual(mixed.details, ["Policy.Read.All"]);
    const withScopes = checkServicesCoverScopes({ scopes: ["Policy.Read.All"], services: [] });
    assert.equal(withScopes.severity, "fail");
    assert.deepEqual(withScopes.details, ["Policy.Read.All"]);
    assert.match(withScopes.message, /descriptor\.services is empty, but the agent declares Graph scopes: Policy\.Read\.All\. Scopes suggest: \[entra\]/);
  });

  it("passes for every bundled agent", () => {
    for (const agent of loadAgentManifests()) {
      const result = checkServicesCoverScopes(agent);
      assert.equal(result.severity, "pass", `${agent.slug}: ${result.message}`);
    }
  });
});

describe("agent template schema services", () => {
  it("requires services and accepts only available service IDs", async () => {
    const { readFileSync } = await import("node:fs");
    const { Ajv2020 } = await import("ajv/dist/2020.js");
    const schema = JSON.parse(
      readFileSync(new URL("../../../schemas/agent-template.schema.json", import.meta.url), "utf8"),
    ) as { $defs: { descriptor: object } };
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    const validate = ajv.compile({ ...schema.$defs.descriptor, $defs: schema.$defs });
    const descriptor = {
      id: "schema-check",
      name: "Schema check",
      description: "Checks services.",
      version: "1.0.0",
      author: { name: "OpenAdminOS" },
      category: "policies",
      mode: "read",
    };
    assert.equal(validate(descriptor), false);
    assert.equal(validate({ ...descriptor, services: ["entra"] }), true);
    // Empty is valid in the schema; the parser and the QA check refuse it
    // when the agent declares Graph scopes.
    assert.equal(validate({ ...descriptor, services: [] }), true);
    assert.equal(validate({ ...descriptor, services: ["exchange"] }), false);
    assert.equal(validate({ ...descriptor, services: ["entra", "entra"] }), false);
  });
});

it("requires a non-empty Graph scope list or optional scope list in the schema", async () => {
  const { readFileSync } = await import("node:fs");
  const { Ajv2020 } = await import("ajv/dist/2020.js");
  const schema = JSON.parse(
    readFileSync(new URL("../../../schemas/agent-template.schema.json", import.meta.url), "utf8"),
  ) as { $defs: { graphSkill: object } };
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const validate = ajv.compile({ ...schema.$defs.graphSkill, $defs: schema.$defs });
  const step = {
    id: "policies",
    format: "graph",
    label: "Load policies",
    settings: { method: "GET", path: "/identity/conditionalAccess/policies", scopes: [] },
  };
  assert.equal(validate(step), false);
  assert.equal(validate({ ...step, settings: { ...step.settings, optionalScopes: [] } }), false);
  assert.equal(validate({ ...step, settings: { ...step.settings, optionalScopes: ["Policy.Read.All"] } }), true);
  assert.equal(validate({ ...step, settings: { ...step.settings, scopes: ["Policy.Read.All"] } }), true);
});
