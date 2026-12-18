// The runner of the meetings (decision 78 of kona-app.md, as changed on 2026-12-15). It keeps the meetings of the open project and moves the active one on:
// the secretary proposes who to call, the owner presses Start, and then every turn is a fresh short session of one person (the PC runs only a few at once), given the question and what has been said.
// A meeting never starts a session before the owner has asked a question, and the rounds never start before the owner has pressed Start. The record is saved at every change (one file per
// meeting in `.kona/runs/`), so it is not lost when the window is reloaded; one that was going when Kona was closed is shown as stopped.
import { useCallback, useEffect, useRef, useState } from "react";
import { createTicket, loadBrain, meetingSaveNote, runDelete, runList, runSave, updateTicket, type Project, type Role } from "./api";
import type { Session } from "./sessions";
import {
  chainDescription, DEFAULT_ROUNDS, HARD_ROUNDS, isActive, lastReply, markStale, minutesPrompt, newMeeting, proposalPrompt, readMeeting, readMinutes, readProposal, readRound, roundPrompt, setStatus, speakPrompt, TURN_MAX,
  turnDone, withTurn, clip, type Meeting, type Seat, type TeamLine,
} from "./meetingrun";

export type MeetingDeps = {
  project: Project | null;
  roles: Role[];
  sessions: Record<string, Session>;
  /** start the person's session and give it the words; resolves with the id of the session (rejects with a plain reason, for example that the person is busy) */
  startTurn: (role: Role, prompt: string) => Promise<string>;
  stopSession: (id: string) => Promise<void>;
  notify: (text: string) => void;
  /** why a person cannot start now (null when they are free) */
  busy: (roleId: string) => string | null;
};

const CHAIR = "secretary";
const TURN_TIMEOUT = 8 * 60_000;
const plain = (e: unknown) => String(e).replace(/^Error:\s*/, "");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
class Cut extends Error {}


const nameOf = (r: Role) => r.person || r.name;
/** Development builds only (compiled out of releases): a real-window test can start with fewer rounds and make the secretary always want another, to reach the limits cheaply. */
const dev = (key: string): string | null => { if (!import.meta.env.DEV) return null; try { return localStorage.getItem(key); } catch { return null; } };

