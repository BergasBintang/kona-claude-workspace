// The Meeting (decision 78 of kona-app.md, as changed on 2026-12-15): the sheet that the long table of the meeting room opens. The owner asks a question; the secretary (in the chair) says who she
// would call and why; the owner presses Start; the people talk in rounds in one group chat (they only look and report); the secretary writes the minutes, and the result is either "nothing to do"
// or a chain of tickets that one button makes. Behind the chat every turn is a short session of one person; lib/usemeeting.ts moves the meeting on, lib/meetingrun.ts holds the words and the sums.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { DEFAULT_ROUNDS, HARD_ROUNDS, MAX_SEATS, isActive, meetingWords, totalCost, type Meeting as MeetingRecord, type Seat, type Turn } from "../lib/meetingrun";
import { dollars, type Session } from "../lib/sessions";
import { roleLabel, type Project, type Role } from "../lib/api";
import { Markdown } from "./brain/Markdown";
import { PermissionCard, QuestionCard } from "./Chat";
import { Help } from "./Help";
import { IconButton } from "./Icon";
import { Select } from "./pick";
import { Button, Glyph, RoleMark, type GlyphState } from "./ui";

export type MeetingTab = "discuss" | "history";
export const MEETING_TABS: { id: MeetingTab; label: string }[] = [{ id: "discuss", label: "Discuss" }, { id: "history", label: "History" }];

export type MeetingProps = {
  /** the page of the sheet: the room, or the list of past meetings (the tabs sit in the sheet's header, like the other pages) */
  tab: MeetingTab; onTab: (t: MeetingTab) => void;
  project: Project | null; roles: Role[];
  meetings: MeetingRecord[]; sessions: Record<string, Session>;
  onAsk: (question: string) => Promise<void>;
  onAnswerAsk: (id: string, text: string) => void;
  onSetSeats: (id: string, seats: Seat[]) => void;
  onStart: (id: string) => void;
  onMore: (id: string) => void;
  onFinish: (id: string) => void;
  onRetry: (id: string) => void;
  /** the owner writes in the meeting; resolves with the name of the person it was for (a name at the start calls them to speak next), or null */
  onSay: (id: string, text: string) => string | null;
  onRemove: (id: string) => void;
  onMakeChain: (id: string) => Promise<string[]>;
  onDecline: (id: string) => void;
  /** write the notes the minutes proposed into the project's brain; resolves with the ids */
  onSaveNotes: (id: string) => Promise<string[]>;
  notify: (text: string) => void;
  dispatch: (a: any) => void;
};

const when = (t: number) => new Date(t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const personOf = (roles: Role[], id: string) => { const r = roles.find((x) => x.id === id); return r ? (r.person || r.name) : id; };

export function Meeting(p: MeetingProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const history = p.tab === "history";
  const setHistory = (h: boolean) => p.onTab(h ? "history" : "discuss");
  const newest = p.meetings[0]?.id ?? null;
  useEffect(() => { setPicked(null); setComposing(false); setHistory(false); }, [newest]); // a new meeting is the one to look at
  const m = p.meetings.find((x) => x.id === (picked ?? newest)) ?? null;

  if (!p.project) return <div className="flex flex-1 items-center justify-center text-text-tertiary">Open a project first.</div>;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {history
        ? <History {...p} onOpen={(id) => { setPicked(id); setComposing(false); setHistory(false); }} onNew={() => { setHistory(false); setComposing(true); }} />
        : !m || composing ? <Ask {...p} onCancel={m ? () => setComposing(false) : undefined} />
        : <Room {...p} m={m} onNew={() => setComposing(true)} />}
    </div>
  );
}

