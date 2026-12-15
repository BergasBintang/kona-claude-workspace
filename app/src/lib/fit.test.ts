import { test } from "node:test";
import assert from "node:assert/strict";
import { floatAt, shiftInto } from "./fit.ts";

const view = { w: 480, h: 600 };

test("a menu hung from a button on the left, wider than the room to its left, is moved right until it is on screen", () => {
  // the Copy menu of the screenshot: 224 wide, its right edge at 170, so its left edge is at -54
  const { dx, dy } = shiftInto({ left: -54, top: 300, right: 170, bottom: 400 }, view);
  assert.deepEqual([dx, dy], [62, 0]);
});

test("a box past the right or the bottom edge is moved back, and a box that fits is left alone", () => {
  assert.deepEqual(shiftInto({ left: 300, top: 500, right: 520, bottom: 640 }, view), { dx: -48, dy: -48 });
  assert.deepEqual(shiftInto({ left: 20, top: 20, right: 200, bottom: 120 }, view), { dx: 0, dy: 0 });
});

test("a box wider or taller than the window starts at the margin, so its first part can be read", () => {
  assert.deepEqual(shiftInto({ left: -100, top: -30, right: 700, bottom: 900 }, view), { dx: 108, dy: 38 });
});

const area = { left: 0, top: 60, right: 480, bottom: 520 };
const btn = { w: 130, h: 44 };

test("the button goes just below the last line of the selection", () => {
  const p = floatAt({ left: 40, top: 200, right: 300, bottom: 224 }, { left: 40, top: 230, right: 150, bottom: 254 }, area, btn)!;
  assert.deepEqual(p, { left: 85, top: 260 });
});

test("with no room below it goes above the first line, and a selection at the right edge keeps the button on screen", () => {
  const p = floatAt({ left: 300, top: 400, right: 470, bottom: 424 }, { left: 300, top: 490, right: 470, bottom: 514 }, area, btn)!;
  assert.equal(p.top, 400 - 6 - 44);
  assert.equal(p.left, 480 - 8 - 130);
});

test("a selection longer than the view leaves the button at the bottom edge, and one scrolled out of view has none", () => {
  const long = floatAt({ left: 0, top: -200, right: 400, bottom: -176 }, { left: 0, top: 900, right: 100, bottom: 924 }, area, btn)!;
  assert.equal(long.top, 520 - 8 - 44);
  assert.equal(floatAt({ left: 0, top: -300, right: 400, bottom: -276 }, { left: 0, top: -50, right: 100, bottom: -26 }, area, btn), null);
  assert.equal(floatAt({ left: 0, top: 700, right: 400, bottom: 724 }, { left: 0, top: 800, right: 100, bottom: 824 }, area, btn), null);
});

test("a selection whose end is in view but too close to the bottom and whose start is above the view still finds a place", () => {
  const p = floatAt({ left: 0, top: -40, right: 400, bottom: -16 }, { left: 0, top: 500, right: 100, bottom: 524 }, area, btn)!;
  assert.ok(p.top >= 60 + 8 && p.top + 44 <= 520 - 8);
});
