import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { AgentModule, AgentSummary, RunContext } from "@openadminos/agent-sdk";
import { writeNodeCliFixture } from "../../../tests/node-cli-fixture.mjs";
import { createQueuedRun, executeRun } from "./index.js";
import { createWindowsAiLlm, probeWindowsAi, prepareWindowsAi, WINDOWS_AI_MODEL_ID } from "./llm-windows-ai.js";

const posix = { skip: process.platform === "win32" }; // Windows CI runs the real packaged executable.
async function helper(t: TestContext, script: string) {
  const dir = await mkdtemp(join(tmpdir(), "oaos-windows-ai-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return writeNodeCliFixture(dir, "helper", `
    const input = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    const reply = (state, text) => console.log(JSON.stringify({ state, text }));
    ${script}`, "");
}

test("Windows AI rejects images and model overrides before starting any helper", async () => {
  const llm = createWindowsAiLlm(async () => assert.fail("must not start"));
  assert.equal(await llm.acceptsImages?.(), false);
  await assert.rejects(llm.complete({ prompt: "test", images: [{ mimeType: "image/png", base64: "AA==" }] }), /text only/);
  await assert.rejects(llm.complete({ prompt: "test", model: "different" }), /only supports/);
});

test("detection never downloads or generates and distinguishes supported, disabled and unsupported states", posix, async t => {
  for (const [state, detail] of [
    ["NotReady", /download/], ["NotCompatibleWithSystemHardware", /hardware/],
    ["NotSupportedOnCurrentSystem", /support/], ["DisabledByUser", /disabled/],
    ["OSUpdateNeeded", /newer/], ["CapabilityMissing", /signed/], ["BlockedByPolicy", /privacy/],
  ] as const) {
    const path = await helper(t, `if (JSON.stringify(input) !== '{"command":"probe"}') process.exit(1); reply("${state}");`);
    const status = await probeWindowsAi(path);
    assert.equal(status.ready, false);
    assert.equal(status.needsDownload, state === "NotReady");
    assert.match(status.detail, detail);
    if (state === "CapabilityMissing") {
      assert.match(status.detail, /Settings → Privacy & security → Text and Image Generation/);
    }
  }
  const path = await helper(t, 'if (input.command !== "prepare") process.exit(1); reply("Ready");');
  await prepareWindowsAi(path);
  for (const state of ["PackageIdentityMissing", "ActivationFailed"]) {
    const unavailable = await helper(t, `reply("${state}");`);
    await assert.rejects(probeWindowsAi(unavailable), /Reinstall|activation policy/);
  }
});

test("Windows AI uses stdin, strips credentials and returns only a completed answer, also for read agents", posix, async t => {
  const path = await helper(t, `
    if (process.argv.length !== 2 || process.env.OAOS_TEST_SECRET || input.command !== "complete") process.exit(1);
    reply("Complete", input.prompt + " " + input.system);
  `);
  t.after(() => { delete process.env.OAOS_TEST_SECRET; });
  process.env.OAOS_TEST_SECRET = "not-for-helper";
  const llm = createWindowsAiLlm(async () => path);
  const chunks = [];
  for await (const chunk of llm.stream({ prompt: "Grüße\n東京", system: "Keep private." })) chunks.push(chunk);
  assert.deepEqual(chunks, [{ done: true, delta: "Grüße\n東京 Keep private.", accumulated: "Grüße\n東京 Keep private.", model: WINDOWS_AI_MODEL_ID }]);
  const agent = { id: "local", slug: "local", mode: "read", name: "Local", scopes: [] } as unknown as AgentSummary;
  const module = { mode: "read", run: async (ctx: RunContext) => ({
    summary: (await ctx.llm.complete({ prompt: "Summarize", system: "Keep private." })).text,
  }) } as AgentModule;
  const run = await executeRun({
    run: createQueuedRun({ agent, providerId: "windows-ai", model: WINDOWS_AI_MODEL_ID }),
    providerId: "windows-ai", agent, module, llm, createGraph: () => ({}) as never, onProgress: () => {},
  });
  assert.equal(run.status, "completed");
  assert.match(run.summary ?? "", /Summarize Keep private/);
  assert.equal(run.providerId, "windows-ai");
});

test("refuses partial, blocked, malformed and failed answers without logging private output", posix, async t => {
  for (const [script, reason] of [
    ['reply("ResponseBlockedByContentModeration", "PRIVATE");', /blocked/],
    ['reply("PromptLargerThanContext", "PRIVATE");', /context window is too small/],
    ['reply("NotReady", "PRIVATE");', /download/],
    ['reply("InProgress", "PRIVATE");', /could not complete/],
    ['console.log("PRIVATE");', /invalid response/],
    ['console.error("PRIVATE"); process.exit(1);', /could not complete/],
  ] as const) {
    const path = await helper(t, script);
    await assert.rejects(createWindowsAiLlm(async () => path).complete({ prompt: "PRIVATE" }), (error: Error) => {
      assert.match(error.message, reason);
      assert.doesNotMatch(error.message, /PRIVATE/);
      return true;
    });
  }
});

test("Stop cancels the real child process", posix, async t => {
  const path = await helper(t, "setInterval(() => {}, 1000);");
  const llm = createWindowsAiLlm(async () => path);
  await assert.rejects(llm.complete({ prompt: "private", signal: AbortSignal.timeout(100) }), /cancelled/);
});
