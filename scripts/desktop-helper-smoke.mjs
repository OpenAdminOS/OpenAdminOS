import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

export const desktopTools = [
  "desktop_batch", "desktop_capture", "desktop_clipboard", "desktop_file_dialog", "desktop_find",
  "desktop_focus", "desktop_invoke", "desktop_key", "desktop_launch", "desktop_list_apps",
  "desktop_list_displays", "desktop_list_processes", "desktop_list_windows", "desktop_read",
  "desktop_read_table", "desktop_scroll", "desktop_select", "desktop_shortcut", "desktop_snapshot",
  "desktop_type", "desktop_wait", "desktop_window",
];

export const initialize = {
  jsonrpc: "2.0", id: 1, method: "initialize", params: {
    protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "protocol-smoke", version: "1" },
  },
};

function within(promise, message, milliseconds = 3000) {
  let timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds); });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

function helperCommand(binary, args) {
  const executable = resolve(binary);
  if (process.platform === "darwin" && process.env.OAOS_MCP_SMOKE_ARCH === "x86_64") {
    return ["/usr/bin/arch", ["-x86_64", executable, ...args]];
  }
  return [executable, args];
}

function cleanEnvironment() {
  return Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => !["OAOS_MCP_TOOLS", "OAOS_MCP_EXCLUDE_TOOLS", "OAOS_MCP_AUDIT_LOG"].includes(key.toUpperCase())));
}

export async function withHelper(binary, args, run, environment = {}) {
  const env = { ...cleanEnvironment(), ...environment };
  const [command, commandArgs] = helperCommand(binary, args);
  const child = spawn(command, commandArgs, { stdio: ["pipe", "pipe", "inherit"], windowsHide: true, env });
  const exited = once(child, "close");
  void exited.catch(() => {});
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  child.stdin.on("error", () => {});

  function send(value) {
    child.stdin.write(JSON.stringify(value) + "\n");
  }

  async function reply(id, refusal) {
    for (;;) {
      const { value, done } = await output.next();
      assert.equal(done, false, "The helper exited before its response.");
      const message = JSON.parse(value);
      if (message.method === "notifications/oaos/event" && args.includes("--host")) continue;
      assert.equal(message.jsonrpc, "2.0");
      assert.equal(message.id, id);
      if (refusal) {
        assert.equal(message.error?.data?.code, refusal, JSON.stringify(message.error));
        assert.equal(typeof message.error?.message, "string");
      } else {
        assert.equal(message.error, undefined, JSON.stringify(message.error));
      }
      return message.result;
    }
  }

  try {
    await run({ send, reply: (id, refusal) => within(reply(id, refusal), `The helper did not reply to request ${id}.`, 5000) });
    child.stdin.end();
    assert.deepEqual(await within(exited, "The helper did not exit within 3 seconds of stdin closing."), [0, null]);
  } finally {
    if (child.exitCode === null) child.kill();
  }
}

export async function verifyStartup(binary, directory) {
  const run = flags => {
    const [command, args] = helperCommand(binary, flags);
    return promisify(execFile)(command, args, { timeout: 5000, windowsHide: true, env: cleanEnvironment() });
  };
  const { stdout } = await run(["--help"]);
  assert.match(stdout, /--tools .*--audit-log/);
  const grant = ["--tools", "desktop_list_windows"];
  const log = ["--audit-log", resolve(directory, "startup.jsonl")];
  for (const [flags, message] of [
    [[], /--tools/],
    [["serve", ...log], /--tools/],
    [["--tools", " , ", ...log], /--tools/],
    [[...grant, "--exclude-tools", "desktop_list_windows", ...log], /--tools/],
    [grant, /--audit-log/],
    [[...grant, "--audit-log", directory], /audit log/i],
    [["--host", ...grant, ...log], /--host cannot/],
  ]) {
    await assert.rejects(run(flags), error => {
      assert.equal(error.code, 2);
      assert.equal(error.stdout, "");
      assert.match(error.stderr.split("\n")[0], message);
      return true;
    });
  }
}

async function verifySharedAudit(binary, directory) {
  const path = resolve(directory, "shared.jsonl");
  const args = ["--tools", "desktop_snapshot", "--audit-log", path];
  const tools = ["desktop_invoke", "desktop_find"];
  const count = 30;
  await withHelper(binary, args, async first => {
    await withHelper(binary, args, async second => {
      const clients = [first, second];
      await Promise.all(clients.map(async client => {
        client.send(initialize);
        await client.reply(1);
        client.send({ jsonrpc: "2.0", method: "notifications/initialized" });
      }));
      for (let id = 2; id < 2 + count; id++) {
        await Promise.all(clients.map(async (client, index) => {
          client.send({ jsonrpc: "2.0", id, method: "tools/call", params: { name: tools[index] } });
          await client.reply(id, "unknown-tool");
        }));
      }
    });
  });
  const log = await readFile(path, "utf8");
  assert.ok(log.endsWith("\n"));
  const rows = log.trimEnd().split("\n").map(line => JSON.parse(line));
  assert.equal(rows.length, count * tools.length);
  assert.ok(rows.every(row => row.mode === "standalone" && row.ok === false && row.code === "unknown-tool"));
  for (const name of tools) assert.equal(rows.filter(row => row.tool === name).length, count);
}

