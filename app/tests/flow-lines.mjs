// The Board's Flow page after the line changes of 2026-12-04, in the REAL window (dev window with the test port): a line that skips a ticket in the same row goes round it, and the lines
// out of one ticket (and into one) have their own places on its side. It adds ONE throwaway project with made-up tickets, calls no model and spends nothing, and removes the
// project and its folder again whatever happens. Screenshots go to SHOT_DIR when that is set.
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
const NAME = "kona-flow-lines";
const root = path.join(os.tmpdir(), `kona-flow-lines-${process.pid}`);
const folder = path.join(root, "project");
try {
  const before = await invoke("list_projects");
  const account = before.find((p) => p.account)?.account ?? null;
  if (!account) { console.log("SKIP no project with an account to borrow"); process.exit(0); }
  for (const p of before) if (p.name === NAME) await invoke("remove_project", { id: p.id });
  fs.mkdirSync(folder, { recursive: true });
  const id = (await invoke("add_project", { folder, name: NAME, account })).project.id;
  const mk = (title, extra = {}) => invoke("create_ticket", { projectId: id, new: { title, description: "A made-up ticket.", own_copy: "no", status: "ready", ...extra } });
  // the third is last; the two second ones hand to it; the first hands to both of them and straight to the third (the line that skips them)
  const t3 = await mk("Third ticket");
  const t2 = await mk("Second ticket", { hands_off_to: [t3.id] });
  const t2b = await mk("Another second ticket", { hands_off_to: [t3.id] });
  const t1 = await mk("First ticket", { hands_off_to: [t2.id, t2b.id, t3.id] });
  await c.send("Page.reload");
  await wait(1500);
  ok("the welcome page is back", await c.waitFor("document.body.innerText.includes('Welcome to Kona')", 20000, 200));
  ok("the project opens", await c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); if (!b || b.disabled) return false; b.click(); return true; })()`));
  ok("it is the throwaway project that is open", await c.waitFor(`document.querySelector('header')?.innerText.includes(${JSON.stringify(NAME)})`, 10000, 200));
  ok("the office is drawn", await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200));
  await c.ev(`document.querySelector('[aria-label="Open Board"]')?.click(); true`);
  ok("the Board opens", await c.waitFor(`document.body.innerText.includes('New ticket')`, 8000, 150));
  await c.ev(`[...document.querySelectorAll('section[data-sheet] [role=tab]')].find((b) => b.textContent.trim() === 'Flow')?.click(); true`);
  ok("the Flow page draws the four tickets and their five lines", await c.waitFor(`document.querySelectorAll('button[data-ticket]').length === 4 && document.querySelectorAll('path[data-edge]').length === 5`, 8000, 150), String(await c.ev(`document.querySelectorAll('path[data-edge]').length`)));
  await wait(600);
  const ids = [t1.id, t2.id, t2b.id, t3.id];
  const keys = [`${t1.id}>${t2.id}`, `${t1.id}>${t2b.id}`, `${t1.id}>${t3.id}`, `${t2.id}>${t3.id}`, `${t2b.id}>${t3.id}`];
  const g = await c.ev(`(() => {
    const box = (tid) => { const b = document.querySelector('button[data-ticket="' + tid + '"]'); return { x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight }; };
    const boxes = Object.fromEntries(${JSON.stringify(ids)}.map((i) => [i, box(i)]));
    const path = (k) => document.querySelector('path[data-edge="' + k + '"]');
    const pts = (k) => { const p = path(k); const L = p.getTotalLength(), out = []; for (let i = 0; i <= 300; i++) { const q = p.getPointAtLength(L * i / 300); out.push([q.x, q.y]); } return out; };
    const ends = (k) => { const m = path(k).getAttribute('d'); const a = m.match(/^M([-\\d.]+) ([-\\d.]+)/), b = m.match(/L([-\\d.]+) ([-\\d.]+)$/); return { sx: +a[1], sy: +a[2], tx: +b[1], ty: +b[2] }; };
    return { boxes, skip: pts(${JSON.stringify(keys[2])}), e: Object.fromEntries(${JSON.stringify(keys)}.map((k) => [k, ends(k)])) };
  })()`);
  const inside = (pt, b, m = 2) => pt[0] > b.x - m && pt[0] < b.x + b.w + m && pt[1] > b.y - m && pt[1] < b.y + b.h + m;
  console.log("boxes: " + ids.map((i) => `${i}@${g.boxes[i].x},${g.boxes[i].y}`).join("  "));
  ok("the second tickets stand in the same row, between the first and the third", g.boxes[t2.id].x > g.boxes[t1.id].x && g.boxes[t2.id].x < g.boxes[t3.id].x);
  const between = [t2.id, t2b.id].map((i) => g.boxes[i]);
  ok("the first ticket's line to the third does not pass through a box between them", !g.skip.some((p) => between.some((b) => inside(p, b))));
  const first = g.boxes[t1.id], third = g.boxes[t3.id];
  ok("the line that skips leaves from the top edge of the first ticket", Math.abs(g.e[keys[2]].sy - first.y) < 1, String(g.e[keys[2]].sy));
  const right = [g.e[keys[0]], g.e[keys[1]]];
  ok("the two lines into the next column leave from the right side at different heights", right.every((e) => Math.abs(e.sx - (first.x + first.w)) < 1) && Math.abs(right[0].sy - right[1].sy) > 8, right.map((e) => e.sy).join(", "));
  ok("all three lines into the third ticket come into the middle of its left side, at one point", [keys[2], keys[3], keys[4]].every((k) => Math.abs(g.e[k].ty - (third.y + third.h / 2)) < 1.5 && Math.abs(g.e[k].tx - (third.x - 3)) < 1.5), [keys[2], keys[3], keys[4]].map((k) => g.e[k].tx + "," + g.e[k].ty).join(" | "));
  await shot("flow-lines");
  const hov = await c.ev(`(() => { const b = document.querySelector('button[data-ticket="${t1.id}"]'); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: hov.x, y: hov.y });
  await wait(300);
  const lit = await c.ev(`[...document.querySelectorAll('path[data-edge]')].filter((p) => (p.getAttribute('stroke') ?? '').includes('state-waiting')).length`);
  ok("pointing at the first ticket lights its three lines", lit === 3, String(lit));
  await shot("flow-lines-focus");
} catch (e) {
  console.log("FAIL the test stopped: " + (e?.stack ?? e));
  failed++;
} finally {
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch { /* ignore */ }
  fs.rmSync(root, { recursive: true, force: true });
  try { await c.send("Page.reload"); } catch { /* ignore */ }
  ok("the throwaway project and its folder are gone", !fs.existsSync(root));
  c.close();
  console.log(failed === 0 ? "ALL PASSED" : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}
