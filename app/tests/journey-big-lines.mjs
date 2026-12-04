// The Journey lines on a real amount (120 steps in four lanes, branches that skip ahead, loops back), in the REAL window (dev window with the test port): no line may pass through a box
// that is not its own end, every line must come into the left side of its box in the middle, and the picture is saved to look at. One throwaway project, no model, nothing spent.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
let failed = 0;
const ok = (name, v, detail = "") => { console.log((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).slice(0, 400) + "]" : "")); if (!v) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const NAME = "kona-journey-big-lines";
const root = path.join(os.tmpdir(), `kona-journey-big-${process.pid}`);
const folder = path.join(root, "project");
const lanes = ["person", "app", "server", "queue"];
const big = {
  title: "Big journey",
  lanes: lanes.map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1), actor: id === "person" ? "person" : "system" })),
  steps: Array.from({ length: 120 }, (_, i) => {
    const next = [];
    if (i < 119) next.push({ to: `s${i + 1}`, label: i % 10 === 0 ? "the long choice label that goes on" : "" });
    if (i % 10 === 3 && i + 7 < 120) next.push({ to: `s${i + 7}`, label: "skip ahead" });
    if (i % 25 === 24) next.push({ to: `s${i - 5}`, label: "again" });
    return { id: `s${i}`, name: `Step number ${i} with a fairly long plain-words name`, lane: lanes[i % 4], start: i === 0, end: i === 119, next, status: ["built", "in-progress", "not-built"][i % 3], updated: "2026-11-10" };
  }),
};
try {
  const before = await invoke("list_projects");
  const account = before.find((p) => p.account)?.account ?? null;
  if (!account) { console.log("SKIP no project with an account to borrow"); process.exit(0); }
  for (const p of before) if (p.name === NAME) await invoke("remove_project", { id: p.id });
  fs.mkdirSync(path.join(folder, ".kona", "brain"), { recursive: true });
  fs.writeFileSync(path.join(folder, ".kona", "brain", "big-journey.md"), `---\ntitle: Big journey\nkind: journey\n---\n# Big journey\n\n\`\`\`journey\n${JSON.stringify(big)}\n\`\`\`\n`);
  await invoke("add_project", { folder, name: NAME, account });
  await c.send("Page.reload");
  await wait(1500);
  ok("the welcome page is back", await c.waitFor("document.body.innerText.includes('Welcome to Kona')", 20000, 200));
  ok("its card is ready to open", await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); return !!b && !b.disabled; })()`, 20000, 300));
  ok("the project opens", await c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); if (!b || b.disabled) return false; b.click(); return true; })()`));
  ok("the office is drawn", await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200));
  await c.ev(`document.querySelector('[aria-label="Open Brain"]')?.click(); true`);
  await c.waitFor(`document.querySelector('section[data-sheet]')?.getAttribute('aria-label') === 'Brain'`, 8000, 200);
  await c.ev(`[...document.querySelectorAll('section[data-sheet] [role="tab"]')].find((b) => b.textContent.trim() === 'Journey')?.click(); true`);
  ok("the map draws 120 boxes", await c.waitFor(`document.querySelectorAll('svg g[data-step]').length === 120`, 10000, 200));
  await wait(800);
  const r = await c.ev(`(() => {
    const svg = document.querySelector('svg[role="img"]');
    const boxes = {};
    for (const g of svg.querySelectorAll('g[data-step]')) { const t = g.getAttribute('transform').match(/translate\\(([-\\d.]+) ([-\\d.]+)\\)/); const f = g.querySelector('rect.journey-frame'); boxes[g.getAttribute('data-step')] = { x: +t[1], y: +t[2], w: +f.getAttribute('width'), h: +f.getAttribute('height') }; }
    let lines = 0, through = [], badEnd = [], sides = { right: 0, top: 0, bottom: 0 };
    for (const g of svg.querySelectorAll('[data-edge]')) {
      const key = g.getAttribute('data-edge'), [from, to] = key.split('>'), p = g.querySelector('path');
      if (!boxes[from] || !boxes[to]) continue;
      lines++;
      const L = p.getTotalLength(), N = Math.max(60, Math.ceil(L / 4));
      let hit = null;
      for (let i = 0; i <= N; i++) { const q = p.getPointAtLength(L * i / N); for (const [id, b] of Object.entries(boxes)) { if (id === from || id === to) continue; if (q.x > b.x - 1 && q.x < b.x + b.w + 1 && q.y > b.y - 1 && q.y < b.y + b.h + 1) { hit = id; break; } } if (hit) break; }
      if (hit) through.push(key + " through " + hit);
      const end = p.getPointAtLength(L), tb = boxes[to];
      if (Math.abs(end.x - (tb.x - 3)) > 1.5 || Math.abs(end.y - (tb.y + tb.h / 2)) > 1.5) badEnd.push(key + " ends " + end.x.toFixed(0) + "," + end.y.toFixed(0));
      const s = p.getPointAtLength(0), fb = boxes[from];
      if (Math.abs(s.x - (fb.x + fb.w)) < 1.5) sides.right++; else if (Math.abs(s.y - fb.y) < 1.5) sides.top++; else if (Math.abs(s.y - (fb.y + fb.h)) < 1.5) sides.bottom++;
    }
    return { lines, through, badEnd, sides };
  })()`);
  console.log(JSON.stringify({ lines: r.lines, sides: r.sides, through: r.through.length, badEnd: r.badEnd.length }));
  ok("the map has its lines (a hub's lines are not drawn until it is pointed at)", r.lines >= 118, String(r.lines));
  ok("no line passes through a box that is not its own end", r.through.length === 0, r.through.slice(0, 5).join(" | "));
  ok("every line comes into the left side of its box, in the middle", r.badEnd.length === 0, r.badEnd.slice(0, 5).join(" | "));
  ok("every line starts on the right, the top or the bottom side of its box", r.sides.right + r.sides.top + r.sides.bottom === r.lines, JSON.stringify(r.sides));
  if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, "journey-big.png")); }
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
