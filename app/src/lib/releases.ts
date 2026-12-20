// The release notes page (opened from the version in the footer of the welcome page): CHANGELOG.md, cut into one entry for each version.
// A version is a heading `## 0.63.0, 2026-12-21`, then one sentence that says what the version is, then bullets that each start with a bold lead (`- **A toast.** The rest.`).
export type Bullet = { lead: string; text: string };
export type Release = { version: string; date: string; summary: string; bullets: Bullet[] };

/** The versions in the order of the file (newest first). A heading that is not `## <version>, <date>` is not a version and is skipped. */
export function parseReleases(markdown: string): Release[] {
  const out: Release[] = [];
  for (const part of markdown.replace(/\r\n/g, "\n").split(/^## /m).slice(1)) {
    const head = /^(\d+\.\d+\.\d+), (\d{4}-\d{2}-\d{2})\n([\s\S]*)$/.exec(part);
    if (!head) continue;
    const lines = head[3].trim().split("\n");
    const summary = lines.find((l) => l.trim() && !l.startsWith("- ") && !l.startsWith("#")) ?? "";
    const bullets = lines.filter((l) => l.startsWith("- ")).map((l) => {
      const body = l.slice(2);
      const b = /^\*\*(.+?)\*\*\s*([\s\S]*)$/.exec(body);
      return b ? { lead: b[1], text: b[2] } : { lead: "", text: body };
    });
    out.push({ version: head[1], date: head[2], summary: summary.trim(), bullets });
  }
  return out;
}

export type Piece = { kind: "text" | "bold" | "code"; text: string };

/** One line of the notes as pieces: plain words, **bold** and `code`. Nothing else is read as markup, so a note can never put a link or a tag on the page. */
export function parseInline(line: string): Piece[] {
  const out: Piece[] = [];
  const re = /\*\*(.+?)\*\*|`([^`]+)`/g;
  let at = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index > at) out.push({ kind: "text", text: line.slice(at, m.index) });
    out.push(m[1] !== undefined ? { kind: "bold", text: m[1] } : { kind: "code", text: m[2] });
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ kind: "text", text: line.slice(at) });
  return out;
}
