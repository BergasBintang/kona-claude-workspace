// The Board place: tickets as cards in five columns. Tickets are plain files in the project (`.kona/tickets`), read and written by the
// core. Agents raise and update cards through the built-in tool server, so the board polls every two seconds while it is open.
// Agents may move a card up to Review; only the owner moves one to Done (the core and the tool server both enforce that for agents).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createTicket, linkSuggest, listTickets, removeTicket, renameChain, roleLabel, updateTicket, worktreeStatus, type Project, type Role, type TicketView, type WorktreeStatus } from "../lib/api";
import { dollars, type State } from "../lib/sessions";
import { Button, Glyph, RoleMark } from "./ui";
import { IconButton } from "./Icon";
import { MultiSelect, Select } from "./pick";
import { FlowView, FLOW_MAX_ZOOM, FLOW_MIN_ZOOM } from "./FlowView";
import { finishedChains, flowChains, flowEdges, waitingFor } from "../lib/flow";
import { useErrorToast } from "../lib/toast";
import { applyPlan, readSuggestions, suggestPrompt, type Suggestion } from "../lib/linksuggest";
import { Confirm } from "./Confirm";
import { FinishTicket, type Guard } from "./FinishTicket";
import { Help } from "./Help";

/** The two pages of the Board, switched in the top bar of its sheet like the tabs of the other places */
export type BoardView = "kanban" | "flow";
export const BOARD_TABS: { id: BoardView; label: string }[] = [{ id: "kanban", label: "Kanban" }, { id: "flow", label: "Flow" }];

export const COLUMNS = [
  { id: "backlog", name: "Backlog", says: "Ideas and things to do someday" },
  { id: "ready", name: "Ready", says: "Clear enough to start" },
  { id: "in-progress", name: "In progress", says: "Someone is on it" },
  { id: "review", name: "Review", says: "Waiting for you to look" },
  { id: "done", name: "Done", says: "Only you move cards here" },
] as const;

/** What the sessions on this ticket are doing now, from the live sessions. */
function liveState(t: TicketView, state: State): "waiting" | "working" | null {
  let any: "waiting" | "working" | null = t.waiting ? "waiting" : null;
  for (const id of t.sessions) {
    const run = state.sessions[id]?.run;
    if (run === "waiting") return "waiting";
    if (run === "working" && any === null) any = "working";
  }
  return any;
}

function Card({ t, role, live, active, waits, onOpen }: { t: TicketView; role?: Role; live: "waiting" | "working" | null; active: boolean; waits: string[]; onOpen: () => void }) {
  return (
    <button type="button" draggable aria-label={`${t.id} ${t.title}`}
      onClick={onOpen}
      onDragStart={(e) => { e.dataTransfer.setData("text/kona-ticket", t.id); e.dataTransfer.effectAllowed = "move"; }}
      style={{ fontFamily: "var(--font-sans)", letterSpacing: "normal" }} // a button is drawn in the pixel font by default; a ticket is text to read
      className={`flex w-full cursor-grab flex-col gap-2.5 border px-3.5 py-3 text-left active:cursor-grabbing ${active ? "border-accent bg-surface-2" : "border-line-subtle bg-surface-1 hover:bg-surface-2"}`}>
      <span className="flex items-center justify-between gap-2">
        <span className="font-mono text-[12px] text-text-tertiary">{t.id}</span>
        {live && (
          <span className={`flex items-center gap-1.5 text-[12px] leading-4 font-bold ${live === "waiting" ? "text-state-waiting" : "text-state-live"}`}>
            <Glyph state={live === "waiting" ? "waiting" : "live"} size={14} />{live === "waiting" ? "Waiting on you" : "Working"}
          </span>
        )}
      </span>
      <span className="line-clamp-3 text-[15px] leading-5 font-bold">{t.title}</span>
      {waits.length > 0 && <span className="flex items-center gap-1.5 text-[12px] leading-4 font-bold text-text-secondary" title="It starts when these tickets are in Review or Done"><Glyph state="idle" size={14} />Waits for {waits.join(", ")}</span>}
      {t.branch && <span className="truncate font-mono text-[12px] leading-4 text-text-tertiary" title={t.branch}>{t.branch}</span>}
      {t.status === "done" && t.worktree && <span className="flex items-center gap-1.5 text-[12px] leading-4 font-bold text-state-waiting" title="Its own copy of the project is still on the disk. Remove it from the Worktrees page."><Glyph state="waiting" size={14} />Copy still there</span>}
      {t.next && <span className="line-clamp-2 text-[13px] leading-[18px] text-text-secondary">Next: {t.next}</span>}
      <span className="flex items-center justify-between gap-2 text-[13px] leading-5 text-text-tertiary">
        <span className="flex min-w-0 items-center gap-2">{role ? (<><RoleMark roleId={role.id} size={22} /><span className="truncate">{roleLabel(role)}</span></>) : <span>No role</span>}</span>
        {t.cost > 0 && <span className="shrink-0 font-mono">{dollars(t.cost)}</span>}
      </span>
    </button>
  );
}

