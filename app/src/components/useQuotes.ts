// The quote cards waiting in a person's message box (see lib/quotes.ts). They are kept per session outside the chat, so they are still there when the
// owner looks at another person and comes back. They are not saved to disk: closing Kona drops them, like the text in the box.
import { useSyncExternalStore } from "react";
import { addCards, removeCard, setNote, type Piece, type QuoteCard } from "../lib/quotes";

type State = { cards: QuoteCard[]; focus: string | null; full: boolean };
const EMPTY: State = { cards: [], focus: null, full: false };
const store = new Map<string, State>();
const listeners = new Set<() => void>();
let seq = 0;

const put = (session: string, s: State) => { if (s.cards.length === 0 && !s.full) store.delete(session); else store.set(session, s); listeners.forEach((l) => l()); };
const get = (session: string): State => store.get(session) ?? EMPTY;

export const quotesOf = (session: string) => get(session).cards;
export function addQuotes(session: string, pieces: Piece[]) {
  const r = addCards(get(session).cards, pieces, () => `q${++seq}`);
  put(session, { cards: r.list, focus: r.focus, full: r.full || r.list.length >= 10 });
}
export const noteQuote = (session: string, id: string, note: string) => put(session, { ...get(session), cards: setNote(get(session).cards, id, note), focus: null });
export const dropQuote = (session: string, id: string) => { const s = get(session); put(session, { cards: removeCard(s.cards, id), focus: null, full: false }); };
export const clearQuotes = (session: string) => put(session, EMPTY);

/** The cards of one session, the id of the card that was just added (its answer line takes the focus), and whether the most is reached. */
export function useQuotes(session: string | undefined): State {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => (session ? get(session) : EMPTY),
  );
}
