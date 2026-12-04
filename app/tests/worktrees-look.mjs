// Looks at the Worktrees place in the REAL window with a throwaway Git project that has copies in every state the page knows: ahead and behind, clean, with changes not committed, nothing
// committed, clashing with the main branch, more commits than the picture draws. It takes screenshots (SHOT_DIR) and removes the project and its folder again. No model, nothing spent.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
const NAME = "kona-worktrees-look";
const root = path.join(os.tmpdir(), `kona-worktrees-look-${process.pid}`);
const P = path.join(root, "project");
const put = (base, rel, text) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const commit = (cwd, rel, text, msg) => { put(cwd, rel, text); git(cwd, "add", "."); git(cwd, "commit", "-q", "-m", msg); };
try {
  const before = await invoke("list_projects");
  const account = before.find((p) => p.account)?.account ?? null;
  if (!account) { console.log("SKIP no account"); process.exit(0); }
  for (const p of before) if (p.name === NAME) await invoke("remove_project", { id: p.id });
  fs.mkdirSync(P, { recursive: true });
  git(P, "init", "-q", "-b", "main");
  commit(P, "a.txt", "one\n", "first");
  commit(P, "shared.txt", "base\n", "second");
  const wt = (id, branch) => { const d = path.join(P, ".kona", "worktrees", id); fs.mkdirSync(path.dirname(d), { recursive: true }); git(P, "worktree", "add", "-q", "-b", branch, d); return d; };
  const t1 = wt("T-0001", "feat/T-0001-sign-in-page");          // ahead 3, clean
  const t2 = wt("T-0002", "feat/T-0002-price-table");           // will be behind and dirty
  const t3 = wt("T-0003", "feat/T-0003-order-button");          // nothing committed, nothing changed
  const t4 = wt("T-0004", "feat/T-0004-footer-links");          // will clash
  const t5 = wt("T-0005", "feat/T-0005-a-long-running-big-one");// 12 ahead
  commit(t1, "t1a.txt", "1\n", "sign in 1"); commit(t1, "t1b.txt", "2\n", "sign in 2"); commit(t1, "t1c.txt", "3\n", "sign in 3");
  commit(t4, "shared.txt", "changed by the copy\n", "footer changes shared");
  for (let i = 0; i < 12; i++) commit(t5, `big${i}.txt`, `${i}\n`, `big ${i}`);
  // the main branch moves on: 4 commits (the copies were cut before them), one of them on shared.txt
  commit(P, "m1.txt", "1\n", "main 1"); commit(P, "m2.txt", "2\n", "main 2"); commit(P, "shared.txt", "changed by main\n", "main changes shared"); commit(P, "m4.txt", "4\n", "main 4");
  put(t2, "wip.txt", "not committed\n"); put(t2, "wip2.txt", "not committed either\n");
  const id = (await invoke("add_project", { folder: P, name: NAME, account })).project.id;
  await c.send("Page.reload"); await wait(1500);
  await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); return !!b && !b.disabled; })()`, 20000, 300);
  await c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); [...t.closest('.px-card').querySelectorAll('button')].find((x) => x.textContent.trim() === 'Open').click(); return true; })()`);
  await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200);
  await c.ev(`document.querySelector('[aria-label="Open Worktrees"]')?.click(); true`);
  await c.waitFor(`document.body.innerText.includes('Merge into')`, 15000, 300);
  await wait(800);
  if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, "worktrees-now.png")); }
  console.log(await c.ev(`document.querySelector('main')?.innerText.slice(0, 1800)`));
} finally {
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch { /* ignore */ }
  await wait(300);
  fs.rmSync(root, { recursive: true, force: true });
  try { await c.send("Page.reload"); } catch { /* ignore */ }
  c.close();
}
