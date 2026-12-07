// What Kona says after a project's folder has moved (or after it was pointed at a folder the owner moved), and the general prompt the owner can give to one of their people to fix what
// still names the old place. Plain words; the paths are the ones of this move, never fixed in the program.
import type { MoveReport } from "./api.ts";

export type Line = { text: string; state: "done" | "waiting" | "left" };

const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

/** The lines of the announcement, one for each thing that was done or still needs someone. */
export function moveLines(r: Pick<MoveReport, "moved" | "new" | "follow"> & Partial<Pick<MoveReport, "copied" | "old">>): Line[] {
  const f = r.follow;
  const first = r.copied ? `The folder is now at ${r.new}. Kona copied all of it to the other drive, with its Git history and its .kona folder, checked the copy against the old folder, and switched the project to it.` : r.moved ? `The folder is now at ${r.new}. Kona moved all of it, with its Git history and its .kona folder.` : `Kona now points at ${r.new}.`;
  const out: Line[] = [{ text: first, state: "done" }];
  if (r.copied) out.push({ text: `The old folder${r.old ? ` at ${r.old}` : ""} is still there and was not changed. Erase it below when you have looked at the new one.`, state: "waiting" });
  if (f.conversations > 0) out.push({ text: `${f.conversations} earlier ${f.conversations === 1 ? "conversation was" : "conversations were"} copied to the new place, so History and Resume still work.`, state: "done" });
  if (f.git === "repaired") out.push({ text: f.git_note || "Git's links to its worktrees were mended.", state: "done" });
  if (f.git === "problem") out.push({ text: f.git_note, state: "left" });
  if (f.tickets_fixed > 0) out.push({ text: `${f.tickets_fixed} ${f.tickets_fixed === 1 ? "ticket" : "tickets"} had the path of their worktree updated.`, state: "done" });
  if (f.claude === "carried") out.push({ text: "The settings Claude Code keeps for this project (the connectors added only for it, and its approvals) were copied to the new place.", state: "done" });
  if (f.claude === "waiting") out.push({ text: "Claude Code is open, so the settings it keeps for this project (its own connectors and approvals) were not copied yet. Close Claude Code, then try again.", state: "waiting" });
  if (f.claude === "failed") out.push({ text: f.claude_note, state: "left" });
  if (f.mentions_total > 0) out.push({ text: `The old path is still written ${f.mentions_total} ${f.mentions_total === 1 ? "time" : "times"} in ${files(f.mentions.length)}${f.scan_cut ? " (and the search stopped early, so there may be more)" : ""}. Kona does not change a project's own files: give the prompt below to one of your people.`, state: "waiting" });
  else out.push({ text: f.scan_cut ? "No file with the old path was found, but the search stopped early." : "No file in the project still has the old path.", state: f.scan_cut ? "waiting" : "done" });
  return out;
}

/** The prompt to give to a person for the files that still name the old place. General: it names no tool and nothing of this PC except the two folders of this move. */
export function movePrompt(r: Pick<MoveReport, "old" | "new" | "follow">): string {
  const list = r.follow.mentions.slice(0, 25).map((m) => `- ${m.file} (${m.count} ${m.count === 1 ? "time" : "times"})`).join("\n");
  const more = r.follow.mentions.length > 25 ? `\n- and ${r.follow.mentions.length - 25} more files` : "";
  return [
    "I moved this project's folder.",
    `Old place: ${r.old}`,
    `New place: ${r.new}`,
    "",
    "Please find everything in the project that still depends on the old place and make it work from the new one. Prefer a path relative to the project's root, or something that does not depend on where the folder is, over writing the new full path. Change only what depends on the old place, and do not move the folder again.",
    "",
    r.follow.mentions.length > 0 ? `Kona found the old path written in these files (start here):\n${list}${more}` : "Kona found no file with the old path written in it, but look anyway.",
    "",
    "Then look for what a search for the path would miss: scripts that start the project, config files, connector settings (.mcp.json), CI files, docs and tests, and anything that builds a path from the old folder's name.",
    "",
    "When you finish, run the project's own check (its tests, or its start command) and tell me what you changed and what you could not check.",
  ].join("\n");
}
