// Merging a copy in the REAL window tells the result in a toast at the bottom right (not at the top of the page). Throwaway Git project, removed again.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
const NAME = "kona-worktrees-merge";
const root = path.join(os.tmpdir(), `kona-worktrees-merge-${process.pid}`);
const P = path.join(root, "project");
const put = (base, rel, text) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
let failed = false;
const check = (ok, what) => { console.log((ok ? "PASS " : "FAIL ") + what); if (!ok) failed = true; };
try {
  const before = await invoke("list_projects");
  const account = before.find((p) => p.account)?.account ?? null;
  if (!account) { console.log("SKIP no account"); process.exit(0); }
  for (const p of before) if (p.name === NAME) await invoke("remove_project", { id: p.id });
  fs.mkdirSync(P, { recursive: true });
  git(P, "init", "-q", "-b", "main");
  put(P, "a.txt", "one\n"); put(P, ".gitignore", ".kona/\n");
  git(P, "add", "."); git(P, "commit", "-q", "-m", "first");
  const d = path.join(P, ".kona", "worktrees", "T-0001");
  git(P, "worktree", "add", "-q", "-b", "feat/T-0001-sign-in", d);
  put(d, "b.txt", "b\n"); git(d, "add", "."); git(d, "commit", "-q", "-m", "work");
  await invoke("add_project", { folder: P, name: NAME, account });
  await c.send("Page.reload"); await wait(1500);
  await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); return !!b && !b.disabled; })()`, 20000, 300);
  await c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); [...t.closest('.px-card').querySelectorAll('button')].find((x) => x.textContent.trim() === 'Open').click(); return true; })()`);
  await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200);
  await c.ev(`document.querySelector('[aria-label="Open Worktrees"]')?.click(); true`);
  await c.waitFor(`document.body.innerText.includes('feat/T-0001-sign-in')`, 15000, 300);
  await wait(500);
  await c.ev(`(() => { const s = [...document.querySelectorAll('section')].find((x) => x.getAttribute('aria-label') === 'feat/T-0001-sign-in'); [...s.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Merge into')).click(); return true; })()`);
  await c.waitFor(`!!document.querySelector('[role=dialog]')`, 5000, 100);
  await c.ev(`[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === 'Merge').click(); true`);
  await c.waitFor(`!document.querySelector('[role=dialog]')`, 20000, 200);
  await wait(600);
  check(await c.ev(`!![...document.querySelectorAll('[role=status]')].find((e) => e.innerText.includes('Merged feat/T-0001-sign-in'))`), "a toast tells the merge result");
  check(await c.ev(`!document.querySelector('main [role=status]')`), "nothing is shown at the top of the page any more");
  check(fs.existsSync(path.join(P, "b.txt")), "the work is in the main folder");
  if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, "merge-toast.png")); }
} finally {
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch { /* ignore */ }
  await wait(300);
  fs.rmSync(root, { recursive: true, force: true });
  try { await c.send("Page.reload"); } catch { /* ignore */ }
  c.close();
}
if (failed) process.exitCode = 1;
