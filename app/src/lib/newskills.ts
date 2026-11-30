// New skills that come with Kona (decision 114): a skill that an update brought is marked New until the owner has added it to a worker or pressed "Mark all as seen". Kona remembers the names it
// has shown on this computer. The first time the feature runs there is nothing to compare with, so every skill that is there then counts as seen, and only skills that arrive later are New.
import { useEffect, useState } from "react";

const KEY = "kona.skills.seen";
const EVENT = "kona-skills-seen";

/** The names that are new, and the names to remember at once when this is the first look (nothing was remembered before) */
export function freshAmong(builtin: string[], seen: string[] | null): { fresh: string[]; baseline: string[] | null } {
  if (seen === null) return { fresh: [], baseline: builtin.length > 0 ? [...builtin] : null };
  const have = new Set(seen);
  return { fresh: builtin.filter((n) => !have.has(n)), baseline: null };
}

const read = (): string[] | null => { try { const t = localStorage.getItem(KEY); const v = t === null ? null : JSON.parse(t); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : null; } catch { return null; } };
const write = (names: string[]) => { try { localStorage.setItem(KEY, JSON.stringify(names)); } catch { /* the mark then comes back next time: harmless */ } window.dispatchEvent(new Event(EVENT)); };

/** The owner has seen these: they are not New any more (here and in the Skills tab of every person) */
export function markSeen(names: string[]) {
  const have = new Set(read() ?? []);
  names.forEach((n) => have.add(n));
  write([...have]);
}

/** The new skills among the ones Kona comes with (null while they are not known yet), and how to clear them. Stays right when another part of the program clears some. */
export function useFreshSkills(builtin: string[] | null): string[] {
  const [seen, setSeen] = useState<string[] | null>(() => read());
  useEffect(() => { const h = () => setSeen(read()); window.addEventListener(EVENT, h); return () => window.removeEventListener(EVENT, h); }, []);
  const { fresh, baseline } = freshAmong(builtin ?? [], seen);
  useEffect(() => { if (baseline) write(baseline); }, [baseline && baseline.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  return fresh;
}
