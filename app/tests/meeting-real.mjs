// A REAL meeting in the real window (decision 78, as changed on 2026-12-15): the owner asks a question, the secretary (Kupa) proposes who to call, the owner presses Start, the people talk in
// rounds in one chat, the secretary writes the minutes, and when there is work the owner makes the chain with one button. It SPENDS PLAN (about ten short turns on Haiku: some tens of cents)
// and runs only with the owner's word: set MOCK_TEST_RUN=1. It needs the DEVELOPMENT window (the Haiku switch `kona.meeting.model` is compiled out of releases), started with
// WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223 and no other window of yours open. It adds ONE throwaway project (a tiny folder in the temp folder) and removes the project,
// its folder and the Claude transcripts of its sessions again, whatever happens.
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
const NAME = "kona-meeting-probe";
const root = path.join(os.tmpdir(), `kona-meeting-${process.pid}`);
const proj = path.join(root, "project");
const slug = (p) => p.replace(/[^A-Za-z0-9]/g, "-");
const before = await invoke("list_projects");
let account = null, projectId = null;
const sheet = `section[data-sheet]:not([hidden])`;
const shot = async (n) => { if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, n)); } };
const text = () => c.ev(`document.querySelector('${sheet}')?.innerText ?? ''`);
const click = (label, scope = sheet) => c.ev(`(() => { const b = [...document.querySelectorAll('${scope} button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
const status = () => text();

const QUESTION = "This small project has no README and no way to run its checks. Find out what is missing for a newcomer to run it, and say what work has to happen, and in what order.";
try {
  fs.mkdirSync(path.join(proj, "src"), { recursive: true });
  fs.writeFileSync(path.join(proj, "package.json"), JSON.stringify({ name: "tiny-app", version: "0.0.1", scripts: { start: "node src/index.js" } }, null, 2));
  fs.writeFileSync(path.join(proj, "src", "index.js"), "console.log('hello');\n");
  for (const a of await invoke("list_accounts")) { if (process.env.ACCOUNT && a.label !== process.env.ACCOUNT) continue; if ((await invoke("account_status", { id: a.id })).logged_in) { account = a; break; } }
  if (!account) throw new Error("no signed-in account");
  projectId = (await invoke("add_project", { folder: proj, name: NAME, account: account.id })).project.id;
  await c.ev(`localStorage.setItem('kona.meeting.model', 'haiku'); true`);
  await c.send("Page.reload"); await wait(1500);
  await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); return !!b && !b.disabled; })()`, 20000, 300);
  await c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); [...t.closest('.px-card').querySelectorAll('button')].find((x) => x.textContent.trim() === 'Open').click(); return true; })()`);
  await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200);
  await c.ev(`document.querySelector('[aria-label="Open Meeting"]')?.click(); true`);
  await c.waitFor(`!!document.querySelector('${sheet} textarea[aria-label="What should the meeting find out?"]')`, 8000, 200);
  ok("the Meeting page opens on the question, with no Workflows tab", !(await text()).includes("Workflows") && (await text()).includes("in the chair"));
  await shot("meeting-1-ask.png");

  // ---- 1. ask, and the secretary proposes who to call
  await c.ev(`document.querySelector('${sheet} textarea').focus(); true`);
  await c.send("Input.insertText", { text: QUESTION }); await wait(200);
  ok("Ask who to call is pressed", await click("Ask who to call"));
  const listed = await c.waitFor(`!!document.querySelector('${sheet} [aria-label="Who would be called"]') || /not the JSON|could not be read|Stopped/.test(document.querySelector('${sheet}')?.innerText ?? '')`, 150000, 1000);
  const names = await c.ev(`[...document.querySelectorAll('${sheet} [aria-label="Who would be called"] li b')].map((e) => e.textContent.trim())`);
  ok("the secretary proposes a list of people with reasons", listed && Array.isArray(names) && names.length >= 1 && names.length <= 5, JSON.stringify(names));
  ok("nothing has started: the list waits for the owner (no turn has been spoken)", (await text()).includes("Start the meeting") && (await c.ev(`document.querySelectorAll('${sheet} [data-turn]').length`)) === 0);
  await shot("meeting-2-list.png");
  // keep the cost small: two people are enough for the test
  while ((await c.ev(`document.querySelectorAll('${sheet} [aria-label="Who would be called"] li').length`)) > 2) { await c.ev(`document.querySelector('${sheet} [aria-label="Who would be called"] li button').click(); true`); await wait(300); }
  ok("Start the meeting is pressed", await click("Start the meeting"));
  await wait(3000);
  await shot("meeting-2b-running.png");

  // ---- 2. rounds, then the end
  const done = await c.waitFor(`/Finished|Waiting for your answer|The meeting stopped|Stopped/.test(document.querySelector('${sheet}')?.innerText ?? '')`, 900000, 2000);
  let st = await status();
  if (/Waiting for your answer/.test(st)) { await shot("meeting-3-more.png"); ok("the limit asks for one more round", await click("One more round")); await c.waitFor(`/Finished|Stopped/.test(document.querySelector('${sheet}')?.innerText ?? '')`, 900000, 2000); st = await status(); }
  ok("the meeting finishes", done && /Finished/.test(st), st);
  const said = await c.ev(`document.querySelectorAll('${sheet} [data-turn="say"]').length`);
  const chair = await c.ev(`document.querySelectorAll('${sheet} [data-turn="chair"]').length`);
  ok("people spoke in the one chat, and the chair summed up", said >= 2 && chair >= 1, `${said} turns by people, ${chair} by the chair`);
  ok("the rounds have their marks", (await text()).includes("Round 1: findings"));
  ok("the minutes are written", await c.ev(`!!document.querySelector('${sheet} [aria-label="The minutes"]')`));
  await shot("meeting-4-result.png");

  // ---- 3. the result: a chain is made with one button
  const hasChain = await c.ev(`!!document.querySelector('${sheet} [aria-label="The chain"]')`);
  ok("the result is a chain of tickets (there is work to do here)", hasChain, hasChain ? "" : (await text()).slice(-400));
  if (hasChain) {
    const steps = await c.ev(`document.querySelectorAll('${sheet} [data-chain-step]').length`);
    ok("no ticket exists before the button is pressed", (await invoke("list_tickets", { projectId })).length === 0);
    ok("Not now is pressed", await click("Not now"));
    await wait(500);
    ok("after Not now no ticket exists, and Make the chain is still offered", (await invoke("list_tickets", { projectId })).length === 0 && (await c.ev(`[...document.querySelectorAll('${sheet} [aria-label="The chain"] button')].map((b) => b.textContent.trim()).join('|')`)) === "Make the chain");
    await shot("meeting-4b-declined.png");
    ok("Make the chain is pressed", await click("Make the chain"));
    await c.waitFor(`/Made\\./.test(document.querySelector('${sheet}')?.innerText ?? '')`, 20000, 300);
    const tix = await invoke("list_tickets", { projectId });
    ok("one ticket for every step", tix.length === steps, `${tix.length} tickets, ${steps} steps`);
    const shownTitles = await c.ev(`[...document.querySelectorAll('${sheet} [data-chain-step] b')].map((e) => e.textContent.trim())`);
    ok("the ticket numbers follow the order of the steps", JSON.stringify([...tix].sort((x, y) => x.id.localeCompare(y.id)).map((t) => t.title)) === JSON.stringify(shownTitles), JSON.stringify(tix.map((t) => [t.id, t.title])));
    const byId = Object.fromEntries(tix.map((t) => [t.id, t]));
    const linked = tix.filter((t) => t.hands_off_to.length === 1).length;
    ok("each ticket but the last hands off to the next one", linked === steps - 1 && tix.every((t) => t.hands_off_to.every((n) => byId[n])), `${linked} of ${steps - 1} links`);
    ok("the tickets carry the chain's name and a worker", tix.every((t) => t.workflow && t.role), JSON.stringify(tix.map((t) => [t.id, t.role, t.workflow])));
    ok("the numbers are shown on the steps", await c.ev(`[...document.querySelectorAll('${sheet} [data-chain-step]')].every((e) => /T-\\d+/.test(e.innerText))`));
    await shot("meeting-5-chain-made.png");
    // ---- 4. the owner writes more after the meeting ended: the same people talk one more round, new minutes
    const turnsBefore = await c.ev(`document.querySelectorAll('${sheet} [data-turn="say"]').length`);
    ok("the box to write more is still there after the meeting", await c.ev(`!!document.querySelector('${sheet} textarea[aria-label="Say something to the meeting"]')`));
    await c.ev(`document.querySelector('${sheet} textarea[aria-label="Say something to the meeting"]').focus(); true`);
    await c.send("Input.insertText", { text: "One more thing: the owner does not want git or lint, only the test, the Node version and the README." }); await wait(200);
    ok("Send to the meeting is pressed", await c.ev(`(() => { const b = document.querySelector('${sheet} button[aria-label="Send to the meeting"]'); if (!b || b.disabled) return false; b.click(); return true; })()`));
    await wait(2500);
    const again = await c.waitFor(`/Finished|Stopped/.test(document.querySelector('${sheet}')?.innerText ?? '') && document.querySelectorAll('${sheet} [data-turn="say"]').length > ${turnsBefore}`, 600000, 2000);
    ok("the people talked again and the meeting finished again", again, await status());
    ok("the new minutes are shown", await c.ev(`!!document.querySelector('${sheet} [aria-label="The minutes"]')`));
    await shot("meeting-6-followup.png");
    ok("the History tab is opened", await c.ev(`(() => { const b = [...document.querySelectorAll('${sheet} [role="tab"]')].find((x) => x.textContent.trim().startsWith("History")); if (!b) return false; b.click(); return true; })()`));
    await wait(500);
    ok("the history page lists the meeting with its result", await c.ev(`(() => { const t = document.querySelector('${sheet} [aria-label="Past meetings"]')?.innerText ?? ''; return t.includes('README') && /Chain|Nothing/.test(t); })()`), await c.ev(`document.querySelector('${sheet} [aria-label="Past meetings"]')?.innerText ?? ''`));
    await shot("meeting-7-history.png");
  }
} catch (e) { console.log("FAIL the test stopped: " + String(e.stack ?? e).slice(0, 700)); failed++; }
finally {
  try { await c.ev(`localStorage.removeItem('kona.meeting.model'); true`); } catch {}
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch (e) { console.log("could not remove the project: " + e); }
  try { const dir = path.join(account?.config_dir ?? path.join(os.homedir(), ".claude"), "projects"); for (const n of fs.readdirSync(dir)) if (n.toLowerCase().includes(slug(proj).toLowerCase())) fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } catch {}
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  try { const f = await invoke("list_projects"); ok("the project list is as it was, and the folder is gone", JSON.stringify(f.map((p) => p.id)) === JSON.stringify(before.map((p) => p.id)) && !fs.existsSync(root)); } catch {}
  try { await c.send("Page.reload"); } catch {}
  c.close();
}
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