/** The question. */
function Ask({ roles, onAsk, onCancel }: MeetingProps & { onCancel?: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chair = roles.find((r) => r.id === "secretary");
  const go = async () => {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true); setError(null);
    try { await onAsk(q); setText(""); } catch (e) { setError(String(e).replace(/^Error:\s*/, "")); } finally { setBusy(false); }
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-8">
      <div className="flex items-center gap-3">
        <h1 className="m-0 text-[24px] leading-8 font-bold">A new question</h1>
        <Help title="The meeting">
          <p className="m-0">Write what the meeting should find out. {chair ? `${chair.person || chair.name}, the secretary,` : "The secretary"} says who she would call and why. Nothing starts until you press Start.</p>
          <p className="m-0">The people talk in rounds, in one chat. They only look at the project and report: nobody changes a file. At the end the secretary writes the minutes, and the result is either nothing to do, or a chain of tickets that one button makes.</p>
        </Help>
      </div>
      {chair && <div className="flex items-center gap-3"><RoleMark roleId={chair.id} size={36} /><span className="text-[15px] leading-6 text-text-secondary"><b className="text-text">{roleLabel(chair)}</b> is in the chair. Tell her what the meeting should find out.</span></div>}
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} aria-label="What should the meeting find out?" placeholder="For example: should we move the old customer data to the new storage now, or wait?"
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void go(); } }}
        className="min-h-[120px] w-full border border-line-strong bg-inset px-3.5 py-3 text-[15px] leading-6 text-text placeholder:text-text-tertiary" />
      {error && <p role="alert" className="m-0 text-[14px] leading-5 text-state-left">{error}</p>}
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] leading-5 text-text-tertiary">Nobody works until you press Start the meeting.</span>
        <span className="flex gap-2">{onCancel && <Button variant="quiet" onClick={onCancel}>Back</Button>}<Button onClick={() => void go()} disabled={!text.trim() || busy}>{busy ? "Asking…" : "Ask who to call"}</Button></span>
      </div>
    </div>
  );
}

function Room(p: MeetingProps & { m: MeetingRecord; onNew: () => void }) {
  const { m, roles, sessions } = p;
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => setConfirmDelete(false), [m.id]);
  const live = m.working?.sessionId ? sessions[m.working.sessionId] : undefined;
  const waitingOnYou = !!live && live.run === "waiting";
  const active = m.status === "proposing" || m.status === "running" || m.status === "minutes";
  const glyph: GlyphState = m.status === "done" ? "done" : m.status === "stopped" ? "stopped" : m.status === "proposed" || m.status === "more" || waitingOnYou ? "waiting" : "live";
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-subtle px-8 py-3">
        <span className="min-w-[220px] flex-1 truncate text-[15px] leading-6 font-bold" title={m.question}>{m.question} <span className="font-normal text-text-tertiary">· {when(m.startedAt)}</span></span>
        <span className="flex items-center gap-2 text-[14px] leading-5 font-bold"><Glyph state={glyph} size={16} />{meetingWords(m, waitingOnYou)}</span>
        <span className="text-[13px] leading-5 text-text-secondary" title="An estimate at list price">{dollars(totalCost(m))}</span>
        <Help title="The meeting">
          <p className="m-0">The secretary chooses who to call, you press Start, and then the people talk in rounds: findings first, then answers to each other. They only look and report; nobody changes a file.</p>
          <p className="m-0">You can write in the box: start with a name (Jiro, what about the backup?) to call that person to speak next. {DEFAULT_ROUNDS} rounds at most; if people still disagree you are asked for one more, up to {HARD_ROUNDS}.</p>
          <p className="m-0">End the meeting stops the person who is talking and asks the secretary for the minutes.</p>
        </Help>
        <span className="flex-1" />
        {(m.status === "running" || m.status === "proposing") && <IconButton icon="stop" label="End the meeting" variant="danger" onClick={() => p.onFinish(m.id)} />}
        {!active && <Button small variant={confirmDelete ? "danger" : "ghost"} onClick={() => { if (!confirmDelete) { setConfirmDelete(true); return; } setConfirmDelete(false); p.onRemove(m.id); }}>{confirmDelete ? "Yes, delete it" : "Delete"}</Button>}
        {!active && <Button small variant="quiet" onClick={p.onNew}>New meeting</Button>}
      </div>
      {m.status === "proposed" ? <Proposal {...p} /> : (
        <>
          <Seats m={m} roles={roles} />
          <Talk {...p} />
          {(m.status === "running" || m.status === "more" || (m.status === "done" && m.seats.length > 0)) && <Say {...p} />}
        </>
      )}
    </div>
  );
}