type Draft = { title: string; description: string; acceptance: string; role: string; status: string; next: string; waiting: boolean; own_copy: string; hands_off_to: string; handoff: string }; // hands_off_to is the ticket numbers joined with commas, so a draft compares as plain text
const draftOf = (t: TicketView | null): Draft => ({ title: t?.title ?? "", description: t?.description ?? "", acceptance: t?.acceptance ?? "", role: t?.role ?? "", status: t?.status ?? "backlog", next: t?.next ?? "", waiting: t?.waiting ?? false, own_copy: t?.own_copy ?? "auto", hands_off_to: (t?.hands_off_to ?? []).join(","), handoff: t?.handoff ?? "" });
const field = "border border-line-strong bg-inset px-3.5 text-[15px] text-text placeholder:text-text-tertiary";

const idsOf = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

function Drawer({ project, roles, others, ticket, state, onFail, guardDone, onClose, onSaved, onRemoved, onStart, onOpenSession }: {
  project: Project; roles: Role[]; /** every ticket except this one, to choose where it hands off to */ others: TicketView[]; ticket: TicketView | null; state: State; guardDone: (t: TicketView, markDone: () => Promise<void>) => Promise<Guard>; onClose: () => void;
  onFail: (text: string) => void; /** a failure is told in the toast at the bottom right, not at the bottom of the dialog where it has to be scrolled to */ onSaved: (id: string) => void; onRemoved: () => void; onStart: (t: TicketView, anyway?: boolean) => Promise<void>; onOpenSession: (id: string) => void;
}) {
  const fresh = ticket === null;
  const [draft, setDraft] = useState<Draft>(draftOf(ticket));
  const [error, setError] = useState<string | null>(null);
  useErrorToast(error);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const base = useRef<Draft>(draftOf(ticket));
  const [wt, setWt] = useState<WorktreeStatus | null>(null);
  useEffect(() => { if (!ticket?.worktree) { setWt(null); return; } worktreeStatus(project.id, ticket.id).then(setWt).catch(() => setWt(null)); }, [ticket?.id, ticket?.worktree, ticket?.updated, project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // changes whenever anything the drawer shows changes (the time alone is only to the minute)
  const stamp = ticket ? JSON.stringify([ticket.id, ticket.updated, ticket.title, ticket.status, ticket.role, ticket.next, ticket.waiting, ticket.description, ticket.acceptance, ticket.history.length, ticket.own_copy, ticket.branch, ticket.hands_off_to, ticket.handoff]) : "new";
  const dirty = JSON.stringify(draft) !== JSON.stringify(base.current);

  // a card changed by an agent shows up here, unless the owner is in the middle of typing
  useEffect(() => {
    const next = draftOf(ticket);
    if (!dirty) setDraft(next);
    base.current = next; setError(null); setConfirm(false);
  }, [stamp]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  useEffect(() => { document.querySelector<HTMLElement>('[role="dialog"][aria-modal] input[aria-label="Title"]')?.focus(); }, []);

  const save = async () => {
    setBusy(true); setError(null);
    try {
      if (fresh) {
        const t = await createTicket(project.id, { title: draft.title, description: draft.description, acceptance: draft.acceptance, role: draft.role || null, status: draft.status, next: draft.next, own_copy: draft.own_copy, hands_off_to: idsOf(draft.hands_off_to) });
        onSaved(t.id);
      } else {
        const b = base.current; const patch: Record<string, unknown> = {};
        (Object.keys(draft) as (keyof Draft)[]).forEach((k) => { if (draft[k] !== b[k]) patch[k] = k === "hands_off_to" ? idsOf(draft.hands_off_to) : draft[k]; });
        const apply = async () => { await updateTicket(project.id, ticket!.id, patch); };
        if (draft.status === "done" && b.status !== "done") {
          const g = await guardDone(ticket!, apply);
          if (g === "stop") { setBusy(false); return; }
          if (g === "done") { onSaved(ticket!.id); return; }
        }
        await apply();
        onSaved(ticket!.id);
      }
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirm) { setConfirm(true); return; }
    try { await removeTicket(project.id, ticket!.id); onRemoved(); } catch (e) { setError(String(e)); }
  };
  const start = async (anyway = false) => { setBusy(true); setError(null); try { await onStart(ticket!, anyway); } catch (e) { onFail(`Could not start the session. ${String(e)}`); } finally { setBusy(false); } };

  const role = roles.find((r) => r.id === draft.role);
  // the tickets before this one that are not finished: it does not start until they are in Review or Done, unless the owner says so
  const waiting = fresh ? [] : waitingFor([...others, ticket!], ticket!);
  const ready = !fresh && !dirty && draft.role !== "" && ticket!.status !== "done";
  const canStart = ready && waiting.length === 0;
  const why = fresh ? "" : dirty ? "Save your changes first." : draft.role === "" ? "Choose a role first." : ticket!.status === "done" ? "This ticket is done." : waiting.length > 0 ? `Waiting for ${waiting.map((w) => `${w.id} (${COLUMNS.find((c) => c.id === w.status)?.name ?? w.status})`).join(", ")}. Starts when in Review or Done.` : "";

  return (
    // a dialog over the board, so the columns keep their whole width. It closes with Close or Esc, never with a click outside (a stray click must not throw away what was typed)
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-6" onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.stopPropagation(); onClose(); } }}>
    <div role="dialog" aria-modal="true" aria-label={fresh ? "New ticket" : `Ticket ${ticket!.id}`} className="px-card px-shadow flex max-h-full w-full max-w-[680px] flex-col">
      <div className="flex items-center justify-between gap-3 px-3 pt-3 pb-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-mono text-[13px] text-text-tertiary">{fresh ? "New ticket" : ticket!.id}</span>
          {!fresh && <span className="text-[13px] leading-5 text-text-tertiary">Raised by {ticket!.raised_by} · {ticket!.created}</span>}
        </div>
        <Button variant="quiet" small onClick={onClose}>{fresh ? "Cancel" : "Close"}</Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 pb-4">
        <label className="flex flex-col gap-2">
          <span className="text-[13px] leading-5 font-bold text-text-secondary">Title</span>
          <input value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="Login page" aria-label="Title" className={`h-11 ${field}`} />
        </label>
        <div className="grid grid-cols-2 gap-4">
          <Select label="Column" value={draft.status} onChange={(v) => set({ status: v })} options={COLUMNS.filter((c) => !fresh || c.id === "backlog" || c.id === "ready").map((c) => ({ value: c.id, label: c.name, hint: c.says }))} />
          <Select label="Role" value={draft.role} onChange={(v) => set({ role: v })} options={[{ value: "", label: "No role" }, ...roles.map((r) => ({ value: r.id, label: roleLabel(r), hint: r.group }))]} />
        </div>
        <div className="flex flex-col gap-2">
          <Select label="Where its sessions work" value={draft.own_copy} onChange={(v) => set({ own_copy: v })} options={[
            { value: "auto", label: role?.own_copy ? "Follow the role: its own copy of the repo" : "Follow the role: the main folder", hint: "Set on the role in Roles" },
            { value: "yes", label: "Its own copy of the repo", hint: "A separate folder on its own branch" },
            { value: "no", label: "The main folder", hint: "Claude works in your project folder itself" }]} />
          {!fresh && ticket!.branch && (
            <div className="flex flex-col gap-1 border border-line-subtle bg-inset px-3.5 py-2.5 text-[13px] leading-5">
              <span className="font-mono text-text-secondary">{ticket!.branch}</span>
              <span className="truncate font-mono text-text-tertiary" title={ticket!.worktree}>{ticket!.worktree}</span>
              {wt?.exists ? <span className="text-text-secondary">{wt.ahead} {wt.ahead === 1 ? "commit" : "commits"} ahead of {wt.base}, {wt.behind} behind · {wt.changed} {wt.changed === 1 ? "file" : "files"} changed, not committed</span> : <span className="text-text-tertiary">The folder is gone. A new session makes it again.</span>}
            </div>
          )}
        </div>
        <label className="flex flex-col gap-2">
          <span className="text-[13px] leading-5 font-bold text-text-secondary">What needs doing</span>
          <textarea value={draft.description} onChange={(e) => set({ description: e.target.value })} rows={4} aria-label="What needs doing" className={`py-3 leading-6 ${field}`} placeholder="What and why, in plain words." />
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-[13px] leading-5 font-bold text-text-secondary">Done when</span>
          <textarea value={draft.acceptance} onChange={(e) => set({ acceptance: e.target.value })} rows={3} aria-label="Done when" className={`py-3 leading-6 ${field}`} placeholder="How you can tell it is finished." />
        </label>
        <MultiSelect label="Hands off to" values={idsOf(draft.hands_off_to)} onChange={(v) => set({ hands_off_to: v.join(",") })} placeholder="No ticket carries on from this one"
          options={others.map((o) => ({ value: o.id, label: `${o.id} ${o.title}`, hint: o.status }))} />
        {!fresh && (
          <>
            {idsOf(draft.hands_off_to).length > 0 && (
              <label className="flex flex-col gap-2">
                <span className="text-[13px] leading-5 font-bold text-text-secondary">Handoff</span>
                <textarea value={draft.handoff} onChange={(e) => set({ handoff: e.target.value })} rows={4} aria-label="Handoff" className={`py-3 leading-6 ${field}`} placeholder="What is finished, what the next person must know before starting, and where to look." />
              </label>
            )}
            <label className="flex flex-col gap-2">
              <span className="text-[13px] leading-5 font-bold text-text-secondary">Next step</span>
              <input value={draft.next} onChange={(e) => set({ next: e.target.value })} aria-label="Next step" className={`h-11 ${field}`} placeholder="What should happen next." />
            </label>
            <div className="flex items-center gap-3">
              <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" checked={draft.waiting} onChange={(e) => set({ waiting: e.target.checked })} className="h-4 w-4 accent-[var(--color-accent)]" />
              <span className="font-bold">Waiting on you</span>
              </label>
              <Help title="Waiting on you"><p className="m-0">A flag on the card. Agents set it when they need an answer.</p></Help>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-[13px] leading-5 font-bold text-text-secondary">Sessions</span>
              {ticket!.sessions.length === 0 && <span className="text-[14px] leading-5 text-text-tertiary">No session has worked on this yet.</span>}
              {ticket!.sessions.map((id) => (
                <div key={id} className="flex items-center justify-between gap-3 text-[14px] leading-5">
                  <span className="font-mono text-text-secondary">{id.slice(0, 8)}</span>
                  {state.sessions[id] ? <Button variant="ghost" tiny onClick={() => onOpenSession(id)}>Open</Button> : <span className="text-text-tertiary">Not open in this window</span>}
                </div>
              ))}
              {ticket!.cost > 0 && <span className="font-mono text-[13px] text-text-secondary">{dollars(ticket!.cost)} so far <span className="font-sans text-text-tertiary">· an estimate, not your bill</span></span>}
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-[13px] leading-5 font-bold text-text-secondary">History</span>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {[...ticket!.history].reverse().map((h, i) => <li key={i} className="text-[13px] leading-5 text-text-secondary">{h}</li>)}
              </ul>
            </div>
          </>
        )}
      </div>
      <div className="flex flex-col gap-3 border-t border-line-subtle px-3 pt-4 pb-1">
        {!fresh && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => void start()} disabled={!canStart || busy}>{role ? `Start session as ${roleLabel(role)}` : "Start session"}</Button>
              {ready && waiting.length > 0 && <Button variant="quiet" small onClick={() => void start(true)} disabled={busy} title="Start now, without the handoff notes of the tickets before it">Start anyway</Button>}
            </div>
            <span className="min-w-0 flex-1 text-right text-[13px] leading-5 text-text-tertiary">{why}</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          {!fresh ? <Button variant={confirm ? "danger" : "ghost"} small onClick={remove}>{confirm ? "Yes, remove this ticket" : "Remove ticket"}</Button> : <span />}
          <Button variant={fresh ? "primary" : "quiet"} onClick={save} disabled={!dirty || busy || draft.title.trim() === ""}>{fresh ? "Create ticket" : "Save"}</Button>
        </div>
      </div>
    </div>
    </div>
  );
}

export function Board({ project, roles, state, view, onFail, onStart, onOpenSession }: {
  project: Project; roles: Role[]; state: State; view: BoardView; onFail: (text: string) => void; onStart: (t: TicketView, anyway?: boolean) => Promise<void>; onOpenSession: (id: string) => void;
}) {
  const [tickets, setTickets] = useState<TicketView[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null); // "" is a new ticket
  const [flowZoom, setFlowZoom] = useState<number | null>(null); // the Flow page's size; null is the readable size
  const [flowFit, setFlowFit] = useState(1); // the size at which all of the Flow page is in the window, said by the page
  const flowScale = flowZoom ?? 1;
  const flowAtAll = Math.abs(flowScale - flowFit) < 0.005;
  const [showFinished, setShowFinished] = useState(false); // the Flow page puts away the chains whose tickets are all done, unless this is on
  // suggested links (decision 112): asked on request, shown dashed on the Flow page, and made only when the owner ticks them and presses Apply
  type Suggest = { stage: "ask" } | { stage: "running" } | { stage: "none" } | { stage: "ready"; items: Suggestion[]; ticked: string[] };
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  const looseCount = useMemo(() => { const all = tickets ?? []; const loose = flowChains(all, flowEdges(all)).find((c) => !c.linked); return loose ? loose.ids.filter((id) => all.find((t) => t.id === id)?.status !== "done").length : 0; }, [tickets]);
  const finishedCount = useMemo(() => finishedChains(tickets ?? [], flowEdges(tickets ?? [])).size, [tickets]);
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState<{ t: TicketView; ahead: number; markDone: () => Promise<void>; resolve: (g: Guard) => void } | null>(null);

  // Done means merged and cleaned up: a ticket with its own copy opens the steps (merge, mark Done, remove the copy) before it moves to Done.
  // `markDone` is what the caller would do to mark the ticket, so the steps can do it in their own order.
  const guardDone = useCallback(async (t: TicketView, markDone: () => Promise<void>): Promise<Guard> => {
    if (!t.worktree) return "go";
    const st = await worktreeStatus(project.id, t.id).catch(() => null);
    if (!st || !st.exists) return "go";
    return new Promise<Guard>((resolve) => setFinishing({ t, ahead: st.ahead, markDone, resolve }));
  }, [project.id]);

  const load = useCallback(() => { listTickets(project.id).then((t) => { setTickets(t); setError(null); }).catch((e) => setError(String(e))); }, [project.id]);
  useEffect(() => { setTickets(null); setOpenId(null); load(); const t = setInterval(load, 2000); return () => clearInterval(t); }, [load]);

  const byColumn = useMemo(() => {
    const m: Record<string, TicketView[]> = Object.fromEntries(COLUMNS.map((c) => [c.id, [] as TicketView[]]));
    for (const t of tickets ?? []) (m[t.status] ?? m.backlog).push(t);
    return m;
  }, [tickets]);
  const open = openId ? tickets?.find((t) => t.id === openId) ?? null : null;

  const runSuggest = async () => {
    setSuggest({ stage: "running" });
    try {
      const all = tickets ?? [];
      const finished = finishedChains(all, flowEdges(all));
      const live = all.filter((t) => !finished.has(t.id));
      const { prompt } = suggestPrompt(live, (id) => { const r = roles.find((x) => x.id === id); return r ? roleLabel(r) : "no worker yet"; });
      const items = readSuggestions(await linkSuggest(project.id, project.account ?? null, prompt), live);
      setSuggest(items.length === 0 ? { stage: "none" } : { stage: "ready", items, ticked: items.map((i) => `${i.from}>${i.to}`) });
    } catch (e) { setSuggest(null); onFail(String(e)); }
  };
  const applySuggest = async () => {
    if (suggest?.stage !== "ready") return;
    const chosen = suggest.items.filter((i) => suggest.ticked.includes(`${i.from}>${i.to}`));
    try {
      for (const row of applyPlan(chosen, tickets ?? [])) await updateTicket(project.id, row.id, { hands_off_to: row.hands_off_to, note: `hands off to ${row.added.join(", ")}: suggested by Kona (Haiku), approved by the owner` });
      setSuggest(null);
    } catch (e) { onFail(String(e)); }
    load();
  };

  const drop = async (status: string, e: React.DragEvent) => {
    e.preventDefault(); setOver(null);
    const id = e.dataTransfer.getData("text/kona-ticket");
    const t = tickets?.find((x) => x.id === id);
    if (!t || t.status === status) return;
    if (status === "done") {
      const g = await guardDone(t, async () => { await updateTicket(project.id, id, { status }); });
      if (g === "stop") return;
      if (g === "done") { load(); return; }
    }
    setTickets((cur) => cur?.map((x) => (x.id === id ? { ...x, status } : x)) ?? null); // show it at once; the file is the truth
    try { await updateTicket(project.id, id, { status }); } catch (err) { onFail(String(err)); }
    load();
  };

  return (
    <main className="relative flex min-w-0 flex-1 flex-col">
      {/* it wraps, so in a half or a quarter of the screen the buttons drop under the name and stay whole */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-8 pt-7 pb-4">
        <div className="flex min-w-0 items-center gap-3"><h1 className="m-0 truncate text-[20px] leading-7 font-bold">{project.name}</h1><Help title="Board"><p className="m-0">Tickets are plain files in the project's hidden .kona folder.</p></Help></div>
        <div className="flex flex-wrap items-center gap-3">
          {view === "flow" && (tickets?.length ?? 0) > 0 && (
            <div role="group" aria-label="Zoom" className="flex items-center gap-1.5">
              <IconButton icon="zoomOut" label="Zoom out" disabled={flowScale <= FLOW_MIN_ZOOM + 0.005} onClick={() => setFlowZoom(Math.max(FLOW_MIN_ZOOM, flowScale / 1.25))} className="h-12!" />
              <IconButton icon="zoomIn" label="Zoom in" disabled={flowScale >= FLOW_MAX_ZOOM - 0.005} onClick={() => setFlowZoom(Math.min(FLOW_MAX_ZOOM, flowScale * 1.25))} className="h-12!" />
              <IconButton icon="centre" label={flowAtAll && flowFit < 0.995 ? "Back to a readable size" : "Fit all of the flow in the window"} disabled={flowFit >= 0.995 && flowAtAll} onClick={() => setFlowZoom(flowAtAll ? null : flowFit)} className="h-12!" />
            </div>
          )}
          {view === "flow" && looseCount >= 3 && suggest === null && <Button variant="quiet" onClick={() => setSuggest({ stage: "ask" })}>Suggest links</Button>}
          {view === "flow" && finishedCount > 0 && <Button variant="quiet" on={showFinished} aria-pressed={showFinished} title={`${finishedCount} ${finishedCount === 1 ? "ticket" : "tickets"} in chains where every ticket is done. Press to ${showFinished ? "hide" : "show"} them.`} onClick={() => setShowFinished((v) => !v)}>{showFinished ? "Done chains: shown" : "Done chains: hidden"}</Button>}
          <Button onClick={() => setOpenId("")}>New ticket</Button>
        </div>
      </div>
      {error && <div className="mx-8 mb-2 flex items-start gap-2.5 text-[13px] leading-5 text-state-left"><Glyph state="left" size={16} /> {error}</div>}
      {tickets === null && !error && <p className="m-0 px-8 text-text-tertiary">Reading the tickets…</p>}
      {tickets !== null && view === "flow" && <FlowView tickets={tickets} roles={roles} showFinished={showFinished} zoom={flowZoom} onFit={setFlowFit} dialogOpen={openId !== null} suggested={suggest?.stage === "ready" ? suggest.items.filter((i) => suggest.ticked.includes(`${i.from}>${i.to}`)) : []} onOpen={(id) => setOpenId(id)} onRename={async (id, name) => { await renameChain(project.id, id, name); load(); }} />}
      {tickets !== null && view === "kanban" && (
        <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-8 pb-6">
          {COLUMNS.map((c) => (
            <section key={c.id} aria-label={c.name}
              onDragOver={(e) => { e.preventDefault(); setOver(c.id); }} onDragLeave={() => setOver((o) => (o === c.id ? null : o))} onDrop={(e) => drop(c.id, e)}
              className={`flex min-w-[168px] max-w-[300px] flex-1 basis-0 flex-col gap-2.5 border px-2.5 pt-3 pb-2.5 ${over === c.id ? "border-accent bg-surface-1" : "border-transparent bg-ground"}`}>
              <div className="flex items-baseline justify-between px-1.5">
                <h2 className="m-0 text-[15px] leading-6 font-bold">{c.name}</h2>
                <span className="font-mono text-[13px] text-text-tertiary">{byColumn[c.id].length}</span>
              </div>
              <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto">
                {byColumn[c.id].map((t) => <Card key={t.id} t={t} role={roles.find((r) => r.id === t.role)} live={liveState(t, state)} active={openId === t.id} waits={waitingFor(tickets ?? [], t).map((w) => w.id)} onOpen={() => setOpenId(t.id)} />)}
                {byColumn[c.id].length === 0 && <p className="m-0 px-1.5 text-[13px] leading-5 text-text-tertiary">{c.says}.</p>}
              </div>
            </section>
          ))}
        </div>
      )}
      {suggest?.stage === "ask" && (
        <Confirm title="Suggest links between tickets?" confirmLabel="Suggest links" onConfirm={() => void runSuggest()} onCancel={() => setSuggest(null)}>
          <p className="m-0">Kona sends the titles and words of your tickets, with anything that looks like a secret hidden, to one cheap Haiku question. It uses a little of your plan.</p>
          <p className="m-0">It only suggests. Nothing is saved until you tick the links you want and press Apply, and no handoff text is written.</p>
        </Confirm>
      )}
      {suggest && suggest.stage !== "ask" && (
        <aside aria-label="Suggested links" className="px-card px-shadow absolute right-6 bottom-6 z-40 flex max-h-[60%] w-[440px] max-w-[calc(100%-48px)] flex-col gap-3 p-3">
          <div className="flex items-center justify-between gap-3"><h2 className="m-0 text-[16px] leading-6 font-bold">Suggested links</h2><Button variant="quiet" small onClick={() => setSuggest(null)}>Close</Button></div>
          {suggest.stage === "running" && <p className="m-0 flex items-center gap-2 text-[14px] leading-5 text-text-secondary"><Glyph state="live" size={16} />Looking at your tickets…</p>}
          {suggest.stage === "none" && <p className="m-0 text-[14px] leading-5 text-text-secondary">No clear link found between these tickets.</p>}
          {suggest.stage === "ready" && (
            <>
              <ul className="m-0 flex min-h-0 list-none flex-col gap-2 overflow-y-auto p-0">
                {suggest.items.map((i) => {
                  const key = `${i.from}>${i.to}`, on = suggest.ticked.includes(key), a = tickets?.find((t) => t.id === i.from), b = tickets?.find((t) => t.id === i.to);
                  return (
                    <li key={key}>
                      <label className="flex cursor-pointer items-start gap-3 border border-line-subtle bg-surface-1 px-3 py-2">
                        <input type="checkbox" checked={on} onChange={() => setSuggest({ ...suggest, ticked: on ? suggest.ticked.filter((k) => k !== key) : [...suggest.ticked, key] })} className="mt-1 h-4 w-4 accent-[var(--color-accent)]" />
                        <span className="flex min-w-0 flex-col gap-0.5 text-[13px] leading-5">
                          <span className="font-bold">{i.from} {a?.title} <span className="font-normal text-text-tertiary">hands off to</span> {i.to} {b?.title}</span>
                          {i.reason && <span className="text-text-secondary">{i.reason}</span>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px] leading-5 text-text-tertiary">{suggest.ticked.length} of {suggest.items.length} ticked. The dashed arrows show them.</span>
                <Button onClick={() => void applySuggest()} disabled={suggest.ticked.length === 0}>Apply</Button>
              </div>
            </>
          )}
        </aside>
      )}
      {finishing && <FinishTicket projectId={project.id} ticket={finishing.t} ahead={finishing.ahead} markDone={finishing.markDone} onResult={(g) => { finishing.resolve(g); setFinishing(null); load(); }} />}
      {openId !== null && (openId === "" || open) && (
        <Drawer key={openId} onFail={onFail} project={project} roles={roles} others={(tickets ?? []).filter((x) => x.id !== openId)} ticket={open} state={state} onClose={() => setOpenId(null)}
          guardDone={guardDone} onSaved={(id) => { setOpenId(id); load(); }} onRemoved={() => { setOpenId(null); load(); }} onStart={onStart} onOpenSession={onOpenSession} />
      )}
    </main>
  );
}
