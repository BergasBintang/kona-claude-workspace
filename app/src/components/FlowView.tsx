// The Flow page of the Board: one row for each worker, and the tickets of that worker left to right in the order work is handed on, with an arrow wherever one ticket hands off to another
// (or a workflow step waits for another). A ticket with no worker yet is in the last row. It is drawn from the tickets' own links, so it is always what the files say. A box opens the ticket.
// A box has the four states of a step on the Journey page: at rest, pointed at (its lines light up: teal comes in, brown goes out), focused by a click (the lines stay lit and everything
// not joined to it nearly vanishes), and open (a second click opens the ticket; the box stays focused behind it). A click on empty space or Esc lets go of the focus.
import { useEffect, useMemo, useRef, useState } from "react";
import { roleLabel, type Role, type TicketView } from "../lib/api";
import { finishedChains, flowChains, flowEdges, flowLevels, waitingFor } from "../lib/flow";
import { usePageActive } from "../lib/pageactive";
import { Glyph, RoleMark, type GlyphState } from "./ui";
import { rounded, routeLines, type Boxed } from "../lib/elbow";
import { WAY_COLOUR, WAY_WORD, type Way } from "./brain/JourneyArt";

export const FLOW_MIN_ZOOM = 0.1, FLOW_MAX_ZOOM = 2;
const W = 250, H = 112, GX = 90, GY = 16, LANE_PAD = 14, LABEL = 222, TOP = 40, CHAIN_GAP = 70;
const STATE: Record<string, { glyph: GlyphState; word: string }> = {
  backlog: { glyph: "idle", word: "Backlog" }, ready: { glyph: "idle", word: "Ready" }, "in-progress": { glyph: "live", word: "In progress" }, review: { glyph: "waiting", word: "Review" }, done: { glyph: "done", word: "Done" },
};
const NOBODY = "";

/** What a worker is doing now, from their tickets (one session at a time): working, a handoff left to write, the next one ready, held up by an earlier link, or nothing. */
function workerState(every: TicketView[], roleId: string): { glyph: GlyphState; word: string; id?: string } {
  const mine = every.filter((t) => t.role === roleId);
  const working = mine.find((t) => t.status === "in-progress");
  if (working) return { glyph: "live", word: `Working on ${working.id}`, id: working.id };
  const owed = mine.find((t) => (t.status === "review" || t.status === "done") && t.hands_off_to.length > 0 && t.handoff.trim() === "");
  if (owed) return { glyph: "left", word: `No handoff yet: ${owed.id}`, id: owed.id };
  const open = mine.filter((t) => t.status === "ready" || t.status === "backlog").map((t) => ({ t, waits: waitingFor(every, t) }));
  const more = (n: number) => (n > 1 ? ` · +${n - 1} more` : "");
  const readyAll = open.filter((x) => x.t.status === "ready" && x.waits.length === 0), ready = readyAll[0];
  if (ready) return { glyph: "waiting", word: `Ready: ${ready.t.id}${more(readyAll.length)}`, id: ready.t.id };
  const heldAll = open.filter((x) => x.waits.length > 0), held = heldAll[0];
  if (held) return { glyph: "idle", word: `Waiting for ${held.waits[0].id}${more(heldAll.length)}`, id: held.t.id };
  return { glyph: "idle", word: "Nothing to do" };
}

