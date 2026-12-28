import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { buildDocsSite, parseSummary, slugify, stripHtmlComments } from "./docs-site-routes.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const summary = readFileSync(
  join(here, "..", "docs", "gitbook", "SUMMARY.md"),
  "utf8",
);
const site = buildDocsSite(parseSummary(summary));

test("public Markdown omits source comments and keeps visible confirmation markers", () => {
  const source = "# Heading\n\n<!-- Internal\nreview note -->\n[Link](./page.md)<!-- Inline note --> [to be confirmed]\n";
  assert.equal(stripHtmlComments(source), "# Heading\n\n\n[Link](./page.md) [to be confirmed]\n");
});

function routeFor(source) {
  return site.pages.find((page) => page.source === source)?.route;
}

function redirectFor(path) {
  return site.redirects.find((redirect) => redirect.source === path)
    ?.destination;
}

test("slugify matches GitBook group slugs", () => {
  assert.equal(slugify("Trust model"), "trust-model");
  assert.equal(slugify("Trust Model"), "trust-model");
  assert.equal(slugify("LLM provider matrix"), "llm-provider-matrix");
});

test("pages keep their published GitBook URLs", () => {
  assert.equal(routeFor("README.md"), "");
  assert.equal(
    routeFor("getting-started/installation.md"),
    "basics/installation",
  );
  assert.equal(routeFor("trust/local-first.md"), "trust-model/local-first");
  assert.equal(routeFor("features/local-models.md"), "features/local-models");
  assert.equal(routeFor("connectors/README.md"), "connectors/connectors");
  assert.equal(routeFor("agents/README.md"), "agents/agents");
  assert.equal(routeFor("generated/agents/mfa-gap-audit.md"), "agents/mfa-gap-audit");
  assert.equal(routeFor("generated/agent-catalog.md"), "agents/agent-catalog");
  assert.equal(
    routeFor("generated/agents/offboarding-agent.md"),
    "agents/offboarding-agent",
  );
  assert.equal(
    routeFor("generated/reference/llm-provider-matrix.md"),
    "developers/llm-provider-matrix",
  );
});

test("the public MFA audit page includes the account name guide before the reference", () => {
  const docs = join(here, "..", "docs", "gitbook");
  const guide = readFileSync(join(docs, "agents", "guides", "mfa-gap-audit.md"), "utf8").trim();
  const page = readFileSync(join(docs, "generated", "agents", "mfa-gap-audit.md"), "utf8");
  assert.match(guide, /Show account names/);
  assert.match(guide, /Hide account names/);
  assert.ok(page.includes(`${guide}\n\n## Classification`));
});

test("public guides omit app release numbers and channel-specific feature notices", () => {
  for (const { source } of site.pages) {
    const path = join(here, "..", "docs", "gitbook", source);
    const markdown = stripHtmlComments(readFileSync(path, "utf8"));
    assert.doesNotMatch(markdown, /\bOpenAdminOS[\s-]+(?:version\s+)?v?\d+\.\d+|\d+\.\d+\.\d+-nightly/i, source);
    assert.doesNotMatch(markdown, /^\|\s*Minimum app version\s*\|/im, source);
    if (source !== "getting-started/installation.md") {
      assert.doesNotMatch(markdown, /\bnightly\s+(?:builds?|releases?)\b|#nightly-builds/i, source);
    }
  }
});

test("old file-path and folder URLs redirect to the published URL", () => {
  assert.equal(
    redirectFor("getting-started/installation"),
    "basics/installation",
  );
  assert.equal(redirectFor("connectors"), "connectors/connectors");
  assert.equal(redirectFor("agents"), "agents/agents");
  assert.equal(redirectFor("basics"), "");
  assert.equal(redirectFor("basics/readme"), "");
  assert.equal(redirectFor("trust-model"), "trust-model/local-first");
  assert.equal(redirectFor("trust/local-first"), "trust-model/local-first");
  assert.equal(redirectFor("generated/agent-catalog"), "agents/agent-catalog");
  assert.equal(
    redirectFor("generated/reference/graph-scope-matrix"),
    "agents/graph-scope-matrix",
  );
  assert.equal(
    redirectFor("generated/agents/offboarding-agent"),
    "agents/offboarding-agent",
  );
  assert.equal(redirectFor("developers"), "developers/architecture");
  assert.equal(redirectFor("features"), "features/intune-chat");
  assert.equal(redirectFor("getting-started"), "basics/installation");
});

test("redirects never shadow a page", () => {
  const routes = new Set(site.pages.map((page) => page.route));
  for (const redirect of site.redirects) {
    assert.ok(
      !routes.has(redirect.source),
      `redirect shadows /${redirect.source}`,
    );
    assert.ok(
      routes.has(redirect.destination),
      `redirect to missing /${redirect.destination}`,
    );
  }
});

test("nested SUMMARY entries nest their URLs", () => {
  const nested = buildDocsSite(
    parseSummary(
      "## Guides\n\n- [Start](start.md)\n- [Setup](guides/setup.md)\n  - [Proxy](guides/proxy.md)\n",
    ),
  );
  assert.equal(
    nested.sections[0].pages[1].children[0].route,
    "guides/setup/proxy",
  );
});
