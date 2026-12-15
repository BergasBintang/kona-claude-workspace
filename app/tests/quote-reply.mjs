// Select and reply, tried in the REAL window in a THROWAWAY project with a real mouse drag: select text in a worker's answer, press "Reply to this", get a quote card with its
// own answer line, add a second one, send, and see that the worker received the quotes. Also the edges: a narrow window, a selection that scrolls out of view, Esc, the
// same text twice, a selection inside the message box. Start Kona with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223, then   node tests/quote-reply.mjs
// It adds one project (a folder in the temp folder), starts Jiro (Haiku), sends two tiny messages (about a cent), and removes the project, the folder and the saved conversation.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (name, v, detail = "") => { console.log((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + detail + "]" : "")); if (!v) failed++; };
const NAME = "kona-quote-probe";
const root = path.join(os.tmpdir(), `kona-quote-${process.pid}`);
const proj = path.join(root, "project");
const slug = (p) => p.replace(/[^A-Za-z0-9]/g, "-");
const before = await invoke("list_projects");
let account = null, sid = null;
const sheet = `section[data-sheet]:not([hidden])`;
const shot = async (n) => { if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, n)); } };
const size = (w, h) => c.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });

// where a piece of text is on the screen: the box of its first and last line
const where = (snippet) => c.ev(`(() => {
  const root = document.querySelector('${sheet}'); const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n; while ((n = w.nextNode())) { const i = n.textContent.indexOf(${JSON.stringify(snippet)}); if (i >= 0 && n.parentElement.closest('[data-quotable]') && !n.parentElement.closest('textarea')) {
    const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + ${JSON.stringify(snippet)}.length); n.parentElement.scrollIntoView({ block: 'center' });
    const rr = document.createRange(); rr.setStart(n, i); rr.setEnd(n, i + ${JSON.stringify(snippet)}.length); const rs = [...rr.getClientRects()]; const a = rs[0], z = rs[rs.length - 1];
    return { x1: a.left + 0.5, y1: a.top + a.height / 2, x2: z.right - 0.5, y2: z.top + z.height / 2, bottom: z.bottom, top: a.top };
  } } return null; })()`);
const mouse = (type, x, y, extra = {}) => c.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...extra });
const drag = async (snippet) => {
  const p = await where(snippet); if (!p) throw new Error("text not found: " + snippet);
  await wait(250);
  const q = await where(snippet); // after the scroll
  await mouse("mousePressed", q.x1, q.y1); await mouse("mouseMoved", (q.x1 + q.x2) / 2, q.y2); await mouse("mouseMoved", q.x2, q.y2); await mouse("mouseReleased", q.x2, q.y2);
  await wait(400);
  return q;
};
const replyBox = () => c.ev(`(() => { const e = document.querySelector('[data-reply-button]'); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: document.documentElement.clientWidth, h: document.documentElement.clientHeight, text: e.innerText.trim(), off: !!e.querySelector('button')?.disabled }; })()`);
const cards = () => c.ev(`[...document.querySelectorAll('${sheet} [data-quote-card]')].map((e) => ({ text: e.querySelector('[title]')?.title ?? '', note: e.querySelector('textarea').value }))`);
const pressReply = async () => { const b = await replyBox(); await mouse("mousePressed", (b.l + b.r) / 2, (b.t + b.b) / 2); await mouse("mouseReleased", (b.l + b.r) / 2, (b.t + b.b) / 2); await wait(300); };
const userBubbles = () => c.ev(`document.querySelectorAll('${sheet} [data-quotable="You"]').length`);
const type = async (text) => { await c.send("Input.insertText", { text }); await wait(150); };
const clickButton = (label) => c.ev(`(() => { const b = [...document.querySelectorAll('${sheet} button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b || b.disabled) return false; b.click(); return true; })()`);

