// The map: notes as dots, links as lines, groups as soft regions with a name. Lines are drawn only for the dot that is picked (or under the pointer): a line leaves its
// note and ends in an arrowhead on the note it points to, and a link that goes both ways has an arrowhead at each end. At rest the map shows no lines, so a big map stays readable. A dot is filled for the owner's notes, grey for the starter
// notes and a dashed ring for Claude's memory (so the layers differ by shape and fill, not colour alone). A solid line is a link that is
// written in a note; a dashed line is one that was guessed. A dot has no name on the map until the pointer is on it. Pick a dot and its name shows,
// with the names of every dot it is linked to, and the rest turn dim; a click anywhere that is not a dot puts the map back. The map opens zoomed
// to show every group; drag it to move, scroll or the buttons to zoom, Fit all to come back. The box takes all the height the page gives it (down to the
// bottom padding), so the picture follows the real shape of the box, not a fixed one.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { groupCircle, type Brain } from "../../lib/brain/engine.ts";
import { placeNames, type Box, type Placed } from "../../lib/brain/labels.ts";
import { Button } from "../ui";
import { IconButton } from "../Icon";
import { findNotes } from "../../lib/brain/finder.ts";
import { usePageActive } from "../../lib/pageactive";
import { Chip, LAYER_WORD } from "./NoteView";

const W = 880, H = 560;
/** the three ways a link can touch the dot that is looked at: it points out of it, into it, or both */
type Way = "out" | "in" | "both";
const WAY_COLOUR: Record<Way, string> = { out: "var(--color-state-waiting)", in: "var(--color-accent)", both: "var(--color-text)" };
type View = { x: number; y: number; w: number }; // the part of the map shown; its height follows from the box's shape

