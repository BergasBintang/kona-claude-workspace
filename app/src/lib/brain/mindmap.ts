// Mind maps (```mermaid, first line `mindmap`): one root, and what hangs off it, written as an indented outline. The root stands on the left and the branches open to the right, each
// level in a column of its own, a parent in the middle of its children. Drawn: the words of each node (in any of Mermaid's shapes, which only choose the outline) and the lines between.
// Skipped without a word: icons and classes (`::icon(...)`, `:::class`).

export type MindShape = "circle" | "round" | "box" | "hex";
export type MindNode = { id: number; text: string; depth: number; parent: number | null; shape: MindShape };
export const MAX_MIND = 300;

const SHAPES: [RegExp, MindShape][] = [
  [/^(?:[\p{L}\p{N}_]+)?\(\((.*)\)\)$/u, "circle"], [/^(?:[\p{L}\p{N}_]+)?\)\)(.*)\(\($/u, "circle"], [/^(?:[\p{L}\p{N}_]+)?\{\{(.*)\}\}$/u, "hex"],
  [/^(?:[\p{L}\p{N}_]+)?\[(.*)\]$/u, "box"], [/^(?:[\p{L}\p{N}_]+)?\((.*)\)$/u, "round"], [/^(?:[\p{L}\p{N}_]+)?\)(.*)\($/u, "round"],
];
const clean = (s: string) => s.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/^"(.*)"$/, "$1").trim();

export function parseMindmap(src: string): { ok: true; nodes: MindNode[] } | { ok: false; error: string } {
  const raw = src.replace(/\r/g, "").split("\n").map((l, i) => ({ n: i + 1, l })).filter((x) => x.l.trim() !== "" && !x.l.trim().startsWith("%%"));
  if (raw.length === 0 || raw[0].l.trim() !== "mindmap") return { ok: false, error: `A mind map starts with "mindmap".` };
  const nodes: MindNode[] = [];
  const stack: { indent: number; id: number }[] = [];
  for (const { n, l } of raw.slice(1)) {
    const t = l.trim();
    if (t.startsWith("::icon(") || /^:::/.test(t)) continue;
    const indent = l.length - l.replace(/^[ \t]+/, "").length + (l.match(/^\t+/)?.[0].length ?? 0); // a tab counts as two columns
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    if (nodes.length > 0 && stack.length === 0) return { ok: false, error: `Line ${n}: a mind map has one root, and "${t.slice(0, 40)}" starts a second one. Indent it under the root.` };
    let text = t, shape: MindShape = "round";
    for (const [re, sh] of SHAPES) { const m = re.exec(t); if (m) { text = m[1]; shape = sh; break; } }
    text = clean(text.replace(/:::[\w-]+$/, ""));
    if (text === "") return { ok: false, error: `Line ${n}: the node has no words.` };
    const id = nodes.length;
    nodes.push({ id, text, depth: stack.length, parent: stack.length ? stack[stack.length - 1].id : null, shape: nodes.length === 0 && shape === "round" ? "circle" : shape });
    stack.push({ indent, id });
    if (nodes.length > MAX_MIND) return { ok: false, error: `The mind map has more than ${MAX_MIND} nodes. Split it into two.` };
  }
  if (nodes.length === 0) return { ok: false, error: "The mind map has no root." };
  return { ok: true, nodes };
}

export type PMind = MindNode & { x: number; y: number; w: number; h: number; lines: string[] };
export type MindLayout = { width: number; height: number; nodes: PMind[]; links: { from: number; to: number; path: string }[] };

const LINE_H = 18, WRAP = 20, GAP_X = 64, GAP_Y = 12, PAD = 20;
function wrap(s: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of s.split(/\s+/).filter(Boolean)) { if (cur && (cur + " " + w).length > WRAP) { out.push(cur); cur = w; } else cur = cur ? cur + " " + w : w; }
  out.push(cur);
  return out;
}

/** Places the nodes: a column for each level, a leaf below the one before it, a parent at the middle of its children. `charW` is the width of one character of the reading font. */
export function layoutMindmap(nodes: MindNode[], charW = 8): MindLayout {
  const kids: number[][] = nodes.map(() => []);
  nodes.forEach((n) => { if (n.parent !== null) kids[n.parent].push(n.id); });
  const lines = nodes.map((n) => wrap(n.text));
  const w = nodes.map((n, i) => Math.max(Math.round(Math.max(...lines[i].map((l) => l.length)) * charW + (n.shape === "circle" ? 36 : 28)), 56));
  const h = nodes.map((n, i) => Math.max(lines[i].length * LINE_H + (n.shape === "circle" ? 24 : 16), 34));
  const depth = Math.max(...nodes.map((n) => n.depth));
  const colW = Array.from({ length: depth + 1 }, (_, d) => Math.max(0, ...nodes.filter((n) => n.depth === d).map((n) => w[n.id])));
  const colX: number[] = [];
  colW.reduce((x, cw, d) => { colX[d] = x; return x + cw + GAP_X; }, PAD);
  const y = new Array<number>(nodes.length).fill(0);
  let cursor = PAD;
  const place = (id: number) => {
    if (kids[id].length === 0) { y[id] = cursor + h[id] / 2; cursor += h[id] + GAP_Y; return; }
    kids[id].forEach(place);
    y[id] = (y[kids[id][0]] + y[kids[id][kids[id].length - 1]]) / 2;
  };
  place(0);
  const out: PMind[] = nodes.map((n, i) => ({ ...n, x: colX[n.depth] + colW[n.depth] / 2, y: y[i], w: w[i], h: h[i], lines: lines[i] }));
  const links = nodes.filter((n) => n.parent !== null).map((n) => {
    const a = out[n.parent!], b = out[n.id];
    const x1 = a.x + a.w / 2, y1 = a.y, x2 = b.x - b.w / 2, y2 = b.y, mx = (x1 + x2) / 2;
    return { from: a.id, to: b.id, path: `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${mx.toFixed(1)} ${y1.toFixed(1)} ${mx.toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}` };
  });
  const right = Math.max(...out.map((n) => n.x + n.w / 2)), bottom = Math.max(...out.map((n) => n.y + n.h / 2));
  return { width: Math.ceil(right + PAD), height: Math.ceil(Math.max(bottom, cursor - GAP_Y) + PAD), nodes: out, links };
}

/** The mind map in plain words: the root, then each branch with what hangs off it. */
export function describeMindmap(nodes: MindNode[]): string {
  const top = nodes.filter((n) => n.parent === 0);
  return `Mind map of ${nodes.length} nodes around ${nodes[0].text}. Branches: ${top.map((b) => b.text).join(", ") || "none"}.`;
}
