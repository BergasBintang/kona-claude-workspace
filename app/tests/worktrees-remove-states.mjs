// Takes a screenshot of every state of the worktree removal in the REAL window (SHOT_DIR), with a throwaway Git project. Removes it again.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
const NAME = "kona-worktrees-states";
const root = path.join(os.tmpdir(), `kona-worktrees-states-${process.pid}`);
const P = path.join(root, "project");
const put = (base, rel, text) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const shot = async (n) => { await wait(500); fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, n)); console.log("shot", n); };
const clickCard = (branch, text) => c.ev(`(() => { const s = [...document.querySelectorAll('section')].find((x) => x.getAttribute('aria-label') === ${JSON.stringify(branch)}); const b = [...s.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); b.click(); return true; })()`);
const clickDlg = (text) => c.ev(`(() => { const b = [...document.querySelectorAll('[role=dialog] button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
const dlg = () => c.waitFor(`!!document.querySelector('[role=dialog]')`, 5000, 100);
const nodlg = () => c.waitFor(`!document.querySelector('[role=dialog]')`, 30000, 300);
let holder = null;
try {
  const before = await invoke("list_projects");
  const account = before.find((p) => p.account)?.account ?? null;
  if (!account) { console.log("SKIP no account"); process.exit(0); }
  for (const p of before) if (p.name === NAME) await invoke("remove_project", { id: p.id });
  fs.mkdirSync(P, { recursive: true });
  git(P, "init", "-q", "-b", "main");
  put(P, "a.txt", "one\n"); put(P, ".gitignore", ".kona/\nnode_modules/\n");
  git(P, "add", "."); git(P, "commit", "-q", "-m", "first");
  const wt = (id, branch) => { const d = path.join(P, ".kona", "worktrees", id); git(P, "worktree", "add", "-q", "-b", branch, d); return d; };
  const clean = wt("T-0001", "feat/T-0001-clean-copy");
  const blocked = wt("T-0002", "feat/T-0002-blocked-copy"); put(blocked, "node_modules/lib/x.js", "x\n");
  const dirty = wt("T-0003", "feat/T-0003-unsaved-work"); put(dirty, "wip.txt", "not committed\n"); put(dirty, "wip2.txt", "not committed\n");
  const ahead = wt("T-0004", "feat/T-0004-unmerged-commits"); put(ahead, "b.txt", "b\n"); git(ahead, "add", "."); git(ahead, "commit", "-q", "-m", "work");
  const left = path.join(P, ".kona", "worktrees", "T-0005"); git(P, "worktree", "add", "-q", "-b", "feat/T-0005-left-over", left); git(P, "worktree", "remove", "--force", left); put(left, "node_modules/lib/y.js", "y\n");
  const left2 = path.join(P, ".kona", "worktrees", "T-0006"); git(P, "worktree", "add", "-q", "-b", "feat/T-0006-left-with-files", left2); git(P, "worktree", "remove", "--force", left2); put(left2, "src/work.txt", "unsaved\n"); put(left2, "src/more.txt", "unsaved\n");
  holder = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { cwd: path.join(blocked, "node_modules", "lib"), stdio: "ignore" });
  await wait(500);

  await invoke("add_project", { folder: P, name: NAME, account });
  await c.send("Page.reload"); await wait(1500);
  await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); return !!b && !b.disabled; })()`, 20000, 300);
  await c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); [...t.closest('.px-card').querySelectorAll('button')].find((x) => x.textContent.trim() === 'Open').click(); return true; })()`);
  await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200);
  await c.ev(`document.querySelector('[aria-label="Open Worktrees"]')?.click(); true`);
  await c.waitFor(`document.body.innerText.includes('feat/T-0006-left-with-files')`, 15000, 300);
  await c.ev(`document.querySelector('main').scrollTo(0, 400); true`);
  await shot("s1-list.png");
  await c.ev(`document.querySelector('main').scrollTo(0, 99999); true`);
  await shot("s1b-list-bottom.png");

  await clickCard("feat/T-0001-clean-copy", "Remove copy"); await dlg(); await shot("s2-ask-clean.png"); await clickDlg("Cancel"); await nodlg();
  await clickCard("feat/T-0003-unsaved-work", "Remove copy"); await dlg(); await shot("s3-ask-unsaved-box-not-ticked.png");
  await c.ev(`document.querySelector('[role=dialog] input[type=checkbox]').click(); true`); await shot("s4-ask-unsaved-box-ticked.png"); await clickDlg("Cancel"); await nodlg();
  await clickCard("feat/T-0004-unmerged-commits", "Remove copy"); await dlg(); await shot("s5-ask-unmerged-commits.png"); await clickDlg("Remove copy"); await nodlg(); await wait(1200);
  await shot("s6-done-branch-kept.png");
  await clickCard("feat/T-0006-left-with-files", "Remove leftover"); await dlg(); await shot("s7-ask-leftover-with-files.png"); await clickDlg("Cancel"); await nodlg();
  await clickCard("feat/T-0005-left-over", "Remove leftover"); await dlg(); await shot("s8-ask-leftover.png"); await clickDlg("Cancel"); await nodlg();
  await clickCard("feat/T-0002-blocked-copy", "Remove copy"); await dlg(); await clickDlg("Remove copy");
  await c.waitFor(`document.querySelector('[role=dialog]')?.innerText.includes('The removal stopped')`, 30000, 300); await shot("s9-stopped-blocked.png");
  holder.kill(); holder = null; await wait(800);
  await clickDlg("Try again"); await nodlg(); await wait(1200); await shot("s10-done-after-try-again.png");
} finally {
  try { holder?.kill(); } catch { /* ignore */ }
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch { /* ignore */ }
  await wait(300);
  fs.rmSync(root, { recursive: true, force: true });
  try { await c.send("Page.reload"); } catch { /* ignore */ }
  c.close();
}
