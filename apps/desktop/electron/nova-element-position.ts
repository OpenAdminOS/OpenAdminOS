import type { DesktopBounds, DesktopPickedElement, DesktopRect } from "./device-control/desktop/protocol.js";

export function elementRect(bounds: DesktopBounds): DesktopRect {
  return { x: bounds.left, y: bounds.top, width: bounds.right - bounds.left, height: bounds.bottom - bounds.top };
}

export function elementCenter(element: DesktopRect): { x: number; y: number } {
  return { x: Math.floor(element.x + element.width / 2), y: Math.floor(element.y + element.height / 2) };
}

export function anchoredNovaBounds(element: DesktopRect, workArea: DesktopRect): DesktopRect {
  const width = Math.min(360, workArea.width);
  const height = Math.min(480, workArea.height);
  const x = Math.round(element.x + (element.width - width) / 2);
  const bottom = workArea.y + workArea.height;
  const elementBottom = element.y + element.height;
  const below = element.y + element.height + 8;
  const roomAbove = element.y - workArea.y;
  const roomBelow = bottom - elementBottom;
  const placeAbove = below + height > bottom && (roomAbove >= height + 8 || roomAbove > roomBelow);
  const y = placeAbove ? element.y - height - 8 : below;
  const room = placeAbove ? roomAbove : roomBelow;
  // Give up at most the anchor gap to avoid covering a nearby element.
  const fittedHeight = room >= height - 8 ? Math.min(height, room) : height;
  return {
    x: Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - width)),
    y: Math.max(workArea.y, Math.min(y, bottom - fittedHeight)),
    width,
    height: fittedHeight,
  };
}

const containers = new Set(["AXGroup", "AXScrollArea", "AXSplitGroup"]);

export function elementOcrArea(element: Pick<DesktopPickedElement, "bounds" | "windowBounds" | "clickPoint" | "role">): DesktopRect {
  const rect = elementRect(element.bounds);
  const window = elementRect(element.windowBounds);
  const windowSized = rect.x === window.x && rect.y === window.y && rect.width === window.width && rect.height === window.height;
  if (element.role !== "AXWindow" && !(containers.has(element.role) && windowSized)) return rect;
  const width = Math.min(window.width, 480), height = Math.min(window.height, 320);
  return {
    x: Math.max(window.x, Math.min(window.x + window.width - width, Math.round(element.clickPoint.x - width / 2))),
    y: Math.max(window.y, Math.min(window.y + window.height - height, Math.round(element.clickPoint.y - height / 2))),
    width,
    height,
  };
}
