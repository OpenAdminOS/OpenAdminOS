import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  chmod,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createClaudeCodeLlm,
  createClaudeCodeProcessEnv,
  probeClaudeCodeLlm,
} from "./llm-claude-code.js";
import { CliWatchdogError } from "./cli-watchdog.js";

// Claude Code ships a native executable on Windows, so a Node script cannot
// stand in for it there. The fixture runs on macOS and Linux.
const fakeCli = { skip: process.platform === "win32" };

describe("createClaudeCodeProcessEnv", () => {
  it("keeps only CLI-required environment fields and Claude config overrides", () => {
    const env = createClaudeCodeProcessEnv({
      source: {
        PATH: "/usr/local/bin:/usr/bin",
        HOME: "/Users/admin",
        HTTPS_PROXY: "http://proxy.example",
        NODE_EXTRA_CA_CERTS: "/certs/ca.pem",
        ANTHROPIC_API_KEY: "sk-ant-secret",
        ANTHROPIC_AUTH_TOKEN: "anthropic-token",
        AZURE_CLIENT_SECRET: "tenant-secret",
      },
      overrides: {
        CLAUDE_CONFIG_DIR: "/Users/admin/.claude",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        ANTHROPIC_API_KEY: "sk-ant-override",
      },
    });

    assert.equal(env.PATH, "/usr/local/bin:/usr/bin");
    assert.equal(env.HOME, "/Users/admin");
    assert.equal(env.HTTPS_PROXY, "http://proxy.example");
    assert.equal(env.NODE_EXTRA_CA_CERTS, "/certs/ca.pem");
    assert.equal(env.CLAUDE_CONFIG_DIR, "/Users/admin/.claude");
    assert.equal(env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, "1");
    assert.equal(env.ANTHROPIC_API_KEY, undefined);
    assert.equal(env.ANTHROPIC_AUTH_TOKEN, undefined);
    assert.equal(env.AZURE_CLIENT_SECRET, undefined);
  });
});

describe("probeClaudeCodeLlm", () => {
  it("checks binary version and Claude Code auth without running a completion", fakeCli, async () => {
    const fixture = await createFakeClaudeCodeBinary();
    try {
      const probe = await probeClaudeCodeLlm({
        binaryPath: fixture.binaryPath,
        homePath: fixture.homePath,
      });

      assert.equal(probe.installed, true);
      assert.equal(probe.ready, true);
      assert.equal(probe.version, "2.1.201");
      assert.equal(probe.defaultModel, "claude-sonnet-5");
      assert.deepEqual(await fixture.readCalls(), [
        "--version",
        "auth status --text",
      ]);
    } finally {
      await fixture.cleanup();
    }
  });
});

it("uses the existing default Claude login without creating a config override", fakeCli, async () => {
  const previous = process.env.CLAUDE_CONFIG_DIR;
  delete process.env.CLAUDE_CONFIG_DIR;
  const fixture = await createFakeClaudeCodeBinary(true);
  try {
    const probe = await probeClaudeCodeLlm({ binaryPath: fixture.binaryPath });
    assert.equal(probe.ready, true);
    const llm = createClaudeCodeLlm({ binaryPath: fixture.binaryPath });
    assert.equal(llm.streamsIncrementally, true);
    assert.equal((await llm.complete({ prompt: "Hello" })).text, "Hello");
    for await (const _chunk of llm.stream({ prompt: "Hello" })) { /* consume */ }
    assert.doesNotMatch(await fixture.readEnv(), /^CLAUDE_CONFIG_DIR=/m);
  } finally {
    if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = previous;
    await fixture.cleanup();
  }
});

it("preserves an explicitly configured Claude credential namespace", fakeCli, async () => {
  const previous = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = "~/custom-claude";
  const fixture = await createFakeClaudeCodeBinary();
  try {
    assert.equal((await probeClaudeCodeLlm({ binaryPath: fixture.binaryPath })).ready, true);
    assert.match(await fixture.readEnv(), /^CLAUDE_CONFIG_DIR=~\/custom-claude$/m);
  } finally {
    if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = previous;
    await fixture.cleanup();
  }
});

