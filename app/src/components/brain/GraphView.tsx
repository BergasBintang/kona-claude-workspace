// A diagram drawn from the text of a ```mermaid block: flowcharts (lib/brain/graph.ts), state diagrams (the same boxes and arrows) and sequence diagrams
// (lib/brain/sequence.ts). The text is the truth: "Show the source" shows exactly what an agent reads, and a diagram Kona cannot draw says why and shows
// the source, so nothing is ever lost.
// A picture can be zoomed (zoom out, zoom in, centre). A box in a flowchart has the states of the Journey page: at rest, pointed at (its arrows light up, teal for the ones
// coming in and brown for the ones going out), focused by a click (the lines stay lit and the rest nearly vanishes), and open (a second click lists what leads in and out).
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { describe, diagramKind, layoutGraph, parseGraph, parseState, REC_HEAD, REC_NOTE, REC_PAD, REC_ROW, type End, type Graph, type Layout, type PNode } from "../../lib/brain/graph.ts";
import { parseClass, parseEr } from "../../lib/brain/uml.ts";
import { pieToChart } from "../../lib/brain/pie.ts";
import { describeMindmap, layoutMindmap, parseMindmap, type MindLayout, type MindNode } from "../../lib/brain/mindmap.ts";
import { dateText, describeGantt, layoutGantt, parseGantt, type Gantt, type GanttLayout } from "../../lib/brain/gantt.ts";
import Chart from "./Chart";
import { describeSequence, layoutSequence, parseSequence, type Seq, type SeqLayout } from "../../lib/brain/sequence.ts";
import { usePageActive } from "../../lib/pageactive";
import { Button, Glyph } from "../ui";
import { Confirm } from "../Confirm";
import { IconButton } from "../Icon";
import { CopyButton } from "./Copy";
import { WAY_COLOUR, WAY_WORD, type Way } from "./JourneyArt";

let measured: number | null = null;
/** The width of one character of the reading font at the size of a box label, measured once; 8 is the guess where there is no canvas. */
function charWidth(): number {
  if (measured !== null) return measured;
  try {
    const ctx = document.createElement("canvas").getContext("2d");
    if (ctx) {
      ctx.font = `700 14px ${getComputedStyle(document.body).fontFamily}`;
      const sample = "The quick brown fox jumps over the lazy dog 0123456789";
      measured = Math.ceil((ctx.measureText(sample).width / sample.length) * 10) / 10 + 0.4;
      return measured;
    }
  } catch { /* fall through */ }
  return 8;
}

const INK = "var(--color-text)";
const LINE = "var(--color-line-strong)";
const ARROW = "var(--color-text-secondary)";
const MIN_ZOOM = 0.05, MAX_ZOOM = 2, READABLE = 0.55; // a wide picture opens no smaller than this and scrolls; centre fits all of it

/** How a box stands out: pointed at or focused (the stronger frame) or not. */
function Shape({ n, on }: { n: PNode; on: boolean }) {
  const common = { fill: on ? "var(--color-surface-3)" : "var(--color-surface-2)", stroke: LINE, strokeWidth: on ? 3 : 2 };
  const l = n.x - n.w / 2, t = n.y - n.h / 2;
  switch (n.shape) {
    case "start": return <circle cx={n.x} cy={n.y} r={on ? 11 : 9} fill={INK} />;
    case "end": return <g><circle cx={n.x} cy={n.y} r={12} fill="none" stroke={INK} strokeWidth={on ? 3 : 2} /><circle cx={n.x} cy={n.y} r={6} fill={INK} /></g>;
    case "diamond": return <polygon points={`${n.x},${t} ${n.x + n.w / 2},${n.y} ${n.x},${t + n.h} ${l},${n.y}`} {...common} />;
    case "circle": return <ellipse cx={n.x} cy={n.y} rx={n.w / 2} ry={n.h / 2} {...common} />;
    case "stadium": return <rect x={l} y={t} width={n.w} height={n.h} rx={n.h / 2} {...common} />;
    case "round": return <rect x={l} y={t} width={n.w} height={n.h} rx={10} {...common} />;
    default: return <rect x={l} y={t} width={n.w} height={n.h} {...common} />;
  }
}

