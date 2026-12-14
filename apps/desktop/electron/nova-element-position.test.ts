import assert from "node:assert/strict";
import { test } from "node:test";
import { anchoredNovaBounds, elementCenter, elementOcrArea, elementRect } from "./nova-element-position.js";

test("positions the Nova panel below the center of the element on a display above and left of the primary", () => {
  const element = elementRect({ left: -850, top: -600, right: -650, bottom: -565 });
  assert.deepEqual(elementCenter(element), { x: -750, y: -583 });
  const workArea = { x: -1280, y: -775, width: 1280, height: 750 };
  assert.deepEqual(anchoredNovaBounds(element, workArea), { x: -930, y: -557, width: 360, height: 480 });
});

test("flips above the element when the display has no room below", () => {
  const area = { x: 0, y: 25, width: 1000, height: 1000 };
  assert.deepEqual(anchoredNovaBounds({ x: 180, y: 800, width: 200, height: 25 }, area),
    { x: 100, y: 312, width: 360, height: 480 });
});

test("clamps below without covering the element when there is more room below", () => {
  const area = { x: 0, y: 37, width: 1512, height: 870 };
  const element = { x: 360, y: 400, width: 200, height: 30 };
  const bounds = anchoredNovaBounds(element, area);
  assert.ok(bounds.y >= element.y + element.height);
  assert.equal(bounds.y + bounds.height, area.y + area.height);
});

test("clamps the panel at both edges of an offset display and fits small work areas", () => {
  const area = { x: 1200, y: 25, width: 800, height: 600 };
  assert.deepEqual(anchoredNovaBounds({ x: 1960, y: 600, width: 40, height: 20 }, area),
    { x: 1640, y: 112, width: 360, height: 480 });
  assert.deepEqual(anchoredNovaBounds({ x: 1200, y: 40, width: 25, height: 12 }, area),
    { x: 1200, y: 60, width: 360, height: 480 });
  const small = { x: 1200, y: -55, width: 300, height: 320 };
  assert.deepEqual(anchoredNovaBounds({ x: 1450, y: 85, width: 40, height: 50 }, small), small);
});

test("crops a whole-window OCR fallback around the pick in desktop points", () => {
  const windowBounds = { left: -1400, top: -50, right: -200, bottom: 650 };
  assert.deepEqual(elementOcrArea({ role: "AXWindow", bounds: windowBounds, windowBounds, clickPoint: { x: -850, y: 200 } }),
    { x: -1090, y: 40, width: 480, height: 320 });
  assert.deepEqual(elementOcrArea({ role: "AXSplitGroup", bounds: windowBounds, windowBounds, clickPoint: { x: -220, y: -30 } }),
    { x: -680, y: -50, width: 480, height: 320 });
  assert.deepEqual(elementOcrArea({ role: "AXGroup", bounds: { left: -500, top: 50, right: -400, bottom: 250 },
    windowBounds, clickPoint: { x: -450, y: 100 } }), { x: -500, y: 50, width: 100, height: 200 });
});
