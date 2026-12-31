import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { RunLlmApi, WriteAction } from "@openadminos/agent-sdk";
import { parseAgentTemplate } from "./agent-template.js";
import { createGraphAdapter, createQueuedRun, executePlan, findRegistryAgentById, toInstalledAgent } from "./index.js";

const listing = findRegistryAgentById("stale-guest-cleanup");
assert.ok(listing);
const installed = toInstalledAgent(listing, new Date());
const guests = [
  { id: "guest-1", displayName: "Alex", userPrincipalName: "alex@example.test", externalUserState: "Accepted" },
  { id: "guest-2", displayName: "Blake", userPrincipalName: "blake@example.test", externalUserState: "PendingAcceptance" },
].map((guest, index) => ({
  ...guest, userType: "Guest", accountEnabled: true,
  signInActivity: { lastSignInDateTime: `202${index}-01-01T00:00:00Z` },
}));
const reasons = [
  "Confirm with Alex’s sponsor that the migration project has finished before disabling this guest.",
  "Blake’s invitation is still pending. Check whether it is needed.",
];

async function prepare(records: typeof guests, answers: string[], agent = installed) {
  const prompts: string[] = [];
  const llm: RunLlmApi = {
    available: true,
    async complete() { throw new Error("Agent runs use the streaming boundary."); },
    async *stream({ prompt }) {
      prompts.push(prompt);
      const index = guests.findIndex(guest => prompt.includes(guest.userPrincipalName));
      assert.notEqual(index, -1);
      const text = answers[index];
      yield { model: "test", delta: text, accumulated: text, done: true };
    },
  };
  const run = await executePlan({
    run: createQueuedRun({ agent, providerId: "ollama" }), agent, providerId: "ollama", llm,
    createGraph: () => createGraphAdapter({
      tokenProvider: async () => "test",
      maxRetries: 0,
      async fetchImpl(input, init) {
        assert.equal(init?.method, "GET");
        assert.equal(new URL(String(input)).pathname, "/beta/users");
        return Response.json({ value: records });
      },
    }),
    onProgress() {},
  });
  return { run, prompts };
}

test("the stale guest plan pairs each rationale with its own sorted account in either input order", async () => {
  for (const records of [[...guests].reverse(), guests]) {
    const { run, prompts } = await prepare(records, reasons);
    assert.equal(run.status, "awaiting-confirmation", run.error);
    assert.equal(prompts.length, 2);
    assert.equal(run.plan?.confirmationPhrase, "DISABLE 2 GUESTS");
    assert.equal(run.plan?.actions.length, guests.length);
    for (const [i, guest] of guests.entries()) {
      const action: WriteAction = run.plan!.actions[i];
      assert.equal(action.label, `Disable ${guest.displayName} (${guest.userPrincipalName})`);
      assert.equal(action.description, reasons[i]);
      assert.equal(action.metadata?.userId, guest.id);
      assert.equal(action.severity, "destructive");
      assert.deepEqual(action.request, {
        method: "PATCH", path: `/users/${guest.id}`, body: { accountEnabled: false },
      });
    }
  }
});

test("a missing guest rationale stops planning before confirmation", async () => {
  const { run } = await prepare(guests, [reasons[0], "  "]);
  assert.equal(run.status, "failed");
  assert.match(run.error ?? "", /no usable answer/i);
  assert.equal(run.plan, undefined);
});

test("a guest map over a differently ordered list cannot supply explanations even with matching counts", async t => {
  const registryPath = mkdtempSync(join(tmpdir(), "guest-plan-"));
  t.after(() => rmSync(registryPath, { recursive: true, force: true }));
  const manifest = parseAgentTemplate(readFileSync(
    new URL("../../../agents/stale-guest-cleanup/manifest.yaml", import.meta.url), "utf8",
  ));
  const step = manifest.skills.find(skill => skill.format === "map");
  assert.ok(step?.format === "map");
  step.settings.source = "{{ stale.output }}";
  writeFileSync(join(registryPath, "manifest.yaml"), JSON.stringify(manifest));
  const { run, prompts } = await prepare([...guests].reverse(), reasons, { ...installed, registryPath });
  assert.equal(prompts.length, guests.length);
  assert.equal(run.status, "failed");
  assert.match(run.error ?? "", /could not be matched to the guest accounts/);
  assert.equal(run.plan, undefined);
});
