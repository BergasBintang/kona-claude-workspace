import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_ROUNDS, extractJson, HARD_ROUNDS, isActive, lastReply, markStale, MAX_SEATS, MAX_STEPS, minutesPrompt, newMeeting, proposalPrompt, readMeeting, readMinutes, readProposal, readRound,
  roundPrompt, seatedOf, setStatus, speakPrompt, totalCost, transcript, turnDone, withTurn, type Meeting,
} from "./meetingrun.ts";

const IDS = ["product", "frontend", "backend", "qa", "security", "devops", "secretary"];
const chair = { role: "secretary", who: "Kupa" };
const base = (): Meeting => ({ ...newMeeting("Should we move the old data now?", chair, Date.UTC(2026, 11, 15, 10, 0, 0), () => 0.5), seats: [{ role: "backend", who: "Kit", why: "owns the storage" }, { role: "security", who: "Bejo", why: "the rules" }] });

test("a meeting starts asking the secretary, with three rounds and room for more only up to five", () => {
  const m = newMeeting("  A question  ", chair, Date.UTC(2026, 11, 15), () => 0);
  assert.equal(m.status, "proposing");
  assert.equal(m.question, "A question");
  assert.equal(m.limit, DEFAULT_ROUNDS);
  assert.ok(/^meeting-20261215-\d{6}-[a-z0-9]{4}$/.test(m.id), m.id);
  assert.equal(HARD_ROUNDS, 5);
});

test("the words said to a person hold the question, who is in the room, what was said, and that nothing may be changed", () => {
  let m = base();
  m = withTurn(m, { round: 1, kind: "say", role: "backend", who: "Kit", text: "The old table is read by two screens.", cost: 0.02 });
  const p = speakPrompt({ ...m, round: 1 }, 2, "Bejo");
  assert.ok(p.includes("Should we move the old data now?") && p.includes("Kit, Bejo") && p.includes("The old table is read by two screens."));
  assert.ok(p.includes("Do not change anything") && p.includes("Round 2"));
  assert.ok(speakPrompt(m, 1, "Kit").includes("Round 1, findings"));
  assert.ok(speakPrompt({ ...m, limit: 3 }, 3, "Kit").includes("last round"));
});

test("what has been said reads as a chat, with the round marks, and the owner's words in it", () => {
  let m = base();
  m = withTurn(m, { round: 1, kind: "say", role: "backend", who: "Kit", text: "Finding one.", cost: 0 });
  m = withTurn(m, { round: 1, kind: "owner", role: "", who: "You", text: "Please check the backup.", cost: 0 });
  m = withTurn(m, { round: 1, kind: "chair", role: "secretary", who: "Kupa", text: "Round one is over.", cost: 0 });
  assert.equal(transcript(m), "--- Round 1 ---\n\nKit: Finding one.\n\nThe owner said: Please check the backup.\n\nKupa (the chair): Round one is over.");
  assert.equal(transcript(base()), "(nobody has spoken yet)");
});

test("JSON is found inside a sentence or a code fence, with braces inside strings", () => {
  assert.deepEqual(extractJson('Sure! {"a": "x } y", "b": [1, {"c": 2}]} done'), { a: "x } y", b: [1, { c: 2 }] });
  assert.deepEqual(extractJson('```json\n{"next":"finish"}\n```'), { next: "finish" });
  assert.equal(extractJson("no json here"), null);
  assert.equal(extractJson("{ broken"), null);
});

test("the list the secretary proposes keeps only people of the office, never herself, no repeats, and at most five", () => {
  const reply = JSON.stringify({ say: "Three people.", invite: [{ role: "backend", why: "storage" }, { role: "secretary", why: "me" }, { role: "ghost", why: "x" }, { role: "backend", why: "again" }, { role: "frontend", why: "screens" }, { role: "qa", why: "q" }, { role: "security", why: "s" }, { role: "devops", why: "d" }, { role: "product", why: "p" }] });
  const p = readProposal(reply, IDS, "secretary")!;
  assert.deepEqual(p.invite.map((i) => i.role), ["backend", "frontend", "qa", "security", "devops"]);
  assert.equal(p.invite.length, MAX_SEATS);
  assert.equal(p.say, "Three people.");
});

test("a vague question gets one question back, and a reply that is neither a list nor a question is refused", () => {
  assert.deepEqual(readProposal('{"say":"","invite":[],"ask":"Which data do you mean?"}', IDS, "secretary"), { say: "", ask: "Which data do you mean?", invite: [] });
  assert.equal(readProposal('{"say":"hi","invite":[],"ask":""}', IDS, "secretary"), null);
  assert.equal(readProposal("I would call everybody.", IDS, "secretary"), null);
});

test("the end of a round: her words without the JSON line, and whether she would go on", () => {
  assert.deepEqual(readRound('Kit and Bejo agree on the backup.\n{"next": "continue"}'), { say: "Kit and Bejo agree on the backup.", next: "continue" });
  assert.deepEqual(readRound('All agree.\n```json\n{"next":"finish"}\n```'), { say: "All agree.", next: "finish" });
  assert.equal(readRound("No JSON at all.").next, "finish");
});

test("the minutes: a chain keeps real people in order, never the secretary, the last step hands nothing on", () => {
  const reply = JSON.stringify({
    agreed: "Do not move all now.", open: "Nobody tried a restore.",
    verdict: { kind: "chain", title: "Move the old data", steps: [
      { title: "Test a restore", role: "backend", body: "Restore from the backup.", handoff: "What the backup holds." },
      { title: "Me", role: "secretary", body: "x", handoff: "x" },
      { title: "Ghost", role: "ghost", body: "x", handoff: "x" },
      { title: "Read from the new place", role: "frontend", body: "Use the new storage.", handoff: "should be dropped" },
    ] },
  });
  const r = readMinutes(reply, IDS, "secretary")!;
  assert.equal(r.verdict.kind, "chain");
  if (r.verdict.kind !== "chain") return;
  assert.deepEqual(r.verdict.steps.map((s) => s.role), ["backend", "frontend"]);
  assert.equal(r.verdict.steps[1].handoff, "");
  assert.equal(r.verdict.title, "Move the old data");
  assert.equal(r.agreed, "Do not move all now.");
});

