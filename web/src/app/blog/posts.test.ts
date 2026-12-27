import assert from "node:assert/strict";
import test from "node:test";

import { BLOG_POSTS, getBlogPost } from "./posts";

const fieldNoteSlug = "from-the-intune-portal-to-natural-language";

test("the Intune portal article includes the BitLocker screenshot", () => {
  const post = getBlogPost(fieldNoteSlug);
  assert.ok(post);

  const image = post.blocks.find((block) => block.type === "image");
  assert.ok(image);
  assert.equal(image.src, `/blog/images/${fieldNoteSlug}/bitlocker-query-example.webp`);
  assert.equal(image.alt, "OpenAdminOS Chat answering the BitLocker question: a table of devices with user, encryption state, compliance and last sync, followed by a cross-check against the Intune BitLocker compliance policy and a bottom line.");
  assert.equal(image.caption, "The answer in OpenAdminOS, from my test tenant. Open the image for the full-size screenshot.");
  assert.ok(image.width > 0);
  assert.ok(image.height > 0);
});

test("existing blog posts retain their editorial byline", () => {
  const editorialPosts = BLOG_POSTS.filter((post) => post.slug !== fieldNoteSlug);
  assert.ok(editorialPosts.length > 0);
  for (const post of editorialPosts) {
    assert.equal(post.authorName, "OpenAdminOS editorial", post.slug);
  }
});
