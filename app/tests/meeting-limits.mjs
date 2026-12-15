// The limits of a REAL meeting in the real window (decision 78, changed on 2026-12-15): when the rounds run out and the secretary still wants more, the owner is asked for ONE more round
// each time, never more than five rounds in all; the owner can call a person by name; End the meeting drops the one who is talking and gets the minutes. It SPENDS PLAN (about fifteen short
// turns on Haiku, one person in the room) and runs only with the owner's word: set MOCK_TEST_RUN=1. It needs the DEVELOPMENT window (the switches `kona.meeting.model`, `.limit` and `.more`
// are compiled out of releases), started with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223 and no other window of yours open. One throwaway project, removed again.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";

if (process.env.MOCK_TEST_RUN !== "1") { console.log("SKIP: this test spends plan. Set MOCK_TEST_RUN=1 to run it."); process.exit(0); }
const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (name, v, detail = "") => { console.log((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + detail + "]" : "")); if (!v) failed++; };
const NAME = "kona-meeting-limits";
const root = path.join(os.tmpdir(), `kona-meeting-limits-${process.pid}`);
const proj = path.join(root, "project");
const slug = (p) => p.replace(/[^A-Za-z0-9]/g, "-");
const before = await invoke("list_projects");
let account = null;
const sheet = `section[data-sheet]:not([hidden])`;
const shot = async (n) => { if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, n)); } };
const text = () => c.ev(`document.querySelector('${sheet}')?.innerText ?? ''`);
const click = (label) => c.ev(`(() => { const b = [...document.querySelectorAll('${sheet} button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)} || x.getAttribute('aria-label') === ${JSON.stringify(label)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
const has = (re) => c.ev(`${re}.test(document.querySelector('${sheet}')?.innerText ?? '')`);
const rounds = async () => (await c.ev(`[...new Set([...document.querySelectorAll('${sheet} [role=log] .font-bold')].map((e) => e.textContent.trim()).filter((t) => /^Round \\d/.test(t)))]`));

/** ask a question and start the meeting with ONE person in the room (the first on the list) */
async function askAndStart(question) {
  await c.waitFor(`!!document.querySelector('${sheet} textarea[aria-label="What should the meeting find out?"]')`, 8000, 200);
  await c.ev(`document.querySelector('${sheet} textarea').focus(); true`);
  await c.send("Input.insertText", { text: question }); await wait(200);
  await click("Ask who to call");
  const listed = await c.waitFor(`!!document.querySelector('${sheet} [aria-label="Who would be called"]')`, 150000, 1000);
  if (!listed) throw new Error("no list: " + (await text()).slice(0, 300));
  while ((await c.ev(`document.querySelectorAll('${sheet} [aria-label="Who would be called"] li').length`)) > 1) { await c.ev(`document.querySelector('${sheet} [aria-label="Who would be called"] li:last-child button').click(); true`); await wait(300); }
  const who = (await c.ev(`document.querySelector('${sheet} [aria-label="Who would be called"] li b').textContent`)).split(",")[0].trim();
  await click("Start the meeting");
  return who;
}

try {
  fs.mkdirSync(path.join(proj, "src"), { recursive: true });
  fs.writeFileSync(path.join(proj, "package.json"), JSON.stringify({ name: "tiny-app", version: "0.0.1", scripts: { start: "node src/index.js" } }, null, 2));
  fs.writeFileSync(path.join(proj, "src", "index.js"), "console.log('hello');\n");
  for (const a of await invoke("list_accounts")) { if (process.env.ACCOUNT && a.label !== process.env.ACCOUNT) continue; if ((await invoke("account_status", { id: a.id })).logged_in) { account = a; break; } }
  if (!account) throw new Error("no signed-in account");
  await invoke("add_project", { folder: proj, name: NAME, account: account.id });
  await c.ev(`localStorage.setItem('kona.meeting.model', 'haiku'); localStorage.setItem('kona.meeting.limit', '1'); localStorage.setItem('kona.meeting.more', '1'); true`);
  await c.send("Page.reload"); await wait(1500);
  await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); return !!b && !b.disabled; })()`, 20000, 300);
  await c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); [...t.closest('.px-card').querySelectorAll('button')].find((x) => x.textContent.trim() === 'Open').click(); return true; })()`);
  await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200);
  await c.ev(`document.querySelector('[aria-label="Open Meeting"]')?.click(); true`);

  // ---- A. the secretary always wants more: one round at a time, five at the most
  const who = await askAndStart("In one sentence each: what does src/index.js do, and is the package name fine?");
  let asked = 0, called = false;
  for (let guard = 0; guard < 8; guard++) {
    const more = await c.waitFor(`/people still disagree|Finished|Stopped/.test(document.querySelector('${sheet}')?.innerText ?? '')`, 300000, 1500);
    if (!more || !(await has("/people still disagree/"))) break;
    asked++;
    const t = await text();
    if (asked === 1) { ok("after the first round the owner is asked for one more, in plain words", /1 round is done, and people still disagree/.test(t), t.match(/\d rounds? (is|are) done[^\n]*/)?.[0] ?? ""); await shot("limits-1-more.png"); }
    if (asked === 2 && !called) { called = true; await c.ev(`document.querySelector('${sheet} textarea[aria-label="Say something to the meeting"]').focus(); true`); await c.send("Input.insertText", { text: `${who}, answer in one short sentence only.` }); await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }); await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }); await wait(400); ok("the owner calls the person by name", await has(`/${who} will speak next/`)); }
    await click("One more round");
    await wait(1500);
  }
  const finished = await c.waitFor(`/Finished|Stopped/.test(document.querySelector('${sheet}')?.innerText ?? '')`, 300000, 1500);
  const marks = await rounds();
  ok("the owner was asked four times (after round 1, 2, 3 and 4), never a fifth", asked === 4, `asked ${asked} times`);
  ok("the meeting stops at five rounds and writes the minutes", finished && (await has("/Finished/")) && marks.length === 5, JSON.stringify(marks));
  ok("the owner's words and the called person's extra turn are in the chat", (await c.ev(`document.querySelectorAll('${sheet} [role=log] .bg-surface-3').length`)) >= 1 && (await c.ev(`document.querySelectorAll('${sheet} [data-turn="say"]').length`)) >= 6, String(await c.ev(`document.querySelectorAll('${sheet} [data-turn="say"]').length`)));
  await shot("limits-2-five-rounds.png");

  // ---- B. End the meeting while somebody is talking: the minutes are still written
  await c.ev(`localStorage.setItem('kona.meeting.limit', '3'); localStorage.removeItem('kona.meeting.more'); true`);
  await click("New meeting");
  await askAndStart("Is the file src/index.js written in plain JavaScript? One word is enough.");
  await c.waitFor(`!!document.querySelector('${sheet} [role=status][aria-label$="is working"]') && /Round 1/.test(document.querySelector('${sheet}')?.innerText ?? '')`, 120000, 500);
  ok("End the meeting is pressed while the person is working", await click("End the meeting"));
  const ended = await c.waitFor(`/Finished|Stopped/.test(document.querySelector('${sheet}')?.innerText ?? '')`, 240000, 1500);
  ok("the secretary still writes the minutes", ended && (await has("/Finished/")) && (await c.ev(`!!document.querySelector('${sheet} [aria-label="The minutes"]')`)), (await text()).slice(-300));
  await shot("limits-3-ended.png");
} catch (e) { console.log("FAIL the test stopped: " + String(e.stack ?? e).slice(0, 700)); failed++; }
finally {
  try { await c.ev(`['model', 'limit', 'more'].forEach((k) => localStorage.removeItem('kona.meeting.' + k)); true`); } catch {}
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch (e) { console.log("could not remove the project: " + e); }
  try { const dir = path.join(account?.config_dir ?? path.join(os.homedir(), ".claude"), "projects"); for (const n of fs.readdirSync(dir)) if (n.toLowerCase().includes(slug(proj).toLowerCase())) fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } catch {}
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  try { const f = await invoke("list_projects"); ok("the project list is as it was, and the folder is gone", JSON.stringify(f.map((p) => p.id)) === JSON.stringify(before.map((p) => p.id)) && !fs.existsSync(root)); } catch {}
  try { await c.send("Page.reload"); } catch {}
  c.close();
}
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
