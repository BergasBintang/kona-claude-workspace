// A chain's own name on the Board's Flow page, in the REAL window (dev window with the test port): the chain gets the name of its first ticket at first and keeps it when that ticket's title is
// edited, a click on the name opens a box, Esc leaves it, Enter renames the chain in every ticket of it. One throwaway project with made-up tickets, no model, nothing spent; the project and its
// folder are removed again whatever happens. Screenshots go to SHOT_DIR when that is set.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
let failed = 0;
const ok = (name, v, detail = "") => { console.log((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).slice(0, 300) + "]" : "")); if (!v) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name) => { if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, name + ".png")); } };
const NAME = "kona-chain-rename";
const root = path.join(os.tmpdir(), `kona-chain-rename-${process.pid}`);
const folder = path.join(root, "project");
const BOX = `input[aria-label="The chain's name"]`;
const label = () => c.ev(`document.querySelector('[data-chain-name]')?.textContent ?? null`);
const code = (k) => (k === "Enter" ? 13 : 27);
const key = async (k) => { await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, windowsVirtualKeyCode: code(k) }); await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, windowsVirtualKeyCode: code(k) }); };
const openFlow = async () => {
  await c.waitFor(`[...document.querySelectorAll('h3')].some((e) => e.textContent.trim() === ${JSON.stringify(NAME)})`, 15000, 200);
  // the Open button of the throwaway project's card: the nearest ancestor that names the project and holds exactly one Open button (it stays off until the welcome page has asked about other windows)
  await c.waitFor(`(() => { const opens = [...document.querySelectorAll('button')].filter((x) => x.textContent.trim() === 'Open'); for (const b of opens) { let n = b.parentElement; for (let k = 0; k < 8 && n; k++, n = n.parentElement) { if (n.innerText && n.innerText.includes(${JSON.stringify(NAME)})) { if ([...n.querySelectorAll('button')].filter((x) => x.textContent.trim() === 'Open').length === 1 && !b.disabled) { b.click(); return true; } break; } } } return false; })()`, 15000, 300);
  await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200);
  await c.ev(`document.querySelector('[aria-label="Open Board"]')?.click(); true`);
  await c.waitFor(`document.body.innerText.includes('New ticket')`, 8000, 150);
  await c.ev(`[...document.querySelectorAll('section[data-sheet] [role=tab]')].find((b) => b.textContent.trim() === 'Flow')?.click(); true`);
  const got = await c.waitFor(`!!document.querySelector('[data-chain-name]')`, 8000, 150);
  if (!got) console.log('DEBUG', await c.ev(`JSON.stringify({h3: [...document.querySelectorAll('h3')].map((e) => e.textContent.trim()).slice(0, 20), tabs: [...document.querySelectorAll('[role=tab]')].map((e) => e.textContent.trim()), tickets: document.querySelectorAll('button[data-ticket]').length, body: document.body.innerText.slice(0, 300)})`));
  return got;
};
let id = null;
try {
  const before = await invoke("list_projects");
  const account = before.find((p) => p.account)?.account ?? null;
  if (!account) { console.log("SKIP no project with an account to borrow"); process.exit(0); }
  for (const p of before) if (p.name === NAME) await invoke("remove_project", { id: p.id });
  fs.mkdirSync(folder, { recursive: true });
  id = (await invoke("add_project", { folder, name: NAME, account })).project.id;
  const mk = (title, extra = {}) => invoke("create_ticket", { projectId: id, new: { title, description: "A made-up ticket.", own_copy: "no", status: "ready", ...extra } });
  const t2 = await mk("Retest Rasionalisasi PTN");
  const t1 = await mk("TMB QR folder: retest every step and compare with the earlier results and the LMS", { hands_off_to: [t2.id] });
  const loose = await mk("A ticket with no arrow");
  await c.send("Page.reload");
  await wait(1500);
  ok("the welcome page is back", await c.waitFor("document.body.innerText.includes('Welcome to Kona')", 20000, 200));
  ok("the Flow page has a chain name to click", await openFlow());
  const first = await label();
  ok("the chain is named after its first ticket, cut at a word", first.startsWith("TMB QR folder: retest every step") && first.length <= 80 && !first.endsWith("LMS"), first);
  ok("the ticket with no arrow has no chain name", await c.ev(`document.querySelectorAll('[data-chain-name]').length === 1`));
  await shot("chain-rename-1-before");

  // editing the first ticket's title does not rename the chain
  await invoke("update_ticket", { projectId: id, id: t1.id, patch: { title: "Something else entirely" } });
  const again = await invoke("list_tickets", { projectId: id });
  ok("the name is written in both tickets of the chain and not in the loose one", again.find((t) => t.id === t1.id).workflow === first && again.find((t) => t.id === t2.id).workflow === first && again.find((t) => t.id === loose.id).workflow === "", again.map((t) => t.workflow).join(" | "));
  await c.send("Page.reload"); await wait(1500);
  ok("the Flow page is back", await openFlow());
  ok("after the title of the first ticket changed, the chain keeps its name", (await label()) === first, await label());

  // click: a box opens with the name, Esc leaves it with nothing changed
  await c.ev(`document.querySelector('[data-chain-name]').click(); true`);
  ok("a click on the name opens a box with the name in it", await c.waitFor(`document.querySelector(${JSON.stringify(BOX)})?.value === ${JSON.stringify(first)}`, 3000, 100));
  await shot("chain-rename-2-box");
  await key("Escape"); await wait(300);
  ok("Esc closes the box and the name is as it was", (await c.ev(`!document.querySelector(${JSON.stringify(BOX)})`)) && (await label()) === first, await label());

  // type a new name and press Enter
  const next = "Retest TMB and Rasionalisasi PTN";
  await c.ev(`document.querySelector('[data-chain-name]').click(); true`);
  await c.waitFor(`!!document.querySelector(${JSON.stringify(BOX)})`, 3000, 100);
  await c.send("Input.insertText", { text: next }); // the box selects its text when it opens, so this replaces it
  await key("Enter");
  ok("Enter shows the new name on the page", await c.waitFor(`document.querySelector('[data-chain-name]')?.textContent === ${JSON.stringify(next)}`, 5000, 150), await label());
  const after = await invoke("list_tickets", { projectId: id });
  ok("both tickets of the chain carry the new name and the loose one still has none", after.find((t) => t.id === t1.id).workflow === next && after.find((t) => t.id === t2.id).workflow === next && after.find((t) => t.id === loose.id).workflow === "", after.map((t) => t.workflow).join(" | "));
  ok("the history of a ticket says who named the chain", after.find((t) => t.id === t1.id).history.some((h) => h.includes(`chain named "${next}" by the owner`)), after.find((t) => t.id === t1.id).history.slice(-2).join(" / "));
  await shot("chain-rename-3-after");
} catch (e) {
  ok("the check ran to the end", false, e?.message ?? e);
  await shot("chain-rename-failed");
} finally {
  try { if (id) await invoke("remove_project", { id }); } catch { /* gone already */ }
  fs.rmSync(root, { recursive: true, force: true });
  ok("the throwaway folder is gone", !fs.existsSync(root));
  c.close();
}
console.log(failed === 0 ? "ALL PASSED" : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
