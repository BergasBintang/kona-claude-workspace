import { test } from "node:test";
import assert from "node:assert/strict";
import { addCards, formatMessage, hasWords, MAX_CARDS, MAX_QUOTE, parseQuotes, queueLabel, removeCard, setNote, tidy, type QuoteCard } from "./quotes.ts";

let n = 0;
const id = () => `c${++n}`;

test("a pick is tidied, a very long one is cut, and the same text twice is one card", () => {
  assert.equal(tidy("  one  \r\n\r\n\r\n\r\ntwo \n"), "one\n\ntwo");
  assert.ok(tidy("x".repeat(MAX_QUOTE + 500)).length <= MAX_QUOTE + 1);
  const a = addCards([], [{ who: "Kiki", text: "We could do A." }, { who: "Kiki", text: "   " }], id);
  assert.equal(a.list.length, 1);
  const b = addCards(a.list, [{ who: "Kiki", text: "We could do A.\n" }], id);
  assert.equal(b.list.length, 1);
  assert.equal(b.focus, a.list[0].id, "the box goes to the card that is already there");
});

test("past the most, nothing more is added and the box says it is full", () => {
  let list: QuoteCard[] = [];
  for (let i = 0; i < MAX_CARDS; i++) list = addCards(list, [{ who: "Kiki", text: `part ${i}` }], id).list;
  const r = addCards(list, [{ who: "Kiki", text: "one too many" }], id);
  assert.equal(r.list.length, MAX_CARDS);
  assert.equal(r.full, true);
});

test("only quotes and no words is nothing to send; an answer or a general text is", () => {
  const cards = addCards([], [{ who: "Kiki", text: "We could do A." }], id).list;
  assert.equal(hasWords(cards, ""), false);
  assert.equal(hasWords(cards, "  "), false);
  assert.equal(hasWords(setNote(cards, cards[0].id, "how long?"), ""), true);
  assert.equal(hasWords(cards, "Yes."), true);
  assert.equal(removeCard(cards, cards[0].id).length, 0);
});

test("the message reads as quotes with answers, and reads back into the same cards", () => {
  let cards = addCards([], [{ who: "Kiki", text: "We could do A.\nIt is faster." }, { who: "You", text: "Which one?" }], id).list;
  cards = setNote(cards, cards[0].id, "How long would A take?");
  const text = formatMessage(cards, "Start with B.");
  assert.equal(text, "> Kiki said: We could do A.\n> It is faster.\n\nHow long would A take?\n\n> You said: Which one?\n\n---\n\nStart with B.");
  assert.deepEqual(parseQuotes(text), {
    parts: [{ who: "Kiki", quote: "We could do A.\nIt is faster.", note: "How long would A take?" }, { who: "You", quote: "Which one?", note: "" }],
    general: "Start with B.",
  });
});

test("no cards: the message is the general text as it is, and an ordinary message is not read as quotes", () => {
  assert.equal(formatMessage([], "  hello  "), "hello");
  assert.equal(parseQuotes("hello\n> not first"), null);
  assert.equal(parseQuotes("just words"), null);
});

test("a blank line inside a quote, and the person's own line that starts with a quote mark, survive", () => {
  let cards = addCards([], [{ who: "Kiki", text: "first paragraph\n\nsecond paragraph" }], id).list;
  cards = setNote(cards, cards[0].id, "> I mean this part\nand more");
  const back = parseQuotes(formatMessage(cards, "> a general line"))!;
  assert.equal(back.parts[0].quote, "first paragraph\n\nsecond paragraph");
  assert.equal(back.parts[0].note, "> I mean this part\nand more");
  assert.equal(back.general, "> a general line");
});

test("a quote picked from a text that itself holds quote marks, and a text with no author, still read back", () => {
  const cards = addCards([], [{ who: "", text: "> a quote inside\nnormal line" }], id).list;
  const back = parseQuotes(formatMessage(cards, ""))!;
  assert.equal(back.parts[0].who, "");
  assert.equal(back.parts[0].quote, "> a quote inside\nnormal line");
});

test("a waiting message is told in one short line", () => {
  const cards = addCards([], [{ who: "Kiki", text: "We could do A." }], id).list;
  const answered = setNote(cards, cards[0].id, "how long?");
  assert.equal(queueLabel(formatMessage(answered, "")), "1 quote: how long?");
  assert.equal(queueLabel("plain message"), "plain message");
});
