import { test } from "node:test";
import assert from "node:assert/strict";
import { addToast, MAX_TOASTS, toastMs, type Toast } from "./toast.ts";

const t = (id: number, text: string, bad = true): Toast => ({ id, text, bad });

test("the same words are not shown twice: the toast on screen is kept and starts again with the new id", () => {
  let list: Toast[] = [];
  list = addToast(list, t(1, "Could not save the ticket."));
  list = addToast(list, t(2, "Could not start the session."));
  list = addToast(list, t(3, "Could not save the ticket."));
  assert.deepEqual(list.map((x) => [x.id, x.text]), [[2, "Could not start the session."], [3, "Could not save the ticket."]]);
});

test("a notice and a failure with the same words are two toasts, and only the newest few stay", () => {
  let list: Toast[] = [];
  list = addToast(list, t(1, "Saved.", false));
  list = addToast(list, t(2, "Saved.", true));
  assert.equal(list.length, 2);
  for (let i = 3; i < 12; i++) list = addToast(list, t(i, `message ${i}`));
  assert.equal(list.length, MAX_TOASTS);
  assert.equal(list[list.length - 1].id, 11);
});

test("a failure stays longer than a notice, because it has to be read", () => {
  assert.ok(toastMs({ bad: true }) > toastMs({ bad: false }));
});
