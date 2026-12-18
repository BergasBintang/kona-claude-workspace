// A meeting (decision 78 of kona-app.md, as changed on 2026-12-15): the owner asks a question, the Secretary (Kupa, in the chair) says who she would call, and when the owner
// presses Start the people talk in rounds in one shared chat. They only look and report; nobody changes a file. The Secretary ends it with the minutes and one of two results:
// nothing to do, or a chain of tickets that the owner can make with one button.
//
// Every turn is a fresh, short session of the person (the PC runs only a few at once), given the question and what has been said so far. This file holds the record of a meeting
// (kept as one plain file in `.kona/runs/`), the words said to each person, and the reading of what the Secretary writes back. The sums are here, apart from the screen, to be tested.
import type { Session } from "./sessions.ts";

export const DEFAULT_ROUNDS = 3;
export const HARD_ROUNDS = 5;
export const MAX_SEATS = 5;
export const MAX_STEPS = 8;
export const MAX_NOTES = 3;
/** the longest thing one person says in one turn that is kept and handed on */
export const TURN_MAX = 1500;
const TEXT_MAX = 1200;

export type Seat = { role: string; who: string; why: string };
export type TurnKind = "say" | "chair" | "owner" | "note";
export type Turn = { id: string; round: number; kind: TurnKind; role: string; who: string; text: string; cost: number; at: number };
/** One ticket of the chain. `then` lists the steps (counted from 0) that carry on from this one, so a chain can branch (two steps start when this one ends) and join (one step waits for two). */
export type ChainStep = { title: string; role: string; body: string; handoff: string; done: string; then: number[] };
/** A note the secretary would keep for the team (a decision, a fact, an open question); it is written to the brain only when the owner presses Save. */
export type MeetingNote = { title: string; kind: "decision" | "topic" | "open" | "note"; topic: string; body: string };
export type Verdict = { kind: "nothing"; why: string } | { kind: "chain"; title: string; steps: ChainStep[] };
/** proposing: the Secretary is choosing who to call; proposed: the list waits for the owner; running: the rounds go on; more: the limit is reached and the owner is asked for one more round;
 * minutes: the Secretary is writing them; done; stopped: cut short (it can write the minutes from what was said) */
export type MeetingStatus = "proposing" | "proposed" | "running" | "more" | "minutes" | "done" | "stopped";
export type Meeting = {
  id: string; question: string; status: MeetingStatus; startedAt: number; endedAt?: number;
  chair: { role: string; who: string };
  seats: Seat[];
  /** what the Secretary said about her list, or the one question she asked back */
  say: string; ask: string;
  /** the rounds that are finished, and the most there may be now (3 to begin with, one more each time the owner asks, 5 at the most) */
  round: number; limit: number;
  turns: Turn[];
  /** people the owner asked to speak next, by role id */
  callOn: string[];
  /** who is being asked something right now */
  working?: { role: string; who: string; sessionId?: string; since: number };
  /** the Secretary's last word on whether another round would help */
  next?: "continue" | "finish";
  agreed?: string; open?: string; verdict?: Verdict;
  /** the owner's answer to a chain: the tickets that were made, or that it was left */
  chain?: { state: "made" | "declined"; ids: string[] };
  /** notes the minutes propose, and the ids of the ones the owner saved */
  notes?: MeetingNote[]; notesSaved?: string[];
  /** every session this meeting started: they are not the person's own conversations, so History and the person's chat leave them out */
  sessionIds?: string[];
  error?: string;
};

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const letters = "abcdefghijklmnopqrstuvwxyz0123456789";

export function newMeeting(question: string, chair: { role: string; who: string }, now = Date.now(), rnd: () => number = Math.random): Meeting {
  const d = new Date(now);
  const tag = Array.from({ length: 4 }, () => letters[Math.floor(rnd() * letters.length) % letters.length]).join("");
  return {
    id: `meeting-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${tag}`,
    question: question.trim().slice(0, 600), status: "proposing", startedAt: now, chair, seats: [], say: "", ask: "", round: 0, limit: DEFAULT_ROUNDS, turns: [], callOn: [],
  };
}

export const isActive = (m: Meeting): boolean => m.status === "proposing" || m.status === "running" || m.status === "minutes";
/** The people stay at the table, and cannot start a conversation of their own, until the meeting is finished (or the owner starts a new one): true for every status but done. */
export const holdsSeats = (m: Meeting | undefined): m is Meeting => !!m && m.status !== "done";
export const totalCost = (m: Meeting): number => m.turns.reduce((n, t) => n + (t.cost || 0), 0);
export const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n).trimEnd() + "…" : s);

