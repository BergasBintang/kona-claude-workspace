// Moving a project's whole folder, in the REAL window (dev window with the test port): the refusals, the move that cannot happen because something uses the folder, the move itself with
// Git (a repository and two linked worktrees), Kona's tickets, the earlier conversations and Claude Code's notes, the announcement with the files that name the old path and the prompt,
// and "Find it again" after the owner moved the folder in Explorer. One throwaway project; no model is called and nothing is spent. It removes the project, its folders and the fake
// conversation folders again whatever happens. The settings file of the owner's Claude Code is only read (the throwaway path is never in it), so nothing there is written.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { isDeepStrictEqual as eq } from "node:util"; // the same content whatever the order of the keys (Kona writes them sorted)
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
let failed = 0;
const ok = (name, v, detail = "") => { console.log((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).slice(0, 300) + "]" : "")); if (!v) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name) => { if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, name + ".png")); } };
const slug = (p) => p.replace(/[^A-Za-z0-9]/g, "-");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
const gitOk = (cwd, ...args) => { try { git(cwd, ...args); return true; } catch { return false; } };
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const flat = (p) => p.replace(/\\/g, "/").toLowerCase();

const NAME = "kona-move-project";
const root = path.join(os.tmpdir(), `kona-move-${process.pid}`);
const A = path.join(root, "a"), B = path.join(root, "b"), Cc = path.join(root, "c"), D = path.join(root, "d");
const P0 = path.join(A, "moveme"), P1 = path.join(B, "moveme"), P2 = path.join(D, "moveme");
const outsideWt = path.join(A, "moveme-outside-worktree");
const otherDrive = path.parse(os.homedir()).root.toLowerCase() !== path.parse(root).root.toLowerCase() ? path.join(os.homedir(), `kona-move-other-drive-${process.pid}`) : null;
let child = null;
let acct = null; // a throwaway account whose login folder holds a made-up .claude.json: the owner's own settings files are never written by this test
const put = (base, rel, text) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