const A = "We could do A, which is faster to build. But B keeps the old data safe.";
const B = "I would suggest B, then A once the data is checked.";
try {
  fs.mkdirSync(proj, { recursive: true });
  for (const a of await invoke("list_accounts")) { if (process.env.ACCOUNT && a.label !== process.env.ACCOUNT) continue; if ((await invoke("account_status", { id: a.id })).logged_in) { account = a; break; } }
  if (!account) throw new Error("no signed-in account");
  await invoke("add_project", { folder: proj, name: NAME, account: account.id });
  await c.send("Page.reload"); await wait(1500);
  await c.waitFor("document.body.innerText.includes('Welcome to Kona')", 20000, 200);
  await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); return !!b && !b.disabled; })()`, 20000, 300);
  await c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); [...t.closest('.px-card').querySelectorAll('button')].find((x) => x.textContent.trim() === 'Open').click(); return true; })()`);
  await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200);
  const jiro = await c.ev(`[...document.querySelectorAll('[aria-label^="Open "]')].map((e) => e.getAttribute('aria-label')).find((l) => /Frontend/.test(l)) ?? null`);
  if (!jiro) throw new Error("no Frontend worker button");
  await c.ev(`document.querySelector('[aria-label=${JSON.stringify(jiro)}]').click(); true`);
  await c.waitFor(`document.querySelector('${sheet}')?.getAttribute('aria-label') === ${JSON.stringify(jiro.replace(/^Open /, ""))}`, 6000, 100);
  sid = await invoke("start_session", { folder: proj, roleId: "frontend", accountId: account.id, useVoice: false, ticketId: null, brainDigest: null, model: "haiku", mode: "plan", resume: null });
  await c.waitFor(`!!document.querySelector('${sheet} textarea') && /Started in/.test(document.querySelector('${sheet}').innerText)`, 15000, 200);

  // the worker's answer to quote: two paragraphs
  await c.ev(`document.querySelector('${sheet} textarea').focus(); true`);
  await type(`Reply with exactly two paragraphs, nothing else. Paragraph one: ${A} Paragraph two: ${B} Later I will send a message with lines that start with the greater-than sign. When I do, answer with only QUOTES=<the number of those lines>.`);
  await clickButton("Send");
  ok("the worker's answer arrives", await c.waitFor(`document.querySelector('${sheet}')?.innerText.includes(${JSON.stringify("I would suggest B")}) && !document.querySelector('${sheet} [role=status][aria-label$="is working"]')`, 90000, 500));
  await wait(800);
  const asked = await userBubbles();

  // ---- 1. a real mouse selection makes the button appear, just below the last line, inside the window
  const sel1 = await drag(A);
  const b1 = await replyBox();
  ok("the button appears after the selection", !!b1 && b1.text === "Reply to this", JSON.stringify(b1));
  ok("it is just below where the selection ends, inside the window", !!b1 && b1.t >= sel1.bottom - 1 && b1.t <= sel1.bottom + 12 && b1.l >= 0 && b1.r <= b1.w && b1.b <= b1.h, `selection bottom ${Math.round(sel1.bottom)}, button top ${Math.round(b1?.t)}`);
  await shot("quote-1-button.png");

  // ---- 2. pressing it adds a card, sends nothing, clears the selection, and the cursor goes to the card's answer line
  await pressReply();
  let list = await cards();
  ok("one quote card with the selected text, and no answer yet", list.length === 1 && list[0].text.includes("But B keeps the old data safe") && list[0].note === "", JSON.stringify(list));
  ok("nothing was sent", (await userBubbles()) === asked);
  ok("the selection is cleared and the button is gone", (await replyBox()) === null && (await c.ev(`window.getSelection().isCollapsed`)));
  ok("the cursor is in the card's answer line", await c.ev(`document.activeElement?.matches('[data-answer]')`));
  await type("How long would A take?");

  // ---- 3. the same text again is still one card; a second part is a second card
  await drag(A); await pressReply();
  ok("the same text twice is one card", (await cards()).length === 1);
  await drag(B); await pressReply();
  list = await cards();
  ok("a second part is a second card", list.length === 2 && list[1].text.includes("once the data is checked"), JSON.stringify(list.map((x) => x.text.slice(0, 20))));
  await shot("quote-2-cards.png");

  // ---- 4. selecting inside the message box shows no button
  await c.ev(`document.querySelector('${sheet} textarea:not([data-answer])').focus(); true`);
  await type("general words");
  await c.ev(`(() => { const t = document.querySelector('${sheet} textarea:not([data-answer])'); t.setSelectionRange(0, 7); return true; })()`);
  await wait(500);
  ok("a selection inside the message box shows no button", (await replyBox()) === null);

  // ---- 5. Esc clears the selection and hides the button (and does not close the chat)
  await drag(B);
  ok("the button is there before Esc", (await replyBox()) !== null);
  await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await wait(300);
  ok("Esc hides it and clears the selection", (await replyBox()) === null && (await c.ev(`window.getSelection().isCollapsed`)));
  ok("and the chat is still open", await c.ev(`!!document.querySelector('${sheet}')`));

  // ---- 6. a short window: the button stays inside, and a selection that scrolls out of view takes the button with it
  await size(480, 330); await wait(600);
  const sel6 = await drag(B);
  const b6 = await replyBox();
  ok("short and narrow window: the button is inside the window", !!b6 && b6.l >= 0 && b6.r <= b6.w && b6.t >= 0 && b6.b <= b6.h, JSON.stringify(b6));
  await shot("quote-3-narrow.png");
  const scrolled = await c.ev(`(() => { const t = document.querySelector('${sheet} [data-quotable]:not([data-quotable="You"])').parentElement; t.scrollTop = 0; return t.scrollHeight > t.clientHeight; })()`);
  await wait(600);
  const gone = await c.ev(`(() => { const t = document.querySelector('${sheet} [data-quotable]:not([data-quotable="You"])').parentElement.getBoundingClientRect(); const r = window.getSelection().getRangeAt(0).getBoundingClientRect(); return r.bottom < t.top || r.top > t.bottom; })()`);
  ok("the chat is taller than the window, and the selection scrolled out of view", scrolled && gone);
  ok("scrolled out of view: the button is gone", (await replyBox()) === null);
  await size(1440, 900); await wait(500);
  await c.ev(`window.getSelection().removeAllRanges(); true`);

  // ---- 7. remove a card, send the rest, and see what arrived
  list = await cards();
  await c.ev(`(() => { const b = [...document.querySelectorAll('${sheet} [data-quote-card] button')].find((x) => x.textContent.trim() === 'Remove'); b.click(); return true; })()`);
  await wait(300);
  ok("Remove takes a card away", (await cards()).length === list.length - 1);
  await drag(A); await pressReply();
  ok("the removed part can be quoted again", (await cards()).length === list.length);
  await c.ev(`document.querySelector('${sheet} textarea:not([data-answer])').focus(); true`);
  ok("quotes with an answer and general words can be sent", await clickButton("Send"));
  ok("the cards leave the box and the message shows them", await c.waitFor(`document.querySelectorAll('${sheet} [data-quote-card]').length === 0 && document.querySelectorAll('${sheet} [data-sent-quote]').length === 2`, 5000, 100), String(await c.ev(`document.querySelectorAll('${sheet} [data-sent-quote]').length`)));
  await shot("quote-4-sent.png");
  const got = await c.waitFor(`/QUOTES=2/.test(document.querySelector('${sheet}')?.innerText)`, 90000, 500);
  ok("the worker received the two quotes", got, got ? "" : (await c.ev(`document.querySelector('${sheet}').innerText.slice(-300)`)));
  await invoke("stop_session", { sessionId: sid }); await wait(1500);
} catch (e) { console.log("FAIL the test stopped: " + String(e.stack ?? e).slice(0, 600)); failed++; }
finally {
  try { await c.send("Emulation.clearDeviceMetricsOverride"); } catch {}
  try { if (sid) await invoke("stop_session", { sessionId: sid }); } catch {}
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch (e) { console.log("could not remove the project: " + e); }
  try { const dir = path.join(account?.config_dir ?? path.join(os.homedir(), ".claude"), "projects"); for (const n of fs.readdirSync(dir)) if (n.toLowerCase().includes(slug(proj).toLowerCase())) fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } catch {}
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  try { const f = await invoke("list_projects"); ok("the project list is as it was, and the folder is gone", JSON.stringify(f.map((p) => p.id)) === JSON.stringify(before.map((p) => p.id)) && !fs.existsSync(root)); } catch {}
  c.close();
}
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
