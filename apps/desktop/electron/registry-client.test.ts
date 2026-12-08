import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  DEFAULT_REGISTRY_SOURCE,
  refreshRegistry,
  readCachedRegistry,
  validateRegistrySource,
} from "./registry-client.js";
import { entryToRegistrySummary } from "./state-helpers.js";

describe("registry source validation", () => {
  it("accepts and normalizes the official HTTPS source", () => {
    const result = validateRegistrySource(`${DEFAULT_REGISTRY_SOURCE}/`);

    assert.equal(result.sourceUrl, DEFAULT_REGISTRY_SOURCE);
    assert.equal(result.isOfficial, true);
    assert.equal(result.requiresTrustReview, false);
  });

  it("requires HTTPS for public sources", () => {
    assert.throws(
      () => validateRegistrySource("http://example.com/openadminos/agents"),
      /must use HTTPS/,
    );
  });

  it("rejects private and localhost sources unless the dev override is set", () => {
    assert.throws(
      () => validateRegistrySource("https://192.168.1.20/agents"),
      /Private or localhost/,
    );
    assert.throws(
      () => validateRegistrySource("http://localhost:4900/agents"),
      /OPENADMINOS_ALLOW_DEV_REGISTRY_SOURCE/,
    );

    assert.equal(
      validateRegistrySource("http://localhost:4900/agents", {
        allowDevSource: true,
      }).sourceUrl,
      "http://localhost:4900/agents",
    );
    assert.equal(
      validateRegistrySource("https://192.168.1.20/agents", {
        allowDevSource: true,
      }).sourceUrl,
      "https://192.168.1.20/agents",
    );
  });

  it("rejects credentials, query strings, fragments, and index.json paths", () => {
    assert.throws(
      () => validateRegistrySource("https://user:pass@example.com/agents"),
      /must not include credentials/,
    );
    assert.throws(
      () => validateRegistrySource("https://example.com/agents?branch=main"),
      /must not include query/,
    );
    assert.throws(
      () => validateRegistrySource("https://example.com/agents#main"),
      /must not include query/,
    );
    assert.throws(
      () => validateRegistrySource("https://example.com/agents/index.json"),
      /agent directory/,
    );
  });

  it("does not reuse cached agents from another source", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-registry-"));
    const originalFetch = globalThis.fetch;
    try {
      await mkdir(join(dir, "registry-cache"), { recursive: true });
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            schemaVersion: 1,
            agents: [registryEntry("agent-from-official")],
          }),
          { status: 200 },
        );

      const firstSource = "https://registry-one.example/agents";
      const official = await refreshRegistry(dir, firstSource);
      assert.equal(official.entries.length, 1);
      assert.equal(official.fromCache, false);

      globalThis.fetch = async () => {
        throw new Error("offline");
      };

      const cachedOfficial = await refreshRegistry(dir, firstSource);
      assert.equal(cachedOfficial.entries.length, 1);
      assert.equal(cachedOfficial.fromCache, true);

      const custom = await refreshRegistry(dir, "https://example.com/agents");
      assert.equal(custom.entries.length, 0);
      assert.equal(custom.fromCache, false);
      assert.match(custom.error ?? "", /offline/);
    } finally {
      globalThis.fetch = originalFetch;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("does not cache a custom index that fails entry validation", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-invalid-registry-"));
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            schemaVersion: 1,
            agents: [{ ...registryEntry("invalid-agent"), manifestSha256: "bad" }],
          }),
          { status: 200 },
        );
      const source = "https://registry-invalid.example/agents";
      const invalid = await refreshRegistry(dir, source);
      assert.equal(invalid.fromCache, false);
      assert.deepEqual(invalid.entries, []);
      assert.match(invalid.error ?? "", /manifest SHA-256 digest/);

      globalThis.fetch = async () => {
        throw new Error("offline");
      };
      const offline = await refreshRegistry(dir, source);
      assert.equal(offline.fromCache, false);
      assert.deepEqual(offline.entries, []);
    } finally {
      globalThis.fetch = originalFetch;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("returns cached entries and an error when the custom source returns HTTP 404", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-custom-registry-"));
    const originalFetch = globalThis.fetch;
    const source = "https://registry.example/agents";
    const entries = [registryEntry("custom-agent")];
    try {
      globalThis.fetch = async () => Response.json({ schemaVersion: 1, agents: entries });
      const live = await refreshRegistry(dir, source);
      assert.equal(live.error, null);
      assert.equal(live.fromCache, false);
      assert.deepEqual(live.entries, entries);

      globalThis.fetch = async () => new Response(null, { status: 404 });
      const cached = await refreshRegistry(dir, source);
      assert.equal(cached.fromCache, true);
      assert.deepEqual(cached.entries, entries);
      assert.match(cached.error ?? "", /HTTP 404/);
    } finally {
      globalThis.fetch = originalFetch;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("includes both RBAC agents in the official catalog and gates the hardener on its first compatible nightly", async () => {
    const indexText = readFileSync(findRepoFile("agents/index.json"), "utf8");
    const dir = await mkdtemp(join(tmpdir(), "openadminos-official-registry-"));
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (input) => {
        assert.equal(String(input), `${DEFAULT_REGISTRY_SOURCE}/index.json`);
        return new Response(indexText, { status: 200 });
      };

      const result = await refreshRegistry(dir, DEFAULT_REGISTRY_SOURCE);
      assert.equal(result.error, null);
      assert.ok(result.entries.some((entry) => entry.id === "intune-device-posture-auditor"));
      for (const id of ["intune-rbac-auditor", "intune-rbac-hardener"]) {
        const entry = result.entries.find((candidate) => candidate.id === id);
        assert.ok(entry, `Missing ${id} from the official catalog`);
        const earlierSummary = entryToRegistrySummary(entry, "0.8.2-nightly.20261204181020");
        assert.equal(earlierSummary.compatibility?.supported, id === "intune-rbac-auditor", id);
        const summary = entryToRegistrySummary(entry, "0.8.2-nightly.20261208120000");
        assert.equal(summary.compatibility?.supported, true, id);
      }
    } finally {
      globalThis.fetch = originalFetch;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("fetches the official HTTPS catalog without a signing key and reuses its source-bound cache", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-official-registry-"));
    const originalFetch = globalThis.fetch;
    const indexText = readFileSync(findRepoFile("agents/index.json"), "utf8");
    try {
      globalThis.fetch = async (input) => {
        assert.equal(String(input), `${DEFAULT_REGISTRY_SOURCE}/index.json`);
        return new Response(indexText, { status: 200 });
      };

      const live = await refreshRegistry(dir, DEFAULT_REGISTRY_SOURCE);
      assert.equal(live.fromCache, false);
      assert.equal(live.error, null);
      assert.ok(live.entries.length > 0);

      globalThis.fetch = async () => {
        throw new Error("offline");
      };
      const cached = await refreshRegistry(dir, DEFAULT_REGISTRY_SOURCE);
      assert.equal(cached.fromCache, true);
      assert.equal(cached.entries.length, live.entries.length);
    } finally {
      globalThis.fetch = originalFetch;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects invalid revisions and malformed manifest hashes without caching them", async () => {
    const originalFetch = globalThis.fetch;
    try {
      for (const candidate of [
        { schemaVersion: 1, agents: [registryEntry('test')] },
        { schemaVersion: 2, revision: 1, agents: [registryEntry('test')] },
        { schemaVersion: 1, revision: 1, agents: [{ ...registryEntry('test'), manifestSha256: 'invalid' }] },
      ]) {
        const dir = await mkdtemp(join(tmpdir(), 'invalid-registry-'));
        try {
          globalThis.fetch = async () => new Response(JSON.stringify(candidate), { status: 200 });
          const result = await refreshRegistry(dir, DEFAULT_REGISTRY_SOURCE);
          assert.deepEqual(result.entries, []);
          assert.ok(result.error);
          assert.equal(result.fromCache, false);
        } finally { await rm(dir, { recursive: true, force: true }); }
      }
    } finally { globalThis.fetch = originalFetch; }
  });

  it("rejects malformed cached entries even when their revision is valid", async () => {
    const dir = await mkdtemp(join(tmpdir(), "malformed-cache-"));
    try {
      await mkdir(join(dir, "registry-cache"));
      await writeFile(join(dir, "registry-cache", "index.json"), JSON.stringify({
        schemaVersion: 1, revision: 1, sourceUrl: DEFAULT_REGISTRY_SOURCE,
        cachedAt: new Date().toISOString(), agents: [{ ...registryEntry("bad"), manifestSha256: "bad" }],
      }));
      assert.deepEqual(readCachedRegistry(dir, DEFAULT_REGISTRY_SOURCE).entries, []);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("rejects an older official revision after a newer revision was cached", async () => {
    const dir = await mkdtemp(join(tmpdir(), "openadminos-registry-replay-"));
    const originalFetch = globalThis.fetch;
    const indexText = readFileSync(findRepoFile("agents/index.json"), "utf8");
    const index = JSON.parse(indexText) as { revision: number; agents: unknown[] };
    const newerRevision = index.revision + 1;
    try {
      await mkdir(join(dir, "registry-cache"), { recursive: true });
      await writeFile(
        join(dir, "registry-cache", "index.json"),
        `${JSON.stringify({
          schemaVersion: 1,
          revision: newerRevision,
          agents: index.agents,
          cachedAt: "2026-08-06T00:00:00.000Z",
          sourceUrl: DEFAULT_REGISTRY_SOURCE,
          signatureVerified: true,
        })}\n`,
        "utf8",
      );
      globalThis.fetch = async (input) => {
        assert.equal(String(input), `${DEFAULT_REGISTRY_SOURCE}/index.json`);
        return new Response(indexText, { status: 200 });
      };

      const result = await refreshRegistry(dir, DEFAULT_REGISTRY_SOURCE);
      assert.equal(result.fromCache, true);
      assert.equal(result.entries.length, index.agents.length);
      assert.match(result.error ?? "", /replay rejected/i);
    } finally {
      globalThis.fetch = originalFetch;
      await rm(dir, { recursive: true, force: true });
    }
  });
});

function registryEntry(slug: string) {
  return {
    id: slug,
    slug,
    name: "Test agent",
    description: "Test agent.",
    version: "1.0.0",
    mode: "read",
    category: "devices",
    tier: "agent",
    requiresEntraTier: "free",
    author: { name: "OpenAdminOS", verified: true },
    scopes: ["Device.Read.All"],
    minAppVersion: "0.0.0",
    manifestUrl: `${DEFAULT_REGISTRY_SOURCE}/${slug}/manifest.yaml`,
    manifestSha256: "0".repeat(64),
  };
}

function findRepoFile(relativePath: string): string {
  let current = process.cwd();
  while (true) {
    const candidate = join(current, relativePath);
    try {
      readFileSync(candidate);
      return candidate;
    } catch {
      const parent = join(current, "..");
      if (parent === current) throw new Error(`Unable to find ${relativePath}`);
      current = parent;
    }
  }
}
