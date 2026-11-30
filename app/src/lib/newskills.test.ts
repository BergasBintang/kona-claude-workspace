import { test } from "node:test";
import assert from "node:assert/strict";
import { freshAmong } from "./newskills.ts";

test("the first look marks everything as seen, so an old install is not flooded with New", () => {
  const first = freshAmong(["a", "b"], null);
  assert.deepEqual(first, { fresh: [], baseline: ["a", "b"] });
  assert.deepEqual(freshAmong([], null), { fresh: [], baseline: null }, "nothing to remember yet: wait for the list");
});

test("a skill that arrives later is New until it is seen, and only that one", () => {
  assert.deepEqual(freshAmong(["a", "b", "c"], ["a", "b"]), { fresh: ["c"], baseline: null });
  assert.deepEqual(freshAmong(["a", "b", "c"], ["a", "b", "c", "gone"]), { fresh: [], baseline: null }, "a skill that was removed does no harm");
});
