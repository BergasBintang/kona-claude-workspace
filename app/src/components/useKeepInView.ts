// A popup that hangs from a button (a menu, a list of buttons) stays inside the window, also in a narrow or snapped one.
// Put the returned ref on the popup. After it opens (and when the window is resized) it measures itself and moves, shrinks or flips as little as needed.
// `flip`: a popup that opens upward (`bottom-full`) opens downward instead when the top of the window cuts it off and there is room below.
import { useLayoutEffect, useRef, type RefObject } from "react";
import { MARGIN, shiftInto } from "../lib/fit";

export function useKeepInView<T extends HTMLElement = HTMLDivElement>(open: boolean, opts: { flip?: boolean } = {}, given?: RefObject<T | null>) {
  const own = useRef<T>(null);
  const ref = given ?? own; // a popup that already has a ref of its own passes it in
  const flip = !!opts.flip;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const place = () => {
      el.style.translate = "";
      el.style.maxWidth = "";
      el.style.maxHeight = "";
      el.style.overflowY = "";
      const view = { w: document.documentElement.clientWidth, h: document.documentElement.clientHeight };
      let r = el.getBoundingClientRect();
      if (flip && r.top < MARGIN && !el.dataset.flipped) {
        const anchor = el.offsetParent?.getBoundingClientRect();
        if (anchor && anchor.bottom + 8 + r.height + MARGIN <= view.h) { // room below the button: open downward
          el.style.bottom = "auto"; el.style.top = "100%"; el.style.marginBottom = "0"; el.style.marginTop = "8px";
          el.dataset.flipped = "1";
          r = el.getBoundingClientRect();
        }
      }
      if (r.width > view.w - 2 * MARGIN) { el.style.maxWidth = `${view.w - 2 * MARGIN}px`; r = el.getBoundingClientRect(); }
      if (r.height > view.h - 2 * MARGIN) { el.style.maxHeight = `${view.h - 2 * MARGIN}px`; el.style.overflowY = "auto"; r = el.getBoundingClientRect(); }
      const { dx, dy } = shiftInto(r, view);
      if (dx || dy) el.style.translate = `${dx}px ${dy}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, flip]);
  return ref;
}
