// The links of the Board's Flow page (decision 111): which ticket hands off to which, and in which column of the flow each ticket stands. Pure, so a test can check it.

export type Edge = { from: string; to: string };

/** The links between the tickets: A hands off to B, and B waits for A, are the same arrow. Only links to tickets that exist are kept, and no arrow is drawn twice. */
export function flowEdges(tickets: { id: string; hands_off_to: string[]; blocked_by: string[] }[]): Edge[] {
  const have = new Set(tickets.map((t) => t.id));
  const seen = new Set<string>();
  const out: Edge[] = [];
  const add = (from: string, to: string) => { const k = `${from}>${to}`; if (from !== to && have.has(from) && have.has(to) && !seen.has(k)) { seen.add(k); out.push({ from, to }); } };
  for (const t of tickets) { t.hands_off_to.forEach((to) => add(t.id, to)); t.blocked_by.forEach((from) => add(from, t.id)); }
  return out;
}

/** Each linked ticket's column: one more than the furthest column of anything that hands off to it. A loop cannot hang it (a ticket is counted once on a path). */
export function flowLevels(ids: string[], edges: Edge[]): Record<string, number> {
  const into: Record<string, string[]> = {};
  edges.forEach((e) => (into[e.to] ??= []).push(e.from));
  const memo: Record<string, number> = {};
  const level = (id: string, path: Set<string>): number => {
    if (id in memo) return memo[id];
    if (path.has(id)) return 0;
    path.add(id);
    const v = (into[id] ?? []).reduce((m, f) => Math.max(m, level(f, path) + 1), 0);
    path.delete(id);
    return (memo[id] = v);
  };
  ids.forEach((id) => level(id, new Set()));
  return memo;
}

/** The tickets of every chain whose tickets are all done (a chain is the tickets joined by arrows, in either direction; a ticket with no arrow is a chain of one). The Flow page hides these. */
export function finishedChains(tickets: { id: string; status: string }[], edges: Edge[]): Set<string> {
  const next: Record<string, string[]> = {};
  edges.forEach((e) => { (next[e.from] ??= []).push(e.to); (next[e.to] ??= []).push(e.from); });
  const status = Object.fromEntries(tickets.map((t) => [t.id, t.status]));
  const seen = new Set<string>(), hide = new Set<string>();
  for (const t of tickets) {
    if (seen.has(t.id)) continue;
    const chain: string[] = [], todo = [t.id];
    seen.add(t.id);
    while (todo.length) { const id = todo.pop()!; chain.push(id); for (const n of next[id] ?? []) if (!seen.has(n) && n in status) { seen.add(n); todo.push(n); } }
    if (chain.every((id) => status[id] === "done")) chain.forEach((id) => hide.add(id));
  }
  return hide;
}

export type Chain = { /** the first ticket of the chain; empty for the group of tickets with no arrow */ start: string; /** the chain's name: the one its tickets carry, else the title of its first ticket; "Not linked" for the group with no arrow */ name: string; ids: string[]; linked: boolean };

/**
 * The chains of the flow, in the order they are drawn left to right: a chain is the tickets joined by arrows (either direction). A chain with work still going comes before a finished one, and the
 * older chain before the newer (by its lowest ticket number). The tickets with no arrow at all are one group at the very end, so they do not take a column each. A chain with two first tickets
 * is named by the lowest-numbered one.
 */
export function flowChains(tickets: { id: string; status: string; title?: string; workflow?: string }[], edges: Edge[]): Chain[] {
  const next: Record<string, string[]> = {};
  const hasIn = new Set<string>();
  edges.forEach((e) => { (next[e.from] ??= []).push(e.to); (next[e.to] ??= []).push(e.from); hasIn.add(e.to); });
  const status = Object.fromEntries(tickets.map((t) => [t.id, t.status]));
  const seen = new Set<string>();
  const chains: Chain[] = [];
  const byId = Object.fromEntries(tickets.map((t) => [t.id, t]));
  const loose: string[] = [];
  for (const t of [...tickets].sort((a, b) => a.id.localeCompare(b.id))) {
    if (seen.has(t.id)) continue;
    const ids: string[] = [], todo = [t.id];
    seen.add(t.id);
    while (todo.length) { const id = todo.pop()!; ids.push(id); for (const n of next[id] ?? []) if (!seen.has(n) && n in status) { seen.add(n); todo.push(n); } }
    ids.sort();
    if (ids.length === 1 && !(next[ids[0]]?.length)) { loose.push(ids[0]); continue; }
    const start = ids.find((id) => !hasIn.has(id)) ?? ids[0];
    // the name the chain was given (every ticket of it carries it): the first ticket's, else the first other ticket that has one, else the first ticket's title (the same rule as `chains` in `tickets.rs`)
    const name = [start, ...ids].map((id) => (byId[id]?.workflow ?? "").trim()).find((w) => w) || (byId[start]?.title ?? "").trim() || start;
    chains.push({ start, name, ids, linked: true });
  }
  const going = (c: Chain) => (c.ids.some((id) => status[id] !== "done") ? 0 : 1);
  chains.sort((a, b) => going(a) - going(b) || a.ids[0].localeCompare(b.ids[0]));
  return loose.length ? [...chains, { start: "", name: "Not linked", ids: loose, linked: false }] : chains;
}

/**
 * The tickets a ticket still waits for before it may start (decision 115), the same rule as `waiting_for` in `tickets.rs`: a ticket that hands off to it must be in Review or Done (it cannot
 * reach Review without its handoff), and a ticket it waits for in a workflow must be Done. Only a ticket in Backlog or Ready waits; one already started is never held again.
 */
export function waitingFor(all: { id: string; status: string; hands_off_to: string[]; blocked_by: string[] }[], t: { id: string; status: string; blocked_by: string[] }): { id: string; status: string }[] {
  if (t.status !== "backlog" && t.status !== "ready") return [];
  return all
    .filter((p) => p.id !== t.id && ((p.hands_off_to.includes(t.id) && p.status !== "review" && p.status !== "done") || (t.blocked_by.includes(p.id) && p.status !== "done")))
    .map((p) => ({ id: p.id, status: p.status }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Whether a new arrow from `from` to `to` would close a loop: there is already a way from `to` back to `from`. */
export function wouldLoop(edges: Edge[], from: string, to: string): boolean {
  const next: Record<string, string[]> = {};
  edges.forEach((e) => (next[e.from] ??= []).push(e.to));
  const seen = new Set<string>(), todo = [to];
  while (todo.length) { const id = todo.pop()!; if (id === from) return true; if (seen.has(id)) continue; seen.add(id); todo.push(...(next[id] ?? [])); }
  return false;
}
