import assert from "node:assert/strict";
import { test } from "node:test";
import { anchoredNovaBounds, elementRect } from "./nova-element-position.js";

test("positions the Nova panel below the center of the element on a display above and left of the primary", () => {
  const element = elementRect({ left: -850, top: -600, right: -650, bottom: -565 });
  const workArea = { x: -1280, y: -775, width: 1280, height: 750 };
  assert.deepEqual(anchoredNovaBounds(element, workArea), { x: -930, y: -557, width: 360, height: 480 });
});

test("clamps the panel at both edges of an offset display and fits small work areas", () => {
  const area = { x: 1200, y: 25, width: 800, height: 600 };
  assert.deepEqual(anchoredNovaBounds({ x: 1960, y: 600, width: 40, height: 20 }, area),
    { x: 1640, y: 145, width: 360, height: 480 });
  assert.deepEqual(anchoredNovaBounds({ x: 1200, y: 40, width: 25, height: 12 }, area),
    { x: 1200, y: 60, width: 360, height: 480 });
  const small = { x: 1200, y: -55, width: 300, height: 320 };
  assert.deepEqual(anchoredNovaBounds({ x: 1450, y: 85, width: 40, height: 50 }, small), small);
});
