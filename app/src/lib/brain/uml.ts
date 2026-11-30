// Class diagrams (```mermaid, first line `classDiagram`) and entity diagrams (`erDiagram`), read into the same boxes and arrows as a flowchart (graph.ts), so they are laid out, zoomed and
// pointed at the same way. A class or an entity is a box with rows: the name, then its fields and its methods (or its attributes). An arrow's two ends have a look of their own (an inheritance
// triangle, a diamond, a crow's foot). Drawn: classes with members, notes like <<interface>>, the arrows between classes with their words and counts; entities with attributes and keys, and
// the relationships between them. Skipped without a word: colours and styles, click handlers, notes on the diagram, namespaces (their classes are drawn without the frame).
import { MAX_EDGES, MAX_NODES, type Dir, type End, type GEdge, type GNode, type Graph, type Rec } from "./graph.ts";

type Result = { ok: true; graph: Graph } | { ok: false; error: string };

const lines = (src: string) => src.replace(/\r/g, "").split("\n").map((l, i) => ({ n: i + 1, t: l.trim() })).filter((l) => l.t !== "" && !l.t.startsWith("%%"));
const unquote = (s: string) => s.trim().replace(/^"(.*)"$/, "$1");
/** `List~T~` is written `List<T>`. */
const generic = (s: string) => s.replace(/~([^~]*)~/g, "<$1>");

// ---- class diagrams ----

const NAME = String.raw`[\p{L}\p{N}_.]+(?:~[^~]*~)?`;
// the arrows: how the two ends look, and whether the line is dotted
const CLASS_OPS: [string, End, End, boolean][] = [
  ["<|--", "triangle", "none", false], ["--|>", "none", "triangle", false], ["<|..", "triangle", "none", true], ["..|>", "none", "triangle", true],
  ["*--", "diamond", "none", false], ["--*", "none", "diamond", false], ["o--", "diamondOpen", "none", false], ["--o", "none", "diamondOpen", false],
  ["<--", "arrow", "none", false], ["-->", "none", "arrow", false], ["<..", "arrow", "none", true], ["..>", "none", "arrow", true],
  ["--", "none", "none", false], ["..", "none", "none", true],
];
const OP_RE = CLASS_OPS.map((o) => o[0]).sort((a, b) => b.length - a.length).map((o) => o.replace(/[|*.]/g, (c) => `\\${c}`)).join("|");
const RELATION = new RegExp(String.raw`^(${NAME})\s*(?:"([^"]*)")?\s*(${OP_RE})\s*(?:"([^"]*)")?\s*(${NAME})\s*(?::\s*(.*))?$`, "u");