/** The look of one end of an arrow in a class or entity diagram, drawn in a box 28 wide and 12 high with the tip at the right (where the arrow meets the box). */
const BG = "var(--color-inset)";
const END_ART: Record<Exclude<End, "none">, (c: string) => ReactNode> = {
  arrow: (c) => <path d="M10 1 L27 6 L10 11" fill="none" stroke={c} strokeWidth="1.75" />,
  triangle: (c) => <path d="M8 1 L27 6 L8 11 Z" fill={BG} stroke={c} strokeWidth="1.75" />,
  diamond: (c) => <path d="M3 6 L15 1 L27 6 L15 11 Z" fill={c} stroke={c} strokeWidth="1.5" />,
  diamondOpen: (c) => <path d="M3 6 L15 1 L27 6 L15 11 Z" fill={BG} stroke={c} strokeWidth="1.75" />,
  one: (c) => <path d="M19 1 V11 M24 1 V11" stroke={c} strokeWidth="1.75" />,
  zeroOne: (c) => <g><circle cx="12" cy="6" r="4" fill={BG} stroke={c} strokeWidth="1.75" /><path d="M24 1 V11" stroke={c} strokeWidth="1.75" /></g>,
  many: (c) => <path d="M14 6 L27 1 M14 6 L27 6 M14 6 L27 11 M8 1 V11" fill="none" stroke={c} strokeWidth="1.75" />,
  zeroMany: (c) => <g><circle cx="6" cy="6" r="4" fill={BG} stroke={c} strokeWidth="1.75" /><path d="M14 6 L27 1 M14 6 L27 6 M14 6 L27 11" fill="none" stroke={c} strokeWidth="1.75" /></g>,
};
const endMarkerId = (id: string, k: string, way: "" | Way) => `${id}e-${k}-${way || "n"}`;
const endUrl = (id: string, k: End, way: Way | null) => (k === "none" ? undefined : `url(#${endMarkerId(id, k, way ?? "")})`);

