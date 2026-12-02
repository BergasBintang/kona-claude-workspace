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
