import { spawn } from "node:child_process";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Builds the TinyASR helper and collects the English pack and language detector it ships with.
const commit = "c2e03f26442ab2e4b9e14c3919a85eede2f86d84";
const models = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/";
const bundled = [
  ["en-es-it-pt.tzf.gz", "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20"],
  ["tinylid.bin.gz", "40237963d6012b31ac8a62a3efe887f0a1a1a07ed6dd99bf0b3e48b739029876"],
];
const arch = process.argv[2] ?? process.arch;
if (arch !== process.arch) throw new Error("Build the speech helper on a runner matching the desktop target architecture.");

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const crate = path("../nova-asr/");
const vendor = join(crate, "vendor", "tinyasr");
const output = path("../build/nova-asr/");
const exe = process.platform === "win32" ? "openadminos-asr.exe" : "openadminos-asr";
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
async function run(command, args, options = {}) {
  const [code] = await once(spawn(command, args, { stdio: "inherit", ...options }), "exit");
  if (code !== 0) throw new Error(`${command} ${args[0]} failed (${code}).`);
}

const patch = readFileSync(join(crate, "keep-phrases.patch"), "utf8").replaceAll("\r\n", "\n");
const sourceId = `${commit}:${sha256(patch)}`;
const stamp = createHash("sha256").update(sourceId);
for (const file of [fileURLToPath(import.meta.url), join(crate, "Cargo.toml"), join(crate, "Cargo.lock"), join(crate, "src", "main.rs"), join(crate, "NOTICE")]) {
  stamp.update(readFileSync(file, "utf8").replaceAll("\r\n", "\n"));
}
const id = stamp.update(`${process.platform}/${arch}`).digest("hex");
const marker = join(output, "build-id");
const current = () => bundled.every(([name, hash]) => existsSync(join(output, name)) && sha256(readFileSync(join(output, name))) === hash)
  && existsSync(join(output, exe)) && existsSync(join(output, "NOTICE")) && existsSync(join(output, "tinyasr.LICENSE")) && existsSync(marker)
  && readFileSync(marker, "utf8") === `${id}\n${sha256(readFileSync(join(output, exe)))}\n`;
if (current()) {
  console.log(`Using the cached speech helper (${arch}).`);
  process.exit(0);
}

mkdirSync(output, { recursive: true });
rmSync(marker, { force: true });
const downloads = Promise.all(bundled.map(async ([name, hash]) => {
  const file = join(output, name);
  if (existsSync(file) && sha256(readFileSync(file)) === hash) return;
  const response = await fetch(models + name, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new Error(`${name} could not be downloaded (HTTP ${response.status}).`);
  const data = Buffer.from(await response.arrayBuffer());
  if (sha256(data) !== hash) throw new Error(`${name} does not match its pinned hash.`);
  writeFileSync(file, data);
}));
// A failure is reported when the build awaits the downloads.
downloads.catch(() => {});

const sourceMarker = join(vendor, ".commit");
if (!existsSync(sourceMarker) || readFileSync(sourceMarker, "utf8") !== sourceId) {
  const temporary = mkdtempSync(join(tmpdir(), "openadminos-asr-"));
  try {
    // The repository also holds every language pack, so fetch only the source files.
    const git = (...args) => run("git", ["-C", temporary, ...args]);
    await git("init", "-q");
    await git("remote", "add", "origin", "https://github.com/dkaraush/tinyasr.git");
    await git("sparse-checkout", "set", "--no-cone", "/Cargo.toml", "/LICENSE", "/README.md", "/src/", "/include/");
    await git("fetch", "-q", "--depth=1", "--filter=blob:none", "origin", commit);
    await git("-c", "core.autocrlf=false", "checkout", "-q", commit);
    writeFileSync(join(temporary, "keep-phrases.patch"), patch);
    await git("-c", "core.autocrlf=false", "apply", "keep-phrases.patch");
    rmSync(vendor, { recursive: true, force: true });
    mkdirSync(vendor, { recursive: true });
    for (const name of ["Cargo.toml", "LICENSE", "README.md", "src", "include"]) cpSync(join(temporary, name), join(vendor, name), { recursive: true });
    writeFileSync(sourceMarker, sourceId);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

const target = join(crate, "target");
await run("cargo", ["build", "--release", "--locked", "--jobs", "2"], {
  cwd: crate,
  env: {
    ...process.env, CARGO_TARGET_DIR: target,
    ...(process.platform === "darwin" ? { MACOSX_DEPLOYMENT_TARGET: "12.0" } : {}),
    // Do not require a separately installed Visual C++ runtime.
    ...(process.platform === "win32" ? { RUSTFLAGS: "-C target-feature=+crt-static" } : {}),
  },
});

await downloads;
copyFileSync(join(target, "release", exe), join(output, exe));
copyFileSync(join(vendor, "LICENSE"), join(output, "tinyasr.LICENSE"));
copyFileSync(join(crate, "NOTICE"), join(output, "NOTICE"));
writeFileSync(marker, `${id}\n${sha256(readFileSync(join(output, exe)))}\n`);