export async function smokeStandalone(binary, name, tools = desktopTools) {
  const platform = name === "oaos-macos-mcp" ? "macos" : "windows";
  const version = process.env.OAOS_MCP_EXPECTED_VERSION ?? JSON.parse(readFileSync(
    new URL(`../packaging/desktop-mcp/${platform}/manifest.json`, import.meta.url), "utf8",
  )).version;
  const [command, args] = helperCommand(binary, ["--version"]);
  const { stdout } = await promisify(execFile)(command, args, { timeout: 3000, windowsHide: true });
  assert.equal(stdout.trim(), `${name} ${version}`);

  await withHelper(binary, ["--host"], async ({ send, reply }) => {
    send(initialize);
    await reply(1, "hello-required");
  });

  const directory = await mkdtemp(resolve(tmpdir(), "oaos-mcp-smoke-"));
  try {
    await verifyStartup(binary, directory);
    await verifySharedAudit(binary, directory);
    const audit = resolve(directory, "audit.jsonl");
    const restricted = ["--tools", "desktop_list_windows", "--audit-log", audit];
    const hello = { oaos: "hello", nonce: "A".repeat(43), blockedApps: [], parentPid: process.pid };
    await withHelper(binary, restricted, async ({ send, reply }) => {
      send(hello);
      await reply(null, "not-initialized");
    });
    await withHelper(binary, restricted, async ({ send, reply }) => {
      send(initialize);
      await reply(1);
      send({ jsonrpc: "2.0", method: "notifications/initialized" });
      send(hello);
      await reply(null, "invalid-request");
      send({ jsonrpc: "2.0", id: 2, method: "tools/call",
        params: { name: "desktop_list_apps", arguments: {}, _meta: { oaosNonce: hello.nonce } } });
      await reply(2, "unknown-tool");
    });
    const entry = JSON.parse(await readFile(audit, "utf8"));
    assert.equal(entry.mode, "standalone");
    assert.equal(entry.tool, "desktop_list_apps");
    assert.equal(entry.code, "unknown-tool");

    // An audit path can become unwritable after startup. Restoring it cannot
    // silently resume a session whose audit has failed.
    await withHelper(binary, [], async ({ send, reply }) => {
      send(initialize);
      await reply(1);
      send({ jsonrpc: "2.0", method: "notifications/initialized" });
      send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
      assert.deepEqual((await reply(2)).tools.map(tool => tool.name), ["desktop_list_windows"]);
      await rm(audit);
      await mkdir(audit);
      for (const id of [3, 4]) {
        send({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "desktop_find", arguments: {} } });
        await reply(id, "audit-log-unavailable");
        if (id === 3) await rm(audit, { recursive: true });
      }
    }, {
      OAOS_MCP_TOOLS: "desktop_list_windows,desktop_find",
      OAOS_MCP_EXCLUDE_TOOLS: "desktop_find",
      OAOS_MCP_AUDIT_LOG: audit,
    });

    for (const expected of [tools, ["desktop_list_windows"]]) {
      const args = ["--tools", expected.join(","), "--audit-log", audit];
      await withHelper(binary, args, async ({ send, reply }) => {
        send(initialize);
        const result = await reply(1);
        assert.equal(result.protocolVersion, "2025-06-18");
        assert.deepEqual(result.serverInfo, { name, version });
        assert.deepEqual(result.capabilities, { tools: {}, logging: {} });
        assert.equal(result.instructions.includes("desktop_focus"), expected.includes("desktop_focus"));
        send({ jsonrpc: "2.0", method: "notifications/initialized" });
        send({ jsonrpc: "2.0", id: 2, method: "ping" });
        assert.deepEqual(await reply(2), {});
        send({ jsonrpc: "2.0", id: 3, method: "tools/list" });
        const { tools } = await reply(3);
        assert.deepEqual(tools.map(({ name }) => name).sort(), expected);
        for (const { annotations } of tools) {
          for (const key of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"]) {
            assert.equal(typeof annotations?.[key], "boolean");
          }
        }
      });
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }

  console.log(`${name} passed strict host and standalone MCP smoke checks.`);
}