test("the minutes: nothing to do, a chain with no usable step (that is nothing to do), too many steps cut, a reply that is not the JSON refused", () => {
  assert.deepEqual(readMinutes('{"agreed":"All good.","open":"","verdict":{"kind":"nothing","why":"It is backed up."}}', IDS, "secretary")!.verdict, { kind: "nothing", why: "It is backed up." });
  assert.equal(readMinutes('{"agreed":"","open":"","verdict":{"kind":"chain","title":"t","steps":[{"title":"a","role":"ghost"}]}}', IDS, "secretary")!.verdict.kind, "nothing");
  const many = Array.from({ length: 9 }, (_, i) => ({ title: `Step ${i}`, role: "backend", body: "b", handoff: "h" }));
  const r = readMinutes(JSON.stringify({ agreed: "", open: "", verdict: { kind: "chain", title: "t", steps: many } }), IDS, "secretary")!;
  assert.equal(r.verdict.kind === "chain" ? r.verdict.steps.length : 0, MAX_STEPS);
  assert.equal(readMinutes("The meeting went well.", IDS, "secretary"), null);
  assert.equal(readMinutes('{"agreed":"x"}', IDS, "secretary"), null);
});

test("the last words of a person's turn are what is kept, a long reply is cut, and a turn is done when the session is ready after one turn", () => {
  assert.equal(lastReply([{ kind: "user", text: "q" }, { kind: "assistant", text: "first" }, { kind: "tool" }, { kind: "assistant", text: "  last words " }]), "last words");
  assert.equal(lastReply([{ kind: "assistant", text: "old" }, { kind: "user", text: "new question" }]), "");
  assert.ok(lastReply([{ kind: "assistant", text: "x".repeat(6000) }]).length <= 4501);
  const s = (run: string, turns: number) => ({ run, turns }) as never;
  assert.equal(turnDone(s("ready", 1)), true);
  assert.equal(turnDone(s("working", 1)), false);
  assert.equal(turnDone(s("ready", 0)), false);
  assert.equal(turnDone(undefined), false);
});

test("the secretary's prompts name the question, the room and the format she must answer in", () => {
  const team = [{ id: "backend", who: "Kit", job: "Backend", brief: "Builds the server." }];
  assert.ok(proposalPrompt("Q?", team, "Kupa").includes('"invite"') && proposalPrompt("Q?", team, "Kupa").includes("backend: Kit, Backend"));
  const m = base();
  assert.ok(roundPrompt(m, 1).includes('{"next": "finish"}') && roundPrompt(m, 1).includes("Kit, Bejo"));
  const mp = minutesPrompt(m, team);
  assert.ok(mp.includes('"kind": "chain"') && mp.includes('"kind": "nothing"') && mp.includes("Between 1 and 6 steps"));
});

test("a meeting that was going when Kona closed is stopped, one that waits for the owner stays, and costs add up", () => {
  const running = setStatus(base(), "running");
  const stale = markStale(running, 5);
  assert.deepEqual([stale.status, stale.endedAt], ["stopped", 5]);
  assert.ok(stale.error?.includes("Kona was closed"));
  assert.equal(markStale(setStatus(base(), "more")).status, "more");
  assert.equal(markStale(setStatus(base(), "proposed")).status, "proposed");
  assert.equal(isActive(running), true);
  const m = withTurn(withTurn(base(), { round: 1, kind: "say", role: "backend", who: "Kit", text: "a", cost: 0.02 }), { round: 1, kind: "say", role: "security", who: "Bejo", text: "b", cost: 0.03 });
  assert.equal(Math.round(totalCost(m) * 100), 5);
});

test("the chairs: the chair and the people invited sit while the meeting goes on, nobody sits when it is over", () => {
  const seats = { secretary: 10, backend: 3, security: 5, frontend: 2 };
  assert.deepEqual(seatedOf(setStatus(base(), "running"), seats), { secretary: 10, backend: 3, security: 5 });
  assert.deepEqual(seatedOf(setStatus(base(), "done"), seats), {});
  assert.deepEqual(seatedOf(undefined, seats), {});
});

test("a meeting is read back from its file, with the verdict and the answer to the chain; an old workflow record is not a meeting", () => {
  let m = setStatus(withTurn(base(), { round: 1, kind: "say", role: "backend", who: "Kit", text: "Hello.", cost: 0.01 }), "done", 9);
  m = { ...m, agreed: "A", open: "B", verdict: { kind: "chain", title: "T", steps: [{ title: "S1", role: "backend", body: "do", handoff: "" }] }, chain: { state: "made", ids: ["T-0001"] } };
  const back = readMeeting(JSON.parse(JSON.stringify(m)))!;
  assert.deepEqual([back.status, back.verdict, back.chain, back.turns.length, back.seats.length], ["done", m.verdict, m.chain, 1, 2]);
  assert.equal(readMeeting({ id: "run-20261101-101010-abcd", workflowId: "w", name: "x", status: "done", startedAt: 1, steps: [] }), null);
  assert.equal(readMeeting(null), null);
  assert.equal(readMeeting({ ...JSON.parse(JSON.stringify(m)), status: "weird" }), null);
});
