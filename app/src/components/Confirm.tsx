// The confirmation dialog: one question, a plain explanation of what will happen, and two buttons. The safe button (Cancel) has the
// focus when it opens, Esc cancels, and Tab stays inside the dialog. Used before anything that changes the owner's files, branches or processes.
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "./ui";
import { useErrorToast } from "../lib/toast";

export function Confirm({ title, children, confirmLabel, cancelLabel = "Cancel", noConfirm = false, noActions = false, danger = false, busy = false, disabled = false, error, onConfirm, onCancel }: {
  title: string; children: ReactNode; confirmLabel: string; /** the safe button's word, and `noConfirm` leaves only that button (nothing to confirm) */ cancelLabel?: string; noConfirm?: boolean; /** no buttons at all, for a dialog that only shows work in progress (Esc and a click outside do nothing either) */ noActions?: boolean; danger?: boolean; busy?: boolean; disabled?: boolean; error?: string | null; onConfirm: () => void; onCancel: () => void;
}) {
  useErrorToast(error); // a failure is told in the toast at the bottom right, so it is seen without scrolling the dialog
  const box = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancel.current?.focus(); }, []);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); onCancel(); return; }
    if (e.key !== "Tab" || !box.current) return;
    const items = [...box.current.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])")];
    if (items.length === 0) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} onKeyDown={onKey}
        className="flex max-h-full w-full max-w-[520px] flex-col gap-4 px-card px-shadow p-3">
        <h2 className="m-0 shrink-0 text-[20px] leading-7 font-bold">{title}</h2>
        {/* long content scrolls here, so the title and the buttons are always on screen */}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto text-[15px] leading-6 text-text-secondary">{children}</div>
        {!noActions && <div className="flex shrink-0 justify-end gap-3 pt-1">
          <Button ref={cancel} variant="quiet" onClick={onCancel}>{cancelLabel}</Button>
          {!noConfirm && <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} disabled={disabled || busy}>{busy ? "Working…" : confirmLabel}</Button>}
        </div>}
      </div>
    </div>
  );
}
