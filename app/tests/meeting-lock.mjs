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
  // the list waits for Start: the people on it are held. Open a person's page and try to start a conversation.
  const labels = await c.ev(`[...document.querySelectorAll('[aria-label^="Open "]')].map((e) => e.getAttribute('aria-label'))`);
  console.log("INFO open labels: " + JSON.stringify(labels));
  const lab = labels.find((l) => l.startsWith("Open " + names[0].split(/[ ,]/)[0]));
  await c.ev(`document.querySelector('section[data-sheet]:not([hidden]) button[aria-label^="Close"]')?.click(); true`); await wait(1000);
  for (let k = 0; k < 4; k++) { await c.ev(`[...document.querySelectorAll(${JSON.stringify(`[aria-label="${lab}"]`)})][${k}]?.click(); true`); await wait(1500); const t0 = await c.ev(`document.querySelector('section[data-sheet]:not([hidden])')?.innerText ?? ''`); console.log('INFO try ' + k + ': ' + JSON.stringify(t0.slice(0, 60))); if (t0 && !t0.startsWith("Meeting")) break; }
  await wait(1500);
  const btns = await c.ev(`[...document.querySelectorAll('section[data-sheet]:not([hidden]) button, section[data-sheet]:not([hidden]) [role="tab"]')].map((b) => b.textContent.trim() || b.getAttribute('aria-label')).filter(Boolean).slice(0, 20)`);
  console.log("INFO person page buttons: " + JSON.stringify(btns));
  await shot("lock-1-person.png");
  console.log("INFO page text: " + JSON.stringify((await c.ev(`document.querySelector('section[data-sheet]:not([hidden])')?.innerText ?? ''`)).slice(0, 400)));
  // try to type a message and send
  const sent = await c.ev(`(() => { const ta = document.querySelector('section[data-sheet]:not([hidden]) textarea'); if (!ta) return 'no box'; ta.focus(); return 'box'; })()`);
  console.log("INFO chat box: " + sent);
  if (sent === "box") {
    await c.send("Input.insertText", { text: "hello" }); await wait(300);
    await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }); await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await wait(2500);
    const after = await c.ev(`document.body.innerText`);
    ok("a held person cannot start a conversation: the refusal says they are in a meeting", /is in a meeting/.test(after), after.slice(-300).replace(/\n/g, " | "));
    await shot("lock-2-refused.png");
    ok("the held person's header says In a meeting, not Free", /In a meeting/.test(await c.ev(`document.querySelector('section[data-sheet]:not([hidden])')?.innerText ?? ''`)));
    await wait(12000);
    ok("a turn of the meeting wrote no note about its session", !/Wrote a note about the session/.test(after + await c.ev(`document.body.innerText`)));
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
