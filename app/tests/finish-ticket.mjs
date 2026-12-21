// Moving a ticket with its own copy to Done opens the steps (merge, mark Done, remove the copy) in the REAL window. Throwaway Git project, removed again.
// Case 1: a clean copy is merged, the ticket is Done and the copy is gone. Case 2: a copy that clashes with the main branch stops at the merge and the ticket stays where it was.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
const NAME = "kona-finish-ticket";
const root = path.join(os.tmpdir(), `kona-finish-ticket-${process.pid}`);
const P = path.join(root, "project");
const put = (base, rel, text) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
let failed = false;
const check = (ok, what) => { console.log((ok ? "PASS " : "FAIL ") + what); if (!ok) failed = true; };
const shot = async (name) => { if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, name)); } };
let pid = "";
// a ticket whose file says it works in the copy `dir` on `branch` (what a session start would have written)
const giveCopy = (id, branch, dir) => {
  const f = path.join(P, ".kona", "tickets", `${id}.md`);
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^branch: .*$/m, `branch: ${branch}`).replace(/^worktree: .*$/m, `worktree: ${dir.replace(/\\/g, "/")}`));
};
const dropOnDone = (id) => c.ev(`(() => {
  const card = document.querySelector('[aria-label^="${id} "]'); const col = document.querySelector('section[aria-label="Done"]');
  const dt = new DataTransfer(); dt.setData('text/kona-ticket', '${id}');
  card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
  col.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); return true; })()`);
