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

import { routeLines, hitsBox, type Boxed } from "./elbow.ts";

const B = (id: string, col: number, row: number): Boxed => ({ id, x: 30 + col * 250, y: 16 + row * 98, w: 184, h: 78 }); // columns 250 apart, rows 98 apart, as in a Journey lane
const run = (lines: [string, Boxed, Boxed][], boxes: Boxed[]) => routeLines(lines.map(([key, from, to]) => ({ key, from, to })), boxes, 184);
const inBox = (p: [number, number][], boxes: Boxed[]) => hitsBox(p, boxes, 0);

test("a line into the next column leaves from the right and comes into the left of its box, in the middle", () => {
  const a = B("a", 0, 0), b = B("b", 1, 0);
  const r = run([["a>b", a, b]], [a, b]).get("a>b")!;
  assert.equal(r.side, "right");
  assert.deepEqual(r.pts, [[214, 55], [b.x - 3, 55]]);
});

test("a line into the next column but another row is an elbow inside the gap, still from the right", () => {
  const a = B("a", 0, 0), b = B("b", 1, 1);
  const r = run([["a>b", a, b]], [a, b]).get("a>b")!;
  assert.equal(r.side, "right");
  assert.equal(r.pts[r.pts.length - 1][1], b.y + 39, "it ends in the middle of the left side");
});

test("a line that skips a box in its row leaves from the top, goes along the strip above the row, and comes into the left of its box", () => {
  const a = B("a", 0, 0), b = B("b", 1, 0), c = B("c", 2, 0);
  const r = run([["a>c", a, c]], [a, b, c]).get("a>c")!;
  assert.equal(r.side, "top");
  assert.ok(!inBox(r.pts, [b]));
  assert.equal(r.pts[0][1], a.y, "it starts on the top edge");
  assert.ok(r.pts[1][1] < a.y && r.pts[1][1] > a.y - 16, "the strip is above the row and below whatever is above it");
  assert.deepEqual(r.pts[r.pts.length - 1], [c.x - 3, 55]);
});

test("a skipping line to a lower row leaves from the bottom, and one to a higher row from the top", () => {
  const a = B("a", 0, 1), low = B("low", 2, 2), high = B("high", 2, 0), mid = B("mid", 1, 1);
  const p = run([["a>low", a, low], ["a>high", a, high]], [a, low, high, mid]);
  assert.equal(p.get("a>low")!.side, "bottom");
  assert.equal(p.get("a>high")!.side, "top");
  assert.ok(!inBox(p.get("a>low")!.pts, [mid]) && !inBox(p.get("a>high")!.pts, [mid]));
});

test("lines leaving by one side start at their own places, the farthest target leftmost, and do not cross each other", () => {
  const a = B("a", 0, 1), t1 = B("t1", 2, 0), t2 = B("t2", 3, 0), t3 = B("t3", 4, 0), mid = B("mid", 1, 1);
  const p = run([["a>t1", a, t1], ["a>t2", a, t2], ["a>t3", a, t3]], [a, t1, t2, t3, mid]);
  const sx = ["a>t3", "a>t2", "a>t1"].map((k) => p.get(k)!.pts[0][0]);
  assert.deepEqual([...sx].sort((x, y) => x - y), sx, "the farthest leaves furthest left");
  assert.equal(new Set(sx).size, 3);
  const cys = ["a>t1", "a>t2", "a>t3"].map((k) => p.get(k)!.pts[1][1]);
  assert.ok(cys[0] > cys[1] && cys[1] > cys[2], "the farthest runs in the outer lane of the strip (the nearer ones inside it)");
});

test("lines into one box all come in at the same height on its left side", () => {
  const a = B("a", 0, 0), b = B("b", 1, 1), c = B("c", 2, 0), d = B("d", 3, 0);
  const p = run([["a>d", a, d], ["b>d", b, d], ["c>d", c, d]], [a, b, c, d]);
  const ends = ["a>d", "b>d", "c>d"].map((k) => p.get(k)!.pts.at(-1)!);
  assert.equal(new Set(ends.map((e) => e.join())).size, 1, "one place");
  assert.equal(ends[0][1], d.y + 39);
});

test("a line that goes back leaves from the bottom and comes into the left of its target, the long way round, touching no box", () => {
  const a = B("a", 0, 0), b = B("b", 1, 0), c = B("c", 2, 0);
  const r = run([["c>a", c, a]], [a, b, c]).get("c>a")!;
  assert.equal(r.side, "bottom");
  assert.equal(r.pts[0][1], c.y + c.h);
  assert.deepEqual(r.pts[r.pts.length - 1], [a.x - 3, 55]);
  assert.ok(!inBox(r.pts, [a, b, c].filter((x) => x.id !== "a" && x.id !== "c")));
  // a box stacked right under the start: the strip between them is free
  const under = B("under", 2, 1);
  const q = run([["c>a", c, a]], [a, b, c, under]).get("c>a")!;
  assert.ok(!inBox(q.pts, [under]));
});

test("a line that is told it goes back does, even when its target stands to the right", () => {
  const a = B("a", 0, 0), z = B("z", 3, 0);
  const r = routeLines([{ key: "a>z", from: a, to: z, loop: true }], [a, z], 184).get("a>z")!;
  assert.equal(r.side, "bottom");
});
