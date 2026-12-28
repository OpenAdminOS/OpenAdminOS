import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { renderInline } from "./inline";
import { BLOG_POSTS } from "./posts";

function markup(input: string, sourceList = false) {
  return renderToStaticMarkup(renderInline(input, sourceList));
}

test("inline code can appear in the label of a link inside bold text", () => {
  const html = markup("**Review [the `diff`](https://example.org/a_(b)) now**.");
  assert.match(html, /^<strong>Review <a href="https:\/\/example.org\/a_\(b\)"/);
  assert.match(html, /the <code [^>]+>diff<\/code><\/a> now<\/strong>\.$/);
});

test("internal links keep their query and fragment without the host", () => {
  for (const host of ["", "https://www.openadminos.com", "http://openadminos.com"]) {
    assert.match(markup(`[Guide](${host}/compare?via=blog#guides)`), /href="\/compare\?via=blog#guides"/);
  }
  assert.match(markup("[Docs](https://docs.openadminos.com/)"), /href="https:\/\/docs.openadminos.com\/"/);
});

test("unsafe schemes, network paths and raw HTML stay text", () => {
  for (const url of ["javascript:alert(1)", "data:text/html,test", "//example.org", "https://www.openadminos.com//example.org"]) {
    const input = `[click](${url})`;
    assert.equal(markup(input), input);
  }
  assert.equal(markup("<script>x</script>"), "&lt;script&gt;x&lt;/script&gt;");
});

test("backticked sources become links in source lists and stay code in prose", () => {
  for (const value of ["/registry", "/compare/lokka-alternatives", "/blog/microsoft-graph-and-ai-agents", "https://learn.microsoft.com/en-us/graph/"]) {
    const input = "`" + value + "`";
    assert.match(markup(input), /^<code /);
    assert.ok(markup(input, true).includes(`href="${value}"`));
  }
  assert.match(markup("[`/registry`](/registry)", true), /^<a [^>]+><code /);
});

test("API paths, unknown routes, endpoint URLs and examples remain code", () => {
  for (const value of [
    "/deviceManagement/managedDevices", "/blog/missing", "/fake", "/download now",
    "https://graph.microsoft.com/.default", "https://mcp.svc.cloud.microsoft/admin",
    "http://localhost", "javascript:alert(1)",
  ]) {
    assert.match(markup("`" + value + "`", true), /^<code /);
  }
});

test("the three-way post links its sources and has a related comparison", () => {
  const post = BLOG_POSTS.find(({ slug }) => slug.startsWith("microsoft-mcp-server-"));
  assert.ok(post);
  assert.ok(post.relatedLinks.some(({ href }) => href === "/compare"));
  const links = post.blocks.flatMap((block) =>
    block.type === "unordered-list" && block.sourceList
      ? block.items.map((item) => markup(item, block.sourceList))
      : [],
  );
  assert.ok(links.some((item) => item.includes('href="/download"')));
  assert.ok(links.some((item) => item.includes('href="https://lokka.dev/docs/faq"')));
});
