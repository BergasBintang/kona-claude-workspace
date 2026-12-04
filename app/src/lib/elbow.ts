// Lines with straight stretches and rounded corners, for the Journey map and the Board's Flow page. Pure, so a test can check it.
export type Pt = [number, number];
const NEAR = 36; // how far before the box a skipping line comes down
export const CORNER = 10; // how round a corner is (the most; a short stretch gets a smaller one)

/** The `d` of an SVG path through `pts` with every corner rounded. */
export function rounded(pts: Pt[], r: number = CORNER): string {
  const f = (v: number) => Math.round(v * 100) / 100;
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const la = Math.hypot(a[0] - b[0], a[1] - b[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const k = Math.min(r, la / 2, lc / 2);
    if (k < 0.5) { d += ` L${f(b[0])} ${f(b[1])}`; continue; }
    d += ` L${f(b[0] + ((a[0] - b[0]) / la) * k)} ${f(b[1] + ((a[1] - b[1]) / la) * k)} Q${f(b[0])} ${f(b[1])} ${f(b[0] + ((c[0] - b[0]) / lc) * k)} ${f(b[1] + ((c[1] - b[1]) / lc) * k)}`;
  }
  const e = pts[pts.length - 1];
  return `${d} L${f(e[0])} ${f(e[1])}`;
}

/**
 * The corners of a line that goes right, from a box's right edge (sx, sy) to the left edge of the next (tx, ty): out flat, down or up along a vertical stretch, then flat into the box.
 * The vertical stretch stands near the middle of the gap, moved a little by the row the line starts in: the lines of one box share it, and boxes in other rows keep their own.
 * `column` is the width of one box. A line longer than that skips over columns of boxes: its vertical stretch then stands in the free gap just before the box it points to, so it never
 * cuts down through a box on the way.
 */
export function forwardPoints(sx: number, sy: number, tx: number, ty: number, column?: number): Pt[] {
  if (Math.abs(sy - ty) < 1) return [[sx, sy], [tx, ty]];
  const gap = tx - sx;
  const nudge = (Math.round(sy / 20) % 7 - 3) * 4;
  const from = column !== undefined && gap > column ? gap - NEAR : gap / 2; // how far from the start the vertical stretch stands, before the nudge
  const trunk = sx + Math.max(Math.min(from + nudge, gap - 10), 10);
  return [[sx, sy], [trunk, sy], [trunk, ty], [tx, ty]];
}

/** A line that goes back: out of the bottom of one box, along below both, and up into the bottom of the other. `low` is how far below the boxes the line runs. */
export function loopPoints(x1: number, y1: number, x2: number, y2: number, low: number): Pt[] {
  const bottom = Math.max(y1, y2) + low;
  return [[x1, y1], [x1, bottom], [x2, bottom], [x2, y2]];
}

export type Rect = { x: number; y: number; w: number; h: number };
export type Boxed = Rect & { id: string };

/** Does any stretch of the line pass through (or come within `margin` of) one of the boxes? The lines are made of flat and upright stretches only. */
export function hitsBox(p: Pt[], boxes: Rect[], margin = 4): boolean {
  for (let i = 1; i < p.length; i++) {
    const x0 = Math.min(p[i - 1][0], p[i][0]), x1 = Math.max(p[i - 1][0], p[i][0]), y0 = Math.min(p[i - 1][1], p[i][1]), y1 = Math.max(p[i - 1][1], p[i][1]);
    if (boxes.some((b) => x1 > b.x - margin && x0 < b.x + b.w + margin && y1 > b.y - margin && y0 < b.y + b.h + margin)) return true;
  }
  return false;
}

/** The side of the start box a line leaves from. A line comes into its target on the left, at one fixed place, always. */
export type Side = "right" | "top" | "bottom";
export type Routed = { side: Side; pts: Pt[] };
const END = 3; // a line stops this far before the box it points at, so its arrowhead is not under the box's border

/**
 * The lines of a picture of boxes (a Journey, the Board's Flow): where each leaves, how it goes, and where it comes in.
 * - A line comes into its box on the LEFT, in the middle, and nowhere else. Lines into one box meet there.
 * - A line leaves from the RIGHT when its target is in the next column, or in the same row with nothing in between. A line that skips columns leaves from the TOP when the target is higher
 *   (or in the same row, going over), and from the BOTTOM when the target is lower. A line that goes back also leaves from the bottom and comes in from the left, the long way round.
 * - Several lines leaving by one side start at their own places along it (20% to 80% of the side), ordered so that they do not cross, and the ones that run in the free strip between rows
 *   keep a few pixels apart there. The strips between rows hold no boxes (the rows of a column line up with the rows of every other column), so a line there never touches a box.
 * `column` is the width of one box. `loop` forces a line to be a line that goes back (a Journey step that leads to a step before it).
 */
export function routeLines(lines: { key: string; from: Boxed; to: Boxed; loop?: boolean }[], boxes: Boxed[], column: number): Map<string, Routed> {
  const mid = (b: Rect) => b.y + b.h / 2;
  type L = { key: string; from: Boxed; to: Boxed; loop: boolean; side: Side; ty: number };
  const all: L[] = lines.map((l) => {
    const loop = l.loop === true || l.to.x - (l.from.x + l.from.w) <= 12;
    const ty = mid(l.to), gap = l.to.x - (l.from.x + l.from.w);
    let side: Side = "bottom";
    if (!loop) {
      if (gap <= column) side = "right";
      else if (Math.abs(ty - mid(l.from)) < 1 && !hitsBox([[l.from.x + l.from.w, mid(l.from)], [l.to.x - END, ty]], boxes.filter((o) => o.id !== l.from.id && o.id !== l.to.id))) side = "right";
      else side = ty < mid(l.from) ? "top" : ty > mid(l.from) ? "bottom" : "top";
    }
    return { ...l, loop, side, ty };
  });
  const out = new Map<string, Routed>();
  const groups = new Map<string, L[]>();
  for (const l of all) { const k = l.from.id + "|" + l.side; (groups.get(k) ?? groups.set(k, []).get(k)!).push(l); }
  // where each line comes into its target: all at the same height, a few pixels apart in the gap before it so the upright stretches do not lie on one another
  const into = new Map<string, number>();
  const byTarget = new Map<string, L[]>();
  for (const l of all) (byTarget.get(l.to.id) ?? byTarget.set(l.to.id, []).get(l.to.id)!).push(l);
  for (const list of byTarget.values()) list.sort((a, b) => a.from.y - b.from.y || a.from.x - b.from.x || (a.key < b.key ? -1 : 1)).forEach((l, i) => into.set(l.key, i));

  for (const list of groups.values()) {
    const { from, side } = list[0];
    const n = list.length;
    if (side === "right") {
      list.sort((a, b) => a.ty - b.ty || (a.key < b.key ? -1 : 1));
      list.forEach((l, i) => {
        const sx = from.x + from.w, sy = n > 1 ? from.y + from.h * (0.2 + (0.6 * i) / (n - 1)) : mid(from), tx = l.to.x - END, gap = tx - sx;
        if (Math.abs(sy - l.ty) < 1) { out.set(l.key, { side, pts: [[sx, sy], [tx, l.ty]] }); return; }
        const trunk = sx + Math.max(10, Math.min(gap - 10, gap / 2 + (i - (n - 1) / 2) * 6));
        out.set(l.key, { side, pts: [[sx, sy], [trunk, sy], [trunk, l.ty], [tx, l.ty]] });
      });
      continue;
    }
    // along the top or the bottom: a line to the far right leaves furthest left (and one that goes back to the far left leaves furthest right), so none crosses another
    const key = (l: L) => (l.to.x > from.x ? -l.to.x : 1e6 - l.to.x);
    list.sort((a, b) => key(a) - key(b) || (a.key < b.key ? -1 : 1));
    const byNear = [...list].sort((a, b) => Math.abs(a.to.x - from.x) - Math.abs(b.to.x - from.x) || (a.key < b.key ? -1 : 1));
    const step = n > 1 ? Math.min(3, 7 / (n - 1)) : 0;
    list.forEach((l, i) => {
      const px = n > 1 ? from.x + from.w * (0.2 + (0.6 * i) / (n - 1)) : from.x + from.w / 2;
      const off = 5 + byNear.indexOf(l) * step;
      const edge = side === "top" ? from.y : from.y + from.h, cy = side === "top" ? from.y - off : from.y + from.h + off;
      const tx = l.to.x - END, x2 = tx - 12 - ((into.get(l.key) ?? 0) % 4) * 4;
      out.set(l.key, { side, pts: [[px, edge], [px, cy], [x2, cy], [x2, l.ty], [tx, l.ty]] });
    });
  }
  return out;
}