/** What a person wrote at the end of their turn: the last thing Claude said, cut to TURN_MAX. Items are the session's items, in order. */
export function lastReply(items: { kind: string; text?: string }[], max = TURN_MAX * 3): string {
  let text = "";
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === "user") break;
    if (it.kind === "assistant" && typeof it.text === "string" && it.text.trim() !== "") { text = it.text.trim(); break; }
  }
  return text.length > max ? text.slice(0, max).trimEnd() + "…" : text;
}

/** Has this session finished one turn and is it waiting for the next message (not working, not asking the owner something)? */
export const turnDone = (s: Session | undefined): boolean => !!s && s.run === "ready" && s.turns >= 1;

// ---- what has been said, as the people are told it
export function transcript(m: Meeting): string {
  const out: string[] = [];
  let round = 0;
  for (const t of m.turns) {
    if (t.kind === "note") continue;
    if (t.round !== round && t.kind !== "owner") { round = t.round; out.push(`--- Round ${round} ---`); }
    out.push(t.kind === "owner" ? `The owner said: ${t.text}` : `${t.who}${t.kind === "chair" ? " (the chair)" : ""}: ${t.text}`);
  }
  return out.length ? out.join("\n\n") : "(nobody has spoken yet)";
}

const room = (m: Meeting) => m.seats.map((s) => `${s.who}`).join(", ");
const RULES = "This is a meeting that only looks and reports. Do not change anything: no files, no commands that change things, no plans. You may read the project to check a fact. Answer in plain words, in under 150 words, with no title and no list of headings.";

export type TeamLine = { id: string; who: string; job: string; brief: string };

export function proposalPrompt(question: string, team: TeamLine[], chairWho: string): string {
  return [
    `You are ${chairWho}, the secretary, in the chair of a team meeting. The owner wants the meeting to find out:\n"${question}"`,
    `The people you may call (id, name and job, what they do):\n${team.map((t) => `- ${t.id}: ${t.who}, ${t.job}. ${clip(t.brief, 160)}`).join("\n")}`,
    `Choose who to call: the people whose work bears on the question, at most ${MAX_SEATS}, and only as many as the question needs (two or three is usual). Never call yourself. Give each a short reason in plain words. If the question is too vague to choose, ask ONE short question back instead.`,
    `Do not use tools and do not make a plan. Reply with ONLY a JSON object, nothing before or after it:\n{"say": "one sentence to the owner about your list", "invite": [{"role": "<id from the list>", "why": "<reason>"}], "ask": ""}\nIf you ask a question, put it in "ask" and leave "invite" empty.`,
  ].join("\n\n");
}

export function speakPrompt(m: Meeting, round: number, who: string): string {
  const last = round >= m.limit;
  const task = round === 1
    ? "Round 1, findings. Say what you found about the question, from your own job's point of view. Look at the project if that helps."
    : `Round ${round}, answering each other. React to what the others said: say where you agree, where you disagree and why, and add what they missed. Do not repeat what you said before.${last ? " This is the last round: say your final view, and what you would do." : ""}`;
  return [
    `You are ${who}, in a team meeting. The question is:\n"${m.question}"\nIn the room: ${room(m)}. The secretary, ${m.chair.who}, is in the chair.`,
    RULES,
    `What has been said so far:\n${transcript(m)}`,
    task,
  ].join("\n\n");
}

export function roundPrompt(m: Meeting, round: number): string {
  return [
    `You are ${m.chair.who}, the secretary, in the chair of a team meeting. The question is:\n"${m.question}"\nIn the room: ${room(m)}.`,
    `What has been said so far:\n${transcript(m)}`,
    `Round ${round} is over. Tell the room, in two or three plain sentences, what has been found, where people agree and where they disagree. Do not add your own opinion. Do not use tools.\nThen, on the last line, only this JSON: {"next": "finish"} when the question is answered or people agree, or {"next": "continue"} when an important disagreement remains that another round could settle.`,
  ].join("\n\n");
}

