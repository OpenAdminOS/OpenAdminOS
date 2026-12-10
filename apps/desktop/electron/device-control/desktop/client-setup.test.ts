import assert from "node:assert/strict";
import { test } from "node:test";
import { desktopMcpInstallUrl, desktopMcpSetupPermissions } from "./client-setup.js";

test("desktop MCP setup reports each permission and its holder", () => {
  assert.deepEqual(desktopMcpSetupPermissions("OpenAdminOS", true, false), {
    holder: "OpenAdminOS",
    screenRecording: "granted",
    accessibility: "not-granted",
  });
  assert.deepEqual(desktopMcpSetupPermissions("OpenAdminOS", false, true), {
    holder: "OpenAdminOS",
    screenRecording: "not-granted",
    accessibility: "granted",
  });
});

test("client install links preserve the helper path and only request read-only tools", () => {
  const command = String.raw`C:\Programme\OpenAdminOS Geräte\oaos-windows-mcp.exe`;
  const args = ["--tools", "desktop_list_windows,desktop_snapshot,desktop_find"];

  const vscode = new URL(desktopMcpInstallUrl("vscode", command));
  assert.equal(vscode.protocol, "vscode:");
  assert.equal(vscode.pathname, "mcp/install");
  assert.deepEqual(JSON.parse(decodeURIComponent(vscode.search.slice(1))), {
    name: "oaos-desktop", type: "stdio", command, args,
  });

  const cursor = new URL(desktopMcpInstallUrl("cursor", command));
  assert.equal(cursor.origin, "null");
  assert.equal(cursor.protocol, "cursor:");
  assert.equal(cursor.host, "anysphere.cursor-deeplink");
  assert.equal(cursor.pathname, "/mcp/install");
  assert.equal(cursor.searchParams.get("name"), "oaos-desktop");
  const config = cursor.searchParams.get("config");
  assert.ok(config);
  assert.deepEqual(JSON.parse(Buffer.from(config, "base64").toString("utf8")), { command, args });
});
