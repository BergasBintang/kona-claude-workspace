// Suggested links between tickets (decision 112): the owner asks Kona to look at tickets that have no link yet and suggest which hands off to which. What is sent to the one cheap Haiku call,
// how its answer is read and checked, and what applying a tick writes. The call has no tools and writes nothing; the words it is told are in lib.rs (LINK_SUGGEST_SYSTEM).
// A suggestion becomes a link only when the owner ticks it and presses Apply; the handoff text is never written from here.
// Chains the owner already made are never joined: every suggestion must involve a ticket that had no link, and a ticket without a link may join only one existing chain.
import { flowEdges, wouldLoop } from "./flow.ts";
import { redact } from "./brain/text.ts";

type T = { id: string; title: string; status: string; role: string | null; description: string; acceptance: string; hands_off_to: string[]; blocked_by: string[] };
export type Suggestion = { from: string; to: string; reason: string };

export const MAX_TICKETS = 80;
export const MAX_SUGGESTIONS = 30;
const EACH = 320;

const clip = (s: string, n: number) => redact(s.replace(/\s+/g, " ").trim()).text.slice(0, n);

/** The data for the call. Tickets of a finished chain are left out, and so are tickets past the limit (the newest ones stay). */
export function suggestPrompt(tickets: T[], roleName: (id: string | null) => string): { prompt: string; sent: string[] } {
  const live = tickets.slice(-MAX_TICKETS);
  const linked = new Set(flowEdges(live).flatMap((e) => [e.from, e.to]));
  const lines = live.map((t) => {
    const links = [t.hands_off_to.length ? `already hands off to ${t.hands_off_to.join(", ")}` : "", t.blocked_by.length ? `waits for ${t.blocked_by.join(", ")}` : ""].filter(Boolean).join("; ");
    return `${t.id} [${t.status}] ${roleName(t.role)}: ${clip(t.title, 140)}${linked.has(t.id) ? " (already in a chain)" : " (no link yet)"}\n  what: ${clip(t.description, EACH) || "-"}\n  done when: ${clip(t.acceptance, 200) || "-"}${links ? `\n  ${links}` : ""}`;
  });
  return { prompt: `Suggest which of these tickets hand off to which.\n\n${lines.join("\n\n")}`, sent: live.map((t) => t.id) };
}

/** The suggestions of an answer, checked: both tickets exist, not itself, nothing hands off to a done ticket, not already linked in either direction, and no loop (also not with the links
 *  suggested before it). Anything else in the answer is ignored, so a made-up number or a stray sentence does nothing. */
export function readSuggestions(answer: string, tickets: T[]): Suggestion[] {
  const by = new Map(tickets.map((t) => [t.id, t]));
  const edges = flowEdges(tickets).map((e) => ({ ...e }));
  const before = new Set(edges.flatMap((e) => [e.from, e.to]));
  // groups of tickets joined so far; a group holds an existing chain when it had a link before this answer
  const up = new Map<string, string>(), holds = new Map<string, boolean>();
  const find = (x: string): string => { const p = up.get(x) ?? x; return p === x ? x : (up.set(x, find(p)), up.get(x)!); };
  for (const e of edges) { const a = find(e.from), b = find(e.to); if (a !== b) up.set(a, b); }
  for (const id of before) holds.set(find(id), true);
  const out: Suggestion[] = [];
  for (const line of answer.replace(/\r/g, "").split("\n")) {
    const m = /^\s*[-*]?\s*(T-\d{4,})\s*(?:->|→|-->)\s*(T-\d{4,})\s*(?:[|:–-]\s*(.*))?$/.exec(line);
    if (!m || out.length >= MAX_SUGGESTIONS) continue;
    const [, from, to, why] = m;
    if (from === to || !by.has(from) || !by.has(to) || by.get(to)!.status === "done") continue;
    if (edges.some((e) => (e.from === from && e.to === to) || (e.from === to && e.to === from))) continue;
    if (wouldLoop(edges, from, to)) continue;
    // a chain the owner made is never joined to another: one of the two must have had no link, and the group may not join two existing chains
    if (before.has(from) && before.has(to)) continue;
    const ra = find(from), rb = find(to);
    if (ra !== rb && holds.get(ra) && holds.get(rb)) continue;
    if (ra !== rb) { up.set(ra, rb); holds.set(rb, !!(holds.get(ra) || holds.get(rb))); }
    edges.push({ from, to });
    out.push({ from, to, reason: (why ?? "").trim().slice(0, 240) });
  }
  return out;
}

/** What applying the ticked suggestions writes: for each ticket that hands off, its whole new list of tickets (what it had, then the new ones). Nothing else is written. */
export function applyPlan(ticked: Suggestion[], tickets: Pick<T, "id" | "hands_off_to">[]): { id: string; hands_off_to: string[]; added: string[] }[] {
  const out: { id: string; hands_off_to: string[]; added: string[] }[] = [];
  for (const s of ticked) {
    const have = tickets.find((t) => t.id === s.from)?.hands_off_to ?? [];
    const row = out.find((r) => r.id === s.from) ?? (out.push({ id: s.from, hands_off_to: [...have], added: [] }), out[out.length - 1]);
    if (!row.hands_off_to.includes(s.to)) { row.hands_off_to.push(s.to); row.added.push(s.to); }
  }
  return out.filter((r) => r.added.length > 0);
}
