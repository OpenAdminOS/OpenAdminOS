import assert from "node:assert/strict";
import test from "node:test";

import { providerCatalog } from "@openadminos/agent-sdk";
import { formatSupportIssue } from "./support-issue-format.js";

test("the public preview retains every catalog provider without exposing provider details", () => {
  const providers = providerCatalog.map(({ id, status, isLocal }) => ({ id, status, isLocal }));
  const report = formatSupportIssue({
    issue: { title: "Check providers", description: "A model is unavailable." },
    diagnostics: {
      schemaVersion: 2,
      state: { providers: providers.map(provider => ({ ...provider, detail: "private runtime path" })) },
    },
  });
  assert.ok("payload" in report);
  const json = /```json\n([\s\S]+?)\n```/.exec(report.payload.body)?.[1];
  assert.ok(json);
  assert.deepEqual(JSON.parse(json).state.providers, providers);
});
