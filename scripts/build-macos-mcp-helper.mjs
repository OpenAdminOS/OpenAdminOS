import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packagePath = join(root, "apps/desktop/native/macos-mcp");
const binaryName = "oaos-macos-mcp";
const outputDir = join(root, "apps/desktop/electron/native/macos-mcp");
const outputBinary = join(outputDir, binaryName);
const requireHelper = process.env.OPENADMINOS_REQUIRE_MACOS_MCP_HELPER === "1";

function stop(message) {
  if (requireHelper) {
    console.error(message);
    process.exit(1);
  }
  console.log(message);
  process.exit(0);
}

mkdirSync(outputDir, { recursive: true });
rmSync(outputBinary, { force: true });

if (process.platform !== "darwin") {
  stop("Skipping macOS MCP helper build: not macOS.");
}

const swift = spawnSync("swift", ["--version"], { stdio: "ignore" });
if (swift.status !== 0) stop("Skipping macOS MCP helper build: Swift is unavailable.");

const build = spawnSync(
  "swift",
  ["build", "-c", "release", "--package-path", packagePath],
  { stdio: "inherit" },
);

if (build.status !== 0) {
  process.exit(build.status ?? 1);
}

const builtBinary = [
  join(packagePath, ".build/release", binaryName),
  join(packagePath, ".build/arm64-apple-macosx/release", binaryName),
  join(packagePath, ".build/x86_64-apple-macosx/release", binaryName),
].find((candidate) => existsSync(candidate));

if (!builtBinary) {
  console.error(
    `macOS MCP helper build finished, but ${binaryName} was not created under ${packagePath}/.build.`,
  );
  process.exit(1);
}

copyFileSync(builtBinary, outputBinary);
console.log(`Copied macOS MCP helper to ${outputBinary}`);