/** A class diagram as boxes with rows and arrows with decorated ends. */
export function parseClass(src: string): Result {
  const all = lines(src);
  if (all.length === 0 || !/^classDiagram(-v2)?$/.test(all[0].t)) return { ok: false, error: `A class diagram starts with "classDiagram".` };
  let dir: Dir = "TB";
  const nodes = new Map<string, GNode>(), edges: GEdge[] = [];
  const idOf = (name: string) => name.replace(/~.*$/, "");
  const need = (name: string): GNode => {
    const id = idOf(name);
    let n = nodes.get(id);
    if (!n) { n = { id, label: generic(name), shape: "record", record: { title: generic(name), sections: [[], []] } }; nodes.set(id, n); }
    else if (name.includes("~") && !n.label.includes("<")) { n.label = generic(name); n.record!.title = generic(name); }
    return n;
  };
  const member = (cls: GNode, text: string) => {
    const note = /^<<(.+)>>$/.exec(text);
    if (note) { cls.record!.note = `<<${note[1].trim()}>>`; return; }
    const shown = generic(text);
    cls.record!.sections[/\(/.test(text) ? 1 : 0].push(shown);
  };
  let open: GNode | null = null;
  for (const { n, t } of all.slice(1)) {
    if (open) { if (t === "}") open = null; else member(open, t); continue; }
    const d = /^direction\s+(TB|TD|BT|RL|LR)$/i.exec(t);
    if (d) { dir = d[1].toUpperCase().replace("TD", "TB") as Dir; continue; }
    if (/^(title|style|classDef|cssClass|click|link|callback|accTitle|accDescr)\b/.test(t)) continue;
    if (/^note\b/i.test(t)) continue;
    if (/^namespace\b/.test(t)) { continue; } // its classes follow, and are drawn like any other
    if (t === "}") continue;
    const cls = new RegExp(String.raw`^class\s+(${NAME})(?:\s*\["([^"]*)"\])?\s*(\{)?\s*$`, "u").exec(t);
    if (cls) { const c = need(cls[1]); if (cls[2]) { c.label = cls[2]; c.record!.title = cls[2]; } if (cls[3]) open = c; continue; }
    const annot = new RegExp(String.raw`^<<([^>]+)>>\s+(${NAME})$`, "u").exec(t);
    if (annot) { need(annot[2]).record!.note = `<<${annot[1].trim()}>>`; continue; }
    const rel = RELATION.exec(t);
    if (rel) {
      const op = CLASS_OPS.find((o) => o[0] === rel[3])!;
      const a = need(rel[1]), b = need(rel[5]);
      edges.push({ from: a.id, to: b.id, label: (rel[6] ?? "").trim(), line: op[3] ? "dotted" : "solid", arrow: "none", ends: [op[1], op[2]], startText: rel[2] || undefined, endText: rel[4] || undefined });
      continue;
    }
    const mem = new RegExp(String.raw`^(${NAME})\s*:\s*(.+)$`, "u").exec(t);
    if (mem) { member(need(mem[1]), mem[2].trim()); continue; }
    return { ok: false, error: `Line ${n}: "${t.slice(0, 50)}" is not a class, a member or an arrow between classes.` };
  }
  if (open) return { ok: false, error: `The class ${open.label} is opened with "{" and never closed with "}".` };
  if (nodes.size === 0) return { ok: false, error: "The diagram has no classes." };
  if (nodes.size > MAX_NODES) return { ok: false, error: `The diagram has ${nodes.size} classes. Kona draws up to ${MAX_NODES}; split it into two diagrams.` };
  if (edges.length > MAX_EDGES) return { ok: false, error: `The diagram has ${edges.length} arrows. Kona draws up to ${MAX_EDGES}; split it into two diagrams.` };
  for (const nd of nodes.values()) nd.record!.sections = nd.record!.sections.filter((s) => s.length > 0);
  return { ok: true, graph: { dir, nodes: [...nodes.values()], edges, groups: [] } };
}

// ---- entity diagrams ----

const LEFT: Record<string, End> = { "||": "one", "|o": "zeroOne", "}o": "zeroMany", "}|": "many" };
const RIGHT: Record<string, End> = { "||": "one", "o|": "zeroOne", "o{": "zeroMany", "|{": "many" };
const ENTITY = String.raw`"[^"]+"|[\p{L}\p{N}_-]+`;
const ER_REL = new RegExp(String.raw`^(${ENTITY})\s+(\|o|\|\||\}o|\}\|)(--|\.\.)(o\||\|\||o\{|\|\{)\s+(${ENTITY})\s*(?::\s*(.*))?$`, "u");

/** An entity diagram as boxes with rows and arrows with crow's feet. */
export function parseEr(src: string): Result {
  const all = lines(src);
  if (all.length === 0 || all[0].t !== "erDiagram") return { ok: false, error: `An entity diagram starts with "erDiagram".` };
  const nodes = new Map<string, GNode>(), edges: GEdge[] = [];
  const need = (raw: string): GNode => {
    const name = unquote(raw);
    let n = nodes.get(name);
    if (!n) { n = { id: name, label: name, shape: "record", record: { title: name, sections: [] } }; nodes.set(name, n); }
    return n;
  };
  let open: GNode | null = null;
  for (const { n, t } of all.slice(1)) {
    if (open) {
      if (t === "}") { open = null; continue; }
      // `type name PK, FK "a comment"`: the comment is dropped, the keys are kept
      const m = /^(\S+)\s+(\S+)((?:\s+(?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*)*)(?:\s+"[^"]*")?$/.exec(t);
      if (!m) return { ok: false, error: `Line ${n}: "${t.slice(0, 50)}" is not an attribute. Write it as: type name, with PK, FK or UK after it if it is a key.` };
      const keys = m[3].trim().replace(/\s*,\s*/g, ",").replace(/\s+/g, ",");
      (open.record!.sections[0] ??= []).push(`${m[1]} ${m[2]}${keys ? `  ${keys}` : ""}`);
      continue;
    }
    if (/^(title|direction|style|classDef|class|accTitle|accDescr)\b/.test(t)) continue;
    const block = new RegExp(String.raw`^(${ENTITY})(?:\s*\["([^"]*)"\])?\s*\{\s*(\})?$`, "u").exec(t);
    if (block) { const e = need(block[1]); if (block[2]) { e.label = block[2]; e.record!.title = block[2]; } if (!block[3]) open = e; continue; }
    const rel = ER_REL.exec(t);
    if (rel) {
      const a = need(rel[1]), b = need(rel[5]);
      edges.push({ from: a.id, to: b.id, label: unquote(rel[6] ?? "").trim(), line: rel[3] === ".." ? "dotted" : "solid", arrow: "none", ends: [LEFT[rel[2]], RIGHT[rel[4]]] });
      continue;
    }
    const alone = new RegExp(String.raw`^(${ENTITY})$`, "u").exec(t);
    if (alone) { need(alone[1]); continue; }
    return { ok: false, error: `Line ${n}: "${t.slice(0, 50)}" is not an entity or a relationship. A relationship reads like: CUSTOMER ||--o{ ORDER : places` };
  }
  if (open) return { ok: false, error: `The entity ${open.label} is opened with "{" and never closed with "}".` };
  if (nodes.size === 0) return { ok: false, error: "The diagram has no entities." };
  if (nodes.size > MAX_NODES) return { ok: false, error: `The diagram has ${nodes.size} entities. Kona draws up to ${MAX_NODES}; split it into two diagrams.` };
  if (edges.length > MAX_EDGES) return { ok: false, error: `The diagram has ${edges.length} relationships. Kona draws up to ${MAX_EDGES}; split it into two diagrams.` };
  return { ok: true, graph: { dir: "LR", nodes: [...nodes.values()], edges, groups: [] } };
}

/** What a box holds, in plain words, for its details and for a screen reader. */
export function describeRecord(r: Rec): string {
  return `${r.title}${r.note ? ` ${r.note}` : ""}${r.sections.flat().length ? `: ${r.sections.flat().join("; ")}` : ""}`;
}
