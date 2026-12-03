// Is the note that is open gone? A note counts as there when ANY of its homes still holds it: the project's own notes (on disk) or the starter notes that ship inside
// the program (never on disk). Checking only the disk made every starter note look "removed" the moment it was opened (0.52.0 to 0.55.0).
export function noteIsGone(open: string | null, homes: { id: string }[][]): boolean {
  if (open === null || open === "") return false; // nothing open, or a new note that has no id yet
  return !homes.some((notes) => notes.some((n) => n.id === open));
}
