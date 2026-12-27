import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { tarGz, zip } from "./desktop-mcp-archives.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const templateDir = join(root, "packaging/desktop-mcp");
const nativeDir = join(root, "apps/desktop/native");
const defaultRepo = "OpenAdminOS/OpenAdminOS";
const repoUrl = (repo) => `https://github.com/${repo}`;
const semver = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const sha256 = /^[a-f0-9]{64}$/;
const schema = "https://static.modelcontextprotocol.io/schemas/2025-07-09/server.schema.json";
const publisherMeta = "io.modelcontextprotocol.registry/publisher-provided";
const targets = {
  "win-x64": { platform: "windows", binary: "oaos-windows-mcp.exe", extension: "zip" },
  "win-arm64": { platform: "windows", binary: "oaos-windows-mcp.exe", extension: "zip" },
  "macos-universal": { platform: "macos", binary: "oaos-macos-mcp", extension: "tar.gz", mode: 0o755 },
};
const configs = {
  tools: "OAOS_MCP_TOOLS",
  exclude_tools: "OAOS_MCP_EXCLUDE_TOOLS",
  audit_log: "OAOS_MCP_AUDIT_LOG",
};

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const readJson = (name) => {
  try {
    return JSON.parse(readFileSync(join(templateDir, name), "utf8"));
  } catch (error) {
    throw new Error(`${name}: ${error.message}`);
  }
};
const readTextAsset = (path) => Buffer.from(readFileSync(path, "utf8").replace(/\r\n/g, "\n"));
const releaseUrl = (repo, tag) => `${repoUrl(repo)}/releases/download/${encodeURIComponent(tag)}`;
const assetName = (platform, version, rid, extension) => `oaos-${platform}-mcp-${version}-${rid}.${extension}`;

function expectEqual(actual, expected, label) {
  try {
    assert.deepEqual(actual, expected);
  } catch (error) {
    throw new Error(`${label}: ${error.message}`);
  }
}

function checkBundle(manifest, platform, binary, toolNames) {
  const name = `${platform}/manifest.json`;
  const entry = `bin/${binary}`;
  expectEqual(Object.keys(manifest).sort(), [
    "author", "compatibility", "description", "display_name", "license", "manifest_version",
    "name", "repository", "server", "tools", "user_config", "version",
  ], `${name}: expected MCPB 0.4 fields`);
  const strings = (value, fields) => {
    for (const field of fields) assert.ok(typeof value[field] === "string" && value[field], `${name}: missing or invalid ${field}`);
  };
  assert.equal(manifest.manifest_version, "0.4", name);
  assert.equal(manifest.name, `oaos-${platform}-mcp`, name);
  strings(manifest, ["description", "display_name"]);
  assert.deepEqual(manifest.author, { name: "OpenAdminOS", url: repoUrl(defaultRepo) }, name);
  assert.deepEqual(manifest.repository, { type: "git", url: repoUrl(defaultRepo) }, name);
  assert.equal(manifest.license, "MIT", name);
  assert.deepEqual(manifest.compatibility, { platforms: [platform === "windows" ? "win32" : "darwin"] }, name);
  assert.deepEqual(manifest.server, {
    type: "binary",
    entry_point: entry,
    mcp_config: {
      command: "${__dirname}/" + entry,
      env: Object.fromEntries(Object.entries(configs).map(([key, env]) => [env, "${user_config." + key + "}"])),
    },
  }, name);
  assert.deepEqual(Object.keys(manifest.user_config).sort(), Object.keys(configs).sort(), name);
  for (const [key, input] of Object.entries(manifest.user_config)) {
    strings(input, ["title", "description"]);
    const { title, description, ...settings } = input;
    assert.deepEqual(settings, key === "exclude_tools"
      ? { type: "string", required: false, default: "" }
      : { type: "string", required: true }, `${name} ${key}`);
  }
  for (const tool of manifest.tools) {
    strings(tool, ["name", "description"]);
    assert.deepEqual(Object.keys(tool).sort(), ["description", "name"], name);
  }
  expectEqual(manifest.tools.map((tool) => tool.name).sort(), toolNames.sort(), `${name}: tool names differ from native catalog`);
}

function registryEntries(version, repo, tag, assets) {
  const url = releaseUrl(repo, tag);
  const packages = [];
  const archives = [];
  for (const [rid, { platform, extension }] of Object.entries(targets)) {
    const bundleName = assetName(platform, version, rid, "mcpb");
    const archiveName = assetName(platform, version, rid, extension);
    packages.push({
      registry_type: "mcpb",
      identifier: `${url}/${bundleName}`,
      version,
      transport: { type: "stdio" },
      ...(assets && { file_sha256: assets[bundleName].sha256 }),
    });
    archives.push({
      rid,
      url: `${url}/${archiveName}`,
      ...(assets && { file_sha256: assets[archiveName].sha256 }),
    });
  }
  return { packages, _meta: { [publisherMeta]: { archives } } };
}