export function minutesPrompt(m: Meeting, team: TeamLine[], noteIds: string[] = []): string {
  return [
    `You are ${m.chair.who}, the secretary, in the chair of a team meeting. The question was:\n"${m.question}"`,
    `What was said:\n${transcript(m)}`,
    `The people who can be given work (id, name, job):\n${team.map((t) => `- ${t.id}: ${t.who}, ${t.job}`).join("\n")}`,
    `Write the minutes. Do not use tools. Reply with ONLY a JSON object, nothing before or after it:\n{"agreed": "what the room agreed, in one or two sentences", "open": "what is still open or disagreed, in one or two sentences, or an empty string", "verdict": <one of the two below>, "notes": [<zero to ${MAX_NOTES} notes>]}\n` +
      `Nothing to do: {"kind": "nothing", "why": "one sentence"}\n` +
      `Work to do: {"kind": "chain", "title": "a short name for the whole job", "steps": [{"title": "short ticket title", "role": "<id from the list>", "body": "what to do and why, two to four sentences, with where to look", "done_when": "how the owner can tell this ticket is finished", "handoff": "what this person must tell the people who carry on from them (empty when nobody does)", "then": [<numbers of the steps that carry on from this one>]}]}\n` +
      `Make the work as a real set of tickets, the way a good product owner would: between 1 and ${MAX_STEPS} steps, numbered from 1 in the order they are written, one ticket for one person each. "then" says which steps carry on from this one and may only point to a LATER step. Two steps may carry on from the same one when they can run side by side, and one step may be named by two steps when it needs both done first. A step nothing carries on from is a last step. Give each ticket a done_when the owner can check. Give the work to the person best placed to do it, not only to people who spoke. Use a chain only when there is real work.\n` +
      `A note keeps what the team must still know when this meeting is forgotten, so every later session finds it in the brain: {"title": "3 to 10 words", "kind": "decision" or "topic" or "open" or "note", "topic": "a short topic name, or empty", "body": "the text, in plain words, up to 150 words, linking to an existing note with [[its-id]] where it belongs"}. Write a note only for a decision with its reason, a fact the code does not show, or an open question that must not be lost. No secrets, no keys. Write none when the meeting settled nothing worth keeping.` +
      (noteIds.length ? `\nNotes the brain already has (link to these with [[id]]): ${noteIds.slice(0, 30).join(", ")}.` : ""),
  ].join("\n\n");
}

// ---- reading what the secretary writes back

/** The first complete JSON object in a text (the secretary may write a sentence before it, or a code fence around it). Null when there is none. */
export function extractJson(text: string): unknown | null {
  for (let start = text.indexOf("{"); start >= 0; start = text.indexOf("{", start + 1)) {
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === "\"") inStr = false; continue; }
      if (c === "\"") inStr = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) {
        try { return JSON.parse(text.slice(start, i + 1)); } catch { break; }
      }
    }
  }
  return null;
}

const str = (x: unknown, max: number): string => (typeof x === "string" ? clip(x.trim(), max) : "");

export type Proposal = { say: string; ask: string; invite: { role: string; why: string }[] };

/** The list the secretary proposes. Names that are not people of the office, the chair herself and repeats are dropped; at most MAX_SEATS. Null when the reply is not the JSON asked for. */
export function readProposal(text: string, roleIds: string[], chairRole: string): Proposal | null {
  const o = extractJson(text) as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return null;
  const invite: Proposal["invite"] = [];
  if (Array.isArray(o.invite)) {
    for (const v of o.invite as Record<string, unknown>[]) {
      const role = str(v?.role, 60);
      if (!role || role === chairRole || !roleIds.includes(role) || invite.some((i) => i.role === role)) continue;
      invite.push({ role, why: str(v?.why, 200) });
      if (invite.length >= MAX_SEATS) break;
    }
  }
  const ask = str(o.ask, 300);
  if (invite.length === 0 && !ask) return null;
  return { say: str(o.say, 300), ask: invite.length ? "" : ask, invite };
}

