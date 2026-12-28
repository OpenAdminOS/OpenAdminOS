"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

export interface MobileNavItem {
  href: string;
  label: string;
  external?: boolean;
  /** Shown as a button instead of a text link. */
  cta?: "primary" | "secondary";
  /** In the desktop header only from the xl breakpoint. The menu always lists it. */
  wideOnly?: boolean;
}

export function MobileNav({ items }: { items: readonly MobileNavItem[] }) {
  const [isOpen, setIsOpen] = useState(false);
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();

  function closeIfRouteWillNotChange(item: MobileNavItem) {
    if (item.external || item.href === pathname || item.href.startsWith("#")) setIsOpen(false);
  }

  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
        trigger.current?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  return (
    <div className="relative lg:hidden">
      <button
        ref={trigger}
        type="button"
        aria-controls={menuId}
        aria-expanded={isOpen}
        title={isOpen ? "Close menu" : "Open menu"}
        onClick={() => setIsOpen((current) => !current)}
        className="relative z-40 flex size-[40px] items-center justify-center rounded-[10px] border border-brand-line text-brand-ink transition-colors hover:bg-brand-hover"
      >
        <span className="sr-only">{isOpen ? "Close menu" : "Open menu"}</span>
        <span
          aria-hidden
          className="flex size-[16px] flex-col justify-center gap-[4px]"
        >
          <span
            className={`block h-px w-full bg-current transition ${
              isOpen ? "translate-y-[5px] rotate-45" : ""
            }`}
          />
          <span
            className={`block h-px w-full bg-current transition ${
              isOpen ? "opacity-0" : ""
            }`}
          />
          <span
            className={`block h-px w-full bg-current transition ${
              isOpen ? "-translate-y-[5px] -rotate-45" : ""
            }`}
          />
        </span>
      </button>

      {/* Header blur makes the header the containing block for fixed children. */}
      {isOpen && (
        <div
          aria-hidden="true"
          onClick={() => setIsOpen(false)}
          className="fixed inset-x-0 top-0 z-30 h-dvh cursor-default bg-transparent"
        />
      )}

      <nav
        id={menuId}
        aria-label="Mobile navigation"
        aria-hidden={!isOpen}
        className={`absolute right-0 top-[calc(100%+0.75rem)] z-40 w-[min(18rem,calc(100vw-48px))] origin-top-right max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-[14px] bg-brand-raised p-1.5 shadow-(--shadow-pop) transition ${
          isOpen
            ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
            : "pointer-events-none -translate-y-1 scale-[0.98] opacity-0"
        }`}
      >
        {items.map((item) => (
          <a
            key={item.href}
            href={item.href}
            target={item.external ? "_blank" : undefined}
            rel={item.external ? "noreferrer" : undefined}
            tabIndex={isOpen ? undefined : -1}
            onClick={() => closeIfRouteWillNotChange(item)}
            className={`block rounded-[10px] px-3 py-2.5 text-sm transition-colors ${
              item.cta === "primary"
                ? "mt-1 bg-brand-ink font-medium text-brand-on-ink hover:bg-brand-ink-hover"
                : item.cta === "secondary"
                  ? "mt-1 border border-brand-line-strong font-medium text-brand-ink hover:bg-brand-hover"
                  : "text-brand-muted hover:bg-brand-hover hover:text-brand-ink"
            }`}
          >
            {item.label}
          </a>
        ))}
      </nav>
    </div>
  );
}
