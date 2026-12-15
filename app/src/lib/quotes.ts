// Select and reply: text picked from the conversation becomes a "quote card" above the message box, each with its own answer line. Nothing is sent
// until Send. The cards travel inside the message as plain text, so Claude reads them and the saved conversation keeps them:
//
//   > Kiki said: We could do A, which is faster.        <- the quote, one "> " in front of every line
//
//   Good, but how long would A take?                    <- my answer to that part (may be empty)
//
//   > You said: ...
//
//   ---                                                 <- a line on its own, then what I wrote for the whole message
//
//   Yes, start with B.
//
// `parseQuotes` reads that text back, for the chat to draw cards instead of "> " lines.

export type QuoteCard = { id: string; who: string; text: string; note: string };
export type Piece = { who: string; text: string };
export type Shown = { parts: { who: string; quote: string; note: string }[]; general: string };

export const MAX_CARDS = 10;
export const MAX_QUOTE = 3000;
const RULE = "\n\n---\n\n";

/** A picked text made tidy: Windows line ends become plain ones, the ends are trimmed, three blank lines become one, and a very long pick is cut (with "…"). */
export function tidy(text: string): string {
  const t = text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return t.length > MAX_QUOTE ? t.slice(0, MAX_QUOTE).trimEnd() + "…" : t;
}

/** Add what was picked. The same text twice is one card (its id is returned so the box can go to it); past the most, nothing is added. */
export function addCards(list: QuoteCard[], pieces: Piece[], newId: () => string): { list: QuoteCard[]; focus: string | null; full: boolean } {
  let next = list;
  let focus: string | null = null;
  let full = false;
  for (const p of pieces) {
    const text = tidy(p.text);
    if (!text) continue;
    const same = next.find((c) => c.text === text);
    if (same) { focus = same.id; continue; }
    if (next.length >= MAX_CARDS) { full = true; break; }
    const id = newId();
    next = [...next, { id, who: p.who, text, note: "" }];
    focus = id;
  }
  return { list: next, focus, full };
}

export const setNote = (list: QuoteCard[], id: string, note: string): QuoteCard[] => list.map((c) => (c.id === id ? { ...c, note } : c));
export const removeCard = (list: QuoteCard[], id: string): QuoteCard[] => list.filter((c) => c.id !== id);

/** Something to send: any answer, or the general text. Quotes alone say nothing. */
export const hasWords = (cards: QuoteCard[], general: string): boolean => general.trim().length > 0 || cards.some((c) => c.note.trim().length > 0);

// a line of the person's own words that starts with ">" must not read back as a quote
const escape = (s: string) => s.replace(/^(\\*>)/gm, "\\$1");
const unescape = (s: string) => s.replace(/^\\(\\*>)/gm, "$1");

/** The text that goes to Claude. Without cards it is the general text as it is. */
export function formatMessage(cards: QuoteCard[], general: string): string {
  const g = general.trim();
  if (cards.length === 0) return g;
  const blocks = cards.map((c) => {
    const quote = tidy(c.text).split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n").replace(/^> /, c.who ? `> ${c.who} said: ` : "> ");
    const note = c.note.trim();
    return note ? `${quote}\n\n${escape(note)}` : quote;
  });
  return blocks.join("\n\n") + (g ? RULE + escape(g) : "");
}

const isQuote = (l: string) => l === ">" || l.startsWith("> ");

/** Read a sent message back into quotes with their answers and the general text. Null when the message has no quote in it. */
export function parseQuotes(text: string): Shown | null {
  let body = text.replace(/\r\n?/g, "\n");
  let general = "";
  const cut = body.lastIndexOf(RULE);
  if (cut >= 0 && body.slice(0, cut).split("\n").some(isQuote)) { general = unescape(body.slice(cut + RULE.length)).trim(); body = body.slice(0, cut); }
  const lines = body.split("\n");
  if (!isQuote(lines[0] ?? "")) return null;
  const parts: Shown["parts"] = [];
  let i = 0;
  while (i < lines.length) {
    const q: string[] = [];
    while (i < lines.length && isQuote(lines[i])) { q.push(lines[i] === ">" ? "" : lines[i].slice(2)); i++; }
    const a: string[] = [];
    while (i < lines.length && !isQuote(lines[i])) { a.push(lines[i]); i++; }
    const m = /^(.{1,40}?) said: ([\s\S]*)$/.exec(q[0] ?? "");
    if (m) q[0] = m[2];
    parts.push({ who: m ? m[1] : "", quote: q.join("\n").trim(), note: unescape(a.join("\n")).trim() });
  }
  return parts.length ? { parts, general } : null;
}

/** One line for a message that waits in the queue, where the quotes would only be noise. */
export function queueLabel(text: string): string {
  const s = parseQuotes(text);
  if (!s) return text;
  const own = [...s.parts.map((p) => p.note), s.general].filter(Boolean).join(" ");
  return `${s.parts.length} ${s.parts.length === 1 ? "quote" : "quotes"}${own ? `: ${own}` : ""}`;
}
