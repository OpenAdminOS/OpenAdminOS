/**
 * Generates agents/index.json from agents/*\/manifest.yaml.
 *
 * Usage: node scripts/generate-registry-index.mjs [--base-url <url>]
 *
 * The base URL is the raw-content prefix used to build per-agent
 * manifestUrls. Defaults to the canonical GitHub raw URL for this repo.
 */

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { load as parseYaml } from "js-yaml";
import { tsImport } from "tsx/esm/api";

const { writeLimitsValidationIssue } = await tsImport("../packages/agent-sdk/src/write-limits.ts", import.meta.url);

const DEFAULT_BASE =
  "https://raw.githubusercontent.com/OpenAdminOS/OpenAdminOS/main";

const args = process.argv.slice(2);
const baseUrlIdx = args.indexOf("--base-url");
const baseUrl =
  baseUrlIdx >= 0 && args[baseUrlIdx + 1]
    ? args[baseUrlIdx + 1].replace(/\/$/, "")
    : DEFAULT_BASE;

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const agentsRoot = join(repoRoot, "agents");
const outPath = join(agentsRoot, "index.json");
const revisionPath = join(agentsRoot, "registry-revision.txt");
const SEMVER_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

const registryRevision = Number.parseInt(readFileSync(revisionPath, "utf8").trim(), 10);
if (!Number.isSafeInteger(registryRevision) || registryRevision < 1) {
  console.error("agents/registry-revision.txt must contain a positive integer.");
  process.exit(1);
}

function parseManifest(manifestPath) {
  const raw = parseYaml(readFileSync(manifestPath, "utf8"));
  const descriptor = raw?.descriptor ?? {};
  const skills = Array.isArray(raw?.skills) ? raw.skills : [];
  const limitsIssue = writeLimitsValidationIssue(descriptor.writeLimits, descriptor.mode ?? "read");
  if (limitsIssue) {
    throw new Error(`${manifestPath}: descriptor.${limitsIssue.path}: ${limitsIssue.message}`);
  }

  const scopes = new Set();
  for (const skill of skills) {
    const s = skill?.settings?.scopes;
    if (Array.isArray(s)) s.forEach((scope) => typeof scope === "string" && scopes.add(scope));
    if (skill?.format === "write") {
      const ws = skill?.settings?.scopes;
      if (Array.isArray(ws)) ws.forEach((scope) => typeof scope === "string" && scopes.add(scope));
    }
  }

  return {
    id: descriptor.id ?? "",
    slug: descriptor.id ?? "",
    name: descriptor.name ?? "",
    description: descriptor.description ?? "",
    ...(descriptor.changes ? { changes: descriptor.changes } : {}),
    version: descriptor.version ?? "1.0.0",
    mode: descriptor.mode ?? "read",
    category: descriptor.category ?? "devices",
    tier: descriptor.tier ?? "agent",
    requiresEntraTier: descriptor.requiresEntraTier ?? "free",
    author: {
      name: descriptor.author?.name ?? "unknown",
      handle: descriptor.author?.handle,
      verified: descriptor.author?.verified ?? false,
    },
    scopes: [...scopes],
    services: Array.isArray(descriptor.services) ? descriptor.services : [],
    minAppVersion: descriptor.minAppVersion ?? "",
    ...(Array.isArray(descriptor.connectors)
      ? { connectors: descriptor.connectors }
      : {}),
    ...(raw?.execution ? { execution: raw.execution } : {}),
    ...(descriptor.writeLimits ? { writeLimits: descriptor.writeLimits } : {}),
  };
}

const entries = readdirSync(agentsRoot)
  .map((entry) => join(agentsRoot, entry))
  .filter((p) => {
    try { return statSync(p).isDirectory(); } catch { return false; }
  })
  .filter((agentDir) => {
    try { return statSync(join(agentDir, "manifest.yaml")).isFile(); } catch { return false; }
  })
  .map((agentDir) => {
    const slug = agentDir.split(/[\\/]/).pop();
    const manifestPath = join(agentDir, "manifest.yaml");
    const manifestBytes = readFileSync(manifestPath);
    const manifest = parseManifest(manifestPath);
    return {
      ...manifest,
      manifestUrl: `${baseUrl}/agents/${slug}/manifest.yaml`,
      manifestSha256: createHash("sha256").update(manifestBytes).digest("hex"),
    };
  })
  .filter((e) => e.id.length > 0)
  .sort((a, b) => a.slug.localeCompare(b.slug));

const errors = [];
const seen = new Set();
for (const entry of entries) {
  if (seen.has(entry.slug)) errors.push(`duplicate slug: ${entry.slug}`);
  seen.add(entry.slug);
  if (!SEMVER_RE.test(entry.version)) {
    errors.push(`${entry.slug}: descriptor.version must be semver, got "${entry.version}"`);
  }
  if (!SEMVER_RE.test(entry.minAppVersion)) {
    errors.push(`${entry.slug}: descriptor.minAppVersion is required and must be semver, got "${entry.minAppVersion || "missing"}"`);
  }
  if (!entry.name || !entry.description) {
    errors.push(`${entry.slug}: descriptor.name and descriptor.description are required`);
  }
  if (!/^[a-f0-9]{64}$/.test(entry.manifestSha256)) {
    errors.push(`${entry.slug}: manifestSha256 must be a SHA-256 hex digest`);
  }
  if (!existsSync(join(agentsRoot, entry.slug, "README.md"))) {
    errors.push(`${entry.slug}: README.md is required`);
  }
}

if (errors.length > 0) {
  console.error("Registry index generation failed:");
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

// `revision` is deliberately explicit rather than time-based so index
// generation stays deterministic. The client remembers the highest
// cached revision and refuses older indexes. Force maintainers
// to bump it whenever the generated agent set changes.
if (existsSync(outPath)) {
  try {
    const previous = JSON.parse(readFileSync(outPath, "utf8"));
    if (
      previous?.revision === registryRevision &&
      JSON.stringify(previous.agents) !== JSON.stringify(entries)
    ) {
      console.error(
        "Registry entries changed without a revision bump. Increment agents/registry-revision.txt, then regenerate the index.",
      );
      process.exit(1);
    }
  } catch (error) {
    console.error(`Unable to compare the previous registry index: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

const index = {
  schemaVersion: 1,
  revision: registryRevision,
  agents: entries,
};

writeFileSync(outPath, JSON.stringify(index, null, 2) + "\n");
console.log(`Generated ${outPath} with ${entries.length} agent(s).`);
for (const e of entries) {
  console.log(`  ${e.tier === "dashboard" ? "dashboard" : "agent    "} ${e.mode === "write" ? "write" : "read "} ${e.slug}`);
}