const before = await invoke("list_projects");
const account = before.find((p) => p.account)?.account ?? null;
const accounts = await invoke("list_accounts");
const configDir = accounts.find((a) => a.id === account)?.config_dir ?? path.join(os.homedir(), ".claude");
const historyOf = (folder) => path.join(configDir, "projects", slug(folder));
const cleanup = async () => {
  try { child?.kill(); } catch { /* ignore */ }
  if (acct) { try { await invoke("remove_account", { id: acct.id }); } catch { /* ignore */ } fs.rmSync(acct.config_dir, { recursive: true, force: true }); }
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch { /* ignore */ }
  for (const d of [P0, P1, P2]) fs.rmSync(historyOf(d), { recursive: true, force: true });
  if (otherDrive) fs.rmSync(otherDrive, { recursive: true, force: true });
  await wait(300);
  fs.rmSync(root, { recursive: true, force: true });
};
const card = (js) => c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); if (!t) return null; let n = t; while (n && !n.classList.contains('px-card')) n = n.parentElement; if (!n) return null; ${js} })()`);
const press = (scope, text) => c.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope)} + ' button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
const projectNow = async () => (await invoke("list_projects")).find((p) => p.name === NAME);

try {
  if (!account) { console.log("SKIP no project with an account to borrow"); process.exit(0); }
  for (const p of before) if (p.name === NAME) await invoke("remove_project", { id: p.id });
  for (const d of [A, B, Cc, D]) fs.mkdirSync(d, { recursive: true });

  // ---- a real Git folder with two linked worktrees, a ticket, files that name the old path, and earlier conversations ----
  fs.mkdirSync(P0, { recursive: true });
  git(P0, "init", "-q");
  put(P0, "src/app.js", "console.log('hi');\n");
  put(P0, "start.ps1", `cd ${P0}\nnode src\\app.js\n`);
  put(P0, ".mcp.json", JSON.stringify({ mcpServers: { local: { command: "node", args: [P0 + "\\mcp.js"] } } }, null, 1));
  put(P0, "clean.txt", "nothing about places\n");
  git(P0, "add", ".");
  git(P0, "commit", "-q", "-m", "first");
  fs.mkdirSync(path.join(P0, ".kona", "worktrees"), { recursive: true });
  const wtIn = path.join(P0, ".kona", "worktrees", "T-0001");
  git(P0, "worktree", "add", "-q", "-b", "feat-in", wtIn);
  git(P0, "worktree", "add", "-q", "-b", "feat-out", outsideWt);
  put(P0, ".kona/tickets/T-0001.md", `---\nid: T-0001\ntitle: A ticket with a worktree\nstatus: in-progress\nrole: \nraised_by: owner\nsessions: \nnext: x\nwaiting: false\nown_copy: yes\nbranch: feat-in\nworktree: ${wtIn}\nblocked_by: \nworkflow: \ncreated: 2026-12-01 10:00\nupdated: 2026-12-01 10:00\n---\nbody\n`);
  put(historyOf(P0), "11111111-aaaa.jsonl", JSON.stringify({ type: "user", message: "hello" }) + "\n");
  put(historyOf(P0), "memory/MEMORY.md", "- a note Claude Code kept for the project\n");
  const id = (await invoke("add_project", { folder: P0, name: NAME, account })).project.id;
  ok("the throwaway project is added", !!id);
  acct = await invoke("add_account", { label: "kona-move-test-account-" + process.pid });
  const settingsFile = path.join(acct.config_dir, ".claude.json");
  const settings = { somethingElse: { keep: "me" }, numStartups: 7, projects: { [P0.replace(/\\/g, "/")]: { mcpServers: { "only-here": { command: "node" } }, enabledMcpjsonServers: ["local"] }, "Z:/another/project": { x: 1 } } };
  fs.writeFileSync(settingsFile, JSON.stringify(settings));
  const settingsBefore = fs.readFileSync(settingsFile, "utf8");

  // ---- refusals, before anything is touched ----
  const tryMove = (parent) => invoke("move_project", { id, parent }).then(() => "moved", (e) => String(e?.message ?? e));
  const refused = async (name, parent, re) => { const r = await tryMove(parent); ok(name, re.test(r) && same((await projectNow()).folder, P0) && fs.existsSync(path.join(P0, ".git")), r); };
  await refused("into its own folder is refused", P0, /into itself/);
  await refused("into a folder that does not exist is refused", path.join(root, "nowhere"), /does not exist/);
  await refused("into the folder it is already in is refused", A, /already in that folder/);
  fs.mkdirSync(path.join(Cc, "moveme"), { recursive: true });
  await refused("into a folder that already has one with its name is refused", Cc, /already something called moveme/);
  // another drive used to be refused; it is a copy now (decision 125, tests/move-across.mjs). Here only the plan is looked at: it must say so and write nothing.
  if (otherDrive) { fs.mkdirSync(otherDrive, { recursive: true }); const pl = await invoke("plan_move", { id, parent: otherDrive }); ok("another drive is not refused: the plan says it is a copy, and counts the folder", pl.across === true && pl.copy?.files > 0 && !fs.existsSync(path.join(otherDrive, "moveme")) && same((await projectNow()).folder, P0), JSON.stringify(pl).slice(0, 200)); }
  else console.log("NOTE only one drive here, the other-drive plan is covered by the Rust tests");

  // ---- something uses the folder: the move cannot happen, and nothing changes ----
  child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { cwd: P0, stdio: "ignore" });
  await wait(600);
  const busy = await tryMove(B);
  ok("a folder that a program is using cannot be moved, and the message says so", /Something is using the folder/.test(busy) && /Nothing was changed/.test(busy), busy);
  ok("nothing moved and the project is where it was", fs.existsSync(path.join(P0, "src", "app.js")) && same((await projectNow()).folder, P0) && !fs.existsSync(P1));
  ok("Git still works in it", gitOk(P0, "status", "--short") && gitOk(wtIn, "status", "--short"));
  child.kill(); child = null;
  await wait(600);

  // ---- the move, through the real screens ----
  await c.send("Page.reload");
  await wait(1500);
  ok("the welcome page is back", await c.waitFor("document.body.innerText.includes('Welcome to Kona')", 20000, 200));
  ok("its card is ready to open", await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); return !!b && !b.disabled; })()`, 20000, 300));
  ok("the project opens", await card(`const b = [...n.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Open'); if (!b || b.disabled) return false; b.click(); return true;`));
  ok("it is the throwaway project that is open", await c.waitFor(`document.querySelector('header')?.innerText.includes(${JSON.stringify(NAME)})`, 10000, 200));
  ok("the office is drawn", await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200));
  ok("Settings opens", await c.ev(`(() => { const e = document.querySelector('[aria-label="Open Settings"]'); if (!e) return false; e.click(); return true; })()`));
  ok("the Folder section offers Move to another folder", await c.waitFor(`[...document.querySelectorAll('section[aria-label="Folder"] button')].some((b) => b.textContent.trim().startsWith('Move to another folder'))`, 6000, 200));
  await c.ev(`window.__KONA_TEST_FOLDER__ = ${JSON.stringify(B)}; true`);
  await c.ev(`[...document.querySelectorAll('section[aria-label="Folder"] button')].find((b) => b.textContent.trim().startsWith('Move to another folder')).click(); true`);
  ok("a question comes first, naming both places", await c.waitFor(`(document.querySelector('[role="dialog"]')?.innerText ?? '').includes('to ' + ${JSON.stringify(P1)})`, 5000, 150), await c.ev(`document.querySelector('[role="dialog"]')?.innerText ?? ''`));
  const ask = await c.ev(`document.querySelector('[role="dialog"]').innerText`);
  ok("it says the folder is put back if anything goes wrong", /put back where it was/.test(ask));
  ok("and it says to close what uses the folder", /Close the editors, terminals and dev servers/.test(ask));
  await shot("move-question");
  await press('[role="dialog"]', "Cancel");
  await wait(300);
  ok("Cancel changes nothing", same((await projectNow()).folder, P0) && fs.existsSync(path.join(P0, "src", "app.js")) && !fs.existsSync(P1));
  await c.ev(`[...document.querySelectorAll('section[aria-label="Folder"] button')].find((b) => b.textContent.trim().startsWith('Move to another folder')).click(); true`);
  await c.waitFor(`!!document.querySelector('[role="dialog"]')`, 5000, 150);
  await c.ev(`(async () => {
    window.__moveEvents = []; window.__prog = [];
    const cb = window.__TAURI_INTERNALS__.transformCallback((e) => window.__moveEvents.push(e.payload.step + ':' + e.payload.state));
    await window.__TAURI_INTERNALS__.invoke("plugin:event|listen", { event: "move-progress", target: { kind: "Any" }, handler: cb });
    new MutationObserver(() => { const d = document.querySelector('[data-move-progress]'); if (d) window.__prog.push(d.querySelector('[data-move-count]').textContent + ' | ' + [...d.querySelectorAll('li')].map((li) => li.dataset.state[0]).join('')); }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    return true; })()`);
  const pressed = await press('[role="dialog"]', "Move it");
  await wait(350);
  await shot("moving");
  ok("Move it moves the folder", pressed && await c.waitFor(`(document.querySelector('[role="dialog"]')?.getAttribute('aria-label') ?? '') === 'The project is moved'`, 60000, 300));
  await wait(300);
  const said = await c.ev(`document.querySelector('[role="dialog"]').innerText`);
  console.log(said.split("\n").filter(Boolean).slice(0, 14).join("\n"));
  await shot("moved");
  const events = await c.ev("window.__moveEvents");
  ok("the window was told every step, in order, each started and finished", JSON.stringify(events) === JSON.stringify(["move:start", "move:done", "save:start", "save:done", "history:start", "history:done", "git:start", "git:done", "tickets:start", "tickets:done", "claude:start", "claude:done", "scan:start", "scan:done"]), events.join(" "));
  const prog = await c.ev("window.__prog");
  console.log("steps shown: " + [...new Set(prog)].join("  ||  "));
  const counts = prog.map((p) => Number(p.match(/^(\d+) of 7/)?.[1]));
  ok("a dialog with the steps was on the screen while it ran, from 0 of 7", prog.length > 0 && counts[0] === 0, prog[0]);
  ok("it counted up and never back, and ended at 7 of 7 and 100%", counts.every((n, i) => i === 0 || n >= counts[i - 1]) && prog[prog.length - 1].startsWith("7 of 7 · 100%"), prog[prog.length - 1]);
  ok("it showed a line for every step, with a state", prog[prog.length - 1].endsWith("ddddddd"), prog[prog.length - 1]);
  // what the program believes: the dev window can be started with KONA_DEV_CLAUDE_OPEN=0 (or 1) to say it (a dev build only); then this test must be started with the same word.
  // Without it, the program looks at the real processes, and so does this test.
  const forced = process.env.KONA_DEV_CLAUDE_OPEN;
  // a file as the switch (the program reads it at every call): Claude Code is "open" for the move, and "closed" before Try again, in one run
  const switchFile = forced !== undefined && fs.existsSync(forced) ? forced : null;
  if (switchFile) fs.writeFileSync(switchFile, "1");
  let running = switchFile ? true : forced !== undefined ? forced === "1" : execFileSync("tasklist", ["/FI", "IMAGENAME eq claude.exe", "/NH"], { encoding: "utf8" }).toLowerCase().includes("claude.exe");
  console.log("Claude Code is treated as " + (running ? "open" : "closed") + (switchFile ? " (told by the switch file, which this test changes)" : forced !== undefined ? " (told by KONA_DEV_CLAUDE_OPEN)" : " (from the real processes)"));
  const key = (p) => p.replace(/\\/g, "/");
  if (running) {
    ok("Claude Code is open: the announcement says so, and offers Try again", /Claude Code is open/.test(said) && await c.ev(`[...document.querySelectorAll('[role="dialog"] button')].some((b) => b.textContent.trim() === 'Try again')`));
    // (Claude Code itself rewrites a login folder's .claude.json when Kona asks the account's status, so the bytes are not compared: what matters is that Kona added nothing and made no copy)
    const untouched = () => { const j = JSON.parse(fs.readFileSync(settingsFile, "utf8")); return !(P1.replace(/\\/g, "/") in (j.projects ?? {})) && !fs.existsSync(settingsFile + ".kona-before-move"); };
    ok("and Kona wrote nothing to the settings file: no entry for the new path, and no copy made", untouched(), fs.readFileSync(settingsFile, "utf8").slice(0, 200));
    await press('[role="dialog"]', "Try again");
    await wait(700);
    ok("Try again while it is still open changes nothing and still says so", /Claude Code is open/.test(await c.ev(`document.querySelector('[role="dialog"]').innerText`)) && untouched());
    if (switchFile) {
      // Claude Code is closed now: Try again copies the settings, and what was said before stays true
      fs.writeFileSync(switchFile, "0"); running = false;
      ok("Try again, now that Claude Code is closed, copies the settings", await press('[role="dialog"]', "Try again") && await c.waitFor(`/were copied to the new place/.test(document.querySelector('[role="dialog"]')?.innerText ?? '')`, 8000, 200), await c.ev(`document.querySelector('[role="dialog"]').innerText.slice(0, 300)`));
      const after = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
      ok("the entry is under the new path, exactly, and the old and other entries stay", eq(after.projects[key(P1)], settings.projects[key(P0)]) && eq(after.projects[key(P0)], settings.projects[key(P0)]) && eq(after.projects["Z:/another/project"], { x: 1 }));
      ok("a copy of the file from before is kept, and the Try again button is gone", fs.existsSync(settingsFile + ".kona-before-move") && !(await c.ev(`[...document.querySelectorAll('[role="dialog"] button')].some((b) => b.textContent.trim() === 'Try again')`)));
      ok("no temporary file was left", !fs.readdirSync(acct.config_dir).some((n) => n.endsWith(".tmp")));
    }
  } else {
    const now = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
    const entry = settings.projects[key(P0)];
    ok("Claude Code is closed: its settings for the project were copied to the new path, exactly", eq(now.projects[key(P1)], entry), JSON.stringify(now.projects[key(P1)]));
    ok("the announcement says so, and has no Try again button", /settings Claude Code keeps for this project[\s\S]*were copied to the new place/.test(said) && !(await c.ev(`[...document.querySelectorAll('[role="dialog"] button')].some((b) => b.textContent.trim() === 'Try again')`)));
    ok("the old entry and the other project's entry in that file are still there", eq(now.projects[key(P0)], entry) && eq(now.projects["Z:/another/project"], { x: 1 }));
    ok("a copy of the file as it was before is kept next to it", fs.existsSync(settingsFile + ".kona-before-move") && JSON.parse(fs.readFileSync(settingsFile + ".kona-before-move", "utf8")).projects[key(P0)] !== undefined && JSON.parse(fs.readFileSync(settingsFile + ".kona-before-move", "utf8")).projects[key(P1)] === undefined);
    ok("the file is still whole JSON, and no temporary file was left", !fs.readdirSync(acct.config_dir).some((n) => n.endsWith(".tmp")));
  }
  ok("the announcement says where the folder is now", said.includes(P1));
  ok("it says the conversations were copied", /earlier conversation was copied/.test(said));
  ok("it says Git's links were mended", /Git's links to its worktrees were mended/.test(said));
  ok("it says a ticket's worktree path was updated", /1 ticket had the path of their worktree updated/.test(said));
  ok("it lists the files that still have the old path", await c.ev(`(() => { const l = [...document.querySelectorAll('[data-moved-files] li')].map((x) => x.textContent); return l.some((x) => x.startsWith('start.ps1')) && l.some((x) => x.startsWith('.mcp.json')) && !l.some((x) => x.startsWith('clean.txt')) && !l.some((x) => x.startsWith('src/')); })()`));
  const prompt = await c.ev(`document.querySelector('[data-moved-prompt]')?.textContent ?? ''`);
  ok("it gives a prompt that names both places and the files", prompt.includes("Old place: " + P0) && prompt.includes("New place: " + P1) && prompt.includes("- start.ps1") && prompt.includes("- .mcp.json") && /relative to the project's root/.test(prompt));
  ok("the prompt names no tool and no person of this PC", !/Claude|Kenn|asus/i.test(prompt));
  ok("there is a button that copies the prompt", await c.ev(`[...document.querySelectorAll('[role="dialog"] button')].some((b) => b.textContent.trim() === 'Copy the prompt')`));
  await press('[role="dialog"]', "Done");
  await wait(300);

  ok("the old place is gone and the new one has everything", !fs.existsSync(P0) && ["src/app.js", "start.ps1", ".mcp.json", ".git", ".kona/tickets/T-0001.md", ".kona/worktrees/T-0001"].every((r) => fs.existsSync(path.join(P1, r))));
  ok("Kona's list points at the new folder", same((await projectNow()).folder, P1));
  ok("the screen shows the new folder", await c.waitFor(`document.querySelector('section[aria-label="Folder"]')?.innerText.toLowerCase().includes(${JSON.stringify(P1.toLowerCase())})`, 4000, 150));
  ok("Git works in the moved folder, with its history", git(P1, "log", "--oneline").includes("first") && gitOk(P1, "status", "--short"));
  const wtIn1 = path.join(P1, ".kona", "worktrees", "T-0001");
  ok("the worktree inside the folder works", gitOk(wtIn1, "status", "--short") && git(wtIn1, "branch", "--show-current") === "feat-in");
  ok("the worktree outside the folder works", gitOk(outsideWt, "status", "--short") && git(outsideWt, "branch", "--show-current") === "feat-out");
  const listed = git(P1, "worktree", "list", "--porcelain").split(/\r?\n/).filter((l) => l.startsWith("worktree ")).map((l) => flat(l.slice(9).trim()));
  ok("the repository knows the new place of the main folder and both worktrees, and none of the old", [P1, wtIn1, outsideWt].every((p) => listed.includes(flat(p))) && !listed.some((p) => p === flat(P0) || p.startsWith(flat(P0) + "/")), listed.join(" | "));
  ok("the ticket's worktree path follows the folder", fs.readFileSync(path.join(P1, ".kona", "tickets", "T-0001.md"), "utf8").includes("worktree: " + wtIn1));
  ok("the earlier conversation is under the new place, and the old one stays", fs.existsSync(path.join(historyOf(P1), "11111111-aaaa.jsonl")) && fs.existsSync(path.join(historyOf(P0), "11111111-aaaa.jsonl")));
  ok("Claude Code's notes for the project follow too", fs.existsSync(path.join(historyOf(P1), "memory", "MEMORY.md")));
  ok("the project's files were not changed (they still name the old path, for a person to fix)", fs.readFileSync(path.join(P1, "start.ps1"), "utf8").includes(P0));

  // ---- the owner moves the folder in Explorer, and uses Find it again ----
  await press("section[data-sheet]", "Close").catch(() => {});
  fs.mkdirSync(D, { recursive: true });
  fs.renameSync(P1, P2);
  await c.send("Page.reload");
  await wait(1500);
  ok("the welcome page is back", await c.waitFor("document.body.innerText.includes('Welcome to Kona')", 20000, 200));
  ok("the card says Folder not found", await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); return !!t && t.closest('.px-card').innerText.includes('Folder not found'); })()`, 8000, 200));
  ok("Git is broken until Kona follows (the worktrees point at the old place)", !gitOk(outsideWt, "status", "--short"));
  await c.ev(`window.__KONA_TEST_FOLDER__ = ${JSON.stringify(P2)}; true`);
  ok("Find it again points at the folder", await card(`const b = [...n.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Find it again'); if (!b) return false; b.click(); return true;`) && await c.waitFor(`(document.querySelector('[role="dialog"]')?.getAttribute('aria-label') ?? '') === 'The folder is found'`, 30000, 300));
  const found = await c.ev(`document.querySelector('[role="dialog"]').innerText`);
  ok("the announcement says Kona now points at it (it did not move it)", found.includes("Kona now points at " + P2) && !/Kona moved all of it/.test(found));
  await press('[role="dialog"]', "Done");
  await wait(300);
  ok("Git works again in the folder and in both worktrees", gitOk(P2, "status", "--short") && gitOk(path.join(P2, ".kona", "worktrees", "T-0001"), "status", "--short") && gitOk(outsideWt, "status", "--short"));
  ok("the ticket's worktree path follows again", fs.readFileSync(path.join(P2, ".kona", "tickets", "T-0001.md"), "utf8").includes("worktree: " + path.join(P2, ".kona", "worktrees", "T-0001")));
  ok("the earlier conversation is under the latest place", fs.existsSync(path.join(historyOf(P2), "11111111-aaaa.jsonl")) && fs.existsSync(path.join(historyOf(P2), "memory", "MEMORY.md")));
  ok("Kona's list points at the latest place", same((await projectNow()).folder, P2));
  const last = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
  if (!running) ok("after Find it again the settings entry follows to the latest place too", eq(last.projects[key(P2)], settings.projects[key(P0)]), JSON.stringify(last.projects[key(P2)]));
  else ok("while Claude Code is open the settings file got no entry for the latest place either", last.projects[key(P2)] === undefined);
} catch (e) {
  console.log("FAIL the test stopped: " + (e?.stack ?? e));
  failed++;
} finally {
  await cleanup();
  try { await c.send("Page.reload"); } catch { /* ignore */ }
  const left = (await invoke("list_projects").catch(() => [])).filter((p) => p.name === NAME).length;
  ok("the throwaway project, its folders and its conversations are gone", left === 0 && !fs.existsSync(root) && !fs.existsSync(historyOf(P1)) && !fs.existsSync(historyOf(P2)));
  c.close();
  console.log(failed === 0 ? "ALL PASSED" : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}
