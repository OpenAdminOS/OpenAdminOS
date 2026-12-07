import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const project = join(root, "apps/desktop/native/windows-mcp");
const output = join(root, "apps/desktop/electron/native/windows-mcp");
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

const restore = spawnSync("dotnet", ["restore", "OaosWindowsMcp.csproj", "--locked-mode", "-r", "win-x64", "-p:Configuration=Release"], {
  cwd: project,
  stdio: "inherit",
});
if (restore.status !== 0) process.exit(restore.status ?? 1);

const build = spawnSync("dotnet", ["publish", "OaosWindowsMcp.csproj", "-c", "Release", "-r", "win-x64", "--no-restore"], {
  cwd: project,
  stdio: "inherit",
});
if (build.status !== 0) process.exit(build.status ?? 1);

const published = join(project, "bin/Release/net10.0-windows/win-x64/publish", binary);
if (!existsSync(published)) {
  console.error("Windows MCP helper publish did not produce the executable. Check the .NET Native AOT toolchain.");
  process.exit(1);
}
mkdirSync(output, { recursive: true });
copyFileSync(published, join(output, binary));
console.log("Copied the Windows MCP helper into the Electron native resources.");
