// Gantt charts (```mermaid, first line `gantt`): tasks as bars on a time line, in sections. Drawn: the title, sections, each task with its start and end, its state (done, active, or planned),
// whether it is critical, and milestones. A task starts on a date, after another task (`after a1`), or where the one before it ends. Dates are written YYYY-MM-DD; a length is 3d, 2w or 5h.
// Skipped without a word: the axis format, weekends and holidays that are excluded, the today line and clicks. A task that depends on another is placed after it, with no arrow drawn.

export type Task = { id: string; name: string; section: number; start: number; end: number; done: boolean; active: boolean; crit: boolean; milestone: boolean };
export type Gantt = { title: string; sections: string[]; tasks: Task[] };
export const MAX_TASKS = 200;
const DAY = 86400000;

const dateRe = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A date as a count of days since 1970 (a fraction is part of a day), or null if it is not YYYY-MM-DD. */
export function dayOf(s: string): number | null {
  const m = dateRe.exec(s.trim());
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(t);
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? t / DAY : null;
}
export const dateText = (d: number) => new Date(Math.round(d * DAY)).toISOString().slice(0, 10);
const lengthOf = (s: string): number | null => {
  const m = /^(\d+(?:\.\d+)?)\s*([dwhms])$/i.exec(s.trim());
  if (!m) return null;
  const v = Number(m[1]);
  return { d: v, w: v * 7, h: v / 24, m: v / 1440, s: v / 86400 }[m[2].toLowerCase() as "d" | "w" | "h" | "m" | "s"];
};

export function parseGantt(src: string): { ok: true; gantt: Gantt } | { ok: false; error: string } {
  const lines = src.replace(/\r/g, "").split("\n").map((l, i) => ({ n: i + 1, t: l.trim() })).filter((l) => l.t !== "" && !l.t.startsWith("%%"));
  if (lines.length === 0 || lines[0].t !== "gantt") return { ok: false, error: `A Gantt chart starts with "gantt".` };
  let title = "";
  const sections: string[] = [];
  const tasks: Task[] = [];
  for (const { n, t } of lines.slice(1)) {
    const kw = /^(\w+)\s*(.*)$/.exec(t);
    if (kw) {
      const word = kw[1].toLowerCase(), rest = kw[2].trim();
      if (word === "title") { title = rest; continue; }
      if (word === "dateformat") { if (rest !== "YYYY-MM-DD") return { ok: false, error: `Line ${n}: Kona reads dates written YYYY-MM-DD, so the line should be "dateFormat YYYY-MM-DD". This one says "${rest.slice(0, 30)}".` }; continue; }
      if (["axisformat", "excludes", "includes", "todaymarker", "tickinterval", "weekday", "weekend", "acctitle", "accdescr", "click"].includes(word)) continue;
      if (word === "section") { sections.push(rest || "Section"); continue; }
    }
    // a task: `Name : tags, id, start, end`
    const colon = t.lastIndexOf(":");
    if (colon < 1) return { ok: false, error: `Line ${n}: "${t.slice(0, 50)}" is not a task. Write a task as: Name : id, start, length` };
    const name = t.slice(0, colon).trim();
    const parts = t.slice(colon + 1).split(",").map((x) => x.trim()).filter(Boolean);
    const tags = { done: false, active: false, crit: false, milestone: false };
    while (parts.length && parts[0].toLowerCase() in tags) { tags[parts.shift()!.toLowerCase() as keyof typeof tags] = true; }
    if (parts.length === 0) return { ok: false, error: `Line ${n}: the task "${name}" has no date or length.` };
    const last = parts[parts.length - 1];
    const prevEnd = tasks.length ? tasks[tasks.length - 1].end : null;
    const afterOf = (s: string): number | { error: string } => {
      const ids = s.replace(/^after\s+/i, "").split(/\s+/).filter(Boolean);
      let at = -Infinity;
      for (const id of ids) { const o = tasks.find((x) => x.id === id); if (!o) return { error: `Line ${n}: "after ${id}" names a task that comes later or does not exist.` }; at = Math.max(at, o.end); }
      return at;
    };
    let id = "", start: number | null = null;
    const before = parts.slice(0, -1);
    if (before.length) {
      const s = before[before.length - 1];
      if (/^after\s+/i.test(s)) { const a = afterOf(s); if (typeof a !== "number") return { ok: false, error: a.error }; start = a; before.pop(); }
      else if (dayOf(s) !== null) { start = dayOf(s)!; before.pop(); }
    }
    if (before.length > 1) return { ok: false, error: `Line ${n}: the task "${name}" has too many parts. It is: tags, id, start, end.` };
    if (before.length === 1) id = before[0];
    if (start === null) {
      if (/^after\s+/i.test(last)) { const a = afterOf(last); if (typeof a !== "number") return { ok: false, error: a.error }; start = a; }
      else if (prevEnd !== null) start = prevEnd;
      else if (dayOf(last) !== null) start = dayOf(last)!;
      else return { ok: false, error: `Line ${n}: the first task, "${name}", needs a start date (YYYY-MM-DD).` };
    }
    let end: number;
    if (/^after\s+/i.test(last)) end = start; // "after a1" alone: a milestone right after it
    else if (dayOf(last) !== null) end = dayOf(last)!;
    else { const len = lengthOf(last); if (len === null) return { ok: false, error: `Line ${n}: "${last}" is not a date (YYYY-MM-DD) or a length like 3d, 2w or 5h.` }; end = start + len; }
    if (end < start) return { ok: false, error: `Line ${n}: the task "${name}" ends (${dateText(end)}) before it starts (${dateText(start)}).` };
    if (tags.milestone) end = start;
    if (id && tasks.some((x) => x.id === id)) return { ok: false, error: `Line ${n}: two tasks are called "${id}".` };
    tasks.push({ id: id || `task${tasks.length + 1}`, name, section: Math.max(0, sections.length - 1), start, end, ...tags });
    if (tasks.length > MAX_TASKS) return { ok: false, error: `The chart has more than ${MAX_TASKS} tasks. Split it into two.` };
  }
  if (tasks.length === 0) return { ok: false, error: "The Gantt chart has no tasks." };
  if (sections.length === 0) sections.push("");
  return { ok: true, gantt: { title, sections, tasks } };
}

