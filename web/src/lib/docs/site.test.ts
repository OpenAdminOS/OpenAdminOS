import assert from "node:assert/strict";
import test from "node:test";

import { buildSearchIndex, docsHref, getAllDocsPages, htmlToText } from "./site";

for (const base of ["", "/docs"] as const) {
  test(`guide links and section anchors resolve under ${base || "/"}`, () => {
    const pages = getAllDocsPages(base);
    const byPath = new Map(pages.map((page) => [docsHref(base, page.route), page]));
    for (const page of pages) {
      for (const [, href = ""] of page.html.matchAll(/<a href="(#[^"]+|\/[^"]*)"[^>]*>/g)) {
        const [path, anchor] = href.split("#");
        const target = path ? byPath.get(path) : page;
        const message = `${page.source} links to ${href}`;
        assert.ok(target, message);
        if (anchor) assert.ok(target.html.includes(`id="${anchor}"`), message);
      }
    }
  });
}

test("illustrated guides keep full-size links, image dimensions and searchable captions", () => {
  const index = buildSearchIndex();
  const guides = new Set<string>();
  for (const page of getAllDocsPages()) {
    const shots = page.html.matchAll(/<a class="docs-shot" href="([^"]+)"[^>]*>(.*?)<\/a>/gs);
    for (const [, href = "", figure = ""] of shots) {
      guides.add(page.route);
      assert.match(href, /^\/(app|screenshots)\/[a-z0-9-]+\.webp$/);
      assert.ok(figure.includes(`<img src="${href}"`));
      assert.match(figure, /alt="[^"]+" width="[1-9]\d*" height="[1-9]\d*"/);
      const caption = htmlToText(figure);
      assert.ok(caption.length > 0);
      assert.doesNotMatch(caption, /Enlarge/);
      assert.ok(index.chunks.some((chunk) =>
        index.pages[chunk.p]?.r === page.route && chunk.x.includes(caption)
      ), `Missing caption in search for ${page.route}`);
    }
  }
  for (const route of [
    "", "features/runs", "features/schedules", "features/machines", "features/gateway",
    "trust-model/redaction", "trust-model/audit", "troubleshooting/models-and-search",
  ]) {
    assert.ok(guides.has(route), `Expected an illustrated guide at /${route}`);
  }
});