function Marker({ id }: { id: string }) {
  return (
    <defs>
      <marker id={`${id}a`} viewBox="0 0 10 8" refX="9" refY="4" markerWidth="10" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0 0 L10 4 L0 8 Z" fill={ARROW} /></marker>
      {(["in", "out"] as const).map((w) => (
        <marker key={w} id={`${id}${w}`} viewBox="0 0 10 8" refX="9" refY="4" markerWidth="11" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0 0 L10 4 L0 8 Z" fill={WAY_COLOUR[w]} /></marker>
      ))}
      {(["", "in", "out"] as const).flatMap((w) => (Object.keys(END_ART) as Exclude<End, "none">[]).map((k) => (
        <marker key={`${w}${k}`} id={endMarkerId(id, k, w)} viewBox="0 0 28 12" refX="28" refY="6" markerWidth="28" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
          {END_ART[k](w ? WAY_COLOUR[w] : ARROW)}
        </marker>
      )))}
      <marker id={`${id}o`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M1 1 L9 5 L1 9" fill="none" stroke={ARROW} strokeWidth="1.6" /></marker>
      <marker id={`${id}x`} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M1 1 L9 9 M9 1 L1 9" fill="none" stroke={ARROW} strokeWidth="1.8" /></marker>
    </defs>
  );
}

/** A class or an entity: the name on top (and a note like <<interface>> under it), then its rows in sections, set apart by a line. */
function RecordBox({ n, on }: { n: PNode; on: boolean }) {
  const r = n.record!;
  const l = n.x - n.w / 2, t = n.y - n.h / 2;
  let y = t + REC_HEAD + (r.note ? REC_NOTE : 0);
  return (
    <g>
      <rect x={l} y={t} width={n.w} height={n.h} fill={on ? "var(--color-surface-3)" : "var(--color-surface-2)"} stroke={LINE} strokeWidth={on ? 3 : 2} />
      <text x={n.x} y={t + (r.note ? 16 : REC_HEAD / 2)} textAnchor="middle" dominantBaseline="central" fill={INK} fontSize="14" fontWeight="700" pointerEvents="none">{r.title}</text>
      {r.note && <text x={n.x} y={t + 16 + 15} textAnchor="middle" dominantBaseline="central" fill="var(--color-text-secondary)" fontSize="12" pointerEvents="none">{r.note}</text>}
      {r.sections.map((sec, si) => {
        const top = y;
        y += sec.length * REC_ROW + REC_PAD * 2;
        return (
          <g key={si} pointerEvents="none">
            <line x1={l} x2={l + n.w} y1={top} y2={top} stroke={LINE} strokeWidth={1.5} />
            {sec.map((row, ri) => <text key={ri} x={l + 12} y={top + REC_PAD + ri * REC_ROW + REC_ROW / 2} dominantBaseline="central" fill={INK} fontSize="12.5" fontFamily="var(--font-mono, monospace)">{row}</text>)}
          </g>
        );
      })}
      {r.sections.length === 0 && <line x1={l} x2={l + n.w} y1={t + REC_HEAD} y2={t + REC_HEAD} stroke={LINE} strokeWidth={1.5} />}
    </g>
  );
}

/** What a box is, in a word, for its details (a start dot has no words of its own). */
const shapeWord = (n: { shape: string; label: string }) => n.shape === "start" ? "Start" : n.shape === "end" ? "End" : n.shape === "diamond" && !n.label.trim() ? "A choice" : "";
const nameOf = (n: { shape: string; label: string; id: string }) => n.label.trim() ? n.label.replace(/\n/g, " ") : shapeWord(n) || n.id;

/** The focus of a flowchart: the box pointed at (`hover`), the box held by a click (`pin`) and the box whose details are open. */
type Focus = { hover: string | null; pin: string | null; opened: string | null; setHover: (id: string | null) => void; press: (id: string) => void; clear: () => void; close: () => void };

function FlowSvg({ laid, g, id, scale, focus }: { laid: Layout; g: Graph; id: string; scale: number; focus: Focus }) {
  const pin = focus.pin !== null && laid.nodes.some((n) => n.id === focus.pin) ? focus.pin : null;
  const active = pin ?? focus.hover;
  // a held box keeps the focus: only the boxes joined to it by an arrow stay in view
  const near = useMemo(() => {
    const s = new Set<string>();
    if (pin) { s.add(pin); for (const e of g.edges) { if (e.from === pin) s.add(e.to); else if (e.to === pin) s.add(e.from); } }
    return s;
  }, [pin, g.edges]);
  const wayOf = (e: { from: string; to: string }): Way | null => (active === null ? null : e.from === active ? "out" : e.to === active ? "in" : null);
  return (
    <svg role="img" aria-label={describe(g)} width={laid.width * scale} height={laid.height * scale} viewBox={`0 0 ${laid.width} ${laid.height}`} className="mx-auto block max-w-none" style={{ fontFamily: "var(--font-sans)" }}
      onClick={(e) => { if (!(e.target as Element).closest("[data-node]")) focus.clear(); }}>
      <Marker id={id} />
      {laid.frames.map((f) => (
        <g key={f.id} data-frame={f.id}>
          <rect x={f.x} y={f.y} width={f.w} height={f.h} fill={f.depth % 2 ? "var(--color-surface-2)" : "var(--color-surface-1)"} fillOpacity={0.55} stroke={LINE} strokeWidth={1.5} strokeDasharray="6 4" />
          <text x={f.x + 12} y={f.y + 17} fill="var(--color-text-secondary)" fontSize="13" fontWeight="700">{f.title}</text>
        </g>
      ))}
      {laid.edges.map((e, i) => {
        const way = wayOf(e), touches = way !== null;
        const stroke = way ? WAY_COLOUR[way] : ARROW;
        const marker = way ? `url(#${id}${way})` : `url(#${id}a)`;
        return (
          <path key={i} d={e.path} fill="none" stroke={stroke} strokeWidth={way ? 2.75 : e.line === "thick" ? 3.5 : 1.75} strokeDasharray={e.line === "dotted" ? "2 5" : undefined} strokeLinecap={e.line === "dotted" ? "round" : undefined}
            opacity={pin !== null && !touches ? 0.06 : active !== null && !touches ? 0.25 : 1} data-way={way ?? undefined}
            markerEnd={e.ends ? endUrl(id, e.ends[1], way) : e.arrow !== "none" ? marker : undefined} markerStart={e.ends ? endUrl(id, e.ends[0], way) : e.arrow === "both" ? marker : undefined} />
        );
      })}
      {laid.nodes.map((n) => {
        const on = active === n.id, veil = pin !== null && !near.has(n.id);
        return (
          <g key={n.id} data-node={n.id} data-state={focus.opened === n.id ? "open" : pin === n.id ? "focus" : on ? "hover" : "rest"} role="button" tabIndex={0} aria-label={nameOf(n)} aria-pressed={pin === n.id}
            opacity={veil ? (focus.hover === n.id ? 0.4 : 0.07) : 1} style={{ cursor: "pointer", outline: "none" }}
            onPointerEnter={() => focus.setHover(n.id)} onPointerLeave={() => focus.setHover(null)} onFocus={() => focus.setHover(n.id)} onBlur={() => focus.setHover(null)}
            onClick={() => focus.press(n.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); focus.press(n.id); } }}>
            {n.record ? <RecordBox n={n} on={on || pin === n.id} /> : <Shape n={n} on={on || pin === n.id} />}
            {n.label !== "" && !n.record && (
              <text textAnchor="middle" fill={INK} fontSize="14" fontWeight="700" pointerEvents="none">
                {n.lines.map((ln, i) => <tspan key={i} x={n.x} y={n.y + (i - (n.lines.length - 1) / 2) * 18} dominantBaseline="central">{ln}</tspan>)}
              </text>
            )}
          </g>
        );
      })}
      {laid.edges.map((e, i) => (e.startLabel || e.endLabel) && (
        <g key={`end${i}`} opacity={pin !== null && wayOf(e) === null ? 0.06 : active !== null && wayOf(e) === null ? 0.25 : 1} pointerEvents="none" fill="var(--color-text-secondary)" fontSize="12.5" fontWeight="700">
          {e.startLabel && <text x={e.startLabel.x} y={e.startLabel.y} textAnchor={e.startLabel.anchor}>{e.startText}</text>}
          {e.endLabel && <text x={e.endLabel.x} y={e.endLabel.y} textAnchor={e.endLabel.anchor}>{e.endText}</text>}
        </g>
      ))}
      {laid.edges.filter((e) => e.label).map((e, i) => {
        const parts = e.label.split("\n"), way = wayOf(e), touches = way !== null;
        return (
          <g key={i} opacity={pin !== null && !touches ? 0.06 : active !== null && !touches ? 0.25 : 1} pointerEvents="none">
            <rect x={e.lx - e.lw / 2} y={e.ly - 9 * parts.length} width={e.lw} height={18 * parts.length} fill="var(--color-inset)" />
            <text textAnchor="middle" fill={way ? WAY_COLOUR[way] : "var(--color-text-secondary)"} fontSize="12.5" fontWeight={way ? 700 : undefined}>
              {parts.map((ln, j) => <tspan key={j} x={e.lx} y={e.ly + (j - (parts.length - 1) / 2) * 18} dominantBaseline="central">{ln}</tspan>)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function SeqSvg({ laid, s, id, scale }: { laid: SeqLayout; s: Seq; id: string; scale: number }) {
  const head = { filled: `url(#${id}a)`, open: `url(#${id}o)`, cross: `url(#${id}x)`, none: undefined } as const;
  return (
    <svg role="img" aria-label={describeSequence(s)} width={laid.width * scale} height={laid.height * scale} viewBox={`0 0 ${laid.width} ${laid.height}`} className="mx-auto block max-w-none" style={{ fontFamily: "var(--font-sans)" }}>
      <Marker id={id} />
      {laid.parts.map((p) => <line key={p.id} x1={p.x} x2={p.x} y1={laid.lifeTop} y2={laid.lifeBottom} stroke="var(--color-line-subtle)" strokeWidth={2} strokeDasharray="5 5" />)}
      {laid.rows.map((r, i) => {
        if (r.kind === "band") {
          const label = `${r.word}${r.text ? " " + r.text : ""}`;
          return (
            <g key={i}>
              <line x1={8} x2={laid.width - 8} y1={r.y} y2={r.y} stroke={LINE} strokeWidth={1.25} strokeDasharray="2 4" />
              <rect x={8} y={r.y - 10} width={label.length * 7 + 14} height={20} fill="var(--color-surface-3)" />
              <text x={15} y={r.y} dominantBaseline="central" fill="var(--color-text-secondary)" fontSize="12.5" fontWeight="700">{label}</text>
            </g>
          );
        }
        if (r.kind === "note") {
          return (
            <g key={i}>
              <rect x={r.x - r.w / 2} y={r.y} width={r.w} height={r.h} fill="var(--color-surface-1)" stroke="var(--color-line-subtle)" strokeWidth={1.5} />
              <text textAnchor="middle" fill="var(--color-text-secondary)" fontSize="13">
                {r.lines.map((ln, j) => <tspan key={j} x={r.x} y={r.y + 8 + 9 + j * 18} dominantBaseline="central">{ln}</tspan>)}
              </text>
            </g>
          );
        }
        const dir = r.x2 >= r.x1 ? 1 : -1;
        const path = r.self ? `M ${r.x1} ${r.y} h 34 v 20 h -34` : `M ${r.x1} ${r.y} H ${r.x2}`;
        const textX = r.self ? r.x1 + 44 : (r.x1 + r.x2) / 2;
        const label = r.n !== undefined && r.lines.length ? [`${r.n}. ${r.lines[0]}`, ...r.lines.slice(1)] : r.lines;
        return (
          <g key={i}>
            <path d={path} fill="none" stroke={ARROW} strokeWidth={1.75} strokeDasharray={r.dotted ? "6 4" : undefined} markerEnd={head[r.head]} data-dir={dir} />
            <text textAnchor={r.self ? "start" : "middle"} fill={INK} fontSize="13">
              {label.map((ln, j) => <tspan key={j} x={textX} y={r.self ? r.y + 10 + (j - (label.length - 1) / 2) * 18 : r.y - 8 - (label.length - 1 - j) * 18} dominantBaseline="auto">{ln}</tspan>)}
            </text>
          </g>
        );
      })}
      {laid.parts.map((p) => (
        <g key={p.id}>
          <rect x={p.x - p.w / 2} y={p.y} width={p.w} height={p.h} rx={p.actor ? p.h / 2 : 0} fill="var(--color-surface-2)" stroke={LINE} strokeWidth={2} />
          <text textAnchor="middle" fill={INK} fontSize="14" fontWeight="700">
            {p.lines.map((ln, i) => <tspan key={i} x={p.x} y={p.y + p.h / 2 + (i - (p.lines.length - 1) / 2) * 18} dominantBaseline="central">{ln}</tspan>)}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** The details of a box: what leads into it and what it leads to, each a button that moves the focus there. */
function BoxDialog({ g, id, onGo, onClose }: { g: Graph; id: string; onGo: (id: string) => void; onClose: () => void }) {
  const n = g.nodes.find((x) => x.id === id);
  if (!n) return null;
  const name = (i: string) => { const x = g.nodes.find((k) => k.id === i); return x ? nameOf(x) : i; };
  const group = g.groups.find((x) => x.id === n.group);
  const into = g.edges.filter((e) => e.to === id && e.from !== id), out = g.edges.filter((e) => e.from === id);
  const list = (rows: typeof into, key: "from" | "to") => (
    rows.length === 0 ? <span className="text-text-tertiary">Nothing</span> : (
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {rows.map((e, i) => <li key={i} className="flex flex-wrap items-center gap-1 text-[14px] leading-5 text-text">{e.label ? <span className="text-text-secondary">{e.label.replace(/\n/g, " ")}:</span> : null}<Button variant="ghost" tiny onClick={() => onGo(e[key])}>{name(e[key])}</Button></li>)}
      </ul>
    )
  );
  const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex flex-col gap-1"><span className="text-[12px] leading-4 font-bold tracking-normal text-text-tertiary">{label}</span><div>{children}</div></div>;
  return (
    <Confirm title={nameOf(n)} cancelLabel="Close" noConfirm confirmLabel="" onConfirm={onClose} onCancel={onClose}>
      <div className="flex max-h-[56vh] flex-col gap-4 overflow-y-auto pr-1">
        {group && <Row label="In the group"><span className="text-[14px] leading-5 text-text">{group.title}</span></Row>}
        {n.record && n.record.sections.flat().length > 0 && <Row label="Holds"><ul className="m-0 flex list-none flex-col gap-0.5 p-0">{n.record.sections.flat().map((x, i) => <li key={i} className="font-mono text-[13px] leading-5 text-text">{x}</li>)}</ul></Row>}
        <Row label="Comes in from">{list(into, "from")}</Row>
        <Row label="Goes out to">{list(out, "to")}</Row>
      </div>
    </Confirm>
  );
}

/** A mind map: a node's words in a shape, and the curves between nodes. */
function MindSvg({ laid, nodes, scale }: { laid: MindLayout; nodes: MindNode[]; scale: number }) {
  return (
    <svg role="img" aria-label={describeMindmap(nodes)} width={laid.width * scale} height={laid.height * scale} viewBox={`0 0 ${laid.width} ${laid.height}`} className="mx-auto block max-w-none" style={{ fontFamily: "var(--font-sans)" }}>
      {laid.links.map((k) => <path key={`${k.from}-${k.to}`} d={k.path} fill="none" stroke={ARROW} strokeWidth={1.75} />)}
      {laid.nodes.map((n) => {
        const l = n.x - n.w / 2, t = n.y - n.h / 2, root = n.depth === 0;
        const common = { fill: root ? "var(--color-surface-3)" : "var(--color-surface-2)", stroke: LINE, strokeWidth: root ? 3 : 2 };
        return (
          <g key={n.id}>
            {n.shape === "circle" ? <ellipse cx={n.x} cy={n.y} rx={n.w / 2} ry={n.h / 2} {...common} />
              : n.shape === "hex" ? <polygon points={`${l + 12},${t} ${l + n.w - 12},${t} ${l + n.w},${n.y} ${l + n.w - 12},${t + n.h} ${l + 12},${t + n.h} ${l},${n.y}`} {...common} />
              : <rect x={l} y={t} width={n.w} height={n.h} rx={n.shape === "box" ? 0 : n.h / 2.4} {...common} />}
            <text textAnchor="middle" fill={INK} fontSize="14" fontWeight={root ? 700 : 600}>
              {n.lines.map((ln, i) => <tspan key={i} x={n.x} y={n.y + (i - (n.lines.length - 1) / 2) * 18} dominantBaseline="central">{ln}</tspan>)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** What a Gantt bar says about a task, in words and a mark (never colour alone): done, active, planned, and critical on top of those. */
const GANTT_STATE = {
  done: { word: "Done", fill: "var(--color-surface-3)", stroke: "var(--color-state-done)", glyph: "done" },
  active: { word: "Active", fill: "var(--color-state-live)", stroke: "var(--color-state-live)", glyph: "live" },
  plan: { word: "Planned", fill: "var(--color-surface-2)", stroke: LINE, glyph: "idle" },
} as const;
const ganttState = (t: { done: boolean; active: boolean }) => (t.done ? "done" : t.active ? "active" : "plan");

/** A Gantt chart: the names on the left, the bars on a time line, the dates along the top. */
function GanttSvg({ laid, g, scale }: { laid: GanttLayout; g: Gantt; scale: number }) {
  const top = (laid.title ? 34 : 0) + laid.axisH;
  const gridBottom = laid.height - 38;
  return (
    <svg role="img" aria-label={describeGantt(g)} width={laid.width * scale} height={laid.height * scale} viewBox={`0 0 ${laid.width} ${laid.height}`} className="mx-auto block max-w-none" style={{ fontFamily: "var(--font-sans)" }}>
      {laid.title && <text x={16} y={22} fill={INK} fontSize="16" fontWeight="700">{laid.title}</text>}
      {laid.ticks.map((tk, i) => (
        <g key={i}>
          <line x1={tk.x} x2={tk.x} y1={top - 8} y2={gridBottom} stroke="var(--color-line-subtle)" strokeWidth={1} />
          <text x={tk.x + 4} y={top - 14} fill="var(--color-text-secondary)" fontSize="12">{tk.label}</text>
        </g>
      ))}
      {laid.rows.map((r, i) => r.kind === "section" ? (
        <g key={i}>
          <rect x={0} y={r.y} width={laid.width} height={r.h} fill="var(--color-surface-2)" />
          <text x={16} y={r.y + r.h / 2} dominantBaseline="central" fill="var(--color-text-secondary)" fontSize="13" fontWeight="700">{r.name}</text>
        </g>
      ) : (() => {
        const st = GANTT_STATE[ganttState(r.task)], cy = r.y + r.h / 2, t = r.task;
        const ms = t.milestone || r.w === 0;
        const word = `${ms ? "Milestone" : st.word}${t.crit ? ", critical" : ""}`;
        return (
          <g key={i} data-task={t.id} aria-label={`${t.name}. ${dateText(t.start)}${t.end > t.start ? ` to ${dateText(t.end)}` : ""}. ${word}.`}>
            <text x={16} y={cy} dominantBaseline="central" fill={INK} fontSize="13" fontWeight={t.crit ? 700 : 400}>{t.crit ? "! " : ""}{t.name.length > 34 ? t.name.slice(0, 33) + "…" : t.name}</text>
            {ms ? <path d={`M ${r.x} ${cy - 9} l 9 9 l -9 9 l -9 -9 Z`} fill={t.crit ? "var(--color-state-left)" : INK} />
              : <rect x={r.x} y={r.y + 5} width={r.w} height={r.h - 10} fill={st.fill} stroke={t.crit ? "var(--color-state-left)" : st.stroke} strokeWidth={t.crit ? 3 : 2} />}
            {/* a done task has a tick in its bar, so it is not told apart by colour alone */}
            {!ms && t.done && r.w > 28 && <path d={`M ${r.x + 9} ${cy} l 4 4 l 8 -8`} fill="none" stroke="var(--color-state-done)" strokeWidth={2.25} />}
            <title>{`${t.name}: ${dateText(t.start)}${t.end > t.start ? ` to ${dateText(t.end)}` : ""}. ${word}.`}</title>
          </g>
        );
      })())}
      <g transform={`translate(16 ${laid.height - 12})`} fontSize="12" fill="var(--color-text-secondary)">
        {(["done", "active", "plan"] as const).map((k, i) => (
          <g key={k} transform={`translate(${i * 96} 0)`}><rect y={-11} width={14} height={10} fill={GANTT_STATE[k].fill} stroke={GANTT_STATE[k].stroke} strokeWidth={2} /><text x={20} y={-2}>{GANTT_STATE[k].word}</text></g>
        ))}
        <g transform="translate(290 0)"><rect y={-11} width={14} height={10} fill="none" stroke="var(--color-state-left)" strokeWidth={3} /><text x={20} y={-2}>! Critical</text></g>
      </g>
    </svg>
  );
}

type Made = { type: "flow"; graph: Graph } | { type: "seq"; seq: Seq } | { type: "pie"; chart: string } | { type: "mind"; nodes: MindNode[] } | { type: "gantt"; gantt: Gantt } | { error: string };

export function GraphView({ source }: { source: string }) {
  const id = useId().replace(/:/g, "");
  const pageActive = usePageActive();
  const [text, setText] = useState(false);
  const made = useMemo<Made>(() => {
    const kind = diagramKind(source);
    if (kind === "flow" || kind === "state") {
      const p = kind === "flow" ? parseGraph(source) : parseState(source);
      return p.ok ? { type: "flow", graph: p.graph } : { error: p.error };
    }
    if (kind === "class" || kind === "er") {
      const p = kind === "class" ? parseClass(source) : parseEr(source);
      return p.ok ? { type: "flow", graph: p.graph } : { error: p.error };
    }
    if (kind === "sequence") { const p = parseSequence(source); return p.ok ? { type: "seq", seq: p.seq } : { error: p.error }; }
    if (kind === "pie") { const p = pieToChart(source); return p.ok ? { type: "pie", chart: p.chart } : { error: p.error }; }
    if (kind === "mindmap") { const p = parseMindmap(source); return p.ok ? { type: "mind", nodes: p.nodes } : { error: p.error }; }
    if (kind === "gantt") { const p = parseGantt(source); return p.ok ? { type: "gantt", gantt: p.gantt } : { error: p.error }; }
    return { error: `Kona draws flowcharts ("flowchart TD" or "flowchart LR"), sequence diagrams ("sequenceDiagram"), state diagrams ("stateDiagram-v2"), class diagrams ("classDiagram"), entity diagrams ("erDiagram"), mind maps ("mindmap"), Gantt charts ("gantt") and pie charts ("pie"). This one starts with "${kind}".` };
  }, [source]);
  const flow = useMemo(() => ("type" in made && made.type === "flow" ? layoutGraph(made.graph, charWidth()) : null), [made]);
  const seq = useMemo(() => ("type" in made && made.type === "seq" ? layoutSequence(made.seq, charWidth()) : null), [made]);
  const mind = useMemo(() => ("type" in made && made.type === "mind" ? layoutMindmap(made.nodes, charWidth()) : null), [made]);
  const gantt = useMemo(() => ("type" in made && made.type === "gantt" ? layoutGantt(made.gantt, charWidth()) : null), [made]);

  // the size: null is the readable size (fitted to the width, no smaller than READABLE); centre fits the whole picture in the box
  const [zoom, setZoom] = useState<number | null>(null);
  const [room, setRoom] = useState({ w: 0 });
  const [high, setHigh] = useState(typeof window === "undefined" ? 900 : window.innerHeight);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const f = () => setHigh(window.innerHeight); addEventListener("resize", f); return () => removeEventListener("resize", f); }, []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth }));
    ro.observe(el);
    setRoom({ w: el.clientWidth });
    return () => ro.disconnect();
  }, [text, flow === null && seq === null && mind === null && gantt === null]);
  useEffect(() => { setZoom(null); }, [source]);

  const size = flow ?? seq ?? mind ?? gantt;
  const maxH = Math.max(280, high * 0.7);
  const avail = Math.max(120, room.w - 20);
  const fit = size && room.w > 0 ? Math.min(1, Math.max(READABLE, avail / size.width)) : 1;
  const fitAll = size && room.w > 0 ? Math.max(MIN_ZOOM, Math.min(1, avail / size.width, (maxH - 20) / size.height)) : 1;
  const scale = zoom ?? fit;
  const atAll = Math.abs(scale - fitAll) < 0.005;

  // the focus of a flowchart box
  const [hover, setHover] = useState<string | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => { setHover(null); setPin(null); setOpened(null); }, [source]);
  const focus: Focus = {
    hover, pin, opened, setHover,
    press: (nid) => { if (pin === nid) setOpened(nid); else setPin(nid); },
    clear: () => setPin(null),
    close: () => setOpened(null),
  };
  // Esc lets go of the held box; while its details are open, Esc belongs to that dialog. It is taken in the capture phase, or the sheet around the page closes with it.
  useEffect(() => {
    if (pin === null || opened !== null || !pageActive) return;
    const f = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector('[role="listbox"], [role="menu"], [role="dialog"]')) return;
      e.preventDefault();
      setPin(null);
    };
    addEventListener("keydown", f, true);
    return () => removeEventListener("keydown", f, true);
  }, [pin, opened, pageActive]);

  const shown = source.replace(/\s+$/, "");
  if ("error" in made) {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-start gap-2.5 text-[13px] leading-5 text-state-left"><Glyph state="left" size={16} /> {made.error}</div>
        <div className="relative"><pre className="m-0 overflow-x-auto bg-inset p-3 font-mono text-[13px] leading-5 text-text-secondary">{shown}</pre><CopyButton text={shown} className="absolute top-1.5 right-2 bg-inset px-1 text-[13px] leading-5" /></div>
      </div>
    );
  }
  const lit = flow !== null && (pin ?? hover) !== null;
  return (
    <figure className="m-0 flex flex-col gap-2">
      {text ? <pre className="m-0 overflow-x-auto bg-inset p-3 font-mono text-[13px] leading-5 text-text-secondary">{shown}</pre> : made.type === "pie" ? <Chart source={made.chart} /> : (
        <div ref={box} className="overflow-auto border border-line-subtle bg-inset p-2" style={{ maxHeight: maxH }}>
          {flow && made.type === "flow" && <FlowSvg laid={flow} g={made.graph} id={id} scale={scale} focus={focus} />}
          {seq && made.type === "seq" && <SeqSvg laid={seq} s={made.seq} id={id} scale={scale} />}
          {mind && made.type === "mind" && <MindSvg laid={mind} nodes={made.nodes} scale={scale} />}
          {gantt && made.type === "gantt" && <GanttSvg laid={gantt} g={made.gantt} scale={scale} />}
        </div>
      )}
      <figcaption className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px] leading-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {!text && size && (
            <div role="group" aria-label="Zoom" className="flex items-center gap-1.5">
              <IconButton icon="zoomOut" label="Zoom out" disabled={scale <= MIN_ZOOM + 0.005} onClick={() => setZoom(Math.max(MIN_ZOOM, scale / 1.25))} />
              <IconButton icon="zoomIn" label="Zoom in" disabled={scale >= MAX_ZOOM - 0.005} onClick={() => setZoom(Math.min(MAX_ZOOM, scale * 1.25))} />
              <IconButton icon="centre" label={atAll && fitAll < fit - 0.005 ? "Back to a readable size" : "Fit all of the picture in the window"} disabled={fitAll >= fit - 0.005 && (zoom === null || atAll)} onClick={() => setZoom(atAll ? null : fitAll)} />
            </div>
          )}
          {/* the key of the two colours: always there so the row does not jump, filled only while a box is looked at */}
          {!text && flow && (
            <div className={`flex items-center gap-4 text-text-secondary ${lit ? "" : "invisible"}`} aria-hidden={!lit}>
              {(["in", "out"] as const).map((w) => (
                <span key={w} className="flex items-center gap-2"><svg width="26" height="10" aria-hidden="true"><line x1="1" y1="5" x2="18" y2="5" stroke={WAY_COLOUR[w]} strokeWidth="2.25" /><path d="M16 1L25 5L16 9z" fill={WAY_COLOUR[w]} /></svg>{WAY_WORD[w]}</span>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-4">
          <CopyButton text={shown} label="Copy the source" />
          <Button variant="ghost" tiny onClick={() => setText((t) => !t)} aria-pressed={text}>{text ? "Show the picture" : "Show the source"}</Button>
        </div>
      </figcaption>
      {opened !== null && made.type === "flow" && <BoxDialog g={made.graph} id={opened} onGo={(nid) => { setOpened(null); setPin(nid); }} onClose={() => setOpened(null)} />}
    </figure>
  );
}