describe("createClaudeCodeLlm", () => {
  it("preserves punctuation and argument boundaries in completions and streams", fakeCli, async () => {
    const fixture = await createFakeClaudeCodeBinary();
    try {
      const llm = createClaudeCodeLlm({
        binaryPath: fixture.binaryPath,
        homePath: fixture.homePath,
      });
      const prompt =
        'Explain "A & B" | compare (C) < D > E %PATH% ! ^ and backslash\\';
      const system = 'Use "quotes" & preserve boundaries.';
      await llm.complete({ prompt, system });
      for await (const _chunk of llm.stream({ prompt, system, images: [] })) {
        /* consume */
      }
      const calls = (await fixture.readArguments()).filter((args) =>
        args.includes("-p"),
      );
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[0], calls[1]);
      for (const args of calls) {
        assert.equal(args.at(-1), prompt);
        assert.equal(args[args.indexOf("--append-system-prompt") + 1], system);
        assert.equal(args[args.indexOf("--tools") + 1], "");
      }
    } finally {
      await fixture.cleanup();
    }
  });

  it("sends an image as a stream-json user content block", fakeCli, async () => {
    const fixture = await createFakeClaudeCodeBinary();
    try {
      const llm = createClaudeCodeLlm({ binaryPath: fixture.binaryPath, homePath: fixture.homePath });
      assert.equal(await llm.acceptsImages?.(), true);
      const result = await llm.complete({
        prompt: "Describe the capture", images: [{ mimeType: "image/png", base64: "c2FtcGxl" }],
      });
      const args = (await fixture.readArguments()).at(-1) ?? [];
      assert.deepEqual(args.slice(-2), ["--input-format", "stream-json"]);
      assert.equal(args.includes("Describe the capture"), false);
      assert.deepEqual(JSON.parse(result.text), {
        type: "user", session_id: "", parent_tool_use_id: null,
        message: { role: "user", content: [
          { type: "text", text: "Describe the capture" },
          { type: "image", source: { type: "base64", media_type: "image/png", data: "c2FtcGxl" } },
        ] },
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it("runs print mode with tool use disabled and a scrubbed environment", fakeCli, async () => {
    const fixture = await createFakeClaudeCodeBinary();
    try {
      const llm = createClaudeCodeLlm({
        binaryPath: fixture.binaryPath,
        homePath: fixture.homePath,
        defaultModel: "claude-sonnet-5",
      });
      const completion = await llm.complete({
        system: "Use terse output.",
        prompt: "Say hello.",
      });

      assert.equal(completion.text, "Hello");
      assert.equal(completion.model, "claude-sonnet-5");
      assert.deepEqual(completion.tokenUsage, { promptTokens: 13, completionTokens: 2, totalTokens: 15, costUsd: 0.004 });
      const calls = await fixture.readCalls();
      const generation = calls.at(-1) ?? "";
      // Completions stream too, so the silence timer sees every token.
      assert.match(generation, /-p --output-format stream-json --verbose --include-partial-messages/);
      assert.match(generation, /--safe-mode/);
      assert.match(generation, /--no-session-persistence/);
      assert.match(generation, /--permission-mode manual/);
      assert.match(generation, /--tools\s+--disallowed-tools \*/);
      assert.match(generation, /--strict-mcp-config/);
      assert.match(generation, /--append-system-prompt Use terse output\./);

      const env = await fixture.readEnv();
      assert.match(env, /^CLAUDE_CONFIG_DIR=/m);
      assert.match(env, /^CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1$/m);
      assert.doesNotMatch(env, /^ANTHROPIC_API_KEY=/m);
    } finally {
      await fixture.cleanup();
    }
  });

  it("parses stream-json assistant messages into accumulated chunks", fakeCli, async () => {
    const fixture = await createFakeClaudeCodeBinary();
    try {
      const llm = createClaudeCodeLlm({
        binaryPath: fixture.binaryPath,
        homePath: fixture.homePath,
        defaultModel: "claude-sonnet-5",
      });
      const chunks = [];
      for await (const chunk of llm.stream({ prompt: "Say hello." })) {
        chunks.push(chunk);
      }

      assert.equal(chunks.at(0)?.accumulated, "Hel");
      assert.equal(chunks.at(-1)?.accumulated, "Hello");
      assert.equal(chunks.at(-1)?.done, true);
      assert.deepEqual(chunks.at(-1)?.tokenUsage, {
        promptTokens: 13,
        completionTokens: 2,
        totalTokens: 15,
        costUsd: 0.004,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it("ends a CLI that goes silent with the stall error and stops its process", fakeCli, async () => {
    const fixture = await createUnfinishedClaudeCodeBinary("silent");
    try {
      const llm = createClaudeCodeLlm({ binaryPath: fixture.binaryPath, idleTimeoutMs: 500, timeoutMs: 60_000 });
      const stalled = (error: unknown) => error instanceof CliWatchdogError && error.stop === "stalled" && /^Claude Code stopped sending output/.test(error.message);
      await assert.rejects(llm.complete({ prompt: "Say hello." }), stalled);
      await assert.rejects(async () => { for await (const _chunk of llm.stream({ prompt: "Say hello." })) { /* consume */ } }, stalled);
      for (const pid of await fixture.readPids()) assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    } finally {
      await fixture.cleanup();
    }
  });

  it("bounds the wait for the first output by the idle limit from the environment", fakeCli, async () => {
    const fixture = await createUnfinishedClaudeCodeBinary("quiet");
    const previous = process.env.OPENADMINOS_CLAUDE_CODE_IDLE_TIMEOUT_MS;
    process.env.OPENADMINOS_CLAUDE_CODE_IDLE_TIMEOUT_MS = "500";
    try {
      const llm = createClaudeCodeLlm({ binaryPath: fixture.binaryPath, timeoutMs: 60_000 });
      await assert.rejects(
        llm.complete({ prompt: "Say hello." }),
        (error: unknown) =>
          error instanceof CliWatchdogError &&
          error.stop === "stalled" &&
          /set OPENADMINOS_CLAUDE_CODE_IDLE_TIMEOUT_MS to a higher limit/.test(error.message),
      );
      for (const pid of await fixture.readPids()) assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    } finally {
      if (previous === undefined) delete process.env.OPENADMINOS_CLAUDE_CODE_IDLE_TIMEOUT_MS;
      else process.env.OPENADMINOS_CLAUDE_CODE_IDLE_TIMEOUT_MS = previous;
      await fixture.cleanup();
    }
  });

  it("does not count a stream consumer's pause as silence while the CLI keeps producing", fakeCli, async () => {
    const fixture = await createUnfinishedClaudeCodeBinary("steady");
    try {
      const llm = createClaudeCodeLlm({ binaryPath: fixture.binaryPath, idleTimeoutMs: 200, timeoutMs: 60_000 });
      const chunks: Array<{ accumulated: string; done: boolean }> = [];
      for await (const chunk of llm.stream({ prompt: "Say hello." })) {
        // Hold the first chunk three times the idle limit, as a slow
        // consumer would, while the CLI keeps writing.
        if (chunks.length === 0) await new Promise((resolve) => setTimeout(resolve, 600));
        chunks.push(chunk);
      }
      assert.equal(chunks.at(-1)?.done, true);
      assert.equal(chunks.at(-1)?.accumulated, "x".repeat(100));
    } finally {
      await fixture.cleanup();
    }
  });

  it("ends a CLI that keeps streaming past the hard cap with the time limit error", fakeCli, async () => {
    const fixture = await createUnfinishedClaudeCodeBinary("chatty");
    try {
      const llm = createClaudeCodeLlm({ binaryPath: fixture.binaryPath, idleTimeoutMs: 60_000, timeoutMs: 1_000 });
      let chunks = 0;
      await assert.rejects(
        async () => { for await (const _chunk of llm.stream({ prompt: "Say hello." })) chunks += 1; },
        (error: unknown) => error instanceof CliWatchdogError && error.stop === "time-limit" && /the limit for one request/.test(error.message),
      );
      assert.ok(chunks > 0, "the reply was still streaming when the cap ended it");
      for (const pid of await fixture.readPids()) assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    } finally {
      await fixture.cleanup();
    }
  });
});

/**
 * A Claude Code stand-in that never finishes a reply: "quiet" prints
 * nothing, "silent" prints the init event only, "chatty" keeps streaming.
 * "steady" streams 100 parts 10 ms apart, then finishes with a result.
 */
async function createUnfinishedClaudeCodeBinary(mode: "quiet" | "silent" | "chatty" | "steady"): Promise<{
  binaryPath: string;
  readPids(): Promise<number[]>;
  cleanup(): Promise<void>;
}> {
  const root = await mkdtemp(join(tmpdir(), "openadminos claude-watchdog-"));
  const binaryPath = join(root, "claude");
  const pidsPath = join(root, "pids.txt");
  const script = `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
if (process.argv[2] === "--version") {
  console.log("2.1.201 (Claude Code)");
  process.exit(0);
}
appendFileSync(${JSON.stringify(pidsPath)}, process.pid + "\\n");
if (${JSON.stringify(mode)} !== "quiet") console.log(JSON.stringify({type: "system", subtype: "init"}));
let parts = 0;
setInterval(() => {
  if (${JSON.stringify(mode)} === "chatty") console.log(JSON.stringify({type: "assistant", message: {content: [{type: "text", text: "Hel"}]}}));
  if (${JSON.stringify(mode)} !== "steady") return;
  parts += 1;
  console.log(JSON.stringify({type: "assistant", message: {content: [{type: "text", text: "x".repeat(parts)}]}}));
  if (parts === 100) {
    process.stdout.write(JSON.stringify({type: "result", subtype: "success", result: "x".repeat(parts)}) + "\\n", () => process.exit(0));
  }
}, ${JSON.stringify(mode)} === "steady" ? 10 : 5);
// Never outlive a broken test run.
setTimeout(() => process.exit(3), 30_000);
`;
  await writeFile(binaryPath, script, "utf8");
  await chmod(binaryPath, 0o755);
  return {
    binaryPath,
    async readPids() {
      return (await readFile(pidsPath, "utf8")).trim().split(/\r?\n/).map(Number);
    },
    cleanup() {
      return rm(root, { recursive: true, force: true });
    },
  };
}

async function createFakeClaudeCodeBinary(defaultLogin = false): Promise<{
  binaryPath: string;
  homePath: string;
  readCalls(): Promise<string[]>;
  readEnv(): Promise<string>;
  readArguments(): Promise<string[][]>;
  cleanup(): Promise<void>;
}> {
  const root = await mkdtemp(join(tmpdir(), "openadminos claude-test-"));
  const binaryPath = join(root, "claude");
  const homePath = join(root, "claude-home");
  const callsPath = join(root, "calls.txt");
  const envPath = join(root, "env.txt");
  const argumentsPath = join(root, "arguments.jsonl");
  const script = `#!/usr/bin/env node
const { appendFileSync, writeFileSync } = require("node:fs");
const args = process.argv.slice(2);
if (${defaultLogin} && process.env.CLAUDE_CONFIG_DIR) {
  console.error("Not logged in: different credential namespace");
  process.exit(1);
}
appendFileSync(${JSON.stringify(argumentsPath)}, JSON.stringify(args) + "\\n");
appendFileSync(${JSON.stringify(callsPath)}, args.join(" ") + "\\n");
writeFileSync(${JSON.stringify(envPath)}, Object.entries(process.env).map(([key, value]) => key + "=" + value).sort().join("\\n"));
if (args[0] === "--version") {
  console.log("2.1.201 (Claude Code)");
} else if (args[0] === "auth" && args[1] === "status") {
  console.log("Login method: test");
} else if (args.includes("--input-format")) {
  const input = require("node:fs").readFileSync(0, "utf8").trim();
  console.log(JSON.stringify({type: "result", subtype: "success", result: input}));
} else {
  if (args.includes("stream-json")) {
    for (const text of ["Hel", "Hello"]) {
      console.log(JSON.stringify({type: "assistant", message: {model: "claude-sonnet-5", content: [{type: "text", text}]}}));
    }
  }
  process.stdout.write(JSON.stringify({type: "result", subtype: "success", result: "Hello", message: {model: "claude-sonnet-5"}, total_cost_usd: 0.004, usage: {input_tokens: 3, cache_read_input_tokens: 7, cache_creation_input_tokens: 3, output_tokens: 2}}));
}
`;
  await writeFile(binaryPath, script, "utf8");
  await chmod(binaryPath, 0o755);
  return {
    binaryPath,
    homePath,
    async readCalls() {
      const text = await readFile(callsPath, "utf8");
      return text.trim().split(/\r?\n/).filter(Boolean);
    },
    async readArguments() {
      return (await readFile(argumentsPath, "utf8"))
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line));
    },
    async readEnv() {
      return await readFile(envPath, "utf8");
    },
    cleanup() {
      return rm(root, { recursive: true, force: true });
    },
  };
}
