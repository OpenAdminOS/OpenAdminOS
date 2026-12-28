import { BLOG_POSTS, blogPostPath } from "./blog/posts";
import { CHECKED, comparisons, hub } from "./compare/comparisons";

export const siteRoutes = [
  ["/", "2026-06-05"],
  ["/download", "2026-06-04"],
  ["/book", "2026-11-17"],
  ["/examples", "2026-07-04"],
  ["/registry", "2026-12-28"],
  ["/trust-model", "2026-06-02"],
  ["/use-cases/intune", "2026-12-28"],
  ["/blog", "2026-12-01"],
  ["/llm-providers", "2026-12-28"],
  ["/privacy", "2026-11-25"],
  ["/terms", "2026-06-04"],
  ["/legal-notice", "2026-06-04"],
  ["/benchmarks", "2026-08-31"],
  [hub.path, CHECKED],
  ...comparisons.map(({ slug }) => [`/compare/${slug}`, CHECKED] as const),
  ...BLOG_POSTS.map((post) => [blogPostPath(post), post.updatedAt] as const),
] as const;