const press = (label) => c.ev(`(() => { const b = [...document.querySelectorAll('[role=dialog] button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`);
const status = async (id) => (await invoke("list_tickets", { projectId: pid })).find((t) => t.id === id)?.status;
try {
  const before = await invoke("list_projects");
  const account = before.find((p) => p.account)?.account ?? null;
  if (!account) { console.log("SKIP no account"); process.exit(0); }
  for (const p of before) if (p.name === NAME) await invoke("remove_project", { id: p.id });
  fs.mkdirSync(P, { recursive: true });
  git(P, "init", "-q", "-b", "main");
  put(P, "a.txt", "one\n"); put(P, ".gitignore", ".kona/\n");
  git(P, "add", "."); git(P, "commit", "-q", "-m", "first");
  const d1 = path.join(P, ".kona", "worktrees", "T-0001");
  git(P, "worktree", "add", "-q", "-b", "feat/T-0001-clean", d1);
  put(d1, "b.txt", "b\n"); git(d1, "add", "."); git(d1, "commit", "-q", "-m", "work one");
  const d2 = path.join(P, ".kona", "worktrees", "T-0002");
  git(P, "worktree", "add", "-q", "-b", "feat/T-0002-clash", d2);
  put(d2, "a.txt", "two side\n"); git(d2, "add", "."); git(d2, "commit", "-q", "-m", "work two");
  const added = await invoke("add_project", { folder: P, name: NAME, account });
  pid = added.id ?? (await invoke("list_projects")).find((p) => p.name === NAME).id;
  for (const title of ["Clean copy", "Clashing copy", "Held copy"]) await invoke("create_ticket", { projectId: pid, new: { title, status: "review" } });
  const d3 = path.join(P, ".kona", "worktrees", "T-0003");
  git(P, "worktree", "add", "-q", "-b", "feat/T-0003-held", d3);
  put(d3, "c.txt", "c\n"); git(d3, "add", "."); git(d3, "commit", "-q", "-m", "work three");
  giveCopy("T-0003", "feat/T-0003-held", d3);
  giveCopy("T-0001", "feat/T-0001-clean", d1); giveCopy("T-0002", "feat/T-0002-clash", d2);
  await c.send("Page.reload"); await wait(1500);
  await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); return !!b && !b.disabled; })()`, 20000, 300);
  await c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); [...t.closest('.px-card').querySelectorAll('button')].find((x) => x.textContent.trim() === 'Open').click(); return true; })()`);
  await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200);
  await c.ev(`document.querySelector('[aria-label="Open Board"]')?.click(); true`);
  await c.ev(`[...document.querySelectorAll('button, [role=tab]')].find((b) => b.textContent.trim() === 'Kanban')?.click(); true`);
  await c.waitFor(`!!document.querySelector('section[aria-label="Done"]') && !!document.querySelector('[aria-label^="T-0001 "]') && !!document.querySelector('[aria-label^="T-0002 "]')`, 15000, 300);
  await wait(500);
  // the main folder gets a change to a.txt, so T-0002 clashes
  put(P, "a.txt", "main side\n"); git(P, "add", "a.txt"); git(P, "commit", "-q", "-m", "main moved");

  // case 1: clean copy
  await dropOnDone("T-0001");
  check(await c.waitFor(`!!document.querySelector('[role=dialog][aria-label="Finish T-0001?"]')`, 8000, 200), "the Finish steps open when a ticket with its own copy is dropped on Done");
  check(await c.ev(`['Merge the copy into the main branch', 'Mark T-0001 Done', 'Remove the copy'].every((s) => document.querySelector('[role=dialog]').innerText.includes(s))`), "the dialog lists merge, mark Done and remove");
  check(await status("T-0001") === "review", "the ticket is not moved before the owner presses Finish");
  await shot("finish-ask.png");
  await press("Finish");
  check(await c.waitFor(`!document.querySelector('[role=dialog]')`, 30000, 200), "the dialog closes when every step is done");
  await wait(600);
  check(await status("T-0001") === "done", "the ticket is Done");
  check(fs.existsSync(path.join(P, "b.txt")), "the work is in the main folder");
  check(!fs.existsSync(d1), "the copy is removed from the disk");
  check(await c.ev(`!![...document.querySelectorAll('[role=status]')].find((e) => e.innerText.includes('T-0001 is done'))`), "a toast tells it");

  // case 2: clash stops at the merge
  await dropOnDone("T-0002");
  await c.waitFor(`!!document.querySelector('[role=dialog][aria-label="Finish T-0002?"]')`, 8000, 200);
  await press("Finish");
  check(await c.waitFor(`!!document.querySelector('[role=dialog][aria-label="Finishing T-0002 stopped"]')`, 20000, 200), "a merge that fails stops the steps");
  check(await status("T-0002") === "review", "the ticket stays in Review when the merge failed");
  check(fs.existsSync(d2), "the copy is kept");
  check(await c.ev(`!!document.querySelector('[role=dialog]') && ['Try again', 'Mark Done without merging', 'Close'].every((s) => [...document.querySelectorAll('[role=dialog] button')].some((b) => b.textContent.trim() === s))`), "it offers Try again, Mark Done without merging and Close");
  await shot("finish-stopped.png");
  await press("Mark Done without merging");
  await c.waitFor(`!document.querySelector('[role=dialog]')`, 8000, 200);
  await wait(800);
  check(await status("T-0002") === "done", "Mark Done without merging still works, as the old flow did");
  await c.waitFor(`document.body.innerText.includes('Copy still there')`, 6000, 300);
  check(await c.ev(`document.body.innerText.includes('Copy still there')`), "the done card says its copy is still there");
  await shot("finish-card-marker.png");

  // case 3: a program holds a file of the copy, so the removal may stop, but the ticket is Done and merged anyway
  const holder = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { cwd: d3, stdio: "ignore" });
  await wait(500);
  await dropOnDone("T-0003");
  await c.waitFor(`!!document.querySelector('[role=dialog][aria-label="Finish T-0003?"]')`, 8000, 200);
  await press("Finish");
  await wait(6000);
  const dlg = await c.ev(`document.querySelector('[role=dialog]')?.getAttribute('aria-label') ?? ''`);
  console.log("INFO dialog after finishing with a held folder:", JSON.stringify(dlg));
  await shot("finish-held.png");
  check(await status("T-0003") === "done", "the ticket is Done even if the copy could not be removed");
  check(fs.existsSync(path.join(P, "c.txt")), "its work was merged");
  console.log("INFO copy folder still on disk:", fs.existsSync(d3));
  holder.kill();
} finally {
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch { /* ignore */ }
  await wait(300);
  fs.rmSync(root, { recursive: true, force: true });
  try { await c.send("Page.reload"); } catch { /* ignore */ }
  c.close();
}
if (failed) process.exitCode = 1;
