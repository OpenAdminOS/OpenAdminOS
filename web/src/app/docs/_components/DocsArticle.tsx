"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { DocsScreenshot, moveLens } from "./DocsScreenshot";

/** Enhance the prebuilt Markdown without replacing its links or images. */
export function DocsArticle({ html }: { html: string }) {
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const [screenshot, setScreenshot] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const timers = new Set<ReturnType<typeof setTimeout>>();

    function onClick(event: MouseEvent) {
      const target = event.target as HTMLElement | null;

      const copy = target?.closest<HTMLButtonElement>("button[data-copy]");
      if (copy) {
        const code =
          copy.parentElement?.querySelector("pre")?.textContent ?? "";
        // The Clipboard API exists only in secure contexts.
        const write = navigator.clipboard
          ? navigator.clipboard.writeText(code)
          : Promise.reject(new Error("Clipboard unavailable"));
        write.then(
          () => {
            copy.textContent = "Copied";
          },
          () => {
            copy.textContent = "Copy failed";
          },
        );
        const timer = setTimeout(() => {
          copy.textContent = "Copy";
          timers.delete(timer);
        }, 1600);
        timers.add(timer);
        return;
      }

      const link = target?.closest<HTMLAnchorElement>("a[data-docs-link], a.docs-shot");
      if (
        link &&
        event.button === 0 &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey
      ) {
        const image = link.querySelector("img");
        if (image) {
          if (!image.naturalWidth) return;
          event.preventDefault();
          setScreenshot(image);
          return;
        }
        event.preventDefault();
        router.push(link.getAttribute("href") ?? "/");
      }
    }

    // Scrolling can move the screenshot under a stationary mouse pointer.
    const lenses = root.querySelectorAll(".docs-lens");
    function hideLenses() {
      lenses.forEach((lens) => lens.removeAttribute("style"));
    }

    root.addEventListener("click", onClick);
    if (lenses.length) {
      root.addEventListener("pointermove", moveLens);
      window.addEventListener("scroll", hideLenses);
    }
    return () => {
      root.removeEventListener("click", onClick);
      root.removeEventListener("pointermove", moveLens);
      window.removeEventListener("scroll", hideLenses);
      for (const timer of timers) clearTimeout(timer);
    };
  }, [router]);

  return (
    <>
      <div
        ref={ref}
        className="docs-prose"
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {screenshot && (
        <DocsScreenshot image={screenshot} onClose={() => setScreenshot(null)} />
      )}
    </>
  );
}
