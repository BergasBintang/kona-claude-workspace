import { test } from "node:test";
import assert from "node:assert/strict";
import { buildChart } from "./chart.ts";
import { pieToChart } from "./pie.ts";

test("a pie becomes a chart block of the same numbers, and the chart code reads it as a pie", () => {
  const r = pieToChart(`pie showData title Where the time goes
    "Build" : 40
    "Review" : 25.5
    "Wait | idle" : 10`);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.title, "Where the time goes");
  assert.equal(r.slices, 3);
  const c = buildChart(r.chart);
  assert.ok(!("error" in c), "error" in c ? c.error : "");
  if ("error" in c) return;
  assert.equal(c.spec.kind, "pie");
  assert.equal(c.spec.title, "Where the time goes");
});

test("the title can stand on its own line, and a pie with no title is fine", () => {
  const a = pieToChart(`pie\n  title Mine\n  "a" : 1\n  "b" : 2`);
  assert.ok(a.ok && a.title === "Mine");
  const b = pieToChart(`pie\n  "a" : 1`);
  assert.ok(b.ok && !b.chart.includes("title:"));
});

test("a pie that cannot be drawn says why", () => {
  const e = (s: string) => { const r = pieToChart(s); assert.ok(!r.ok); return r.ok ? "" : r.error; };
  assert.match(e('pie\n  "a" 3'), /Line 2.*not a slice/);
  assert.match(e('pie\n  "a" : -3'), /cannot show a negative/);
  assert.match(e('pie\n  "a" : 0'), /nothing to draw/);
  assert.match(e("pie"), /no slices/);
  assert.match(e("pie oops\n  \"a\" : 1"), /first line/);
  assert.match(e("flowchart TD\n A-->B"), /starts with "pie"/);
});