function checkTemplates() {
  const csharp = "windows-mcp/src";
  const swift = "macos-mcp/Sources/OaosMacosMcp";
  const source = (path) => readFileSync(join(nativeDir, path), "utf8");
  const windowsVersion = source(`${csharp}/CliOptions.cs`).match(/const string Version = "([^"]+)"/)?.[1];
  const macosVersion = source(`${swift}/CliOptions.swift`).match(/static let version = "([^"]+)"/)?.[1];
  const windows = readJson("windows/manifest.json");
  const macos = readJson("macos/manifest.json");
  const registry = readJson("server.json");
  assert.ok(semver.test(windowsVersion), "Windows CliOptions.cs: missing or invalid version");
  for (const [path, version] of Object.entries({
    "macOS CliOptions.swift": macosVersion,
    "windows/manifest.json": windows.version,
    "macos/manifest.json": macos.version,
    "server.json": registry.version,
  })) {
    expectEqual(version, windowsVersion, `${path}: version differs from Windows CliOptions.cs`);
  }
  const names = (path, pattern) => [...source(path).matchAll(pattern)].map((match) => match[1]);
  checkBundle(windows, "windows", targets["win-x64"].binary, names(`${csharp}/ToolCatalog.cs`, /\["(desktop_\w+)"\]\s*=\s*new\(/g));
  checkBundle(macos, "macos", targets["macos-universal"].binary, names(`${swift}/Wire.swift`, /\("(desktop_\w+)",\s*"/g));
  assert.equal(registry.$schema, schema, "server.json: schema");
  assert.equal(registry.name, "io.github.OpenAdminOS/desktop-mcp", "server.json: name");
  assert.equal(registry.status, "active", "server.json: status");
  assert.ok(typeof registry.description === "string" && registry.description.length > 0 &&
    registry.description.length <= 100, "server.json: description must be 1–100 characters");
  assert.deepEqual(registry.repository, { url: repoUrl(defaultRepo), source: "github" }, "server.json: repository");
  const expected = registryEntries(windowsVersion, defaultRepo, `desktop-mcp-v${windowsVersion}`);
  expectEqual(registry.packages, expected.packages, "server.json: MCPB packages");
  expectEqual(registry._meta, expected._meta, "server.json: archive metadata");
  return { windows, macos, registry, version: windowsVersion };
}

function winget(version, url, assets) {
  const identity = `PackageIdentifier: OpenAdminOS.WindowsMcp\nPackageVersion: "${version}"\n`;
  const header = (schemaName) => `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${schemaName}.1.6.0.schema.json\n\n`;
  const footer = (type) => `ManifestType: ${type}\nManifestVersion: 1.6.0\n`;
  const installers = ["win-x64", "win-arm64"].map((rid) => {
    const filename = assetName("windows", version, rid, "zip");
    return `- Architecture: ${rid.slice(4)}
  InstallerUrl: ${url}/${filename}
  InstallerSha256: ${assets[filename].sha256.toUpperCase()}`;
  }).join("\n");
  return {
    "winget/OpenAdminOS.WindowsMcp.yaml": header("version") + identity + "DefaultLocale: en-US\n" + footer("version"),
    "winget/OpenAdminOS.WindowsMcp.installer.yaml": header("installer") + identity + `InstallerType: zip
NestedInstallerType: portable
NestedInstallerFiles:
- RelativeFilePath: oaos-windows-mcp.exe
  PortableCommandAlias: oaos-windows-mcp
Installers:
${installers}
` + footer("installer"),
    "winget/OpenAdminOS.WindowsMcp.locale.en-US.yaml": header("defaultLocale") + identity + `PackageLocale: en-US
Publisher: OpenAdminOS
PackageName: OpenAdminOS Windows MCP
License: MIT
ShortDescription: Native Windows desktop helper for MCP clients.
` + footer("defaultLocale"),
  };
}

function homebrew(version, url, repo, assets) {
  const filename = assetName("macos", version, "macos-universal", "tar.gz");
  return `class OaosMacosMcp < Formula
  desc "Native macOS desktop helper for MCP clients"
  homepage "${repoUrl(repo)}"
  url "${url}/${filename}"
  version "${version}"
  sha256 "${assets[filename].sha256}"
  license "MIT"

  depends_on :macos
  depends_on macos: :sonoma

  def install
    bin.install "oaos-macos-mcp"
  end

  test do
    assert_equal "oaos-macos-mcp ${version}", shell_output("#{bin}/oaos-macos-mcp --version").strip
  end
end
`;
}

function readBinary(path, rid) {
  try {
    if (!statSync(path).isFile()) throw new Error("expected a regular file");
    const bytes = readFileSync(path);
    if (!bytes.length) throw new Error("file is empty");
    if (rid === "win-x64" || rid === "win-arm64") {
      // Windows on ARM can run x64 binaries, so a smoke test alone cannot verify the archive label.
      const offset = bytes.length >= 64 && bytes.readUInt16LE(0) === 0x5a4d ? bytes.readUInt32LE(60) : 0;
      const machine = rid === "win-arm64" ? 0xaa64 : 0x8664;
      if (offset < 64 || offset + 6 > bytes.length || bytes.readUInt32LE(offset) !== 0x4550 ||
          bytes.readUInt16LE(offset + 4) !== machine) {
        throw new Error(`expected a ${rid} PE executable`);
      }
    }
    return bytes;
  } catch (error) {
    throw new Error(`--${rid} (${path}): ${error.message}`);
  }
}

function packageDryRun(options, templates) {
  const { version, repo = defaultRepo, tag = `desktop-mcp-v${version}`, out } = options;
  assert.ok(typeof version === "string" && semver.test(version), "--version must be a semantic version such as 0.1.0 or 0.1.0-rc.1");
  assert.equal(version, templates.version, `--version must match the native helper version (${templates.version})`);
  assert.ok(/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repo) && !repo.endsWith("/.") && !repo.endsWith("/.."),
    "--repo must be a GitHub owner/repo");
  assert.ok(/^[\w./-]+$/.test(tag) && tag.split("/").every((part) => part && part !== "." && part !== ".."),
    "--tag must be a non-empty GitHub tag name");
  assert.ok(out, "--out is required");
  const binaries = Object.fromEntries(Object.keys(targets).map((rid) => {
    assert.ok(options[rid], `--${rid} is required`);
    return [rid, readBinary(options[rid], rid)];
  }));
  const signing = Object.fromEntries(Object.entries(targets).map(([rid, { platform }]) => {
    const option = `${rid}-signing`;
    const status = options[option] ?? "unverified";
    assert.ok(["verified", "unsigned", "unverified"].includes(status), `--${option} must be verified, unsigned or unverified`);
    return [rid, {
      signature: status,
      notarization: platform === "windows" ? "not-applicable" : { verified: "accepted", unsigned: "not-requested", unverified: "unverified" }[status],
    }];
  }));

  const output = resolve(out);
  const license = { name: "LICENSE", bytes: readTextAsset(join(root, "LICENSE")) };
  const readme = { name: "README.md", bytes: readTextAsset(join(templateDir, "README.md")) };
  const assets = {};
  const write = (directory, filename, content) => {
    const path = join(output, directory, filename);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  };
  const writeArchive = (name, bytes) => {
    assets[name] = { sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length };
    write("assets", name, bytes);
  };

  for (const [rid, { platform, binary, extension, mode }] of Object.entries(targets)) {
    const executable = { name: binary, bytes: binaries[rid], mode };
    const encode = extension === "zip" ? zip : tarGz;
    writeArchive(assetName(platform, version, rid, extension), encode([executable, license, readme]));
    const manifest = { name: "manifest.json", bytes: Buffer.from(json({ ...templates[platform], version })) };
    writeArchive(assetName(platform, version, rid, "mcpb"), zip([manifest, { ...executable, name: `bin/${binary}` }, license]));
  }

  const sortedAssets = Object.keys(assets).sort();
  const sums = sortedAssets.map((name) => `${assets[name].sha256}  ${name}\n`).join("");
  write("assets", "SHA256SUMS.txt", sums);
  const url = releaseUrl(repo, tag);
  const registry = { ...templates.registry, version, repository: { url: repoUrl(repo), source: "github" }, ...registryEntries(version, repo, tag, assets) };
  for (const entry of [...registry.packages, ...registry._meta[publisherMeta].archives]) {
    assert.match(entry.file_sha256, sha256);
  }
  const channels = {
    ...winget(version, url, assets),
    "homebrew/Formula/oaos-macos-mcp.rb": homebrew(version, url, repo, assets),
    "mcp-registry/server.json": json(registry),
  };
  for (const [filename, content] of Object.entries(channels)) write("channels", filename, content);
  const summaryName = "dry-run-summary.json";
  write("channels", summaryName, json({
    dryRun: true, version, repo, tag,
    signing,
    assets: sortedAssets.map((name) => ({ name, ...assets[name] })),
    checksums: "assets/SHA256SUMS.txt",
    channels: [...Object.keys(channels), summaryName].sort(),
  }));
  console.log(`Wrote ${sortedAssets.length} dry-run archives and channel manifests to ${output}`);
}

try {
  const options = Object.fromEntries(["version", "out", "repo", "tag", ...Object.keys(targets).flatMap((rid) => [rid, `${rid}-signing`])]
    .map((key) => [key, { type: "string" }]));
  const { values } = parseArgs({ options: {
    ...options,
    check: { type: "boolean" },
    "dry-run": { type: "boolean" },
  } });
  if (values.check && Object.keys(values).length === 1) {
    // Preflight consumes this version after schema and catalog parity pass.
    console.log(checkTemplates().version);
  } else if (values["dry-run"] && !values.check) {
    packageDryRun(values, checkTemplates());
  } else {
    throw new Error("Use --check or --dry-run --version <version> --win-x64 <path> --win-arm64 <path> --macos-universal <path> --out <dir> [--repo <owner/repo>] [--tag <tag>]");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
