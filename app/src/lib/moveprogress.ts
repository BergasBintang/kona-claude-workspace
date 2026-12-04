// The live progress of a move or of "Find it again" for the window: the steps and their states. The listener is made when this file is first loaded, long before a move starts, so no step
// is missed; `beginMove` clears the states just before the command is called.
import { useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { apply, idle, stepsFor, type States, type Step } from "./movesteps";

type Snap = { steps: Step[]; states: States };
let snap: Snap = { steps: stepsFor(true), states: idle(stepsFor(true)) };
const subs = new Set<() => void>();
const set = (next: Snap) => { snap = next; subs.forEach((f) => f()); };

/** A move (`moved`: Kona moves the folder) or a Find it again (the owner moved it) is about to start. */
export function beginMove(moved: boolean) {
  const steps = stepsFor(moved);
  set({ steps, states: idle(steps) });
}

void listen<{ step: string; state: string }>("move-progress", (e) => {
  const states = apply(snap.states, e.payload);
  if (states !== snap.states) set({ steps: snap.steps, states });
}).catch(() => { /* a window without the event system (a test of the page alone) just shows no progress */ });

/** A move on the same drive can be over in a blink: keep the steps on the screen long enough to be read, so the dialog does not just flash. Waits only for what is left of `ms`. */
export const holdSteps = (since: number, ms = 800) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms - (Date.now() - since))));

export function useMoveProgress(): Snap {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => snap);
}
