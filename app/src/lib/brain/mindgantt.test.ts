import { test } from "node:test";
import assert from "node:assert/strict";
import { dayOf, dateText, describeGantt, layoutGantt, parseGantt } from "./gantt.ts";
import { describeMindmap, layoutMindmap, parseMindmap } from "./mindmap.ts";

const mind = (src: string) => { const r = parseMindmap(src); assert.ok(r.ok, r.ok ? "" : r.error); return r.nodes; };
const gantt = (src: string) => { const r = parseGantt(src); assert.ok(r.ok, r.ok ? "" : r.error); return r.gantt; };

test("a mind map reads the root, the branches and the shapes, by indentation", () => {
  const n = mind(`mindmap
  root((Kona))
    Office
      Cats
      Desks
    Board[The board]
      Kanban
    ::icon(fa fa-book)
    Brain(Notes)
      :::urgent`);
  assert.deepEqual(n.map((x) => [x.text, x.depth, x.parent, x.shape]), [["Kona", 0, null, "circle"], ["Office", 1, 0, "round"], ["Cats", 2, 1, "round"], ["Desks", 2, 1, "round"], ["The board", 1, 0, "box"], ["Kanban", 2, 4, "round"], ["Notes", 1, 0, "round"]]);
  assert.match(describeMindmap(n), /7 nodes around Kona.*Office, The board, Notes/);
});

test("a mind map with two roots or no words says where", () => {
  const e = (s: string) => { const r = parseMindmap(s); assert.ok(!r.ok); return r.ok ? "" : r.error; };
  assert.match(e("mindmap\n  one\n  two"), /Line 3.*one root/);
  assert.match(e("mindmap\n  root\n    ()"), /Line 3.*no words/);
  assert.match(e("flowchart TD"), /starts with "mindmap"/);
});

test("the mind map layout puts a level in a column and a parent in the middle of its children, and no two nodes touch", () => {
  const n = mind("mindmap\n  root\n    a\n      a1\n      a2\n      a3\n    b\n    c\n      c1");
  const l = layoutMindmap(n);
  const at = Object.fromEntries(l.nodes.map((x) => [x.text, x]));
  assert.ok(at.root.x < at.a.x && at.a.x < at.a1.x, "each level is further right");
  assert.equal(at.a1.x, at.c1.x, "a level shares a column");
  assert.equal(at.a.y, (at.a1.y + at.a3.y) / 2, "a parent stands at the middle of its children");
  assert.ok(at.a1.y < at.a2.y && at.a2.y < at.a3.y && at.a3.y < at.b.y, "leaves go down in the order written");
  for (let i = 0; i < l.nodes.length; i++) for (let j = i + 1; j < l.nodes.length; j++) {
    const p = l.nodes[i], q = l.nodes[j];
    assert.ok(!(Math.abs(p.x - q.x) < (p.w + q.w) / 2 && Math.abs(p.y - q.y) < (p.h + q.h) / 2), `${p.text} and ${q.text} overlap`);
  }
  assert.equal(l.links.length, 7);
  for (const x of l.nodes) assert.ok(x.x - x.w / 2 >= 0 && x.y - x.h / 2 >= 0 && x.x + x.w / 2 <= l.width && x.y + x.h / 2 <= l.height);
});

test("dates are read as written and a bad date is not a date", () => {
  assert.equal(dateText(dayOf("2026-03-01")!), "2026-03-01");
  assert.equal(dayOf("2026-02-30"), null);
  assert.equal(dayOf("1 March"), null);
  assert.equal(dayOf("2026-03-02")! - dayOf("2026-03-01")!, 1);
});

test("a Gantt chart reads sections, tasks, tags, dates, lengths and after", () => {
  const g = gantt(`gantt
    title The launch
    dateFormat YYYY-MM-DD
    axisFormat %d/%m
    section Build
    Design   :done, d1, 2026-03-01, 10d
    Code     :active, c1, after d1, 3w
    Test     :crit, 2026-04-01, 2026-04-08
    section Ship
    Review   :r1, after c1, 5d
    Go live  :milestone, m1, 2026-04-20, 0d
    Party    :2d`);
  assert.equal(g.title, "The launch");
  assert.deepEqual(g.sections, ["Build", "Ship"]);
  const t = Object.fromEntries(g.tasks.map((x) => [x.name, x]));
  assert.deepEqual([dateText(t.Design.start), dateText(t.Design.end), t.Design.done], ["2026-03-01", "2026-03-11", true]);
  assert.deepEqual([dateText(t.Code.start), dateText(t.Code.end), t.Code.active], ["2026-03-11", "2026-04-01", true]);
  assert.deepEqual([dateText(t.Test.start), dateText(t.Test.end), t.Test.crit], ["2026-04-01", "2026-04-08", true]);
  assert.equal(dateText(t.Review.start), "2026-04-01", "after Code");
  assert.deepEqual([t["Go live"].milestone, t["Go live"].end === t["Go live"].start], [true, true]);
  assert.equal(dateText(t.Party.start), "2026-04-20", "a task with only a length starts where the one before it ends");
  assert.deepEqual(g.tasks.map((x) => x.section), [0, 0, 0, 1, 1, 1]);
  assert.match(describeGantt(g), /6 tasks.*Design, 2026-03-01 to 2026-03-11 \(done\)/);
});

test("a Gantt chart that cannot be read says which line and what to write", () => {
  const e = (s: string) => { const r = parseGantt(s); assert.ok(!r.ok); return r.ok ? "" : r.error; };
  assert.match(e("gantt\n  dateFormat DD/MM/YYYY"), /Line 2.*YYYY-MM-DD/);
  assert.match(e("gantt\n  Task one"), /Line 2.*not a task/);
  assert.match(e("gantt\n  A : 3d"), /first task.*needs a start date/);
  assert.match(e("gantt\n  A : 2026-01-01, 3d\n  B : after zz, 2d"), /Line 3.*"after zz"/);
  assert.match(e("gantt\n  A : 2026-01-05, 2026-01-01"), /ends .* before it starts/);
  assert.match(e("gantt\n  A : 2026-01-05, soon"), /not a date/);
  assert.match(e("gantt\n  A : a1, 2026-01-05, 1d\n  B : a1, 2026-01-06, 1d"), /two tasks are called "a1"/);
  assert.match(e("gantt\n  title only"), /no tasks/);
});

test("the Gantt layout puts bars at their dates, rows under their sections, and ticks along the top", () => {
  const g = gantt("gantt\n  section A\n  One : o1, 2026-03-01, 10d\n  Two : after o1, 5d\n  section B\n  Three : 2026-03-20, 2026-03-30");
  const l = layoutGantt(g);
  const tasks = l.rows.filter((r) => r.kind === "task");
  const t = (n: string) => tasks.find((r) => r.kind === "task" && r.task.name === n)!;
  assert.ok(t("One").kind === "task" && t("Two").kind === "task");
  assert.ok((t("Two") as { x: number }).x > (t("One") as { x: number }).x, "Two starts after One");
  assert.ok((t("Two") as { x: number }).x >= (t("One") as { x: number }).x + (t("One") as { w: number }).w - 0.01, "Two starts where One ends");
  assert.ok(tasks.every((r, i) => i === 0 || r.y > tasks[i - 1].y), "rows go down in order");
  assert.equal(l.rows.filter((r) => r.kind === "section").length, 2);
  assert.ok(l.ticks.length >= 3 && l.ticks.every((tk, i) => i === 0 || tk.x > l.ticks[i - 1].x));
  for (const r of tasks) assert.ok(r.kind === "task" && r.x + r.w <= l.width, "every bar is inside the picture");
});
