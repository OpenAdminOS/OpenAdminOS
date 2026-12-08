import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packagePath = join(root, "apps/desktop/native/macos-mcp");
const binaryName = "oaos-macos-mcp";
let options;
try {
  ({ values: options } = parseArgs({ options: {
    universal: { type: "boolean" },
    out: { type: "string" },
  } }));
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
const { universal, out } = options;
const outputDir = out ? resolve(out) : join(root, "apps/desktop/electron/native/macos-mcp");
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

rmSync(outputBinary, { force: true });

if (process.platform !== "darwin") {
  stop("Skipping macOS MCP helper build: not macOS.");
}

const swift = spawnSync("swift", ["--version"], { stdio: "ignore" });
if (swift.status !== 0) stop("Skipping macOS MCP helper build: Swift is unavailable.");

const args = ["build", "-c", "release", "--package-path", packagePath];
if (universal) args.push("--arch", "arm64", "--arch", "x86_64");
const build = spawnSync("swift", args, { stdio: "inherit" });

if (build.status !== 0) {
  process.exit(build.status ?? 1);
}

const nativePaths = [
  join(packagePath, ".build/release", binaryName),
  join(packagePath, ".build/arm64-apple-macosx/release", binaryName),
  join(packagePath, ".build/x86_64-apple-macosx/release", binaryName),
];
let candidates = nativePaths;
if (universal) {
  const binPath = spawnSync("swift", [...args, "--show-bin-path"], { encoding: "utf8" });
  const reportedPath = binPath.stdout?.trim().split(/\r?\n/).at(-1);
  // Never fall back to a single-architecture build left by an earlier invocation.
  candidates = [
    ...(binPath.status === 0 && reportedPath && isAbsolute(reportedPath)
      ? [join(reportedPath, binaryName)] : []),
    join(packagePath, ".build/apple/Products/Release", binaryName),
  ];
}
const builtBinary = candidates.find((candidate) => existsSync(candidate));

if (!builtBinary) {
  console.error(
    `macOS MCP helper build finished, but ${binaryName} was not created under ${packagePath}/.build.`,
  );
  process.exit(1);
}

mkdirSync(outputDir, { recursive: true });
copyFileSync(builtBinary, outputBinary);
console.log(`Copied macOS MCP helper to ${outputBinary}`);
