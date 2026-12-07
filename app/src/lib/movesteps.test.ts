import test from "node:test";
import assert from "node:assert/strict";
import { apply, applyCount, countWord, idle, parseCount, progress, sizeWord, stepsFor } from "./movesteps.ts";

test("a move has a step for the folder; a folder the owner moved does not", () => {
  assert.equal(stepsFor(true)[0].id, "move");
  assert.ok(!stepsFor(false).some((s) => s.id === "move"));
  assert.equal(stepsFor(true).length - stepsFor(false).length, 1);
});

test("events turn steps live, then done, and progress counts the done ones", () => {
  let s = idle(stepsFor(true));
  assert.deepEqual(progress(s), { done: 0, total: 7, percent: 0 });
  s = apply(s, { step: "move", state: "start" });
  assert.equal(s.move, "live");
  assert.equal(progress(s).done, 0, "a step that has started is not done");
  s = apply(s, { step: "move", state: "done" });
  s = apply(s, { step: "save", state: "done" });
  assert.deepEqual(progress(s), { done: 2, total: 7, percent: 29 });
  for (const id of ["history", "git", "tickets", "claude", "scan"]) s = apply(s, { step: id, state: "done" });
  assert.deepEqual(progress(s), { done: 7, total: 7, percent: 100 });
});

test("an event for a step this job does not have changes nothing, and an unknown word leaves the step as it was", () => {
  const s = idle(stepsFor(false));
  assert.equal(apply(s, { step: "move", state: "done" }), s);
  assert.equal(apply(s, { step: "save", state: "weird" }), s);
});

test("a move to another drive copies instead of renaming: its steps are counted, copied, checked and put in place, then the same follow-up", () => {
  const ids = stepsFor(true, true).map((s) => s.id);
  assert.deepEqual(ids, ["space", "copy", "verify", "switch", "save", "history", "git", "tickets", "claude", "scan"]);
  assert.ok(!ids.includes("move"), "there is no rename");
  assert.equal(stepsFor(true, false).length, 7, "the same-drive move is as it was");
  assert.equal(stepsFor(false, true).length, 6, "a folder the owner moved never copies");
});

test("a progress report is read, keeps its step live, and the share of the running step moves the percentage", () => {
  assert.deepEqual(parseCount("progress:12/340/5000/90000"), { files: 12, filesAll: 340, bytes: 5000, bytesAll: 90000 });
  assert.equal(parseCount("start"), null);
  assert.equal(parseCount("progress:1/2"), null);
  let s = idle(stepsFor(true, true));
  let c = {};
  s = apply(s, { step: "space", state: "done" });
  s = apply(s, { step: "copy", state: "start" });
  assert.deepEqual(progress(s, c), { done: 1, total: 10, percent: 10 });
  const ev = { step: "copy", state: "progress:50/100/10/20" };
  s = apply(s, ev); c = applyCount(c, ev);
  assert.equal(s.copy, "live");
  assert.deepEqual(progress(s, c), { done: 1, total: 10, percent: 15 }, "one step done and half of the next");
  const last = { step: "copy", state: "progress:100/100/20/20" };
  s = apply(s, last); c = applyCount(c, last);
  assert.equal(progress(s, c).percent, 20);
  s = apply(s, { step: "copy", state: "done" });
  assert.equal(progress(s, c).done, 2);
  const idleOne = apply(idle(stepsFor(true, true)), { step: "copy", state: "progress:1/9/1/9" });
  assert.equal(idleOne.copy, "live", "a report for a step that has not said start still shows it running");
  assert.equal(applyCount({}, { step: "copy", state: "done" }) !== undefined, true);
});

test("sizes and counts are said in words a person reads", () => {
  assert.equal(sizeWord(200), "1 KB");
  assert.equal(sizeWord(640 * 1024), "640 KB");
  assert.equal(sizeWord(38 * 1024 * 1024), "38 MB");
  assert.equal(sizeWord(1.2 * 1024 ** 3), "1.2 GB");
  assert.equal(countWord("copy", { files: 1234, filesAll: 5678, bytes: 410 * 1024 ** 2, bytesAll: 1.2 * 1024 ** 3 }), "1,234 of 5,678 files · 410 MB of 1.2 GB");
  assert.equal(countWord("verify", { files: 3, filesAll: 9, bytes: 0, bytesAll: 0 }), "3 of 9 items");
});
