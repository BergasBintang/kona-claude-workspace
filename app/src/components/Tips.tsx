// The hint that appears when the pointer rests on something with a `title` (the plan chips, the icon buttons, a cut-off name). It replaces the system's grey tooltip with a small paper label.
// It works on every `title` in the page: while the pointer is on an element its `title` is taken off (so the system shows nothing) and put back when the pointer leaves.
import { useEffect, useState } from "react";

type Tip = { text: string; x: number; y: number; above: boolean; max: number };
const DELAY = 350, MAX_W_WIDE = 320;

export function Tips() {
  const [tip, setTip] = useState<Tip | null>(null);
  useEffect(() => {
    let el: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(timer);
      if (el) {
        const text = el.dataset.konaTip;
        delete el.dataset.konaTip;
        if (text !== undefined && !el.hasAttribute("title")) el.setAttribute("title", text);
        el = null;
      }
      setTip(null);
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const t = e.target instanceof Element ? e.target.closest<HTMLElement>("[title]") : null;
      if (!t || t === el) return;
      stop();
      const text = t.getAttribute("title")?.trim();
      if (!text) return;
      el = t;
      t.dataset.konaTip = text;
      t.removeAttribute("title");
      timer = setTimeout(() => {
        const r = t.getBoundingClientRect();
        const above = r.bottom + 56 > window.innerHeight;
        const max = Math.min(MAX_W_WIDE, window.innerWidth - 16); // never wider than the window
        setTip({ text, above, max, x: Math.min(Math.max(r.left + r.width / 2, max / 2 + 8), window.innerWidth - max / 2 - 8), y: above ? r.top - 6 : r.bottom + 6 });
      }, DELAY);
    };
    const out = (e: PointerEvent) => { if (el && !(e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) stop(); };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerout", out);
    document.addEventListener("pointerdown", stop, true);
    window.addEventListener("scroll", stop, true);
    window.addEventListener("blur", stop);
    return () => {
      stop();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("pointerdown", stop, true);
      window.removeEventListener("scroll", stop, true);
      window.removeEventListener("blur", stop);
    };
  }, []);
  if (!tip) return null;
  return (
    <div role="tooltip" className="px-shadow pointer-events-none fixed z-[70] w-max border-2 border-line-strong bg-surface-2 px-2 py-1 text-[13px] leading-5 break-words text-text"
      style={{ left: tip.x, top: tip.y, maxWidth: tip.max, transform: `translate(-50%, ${tip.above ? "-100%" : "0"})` }}>
      {tip.text}
    </div>
  );
}
