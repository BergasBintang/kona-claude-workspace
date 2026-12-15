// Keeping a popup inside the window. A menu that opens next to a button can run past the edge of the window when the window is narrow or snapped
// to half the screen (a menu hung from a button on the left side went off the left edge). `shiftInto` says how far to move a box so all of it is on screen.

export type Box = { left: number; top: number; right: number; bottom: number };
export const MARGIN = 8;

/** One axis: how far to move [start, end] so it lies inside [0, size] with `margin` to spare. A box bigger than the room starts at the margin (its start is the part read first). */
function shift1(start: number, end: number, size: number, margin: number): number {
  if (end - start > size - 2 * margin) return margin - start;
  if (start < margin) return margin - start;
  if (end > size - margin) return size - margin - end;
  return 0;
}

/** How far to move `box` (in px, right and down are positive) so it lies inside a window of `view` size. */
export function shiftInto(box: Box, view: { w: number; h: number }, margin = MARGIN): { dx: number; dy: number } {
  return { dx: shift1(box.left, box.right, view.w, margin), dy: shift1(box.top, box.bottom, view.h, margin) };
}

/** Where to put a small floating button next to a selection of text: just below the last line, or above the first line when there is no room below,
 * and kept inside the area it floats over. `end` and `start` are the boxes of the last and first line; `area` is the visible part of the box the text scrolls in.
 * Returns null when no part of the selection is in view. */
export function floatAt(start: Box, end: Box, area: Box, size: { w: number; h: number }, gap = 6, margin = MARGIN): { left: number; top: number } | null {
  if (end.bottom < area.top || start.top > area.bottom) return null; // the whole selection has scrolled out of view
  const room = { below: area.bottom - end.bottom - gap - margin, above: start.top - area.top - gap - margin };
  let top: number;
  if (end.bottom >= area.top && end.bottom <= area.bottom && room.below >= size.h) top = end.bottom + gap;
  else if (start.top >= area.top && start.top <= area.bottom && room.above >= size.h) top = start.top - gap - size.h;
  else top = area.bottom - margin - size.h; // a selection longer than the view: the button waits at the bottom edge of what is visible
  const left = Math.min(Math.max(end.right - size.w / 2, area.left + margin), Math.max(area.left + margin, area.right - margin - size.w));
  return { left, top: Math.min(Math.max(top, area.top + margin), Math.max(area.top + margin, area.bottom - margin - size.h)) };
}
