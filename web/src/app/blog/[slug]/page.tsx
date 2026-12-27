import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { MarketingShell } from "../../MarketingShell";
import {
  JsonLd,
  SITE_NAME,
  absoluteUrl,
  breadcrumbSchema,
  organizationSchema,
  pageMetadata,
  softwareApplicationSchema,
  webPageSchema,
  websiteSchema,
} from "../../seo";
import {
  BLOG_POSTS,
  type MarkdownBlock,
  blogPostPath,
  blogPostingSchema,
  getBlogPost,
} from "../posts";

interface BlogPostPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export function generateStaticParams() {
  return BLOG_POSTS.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({
  params,
}: BlogPostPageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = getBlogPost(slug);
  if (!post) return {};

  const metadata = pageMetadata({
    title: post.seoTitle,
    description: post.description,
    path: blogPostPath(post),
  });

  return {
    ...metadata,
    openGraph: {
      title: post.title,
      description: post.description,
      url: absoluteUrl(blogPostPath(post)),
      siteName: SITE_NAME,
      type: "article",
      publishedTime: post.publishedAt,
      modifiedTime: post.updatedAt,
      authors: [post.authorName],
      tags: post.keywords,
      images: [
        {
          url: absoluteUrl(post.imagePath),
          width: 1200,
          height: 630,
          alt: post.imageAlt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description: post.description,
      images: [absoluteUrl(post.imagePath)],
    },
  };
}

export default async function BlogPostPage({ params }: BlogPostPageProps) {
  const { slug } = await params;
  const post = getBlogPost(slug);
  if (!post) notFound();

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      organizationSchema(),
      websiteSchema(),
      softwareApplicationSchema(),
      webPageSchema({
        path: blogPostPath(post),
        name: post.title,
        description: post.description,
        dateModified: post.updatedAt,
      }),
      breadcrumbSchema([
        { name: "Home", path: "/" },
        { name: "Blog", path: "/blog" },
        { name: post.title, path: blogPostPath(post) },
      ]),
      blogPostingSchema(post),
    ],
  };

  return (
    <MarketingShell>
      <JsonLd data={structuredData} />

      <article className="mx-auto max-w-6xl">
        <Link
          href="/blog"
          className="text-sm text-brand-muted underline-offset-4 transition hover:text-brand-ink/75 hover:underline"
        >
          Blog
        </Link>

        <header className="mt-8 border-b border-brand-line pb-10">
          <div className="flex flex-wrap items-center gap-2 text-xs text-brand-muted">
            <span className="rounded-full border border-brand-line bg-brand-surface px-2 py-1 font-medium text-brand-muted">
              {post.category}
            </span>
            <span>{post.authorName}</span>
            <span aria-hidden="true">/</span>
            <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
            <span aria-hidden="true">/</span>
            <span>{post.readingTime}</span>
          </div>
          <h1 className="font-display mt-5 max-w-4xl text-balance text-[2.6rem] leading-[1.05] text-brand-ink sm:text-[4rem]">
            {post.title}
          </h1>
          <p className="mt-5 max-w-3xl text-base leading-7 text-brand-muted sm:text-lg">
            {post.description}
          </p>
          <img
            src={post.imagePath}
            alt={post.imageAlt}
            width="1200"
            height="630"
            className="mt-8 aspect-[1200/630] w-full rounded-[14px] border border-brand-line bg-brand-surface object-cover"
            loading="eager"
            fetchPriority="high"
          />
        </header>

        <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0">
            <section
              aria-labelledby="takeaways-heading"
              className="rounded-[14px] border border-brand-line-strong bg-brand-surface p-5"
            >
              <h2
                id="takeaways-heading"
                className="text-sm font-medium text-brand-faint"
              >
                Short version
              </h2>
              <ul className="mt-4 space-y-3 text-sm leading-6 text-brand-muted">
                {post.takeaways.map((takeaway) => (
                  <li key={takeaway} className="flex gap-3">
                    <span
                      aria-hidden="true"
                      className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-faint"
                    />
                    <span>{renderInline(takeaway)}</span>
                  </li>
                ))}
              </ul>
            </section>

            <div className="mt-10 space-y-8 text-brand-muted">
              {post.blocks.map((block, index) => renderBlock(block, index))}
            </div>

            <section className="mt-12 rounded-[14px] border border-brand-line bg-brand-surface p-5">
              <h2 className="text-sm font-medium text-brand-faint">
                About the author
              </h2>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-brand-muted">
                {post.authorName} publishes practical notes for Microsoft 365
                and Intune administrators building local-first agent workflows
                with explicit Graph permissions, provider boundaries, and
                write-confirmation gates.
              </p>
            </section>

            <footer className="mt-12 border-t border-brand-line pt-8">
              <h2 className="text-sm font-medium text-brand-faint">
                Related
              </h2>
              <div className="mt-4 flex flex-wrap gap-3">
                {post.relatedLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="rounded-[10px] border border-brand-line bg-brand-surface px-3 py-2 text-sm text-brand-muted transition hover:border-brand-line-strong hover:text-brand-ink"
                  >
                    {link.label}
                  </Link>
                ))}
              </div>
            </footer>
          </div>