export function useMeetings(deps: MeetingDeps) {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const d = useRef(deps);
  d.current = deps;
  const ref = useRef<Meeting[]>([]);
  const cut = useRef(new Set<string>()); // the turn that is going on is to be dropped (End the meeting, Delete)
  const ending = useRef(new Set<string>()); // the owner ended the meeting: go to the minutes
  const going = useRef(new Set<string>()); // meetings whose loop is running
  const folder = deps.project?.folder ?? null;

  const get = (id: string): Meeting => ref.current.find((m) => m.id === id)!;
  const commit = useCallback((next: Meeting) => {
    const cur = ref.current;
    ref.current = cur.some((m) => m.id === next.id) ? cur.map((m) => (m.id === next.id ? next : m)) : [next, ...cur];
    setMeetings(ref.current);
    const f = d.current.project?.folder;
    if (f) runSave(f, next).catch((e) => d.current.notify(`Could not save the meeting: ${plain(e)}`));
  }, []);

  useEffect(() => {
    ref.current = []; setMeetings([]);
    if (!folder) return;
    let live = true;
    runList(folder).then((raw) => {
      if (!live) return;
      const read = raw.map(readMeeting).filter((m): m is Meeting => m !== null).map((m) => { const s = markStale(m); if (s !== m) runSave(folder, s).catch(() => {}); return s; });
      ref.current = read; setMeetings(read);
    }).catch(() => {});
    return () => { live = false; };
  }, [folder]);

  const roleOf = (id: string): Role | undefined => d.current.roles.find((r) => r.id === id);
  const team = (): TeamLine[] => d.current.roles.filter((r) => r.id !== CHAIR).map((r) => ({ id: r.id, who: nameOf(r), job: r.name, brief: r.brief.replace(/^You are working as the .*? role\.\s*/i, "") }));
  const roleIds = () => d.current.roles.map((r) => r.id);

  const stopAndWait = async (sid: string) => {
    await d.current.stopSession(sid).catch(() => {});
    for (let k = 0; k < 40 && d.current.sessions[sid] && d.current.sessions[sid].run !== "ended"; k++) await wait(200); // the person is free again before the next turn
  };

  /** One turn of one person: a fresh session, the words, and what they wrote last. Throws Cut when the owner dropped it. */
  const takeTurn = useCallback(async (id: string, role: Role, prompt: string): Promise<{ text: string; cost: number }> => {
    const dep = d.current;
    const busy = dep.busy(role.id);
    if (busy) throw new Error(busy);
    const who = nameOf(role);
    let sid: string | null = null;
    if (cut.current.has(id) || !ref.current.some((m) => m.id === id)) throw new Cut(); // dropped before it began
    commit({ ...get(id), working: { role: role.id, who, since: Date.now() } });
    try {
      sid = await dep.startTurn(role, prompt);
      const started = get(id);
      commit({ ...started, sessionIds: [...(started.sessionIds ?? []), sid], working: { role: role.id, who, sessionId: sid, since: Date.now() } });
      const t0 = Date.now();
      for (;;) {
        if (cut.current.has(id)) throw new Cut();
        const s = d.current.sessions[sid];
        if (s && s.run === "ended") { sid = null; throw new Error(`${who}'s session ended before they answered.`); }
        if (s && turnDone(s)) {
          const text = lastReply(s.items), cost = s.costTotal, done = sid;
          sid = null;
          await stopAndWait(done);
          return { text: text || "(no written answer)", cost };
        }
        if (Date.now() - t0 > TURN_TIMEOUT) throw new Error(`${who} took too long to answer.`);
        await wait(300);
      }
    } finally {
      if (sid) await stopAndWait(sid);
      const now = ref.current.find((m) => m.id === id);
      if (now?.working) commit({ ...now, working: undefined });
    }
  }, [commit]);

  const push = (id: string, t: Parameters<typeof withTurn>[1]) => { if (ref.current.some((m) => m.id === id)) commit(withTurn(get(id), t)); };
  /** the meeting was deleted while it went on: nothing more is done for it */
  const dropped = (id: string) => (cut.current.has(id) && !ending.current.has(id)) || !ref.current.some((m) => m.id === id);

  // ---- the secretary chooses who to call
  const doPropose = useCallback(async (id: string) => {
    const chair = roleOf(CHAIR);
    try {
      if (!chair) throw new Error("There is no secretary in the office, so nobody can chair the meeting.");
      let prompt = proposalPrompt(get(id).question, team(), nameOf(chair));
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await takeTurn(id, chair, prompt);
        push(id, { round: 0, kind: "note", role: CHAIR, who: nameOf(chair), text: "", cost: r.cost });
        const p = readProposal(r.text, roleIds(), CHAIR);
        if (p) {
          const seats: Seat[] = p.invite.map((i) => ({ role: i.role, who: nameOf(roleOf(i.role)!), why: i.why }));
          commit({ ...setStatus(get(id), "proposed"), seats, say: p.say, ask: p.ask });
          return;
        }
        prompt += "\n\nYour last reply was not the JSON that was asked for. Reply again with ONLY the JSON object.";
      }
      throw new Error("The secretary's list could not be read. Ask again.");
    } catch (e) {
      if (e instanceof Cut) { cut.current.delete(id); commit({ ...setStatus(get(id), "stopped"), error: "Stopped before the list was made." }); return; }
      commit({ ...setStatus(get(id), "stopped"), error: plain(e) });
      d.current.notify(`Meeting: ${plain(e)}`);
    }
  }, [takeTurn]);

  /** The owner asks a question. The secretary says who she would call. */
  const ask = useCallback(async (question: string): Promise<Meeting> => {
    const dep = d.current;
    if (!dep.project) throw new Error("Open a project first.");
    if (ref.current.some(isActive)) throw new Error("A meeting is already going on. End it or wait until it is done.");
    const chair = roleOf(CHAIR);
    if (!chair) throw new Error("There is no secretary in the office, so nobody can chair the meeting.");
    const busy = dep.busy(CHAIR);
    if (busy) throw new Error(busy);
    const m = newMeeting(question, { role: CHAIR, who: nameOf(chair) });
    commit(m);
    void doPropose(m.id);
    return m;
  }, [commit, doPropose]);

  /** The secretary asked a question back: the owner's answer goes with the question, and she chooses again. */
  const answerAsk = useCallback((id: string, text: string) => {
    const m = get(id);
    if (!m || m.status !== "proposed" || !text.trim()) return;
    commit({ ...setStatus(m, "proposing"), question: clip(`${m.question}\n\n${m.ask} ${text.trim()}`, 600), ask: "" });
    void doPropose(id);
  }, [commit, doPropose]);

  /** The owner changes the list: remove a person, or add one. */
  const setSeats = useCallback((id: string, seats: Seat[]) => { const m = get(id); if (m && m.status === "proposed") commit({ ...m, seats: seats.slice(0, 5) }); }, [commit]);

  // ---- the rounds
  const speak = async (id: string, seat: Seat, round: number): Promise<void> => {
    const role = roleOf(seat.role);
    if (!role) { push(id, { round, kind: "note", role: seat.role, who: seat.who, text: `${seat.who} is not in the office any more, so they were skipped.`, cost: 0 }); return; }
    try {
      const r = await takeTurn(id, role, speakPrompt(get(id), round, seat.who));
      push(id, { round, kind: "say", role: seat.role, who: seat.who, text: clip(r.text, TURN_MAX), cost: r.cost });
    } catch (e) {
      if (e instanceof Cut) return;
      throw e;
    }
  };

  const callOns = async (id: string, round: number) => {
    while (get(id).callOn.length > 0 && !ending.current.has(id)) {
      const [first, ...rest] = get(id).callOn;
      commit({ ...get(id), callOn: rest });
      const seat = get(id).seats.find((s) => s.role === first);
      if (seat) await speak(id, seat, round);
    }
  };

  const writeMinutes = useCallback(async (id: string) => {
    const chair = roleOf(CHAIR);
    if (!chair) throw new Error("There is no secretary in the office any more.");
    commit(setStatus(get(id), "minutes"));
    cut.current.delete(id);
    const noteIds = await loadBrain(d.current.project!.id).then((b) => b.notes.filter((n) => n.layer === "project").map((n) => n.id)).catch(() => [] as string[]);
    let prompt = minutesPrompt(get(id), team(), noteIds);
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await takeTurn(id, chair, prompt);
      push(id, { round: 0, kind: "note", role: CHAIR, who: nameOf(chair), text: "", cost: r.cost });
      const mins = readMinutes(r.text, roleIds(), CHAIR);
      if (mins) { commit({ ...setStatus(get(id), "done"), agreed: mins.agreed, open: mins.open, verdict: mins.verdict, notes: mins.notes, notesSaved: [] }); return; }
      prompt += "\n\nYour last reply was not the JSON that was asked for. Reply again with ONLY the JSON object.";
    }
    throw new Error("The minutes could not be read. Try again.");
  }, [commit, takeTurn]);

  const go = useCallback(async (id: string) => {
    if (going.current.has(id)) return;
    going.current.add(id);
    try {
      const chair = roleOf(CHAIR);
      if (!chair) throw new Error("There is no secretary in the office any more.");
      if (get(id).status === "running") {
        while (get(id).round < get(id).limit && !ending.current.has(id)) {
          const round = get(id).round + 1;
          for (const seat of get(id).seats) {
            if (ending.current.has(id) || dropped(id)) break;
            await callOns(id, round);
            if (ending.current.has(id) || dropped(id)) break;
            await speak(id, seat, round);
          }
          if (ending.current.has(id) || dropped(id)) break;
          await callOns(id, round);
          // the secretary tells the room where it stands, and whether another round would help
          let next: "continue" | "finish" = "finish";
          try {
            const r = await takeTurn(id, chair, roundPrompt(get(id), round));
            const read = readRound(r.text);
            next = dev("kona.meeting.more") === "1" ? "continue" : read.next;
            push(id, { round, kind: "chair", role: CHAIR, who: nameOf(chair), text: clip(read.say, TURN_MAX), cost: r.cost });
          } catch (e) { if (!(e instanceof Cut)) throw e; break; }
          commit({ ...get(id), round, next });
          if (next === "finish") break;
        }
        if (dropped(id)) return;
        const m = get(id);
        if (!ending.current.has(id) && m.next === "continue" && m.round >= m.limit && m.limit < HARD_ROUNDS) { commit(setStatus(m, "more")); return; }
      }
      if (dropped(id)) return;
      await writeMinutes(id);
    } catch (e) {
      if (!(e instanceof Cut) && !dropped(id)) { commit({ ...setStatus(get(id), "stopped"), error: plain(e) }); d.current.notify(`Meeting: ${plain(e)}`); }
    } finally {
      going.current.delete(id); ending.current.delete(id); cut.current.delete(id);
    }
  }, [commit, takeTurn, writeMinutes]);

  /** The owner pressed Start on the list. */
  const start = useCallback((id: string) => {
    const m = get(id);
    if (!m || m.status !== "proposed" || m.seats.length === 0) return;
    for (const s of m.seats) { const b = d.current.busy(s.role); if (b) { d.current.notify(b); return; } }
    commit({ ...setStatus(m, "running"), round: 0, limit: Math.max(1, Math.min(HARD_ROUNDS, Number(dev("kona.meeting.limit")) || DEFAULT_ROUNDS)), next: undefined });
    void go(id);
  }, [commit, go]);

  /** One more round, asked for by the owner when the limit was reached and people still disagree. */
  const more = useCallback((id: string) => {
    const m = get(id);
    if (!m || m.status !== "more" || m.limit >= HARD_ROUNDS) return;
    commit({ ...setStatus(m, "running"), limit: m.limit + 1 });
    void go(id);
  }, [commit, go]);

  /** End the meeting now: the person who is talking is dropped and the secretary writes the minutes from what was said. */
  const finish = useCallback((id: string) => {
    const m = get(id);
    if (!m) return;
    if (m.status === "running") { ending.current.add(id); cut.current.add(id); return; } // the loop drops the turn and goes to the minutes
    if (m.status === "proposing") { cut.current.add(id); return; } // nothing was said yet: it just stops
    if ((m.status === "more" || m.status === "stopped") && m.turns.some((t) => t.kind === "say")) void go(id);
  }, [go]);

  /** A meeting that stopped because of a problem: ask again (no list yet) or write the minutes from what was said. */
  const retry = useCallback((id: string) => {
    const m = get(id);
    if (!m || m.status !== "stopped") return;
    if (ref.current.some(isActive)) { d.current.notify("A meeting is already going on."); return; }
    if (m.seats.length === 0) { commit({ ...setStatus(m, "proposing"), error: undefined }); void doPropose(id); return; }
    commit({ ...setStatus(m, "minutes"), error: undefined });
    void go(id);
  }, [commit, doPropose, go]);

  /** What the owner says in the meeting: everybody hears it from their next turn on. A name at the start calls that person to speak next. */
  const say = useCallback((id: string, text: string): string | null => {
    const m = get(id);
    const t = text.trim();
    if (!m || !t) return null;
    if (m.status === "done" && m.seats.length > 0) {
      // the meeting is over and the owner has more to say: the same people hear it and talk one more round, then the secretary writes new minutes
      if (ref.current.some((x) => x.id !== id && isActive(x))) { d.current.notify("A meeting is already going on."); return null; }
      for (const s of m.seats) { const b = d.current.busy(s.role); if (b) { d.current.notify(b); return null; } }
      const was = m.chain?.state === "made" ? m.chain.ids.filter(Boolean) : [];
      const made = was.length ? withTurn(m, { round: m.round, kind: "note", role: "", who: "", text: `The chain was made before this: ${was.join(" → ")}. They stay on the Board.`, cost: 0 }) : m;
      commit({ ...setStatus(made, "running"), verdict: undefined, agreed: "", open: "", chain: undefined, notes: undefined, notesSaved: undefined, next: undefined, callOn: [], limit: m.round + 1, error: undefined });
      push(id, { round: m.round + 1, kind: "owner", role: "", who: "You", text: clip(t, 1000), cost: 0 });
      void go(id);
      return null;
    }
    if (!(m.status === "running" || m.status === "more")) return null;
    push(id, { round: m.round + 1, kind: "owner", role: "", who: "You", text: clip(t, 1000), cost: 0 });
    const name = /^@?([\p{L}][\p{L}'-]*)\s*[,:]?\s+/u.exec(t)?.[1].toLowerCase();
    const seat = name ? m.seats.find((s) => s.who.toLowerCase().split(/[\s,]+/)[0] === name) : undefined;
    if (seat) { commit({ ...get(id), callOn: [...get(id).callOn.filter((r) => r !== seat.role), seat.role] }); return seat.who; }
    return null;
  }, [commit, go]);

  const remove = useCallback(async (id: string) => {
    const m = get(id);
    if (!m) return;
    ending.current.delete(id); cut.current.add(id);
    for (let k = 0; k < 40 && going.current.has(id); k++) await wait(200);
    ref.current = ref.current.filter((x) => x.id !== id); setMeetings(ref.current);
    const f = d.current.project?.folder;
    if (f) runDelete(f, id).catch(() => {});
    cut.current.delete(id);
  }, []);

  /** Make the chain: one ticket for each step, in the order of the steps (so T-0001 is step 1) with its done-when text; the steps nobody waits for are Ready. Then the links, from each ticket to every ticket that carries on from it, so
   * a chain can branch and join. Returns the ids in step order. */
  const makeChain = useCallback(async (id: string): Promise<string[]> => {
    const m = get(id), dep = d.current;
    if (!dep.project || !m || m.verdict?.kind !== "chain" || m.chain?.state === "made") throw new Error("There is no chain to make.");
    const steps = m.verdict.steps, ids: string[] = new Array(steps.length).fill("");
    const who = (i: number) => nameOf(roleOf(steps[i].role) ?? ({ name: steps[i].role } as Role));
    const waits = (i: number) => steps.flatMap((s, k) => (s.then.includes(i) ? [k] : []));
    try {
      for (let i = 0; i < steps.length; i++) {
        const s = steps[i];
        const t = await createTicket(dep.project.id, {
          title: s.title, role: s.role, acceptance: s.done || undefined, status: waits(i).length === 0 ? "ready" : "backlog",
          description: chainDescription(m, s, i, steps.length, s.then.map((j) => ({ title: steps[j].title, who: who(j) })), waits(i).map((k) => ({ id: ids[k], title: steps[k].title }))),
          workflow: m.verdict.title,
        });
        ids[i] = t.id;
      }
      for (let i = 0; i < steps.length; i++) if (steps[i].then.length) await updateTicket(dep.project.id, ids[i], { hands_off_to: steps[i].then.map((j) => ids[j]) });
    } catch (e) {
      throw new Error(`Made ${ids.filter(Boolean).length} of ${steps.length} tickets, then: ${plain(e)}. Look at the Board before trying again.`);
    }
    commit({ ...get(id), chain: { state: "made", ids } });
    return ids;
  }, [commit]);

  /** Write the notes the minutes proposed into the project's brain (the owner pressed Save). Each is a note of its own, never over an existing one. Returns the ids written. */
  const saveNotes = useCallback(async (id: string): Promise<string[]> => {
    const m = get(id), dep = d.current;
    if (!dep.project || !m?.notes?.length) throw new Error("There are no notes to save.");
    const saved = [...(m.notesSaved ?? [])];
    for (const n of m.notes) {
      const wrote = await meetingSaveNote(dep.project.id, { title: n.title, kind: n.kind, topic: n.topic, body: n.body, session: m.id, role: m.chair.role });
      saved.push(wrote);
    }
    commit({ ...get(id), notesSaved: saved });
    return saved;
  }, [commit]);

  const declineChain = useCallback((id: string) => { const m = get(id); if (m && m.verdict?.kind === "chain" && !m.chain) commit({ ...m, chain: { state: "declined", ids: [] } }); }, [commit]);

  return { meetings, ask, answerAsk, setSeats, start, more, finish, retry, say, remove, makeChain, declineChain, saveNotes };
}
