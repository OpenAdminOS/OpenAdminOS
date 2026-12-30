"use client";

import { useEffect, useRef, useState } from "react";

/** Magnify the part of the inline screenshot under the pointer. */
export function moveLens(event: PointerEvent) {
  const image = event.target;
  if (event.pointerType !== "mouse" || !(image instanceof HTMLImageElement)) return;
  const lens = image.nextElementSibling;
  if (!(lens instanceof HTMLElement) || !lens.matches(".docs-lens")) return;

  const radius = lens.clientWidth / 2;
  if (!radius) return;
  const { left, top, width, height } = image.getBoundingClientRect();
  const x = event.clientX - left;
  const y = event.clientY - top;
  const scale = 2.5;
  lens.style.backgroundImage = `url("${image.src}")`;
  lens.style.backgroundSize = `${width * scale}px ${height * scale}px`;
  lens.style.backgroundPosition = `${radius - x * scale}px ${radius - y * scale}px`;
  lens.style.transform = `translate(${x - radius}px, ${y - radius}px)`;
}

export function DocsScreenshot({ image, onClose }: {
  image: HTMLImageElement;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const ratio = image.naturalWidth / image.naturalHeight;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function changeZoom(next: number) {
    const area = viewport.current!;
    // Keep the same point in view when changing magnification.
    const x = (area.scrollLeft + area.clientWidth / 2) / area.scrollWidth;
    const y = (area.scrollTop + area.clientHeight / 2) / area.scrollHeight;
    setZoom(next);
    requestAnimationFrame(() => {
      area.scrollLeft = x * area.scrollWidth - area.clientWidth / 2;
      area.scrollTop = y * area.scrollHeight - area.clientHeight / 2;
    });
  }

  return (
    <dialog
      ref={dialog}
      className="docs-viewer"
      aria-label="Screenshot viewer"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current.close();
      }}
    >
      <div className="flex items-center justify-between gap-2 px-2 py-1.5">
        <div role="group" aria-label="Magnification" className="flex gap-1">
          {[1, 2, 4].map((level) => (
            <button type="button" key={level} aria-pressed={zoom === level} onClick={() => changeZoom(level)}>
              {level === 1 ? "Fit" : `${level}×`}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => dialog.current?.close()}>Close</button>
      </div>
      <div
        ref={viewport}
        role="region"
        aria-label="Screenshot"
        tabIndex={0}
        className="docs-viewer-scroll"
        style={{
          width: `min(94vw, (92dvh - 4rem) * ${ratio}, ${image.naturalWidth}px)`,
          aspectRatio: ratio / zoom,
        }}
        onPointerDown={(event) => {
          if (zoom > 1 && event.pointerType === "mouse" && event.button === 0) {
            event.currentTarget.setPointerCapture(event.pointerId);
          }
        }}
        onPointerMove={(event) => {
          const area = event.currentTarget;
          if (event.pointerType === "mouse" && area.hasPointerCapture(event.pointerId)) {
            area.scrollBy(-event.movementX, -event.movementY);
          }
        }}
      >
        <img
          src={image.src}
          alt={image.alt}
          draggable={false}
          className="max-w-none select-none"
          style={{ width: `${zoom * 100}%`, cursor: zoom > 1 ? "grab" : "auto" }}
        />
      </div>
    </dialog>
  );
}
