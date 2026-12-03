import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const origin = "https://www.openadminos.com";
const blogDirectory = "web/content/blog";
const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const publicDirectory = new URL("../public/", import.meta.url);

function git(...args) {
  return execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" });
}

// Blog slugs and statuses are top-level, single-line frontmatter scalars.
function frontmatterField(frontmatter, field) {
  const match = frontmatter.match(new RegExp(`^${field}:[ \\t]*(.*)$`, "m"));
  return match?.[1]
    .replace(/(?:^|[ \t]+)#.*$/, "")
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2");
}

function changedBlogUrls(base, head) {
  const paths = git(
    "diff", "--name-only", "-z", "--find-renames", "--diff-filter=AMR",
    base, head, "--", blogDirectory,
  );
  const urls = [];

  for (const path of paths.split("\0")) {
    if (!path.endsWith(".md")) continue;
    const markdown = git("show", `${head}:${path}`);
    const frontmatter = markdown.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m);
    if (!frontmatter || frontmatter.index !== 0) {
      throw new Error(`Missing frontmatter in ${path}`);
    }
    const status = frontmatterField(frontmatter[1], "status");
    if (status !== undefined && status !== "published") continue;

    const slug = frontmatterField(frontmatter[1], "slug");
    if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      throw new Error(`Missing or invalid blog slug in ${path}`);
    }
    urls.push(`${origin}/blog/${slug}`);
  }

  if (urls.length > 0) urls.push(`${origin}/blog`);
  return urls;
}

function canonicalUrl(value) {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url?.origin !== origin || url.protocol !== "https:" || url.username || url.password) {
    throw new Error(`Expected an absolute URL on ${origin}: ${value}`);
  }
  return url.href;
}

function readKey() {
  const files = readdirSync(publicDirectory).filter((file) => /^[0-9a-f]{32}\.txt$/.test(file));
  if (files.length !== 1) {
    throw new Error(`Expected one 32-character lowercase hex key file in web/public, found ${files.length}.`);
  }
  const [file] = files;
  const key = readFileSync(new URL(file, publicDirectory), "utf8").replace(/\r?\n$/, "");
  if (`${key}.txt` !== file) throw new Error(`IndexNow key content does not match ${file}.`);
  return key;
}

async function main(args) {
  const dryRun = args.includes("--dry-run");
  const inputs = args.filter((arg) => arg !== "--dry-run");
  let urls = inputs;
  if (inputs[0] === "--changed") {
    const [, base, head] = inputs;
    if (inputs.length !== 3 || !base || !head || base.startsWith("-") || head.startsWith("-")) {
      throw new Error("Usage: node web/scripts/indexnow.mjs --changed <baseSha> <headSha> [--dry-run]");
    }
    urls = changedBlogUrls(base, head);
  }

  const urlList = [...new Set(urls.map(canonicalUrl))];
  if (urlList.length === 0) {
    console.log("No blog changes to submit.");
    return;
  }

  const key = readKey();
  const payload = {
    host: new URL(origin).hostname,
    key,
    keyLocation: `${origin}/${key}.txt`,
    urlList,
  };
  if (dryRun) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  console.log(`Submitting URLs to IndexNow:\n${urlList.join("\n")}`);
  const response = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  console.log(`IndexNow HTTP ${response.status}`);
  if (!response.ok) throw new Error("IndexNow rejected the submission.");
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`IndexNow: ${error.message}`);
  process.exitCode = 1;
});
