import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { crc32, gunzipSync, inflateRawSync } from "node:zlib";

const script = fileURLToPath(new URL("./package-desktop-mcp.mjs", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const version = run("--check").stdout.trim();
const targets = ["win-x64", "win-arm64", "macos-universal"];

function fixtures(context) {
  const temp = mkdtempSync(join(tmpdir(), "oaos-mcp-package-"));
  context.after(() => rmSync(temp, { recursive: true, force: true }));
  const inputs = {};
  const args = targets.flatMap((rid) => {
    inputs[rid] = Buffer.from(`synthetic executable for ${rid}\0\xff`, "latin1");
    if (rid.startsWith("win-")) {
      const header = Buffer.alloc(128);
      header.write("MZ");
      header.writeUInt32LE(80, 60);
      header.write("PE", 80);
      header.writeUInt16LE(rid === "win-arm64" ? 0xaa64 : 0x8664, 84);
      inputs[rid] = Buffer.concat([header, inputs[rid]]);
    }
    const path = join(temp, rid);
    writeFileSync(path, inputs[rid]);
    return [`--${rid}`, path];
  });
  const out = join(temp, "out");
  return { temp, out, inputs, args: ["--dry-run", "--out", out, ...args] };
}

function readZip(bytes) {
  const entries = {};
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  let directory = bytes.readUInt32LE(end + 16);
  const count = bytes.readUInt16LE(end + 10);
  for (let i = 0; i < count; i++) {
    assert.equal(bytes.readUInt32LE(directory), 0x02014b50);
    const method = bytes.readUInt16LE(directory + 10);
    const compressedSize = bytes.readUInt32LE(directory + 20);
    const size = bytes.readUInt32LE(directory + 24);
    const nameLength = bytes.readUInt16LE(directory + 28);
    const mode = bytes.readUInt32LE(directory + 38) >>> 16;
    const local = bytes.readUInt32LE(directory + 42);
    const name = bytes.toString("utf8", directory + 46, directory + 46 + nameLength);
    assert.equal(bytes.readUInt32LE(local), 0x04034b50);
    assert.equal(bytes.readUInt16LE(local + 8), method);
    assert.ok(method === 0 || method === 8, `unexpected ZIP method ${method}`);
    assert.equal(bytes.readUInt32LE(local + 18), compressedSize);
    assert.equal(bytes.readUInt32LE(local + 22), size);
    assert.equal(bytes.toString("utf8", local + 30, local + 30 + nameLength), name);
    const start = local + 30 + nameLength + bytes.readUInt16LE(local + 28);
    const raw = bytes.subarray(start, start + compressedSize);
    const content = method === 8 ? inflateRawSync(raw) : raw;
    assert.equal(content.length, size, name);
    assert.equal(crc32(content), bytes.readUInt32LE(local + 14), name);
    assert.equal(crc32(content), bytes.readUInt32LE(directory + 16), name);
    entries[name] = { content, mode: mode & 0o777 };
    directory += 46 + nameLength + bytes.readUInt16LE(directory + 30) + bytes.readUInt16LE(directory + 32);
  }
  assert.equal(directory, end);
  return entries;
}

function readTar(bytes) {
  const entries = {};
  const tar = gunzipSync(bytes);
  const field = (offset, length) => tar.toString("ascii", offset, offset + length).split("\0")[0];
  let offset = 0;
  while (tar[offset] !== 0) {
    assert.equal(field(offset + 257, 6), "ustar");
    const header = Buffer.from(tar.subarray(offset, offset + 512));
    header.fill(0x20, 148, 156);
    assert.equal(parseInt(field(offset + 148, 8), 8), header.reduce((sum, byte) => sum + byte, 0));
    const name = field(offset, 100);
    const mode = parseInt(field(offset + 100, 8), 8);
    const size = parseInt(field(offset + 124, 12), 8);
    offset += 512;
    entries[name] = { content: tar.subarray(offset, offset + size), mode };
    offset += Math.ceil(size / 512) * 512;
  }
  assert.deepEqual(tar.subarray(offset), Buffer.alloc(1024));
  return entries;
}

test("--check validates the checked-in versions, schemas and tool catalogs", () => {
  const result = run("--check");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout.trim(), /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
});

test("--dry-run builds deterministic archives and references their exact hashes", (context) => {
  const { out, args, inputs } = fixtures(context);
  const result = run(...args, "--version", version, "--repo", "Example/Helpers", "--tag", "test-mcp");
  assert.equal(result.status, 0, result.stderr);
  const names = readdirSync(join(out, "assets")).sort();
  const archives = names.filter((name) => name !== "SHA256SUMS.txt");
  assert.equal(archives.length, 6);
  const readAsset = (path) => readFileSync(join(out, "assets", path));
  const readChannel = (path) => readFileSync(join(out, "channels", path), "utf8");
  const sums = Object.fromEntries(archives.map((name) => [name, digest(readAsset(name))]));
  assert.equal(readAsset("SHA256SUMS.txt").toString(), archives.map((name) => `${sums[name]}  ${name}\n`).join(""));
  const url = "https://github.com/Example/Helpers/releases/download/test-mcp";
  const winget = readChannel("winget/OpenAdminOS.WindowsMcp.installer.yaml");
  const formula = readChannel("homebrew/Formula/oaos-macos-mcp.rb");
  const registry = JSON.parse(readChannel("mcp-registry/server.json"));
  const summary = JSON.parse(readChannel("dry-run-summary.json"));
  assert.deepEqual(summary.assets, archives.map((name) => ({ name, sha256: sums[name], size: readAsset(name).length })));
  assert.deepEqual(summary.signing, {
    "win-x64": { signature: "unverified", notarization: "not-applicable" },
    "win-arm64": { signature: "unverified", notarization: "not-applicable" },
    "macos-universal": { signature: "unverified", notarization: "unverified" },
  });
  assert.equal(registry.version, version);
  assert.equal(registry.packages.length, 3);

  for (const [index, rid] of targets.entries()) {
    const mac = rid === "macos-universal";
    const prefix = `oaos-${mac ? "macos" : "windows"}-mcp`;
    const base = `${prefix}-${version}-${rid}`;
    const binary = mac ? prefix : `${prefix}.exe`;
    const name = `${base}.${mac ? "tar.gz" : "zip"}`;
    const bundleName = `${base}.mcpb`;
    const portable = (mac ? readTar : readZip)(readAsset(name));
    const bundle = readZip(readAsset(bundleName));
    assert.deepEqual(Object.keys(portable).sort(), ["LICENSE", "README.md", binary].sort());
    assert.deepEqual(Object.keys(bundle).sort(), ["LICENSE", `bin/${binary}`, "manifest.json"].sort());
    assert.deepEqual(portable[binary].content, inputs[rid]);
    assert.deepEqual(bundle[`bin/${binary}`].content, inputs[rid]);
    const manifest = JSON.parse(bundle["manifest.json"].content);
    assert.equal(manifest.version, version);
    for (const key of ["tools", "audit_log"]) {
      assert.equal(manifest.user_config[key].required, true);
      assert.equal(Object.hasOwn(manifest.user_config[key], "default"), false);
    }
    assert.equal(manifest.user_config.exclude_tools.required, false);
    for (const name of ["desktop_element_at_point", "desktop_get_selection"]) {
      assert.equal(manifest.tools.some((tool) => tool.name === name), mac);
    }
    assert.ok(!manifest.tools.some((tool) => tool.name === "oaos/pick"));

    if (mac) {
      assert.equal(portable[binary].mode, 0o755);
      assert.equal(bundle[`bin/${binary}`].mode, 0o755);
      assert.ok(formula.includes(`url "${url}/${name}"\n  version "${version}"\n  sha256 "${sums[name]}"`));
    } else {
      assert.ok(winget.includes(`Architecture: ${rid.slice(4)}\n  InstallerUrl: ${url}/${name}\n  InstallerSha256: ${sums[name].toUpperCase()}`));
    }
    assert.deepEqual(registry.packages[index], {
      registry_type: "mcpb", identifier: `${url}/${bundleName}`, version,
      transport: { type: "stdio" }, file_sha256: sums[bundleName],
    });
    assert.deepEqual(registry._meta["io.modelcontextprotocol.registry/publisher-provided"].archives[index], {
      rid, url: `${url}/${name}`, file_sha256: sums[name],
    });
  }

  const repeat = run(...args, "--version", version, "--repo", "Example/Helpers", "--tag", "test-mcp");
  assert.equal(repeat.status, 0, repeat.stderr);
  for (const name of archives) assert.equal(digest(readAsset(name)), sums[name]);

  const signed = run(...args, "--version", version,
    "--win-x64-signing", "verified", "--win-arm64-signing", "unsigned", "--macos-universal-signing", "verified");
  assert.equal(signed.status, 0, signed.stderr);
  assert.deepEqual(JSON.parse(readChannel("dry-run-summary.json")).signing, {
    "win-x64": { signature: "verified", notarization: "not-applicable" },
    "win-arm64": { signature: "unsigned", notarization: "not-applicable" },
    "macos-universal": { signature: "verified", notarization: "accepted" },
  });
});

test("--dry-run rejects invalid versions and missing or empty binaries", (context) => {
  const { temp, args } = fixtures(context);
  const badVersion = run(...args, "--version", "v1.2");
  assert.notEqual(badVersion.status, 0);
  assert.match(badVersion.stderr, /--version must be a semantic version/);
  const otherVersion = run(...args, "--version", `${version.split("-")[0]}-different.version`);
  assert.notEqual(otherVersion.status, 0);
  assert.match(otherVersion.stderr, /--version must match the native helper version/);
  const badSigning = run(...args, "--version", version, "--macos-universal-signing", "true");
  assert.notEqual(badSigning.status, 0);
  assert.match(badSigning.stderr, /--macos-universal-signing must be verified, unsigned or unverified/);

  writeFileSync(join(temp, "win-arm64"), readFileSync(join(temp, "win-x64")));
  const wrongArchitecture = run(...args, "--version", version);
  assert.notEqual(wrongArchitecture.status, 0);
  assert.match(wrongArchitecture.stderr, /expected a win-arm64 PE executable/);

  rmSync(join(temp, "win-arm64"));
  const missing = run(...args, "--version", version);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /--win-arm64.*ENOENT/);

  writeFileSync(join(temp, "win-arm64"), "");
  const empty = run(...args, "--version", version);
  assert.notEqual(empty.status, 0);
  assert.match(empty.stderr, /--win-arm64.*file is empty/);
});
