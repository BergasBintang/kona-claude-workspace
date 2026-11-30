import { test } from "node:test";
import assert from "node:assert/strict";
import { applyPlan, readSuggestions, suggestPrompt } from "./linksuggest.ts";
import { wouldLoop } from "./flow.ts";

const t = (id: string, status = "ready", hands: string[] = [], over: object = {}) => ({ id, title: `Ticket ${id}`, status, role: "frontend", description: "", acceptance: "", hands_off_to: hands, blocked_by: [] as string[], ...over });

test("a loop is found, and a straight line is not one", () => {
  const edges = [{ from: "A", to: "B" }, { from: "B", to: "C" }];
  assert.equal(wouldLoop(edges, "C", "A"), true);
  assert.equal(wouldLoop(edges, "A", "C"), false);
  assert.equal(wouldLoop(edges, "A", "A"), true);
});

test("only well-made suggestions are kept: real tickets, no self-link, nothing hands off to a done ticket, no repeat, no loop", () => {
  const tickets = [t("T-0001"), t("T-0002"), t("T-0003"), t("T-0004", "done"), t("T-0005", "ready", ["T-0006"]), t("T-0006")];
  const answer = [
    "Here are my suggestions:",
    "T-0001 -> T-0002 | the colours come before the words",
    "T-0002 → T-0003 | words before the page",
    "T-0003 -> T-0001 | that would be a loop",
    "T-0001 -> T-0001 | itself",
    "T-0001 -> T-0099 | a ticket that does not exist",
    "T-0001 -> T-0004 | a done ticket",
    "T-0005 -> T-0006 | already linked",
    "T-0006 -> T-0005 | already linked the other way",
    "T-0001 -> T-0002 | again",
  ].join("\n");
  const got = readSuggestions(answer, tickets);
  assert.deepEqual(got.map((s) => `${s.from}>${s.to}`), ["T-0001>T-0002", "T-0002>T-0003"]);
  assert.equal(got[0].reason, "the colours come before the words");
  assert.deepEqual(readSuggestions("No links found.", tickets), []);
});

test("applying writes only the new links, on top of the ones a ticket already has, and nothing for a link it has", () => {
  const tickets = [{ id: "T-0001", hands_off_to: ["T-0002"] }, { id: "T-0003", hands_off_to: [] as string[] }];
  const plan = applyPlan([{ from: "T-0001", to: "T-0004", reason: "" }, { from: "T-0001", to: "T-0002", reason: "" }, { from: "T-0003", to: "T-0004", reason: "" }], tickets);
  assert.deepEqual(plan, [{ id: "T-0001", hands_off_to: ["T-0002", "T-0004"], added: ["T-0004"] }, { id: "T-0003", hands_off_to: ["T-0004"], added: ["T-0004"] }]);
});

test("what is sent hides secrets and is cut to a reasonable size", () => {
  const { prompt, sent } = suggestPrompt([t("T-0001", "ready", [], { description: "Use the password: hunter2hunter2 for the server " + "x".repeat(900) })], () => "Jiro");
  assert.ok(!prompt.includes("hunter2hunter2") && prompt.includes("[hidden:"), prompt.slice(0, 200));
  assert.ok(prompt.length < 1200 && sent[0] === "T-0001");
});

test("a chain the owner made is never joined to another: a link needs a ticket with no link, and a loose ticket may join only one chain", () => {
  const tickets = [t("T-0001", "ready", ["T-0002"]), t("T-0002"), t("T-0003", "ready", ["T-0004"]), t("T-0004"), t("T-0005"), t("T-0006"), t("T-0007")];
  const answer = [
    "T-0002 -> T-0003 | joins two chains that both exist",
    "T-0002 -> T-0005 | a loose ticket joins the first chain",
    "T-0005 -> T-0003 | but it must not also join the second chain",
    "T-0006 -> T-0003 | another loose ticket joins the second chain",
    "T-0005 -> T-0006 | would join the two chains through two loose tickets",
    "T-0006 -> T-0007 | two loose tickets, one already in a chain by a suggestion: fine",
  ].join("\n");
  const got = readSuggestions(answer, tickets).map((s) => `${s.from}>${s.to}`);
  assert.deepEqual(got, ["T-0002>T-0005", "T-0006>T-0003", "T-0006>T-0007"]);
  const { prompt } = suggestPrompt(tickets, () => "Jiro");
  assert.ok(prompt.includes("T-0001 [ready] Jiro: Ticket T-0001 (already in a chain)") && prompt.includes("T-0005 [ready] Jiro: Ticket T-0005 (no link yet)"));
});
