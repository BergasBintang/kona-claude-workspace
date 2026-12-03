// The "That note was removed." check of the Brain page (0.55.1): a starter note is never on disk, so it must not look removed.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { noteIsGone } from "./gone.ts";

const disk = [{ id: "my-note" }];
const starter = [{ id: "start-here" }, { id: "safe-habits" }];

test("a starter note that is open is not gone, although no file of the project holds it", () => {
  assert.equal(noteIsGone("start-here", [disk, starter]), false);
});

test("a note of the project that is open is not gone", () => {
  assert.equal(noteIsGone("my-note", [disk, starter]), false);
});

test("a note that no home holds any more is gone", () => {
  assert.equal(noteIsGone("deleted-note", [disk, starter]), true);
});

test("nothing open, and a new note without an id, are never gone", () => {
  assert.equal(noteIsGone(null, [disk, starter]), false);
  assert.equal(noteIsGone("", [disk, starter]), false);
});

test("a new project with no notes of its own can open every real starter note", () => {
  const dir = new URL("../../brain/starter/", import.meta.url);
  const real = readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => ({ id: f.replace(/\.md$/, "") }));
  assert.ok(real.length > 0);
  for (const n of real) assert.equal(noteIsGone(n.id, [[], real]), false, n.id);
});
