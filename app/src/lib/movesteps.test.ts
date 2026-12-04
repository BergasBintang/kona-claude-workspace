import test from "node:test";
import assert from "node:assert/strict";
import { apply, idle, progress, stepsFor } from "./movesteps.ts";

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
