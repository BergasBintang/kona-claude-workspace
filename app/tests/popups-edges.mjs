// Every popup stays inside the window at several window widths (the narrow and snapped ones too), in the REAL window with a throwaway project that has one server.
// It opens the "Copy…" menu of a server card and the "Remove…" question, measures them against the window, and removes the project again. No model, nothing spent.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const NAME = "kona-popups-edges";
const root = path.join(os.tmpdir(), `kona-popups-${process.pid}`);
let failed = false;
const check = (ok, what) => { console.log((ok ? "PASS " : "FAIL ") + what); if (!ok) failed = true; };
const size = (w, h) => c.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
const inside = (sel) => c.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); const w = document.documentElement.clientWidth, h = document.documentElement.clientHeight; return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w, h, ok: r.left >= 0 && r.top >= 0 && r.right <= w + 0.5 && r.bottom <= h + 0.5 }; })()`);
const shot = async (n) => { if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, n)); } };
try {
  const before = await invoke("list_projects");
  const account = before.find((p) => p.account)?.account ?? null;
  if (!account) { console.log("SKIP no account"); process.exit(0); }
  for (const p of before) if (p.name === NAME) await invoke("remove_project", { id: p.id });
  fs.mkdirSync(root, { recursive: true });
  const proj = (await invoke("add_project", { folder: root, name: NAME, account })).project;
  await invoke("ssh_save", { host: { id: "", project_id: proj.id, label: "Probe server", host: "probe.invalid", port: 22, user: "root", key_path: "", fingerprints: [], roles: [], notes: "", kind: "", real_host: "", repo: "", ro_key_path: "", pulled_by: [] } });
  await c.send("Page.reload"); await wait(1500);
  await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); return !!b && !b.disabled; })()`, 20000, 300);
  await c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); [...t.closest('.px-card').querySelectorAll('button')].find((x) => x.textContent.trim() === 'Open').click(); return true; })()`);
  await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200);
  await c.ev(`document.querySelector('[aria-label="Open Connections"]')?.click(); true`);
  await c.waitFor(`!!document.querySelector('[aria-label="Copy from Probe server"]')`, 15000, 300);
  for (const [w, h] of [[1440, 900], [960, 1000], [720, 900], [480, 900], [360, 700]]) {
    await size(w, h); await wait(500);
    await c.ev(`document.querySelector('[aria-label="Copy from Probe server"]').scrollIntoView({ block: "center" }); true`);
    await wait(200);
    await c.ev(`document.querySelector('[aria-label="Copy from Probe server"]').click(); true`);
    await wait(300);
    const m = await inside('[role="menu"][aria-label="Copy from Probe server"]');
    console.log(`  ${w}x${h} menu`, JSON.stringify(m));
    check(!!m && m.ok, `${w}px wide: the Copy menu is inside the window`);
    if (w === 480 || w === 360) await shot(`popup-copy-${w}.png`);
    await c.ev(`document.querySelector('[aria-label="Copy from Probe server"]').click(); true`);
    await wait(200);
    // the question that opens from Remove…
    await c.ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith('Remove')); b?.click(); return !!b; })()`);
    await wait(300);
    const d = await inside('[role="dialog"]');
    check(!!d && d.ok, `${w}px wide: the Remove question is inside the window` + (d ? "" : " (not found)"));
    if (w === 360) await shot("popup-remove-360.png");
    await c.ev(`[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === 'Cancel')?.click(); true`);
    await wait(200);
  }
} finally {
  try { await c.send("Emulation.clearDeviceMetricsOverride"); } catch { /* ignore */ }
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch { /* ignore */ }
  await wait(300);
  fs.rmSync(root, { recursive: true, force: true });
  try { await c.send("Page.reload"); } catch { /* ignore */ }
  c.close();
}
if (failed) process.exitCode = 1;
