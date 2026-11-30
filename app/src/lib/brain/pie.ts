// A Mermaid pie chart (```mermaid, first line `pie`) is turned into a ```chart block of the same numbers, so the reader draws it with the chart code it already has (the same colours,
// labels with their share, the table under it). The text stays the truth: "Show the source" shows the pie as it was written.
//   pie showData title Where the time goes
//       "Build" : 40
//       "Review" : 25
import { diagramKind } from "./graph.ts";


/** The chart block that draws this pie, or why it cannot. */
export function pieToChart(src: string): { ok: true; chart: string; title: string; slices: number } | { ok: false; error: string } {
  const lines = src.replace(/\r/g, "").split("\n").map((l, i) => ({ n: i + 1, t: l.trim() })).filter((l) => l.t !== "" && !l.t.startsWith("%%"));
  if (lines.length === 0 || diagramKind(src) !== "pie") return { ok: false, error: `A pie chart starts with "pie".` };
  const head = /^pie(?:\s+showData)?(?:\s+title\s+(.*))?$/i.exec(lines[0].t);
  if (!head) return { ok: false, error: `The first line of a pie chart is "pie", then "showData" if wanted, then "title" and the title. This one is "${lines[0].t.slice(0, 50)}".` };
  let title = (head[1] ?? "").trim();
  const rows: [string, number][] = [];
  for (const { n, t } of lines.slice(1)) {
    const ti = /^title\s+(.*)$/i.exec(t);
    if (ti) { title = ti[1].trim(); continue; }
    if (/^(accTitle|accDescr)\b/.test(t)) continue;
    const m = /^"([^"]*)"\s*:\s*(-?\d+(?:\.\d+)?)$/.exec(t);
    if (!m) return { ok: false, error: `Line ${n}: "${t.slice(0, 50)}" is not a slice. Write each slice as: "Name" : number` };
    rows.push([m[1].trim(), Number(m[2])]);
  }
  if (rows.length === 0) return { ok: false, error: "The pie chart has no slices." };
  if (rows.some(([, v]) => v < 0)) return { ok: false, error: "A pie chart cannot show a negative number." };
  if (rows.every(([, v]) => v === 0)) return { ok: false, error: "Every slice of the pie chart is 0, so there is nothing to draw." };
  const cell = (s: string) => s.replace(/\|/g, "/");
  const chart = ["type: pie", ...(title ? [`title: ${title.replace(/\n/g, " ")}`] : []), "| Part | Value |", "|---|---|", ...rows.map(([k, v]) => `| ${cell(k)} | ${v} |`)].join("\n");
  return { ok: true, chart, title, slices: rows.length };
}