          <aside className="self-start lg:sticky lg:top-6">
            <div className="rounded-[14px] border border-brand-line bg-brand-surface p-4">
              <h2 className="text-sm font-medium text-brand-ink">
                In this article
              </h2>
              <nav aria-label="Article sections" className="mt-4">
                <ol className="space-y-2">
                  {post.headingLinks.map((heading) => (
                    <li key={heading.id}>
                      <a
                        href={`#${heading.id}`}
                        className="block text-sm leading-5 text-brand-muted underline-offset-4 transition hover:text-brand-ink hover:underline"
                      >
                        {heading.text}
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>
              <div className="mt-5 border-t border-brand-line pt-4">
                <p className="text-sm font-medium text-brand-faint">
                  Primary query
                </p>
                <p className="mt-2 font-mono text-xs leading-5 text-brand-muted">
                  {post.primaryKeyword}
                </p>
              </div>
            </div>
          </aside>
        </div>
      </article>
    </MarketingShell>
  );
}

function renderBlock(block: MarkdownBlock, index: number) {
  switch (block.type) {
    case "heading":
      if (block.level === 2) {
        return (
          <h2
            key={`${block.id}-${index}`}
            id={block.id}
            className="font-display scroll-mt-24 pt-4 text-[1.85rem] leading-tight text-brand-ink"
          >
            {block.text}
          </h2>
        );
      }

      return (
        <h3
          key={`${block.id}-${index}`}
          id={block.id}
          className="font-display scroll-mt-24 pt-2 text-[1.4rem] leading-tight text-brand-ink"
        >
          {block.text}
        </h3>
      );
    case "paragraph":
      return (
        <p key={index} className="max-w-3xl text-base leading-7 text-brand-muted">
          {renderInline(block.text)}
        </p>
      );
    case "image":
      return (
        <figure key={index} className="max-w-3xl py-2 sm:py-4">
          <a href={block.src} className="block rounded-[14px]">
            <img
              src={block.src}
              alt={block.alt}
              width={block.width}
              height={block.height}
              loading="lazy"
              decoding="async"
              className="block h-auto w-full rounded-[14px] border border-brand-line bg-brand-surface"
            />
          </a>
          {block.caption && (
            <figcaption className="mt-3 text-sm leading-6 text-brand-faint">
              {block.caption}
            </figcaption>
          )}
        </figure>
      );
    case "unordered-list":
      return (
        <ul key={index} className="max-w-3xl space-y-2 text-base leading-7 text-brand-muted">
          {block.items.map((item) => (
            <li key={item} className="flex gap-3">
              <span
                aria-hidden="true"
                className="mt-3 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-faint"
              />
              <span>{renderInline(item)}</span>
            </li>
          ))}
        </ul>
      );
    case "ordered-list":
      return (
        <ol
          key={index}
          className="max-w-3xl list-decimal space-y-2 pl-5 text-base leading-7 text-brand-muted marker:font-mono marker:text-brand-muted"
        >
          {block.items.map((item) => (
            <li key={item} className="pl-2">
              {renderInline(item)}
            </li>
          ))}
        </ol>
      );
    case "quote":
      return (
        <blockquote
          key={index}
          className="max-w-3xl border-l-2 border-brand-line-strong pl-4 text-base leading-7 text-brand-muted"
        >
          {renderInline(block.text)}
        </blockquote>
      );
    case "table":
      return (
        <div key={index} className="overflow-x-auto rounded-[14px] border border-brand-line bg-brand-surface">
          <table className="min-w-full border-collapse text-left text-sm">
            <thead className="bg-brand-raised text-brand-ink">
              <tr>
                {block.headers.map((header) => (
                  <th
                    key={header}
                    scope="col"
                    className="border-b border-brand-line px-4 py-3 font-semibold"
                  >
                    {renderInline(header)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-ink/10">
              {block.rows.map((row, rowIndex) => (
                <tr key={`${row.join("-")}-${rowIndex}`} className="align-top">
                  {row.map((cell, cellIndex) => (
                    <td key={`${cell}-${cellIndex}`} className="px-4 py-3 leading-6 text-brand-muted">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

function renderInline(text: string): ReactNode {
  const parts = text.split(/(`[^`]+`)/g);

  return parts.map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={`${part}-${index}`}
          className="rounded border border-brand-line-strong bg-brand-raised px-1 py-0.5 font-mono text-[0.9em] text-brand-ink/76"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    return part;
  });
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}
