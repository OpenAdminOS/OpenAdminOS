"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

import type { MobileNavItem } from "../MobileNav";
import { ArrowIcon } from "./icons";

export function NavMenu({ name, links }: { name: string; links: readonly MobileNavItem[] }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const menu = ref.current!;
    const dismiss = (event: Event) => {
      if (!menu.contains(event.target as Node)) menu.open = false;
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, []);

  return (
    <details
      ref={ref}
      name="landing-navigation"
      className="group relative"
      onKeyDown={(event) => {
        if (event.key === "Escape" && event.currentTarget.open) {
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg py-3 hover:text-brand-ink group-open:text-brand-ink [&::-webkit-details-marker]:hidden">
        {name}
        <svg
          aria-hidden
          className="size-3 transition-transform group-open:rotate-180"
          viewBox="0 0 12 12"
          fill="none"
        >
          <path d="m2 4 4 4 4-4" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </summary>
      <div className="absolute -left-4 top-full w-56 rounded-xl bg-brand-raised p-1.5 shadow-(--shadow-pop)">
        {links.map(({ label, href, external }) => (
          <Link
            key={href}
            href={href}
            target={external ? "_blank" : undefined}
            rel={external ? "noreferrer" : undefined}
            onClick={() => {
              ref.current!.open = false;
            }}
            className="flex items-center justify-between rounded-lg px-3 py-2.5 hover:bg-brand-hover hover:text-brand-ink"
          >
            {label}
            {external ? <ArrowIcon diagonal /> : null}
          </Link>
        ))}
      </div>
    </details>
  );
}
