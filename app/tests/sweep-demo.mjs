// A sweep of what was built in the session of 2026-11-30, in the REAL window, only inside the throwaway project made by tests/flow-demo.mjs ("Flow demo (throwaway)"). It calls no model: the
// one session it starts is never sent a message, and it is stopped at the end. Needs the dev window with the debug port, on the welcome page with nothing unsaved, and the demo project.
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223   then start the dev window   then   node tests/sweep-demo.mjs
import fs from "node:fs";
import path from "node:path";
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
let failed = 0;
const ok = (name, v, detail = "") => { console.log((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).slice(0, 220) + "]" : "")); if (!v) failed++; };
const info = (s) => console.log("INFO " + s);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const inv = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const clickText = (text, scope = "document") => c.ev(`(() => { const b = [...${scope}.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled); if (!b) return false; b.click(); return true; })()`);
const clickStarts = (text) => c.ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(text)}) && !x.disabled); if (!b) return false; b.click(); return true; })()`);
const open = (name) => c.ev(`(async () => { const el = document.querySelector('[aria-label=' + JSON.stringify('Open ' + ${JSON.stringify(name)}) + ']'); if (!el) return false; el.click(); await new Promise((r) => setTimeout(r, 600)); return !!document.querySelector('section[data-sheet]'); })()`);
const closeSheet = async () => { await c.ev(`(() => { const b = document.querySelector('section[data-sheet] header button[aria-label^="Close"]'); if (!b) return false; b.click(); return true; })()`); return c.waitFor(`!document.querySelector('section[data-sheet]')`, 3000, 100); };
const toasts = () => c.ev(`JSON.stringify([...document.querySelectorAll('[role=alert],[role=status]')].filter((e) => e.querySelector('button[aria-label=Close]')).map((e) => ({ role: e.getAttribute('role'), text: e.textContent.trim() })))`).then(JSON.parse);
const sheetText = () => c.ev(`document.querySelector('section[data-sheet]')?.innerText ?? ''`);

const NAME = "Flow demo (throwaway)";
const project = (await inv("list_projects")).find((p) => p.name === NAME);
if (!project) { console.log("SKIP the demo project is not there: run node tests/flow-demo.mjs first"); c.close(); process.exit(0); }
const brainDir = path.join(project.folder, ".kona", "brain");
let sessionId = null;
const note = path.join(brainDir, "sweep-note.md");
try {
  // 0. start from the welcome page whatever was open, then into the project
  await c.ev(`(() => { document.querySelectorAll('section button[aria-label^="Close"]').forEach((b) => b.click()); return true; })()`);
  await wait(400);
  await c.ev(`(() => { const b = [...document.querySelectorAll('header button')].find((x) => x.textContent.trim() === 'Kona'); if (b) b.click(); return true; })()`);
  await wait(800);
  ok("the welcome page shows the demo project", await c.waitFor(`document.body.innerText.includes(${JSON.stringify(NAME)})`, 8000, 200));
  const opened = await c.ev(`(() => { const card = [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Open').find((b) => { let e = b; for (let i = 0; i < 6 && e; i++, e = e.parentElement) if (e.textContent.includes(${JSON.stringify(NAME)}) && [...e.querySelectorAll('button')].filter((x) => x.textContent.trim() === 'Open').length === 1) return true; return false; }); if (!card) return false; card.click(); return true; })()`);
  ok("the demo project opens", opened && await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 15000, 200));

  // 1. the Board: two pages in the top bar, and the Flow page
  ok("the Board opens", await open("Board") && await c.waitFor(`document.body.innerText.includes('New ticket')`, 5000, 150));
  const heads = await c.ev(`JSON.stringify([...document.querySelectorAll('section[data-sheet] h1, section[data-sheet] h2')].map((h) => h.textContent.trim()))`);
  ok("the word Board is said once: in the top bar, and the page shows the project name", JSON.parse(heads).filter((h) => h === "Board").length === 1 && JSON.parse(heads).includes(NAME), heads);
  const tabs = await c.ev(`JSON.stringify([...document.querySelectorAll('section[data-sheet] [role=tab]')].map((b) => b.textContent.trim()))`);
  ok("the top bar has the two pages Kanban and Flow", tabs === JSON.stringify(["Kanban", "Flow"]), tabs);
  ok("the Kanban page shows the columns", /Backlog/.test(await sheetText()) && /In progress/.test(await sheetText()));
  ok("the Flow page opens", await clickText("Flow", "document.querySelector('section[data-sheet]')") && await c.waitFor(`document.body.innerText.includes('Chain')`, 4000, 150));
  const flow = await c.ev(`JSON.stringify({ header: !!document.querySelector('div.sticky.top-0.z-30'), lanes: [...document.querySelectorAll('[role=group][aria-label]')].map((g) => g.getAttribute('aria-label')), boxes: document.querySelectorAll('button[aria-label^="T-0"]').length, svg: !!document.querySelector('svg marker#flow-arrow') })`).then(JSON.parse);
  ok("the Flow page has the frozen header, a row for each worker, boxes and arrows", flow.header && flow.lanes.length >= 4 && flow.boxes >= 8 && flow.svg, JSON.stringify(flow));
  ok("tickets with no worker are in the row No worker yet", flow.lanes.includes("No worker yet"), flow.lanes.join(", "));
  const btn = await c.ev(`[...document.querySelectorAll('section[data-sheet] button')].map((b) => b.textContent.trim()).find((t) => t.startsWith('Done chains')) ?? null`);
  ok("the button for done chains reads as a state", btn === "Done chains: hidden" || btn === "Done chains: shown", btn);
  const shown0 = await c.ev(`document.querySelectorAll('button[aria-label^="T-0"]').length`);
  await clickStarts("Done chains");
  await wait(300);
  const shown1 = await c.ev(`document.querySelectorAll('button[aria-label^="T-0"]').length`);
  ok("pressing it shows the finished chain, and pressing again puts it away", shown1 > shown0 && (await clickStarts("Done chains")) && (await (async () => { await wait(300); return c.ev(`document.querySelectorAll('button[aria-label^="T-0"]').length`); })()) === shown0, `${shown0} -> ${shown1}`);
  const loose = await c.ev(`[...document.querySelectorAll('section[data-sheet] button')].some((b) => b.textContent.trim() === 'Suggest links')`);
  info("the Suggest links button is " + (loose ? "shown" : "not shown") + " (it shows while three or more unfinished tickets have no link)");

  // 2. a toast above a real dialog (the New ticket dialog), then close the dialog without saving
  await clickText("Kanban", "document.querySelector('section[data-sheet]')");
  await wait(300);
  ok("the New ticket dialog opens", await clickText("New ticket") && await c.waitFor(`!!document.querySelector('[role=dialog][aria-label="New ticket"]')`, 3000, 100));
  await c.ev(`window.dispatchEvent(new CustomEvent("kona-toast", { detail: { id: 77, text: "Seen above the dialog.", bad: true } })); true`);
  await wait(300);
  const over = await c.ev(`(() => { const e = [...document.querySelectorAll('[role=alert]')].find((x) => /above the dialog/.test(x.textContent)); if (!e) return 'no toast'; const r = e.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + 20, r.top + r.height / 2); return e.contains(hit) ? 'on top' : 'covered by ' + (hit?.className || hit?.tagName); })()`);
  ok("the toast is on top of the dialog", over === "on top", over);
  await clickText("Cancel");
  await wait(300);

  // 2b. a failed Save (a title that is too long) is a toast too, by the error variable of the dialog, and no ticket is made
  const countBefore = (await inv("list_tickets", { projectId: project.id })).length;
  await clickText("New ticket");
  await c.waitFor(`!!document.querySelector('[role=dialog][aria-label="New ticket"]')`, 3000, 100);
  await c.ev(`(() => { const el = document.querySelector('[role=dialog] input[aria-label="Title"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, 'x'.repeat(200)); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await wait(300);
  ok("Create ticket is pressed", await clickText("Create ticket"));
  await wait(1200);
  const t2b = await toasts();
  const dlg2b = await c.ev(`document.querySelector('[role=dialog][aria-label="New ticket"]')?.innerText ?? ''`);
  ok("the refusal is told in a toast", t2b.some((x) => x.role === "alert" && /too long/i.test(x.text)), JSON.stringify(t2b).slice(0, 160));
  ok("the words are not at the bottom of the dialog", !/too long/i.test(dlg2b));
  await clickText("Cancel");
  await wait(300);
  ok("no ticket was made", (await inv("list_tickets", { projectId: project.id })).length === countBefore);
  await c.ev(`[...document.querySelectorAll('[role=alert] button[aria-label=Close]')].forEach((b) => b.click()); true`);

  // 3. a real failure to start a session is a toast and not a line at the bottom of the dialog
  const acct = project.account;
  sessionId = await inv("start_session", { folder: project.folder, roleId: "frontend", accountId: acct, useVoice: false, ticketId: null, brainDigest: null, model: "haiku", mode: "plan", resume: null });
  await wait(1500);
  const card = await c.ev(`(() => { const b = document.querySelector('button[aria-label^="T-0004 "]'); if (!b) return false; b.click(); return true; })()`);
  ok("the ticket T-0004 opens in its dialog", card && await c.waitFor(`!!document.querySelector('[role=dialog][aria-label="Ticket T-0004"]')`, 3000, 100));
  const started = await clickStarts("Start session as");
  ok("the Start session button is pressed", started);
  await wait(1500);
  const t3 = await toasts();
  const dlgText = await c.ev(`document.querySelector('[role=dialog][aria-label="Ticket T-0004"]')?.innerText ?? ''`);
  ok("the failure is told in a toast", t3.some((x) => x.role === "alert" && /Could not start the session/.test(x.text)), JSON.stringify(t3));
  ok("the same words are not at the bottom of the dialog", !/Could not start the session/.test(dlgText));
  await c.ev(`document.querySelector('[role=alert] button[aria-label=Close]')?.click(); true`);
  await clickText("Close", "document.querySelector('[role=dialog]')");
  await wait(300);
  await closeSheet();
  await wait(500);

  // 4. the Brain refreshes by itself
  ok("the Brain opens, and its Notes page shows how many notes there are", await open("Brain") && await clickText("Notes", "document.querySelector('section[data-sheet]')") && await c.waitFor(`document.body.innerText.includes('of your notes')`, 5000, 150));
  const count = () => c.ev(`/(\\d+) of your notes/.exec(document.body.innerText)?.[1] ?? null`).then((x) => (x === null ? null : Number(x)));
  const base = await count();
  fs.mkdirSync(brainDir, { recursive: true });
  fs.writeFileSync(note, "---\ntitle: Sweep note\nkind: note\ndate: 2026-11-30\nsource: agent\n---\n# Sweep note\n\nA note put there from outside, to see the page refresh by itself.\n");
  const gained = await c.waitFor(`/(\\d+) of your notes/.exec(document.body.innerText)?.[1] === ${JSON.stringify(String((base ?? 0) + 1))}`, 9000, 300);
  ok("a note written from outside shows up by itself within a few seconds", gained, `${base} -> ${await count()}`);
  ok("it is in the list", await c.ev(`document.body.innerText.includes('Sweep note')`));
  // open it, then remove it from outside: the page goes back to the list and says so
  await c.ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Sweep note')); if (b) b.click(); return true; })()`);
  await wait(600);
  fs.rmSync(note);
  const gone = await c.waitFor(`/(\\d+) of your notes/.exec(document.body.innerText)?.[1] === ${JSON.stringify(String(base ?? 0))}`, 9000, 300);
  ok("a note removed from outside leaves the list by itself", gone, `${await count()}`);
  await wait(500);
  const t4 = await toasts();
  info("toasts after the removal: " + JSON.stringify(t4));
  ok("the removed note does not leave an empty editor open", await c.ev(`!document.querySelector('textarea')`));
  await closeSheet();
  await wait(500);

  // 5. Settings: Project and Worker pages, the table, a wide list
  ok("Settings opens (on the page it was left on)", await open("Settings") && await c.waitFor(`document.querySelector('section[data-sheet]')?.getAttribute('aria-label') === 'Settings'`, 5000, 150));
  const tabs5 = await c.ev(`JSON.stringify([...document.querySelectorAll('section[data-sheet] [role=tab]')].map((b) => b.textContent.trim()))`);
  ok("Settings has the pages Project and Worker", tabs5 === JSON.stringify(["Project", "Worker"]), tabs5);
  ok("the Worker page opens with a table", await clickText("Worker", "document.querySelector('section[data-sheet]')") && await c.waitFor(`!!document.querySelector('section[data-sheet] table')`, 4000, 150));
  const tbl = await c.ev(`JSON.stringify({ rows: document.querySelectorAll('section[data-sheet] tbody tr').length, head: [...document.querySelectorAll('section[data-sheet] thead th')].map((t) => t.textContent.trim()), groups: [...document.querySelectorAll('section[data-sheet] th[scope=colgroup]')].map((t) => t.textContent.trim()) })`).then(JSON.parse);
  ok("the table has a row for each worker, in groups, with Model, Effort, Permissions and Works in", tbl.rows >= 11 && ["Model", "Effort", "Permissions", "Works in"].every((h) => tbl.head.includes(h)) && tbl.groups.length >= 3, JSON.stringify(tbl));
  // open a list and measure it, then close it without choosing
  await c.ev(`document.querySelector('section[data-sheet] button[aria-label^="Effort of"]').click(); true`);
  await wait(300);
  const list = await c.ev(`(() => { const l = document.querySelector('[role=listbox]'); if (!l) return null; const r = l.getBoundingClientRect(); return JSON.stringify({ w: Math.round(r.width), hints: l.innerText.includes("Claude Code's own choice") }); })()`);
  ok("an open list is wide enough to show the hint under each choice", !!list && JSON.parse(list).w >= 330 && JSON.parse(list).hints, list);
  await c.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
  await wait(300);
  await closeSheet();

  // 6. a person's sheet has Chat, History, Skills and Tools, and no Set up (it moved to Settings, Worker)
  ok("a person opens in the sheet", await open("Kiki, Product"));
  const tabs6 = await c.ev(`JSON.stringify([...document.querySelectorAll('section[data-sheet] [role=tab]')].map((b) => b.textContent.trim()))`);
  ok("the tabs are Chat, History, Skills and Tools", tabs6 === JSON.stringify(["Chat", "History", "Skills", "Tools"]), tabs6);
  for (const tab of ["History", "Skills", "Tools", "Chat"]) { await c.ev(`(() => { const b = [...document.querySelectorAll('section[data-sheet] [role=tab]')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(tab)})); b?.click(); return true; })()`); await wait(500); ok(`the tab ${tab} draws`, (await sheetText()).length > 60); }
  await closeSheet();
} finally {
  try { fs.rmSync(note, { force: true }); } catch { /* none */ }
  try { if (sessionId) await inv("stop_session", { sessionId }); } catch { /* it has ended */ }
  await wait(1200);
  // back to the welcome page, where the test started
  await c.ev(`(() => { document.querySelectorAll('section button[aria-label^="Close"]').forEach((b) => b.click()); return true; })()`);
  await wait(400);
  await c.ev(`(() => { const b = [...document.querySelectorAll('header button')].find((x) => x.textContent.trim() === 'Kona' || x.getAttribute('aria-label')?.includes('Kona')); if (b) b.click(); return true; })()`);
  c.close();
}
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
