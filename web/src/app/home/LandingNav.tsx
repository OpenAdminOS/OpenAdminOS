import Link from "next/link";

import { DOCS_URL, GITHUB_URL, ROADMAP_URL } from "../seo";
import { ThemeToggle } from "../ThemeToggle";
import { NavMenu } from "./NavMenu";

const product = [
  { label: "Product tour", href: "#tour" },
  { label: "Trust model", href: "/trust-model" },
  { label: "Model providers", href: "/llm-providers" },
  { label: "Intune use cases", href: "/use-cases/intune" },
];

const resources = [
  { label: "Documentation", href: DOCS_URL, external: true },
  { label: "Agent examples", href: "/examples" },
  { label: "Blog", href: "/blog" },
  { label: "Roadmap", href: ROADMAP_URL },
];

const registry = { label: "Registry", href: "/registry" };
const benchmarks = { label: "Benchmarks", href: "/benchmarks" };

export const landingLinks = [...product, registry, benchmarks, ...resources];

export function LandingNav() {
  return (
    <nav aria-label="Main" className="hidden flex-1 items-center text-sm font-medium lg:flex">
      <div className="ml-12 flex items-center gap-6 text-brand-muted xl:ml-16 xl:gap-8">
        <NavMenu name="Product" links={product} />
        {[registry, benchmarks].map(({ href, label }) => (
          <Link key={href} href={href} className="hover:text-brand-ink">
            {label}
          </Link>
        ))}
        <NavMenu name="Resources" links={resources} />
      </div>
      <div className="ml-auto flex items-center gap-2 xl:gap-3">
        <a
          href={GITHUB_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 rounded-lg py-2 hover:text-brand-muted"
        >
          <svg aria-hidden viewBox="0 0 24 24" className="size-[19px] fill-current">
            <path d="M12 .6A11.7 11.7 0 0 0 8.3 23.4c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.7-1.3-1.7-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.8 0-1.3.4-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11 11 0 0 1 5.8 0c2.2-1.5 3.2-1.2 3.2-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.8 1.2 3.1 0 4.5-2.7 5.5-5.3 5.8.4.4.8 1.1.8 2.2v3.2c0 .3.2.7.8.6A11.7 11.7 0 0 0 12 .6Z" />
          </svg>
          <span className="max-xl:sr-only">GitHub</span>
        </a>
        <ThemeToggle />
        <Link
          href="/book"
          className="rounded-lg border border-brand-line-strong px-4 py-2.5 leading-none hover:bg-brand-hover"
        >
          Book a demo
        </Link>
        <Link
          href="/download"
          className="flex items-center gap-2 rounded-lg bg-brand-ink px-4 py-2.5 leading-none text-brand-on-ink hover:bg-brand-ink-hover"
        >
          Download
          <svg
            aria-hidden
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            viewBox="0 0 20 20"
          >
            <path d="M10 2v11m-4-4 4 4 4-4M3 13v4h14v-4" />
          </svg>
        </Link>
      </div>
    </nav>
  );
}
