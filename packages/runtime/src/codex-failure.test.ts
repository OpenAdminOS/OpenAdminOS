import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { appendCodexOutputTail, codexEventReason, describeCodexFailure } from "./codex-failure.js";

describe("Codex failure diagnostics", () => {
  const cases = [
    ["not-installed", "spawn codex ENOENT", /Install Codex CLI or set the path/],
    ["signed-out", "Not logged in", /Run `codex login` in a terminal/],
    ["signed-out", "HTTP 401 Unauthorized", /Run `codex login` in a terminal/],
    ["signed-out", "Your access token could not be refreshed because your refresh token was already used.", /Run `codex login` in a terminal/],
    ["access-denied", "HTTP 403 Forbidden: Codex has not been enabled for this workspace", /Ask your workspace admin to allow Codex/],
    ["access-denied", "Workspace mismatch", /Ask your workspace admin to allow Codex/],
    ["unsupported-model", "The 'example-model' model is not supported when using Codex with a ChatGPT account.", /example-model.*Pick another model in Settings/],
    ["unsupported-model", "model_not_found: The model does not exist.", /use the Codex default/],
    ["usage-limit", "HTTP 429: Usage limit reached. Try again in 2 hours.", /Try again in 2 hours/],
    ["usage-limit", "Insufficient quota. Limit resets at 14:30 UTC.", /resets at 14:30 UTC/],
    ["timeout", "Codex CLI timed out after 5000ms.", /request timed out/],
    ["network", "stream disconnected before completion: error sending request", /Check your network and proxy settings/],
    ["unsupported-version", "error: unexpected argument '--ignore-user-config' found", /Update Codex CLI/],
  ] as const;

  for (const [kind, stderr, recovery] of cases) {
    it(`classifies ${kind} from ${stderr}`, () => {
      const failure = describeCodexFailure({ exitCode: 1, stderr, model: "example-model" });
      assert.equal(failure.kind, kind);
      assert.match(failure.message, recovery);
    });
  }

  it("uses failure events when stderr is empty and decodes nested response bodies", () => {
    const events = [
      { type: "error", message: 'unexpected status 403 Forbidden: {"detail":"Workspace policy disabled Codex."}' },
      { type: "turn.failed", error: { message: '{"error":{"message":"Workspace mismatch"}}' } },
    ].map(codexEventReason).filter((event): event is string => event !== undefined);
    const failure = describeCodexFailure({ exitCode: 1, events });
    assert.equal(failure.kind, "access-denied");
    assert.ok(failure.message.includes("Workspace mismatch"));
    assert.ok(failure.detail.includes("Workspace policy disabled Codex."));
    assert.ok(!failure.detail.includes('{"detail"'));
  });

  it("keeps secrets, identifiers, and echoed input out of the message and log detail", () => {
    const prompt = "Private instruction for this request.\n\nWhat did this device report?";
    const secrets = [
      "arbitrary-bearer", "eyJheader.eyJpayload.signature", "sk-fake-key", "sess-fake-key",
      "access-value", "refresh value", "session-value", "query-secret", "admin@example.invalid",
      "b9624e53-6190-4375-b989-1834c12d0133", "unix-user", "windows user", "ORG_12",
      "Private instruction for this request.", "What did this device report?",
    ];
    const failure = describeCodexFailure({
      exitCode: 1,
      prompt,
      events: [`Request rejected for ${secrets[8]} and ${secrets[9]}`],
      stderr: [
        `Authorization: Bearer ${secrets[0]} ${secrets[1]} ${secrets[2]} ${secrets[3]}`,
        `{"access_token":"${secrets[4]}","refresh_token":"${secrets[5]}"}`,
        `Set-Cookie: session=${secrets[6]}; HttpOnly`,
        `https://example.invalid/rpc?session=${secrets[7]}`,
        `/home/${secrets[10]}/.codex/config.toml`,
        `C:\\Users\\${secrets[11]}\\.codex\\config.toml ${secrets[12]}`,
      ].join("\n"),
      stdout: JSON.stringify(prompt),
    });
    for (const secret of secrets) {
      assert.ok(!failure.message.includes(secret));
      assert.ok(!failure.detail.includes(secret));
    }
    assert.ok(failure.message.includes("Request rejected"));
  });

  it("limits the chat reason and keeps a bounded diagnostic tail", () => {
    const earlyOutput = "Cookie: session=" + "a".repeat(9000);
    const tail = appendCodexOutputTail("", earlyOutput);
    const stdout = appendCodexOutputTail(tail, "secret suffix\nInvalid response " + "x".repeat(400) + "\n");
    const failure = describeCodexFailure({ exitCode: 4, stdout });
    assert.match(failure.message, /Codex CLI exited with code 4: .*Invalid response.*\.\.\.$/);
    assert.ok(failure.message.length < 340);
    assert.ok(!failure.detail.includes("secret suffix"));
    assert.ok(failure.detail.includes("x".repeat(400)));
  });

  it("removes a short input echo from labeled process output", () => {
    const failure = describeCodexFailure({ exitCode: 1, prompt: "Hi", stdout: "Prompt: Hi" });
    assert.equal(failure.detail, "Prompt: [prompt redacted]");
  });

  it("offers a recovery check for an empty exit", () => {
    assert.ok(describeCodexFailure({ exitCode: 1 }).message.includes("with no error output. Run `codex login status`"));
  });
});
