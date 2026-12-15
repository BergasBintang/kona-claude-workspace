// Proves the step-by-step removal in the REAL window: a throwaway Git project with a copy, a program sitting inside the copy's folder (it blocks the
// delete on Windows). The removal must stop at "Delete the folder", name what blocked it, and a second "Try again" after the program ends must finish it
// and delete the branch. Also looks at a leftover folder Git has forgotten. Removes the project and its folder again. No model, nothing spent.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
const NAME = "kona-worktrees-remove";
const root = path.join(os.tmpdir(), `kona-worktrees-remove-${process.pid}`);
const P = path.join(root, "project");
const put = (base, rel, text) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const shot = async (n) => { if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, n)); } };
const clickIn = (scope, text) => c.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope)} + ' button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
let holder = null;
let failed = false;
const check = (ok, what) => { console.log((ok ? "PASS " : "FAIL ") + what); if (!ok) failed = true; };
try {
  const before = await invoke("list_projects");
  const account = before.find((p) => p.account)?.account ?? null;
  if (!account) { console.log("SKIP no account"); process.exit(0); }
  for (const p of before) if (p.name === NAME) await invoke("remove_project", { id: p.id });
  fs.mkdirSync(P, { recursive: true });
  git(P, "init", "-q", "-b", "main");
  put(P, "a.txt", "one\n");
  put(P, ".gitignore", ".kona/\nnode_modules/\n");
  git(P, "add", "."); git(P, "commit", "-q", "-m", "first");
  const d1 = path.join(P, ".kona", "worktrees", "T-0001");
  git(P, "worktree", "add", "-q", "-b", "feat/T-0001-sign-in", d1);
  put(d1, "node_modules/lib/x.js", "x\n");
  // a leftover Git forgot: a second copy removed by Git, its folder put back with only node_modules
  const d2 = path.join(P, ".kona", "worktrees", "T-0002");
  git(P, "worktree", "add", "-q", "-b", "feat/T-0002-old", d2);
  git(P, "worktree", "remove", "--force", d2);
  put(d2, "node_modules/lib/y.js", "y\n");
  // a program that sits inside the first copy's folder (like a terminal or a dev server), so Windows will not delete it
  holder = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { cwd: path.join(d1, "node_modules", "lib"), stdio: "ignore" });
  await wait(500);

  await invoke("add_project", { folder: P, name: NAME, account });
  await c.send("Page.reload"); await wait(1500);
  await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); return !!b && !b.disabled; })()`, 20000, 300);
  await c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); [...t.closest('.px-card').querySelectorAll('button')].find((x) => x.textContent.trim() === 'Open').click(); return true; })()`);
  await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200);
  await c.ev(`document.querySelector('[aria-label="Open Worktrees"]')?.click(); true`);
  await c.waitFor(`document.body.innerText.includes('feat/T-0001-sign-in')`, 15000, 300);
  await wait(500);
  check(await c.ev(`document.body.innerText.includes('Left behind by a removal') && document.body.innerText.includes('Remove leftover')`), "the leftover folder is listed as left behind");
  await shot("remove-0-list.png");

  // 1. remove the blocked copy
  await c.ev(`(() => { const s = [...document.querySelectorAll('section')].find((x) => x.getAttribute('aria-label') === 'feat/T-0001-sign-in'); [...s.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Remove copy').click(); return true; })()`);
  await c.waitFor(`!!document.querySelector('[role=dialog]')`, 5000, 100);
  check(await clickIn("[role=dialog]", "Remove copy"), "pressed Remove copy in the dialog");
  await c.waitFor(`document.querySelector('[role=dialog]')?.innerText.includes('The removal stopped')`, 30000, 300);
  const stopped = await c.ev(`document.querySelector('[role=dialog]').innerText`);
  console.log(stopped);
  await shot("remove-1-stopped.png");
  check(/Delete the folder\s*\n?\s*Stopped here/.test(stopped) || (stopped.includes("Stopped here") && stopped.includes("Delete the folder")), "the dialog shows the folder step as stopped");
  check(stopped.includes("Still there") && stopped.includes("lib"), "it names what is still there");
  check(stopped.includes("Try again") && stopped.includes("Close"), "Try again and Close are offered");
  check(fs.existsSync(path.join(P, ".git")) && git(P, "branch", "--list", "feat/T-0001*").length > 0, "the branch is still there while the folder step is blocked");

  // 2. let go of the folder, then Try again
  holder.kill(); holder = null; await wait(800);
  check(await clickIn("[role=dialog]", "Try again"), "pressed Try again");
  await c.waitFor(`!document.querySelector('[role=dialog]')`, 30000, 300);
  await wait(1200);
  check(!fs.existsSync(d1), "the folder is gone after Try again");
  check(git(P, "branch", "--list", "feat/T-0001*") === "", "the branch is gone after Try again");
  check(await c.ev(`!!document.querySelector('[role=status],[role=alert]') && document.body.innerText.includes('Removed the copy')`), "a toast says it was removed");
  await shot("remove-2-done.png");

  // 3. the leftover folder
  await c.ev(`(() => { const s = [...document.querySelectorAll('section')].find((x) => x.getAttribute('aria-label') === 'feat/T-0002-old'); [...s.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Remove leftover').click(); return true; })()`);
  await c.waitFor(`!!document.querySelector('[role=dialog]')`, 5000, 100);
  await shot("remove-3-leftover-ask.png");
  check(await clickIn("[role=dialog]", "Remove folder"), "pressed Remove folder");
  await c.waitFor(`!document.querySelector('[role=dialog]')`, 30000, 300);
  await wait(1200);
  check(!fs.existsSync(d2) && git(P, "branch", "--list", "feat/T-0002*") === "", "the leftover folder and its branch are gone");
} finally {
  try { holder?.kill(); } catch { /* ignore */ }
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch { /* ignore */ }
  await wait(300);
  fs.rmSync(root, { recursive: true, force: true });
  try { await c.send("Page.reload"); } catch { /* ignore */ }
  c.close();
}
if (failed) process.exitCode = 1;