/** Every meeting of the project, newest first, with what each one made. Click a row to open it. */
function History({ meetings, onOpen, onNew, onRemove }: MeetingProps & { onOpen: (id: string) => void; onNew: () => void }) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const result = (m: MeetingRecord) => {
    const v = m.verdict;
    if (m.status !== "done") return meetingWords(m);
    if (v?.kind === "nothing") return "Nothing to do";
    if (v?.kind === "chain") {
      const n = `${v.steps.length} ${v.steps.length === 1 ? "ticket" : "tickets"}`;
      if (m.chain?.state === "made") return `Chain made: ${m.chain.ids.filter(Boolean).join(" → ")}`;
      return m.chain?.state === "declined" ? `Chain of ${n}, left for now` : `Chain of ${n}, not made yet`;
    }
    return "Finished";
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-subtle px-8 py-3">
        <span className="flex-1 text-[13px] leading-5 text-text-tertiary">{meetings.length} {meetings.length === 1 ? "meeting" : "meetings"}, newest first</span>
        <Button small variant="quiet" onClick={onNew}>New meeting</Button>
      </div>
      {meetings.length === 0 && <p className="m-0 p-8 text-[15px] leading-6 text-text-secondary">No meeting yet. The ones you hold are kept here.</p>}
      <ul aria-label="Past meetings" className="m-0 flex min-h-0 flex-1 list-none flex-col gap-2 overflow-y-auto p-8">
        {meetings.map((m) => {
          const active = isActive(m);
          return (
            <li key={m.id} className="flex items-stretch gap-2" data-meeting={m.id}>
              <button type="button" onClick={() => onOpen(m.id)} className="flex min-w-0 flex-1 flex-col gap-1 border border-line-subtle bg-surface-2 px-4 py-3 text-left hover:bg-surface-3">
                <span className="line-clamp-2 text-[15px] leading-6 font-bold">{m.question}</span>
                <span className="text-[14px] leading-5 text-text-secondary">{result(m)}</span>
                <span className="text-[13px] leading-5 text-text-tertiary">{when(m.startedAt)} · {m.seats.map((x) => x.who.split(/[s,]+/)[0]).join(", ") || "nobody called"} · {dollars(totalCost(m))}</span>
              </button>
              {!active && <Button small variant={confirm === m.id ? "danger" : "ghost"} onClick={() => { if (confirm !== m.id) { setConfirm(m.id); return; } setConfirm(null); onRemove(m.id); }}>{confirm === m.id ? "Yes, delete it" : "Delete"}</Button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The list the secretary proposes, to be changed and started. */
function Proposal({ m, roles, onSetSeats, onStart, onRemove, onAnswerAsk }: MeetingProps & { m: MeetingRecord }) {
  const [reply, setReply] = useState("");
  const chair = roles.find((r) => r.id === m.chair.role);
  const inRoom = new Set(m.seats.map((s) => s.role));
  const others = roles.filter((r) => r.id !== m.chair.role && !inRoom.has(r.id));
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-8">
      <div className="flex items-start gap-3">
        <RoleMark roleId={m.chair.role} size={36} />
        <div className="flex flex-col gap-1"><span className="text-[15px] leading-6"><b>{chair ? roleLabel(chair) : m.chair.who}</b> <span className="text-[13px] text-text-tertiary">· in the chair</span></span>
          <span className="text-[15px] leading-6 text-text-secondary">{m.ask ? m.ask : m.say || (m.seats.length === 1 ? "For this I would call one person." : `For this I would call ${m.seats.length} people.`)}</span>
          <span className="text-[13px] leading-5 text-text-tertiary">The question: {m.question}</span></div>
      </div>
      {m.ask ? (
        <div className="flex max-w-[760px] flex-col gap-2">
          <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={3} aria-label="Your answer" placeholder="Your answer"
            className="w-full border border-line-strong bg-inset px-3.5 py-2.5 text-[15px] leading-6 text-text placeholder:text-text-tertiary" />
          <div className="flex justify-end gap-2"><Button variant="quiet" onClick={() => onRemove(m.id)}>Cancel</Button><Button onClick={() => { onAnswerAsk(m.id, reply); setReply(""); }} disabled={!reply.trim()}>Answer</Button></div>
        </div>
      ) : (
        <>
          <ul aria-label="Who would be called" className="m-0 flex max-w-[860px] list-none flex-col gap-2 p-0">
            {m.seats.map((s) => (
              <li key={s.role} className="flex items-start gap-3 border border-line-subtle bg-surface-2 px-4 py-3">
                <RoleMark roleId={s.role} size={32} />
                <div className="flex min-w-0 flex-1 flex-col"><b className="text-[15px] leading-6">{roles.find((r) => r.id === s.role) ? roleLabel(roles.find((r) => r.id === s.role)!) : s.who}</b><span className="text-[14px] leading-5 text-text-secondary">{s.why}</span></div>
                <Button variant="quiet" small onClick={() => onSetSeats(m.id, m.seats.filter((x) => x.role !== s.role))}>Remove</Button>
              </li>
            ))}
          </ul>
          {m.seats.length < MAX_SEATS && others.length > 0 && (
            <div className="max-w-[320px]"><Select ariaLabel="Add someone" placeholder="Add someone…" value="" onChange={(v) => { const r = roles.find((x) => x.id === v); if (r) onSetSeats(m.id, [...m.seats, { role: r.id, who: r.person || r.name, why: "Added by you." }]); }}
              options={others.map((r) => ({ value: r.id, label: roleLabel(r) }))} /></div>
          )}
          <div className="flex max-w-[860px] items-center justify-between gap-3">
            <span className="text-[13px] leading-5 text-text-tertiary">Up to {MAX_SEATS} people · {DEFAULT_ROUNDS} rounds, one more when you ask, {HARD_ROUNDS} at most · they only look and report. The cost shows while it runs.</span>
            <span className="flex gap-2"><Button variant="quiet" onClick={() => onRemove(m.id)}>Cancel</Button><Button onClick={() => onStart(m.id)} disabled={m.seats.length === 0}>Start the meeting</Button></span>
          </div>
        </>
      )}
    </div>
  );
}

/** Who is in the room and who is talking. */
function Seats({ m, roles }: { m: MeetingRecord; roles: Role[] }) {
  return (
    <ol aria-label="In the room" className="m-0 flex shrink-0 list-none gap-2 overflow-x-auto border-b border-line-subtle px-8 py-2">
      {[{ role: m.chair.role, who: m.chair.who, chair: true }, ...m.seats.map((s) => ({ role: s.role, who: s.who, chair: false }))].map((s) => {
        const talking = m.working?.role === s.role;
        return (
          <li key={s.role} aria-current={talking ? "step" : undefined} className={`flex shrink-0 items-center gap-2 border px-2.5 py-1.5 ${talking ? "border-accent bg-surface-2" : "border-line-subtle bg-surface-1"}`}>
            <RoleMark roleId={s.role} size={20} />
            <span className="flex flex-col"><span className="text-[13px] leading-4 font-bold">{s.who}</span><span className="text-[12px] leading-4 text-text-tertiary">{s.chair ? "in the chair" : roles.find((r) => r.id === s.role)?.name ?? ""}</span></span>
            {talking && <Glyph state="live" size={14} />}
          </li>
        );
      })}
    </ol>
  );
}

/** The one group chat, and under it what the meeting ended in. */
function Talk(p: MeetingProps & { m: MeetingRecord }) {
  const { m, sessions, dispatch } = p;
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const sid = m.working?.sessionId ?? "";
  const live = sid ? sessions[sid] : undefined;
  const cards = (live?.items ?? []).filter((it) => (it.kind === "permission" && it.status === "asking") || (it.kind === "question" && it.status === "asking"));
  useEffect(() => { const el = box.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [m.turns.length, m.status, m.working?.role, cards.length, m.chain]);
  const answer = async (it: Extract<(typeof cards)[number], { kind: "permission" }>, allow: boolean, remember?: unknown[]) => {
    dispatch({ type: "permission-answered", sessionId: sid, requestId: it.requestId, allowed: allow });
    await invoke("answer_permission", { sessionId: sid, requestId: it.requestId, allow, input: allow ? it.input : null, message: allow ? null : "The owner said no.", remember: allow && remember ? remember : null });
  };
  const question = async (it: Extract<(typeof cards)[number], { kind: "question" }>, answers: Record<string, string> | null) => {
    dispatch({ type: "question-answered", sessionId: sid, requestId: it.requestId, answers });
    await invoke("answer_permission", { sessionId: sid, requestId: it.requestId, allow: answers !== null, input: answers ? { ...(it.input as object), answers } : null, message: answers ? null : "The owner chose not to answer this question.", remember: null });
  };
  let round = -1;
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-8 py-5" role="log" aria-label="The meeting" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
      <div className="flex items-center gap-2 text-[13px] leading-5 text-text-secondary"><Glyph state="done" size={14} />The question: {m.question}</div>
      {m.turns.filter((t) => t.kind !== "note" || t.text).map((t) => {
        const head = t.round > 0 && t.round !== round && t.kind !== "owner" ? (round = t.round) : null;
        return (
          <div key={t.id} className="flex flex-col gap-4">
            {head !== null && <div className="flex items-center gap-3 pt-2 text-[13px] leading-5 font-bold text-text-secondary"><span className="h-px flex-1 bg-line-subtle" />{head === 1 ? "Round 1: findings" : `Round ${head}: answering each other`}<span className="h-px flex-1 bg-line-subtle" /></div>}
            <Bubble t={t} />
          </div>
        );
      })}
      {m.working && <div className="flex items-center gap-2.5" role="status" aria-label={`${m.working.who} is working`}><Glyph state="live" size={16} color="var(--color-brand)" /><span className="kona-shimmer text-[14px] leading-5">{m.status === "proposing" ? `${m.working.who} is choosing who to call…` : m.status === "minutes" ? `${m.working.who} is writing the minutes…` : `${m.working.who} is working…`}</span></div>}
      {cards.map((it) => it.kind === "permission"
        ? <PermissionCard key={it.id} it={it} who={m.working?.who ?? ""} onAnswer={(a, r) => answer(it, a, r)} />
        : it.kind === "question" ? <QuestionCard key={it.id} it={it} who={m.working?.who ?? ""} onAnswer={(a) => question(it, a)} /> : null)}
      {m.status === "more" && <More {...p} />}
      {m.status === "done" && <Result {...p} />}
      {m.status === "stopped" && (
        <div className="flex max-w-[760px] flex-col gap-2 border border-line-subtle bg-surface-2 px-4 py-3">
          <span className="flex items-start gap-2.5 text-[14px] leading-5 text-state-left"><Glyph state="left" size={16} />{m.error ?? "The meeting stopped."}</span>
          <div className="flex justify-end gap-2">
            {m.seats.length > 0 && m.turns.some((t) => t.kind === "say") && <Button variant="quiet" small onClick={() => p.onFinish(m.id)}>Write the minutes from what was said</Button>}
            <Button small onClick={() => p.onRetry(m.id)}>{m.seats.length === 0 ? "Ask again" : "Try again"}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Bubble({ t }: { t: Turn }) {
  if (t.kind === "owner") return <div className="flex justify-end"><div className="flex max-w-[560px] flex-col gap-1 bg-surface-3 px-4 py-3"><span className="font-pixel text-[12px] leading-4 font-bold text-text-tertiary">You</span><span className="whitespace-pre-wrap">{t.text}</span></div></div>;
  if (t.kind === "note") return <div className="flex items-start gap-2.5 text-[13px] leading-5 text-text-tertiary"><Glyph state="stopped" size={16} /><span className="whitespace-pre-wrap">{t.text}</span></div>;
  return (
    <div className="flex max-w-[calc(980px*var(--k))] items-start gap-3" data-turn={t.kind}>
      <RoleMark roleId={t.role} size={28} />
      <div className="flex min-w-0 flex-1 flex-col gap-1"><span className="font-pixel text-[13px] leading-4 font-bold text-text-tertiary">{t.who}{t.kind === "chair" ? " · in the chair" : ""}</span><Markdown chat text={t.text} wiki={false} /></div>
    </div>
  );
}

/** The limit is reached and the secretary thinks people still disagree: one more round, or the minutes. */
function More({ m, onMore, onFinish }: MeetingProps & { m: MeetingRecord }) {
  return (
    <div className="flex max-w-[760px] flex-col gap-3 border border-line-subtle bg-surface-2 px-5 py-4" role="group" aria-label="One more round?">
      <span className="flex items-center gap-2 text-[15px] leading-6 font-bold"><Glyph state="waiting" size={16} />{m.limit} {m.limit === 1 ? "round is" : "rounds are"} done, and people still disagree.</span>
      <span className="text-[14px] leading-5 text-text-secondary">One more round costs about as much as the last one. At most {HARD_ROUNDS} rounds. Or the secretary writes the minutes now, with the disagreement as an open point.</span>
      <div className="flex justify-end gap-2"><Button variant="quiet" onClick={() => onFinish(m.id)}>Finish now</Button><Button onClick={() => onMore(m.id)}>One more round</Button></div>
    </div>
  );
}

/** The minutes and what the meeting ended in. */
function Result({ m, roles, onMakeChain, onDecline, onSaveNotes, notify }: MeetingProps & { m: MeetingRecord }) {
  const [busy, setBusy] = useState(false);
  const [noting, setNoting] = useState(false);
  const saveNotes = async () => {
    setNoting(true);
    try { const ids = await onSaveNotes(m.id); notify(`Saved ${ids.length === 1 ? "1 note" : `${ids.length} notes`} to the brain: ${ids.join(", ")}.`); }
    catch (e) { notify(String(e).replace(/^Error:\s*/, "")); } finally { setNoting(false); }
  };
  const v = m.verdict;
  const make = async () => {
    setBusy(true);
    try { const ids = await onMakeChain(m.id); notify(`Made ${ids.length} ${ids.length === 1 ? "ticket" : "tickets"}: ${ids.join(", ")}. They are on the Board; the Flow page draws the chain.`); }
    catch (e) { notify(String(e).replace(/^Error:\s*/, "")); } finally { setBusy(false); }
  };
  return (
    <div className="flex max-w-[860px] flex-col gap-3">
      <div className="flex flex-col gap-1 border border-line-subtle bg-surface-2 px-4 py-3" aria-label="The minutes" role="group">
        <span className="font-pixel text-[13px] leading-4 font-bold text-text-tertiary">{m.chair.who} · the minutes</span>
        {m.agreed && <span className="text-[15px] leading-6"><b>Agreed:</b> {m.agreed}</span>}
        {m.open && <span className="text-[15px] leading-6"><b>Open:</b> {m.open}</span>}
        {!m.agreed && !m.open && <span className="text-[15px] leading-6 text-text-secondary">No points were written down.</span>}
      </div>
      {v?.kind === "nothing" && (
        <div className="flex flex-col gap-1 border border-line-subtle border-l-4 border-l-line-strong bg-surface-2 px-5 py-4" role="group" aria-label="Nothing to do">
          <b className="text-[16px] leading-6">Nothing to do</b><span className="text-[14px] leading-5 text-text-secondary">{v.why}</span><span className="text-[13px] leading-5 text-text-tertiary">No chain was made.</span>
        </div>
      )}
      {v?.kind === "chain" && (
        <div className="flex flex-col gap-3 border border-line-subtle border-l-4 border-l-accent bg-surface-2 px-5 py-4" role="group" aria-label="The chain">
          <span className="text-[13px] leading-5 text-text-tertiary">A chain of {v.steps.length} {v.steps.length === 1 ? "ticket" : "tickets"}</span>
          <b className="text-[17px] leading-6">{v.title}</b>
          <ol className="m-0 flex list-none flex-col p-0">
            {v.steps.map((s, i) => (
              <li key={i} className="flex flex-col" data-chain-step={i + 1}>
                <div className="flex items-start gap-3 border border-line-subtle bg-surface-1 px-3.5 py-2.5">
                  <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center border-2 border-line-strong bg-surface-3 text-[13px] leading-none font-bold">{i + 1}</span>
                  <div className="flex min-w-0 flex-1 flex-col"><b className="text-[15px] leading-6">{s.title}</b>
                    <span className="text-[14px] leading-5 text-text-secondary">{personOf(roles, s.role)}{(() => { const from = v.steps.flatMap((x, k) => (x.then.includes(i) ? [k + 1] : [])); return from.length ? ` · starts after ${from.join(" and ")}` : " · can start now"; })()}{s.then.length ? ` · hands to ${s.then.map((j) => j + 1).join(" and ")}: ${s.handoff || "what they did"}` : " · the last step"}</span>
                    {s.done && <span className="text-[13px] leading-5 text-text-tertiary">Done when: {s.done}</span>}</div>
                  {m.chain?.ids[i] && <span className="font-mono text-[13px] font-bold text-text-secondary">{m.chain.ids[i]}</span>}
                </div>
                {i < v.steps.length - 1 && <span aria-hidden="true" className="ml-[13px] h-3 border-l-2 border-line-strong" />}
              </li>
            ))}
          </ol>
          {m.chain?.state !== "made" && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] leading-5 text-text-tertiary">{m.chain?.state === "declined" ? "Left for now. No ticket was made; you can still make the chain." : "Nothing is made until you press the button. Start the first ticket from the Board; the others wait their turn."}</span>
              <span className="flex gap-2">{!m.chain && <Button variant="quiet" onClick={() => onDecline(m.id)} disabled={busy}>Not now</Button>}<Button onClick={() => void make()} disabled={busy}>{busy ? "Making…" : "Make the chain"}</Button></span>
            </div>
          )}
          {m.chain?.state === "made" && <span className="flex items-center gap-2 text-[14px] leading-5 font-bold text-state-done"><Glyph state="done" size={16} />Made. The tickets are on the Board.</span>}
        </div>
      )}
      {m.notes && m.notes.length > 0 && (
        <div className="flex flex-col gap-3 border border-line-subtle border-l-4 border-l-line-strong bg-surface-2 px-5 py-4" role="group" aria-label="Notes to keep">
          <b className="text-[16px] leading-6">{m.notes.length === 1 ? "A note for the team" : `${m.notes.length} notes for the team`}</b>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {m.notes.map((n, i) => (
              <li key={i} className="flex flex-col gap-0.5 border border-line-subtle bg-surface-1 px-3.5 py-2.5">
                <span className="flex items-center justify-between gap-3"><b className="text-[15px] leading-6">{n.title}</b><span className="shrink-0 text-[13px] leading-5 text-text-tertiary">{n.kind}{n.topic ? ` · ${n.topic}` : ""}</span></span>
                <span className="text-[14px] leading-5 whitespace-pre-wrap text-text-secondary">{n.body}</span>
              </li>
            ))}
          </ul>
          {(m.notesSaved?.length ?? 0) > 0
            ? <span className="flex items-center gap-2 text-[14px] leading-5 font-bold text-state-done"><Glyph state="done" size={16} />Saved to the brain: {m.notesSaved!.join(", ")}.</span>
            : <div className="flex items-center justify-between gap-3"><span className="text-[13px] leading-5 text-text-tertiary">Nothing is written until you press Save. Every later session finds the notes with search_brain.</span><Button onClick={() => void saveNotes()} disabled={noting}>{noting ? "Saving…" : m.notes.length === 1 ? "Save the note" : "Save the notes"}</Button></div>}
        </div>
      )}
    </div>
  );
}

function Say({ m, onSay }: MeetingProps & { m: MeetingRecord }) {
  const [text, setText] = useState("");
  const [line, setLine] = useState<string | null>(null);
  const send = () => {
    const t = text.trim();
    if (!t) return;
    if (/PRIVATE KEY-----/.test(t)) { setLine("The message holds the text of a private key. Keys stay in their files; give the path, never the key."); return; }
    setText("");
    const who = onSay(m.id, t);
    setLine(m.status === "done" ? "The same people hear it and talk one more round." : who ? `${who} will speak next.` : "Everybody hears it from their next turn.");
  };
  return (
    <div className="flex shrink-0 flex-col gap-1 border-t border-line-subtle px-8 py-3">
      <div className="flex items-end gap-2">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label="Say something to the meeting" placeholder={m.status === "done" ? "Write more. The same people talk one more round and Kupa writes new minutes" : "Say something to the meeting, or start with a name to call that person"}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          className="min-w-0 flex-1 border border-line-strong bg-inset px-3.5 py-2.5 text-[15px] leading-6 text-text placeholder:text-text-tertiary" />
        <IconButton icon="send" label="Send to the meeting" variant="primary" disabled={text.trim() === ""} onClick={send} />
      </div>
      {line && <span role="status" className="text-[13px] leading-5 text-text-tertiary">{line}</span>}
    </div>
  );
}
