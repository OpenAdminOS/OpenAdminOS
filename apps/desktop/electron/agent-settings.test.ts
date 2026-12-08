import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeSettingsAgainstSchema } from "./agent-draft-helpers.js";
import type { TemplateSetting } from "@openadminos/agent-sdk";

test("settings validation enforces selections and preserves hidden overrides", () => {
  const condition = { setting: "steps", includes: ["approval", "roles"] };
  const declared: TemplateSetting[] = [
    { id: "steps", label: "Steps", type: "string", multiple: true, default: "role",
      options: ["approval", "role", "roles"].map(value => ({ value, label: value })) },
    { id: "platform", label: "Platform", type: "string", showWhen: condition, requiredWhen: condition,
      options: [{ value: "windows", label: "Windows" }] },
    { id: "group", label: "Group", type: "string", picker: "entra-group", showWhen: condition },
  ];
  assert.throws(() => sanitizeSettingsAgainstSchema(declared, { steps: "role,missing" }, "fixture"), /listed options/);
  assert.throws(() => sanitizeSettingsAgainstSchema(declared, { steps: "role,approval" }, "fixture"), /Platform.*Choose a value/);
  assert.throws(() => sanitizeSettingsAgainstSchema(declared, { steps: "roles", platform: "windows", group: "one,two" }, "fixture"), /Choose one value/);
  assert.deepEqual(sanitizeSettingsAgainstSchema(declared, { platform: "legacy" }, "fixture"), { platform: "legacy" });
});
