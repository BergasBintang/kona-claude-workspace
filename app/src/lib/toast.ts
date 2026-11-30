// The toast at the bottom right (decision 113): where a notice, and above all a failure, is told. A failed action never shows its error at the bottom of a dialog or a long page, where it has to be
// scrolled to: it shows here, above every dialog, and goes away by itself or with the x. Any part of the program calls `toastFail("...")` or `toastOk("...")`; `Toasts` (components/Toasts.tsx) draws them.
// Errors that ARE the content of a page (a list that cannot be read, a chart that cannot be drawn, a status such as "Signed out") stay where they are: a toast that goes away would leave an empty page.
import { useEffect } from "react";

export type Toast = { id: number; text: string; bad: boolean };

const EVENT = "kona-toast";
let counter = 0;

const send = (text: string, bad: boolean) => { if (text.trim()) window.dispatchEvent(new CustomEvent<Toast>(EVENT, { detail: { id: ++counter, text: text.trim(), bad } })); };
export const toastFail = (text: string) => send(text, true);
export const toastOk = (text: string) => send(text, false);
export const onToast = (fn: (t: Toast) => void) => { const h = (e: Event) => fn((e as CustomEvent<Toast>).detail); window.addEventListener(EVENT, h); return () => window.removeEventListener(EVENT, h); };

/** How long a toast stays: a failure a little longer, because it has to be read and may be acted on */
export const toastMs = (t: Pick<Toast, "bad">) => (t.bad ? 15000 : 9000);
export const MAX_TOASTS = 4;

/** The toasts after a new one arrives: the same words are not shown twice (the one on screen is kept and its time starts again), and only the newest few stay. */
export function addToast(list: Toast[], t: Toast): Toast[] {
  const same = list.find((x) => x.text === t.text && x.bad === t.bad);
  const rest = same ? list.filter((x) => x !== same) : list;
  return [...rest, same ? { ...t } : t].slice(-MAX_TOASTS);
}

/** A part that keeps its error in a variable shows it as a toast: when the error changes to some words, they are told here. Clearing it (null) does nothing. */
export function useErrorToast(error: string | null | undefined) {
  useEffect(() => { if (error) toastFail(error); }, [error]);
}
