import test from "node:test";
import assert from "node:assert/strict";
import { forwardPoints, loopPoints, rounded } from "./elbow.ts";

test("a line between two boxes in the same row is straight", () => {
  assert.deepEqual(forwardPoints(100, 50, 300, 50), [[100, 50], [300, 50]]);
  assert.equal(rounded([[100, 50], [300, 50]]), "M100 50 L300 50");
});

test("a line to another row goes flat, along one vertical stretch inside the gap, then flat again", () => {
  const p = forwardPoints(100, 50, 300, 150);
  assert.equal(p.length, 4);
  assert.equal(p[1][1], 50); assert.equal(p[2][1], 150); assert.equal(p[1][0], p[2][0]);
  assert.ok(p[1][0] >= 110 && p[1][0] <= 290, "the vertical stretch stays inside the gap");
});

test("the lines of one box share a vertical stretch, and boxes in other rows keep their own", () => {
  assert.equal(forwardPoints(100, 50, 300, 150)[1][0], forwardPoints(100, 50, 300, 250)[1][0]);
  assert.notEqual(forwardPoints(100, 50, 300, 150)[1][0], forwardPoints(100, 90, 300, 150)[1][0]);
});

test("a narrow gap keeps the vertical stretch off both boxes", () => {
  const p = forwardPoints(100, 50, 130, 150);
  assert.ok(p[1][0] >= 110 && p[1][0] <= 120);
});

test("corners are rounded with a curve, and a short stretch gets a smaller one", () => {
  const d = rounded(forwardPoints(100, 50, 300, 150), 10);
  assert.equal((d.match(/Q/g) ?? []).length, 2);
  const tight = rounded([[0, 0], [4, 0], [4, 100]], 10);
  assert.ok(tight.includes("L2 0 Q4 0 4 2"), "half of the short stretch at most");
});

test("a line that goes back runs below both boxes", () => {
  const p = loopPoints(50, 80, 400, 80, 26);
  assert.deepEqual(p, [[50, 80], [50, 106], [400, 106], [400, 80]]);
});

test("a line that skips columns comes down in the gap just before its box, not in the middle", () => {
  const near = forwardPoints(100, 50, 900, 150, 184);
  const middle = forwardPoints(100, 50, 900, 150);
  assert.ok(near[1][0] > 700 && near[1][0] < 900, "just before the box at 900");
  assert.ok(middle[1][0] < 600, "the middle of the span is where the boxes in between stand");
  assert.deepEqual(forwardPoints(100, 50, 220, 150, 184), forwardPoints(100, 50, 220, 150), "a line to the next column is unchanged");
});
