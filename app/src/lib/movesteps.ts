// The steps of a move, as the window shows them while it happens (the event "move-progress" from moveproject.rs says each step and "start" or "done"; the copy to another drive also says
// "progress:<files done>/<files>/<bytes done>/<bytes>"). A move inside one drive has no honest percentage of bytes (the folder is renamed in one step), so progress is counted in steps: how many
// of them are done. A copy to another drive adds the share of the step that is running (the files copied out of all of them).
export type StepState = "idle" | "live" | "done";
export type Step = { id: string; word: string };
export type Count = { files: number; filesAll: number; bytes: number; bytesAll: number };
export type Counts = Record<string, Count>;

const ALL: Step[] = [
  { id: "move", word: "Moving the folder and checking it" },
  { id: "save", word: "Saving the new place" },
  { id: "history", word: "Copying the earlier conversations" },
  { id: "git", word: "Mending Git's links to its worktrees" },
  { id: "tickets", word: "Updating the tickets" },
  { id: "claude", word: "Claude Code's settings for the project" },
  { id: "scan", word: "Looking for the old path in the files" },
];

/** What a move to another drive does in place of the one rename: count, copy, look at the copy, put it in place. */
const ACROSS: Step[] = [
  { id: "space", word: "Counting the files and checking the room" },
  { id: "copy", word: "Copying the files" },
  { id: "verify", word: "Checking the copy against the old folder" },
  { id: "switch", word: "Putting the copy in place" },
];

/** The steps of this job: a folder the owner moved in Explorer has no folder move to do, and a move to another drive copies instead of renaming. */
export const stepsFor = (moved: boolean, across = false): Step[] => (moved ? (across ? [...ACROSS, ...ALL.filter((s) => s.id !== "move")] : ALL) : ALL.filter((s) => s.id !== "move"));

export type States = Record<string, StepState>;

export const idle = (steps: Step[]): States => Object.fromEntries(steps.map((s) => [s.id, "idle" as StepState]));

/** "progress:12/340/5000/90000" as numbers, or null when the word is not a progress report. */
export function parseCount(state: string): Count | null {
  const m = /^progress:(\d+)\/(\d+)\/(\d+)\/(\d+)$/.exec(state);
  return m ? { files: Number(m[1]), filesAll: Number(m[2]), bytes: Number(m[3]), bytesAll: Number(m[4]) } : null;
}

/** The states after one event. An event for a step this job does not have is ignored. A progress report makes a step that has not started yet live. */
export function apply(states: States, ev: { step: string; state: string }): States {
  if (!(ev.step in states)) return states;
  const next: StepState = ev.state === "done" ? "done" : ev.state === "start" || (parseCount(ev.state) && states[ev.step] === "idle") ? "live" : states[ev.step];
  return next === states[ev.step] ? states : { ...states, [ev.step]: next };
}

/** The counts after one event: a progress report is kept for its step, and a step that is done keeps its last one. */
export function applyCount(counts: Counts, ev: { step: string; state: string }): Counts {
  const c = parseCount(ev.state);
  return c ? { ...counts, [ev.step]: c } : counts;
}

/** How far it is: steps done out of all, and the same as a whole percentage (the share of the step that is running counts too). */
export function progress(states: States, counts: Counts = {}): { done: number; total: number; percent: number } {
  const ids = Object.keys(states);
  const done = ids.filter((id) => states[id] === "done").length;
  const live = ids.find((id) => states[id] === "live" && counts[id] && counts[id].filesAll > 0);
  const share = live ? Math.min(1, counts[live].files / counts[live].filesAll) : 0;
  return { done, total: ids.length, percent: ids.length ? Math.min(100, Math.round(((done + share) / ids.length) * 100)) : 0 };
}

/** A size in words: 640 KB, 38 MB, 1.2 GB. */
export function sizeWord(bytes: number): string {
  const GB = 1024 ** 3, MB = 1024 ** 2;
  if (bytes >= GB) return `${(bytes / GB).toFixed(1)} GB`;
  if (bytes >= MB) return `${Math.round(bytes / MB)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The line under a step that counts: "1,234 of 5,678 files · 410 MB of 1.2 GB" (the checking has no bytes of its own, so it says only items). */
export function countWord(stepId: string, c: Count): string {
  const n = (x: number) => x.toLocaleString("en-US");
  if (stepId === "verify") return `${n(c.files)} of ${n(c.filesAll)} items`;
  return `${n(c.files)} of ${n(c.filesAll)} files · ${sizeWord(c.bytes)} of ${sizeWord(c.bytesAll)}`;
}