/** The secretary's words at the end of a round, without the JSON line, and whether she would go on. A reply with no JSON counts as "finish" (a round costs money; the owner can always ask for one more). */
export function readRound(text: string): { say: string; next: "continue" | "finish" } {
  const o = extractJson(text) as Record<string, unknown> | null;
  const next = o && o.next === "continue" ? "continue" : "finish";
  const at = text.indexOf("{");
  const say = (at >= 0 && o ? text.slice(0, at) : text).replace(/```(?:json)?\s*$/i, "").trim();
  return { say: say || text.trim(), next };
}

/** The notes the secretary proposes: a title and a text each, at most MAX_NOTES; the kind is one of four (a note otherwise). */
export function readNotes(v: unknown): MeetingNote[] {
  if (!Array.isArray(v)) return [];
  const out: MeetingNote[] = [];
  for (const n of v as Record<string, unknown>[]) {
    const title = str(n?.title, 120), body = str(n?.body, 1500);
    if (!title || !body) continue;
    const kind = (["decision", "topic", "open", "note"].includes(String(n?.kind)) ? n.kind : "note") as MeetingNote["kind"];
    out.push({ title, kind, topic: str(n?.topic, 40), body });
    if (out.length >= MAX_NOTES) break;
  }
  return out;
}

export type Minutes = { agreed: string; open: string; verdict: Verdict; notes: MeetingNote[] };

/** The minutes. A chain keeps only steps for people of the office (never the secretary), with a title, at most MAX_STEPS. "then" counts the steps as the secretary wrote them (from 1); a step that was dropped
 * moves the others up, and only a LATER step may be named, so there is never a loop. With no "then" anywhere the steps run one after the other. A step nothing carries on from hands nothing on. Null when the reply is not usable. */
export function readMinutes(text: string, roleIds: string[], chairRole: string): Minutes | null {
  const o = extractJson(text) as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return null;
  const v = (o.verdict ?? {}) as Record<string, unknown>;
  const agreed = str(o.agreed, TEXT_MAX), open = str(o.open, TEXT_MAX);
  const notes = readNotes(o.notes);
  if (v.kind === "chain" && Array.isArray(v.steps)) {
    const steps: ChainStep[] = [], kept: number[] = [];
    for (const [i, s] of (v.steps as Record<string, unknown>[]).entries()) {
      const role = str(s?.role, 60), title = str(s?.title, 160);
      if (!title || !role || role === chairRole || !roleIds.includes(role)) continue;
      steps.push({ title, role, body: str(s?.body, TEXT_MAX), handoff: str(s?.handoff, 400), done: str(s?.done_when, 400), then: Array.isArray(s?.then) ? (s.then as unknown[]).map(Number) : [] });
      kept.push(i + 1);
      if (steps.length >= MAX_STEPS) break;
    }
    if (steps.length > 0) {
      const place = new Map(kept.map((n, k) => [n, k]));
      const given = steps.some((s) => s.then.length > 0);
      steps.forEach((s, k) => { s.then = [...new Set(s.then.map((n) => place.get(n)).filter((j): j is number => j !== undefined && j > k))].sort((x, y) => x - y); });
      if (!given) steps.forEach((s, k) => { if (k < steps.length - 1) s.then = [k + 1]; });
      steps.forEach((s) => { if (s.then.length === 0) s.handoff = ""; });
      return { agreed, open, verdict: { kind: "chain", title: str(v.title, 120) || steps[0].title, steps }, notes };
    }
  }
  if (v.kind === "nothing" || v.kind === "chain") return { agreed, open, verdict: { kind: "nothing", why: str(v.why, 300) || "Nothing needs to be done." }, notes };
  return null;
}

export function chainDescription(m: Meeting, step: ChainStep, index: number, total: number, next: { title: string; who: string }[] = [], before: { id: string; title: string }[] = []): string {
  const lines = [step.body.trim() || step.title, `From a meeting about: ${m.question}`];
  if (m.agreed) lines.push(`The meeting agreed: ${m.agreed}`);
  if (m.open) lines.push(`Still open: ${m.open}`);
  lines.push(`This is step ${index + 1} of ${total}.`);
  if (before.length) lines.push(`It starts when ${before.map((b) => `${b.id} (${b.title})`).join(" and ")} ${before.length === 1 ? "is" : "are"} in Review or Done. Read their handoff first.`);
  if (next.length && step.handoff) lines.push(`When you finish, hand over to ${next.map((n) => `${n.who} (${n.title})`).join(" and ")}: ${step.handoff}`);
  return lines.join("\n\n");
}

// ---- the changes of a meeting. Each returns a new meeting; the one that was given is never changed.
export const withTurn = (m: Meeting, t: Omit<Turn, "id" | "at"> & { at?: number }): Meeting => ({ ...m, turns: [...m.turns, { ...t, id: `t${m.turns.length + 1}`, at: t.at ?? Date.now() }] });
export const setStatus = (m: Meeting, status: MeetingStatus, now = Date.now()): Meeting => ({ ...m, status, working: undefined, ...(status === "done" || status === "stopped" ? { endedAt: now } : { endedAt: undefined }) });

/** A meeting that was going when Kona was closed has no session any more: it is shown as stopped. One that waits for the owner's answer (more, proposed) stays as it is. */
export function markStale(m: Meeting, now = Date.now()): Meeting {
  if (!isActive(m)) return m;
  return { ...setStatus(m, "stopped", now), error: "Kona was closed while the meeting was going on." };
}

/** Who sits at the meeting table while the meeting goes on: the chair and everybody invited. `seatOf` gives each person's chair number. */
export function seatedOf(m: Meeting | undefined, seatOf: Record<string, number>): Record<string, number> {
  if (!holdsSeats(m)) return {};
  const out: Record<string, number> = {};
  for (const r of [m.chair.role, ...m.seats.map((s) => s.role)]) if (seatOf[r] !== undefined) out[r] = seatOf[r];
  return out;
}

function readVerdict(v: unknown): Verdict | undefined {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return undefined;
  if (o.kind === "nothing") return { kind: "nothing", why: str(o.why, 300) };
  if (o.kind !== "chain" || !Array.isArray(o.steps)) return undefined;
  const steps = (o.steps as Record<string, unknown>[]).slice(0, MAX_STEPS).map((s) => ({ title: str(s?.title, 160), role: str(s?.role, 60), body: str(s?.body, TEXT_MAX), handoff: str(s?.handoff, 400), done: str(s?.done, 400), then: (Array.isArray(s?.then) ? (s.then as unknown[]) : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < MAX_STEPS) })).filter((s) => s.title && s.role);
  return steps.length ? { kind: "chain", title: str(o.title, 120) || steps[0].title, steps } : undefined;
}

/** Is this record a meeting that the screen can use? Records come from files, so every part is checked. Old records of the workflows that ran by themselves are not meetings. */
export function readMeeting(v: unknown): Meeting | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const id = str(o.id, 60), question = str(o.question, 600), startedAt = num(o.startedAt);
  if (!id.startsWith("meeting-") || !question || startedAt === null) return null;
  if (!["proposing", "proposed", "running", "more", "minutes", "done", "stopped"].includes(String(o.status))) return null;
  const chair = o.chair as Record<string, unknown> | undefined;
  if (!chair || !str(chair.role, 60)) return null;
  const seats = (Array.isArray(o.seats) ? o.seats : []).slice(0, MAX_SEATS).map((s: Record<string, unknown>) => ({ role: str(s?.role, 60), who: str(s?.who, 80), why: str(s?.why, 200) })).filter((s) => s.role);
  const turns: Turn[] = (Array.isArray(o.turns) ? o.turns : []).slice(0, 200).map((t: Record<string, unknown>, i: number) => ({
    id: str(t?.id, 20) || `t${i + 1}`, round: num(t?.round) ?? 0, kind: (["say", "chair", "owner", "note"].includes(String(t?.kind)) ? t.kind : "say") as TurnKind,
    role: str(t?.role, 60), who: str(t?.who, 80), text: str(t?.text, TURN_MAX + 400), cost: num(t?.cost) ?? 0, at: num(t?.at) ?? 0,
  }));
  const verdict = readVerdict(o.verdict);
  const ch = o.chain as Record<string, unknown> | undefined;
  return {
    id, question, status: o.status as MeetingStatus, startedAt, endedAt: num(o.endedAt) ?? undefined,
    chair: { role: str(chair.role, 60), who: str(chair.who, 80) }, seats, say: str(o.say, 300), ask: str(o.ask, 300),
    round: Math.max(0, Math.min(HARD_ROUNDS, num(o.round) ?? 0)), limit: Math.max(1, Math.min(HARD_ROUNDS, num(o.limit) ?? DEFAULT_ROUNDS)), turns,
    callOn: (Array.isArray(o.callOn) ? o.callOn : []).filter((x): x is string => typeof x === "string").slice(0, 5),
    next: o.next === "continue" || o.next === "finish" ? o.next : undefined,
    agreed: str(o.agreed, TEXT_MAX) || undefined, open: str(o.open, TEXT_MAX) || undefined, verdict,
    chain: ch && (ch.state === "made" || ch.state === "declined") ? { state: ch.state, ids: (Array.isArray(ch.ids) ? ch.ids : []).filter((x): x is string => typeof x === "string").slice(0, MAX_STEPS) } : undefined,
    notes: readNotes(o.notes), notesSaved: (Array.isArray(o.notesSaved) ? o.notesSaved : []).filter((x): x is string => typeof x === "string").slice(0, MAX_NOTES),
    sessionIds: (Array.isArray(o.sessionIds) ? o.sessionIds : []).filter((x): x is string => typeof x === "string").slice(-300),
    error: str(o.error, 400) || undefined,
  };
}

/** One line for the top of the meeting. */
export function meetingWords(m: Meeting, waitingOnYou = false): string {
  if (m.status === "done") return "Finished";
  if (m.status === "stopped") return "Stopped";
  if (m.status === "proposed") return "Waiting for you to start";
  if (m.status === "more") return "Waiting for your answer";
  if (m.status === "proposing") return "Choosing who to call";
  if (m.status === "minutes") return "Writing the minutes";
  return waitingOnYou ? "Waiting on you" : `Round ${Math.min(m.round + 1, m.limit)} of ${m.limit}`;
}