export type GRow = { kind: "section"; y: number; h: number; name: string } | { kind: "task"; y: number; h: number; task: Task; x: number; w: number; label: string[] };
export type GanttLayout = { width: number; height: number; labelW: number; axisH: number; title: string; rows: GRow[]; ticks: { x: number; label: string }[]; start: number; end: number };

const ROW_H = 30, SEC_H = 28, AXIS_H = 34, TITLE_H = 34, PAD = 16;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Places the rows and the bars. `charW` is the width of one character of the reading font. */
export function layoutGantt(g: Gantt, charW = 8): GanttLayout {
  const t0 = Math.min(...g.tasks.map((t) => t.start)), t1 = Math.max(...g.tasks.map((t) => t.end), t0 + 1);
  const span = t1 - t0;
  const labelW = Math.min(240, Math.max(110, Math.max(...g.tasks.map((t) => t.name.length)) * charW * 0.95 + 20));
  const px = Math.min(48, Math.max(5, 760 / span)); // pixels in a day: a short project is wide, a long one is squeezed, but never less than 5
  const chartW = Math.max(300, Math.ceil(span * px));
  const x = (d: number) => labelW + PAD + (d - t0) * px;
  // ticks: every day for a short chart, every week, every month or every quarter as it gets longer
  const ticks: { x: number; label: string }[] = [];
  const d0 = new Date(Math.round(t0 * DAY));
  if (span <= 21) { for (let d = Math.floor(t0); d <= t1; d++) ticks.push({ x: x(d), label: `${MONTHS[new Date(d * DAY).getUTCMonth()]} ${new Date(d * DAY).getUTCDate()}` }); }
  else if (span <= 120) { for (let d = Math.floor(t0); d <= t1; d += 7) ticks.push({ x: x(d), label: `${MONTHS[new Date(d * DAY).getUTCMonth()]} ${new Date(d * DAY).getUTCDate()}` }); }
  else {
    const every = span <= 500 ? 1 : 3;
    let y = d0.getUTCFullYear(), m = d0.getUTCMonth();
    for (;;) { const d = Date.UTC(y, m, 1) / DAY; if (d > t1) break; if (d >= t0 - 0.001 && (m % every === 0)) ticks.push({ x: x(d), label: m === 0 || ticks.length === 0 ? `${MONTHS[m]} ${y}` : MONTHS[m] }); m++; if (m > 11) { m = 0; y++; } }
  }
  const rows: GRow[] = [];
  let yy = (g.title ? TITLE_H : 0) + AXIS_H;
  g.sections.forEach((name, si) => {
    const inside = g.tasks.filter((t) => t.section === si);
    if (!inside.length) return;
    if (name) { rows.push({ kind: "section", y: yy, h: SEC_H, name }); yy += SEC_H; }
    for (const t of inside) {
      const w = t.milestone || t.end === t.start ? 0 : Math.max(4, (t.end - t.start) * px);
      rows.push({ kind: "task", y: yy, h: ROW_H, task: t, x: x(t.start), w, label: [t.name] });
      yy += ROW_H;
    }
  });
  return { width: Math.ceil(labelW + PAD * 2 + chartW + 48), height: yy + PAD + 26, labelW, axisH: AXIS_H, title: g.title, rows, ticks, start: t0, end: t1 };
}

/** The chart in plain words: its tasks with their dates and state. */
export function describeGantt(g: Gantt): string {
  const state = (t: Task) => (t.milestone ? "milestone" : t.done ? "done" : t.active ? "active" : "planned") + (t.crit ? ", critical" : "");
  return `Gantt chart${g.title ? ` "${g.title}"` : ""} of ${g.tasks.length} tasks. ${g.tasks.slice(0, 12).map((t) => `${t.name}, ${dateText(t.start)}${t.end > t.start ? ` to ${dateText(t.end)}` : ""} (${state(t)})`).join(". ")}${g.tasks.length > 12 ? `. And ${g.tasks.length - 12} more.` : ""}`;
}