export function MapView({ brain, onOpen }: { brain: Brain; onOpen: (id: string) => void }) {
  // the real size of the picture area; the view's shape follows it. Until it is measured, the shape the map was laid out in.
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: W, h: H });
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      if (width > 0 && height > 0) setSize((s) => (Math.abs(s.w - width) < 1 && Math.abs(s.h - height) < 1 ? s : { w: width, h: height }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const asp = size.h / size.w; // height per width
  // the layout is made for the shape of the picture area (wide where the box is wide), in steps, so a small resize does not shuffle the map
  const shape = Math.min(2.6, Math.max(1, Math.round((size.w / size.h) * 4) / 4));
  const pos = useMemo(() => brain.layout(H * shape, H), [brain, shape]);
  const [sel, setSel] = useState<string | null>(null);
  const strength = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of brain.edges) { m.set(e.s, (m.get(e.s) ?? 0) + e.w); m.set(e.t, (m.get(e.t) ?? 0) + e.w); }
    return m;
  }, [brain]);
  const [hover, setHover] = useState<string | null>(null);
  // the search box above the picked note: the notes that match are listed, the other dots turn dim, and a picked result is moved to the middle of the map
  const [search, setSearch] = useState("");
  const searchBox = useRef<HTMLInputElement>(null);
  const pageActive = usePageActive();
  const found = useMemo(() => findNotes(brain, search), [brain, search]);
  const foundIds = useMemo(() => new Set(found.map((f) => f.id)), [found]);
  const searching = search.trim() !== "";
  useEffect(() => {
    if (!pageActive) return; // a minimized page does not take Ctrl+K
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "k") return;
      e.preventDefault(); searchBox.current?.focus(); searchBox.current?.select();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [pageActive]);
  const centre = brain.centreNote();
  // the lines of the dot that is picked, or under the pointer when none is picked: one line for each other note, with the way it goes
  const focus = sel ?? hover;
  const ways = useMemo(() => {
    if (!focus) return [] as { other: string; way: "out" | "in" | "both"; trust: "written" | "guessed" }[];
    const out = new Map(brain.outgoing(focus).map((e) => [e.t, e])), inn = new Map(brain.incoming(focus).map((e) => [e.s, e]));
    return [...new Set([...out.keys(), ...inn.keys()])].sort().map((other) => {
      const o = out.get(other), i = inn.get(other);
      const trust = (o?.trust === "written" || i?.trust === "written" ? "written" : "guessed") as "written" | "guessed";
      return { other, way: (o && i ? "both" : o ? "out" : "in") as "out" | "in" | "both", trust };
    });
  }, [brain, focus]);
  const note = sel ? brain.notes.get(sel) ?? null : null;
  const linked = useMemo(() => new Set(sel ? brain.edges.filter((e) => e.s === sel || e.t === sel).flatMap((e) => [e.s, e.t]) : []), [brain, sel]);
  const summary = note ? (note.sections[0]?.text.split("\n").map((l) => l.trim()).find((l) => l && !/^#/.test(l)) ?? "").replace(/[*`]/g, "").slice(0, 200) : "";

  // a topic can hold notes that link to nothing: they sit in the row along the bottom, so the circle is drawn round the notes that are in the group (the ones with a link), and the number is of all of them
  const regions = useMemo(() => brain.clusters.filter((c) => c.members.filter((m) => brain.isLinked(m)).length >= 2).map((c) => {
    const pts = c.members.filter((m) => brain.isLinked(m)).map((m) => pos.get(m)!).filter(Boolean);
    const { cx, cy, r } = groupCircle(pts); // the layout keeps these circles apart, so both use the same rule
    return { id: c.id, label: c.label, cx, cy, r, n: c.members.length };
  }), [brain, pos]);

  const radius = useCallback((id: string) => brain.radiusOf(id), [brain]); // the layout leaves room for exactly this size

  const groupNames = useMemo<Box[]>(() => regions.map((g) => { const w = (g.label.length + 5) * 6.6, y = g.cy - g.r + 16; return [g.cx - w / 2, y - 11, g.cx + w / 2, y + 3]; }), [regions]);
  // a name shows for the dot under the pointer, and for the picked dot with every dot linked to it (the most connected first, so they win a crowded spot)
  const named = useMemo(() => (sel ? [sel, ...[...linked].filter((id) => id !== sel).sort((a, b) => (strength.get(b) ?? 0) - (strength.get(a) ?? 0) || (a < b ? -1 : 1))] : []), [sel, linked, strength]);
  const labelAt = useMemo(() => (hover || sel ? placeNames({ pos, radius, order: named, chosen: hover ?? sel, letters: (id) => (brain.notes.get(id)?.title ?? "").slice(0, 28).length, taken: groupNames }).names : new Map<string, Placed>()), [pos, radius, named, hover, sel, brain, groupNames]);

  // the group circles can reach past the drawing area, so the first view is the box around all of it
  const fit = useMemo<View>(() => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x: number, y: number, rx: number, ry = rx) => { x0 = Math.min(x0, x - rx); x1 = Math.max(x1, x + rx); y0 = Math.min(y0, y - ry); y1 = Math.max(y1, y + ry); };
    for (const g of regions) add(g.cx, g.cy, g.r);
    for (const [, p] of pos) add(p.x, p.y, 24);
    if (!Number.isFinite(x0)) return { x: 0, y: 0, w: W };
    // the first view is centred on the Start here note, so the eye lands on it: the box grows to reach as far on the short side as on the long one
    const mid = centre ? pos.get(centre) : undefined;
    if (mid) { const hw = Math.max(mid.x - x0, x1 - mid.x), hh = Math.max(mid.y - y0, y1 - mid.y); x0 = mid.x - hw; x1 = mid.x + hw; y0 = mid.y - hh; y1 = mid.y + hh; }
    let w = x1 - x0 + 40, h = y1 - y0 + 40;
    if (h / w < asp) h = w * asp; else w = h / asp; // grow the box around everything until it has the shape of the picture area
    return { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w };
  }, [regions, pos, asp, centre]);

  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<View | null>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; cx: number; cy: number; from: View; moved: boolean } | null>(null);
  useEffect(() => setView(null), [fit]);
  const v = view ?? fit;
  const pk = v.w / size.w; // map units for each screen pixel, so an arrowhead is the same size on screen at every zoom
  /** Pick a note from the search: its dot is picked and the map is moved so the dot is in the middle (the zoom stays). */
  const goTo = (id: string) => {
    setSel(id);
    const p = pos.get(id);
    if (p) setView({ x: p.x - v.w / 2, y: p.y - (v.w * asp) / 2, w: v.w });
  };

  /** Zoom by a factor around a point of the picture (0..1 across and down; the middle by default). */
  const zoomBy = useCallback((f: number, fx = 0.5, fy = 0.5) => {
    setView((cur) => {
      const c = cur ?? fit;
      const w = Math.min(fit.w * 1.6, Math.max(fit.w * 0.15, c.w * f));
      return { x: c.x + (c.w - w) * fx, y: c.y + (c.w - w) * fy * asp, w };
    });
  }, [fit, asp]);

  // the wheel zooms the map. It is added by hand because a wheel handler made by React cannot stop the page from scrolling.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomBy(Math.exp(e.deltaY * 0.0015), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoomBy]);

  const down = (e: React.PointerEvent<SVGSVGElement>) => { if (e.button === 0) drag.current = { id: e.pointerId, cx: e.clientX, cy: e.clientY, from: v, moved: false }; };
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.cx, dy = e.clientY - d.cy;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < 5) return; // a click on a dot stays a click
      d.moved = true; setDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const k = d.from.w / e.currentTarget.getBoundingClientRect().width;
    setView({ x: d.from.x - dx * k, y: d.from.y - dy * k, w: d.from.w });
  };
  const up = () => { drag.current = null; setDragging(false); };
  // a press and release that did not move, on anything that is not a dot (the empty map, a group circle, a line), puts the map back to normal
  const release = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (d && d.id === e.pointerId && !d.moved && !(e.target as Element).closest('g[role="button"]')) setSel(null);
    up();
  };

  return (
    <div className="grid min-h-[360px] flex-1 grid-cols-[minmax(0,1fr)_300px] gap-5">
      <div className="flex min-h-0 flex-col overflow-hidden border border-line-subtle bg-surface-1">
        <div ref={boxRef} className="relative min-h-0 flex-1">
        <svg ref={svgRef} viewBox={`${v.x} ${v.y} ${v.w} ${v.w * asp}`} onPointerDown={down} onPointerMove={move} onPointerUp={release} onPointerCancel={up} onPointerLeave={() => setHover(null)} role="img" aria-label={`A map of ${brain.notes.size} notes in ${brain.clusters.length} groups. The notes tab lists the same notes as text.`} className={`absolute inset-0 block h-full w-full touch-none select-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`}>
          {regions.map((g) => (
            <g key={g.id}>
              <circle cx={g.cx} cy={g.cy} r={g.r} fill="color-mix(in srgb, var(--color-accent) 6%, transparent)" stroke="color-mix(in srgb, var(--color-accent) 22%, transparent)" strokeDasharray="3 5" />
              <text x={g.cx} y={g.cy - g.r + 16} textAnchor="middle" fontSize="12" fill="currentColor" opacity="0.6">{g.label} ({g.n})</text>
            </g>
          ))}
          <defs>
            {(Object.keys(WAY_COLOUR) as Way[]).map((w) => (
              <marker key={w} id={`map-arrow-${w}`} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth={10 * pk} markerHeight={10 * pk} orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill={WAY_COLOUR[w]} /></marker>
            ))}
          </defs>
          {focus && ways.map((w) => {
            const f = pos.get(focus), o = pos.get(w.other);
            if (!f || !o) return null;
            // the line stops at the edge of each dot, so an arrowhead is not hidden under it
            const len = Math.hypot(o.x - f.x, o.y - f.y) || 1, ux = (o.x - f.x) / len, uy = (o.y - f.y) / len;
            const r1 = radius(focus) + 3, r2 = radius(w.other) + 3;
            const x1 = f.x + ux * r1, y1 = f.y + uy * r1, x2 = o.x - ux * r2, y2 = o.y - uy * r2;
            // from the focus out to the other dot: "out" points at the other, "in" at the focus, "both" at each
            return <line key={w.other} data-link={`${focus}>${w.other}`} data-way={w.way} x1={x1} y1={y1} x2={x2} y2={y2} stroke={WAY_COLOUR[w.way]} strokeWidth={sel ? 2 : 1.5} strokeDasharray={w.trust === "guessed" ? "4 4" : undefined} opacity={sel ? 1 : 0.8}
              markerEnd={w.way !== "in" ? `url(#map-arrow-${w.way})` : undefined} markerStart={w.way !== "out" ? `url(#map-arrow-${w.way})` : undefined} />;
          })}
          {brain.order.map((id) => {
            const p = pos.get(id);
            const n = brain.notes.get(id)!;
            if (!p) return null;
            const r = radius(id);
            const on = sel === id;
            const at = labelAt.get(id);
            const dim = sel ? !on && !linked.has(id) : searching && !foundIds.has(id);
            const fill = n.layer === "project" ? "var(--color-accent)" : n.layer === "starter" ? "var(--color-text-secondary)" : "var(--color-surface-1)";
            return (
              <g key={id} opacity={dim ? 0.3 : 1} className="cursor-pointer" onClick={() => setSel(id)} onPointerEnter={() => setHover(id)} onPointerLeave={() => setHover((h) => (h === id ? null : h))}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel(id); } }} tabIndex={0} role="button" aria-label={`${n.title}, ${LAYER_WORD[n.layer]}${id === centre ? ", the note every session reads first" : ""}`}>
                <circle cx={p.x} cy={p.y} r={r + 8} fill="transparent" />
                <circle cx={p.x} cy={p.y} r={r} fill={fill} stroke={n.layer === "memory" ? "var(--color-text-secondary)" : "none"} strokeWidth="2" strokeDasharray={n.layer === "memory" ? "3 2" : undefined} />
                {id === centre && <circle cx={p.x} cy={p.y} r={r + 10} fill="color-mix(in srgb, var(--color-accent) 14%, transparent)" stroke="var(--color-accent)" strokeWidth="3" data-start-ring="" />}
                {on && <circle cx={p.x} cy={p.y} r={r + (id === centre ? 16 : 5)} fill="none" stroke="var(--color-text)" strokeWidth="2" />}
                {at && <text x={at.x} y={at.y} textAnchor={at.anchor} fontSize="12" fontWeight="700" fill="currentColor" stroke="var(--color-surface-1)" strokeWidth="3" paintOrder="stroke" strokeLinejoin="round">{n.title.slice(0, 28)}</text>}
              </g>
            );
          })}
        </svg>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-t border-line-subtle px-4 py-2.5 text-[12px] leading-5 text-text-tertiary">
          <span className="flex items-center gap-1.5"><svg width="12" height="12"><circle cx="6" cy="6" r="5" fill="var(--color-accent)" /></svg>Your notes</span>
          <span className="flex items-center gap-1.5"><svg width="12" height="12"><circle cx="6" cy="6" r="5" fill="var(--color-text-secondary)" /></svg>Starter notes</span>
          <span className="flex items-center gap-1.5"><svg width="12" height="12"><circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--color-text-secondary)" strokeWidth="2" strokeDasharray="3 2" /></svg>Claude's memory</span>
          {centre && <span className="flex items-center gap-1.5"><svg width="16" height="16"><circle cx="8" cy="8" r="6.5" fill="color-mix(in srgb, var(--color-accent) 14%, transparent)" stroke="var(--color-accent)" strokeWidth="2" /><circle cx="8" cy="8" r="2.8" fill="var(--color-text-secondary)" /></svg>Read first by every session</span>}
          <span className="flex items-center gap-1.5"><svg width="26" height="12" aria-hidden="true"><line x1="0" y1="6" x2="17" y2="6" stroke={WAY_COLOUR.out} strokeWidth="2" /><path d="M16 2L25 6L16 10z" fill={WAY_COLOUR.out} /></svg>links to</span>
          <span className="flex items-center gap-1.5"><svg width="26" height="12" aria-hidden="true"><line x1="0" y1="6" x2="17" y2="6" stroke={WAY_COLOUR.in} strokeWidth="2" /><path d="M16 2L25 6L16 10z" fill={WAY_COLOUR.in} /></svg>linked from</span>
          <span className="flex items-center gap-1.5"><svg width="30" height="12" aria-hidden="true"><line x1="8" y1="6" x2="22" y2="6" stroke={WAY_COLOUR.both} strokeWidth="2" /><path d="M9 2L0 6L9 10z" fill={WAY_COLOUR.both} /><path d="M21 2L30 6L21 10z" fill={WAY_COLOUR.both} /></svg>both ways</span>
          <span className="flex items-center gap-1.5"><svg width="22" height="12" aria-hidden="true"><line x1="0" y1="6" x2="22" y2="6" stroke="var(--color-text-secondary)" strokeDasharray="4 4" /></svg>guessed</span>
          <span className="ml-auto flex items-center gap-2">
            <span className="text-text-tertiary">Drag to move, scroll to zoom</span>
            <span role="group" aria-label="Zoom" className="flex items-center gap-1.5">
              <IconButton icon="zoomOut" label="Zoom out" onClick={() => zoomBy(1.4)} />
              <IconButton icon="zoomIn" label="Zoom in" onClick={() => zoomBy(1 / 1.4)} />
              <IconButton icon="centre" label="Fit all of the map in the window" onClick={() => setView(null)} />
            </span>
          </span>
        </div>
      </div>

      <aside className="flex min-h-0 flex-col gap-3 overflow-y-auto border border-line-subtle bg-surface-1 p-4" aria-label="Selected note">
        <div role="search" className="flex shrink-0 flex-col gap-1">
          <input ref={searchBox} type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search the notes" aria-label="Search the notes" title="Search the notes (Ctrl+K)"
            onKeyDown={(e) => {
              if (e.key === "Enter" && found[0]) { e.preventDefault(); goTo(found[0].id); }
              else if (e.key === "Escape" && search) { e.preventDefault(); e.stopPropagation(); setSearch(""); }
            }}
            className="h-10 w-full border border-line-strong bg-inset px-3 text-[14px] text-text placeholder:text-text-tertiary" />
          {searching && <span className="text-[12px] leading-4 text-text-tertiary" aria-live="polite">{found.length === 0 ? "Nothing found" : `${found.length} ${found.length === 1 ? "note" : "notes"}`}</span>}
        </div>
        {searching && found.length > 0 && (
          <div role="list" aria-label="Notes found" className="flex max-h-60 shrink-0 flex-col gap-0.5 overflow-y-auto border-b border-line-subtle pb-3">
            {found.map((f) => {
              const n = brain.notes.get(f.id)!;
              return (
                <button key={n.id} type="button" role="listitem" title={n.title} aria-current={sel === n.id ? "true" : undefined} onClick={() => goTo(n.id)}
                  className={`flex flex-col gap-0.5 px-2.5 py-1.5 text-left ${sel === n.id ? "bg-surface-3" : "hover:bg-surface-2"}`}>
                  <span className={`line-clamp-2 text-[13px] leading-4.5 ${sel === n.id ? "font-bold" : ""} text-text`}>{n.title}</span>
                  <span className="truncate text-[12px] leading-4 text-text-tertiary">{LAYER_WORD[n.layer]}{n.tickets.length ? ` · ${n.tickets.join(", ")}` : ""}</span>
                  {f.snippet && <span className="line-clamp-2 text-[12px] leading-4 text-text-secondary">{f.snippet}</span>}
                </button>
              );
            })}
          </div>
        )}
        {!note && !searching && <p className="m-0 text-[14px] leading-5 text-text-tertiary">Pick a dot to see its note and its lines: what it links to, what links to it, and what goes both ways.</p>}
        {note && (
          <>
            <h3 className="m-0 text-[17px] leading-6 font-bold">{note.title}</h3>
            <div className="flex flex-wrap gap-2"><Chip>{LAYER_WORD[note.layer]}</Chip><Chip>{brain.usesTopics ? "Topic" : "Group"}: {brain.clusters.find((c) => c.id === brain.clusterOf.get(note.id))?.label}</Chip>{note.tickets.map((t) => <Chip key={t}>{t}</Chip>)}</div>
            {summary && <p className="m-0 text-[14px] leading-5 text-text-secondary">{summary}</p>}
            <div className="flex flex-col gap-1 text-[13px] leading-5 text-text-secondary">
              {(["both", "out", "in"] as const).map((way) => {
                const list = ways.filter((w) => w.way === way);
                if (list.length === 0) return null;
                return (
                  <div key={way} className="flex flex-col gap-1" data-links={way}>
                    <span className="mt-1 flex items-center gap-2 font-bold text-text"><svg width={way === "both" ? 28 : 22} height="10" aria-hidden="true">
                      {way === "both" ? <><line x1="7" y1="5" x2="21" y2="5" stroke={WAY_COLOUR.both} strokeWidth="2" /><path d="M8 1L0 5L8 9z" fill={WAY_COLOUR.both} /><path d="M20 1L28 5L20 9z" fill={WAY_COLOUR.both} /></>
                        : <><line x1="0" y1="5" x2="14" y2="5" stroke={WAY_COLOUR[way]} strokeWidth="2" /><path d="M13 1L21 5L13 9z" fill={WAY_COLOUR[way]} /></>}</svg>
                      {way === "both" ? "Both ways" : way === "out" ? "Links to" : "Linked from"} ({list.length})</span>
                    {list.slice(0, 6).map((w) => <button key={w.other} type="button" onClick={() => setSel(w.other)} className="truncate text-left hover:text-accent">{brain.notes.get(w.other)?.title} <span className="text-text-tertiary">· {w.trust}</span></button>)}
                    {list.length > 6 && <span className="text-text-tertiary">and {list.length - 6} more</span>}
                  </div>
                );
              })}
              {ways.length === 0 && <span className="text-text-tertiary">No links.</span>}
            </div>
            <Button variant="quiet" small onClick={() => onOpen(note.id)}>Open the note</Button>
          </>
        )}
      </aside>
    </div>
  );
}
