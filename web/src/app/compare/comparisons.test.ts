import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";

import { SITE_URL } from "../seo";
import sitemap from "../sitemap";
import { comparisonGraph, comparisons, hub } from "./comparisons";

test("the sitemap lists each comparison exactly once with its check date", () => {
  for (const path of [
    "/compare",
    "/compare/microsoft-mcp-server-for-it-admins",
    "/compare/security-copilot-agents-intune",
    "/compare/lokka-alternatives",
  ]) {
    const entries = sitemap().filter(({ url }) => url === SITE_URL + path);
    assert.equal(entries.length, 1, path);
    const expected = path === "/compare/security-copilot-agents-intune" ? "2027-01-02" : "2026-12-28";
    assert.deepEqual(entries[0]?.lastModified, new Date(expected));
    const page = comparisons.find(({ slug }) => `/compare/${slug}` === path);
    const webPage = comparisonGraph(page)["@graph"].find((node) => node["@type"] === "WebPage");
    assert.ok(webPage && "dateModified" in webPage);
    assert.equal(webPage.dateModified, expected, path);
  }
});

test("every marketing URL in llms.txt is in the sitemap or a static file", () => {
  const urls = new Set(sitemap().map(({ url }) => url));
  const links = readFileSync("public/llms.txt", "utf8").match(/https:\/\/www\.openadminos\.com\/\S*/g);
  assert.ok(links);
  for (const url of links) {
    const file = "public" + new URL(url).pathname;
    assert.ok(urls.has(url) || statSync(file, { throwIfNoEntry: false })?.isFile(), url);
  }
});

test("comparison metadata fits the page title and description limits", () => {
  for (const { title, description } of [hub, ...comparisons]) {
    assert.ok(title.length <= 60, title);
    assert.ok(description.length >= 120 && description.length <= 160, description);
  }
});

test("each FAQ graph uses the exact visible questions and answers", () => {
  for (const page of comparisons) {
    const graph = comparisonGraph(page)["@graph"];
    const faq = graph.find((node) => node["@type"] === "FAQPage");
    assert.ok(faq && "mainEntity" in faq);
    assert.deepEqual(
      faq.mainEntity.map((item) => [item.name, item.acceptedAnswer.text]),
      page.faq,
    );
    assert.ok(page.faq.length >= 3 && page.faq.length <= 4);
  }
});

test("new website files contain no em dashes", () => {
  for (const file of [
    "compare/comparisons.ts", "compare/comparisons.test.ts", "compare/page.tsx",
    "compare/[slug]/page.tsx", "blog/inline.tsx", "blog/inline.test.ts",
    "site-routes.ts", "DataTable.tsx",
  ]) {
    assert.doesNotMatch(readFileSync(`src/app/${file}`, "utf8"), /\u2014/, file);
  }
});
