import type { DesktopBounds, DesktopRect } from "./device-control/desktop/protocol.js";

export function elementRect(bounds: DesktopBounds): DesktopRect {
  return { x: bounds.left, y: bounds.top, width: bounds.right - bounds.left, height: bounds.bottom - bounds.top };
}

export function anchoredNovaBounds(element: DesktopRect, workArea: DesktopRect): DesktopRect {
  const width = Math.min(360, workArea.width);
  const height = Math.min(480, workArea.height);
  const x = Math.round(element.x + (element.width - width) / 2);
  const y = element.y + element.height + 8;
  return {
    x: Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - width)),
    y: Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - height)),
    width,
    height,
  };
}
