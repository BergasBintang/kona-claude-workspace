// What chain-rename.mjs left open, in the REAL window (dev window with the test port): the chain's note moves with the rename (title, id, its lines), the rename box and the name fit a narrow window,
// and Esc in the box leaves a focused ticket alone. One throwaway project with made-up tickets and one made-up note, no model, nothing spent; the project and its folder are removed again
// whatever happens. Screenshots go to SHOT_DIR when that is set.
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
const NAME = "kona-chain-rename-more";
const root = path.join(os.tmpdir(), `kona-chain-rename-more-${process.pid}`);
const folder = path.join(root, "project");
const BOX = `input[aria-label="The chain's name"]`;
const label = () => c.ev(`document.querySelector('[data-chain-name]')?.textContent ?? null`);
const key = async (k) => { const v = k === "Enter" ? 13 : 27; await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, windowsVirtualKeyCode: v }); await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, windowsVirtualKeyCode: v }); };
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/g, ""); // the same as `slug` in mcp.rs
const size = (w, h) => c.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
const openFlow = async () => {
  await c.waitFor(`[...document.querySelectorAll('h3')].some((e) => e.textContent.trim() === ${JSON.stringify(NAME)})`, 15000, 200);
  await c.waitFor(`(() => { const opens = [...document.querySelectorAll('button')].filter((x) => x.textContent.trim() === 'Open'); for (const b of opens) { let n = b.parentElement; for (let k = 0; k < 8 && n; k++, n = n.parentElement) { if (n.innerText && n.innerText.includes(${JSON.stringify(NAME)})) { if ([...n.querySelectorAll('button')].filter((x) => x.textContent.trim() === 'Open').length === 1 && !b.disabled) { b.click(); return true; } break; } } } return false; })()`, 15000, 300);
  await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200);
  await c.ev(`document.querySelector('[aria-label="Open Board"]')?.click(); true`);
  await c.waitFor(`document.body.innerText.includes('New ticket')`, 8000, 150);
  await c.ev(`[...document.querySelectorAll('section[data-sheet] [role=tab]')].find((b) => b.textContent.trim() === 'Flow')?.click(); true`);
  return c.waitFor(`!!document.querySelector('[data-chain-name]')`, 8000, 150);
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
  await mk("TMB QR folder: retest every step and compare with the earlier results and the LMS", { hands_off_to: [t2.id] });
  const first = (await invoke("list_tickets", { projectId: id })).find((t) => t.id === t2.id).workflow || "";
  // the chain's note as Kona makes it (agent-made, never edited by the owner) under the id its name makes. The name is written when the Board first lists the tickets, so list them first.
  const named = (await invoke("list_tickets", { projectId: id })).find((t) => t.id === t2.id).workflow;
  ok("the chain has its name before anything is drawn", named.startsWith("TMB QR folder: retest every step"), named);
  const oldId = slug(`chain ${named}`);
  await invoke("brain_save", { projectId: id, id: oldId, text: `---\ntitle: Chain: ${named}\nkind: topic\ndate: 2026-12-21\nsource: agent\n---\n# Chain: ${named}\n\nThe one note of this chain.\n\n## Findings\n- T-0001: the footer is missing.\n` });
  await c.send("Page.reload");
  await wait(1500);
  ok("the welcome page is back", await c.waitFor("document.body.innerText.includes('Welcome to Kona')", 20000, 200));
  ok("the Flow page is open", await openFlow());

  // Esc in the box leaves a focused ticket alone
  await c.ev(`document.querySelector('button[data-ticket]').click(); true`);
  ok("a click on a ticket focuses it", await c.waitFor(`document.querySelector('button[data-ticket]')?.dataset.state === 'focus'`, 3000, 100));
  const focusedId = await c.ev(`document.querySelector('button[data-ticket][data-state="focus"]')?.dataset.ticket ?? null`);
  await c.ev(`document.querySelector('[data-chain-name]').click(); true`);
  await c.waitFor(`!!document.querySelector(${JSON.stringify(BOX)})`, 3000, 100);
  await key("Escape"); await wait(300);
  ok("Esc closes the box", await c.ev(`!document.querySelector(${JSON.stringify(BOX)})`));
  const stillFocused = await c.ev(`document.querySelector('button[data-ticket][data-state="focus"]')?.dataset.ticket ?? null`);
  console.log(`INFO focused ticket before Esc: ${focusedId}, after: ${stillFocused}`);
  ok("Esc in the box leaves the focused ticket focused", stillFocused === focusedId, `${focusedId} -> ${stillFocused}`);
  await c.ev(`document.querySelector('[data-ticket]')?.closest('div[class*="overflow-auto"]')?.click(); true`); // empty space lets go of the focus

  // narrow windows: the name and the box stay inside the window
  for (const w of [700, 390]) {
    await size(w, 800); await wait(600);
    ok(`at ${w}px wide the name starts inside the window and the page does not scroll sideways (the chain's own area scrolls)`, await c.ev(`(() => { const b = document.querySelector('[data-chain-name]'); if (!b) return false; const r = b.getBoundingClientRect(); return r.left >= 0 && r.left < window.innerWidth - 40 && document.documentElement.scrollWidth <= window.innerWidth + 1; })()`), await c.ev(`JSON.stringify({ inner: window.innerWidth, scroll: document.documentElement.scrollWidth, r: document.querySelector('[data-chain-name]')?.getBoundingClientRect().right })`));
    await c.ev(`document.querySelector('[data-chain-name]').click(); true`);
    await c.waitFor(`!!document.querySelector(${JSON.stringify(BOX)})`, 3000, 100);
    ok(`at ${w}px wide the box is inside the window`, await c.ev(`(() => { const r = document.querySelector(${JSON.stringify(BOX)})?.getBoundingClientRect(); return !!r && r.left >= 0 && r.right <= window.innerWidth + 1; })()`), await c.ev(`JSON.stringify(document.querySelector(${JSON.stringify(BOX)})?.getBoundingClientRect())`));
    await shot(`chain-rename-more-${w}`);
    await key("Escape"); await wait(200);
  }
  await c.send("Emulation.clearDeviceMetricsOverride"); await wait(500);

  // the note follows the rename
  const next = "Retest TMB and Rasionalisasi PTN";
  await c.ev(`document.querySelector('[data-chain-name]').click(); true`);
  await c.waitFor(`!!document.querySelector(${JSON.stringify(BOX)})`, 3000, 100);
  await c.send("Input.insertText", { text: next });
  await key("Enter");
  ok("the new name is on the page", await c.waitFor(`document.querySelector('[data-chain-name]')?.textContent === ${JSON.stringify(next)}`, 5000, 150), await label());
  const notes = (await invoke("brain_load", { projectId: id })).notes;
  const newId = slug(`chain ${next}`);
  const moved = notes.find((n) => n.id === newId);
  ok("the old note is gone", !notes.some((n) => n.id === oldId), notes.map((n) => n.id).join(", "));
  ok("the note is there under the new name, with the new title and its lines", !!moved && moved.text.includes(`title: Chain: ${next}`) && moved.text.includes(`# Chain: ${next}`) && moved.text.includes("the footer is missing"), moved?.text.slice(0, 200));
  ok("it is still the one note of the chain (no second chain note)", notes.filter((n) => n.id.startsWith("chain-")).length === 1, notes.map((n) => n.id).join(", "));
} catch (e) {
  ok("the check ran to the end", false, e?.message ?? e);
  await shot("chain-rename-more-failed");
} finally {
  try { await c.send("Emulation.clearDeviceMetricsOverride"); } catch { /* fine */ }
  try { if (id) await invoke("remove_project", { id }); } catch { /* gone already */ }
  fs.rmSync(root, { recursive: true, force: true });
  ok("the throwaway folder is gone", !fs.existsSync(root));
  c.close();
}
console.log(failed === 0 ? "ALL PASSED" : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
