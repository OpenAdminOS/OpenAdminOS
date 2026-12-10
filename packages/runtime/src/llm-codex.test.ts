import { mkdtemp, mkdir, readFile, writeFile, chmod, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { REDACTION_CATEGORIES, type RedactionCategories } from "@openadminos/agent-sdk";

import { createCodexProcessEnv, createCodexLlm, probeCodexLlm } from "./llm-codex.js";
import { CodexCliError } from "./codex-failure.js";
import { HostedRedactionSession, withHostedRedaction } from "./redaction.js";
import { CliWatchdogError } from "./cli-watchdog.js";

describe("createCodexProcessEnv", () => {
  it("keeps only CLI-required environment fields and CODEX_HOME", () => {
    const env = createCodexProcessEnv({
      source: {
        PATH: "/usr/local/bin:/usr/bin",
        HOME: "/Users/admin",
        HTTPS_PROXY: "http://proxy.example",
        NODE_EXTRA_CA_CERTS: "/certs/ca.pem",
        OPENAI_API_KEY: "sk-secret",
        AZURE_CLIENT_SECRET: "tenant-secret",
        OPENADMINOS_OLLAMA_URL: "http://192.168.1.10:11434",
      },
      overrides: {
        CODEX_HOME: "/Users/admin/.codex",
        OPENAI_API_KEY: "sk-override",
      },
    });

    assert.equal(env.PATH, "/usr/local/bin:/usr/bin");
    assert.equal(env.HOME, "/Users/admin");
    assert.equal(env.HTTPS_PROXY, "http://proxy.example");
    assert.equal(env.NODE_EXTRA_CA_CERTS, "/certs/ca.pem");
    assert.equal(env.CODEX_HOME, "/Users/admin/.codex");
    assert.equal(env.OPENAI_API_KEY, undefined);
    assert.equal(env.AZURE_CLIENT_SECRET, undefined);
    assert.equal(env.OPENADMINOS_OLLAMA_URL, undefined);
  });

  it("allows proxy, certificate, temp, and locale overrides", () => {
    const env = createCodexProcessEnv({
      source: {},
      overrides: {
        HTTP_PROXY: "http://proxy.example",
        SSL_CERT_FILE: "/certs/root.pem",
        TMPDIR: "/tmp/openadminos",
        LANG: "en_US.UTF-8",
      },
    });

    assert.deepEqual(env, {
      HTTP_PROXY: "http://proxy.example",
      LANG: "en_US.UTF-8",
      SSL_CERT_FILE: "/certs/root.pem",
      TMPDIR: "/tmp/openadminos",
      // Forced so the headless CLI can never open a GUI editor.
      EDITOR: process.platform === "win32" ? "cmd /c exit 0" : "/usr/bin/true",
      VISUAL: process.platform === "win32" ? "cmd /c exit 0" : "/usr/bin/true",
      CI: "1",
    });
  });
});

describe("codex child environment", () => {
  it("never lets the CLI open a GUI editor in front of the user", () => {
    const env = createCodexProcessEnv({ source: { PATH: "/usr/bin" } });
    // Without these the CLI falls back to the OS default handler, which on
    // Windows opens instructions.md in Notepad over the app.
    assert.ok(env.EDITOR && env.EDITOR.length > 0);
    assert.equal(env.VISUAL, env.EDITOR);
    assert.equal(env.CI, "1");
  });

  it("does not inherit an editor the user happens to have configured", () => {
    const env = createCodexProcessEnv({
      source: { PATH: "/usr/bin", EDITOR: "code --wait", VISUAL: "code --wait" },
    });
    assert.notEqual(env.EDITOR, "code --wait");
    assert.notEqual(env.VISUAL, "code --wait");
  });
});

describe("Codex sign-in detection", () => {
  for (const [label, status, exitCode, config] of [
    ["accepts a CLI ChatGPT login without auth.json", "Logged in using ChatGPT", 0, ""],
    ["accepts a CLI API-key login without auth.json", "API key configured - sk-***", 0, ""],
    ["rejects a stale auth.json when the CLI is signed out", "Not logged in", 1, ""],
    ["checks login for a provider requiring OpenAI auth", "Not logged in", 1,
      'model_provider = "custom"\n[model_providers.custom]\nrequires_openai_auth = true\n'],
  ] as const) {
    it(label, async () => {
      const root = await mkdtemp(join(tmpdir(), "codex-auth-probe-"));
      try {
        const binaryPath = await writeFakeCodex(root, `#!/usr/bin/env node
if (process.argv.includes('--version')) { console.log('codex-cli 0.100.0'); }
else if (process.argv.slice(2).join(' ') === 'login status') {
  console.error(${JSON.stringify(status)});
  process.exitCode = ${exitCode};
}
else { process.exit(99); }
`);
        await writeFile(join(root, "config.toml"), config);
        if (exitCode) await writeFile(join(root, "auth.json"), "{}");
        const probe = await probeCodexLlm({ binaryPath, homePath: root });
        assert.equal(probe.installed, true);
        assert.equal(probe.ready, exitCode === 0);
        if (exitCode) {
          assert.equal(probe.failure, "signed-out");
          assert.equal(probe.detail, "Codex CLI is signed out or its login is no longer valid. Run `codex login` in a terminal, then test the provider again in Settings. Not logged in");
        }
      } finally { await rm(root, { recursive: true, force: true }); }
    });
  }

  it("uses a profile's CLIProxyAPI provider without exposing its credentials in argv or status", async (t) => {
    const root = await mkdtemp(join(tmpdir(), "codex-custom-provider-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const token = "test-bearer";
    const originalKey = process.env.TEST_CODEX_PROVIDER_KEY;
    process.env.TEST_CODEX_PROVIDER_KEY = "test-provider-key";
    t.after(() => {
      if (originalKey === undefined) delete process.env.TEST_CODEX_PROVIDER_KEY;
      else process.env.TEST_CODEX_PROVIDER_KEY = originalKey;
    });
    const providerTable = `[model_providers.proxy]\nname = "CLIProxyAPI"\nwire_api = "responses"\nrequires_openai_auth = false\nexperimental_bearer_token = "${token}"\nenv_key = "TEST_CODEX_PROVIDER_KEY"\n`;
    await writeFile(join(root, "config.toml"),
      `profile = "work"\nmodel_provider = "openai"\n[profiles.work]\nmodel_provider = "proxy"\n${providerTable}[mcp_servers.private]\ncommand = "must-not-run"\n`);
    const binaryPath = await writeFakeCodex(root, `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("codex-cli 0.100.0"); }
else if (args[0] === "login") { console.error("Not logged in"); process.exitCode = 1; }
else if (args[0] === "exec") {
  const home = process.env.CODEX_HOME;
  const file = path.join(home, "config.toml");
  const text = JSON.stringify({ args, home, config: fs.readFileSync(file, "utf8"),
    hasEnvKey: process.env.TEST_CODEX_PROVIDER_KEY === "test-provider-key",
    homeMode: fs.statSync(home).mode & 0o777, configMode: fs.statSync(file).mode & 0o777 });
  console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text } }));
} else { process.exit(99); }
`);
    const probe = await probeCodexLlm({ binaryPath, homePath: root });
    assert.equal(probe.ready, true);
    assert.equal(probe.detail, "Connected via CLIProxyAPI");

    const llm = createCodexLlm({ binaryPath, homePath: root });
    const { text } = await llm.complete({ prompt: "Reply with ok." });
    const result = JSON.parse(text);
    assert.equal(result.config, `model_provider = "proxy"\n${providerTable}`);
    assert.ok(!result.args.includes("--ignore-user-config"));
    assert.ok(!result.args.join(" ").includes(token));
    assert.ok(!result.args.join(" ").includes("test-provider-key"));
    assert.equal(result.hasEnvKey, true);
    if (process.platform !== "win32") {
      assert.equal(result.homeMode, 0o700);
      assert.equal(result.configMode, 0o600);
    }
    await assert.rejects(stat(result.home), { code: "ENOENT" });
  });
});


it("reports a failed JSON turn through hosted redaction with empty stderr", async () => {
  const root = await mkdtemp(join(tmpdir(), "codex-failure-"));
  try {
    const script = `#!/usr/bin/env node
if (process.argv.includes('--version')) {
  console.log('codex-cli 0.100.0');
} else {
  process.stdin.resume();
  console.log('CLI diagnostic before the failed turn');
  console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Partial response content' } }));
  process.stdout.write(JSON.stringify({
    type: 'turn.failed',
    error: { message: 'HTTP 403: {"detail":"Workspace policy disabled Codex for ORG_1."}' }
  }));
  process.exitCode = 1;
}
`;
    let binaryPath = join(root, "codex");
    if (process.platform === "win32") {
      binaryPath += ".cmd";
      const folder = join(root, "node_modules/@openai/codex/bin");
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, "codex.js"), script);
      await writeFile(binaryPath, "@exit /b 99\r\n");
    } else {
      await writeFile(binaryPath, script);
      await chmod(binaryPath, 0o755);
    }
    const categories = Object.fromEntries(REDACTION_CATEGORIES.map(category => [category, true])) as RedactionCategories;
    const redaction = new HostedRedactionSession({ categories, redactSecrets: (text) => text });
    const llm = withHostedRedaction(createCodexLlm({ binaryPath, homePath: root }), redaction);
    await assert.rejects(llm.complete({ prompt: "Reply with a short greeting." }), (error) => {
      assert.ok(error instanceof CodexCliError);
      assert.equal(error.failure, "access-denied");
      assert.match(error.message, /Ask your workspace admin to allow Codex/);
      assert.doesNotMatch(error.message, /failed with code 1|ORG_1/);
      assert.match(error.detail, /Workspace policy disabled Codex for \[identifier redacted\]/);
      assert.match(error.detail, /CLI diagnostic before the failed turn/);
      assert.doesNotMatch(error.detail, /Partial response content/);
      return true;
    });
  } finally { await rm(root, { recursive: true, force: true }); }
});

it("isolates app completions from user hooks and tools while preserving the auth backend", async () => {
  const root = await mkdtemp(join(tmpdir(), "codex-isolation-"));
  try {
    const recordedImage = join(root, "image.json");
    const script = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const index = args.indexOf("-i");
if (index >= 0) {
  const image = args[index + 1];
  fs.writeFileSync(${JSON.stringify(recordedImage)}, JSON.stringify({
    path: image, data: fs.readFileSync(image).toString("base64"), mode: fs.statSync(image).mode & 0o777,
  }));
}
const prompt = fs.readFileSync(0, "utf8");
if (prompt === "Reject capture") process.exit(1);
const text=JSON.stringify({args,home:process.env.CODEX_HOME});
console.log(JSON.stringify({type:"item.completed",item:{type:"agent_message",text}}));
process.stdout.write(JSON.stringify({type:"turn.completed",usage:{input_tokens:100,cached_input_tokens:40,output_tokens:20}}));
`;
    let binaryPath = join(root, "codex");
    if (process.platform === "win32") {
      binaryPath += ".cmd";
      const folder = join(root, "node_modules/@openai/codex/bin");
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, "codex.js"), script);
      await writeFile(binaryPath, "@exit /b 99\r\n");
    } else { await writeFile(binaryPath, script); await chmod(binaryPath, 0o755); }
    await writeFile(join(root, "config.toml"), 'cli_auth_credentials_store = "keyring"\n[mcp_servers.private]\ncommand = "must-not-run"\n');
    const llm = createCodexLlm({ binaryPath, homePath: root });
    // codex exec --json sends the reply as one item.completed event, so callers do not stream it live.
    assert.equal(llm.streamsIncrementally, undefined);
    const response = await llm.complete({ prompt: 'Review supplied evidence only.' });
    assert.deepEqual(response.tokenUsage, { promptTokens: 100, completionTokens: 20, totalTokens: 120 });
    const chunks = [];
    for await (const chunk of llm.stream({ prompt: 'Review supplied evidence only.' })) chunks.push(chunk);
    assert.deepEqual(chunks.at(-1)?.tokenUsage, response.tokenUsage);
    const empty = await llm.complete({ prompt: "Review supplied evidence only.", images: [] });
    const textArgs = (result: string) => {
      const { args } = JSON.parse(result) as { args: string[] };
      // Each request creates a fresh work directory for the output file.
      args[args.indexOf("--output-last-message") + 1] = "last-message.txt";
      return args;
    };
    assert.deepEqual(textArgs(empty.text), textArgs(response.text));
    assert.ok(textArgs(response.text).includes("features.view_image=false"));
    assert.equal(textArgs(response.text).includes("-i"), false);
    assert.equal(await llm.acceptsImages?.(), true);
    for (const prompt of ["Describe the capture", "Reject capture"]) {
      const completion = llm.complete({ prompt, images: [{ mimeType: "image/png", base64: "c2FtcGxl" }] });
      if (prompt === "Reject capture") await assert.rejects(completion, CodexCliError);
      else {
        const { text } = await completion;
        assert.ok(textArgs(text).includes("features.view_image=true"));
        assert.ok(textArgs(text).includes("-i"));
      }
      const recorded = JSON.parse(await readFile(recordedImage, "utf8")) as { path: string; data: string; mode: number };
      assert.equal(recorded.data, "c2FtcGxl");
      if (process.platform !== "win32") assert.equal(recorded.mode, 0o600);
      await assert.rejects(stat(recorded.path), { code: "ENOENT" });
    }
    const captured = JSON.parse(response.text) as { args: string[]; home: string };
    assert.equal(captured.home, root);
    for (const arg of ['--ignore-user-config', '--ignore-rules', '--ephemeral', 'read-only', 'cli_auth_credentials_store="keyring"', 'project_doc_max_bytes=0', 'features.hooks=false', 'features.plugins=false', 'features.apps=false', 'features.shell_tool=false', 'features.multi_agent=false', 'web_search="disabled"']) assert.ok(captured.args.includes(arg), arg);
    assert.ok(!captured.args.includes('--dangerously-bypass-approvals-and-sandbox'));
  } finally { await rm(root, { recursive: true, force: true }); }
});

describe("Codex CLI watchdog", () => {
  for (const [mode, limits, stop] of [
    ["silent", { idleTimeoutMs: 500, timeoutMs: 60_000 }, "stalled"],
    ["chatty", { idleTimeoutMs: 60_000, timeoutMs: 1_000 }, "time-limit"],
    // No output at all, with the idle limit from the environment.
    ["quiet", { timeoutMs: 60_000 }, "stalled"],
  ] as const) {
    it(`ends a ${mode} CLI that never finishes with the ${stop} error and stops its process`, async () => {
      const root = await mkdtemp(join(tmpdir(), "codex-watchdog-"));
      const previous = process.env.OPENADMINOS_CODEX_IDLE_TIMEOUT_MS;
      if (mode === "quiet") process.env.OPENADMINOS_CODEX_IDLE_TIMEOUT_MS = "500";
      try {
        const pidsPath = join(root, "pids.txt");
        const script = `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
if (process.argv[2] === "--version") { console.log("codex-cli 0.200.0"); process.exit(0); }
appendFileSync(${JSON.stringify(pidsPath)}, process.pid + "\\n");
if (${JSON.stringify(mode)} !== "quiet") console.log(JSON.stringify({type: "thread.started"}));
setInterval(() => {
  if (${JSON.stringify(mode)} === "chatty") console.log(JSON.stringify({type: "item.updated", item: {type: "reasoning"}}));
}, 5);
// Never outlive a broken test run.
setTimeout(() => process.exit(3), 30_000);
`;
        const binaryPath = await writeFakeCodex(root, script);
        const llm = createCodexLlm({ binaryPath, homePath: root, ...limits });
        await assert.rejects(
          llm.complete({ prompt: "Review supplied evidence only." }),
          (error: unknown) =>
            error instanceof CliWatchdogError &&
            error.stop === stop &&
            error.message.startsWith("Codex CLI ") &&
            error.message.includes(stop === "stalled" ? "OPENADMINOS_CODEX_IDLE_TIMEOUT_MS" : "OPENADMINOS_CODEX_TIMEOUT_MS"),
        );
        const pids = (await readFile(pidsPath, "utf8")).trim().split(/\r?\n/).map(Number);
        for (const pid of pids) assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
      } finally {
        if (previous === undefined) delete process.env.OPENADMINOS_CODEX_IDLE_TIMEOUT_MS;
        else process.env.OPENADMINOS_CODEX_IDLE_TIMEOUT_MS = previous;
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});

describe("Codex CLI watchdog and a slow consumer", () => {
  it("does not count a stream consumer's pause as silence while the CLI keeps producing", async () => {
    const root = await mkdtemp(join(tmpdir(), "codex-slow-consumer-"));
    try {
      // 100 agent messages 10 ms apart, then a clean exit.
      const script = `#!/usr/bin/env node
if (process.argv[2] === "--version") { console.log("codex-cli 0.200.0"); process.exit(0); }
let parts = 0;
setInterval(() => {
  parts += 1;
  const line = JSON.stringify({type: "item.completed", item: {type: "agent_message", text: "x".repeat(parts)}}) + "\\n";
  if (parts < 100) process.stdout.write(line);
  else process.stdout.write(line, () => process.exit(0));
}, 10);
setTimeout(() => process.exit(3), 30_000);
`;
      const binaryPath = await writeFakeCodex(root, script);
      const llm = createCodexLlm({ binaryPath, homePath: root, idleTimeoutMs: 200, timeoutMs: 60_000 });
      const chunks: Array<{ accumulated: string; done: boolean }> = [];
      for await (const chunk of llm.stream({ prompt: "Review supplied evidence only." })) {
        // Hold the first chunk three times the idle limit while the CLI keeps writing.
        if (chunks.length === 0) await new Promise((resolve) => setTimeout(resolve, 600));
        chunks.push(chunk);
      }
      assert.equal(chunks.at(-1)?.done, true);
      assert.equal(chunks.at(-1)?.accumulated, "x".repeat(100));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

async function writeFakeCodex(root: string, script: string): Promise<string> {
  let binaryPath = join(root, "codex");
  if (process.platform === "win32") {
    binaryPath += ".cmd";
    const folder = join(root, "node_modules/@openai/codex/bin");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "codex.js"), script);
    await writeFile(binaryPath, "@exit /b 99\r\n");
  } else { await writeFile(binaryPath, script); await chmod(binaryPath, 0o755); }
  return binaryPath;
}
