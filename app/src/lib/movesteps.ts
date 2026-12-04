// The steps of a move, as the window shows them while it happens (the event "move-progress" from moveproject.rs says each step and "start" or "done"). A move has no honest percentage of bytes
// (the folder is renamed in one step), so progress is counted in steps: how many of them are done.
export type StepState = "idle" | "live" | "done";
export type Step = { id: string; word: string };

const ALL: Step[] = [
  { id: "move", word: "Moving the folder and checking it" },
  { id: "save", word: "Saving the new place" },
  { id: "history", word: "Copying the earlier conversations" },
  { id: "git", word: "Mending Git's links to its worktrees" },
  { id: "tickets", word: "Updating the tickets" },
  { id: "claude", word: "Claude Code's settings for the project" },
  { id: "scan", word: "Looking for the old path in the files" },
];

/** The steps of this job: a folder the owner moved in Explorer has no folder move to do. */
export const stepsFor = (moved: boolean): Step[] => (moved ? ALL : ALL.filter((s) => s.id !== "move"));

export type States = Record<string, StepState>;

export const idle = (steps: Step[]): States => Object.fromEntries(steps.map((s) => [s.id, "idle" as StepState]));

/** The states after one event. An event for a step this job does not have is ignored. */
export function apply(states: States, ev: { step: string; state: string }): States {
  if (!(ev.step in states)) return states;
  const next: StepState = ev.state === "done" ? "done" : ev.state === "start" ? "live" : states[ev.step];
  return next === states[ev.step] ? states : { ...states, [ev.step]: next };
}

/** How far it is: steps done out of all, and the same as a whole percentage. */
export function progress(states: States): { done: number; total: number; percent: number } {
  const all = Object.values(states);
  const done = all.filter((s) => s === "done").length;
  return { done, total: all.length, percent: all.length ? Math.round((done / all.length) * 100) : 0 };
}
