// The live progress of a move or of "Find it again" for the window: the steps, their states and the counts of the step that counts. The listener is made when this file is first loaded, long
// before a move starts, so no step is missed; `beginMove` clears the states just before the command is called.
import { useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { apply, applyCount, idle, stepsFor, type Counts, type States, type Step } from "./movesteps";

type Snap = { steps: Step[]; states: States; counts: Counts };
let snap: Snap = { steps: stepsFor(true), states: idle(stepsFor(true)), counts: {} };
const subs = new Set<() => void>();
const set = (next: Snap) => { snap = next; subs.forEach((f) => f()); };

/** A move (`moved`: Kona moves the folder; `across`: to another drive, so it copies) or a Find it again (the owner moved it) is about to start. */
export function beginMove(moved: boolean, across = false) {
  const steps = stepsFor(moved, across);
  set({ steps, states: idle(steps), counts: {} });
}

void listen<{ step: string; state: string }>("move-progress", (e) => {
  const states = apply(snap.states, e.payload);
  const counts = applyCount(snap.counts, e.payload);
  if (states !== snap.states || counts !== snap.counts) set({ steps: snap.steps, states, counts });
}).catch(() => { /* a window without the event system (a test of the page alone) just shows no progress */ });

/** A move on the same drive can be over in a blink: keep the steps on the screen long enough to be read, so the dialog does not just flash. Waits only for what is left of `ms`. */
export const holdSteps = (since: number, ms = 800) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms - (Date.now() - since))));

export function useMoveProgress(): Snap {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => snap);
}
