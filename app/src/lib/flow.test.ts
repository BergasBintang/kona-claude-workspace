import { test } from "node:test";
import assert from "node:assert/strict";
import { finishedChains, flowChains, flowEdges, flowLevels, waitingFor } from "./flow.ts";

const t = (id: string, hands_off_to: string[] = [], blocked_by: string[] = []) => ({ id, hands_off_to, blocked_by });

test("a hand-off and a wait are the same arrow, drawn once, and links to tickets that do not exist are dropped", () => {
  const edges = flowEdges([t("T-0001", ["T-0002", "T-0099"]), t("T-0002", [], ["T-0001"]), t("T-0003", ["T-0003"])]);
  assert.deepEqual(edges, [{ from: "T-0001", to: "T-0002" }]);
});

test("each ticket stands one column after the furthest ticket that hands off to it", () => {
  const edges = flowEdges([t("T-0001", ["T-0002", "T-0003"]), t("T-0002", ["T-0004"]), t("T-0003", ["T-0004"]), t("T-0004")]);
  const level = flowLevels(["T-0001", "T-0002", "T-0003", "T-0004"], edges);
  assert.deepEqual(level, { "T-0001": 0, "T-0002": 1, "T-0003": 1, "T-0004": 2 });
});

test("two tickets that hand off to each other do not hang the flow", () => {
  const edges = flowEdges([t("T-0001", ["T-0002"]), t("T-0002", ["T-0001"])]);
  const level = flowLevels(["T-0001", "T-0002"], edges);
  assert.ok(Object.keys(level).length === 2 && Object.values(level).every((n) => Number.isFinite(n)));
});

test("a chain is put away only when every ticket in it is done, and a lone done ticket is a chain of one", () => {
  const tk = (id: string, status: string, hands: string[] = []) => ({ id, status, hands_off_to: hands, blocked_by: [] as string[] });
  const all = [tk("T-0001", "done", ["T-0002"]), tk("T-0002", "done", ["T-0003"]), tk("T-0003", "in-progress"), tk("T-0004", "done", ["T-0005"]), tk("T-0005", "done"), tk("T-0006", "done"), tk("T-0007", "ready")];
  const hide = finishedChains(all, flowEdges(all));
  assert.deepEqual([...hide].sort(), ["T-0004", "T-0005", "T-0006"], "the chain with a ticket still going stays whole; the finished chain and the lone done ticket go");
});

test("each chain is its own block: going before finished, older before newer, and the tickets with no arrow are one group at the end", () => {
  const tk = (id: string, status: string, hands: string[] = []) => ({ id, status, hands_off_to: hands, blocked_by: [] as string[] });
  const all = [tk("T-0001", "done", ["T-0002"]), tk("T-0002", "done"), tk("T-0003", "ready", ["T-0004"]), tk("T-0004", "ready"), tk("T-0005", "ready"), tk("T-0006", "done"), tk("T-0008", "ready", ["T-0009"]), tk("T-0009", "ready")];
  const chains = flowChains(all, flowEdges(all));
  assert.deepEqual(chains.map((c) => c.ids), [["T-0003", "T-0004"], ["T-0008", "T-0009"], ["T-0001", "T-0002"], ["T-0005", "T-0006"]]);
  assert.deepEqual(chains.map((c) => c.linked), [true, true, true, false]);
  assert.equal(chains[0].start, "T-0003");
  const two = flowChains([tk("T-0001", "ready", ["T-0003"]), tk("T-0002", "ready", ["T-0003"]), tk("T-0003", "ready")], flowEdges([tk("T-0001", "ready", ["T-0003"]), tk("T-0002", "ready", ["T-0003"]), tk("T-0003", "ready")]));
  assert.equal(two.length, 1);
  assert.equal(two[0].start, "T-0001", "a chain with two first tickets is named by the lowest one");
});

test("a ticket waits for the tickets that hand off to it until they are in Review or Done, and a workflow step waits for Done", () => {
  const s = (id: string, status: string, hands_off_to: string[] = [], blocked_by: string[] = []) => ({ id, status, hands_off_to, blocked_by });
  const all = [s("T-0001", "in-progress", ["T-0002"]), s("T-0002", "ready"), s("T-0003", "review", ["T-0004"]), s("T-0004", "backlog"), s("T-0005", "review"), s("T-0006", "ready", [], ["T-0005"])];
  assert.deepEqual(waitingFor(all, all[1]), [{ id: "T-0001", status: "in-progress" }], "a ticket still being worked on holds the next one");
  assert.deepEqual(waitingFor(all, all[3]), [], "in Review, its handoff is written, so the next may start");
  assert.deepEqual(waitingFor(all, all[5]), [{ id: "T-0005", status: "review" }], "a workflow step needs the one before it Done, not only in Review");
  assert.deepEqual(waitingFor(all, { ...all[1], status: "in-progress" }), [], "a ticket already started is not held again");
});

test("a chain's name is the one its tickets carry, else the title of its first ticket, and a group with no arrow is called Not linked", () => {
  const tk = (id: string, title: string, workflow: string, hands: string[] = []) => ({ id, status: "ready", title, workflow, hands_off_to: hands, blocked_by: [] as string[] });
  const all = [tk("T-0001", "Retest TMB", "", ["T-0002"]), tk("T-0002", "Retest PTN", ""), tk("T-0003", "Write", "", ["T-0004"]), tk("T-0004", "Build", "Launch pages"), tk("T-0005", "Alone", "")];
  const chains = flowChains(all, flowEdges(all));
  assert.deepEqual(chains.map((c) => c.name), ["Retest TMB", "Launch pages", "Not linked"], "the title of the first ticket until a name is given; a name carried by any ticket wins");
  const named = all.map((t) => (t.id <= "T-0002" ? { ...t, workflow: "Retest TMB and PTN", title: "Edited title" } : t));
  assert.equal(flowChains(named, flowEdges(named))[0].name, "Retest TMB and PTN", "editing the first ticket's title does not rename a named chain");
});
