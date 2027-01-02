"use client";

import Link from "next/link";
import { type KeyboardEvent, useRef, useState } from "react";

import { AppCrop, AppShot } from "./AppShot";
import { ArrowIcon } from "./icons";
import type { StageTone } from "./Stage";

// Focus on the actual device list, data destinations and assigned role on phones.
const phoneCrops = {
  "chat-transcript": { x: 740, y: 322, width: 1220 },
  connections: { x: 1536, y: 398, width: 802 },
  "agent-team": { x: 1090, y: 755, width: 1017 },
};

export interface TourItem {
  id: string;
  title: string;
  text: string;
  screen: keyof typeof phoneCrops;
  alt: string;
  tone: StageTone;
  link?: { href: string; label: string };
}

export function ProductTour({ items }: { items: readonly TourItem[] }) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [active, setActive] = useState(0);
  const current = items[active]!;
  const tones = [...new Set(items.map((item) => item.tone))];

  function onTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let target: number;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowRight":
        target = (active + 1) % items.length;
        break;
      case "ArrowUp":
      case "ArrowLeft":
        target = (active + items.length - 1) % items.length;
        break;
      case "Home":
        target = 0;
        break;
      case "End":
        target = items.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    setActive(target);
    tabRefs.current[target]?.focus();
  }

  return (
    <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,2fr)] lg:gap-12 xl:gap-16 [@media(scripting:none)]:grid-cols-1">
      <div
        role="tablist"
        aria-label="Admin tasks"
        aria-orientation="vertical"
        onKeyDown={onTabKeyDown}
        className="order-last border-b border-brand-line lg:order-first [@media(scripting:none)]:hidden"
      >
        {items.map((item, index) => {
          const selected = index === active;
          return (
            <button
              key={item.id}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`tour-tab-${item.id}`}
              aria-selected={selected}
              aria-controls="tour-tabpanel"
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(index)}
              className="group flex w-full items-center gap-4 border-t border-brand-line py-4 text-left aria-selected:border-brand-ink lg:py-6"
            >
              <span aria-hidden className="shrink-0 whitespace-nowrap font-mono text-xs text-brand-faint">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span
                className={`font-display text-[1.45rem] leading-tight transition-colors xl:text-[1.55rem] ${selected ? "text-brand-ink" : "text-brand-faint group-hover:text-brand-ink"}`}
              >
                {item.title}
              </span>
              {selected ? <span className="ml-auto"><ArrowIcon /></span> : null}
            </button>
          );
        })}
      </div>
      <div id="tour-tabpanel" role="tabpanel" tabIndex={0} aria-labelledby={`tour-tab-${current.id}`}>
        <div className="relative overflow-hidden rounded-[18px]">
          {tones.map((tone) => (
            <div
              key={tone}
              aria-hidden
              className={`stage stage-${tone} tour-layer ${tone === current.tone ? "is-active" : ""}`}
            />
          ))}
          <div className="relative z-10 grid px-3 pt-4 sm:px-8 sm:pt-10 xl:px-10 xl:pt-12">
            {items.map((item, index) => (
              <figure
                key={item.id}
                aria-hidden={index !== active}
                className={`tour-shot overflow-hidden rounded-t-[10px] bg-brand-raised shadow-(--shadow-frame) [grid-area:1/1] ${index === active ? "is-active" : ""}`}
              >
                <div className="hidden sm:block">
                  <AppShot screen={item.screen} alt={item.alt} className="block h-auto w-full" />
                </div>
                <div className="sm:hidden">
                  <AppCrop screen={item.screen} alt={item.alt} aspect="9 / 4" {...phoneCrops[item.screen]} />
                </div>
              </figure>
            ))}
          </div>
        </div>
        <div className="mt-5 grid">
          {items.map((item, index) => (
            <p
              key={item.id}
              aria-hidden={index !== active}
              inert={index !== active}
              className={`tour-copy text-base leading-7 text-brand-muted [grid-area:1/1] ${index === active ? "is-active" : ""}`}
            >
              {item.text}{" "}
              {item.link ? (
                <Link href={item.link.href} className="text-link">
                  {item.link.label}
                </Link>
              ) : null}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