export function FlowView({ tickets: every, roles, showFinished, suggested = [], zoom, onFit, dialogOpen, onOpen, onRename }: { tickets: TicketView[]; roles: Role[]; /** the size the owner picked (1 is the readable size), or null for the readable size */ zoom: number | null; /** says the size at which the whole flow fits the window, so the Board's zoom buttons know when they are at it */ onFit: (fit: number) => void; /** a ticket is open in its dialog: Esc belongs to the dialog */ dialogOpen: boolean; /** links the owner is looking at but has not applied: drawn dashed, and they place the chains as if they were made */ suggested?: { from: string; to: string }[]; /** chains whose tickets are all done are shown too (the button for it is in the Board's top right) */ showFinished: boolean; onOpen: (id: string) => void; /** the owner gave a chain a new name (any ticket of the chain says which); it resolves when the name is saved, and rejects with the reason in words */ onRename: (ticketId: string, name: string) => Promise<void> }) {
  // a chain whose tickets are all done is put away; a done ticket in a chain that is still going stays, faded
  const finished = useMemo(() => finishedChains(every, flowEdges(every)), [every]);
  const tickets = useMemo(() => (showFinished ? every : every.filter((t) => !finished.has(t.id))), [every, finished, showFinished]);
  const lay = useMemo(() => {
    const edges = flowEdges(tickets.map((t) => ({ ...t, hands_off_to: [...t.hands_off_to, ...suggested.filter((x) => x.from === t.id).map((x) => x.to)] })));
    const dashed = new Set(suggested.map((x) => `${x.from}>${x.to}`));
    const level = flowLevels(tickets.map((t) => t.id), edges);
    const known = new Set(roles.map((r) => r.id));
    const laneOf = (t: TicketView) => (t.role && known.has(t.role) ? t.role : NOBODY);
    // the rows: the workers that have a ticket, in the order of the team, then the tickets that have no worker yet
    const ids = [...roles.map((r) => r.id).filter((id) => tickets.some((t) => laneOf(t) === id)), ...(tickets.some((t) => laneOf(t) === NOBODY) ? [NOBODY] : [])];
    // each chain has its own block of columns, and the next chain starts to the right of it, so no arrow runs from one chain into another
    const chains = flowChains(tickets, edges);
    const chainOf: Record<string, number> = {};
    const blocks: { x: number; width: number; label: string; start: string }[] = [];
    let cx = LABEL + 14;
    chains.forEach((ch, i) => {
      ch.ids.forEach((id) => { chainOf[id] = i; });
      const cols = ch.linked ? Math.max(...ch.ids.map((id) => level[id] ?? 0)) + 1 : 1;
      const width = cols * W + (cols - 1) * GX;
      blocks.push({ x: cx, width, label: ch.name, start: ch.linked ? ch.start : "" });
      cx += width + CHAIN_GAP;
    });
    const at: Record<string, { x: number; y: number }> = {};
    const lanes: { id: string; top: number; height: number }[] = [];
    let y = TOP;
    for (const id of ids) {
      const stack: Record<string, number> = {};
      for (const t of tickets.filter((x) => laneOf(x) === id)) {
        const k = chainOf[t.id], l = chains[k]?.linked ? level[t.id] ?? 0 : 0, key = `${k}:${l}`, n = stack[key] ?? 0;
        stack[key] = n + 1;
        at[t.id] = { x: blocks[k].x + l * (W + GX), y: y + LANE_PAD + n * (H + GY) };
      }
      const rows = Math.max(1, ...Object.values(stack));
      const height = LANE_PAD * 2 + rows * H + (rows - 1) * GY;
      lanes.push({ id, top: y, height });
      y += height;
    }
    return { edges, dashed, at, lanes, blocks, width: cx - CHAIN_GAP + 24, height: y + 8 + (edges.some((e) => at[e.to] && at[e.from] && at[e.to].x - 2 <= at[e.from].x + W + 12) ? 30 : 0) }; // room below the last row for a line that goes back
  }, [tickets, roles, suggested]);
  // every line routed (see routeLines in lib/elbow.ts): it comes into its ticket on the left, and leaves by the right, the top or the bottom; one that goes back leaves from the bottom and comes in from the left
  const routes = useMemo(() => {
    const boxes: Boxed[] = Object.entries(lay.at).map(([id, p]) => ({ id, x: p.x, y: p.y, w: W, h: H }));
    const byId = new Map(boxes.map((x) => [x.id, x]));
    return routeLines(lay.edges.flatMap((e) => { const from = byId.get(e.from), to = byId.get(e.to); return from && to ? [{ key: `${e.from}>${e.to}`, from, to }] : []; }), boxes, W);
  }, [lay]);

  const pageActive = usePageActive();
  const [picked, setPicked] = useState<string | null>(null); // the focused ticket: its lines stay lit while the pointer moves
  const [hover, setHover] = useState<string | null>(null);
  const [naming, setNaming] = useState<{ start: string; draft: string; error: string } | null>(null); // the chain being renamed, from the ticket that stands for it
  const rename = async () => {
    if (!naming) return;
    const old = lay.blocks.find((b) => b.start === naming.start)?.label ?? "", name = naming.draft.trim();
    if (name === "" || name === old) { setNaming(null); return; }
    try { await onRename(naming.start, name); setNaming(null); } catch (e) { setNaming({ ...naming, error: String(e).replace(/^Error: /, "") }); }
  };
  const scroller = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, [tickets.length === 0]);
  // the size at which all of the flow is in the window (never bigger than the readable size)
  const fit = size.w > 0 ? Math.max(FLOW_MIN_ZOOM, Math.min(1, (size.w - 40) / lay.width, (size.h - 24) / lay.height)) : 1;
  useEffect(() => { onFit(fit); }, [fit, onFit]);
  const scale = zoom ?? 1;
  // at the size that fits, the flow starts at the top left, so nothing is hidden behind the frozen column
  useEffect(() => { if (scale <= fit + 0.005) scroller.current?.scrollTo({ left: 0, top: 0 }); }, [scale, fit]);
  const pin = picked !== null && lay.at[picked] ? picked : null;
  const active = pin ?? hover;
  const near = useMemo(() => {
    const n = new Set<string>();
    if (pin) { n.add(pin); for (const e of lay.edges) { if (e.from === pin) n.add(e.to); else if (e.to === pin) n.add(e.from); } }
    return n;
  }, [pin, lay.edges]);
  // Esc lets go of the focus; while a ticket is open Esc belongs to its dialog
  useEffect(() => {
    if (pin === null || dialogOpen || !pageActive) return;
    const f = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || (e.target as Element | null)?.closest?.("input") || document.querySelector('[role="listbox"], [role="menu"], [role="dialog"]')) return;
      e.preventDefault();
      setPicked(null);
    };
    addEventListener("keydown", f, true);
    return () => removeEventListener("keydown", f, true);
  }, [pin, dialogOpen, pageActive]);
  const press = (id: string) => { if (pin === id) onOpen(id); else setPicked(id); };

  const box = (t: TicketView) => {
    const st = STATE[t.status] ?? STATE.backlog;
    const gives = t.hands_off_to.length > 0;
    const written = t.handoff.trim() !== "";
    const waits = waitingFor(every, t); // the tickets before it that are not in Review or Done yet: it does not start until they are
    return (
      <>
        <span className="flex h-4 items-center justify-between gap-2"><span className="font-mono text-[12px] text-text-tertiary">{t.id}</span><span className="flex items-center gap-1.5 text-[12px] leading-4 font-bold"><Glyph state={st.glyph} size={14} />{st.word}</span></span>
        <span className="line-clamp-2 text-[14px] leading-5 font-bold">{t.title}</span>
        <span className="mt-auto flex h-4 items-center justify-between gap-2 text-[12px] leading-4">
          {waits.length > 0 ? <span className="flex min-w-0 items-center gap-1.5 font-bold text-text-secondary" title={`It starts when ${waits.map((w) => w.id).join(", ")} ${waits.length === 1 ? "is" : "are"} in Review or Done`}><Glyph state="idle" size={12} /><span className="truncate">{waits.length === 1 ? `After ${waits[0].id}` : `After ${waits.length} tickets`}</span></span> : <span />}
          {gives && <span className={`flex shrink-0 items-center gap-1 font-bold ${written ? "text-text-secondary" : "text-state-left"}`}><Glyph state={written ? "done" : "left"} size={12} />{written ? "Handoff written" : "No handoff yet"}</span>}
        </span>
      </>
    );
  };
  const font = { fontFamily: "var(--font-sans)", letterSpacing: "normal" } as const; // a button is drawn in the pixel font by default; a ticket is text to read

  if (tickets.length === 0) return <div className="flex min-h-0 flex-1 flex-col"><p className="m-0 px-8 text-text-tertiary">{every.length === 0 ? "No tickets yet." : "Every chain is finished."}</p></div>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
    <div ref={scroller} onClick={(e) => { if (!(e.target as Element).closest("[data-ticket], [data-chain-name], input")) setPicked(null); }} className="flex min-h-0 flex-1 overflow-auto pr-8 pb-6"> {/* no padding on the left: the frozen column is the left edge of the scroll area, so nothing shows beside it */}
      <div className="relative shrink-0" style={{ width: lay.width, height: lay.height, zoom: scale }}>
        {lay.lanes.map((l, i) => {
          const role = roles.find((r) => r.id === l.id);
          return (
            <div key={l.id || "nobody"} role="group" aria-label={role ? roleLabel(role) : "No worker yet"} className={`absolute left-0 flex items-start gap-0 border-t border-line-subtle ${i % 2 === 0 ? "bg-surface-1/40" : ""}`} style={{ top: l.top, height: l.height, width: lay.width }}>
              {/* stays at the left edge while the flow scrolls sideways, and covers the boxes that pass under it */}
              <div className="sticky left-0 z-20 flex shrink-0 items-start gap-2.5 self-stretch border-r border-line-subtle bg-ground pt-3.5 pl-8" style={{ width: LABEL }}>
                {role ? (() => { const ws = workerState(every, role.id); return <><RoleMark roleId={role.id} size={28} /><span className="flex min-w-0 flex-col"><span className="text-[14px] leading-5 font-bold">{roleLabel(role)}</span>{ws.id ? <button type="button" data-worker-state={role.id} onClick={() => { setPicked(ws.id!); scroller.current?.querySelector(`[data-ticket="${ws.id}"]`)?.scrollIntoView({ block: "nearest", inline: "center" }); }} style={font} className={`flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left text-[12px] leading-4 font-bold ${ws.glyph === "left" ? "text-state-left" : "text-text-secondary"}`}><Glyph state={ws.glyph} size={12} /><span className="truncate">{ws.word}</span></button> : <span className="flex items-center gap-1.5 text-[12px] leading-4 font-bold text-text-tertiary"><Glyph state={ws.glyph} size={12} />{ws.word}</span>}</span></>; })() : <span className="text-[14px] leading-5 font-bold text-text-secondary">No worker yet</span>}
              </div>
            </div>
          );
        })}
        {/* the header row, a row called Chain: frozen at the top like the worker column is frozen at the left. Each chain's name sticks at the left, next to the worker column, until the whole chain has scrolled past */}
        <div className="sticky top-0 z-30 border-b border-line-strong bg-ground" style={{ width: lay.width, height: TOP }}>
          <div className="sticky left-0 z-40 flex h-full items-center border-r border-line-subtle bg-ground pl-8 text-[14px] leading-5 font-bold" style={{ width: LABEL }}>Chain</div>
          {lay.blocks.map((b, i) => (
            <div key={i} className="absolute top-0 h-full" style={{ left: b.x, width: b.width }}>
              {b.start && naming?.start === b.start ? (
                <span className="sticky block w-fit max-w-full pt-[5px]" style={{ left: LABEL + 14 }}>
                  <input autoFocus aria-label="The chain's name" maxLength={80} value={naming.draft} onChange={(e) => setNaming({ ...naming, draft: e.target.value, error: "" })} onFocus={(e) => e.currentTarget.select()}
                    onKeyDown={(e) => { if (e.key === "Enter") void rename(); else if (e.key === "Escape") { e.stopPropagation(); setNaming(null); } }} onBlur={() => void rename()}
                    style={{ ...font, width: Math.min(Math.max(b.width - 8, 160), 360) }} className="h-7 border border-accent bg-surface-1 px-2 text-[14px] leading-5 font-bold" />
                  {naming.error && <span role="alert" className="block text-[12px] leading-4 text-state-left">{naming.error}</span>}
                </span>
              ) : b.start ? (
                <button type="button" data-chain-name={b.start} style={{ ...font, left: LABEL + 14, fontWeight: 700, color: "inherit" }} className="sticky block w-fit max-w-full cursor-pointer truncate border-0 bg-transparent p-0 pt-[9px] text-left text-[14px] leading-5 font-bold hover:underline" title={`${b.label}. Click to rename this chain.`} onClick={() => setNaming({ start: b.start, draft: b.label, error: "" })}>{b.label}</button>
              ) : (
                <span className="sticky block w-fit max-w-full truncate pt-[9px] text-[14px] leading-5 font-bold" style={{ left: LABEL + 14 }} title={b.label}>{b.label}</span>
              )}
            </div>
          ))}
        </div>
        {lay.blocks.map((b, i) => i > 0 && <span key={i} className="pointer-events-none absolute border-l border-dashed border-line-strong" style={{ left: b.x - CHAIN_GAP / 2, top: TOP + 8, bottom: 8 }} aria-hidden="true" />)}
        <svg width={lay.width} height={lay.height} className="pointer-events-none absolute inset-0 text-text-tertiary" aria-hidden="true">
          <defs>{(["in", "out"] as const).map((w) => <marker key={w} id={`flow-arrow-${w}`} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill={WAY_COLOUR[w]} /></marker>)}<marker id="flow-arrow-s" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="var(--color-accent)" /></marker><marker id="flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="currentColor" /></marker></defs>
          {lay.edges.map((e) => {
            const routed = routes.get(`${e.from}>${e.to}`);
            if (!routed) return null;
            const line = rounded(routed.pts);
            const sug = lay.dashed.has(`${e.from}>${e.to}`);
            // a line of the ticket being looked at is teal when it comes in and brown when it goes out, the same two colours as the Journey page
            const touches = active !== null && (e.from === active || e.to === active);
            const way: Way | null = touches ? (e.from === active ? "out" : "in") : null;
            return <path key={`${e.from}>${e.to}`} data-edge={`${e.from}>${e.to}`} d={line} fill="none" stroke={way ? WAY_COLOUR[way] : sug ? "var(--color-accent)" : "currentColor"} strokeWidth={way ? 2.25 : 1.5} strokeDasharray={sug ? "7 5" : undefined} opacity={pin !== null && !touches ? 0.06 : active !== null && !touches ? 0.25 : 1} markerEnd={way ? `url(#flow-arrow-${way})` : sug ? "url(#flow-arrow-s)" : "url(#flow-arrow)"} />;
          })}
        </svg>
        {tickets.map((t) => {
          const on = active === t.id, focused = pin === t.id, open = focused && dialogOpen, veil = pin !== null && !near.has(t.id);
          // at rest, pointed at, focused, open: the border and the fill say which, without moving the box
          const look = open ? "border-accent bg-surface-3 shadow-[inset_0_0_0_2px_var(--color-accent)]" : focused ? "border-accent bg-surface-3 shadow-[inset_0_0_0_1px_var(--color-accent)]" : on ? "border-line-strong bg-surface-2 shadow-[inset_0_0_0_1px_var(--color-line-strong)]" : "border-line-subtle bg-surface-1";
          return (
            <button key={t.id} type="button" data-ticket={t.id} data-state={open ? "open" : focused ? "focus" : on ? "hover" : "rest"} aria-label={`${t.id} ${t.title}`} aria-pressed={focused}
              onClick={() => press(t.id)} onPointerEnter={() => setHover(t.id)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(t.id)} onBlur={() => setHover(null)}
              style={{ ...font, left: lay.at[t.id].x, top: lay.at[t.id].y, width: W, height: H, opacity: veil ? (hover === t.id ? 0.4 : 0.07) : t.status === "done" ? 0.55 : 1 }}
              className={`absolute flex cursor-pointer flex-col gap-2 border px-3 py-2.5 text-left ${look}`}>{box(t)}</button>
          );
        })}
      </div>
    </div>
    {/* the key of the two colours: always there so the page does not jump, filled only while a ticket is looked at */}
    <div className={`flex h-9 shrink-0 items-center gap-5 px-8 text-[13px] leading-5 text-text-secondary ${active === null ? "invisible" : ""}`} aria-hidden={active === null}>
      {(["in", "out"] as const).map((w) => (
        <span key={w} className="flex items-center gap-2"><svg width="26" height="10" aria-hidden="true"><line x1="1" y1="5" x2="18" y2="5" stroke={WAY_COLOUR[w]} strokeWidth="2.25" /><path d="M16 1L25 5L16 9z" fill={WAY_COLOUR[w]} /></svg>{WAY_WORD[w]}</span>
      ))}
    </div>
    </div>
  );
}
