// The toasts (lib/toast.ts): a stack at the bottom right, above every dialog (z-60; dialogs are z-50). Each goes away by itself, or with its x.
import { useEffect, useRef, useState } from "react";
import { addToast, onToast, toastMs, type Toast } from "../lib/toast";
import { Glyph } from "./ui";
import { IconButton } from "./Icon";

export function Toasts() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => onToast((t) => setList((l) => addToast(l, t))), []);
  // each toast has its own clock, which starts when it first appears and is not touched when another one comes or goes (the same words arriving again are a new toast with a new clock)
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const ids = new Set(list.map((t) => t.id));
    list.forEach((t) => { if (!timers.current.has(t.id)) timers.current.set(t.id, setTimeout(() => setList((l) => l.filter((x) => x.id !== t.id)), toastMs(t))); });
    timers.current.forEach((h, id) => { if (!ids.has(id)) { clearTimeout(h); timers.current.delete(id); } });
  }, [list]);
  useEffect(() => { const t = timers.current; return () => t.forEach(clearTimeout); }, []);
  if (list.length === 0) return null;
  return (
    <div className="pointer-events-none fixed right-6 bottom-6 z-[60] flex w-[440px] max-w-[calc(100vw-48px)] flex-col items-end gap-2">
      {list.map((t) => (
        <div key={t.id} role={t.bad ? "alert" : "status"} className="px-card px-shadow pointer-events-auto flex w-full items-start gap-3 p-2">
          <Glyph state={t.bad ? "left" : "done"} size={20} />
          <span className={`min-w-0 flex-1 text-[14px] leading-5 ${t.bad ? "text-text" : "text-text-secondary"}`}>{t.text}</span>
          <IconButton icon="close" label="Close" onClick={() => setList((l) => l.filter((x) => x.id !== t.id))} />
        </div>
      ))}
    </div>
  );
}
