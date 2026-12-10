import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const project = join(root, "apps/desktop/native/windows-mcp");
let options;
try {
  ({ values: options } = parseArgs({ options: {
    rid: { type: "string", default: "win-x64" },
    out: { type: "string" },
  } }));
  if (!["win-x64", "win-arm64"].includes(options.rid)) {
    throw new Error("--rid must be win-x64 or win-arm64.");
  }
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
const { rid, out } = options;
const output = out ? resolve(out) : join(root, "apps/desktop/electron/native/windows-mcp");
const binary = "oaos-windows-mcp.exe";
const required = process.env.OPENADMINOS_REQUIRE_WINDOWS_MCP_HELPER === "1";

function skip(reason) {
  const message = `Skipping Windows MCP helper build: ${reason}.`;
  if (required) {
    console.error(message);
    process.exit(1);
  }
  console.log(message);
  process.exit(0);
}

rmSync(join(output, binary), { force: true });
if (process.platform !== "win32") skip("not Windows");
const sdk = spawnSync("dotnet", ["--version"], { cwd: project, encoding: "utf8" });
if (sdk.status !== 0 || !/^10\./.test(sdk.stdout.trim())) skip(".NET 10 SDK is unavailable on PATH");

const restore = spawnSync("dotnet", ["restore", "OaosWindowsMcp.csproj", "--locked-mode", "-r", rid, "-p:Configuration=Release"], {
  cwd: project,
  stdio: "inherit",
});
if (restore.status !== 0) process.exit(restore.status ?? 1);

const build = spawnSync("dotnet", ["publish", "OaosWindowsMcp.csproj", "-c", "Release", "-r", rid, "--no-restore"], {
  cwd: project,
  stdio: "inherit",
});
if (build.status !== 0) process.exit(build.status ?? 1);

const published = join(project, "bin/Release/net10.0-windows10.0.19041.0", rid, "publish", binary);
if (!existsSync(published)) {
  console.error("Windows MCP helper publish did not produce the executable. Check the .NET Native AOT toolchain.");
  process.exit(1);
}
mkdirSync(output, { recursive: true });
copyFileSync(published, join(output, binary));
console.log(out ? `Copied Windows MCP helper to ${join(output, binary)}` : "Copied the Windows MCP helper into the Electron native resources.");
