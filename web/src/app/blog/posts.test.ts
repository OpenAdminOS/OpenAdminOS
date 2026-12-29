import assert from "node:assert/strict";
import test from "node:test";

import { BLOG_POSTS, blogFaqSchema, blogPostUrl, getBlogPost } from "./posts";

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

test("the comparison article FAQ schema matches its visible questions", () => {
  const post = getBlogPost("microsoft-mcp-server-for-it-admins-vs-lokka-vs-openadminos");
  assert.ok(post);
  const start = post.blocks.findIndex(
    (block) => block.type === "heading" && block.level === 2 && block.text === "FAQ",
  );
  assert.ok(start >= 0);
  const section = post.blocks.slice(start + 1);
  const end = section.findIndex((block) => block.type === "heading" && block.level === 2);
  const questions = (end === -1 ? section : section.slice(0, end))
    .flatMap((block) => block.type === "heading" && block.level === 3 ? [block.text] : []);
  assert.ok(questions.length > 0);

  const schema = blogFaqSchema(post);
  assert.ok(schema);
  assert.equal(schema["@type"], "FAQPage");
  assert.equal(schema["@id"], `${blogPostUrl(post)}#faq`);
  assert.deepEqual(schema.mainEntity.map((question) => question.name), questions);
  for (const question of schema.mainEntity) {
    assert.equal(question["@type"], "Question");
    assert.equal(question.acceptedAnswer["@type"], "Answer");
    assert.ok(question.acceptedAnswer.text.length > 0);
    assert.doesNotMatch(question.acceptedAnswer.text, /`|\*\*/);
  }
});

test("a post without an FAQ has no FAQ schema", () => {
  const post = getBlogPost(fieldNoteSlug);
  assert.ok(post);
  assert.equal(blogFaqSchema(post), undefined);
});

test("FAQ answers combine paragraphs and lists and stop at the next section", () => {
  const post = getBlogPost(fieldNoteSlug);
  assert.ok(post);
  assert.deepEqual(blogFaqSchema({
    ...post,
    blocks: [
      { type: "heading", level: 2, id: "faq", text: "FAQ" },
      { type: "paragraph", text: "Section introduction" },
      { type: "heading", level: 3, id: "empty", text: "No answer?" },
      { type: "heading", level: 3, id: "question", text: "How does it work?" },
      { type: "paragraph", text: "Use **bold `code`** and [the guide](/guide)." },
      { type: "unordered-list", items: ["First **item**", "Second `item`"], sourceList: false },
      { type: "ordered-list", items: ["Read [more](/more)"], sourceList: false },
      { type: "paragraph", text: "Keep *emphasis* and <tags> as written." },
      { type: "heading", level: 2, id: "next", text: "Next section" },
      { type: "paragraph", text: "Outside the FAQ" },
      { type: "heading", level: 3, id: "outside", text: "Another question?" },
      { type: "paragraph", text: "Another answer" },
    ],
  }), {
    "@type": "FAQPage",
    "@id": `${blogPostUrl(post)}#faq`,
    mainEntity: [{
      "@type": "Question",
      name: "How does it work?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Use bold code and the guide. First item Second item Read more Keep *emphasis* and <tags> as written.",
      },
    }],
  });
  assert.equal(blogFaqSchema({
    ...post,
    blocks: [
      { type: "heading", level: 2, id: "faq", text: "FAQ" },
      { type: "heading", level: 3, id: "empty", text: "No answer?" },
    ],
  }), undefined);
});
