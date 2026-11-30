// The Flow page of the Board: one row for each worker, and the tickets of that worker left to right in the order work is handed on, with an arrow wherever one ticket hands off to another
// (or a workflow step waits for another). A ticket with no worker yet is in the last row. It is drawn from the tickets' own links, so it is always what the files say. A box opens the ticket.
import { useMemo } from "react";
import { roleLabel, type Role, type TicketView } from "../lib/api";
import { finishedChains, flowChains, flowEdges, flowLevels } from "../lib/flow";
import { Glyph, RoleMark, type GlyphState } from "./ui";

const W = 250, H = 92, GX = 90, GY = 16, LANE_PAD = 14, LABEL = 222, TOP = 40, CHAIN_GAP = 70;
const STATE: Record<string, { glyph: GlyphState; word: string }> = {
  backlog: { glyph: "idle", word: "Backlog" }, ready: { glyph: "idle", word: "Ready" }, "in-progress": { glyph: "live", word: "In progress" }, review: { glyph: "waiting", word: "Review" }, done: { glyph: "done", word: "Done" },
};
const NOBODY = "";

export function FlowView({ tickets: every, roles, showFinished, suggested = [], onOpen }: { tickets: TicketView[]; roles: Role[]; /** links the owner is looking at but has not applied: drawn dashed, and they place the chains as if they were made */ suggested?: { from: string; to: string }[]; /** chains whose tickets are all done are shown too (the button for it is in the Board's top right) */ showFinished: boolean; onOpen: (id: string) => void }) {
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
    const blocks: { x: number; width: number; label: string }[] = [];
    let cx = LABEL + 14;
    chains.forEach((ch, i) => {
      ch.ids.forEach((id) => { chainOf[id] = i; });
      const cols = ch.linked ? Math.max(...ch.ids.map((id) => level[id] ?? 0)) + 1 : 1;
      const width = cols * W + (cols - 1) * GX;
      const start = tickets.find((t) => t.id === ch.start);
      blocks.push({ x: cx, width, label: ch.linked ? (start?.workflow || start?.title || ch.start) : "Not linked" });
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
    return { edges, dashed, at, lanes, blocks, width: cx - CHAIN_GAP + 24, height: y + 8 };
  }, [tickets, roles, suggested]);

  const box = (t: TicketView) => {
    const st = STATE[t.status] ?? STATE.backlog;
    const gives = t.hands_off_to.length > 0;
    const written = t.handoff.trim() !== "";
    return (
      <>
        <span className="flex items-center justify-between gap-2"><span className="font-mono text-[12px] text-text-tertiary">{t.id}</span><span className="flex items-center gap-1.5 text-[12px] leading-4 font-bold"><Glyph state={st.glyph} size={14} />{st.word}</span></span>
        <span className="line-clamp-2 text-[14px] leading-5 font-bold">{t.title}</span>
        <span className="flex items-center justify-end text-[12px] leading-4">
          {gives && <span className={`flex shrink-0 items-center gap-1 font-bold ${written ? "text-text-secondary" : "text-state-left"}`}><Glyph state={written ? "done" : "left"} size={12} />{written ? "Handoff written" : "No handoff yet"}</span>}
        </span>
      </>
    );
  };
  const font = { fontFamily: "var(--font-sans)", letterSpacing: "normal" } as const; // a button is drawn in the pixel font by default; a ticket is text to read

  if (tickets.length === 0) return <div className="flex min-h-0 flex-1 flex-col"><p className="m-0 px-8 text-text-tertiary">{every.length === 0 ? "No tickets yet." : "Every chain is finished."}</p></div>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex min-h-0 flex-1 overflow-auto pr-8 pb-6"> {/* no padding on the left: the frozen column is the left edge of the scroll area, so nothing shows beside it */}
      <div className="relative shrink-0" style={{ width: lay.width, height: lay.height }}>
        {lay.lanes.map((l, i) => {
          const role = roles.find((r) => r.id === l.id);
          return (
            <div key={l.id || "nobody"} role="group" aria-label={role ? roleLabel(role) : "No worker yet"} className={`absolute left-0 flex items-start gap-0 border-t border-line-subtle ${i % 2 === 0 ? "bg-surface-1/40" : ""}`} style={{ top: l.top, height: l.height, width: lay.width }}>
              {/* stays at the left edge while the flow scrolls sideways, and covers the boxes that pass under it */}
              <div className="sticky left-0 z-20 flex shrink-0 items-start gap-2.5 self-stretch border-r border-line-subtle bg-ground pt-3.5 pl-8" style={{ width: LABEL }}>
                {role ? <><RoleMark roleId={role.id} size={28} /><span className="min-w-0 text-[14px] leading-5 font-bold">{roleLabel(role)}</span></> : <span className="text-[14px] leading-5 font-bold text-text-secondary">No worker yet</span>}
              </div>
            </div>
          );
        })}
        {/* the header row, a row called Chain: frozen at the top like the worker column is frozen at the left. Each chain's name sticks at the left, next to the worker column, until the whole chain has scrolled past */}
        <div className="sticky top-0 z-30 border-b border-line-strong bg-ground" style={{ width: lay.width, height: TOP }}>
          <div className="sticky left-0 z-40 flex h-full items-center border-r border-line-subtle bg-ground pl-8 text-[14px] leading-5 font-bold" style={{ width: LABEL }}>Chain</div>
          {lay.blocks.map((b, i) => (
            <div key={i} className="absolute top-0 h-full" style={{ left: b.x, width: b.width }}>
              <span className="sticky block w-fit max-w-full truncate pt-[9px] text-[14px] leading-5 font-bold" style={{ left: LABEL + 14 }} title={b.label}>{b.label}</span>
            </div>
          ))}
        </div>
        {lay.blocks.map((b, i) => i > 0 && <span key={i} className="pointer-events-none absolute border-l border-dashed border-line-strong" style={{ left: b.x - CHAIN_GAP / 2, top: TOP + 8, bottom: 8 }} aria-hidden="true" />)}
        <svg width={lay.width} height={lay.height} className="pointer-events-none absolute inset-0 text-text-tertiary" aria-hidden="true">
          <defs><marker id="flow-arrow-s" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="var(--color-accent)" /></marker><marker id="flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="currentColor" /></marker></defs>
          {lay.edges.map((e) => {
            const a = lay.at[e.from], b = lay.at[e.to];
            if (!a || !b) return null;
            const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2, mid = Math.max(30, (x2 - x1) / 2);
            const sug = lay.dashed.has(`${e.from}>${e.to}`);
            return <path key={`${e.from}>${e.to}`} d={`M${x1} ${y1} C${x1 + mid} ${y1}, ${x2 - mid} ${y2}, ${x2 - 2} ${y2}`} fill="none" stroke={sug ? "var(--color-accent)" : "currentColor"} strokeWidth="1.5" strokeDasharray={sug ? "7 5" : undefined} markerEnd={sug ? "url(#flow-arrow-s)" : "url(#flow-arrow)"} />;
          })}
        </svg>
        {tickets.map((t) => (
          <button key={t.id} type="button" aria-label={`${t.id} ${t.title}`} onClick={() => onOpen(t.id)} style={{ ...font, left: lay.at[t.id].x, top: lay.at[t.id].y, width: W, height: H }}
            className={`absolute flex flex-col justify-between border border-line-subtle bg-surface-1 px-3 py-2 text-left hover:bg-surface-2 ${t.status === "done" ? "opacity-55" : ""}`}>{box(t)}</button>
        ))}
      </div>
    </div>
    </div>
  );
}
