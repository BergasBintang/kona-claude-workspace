// Moving a project to ANOTHER DRIVE (decision 125), in the REAL window (dev window with the test port, started with KONA_DEV_MOVE set to a file and KONA_DEV_CLAUDE_OPEN to a file, so that the
// disk-full, no-room and slow-copy cases can be set from here). One throwaway project on this PC's temp drive, with a Git repository and two linked worktrees, a ticket, earlier conversations,
// and what Windows makes difficult: a name with spaces and Unicode, an empty folder, a read-only file, a hidden folder, a junction, a path over 260 characters, a big file and a few hundred
// small ones. It is moved to the other drive and back, through the real screens. What is tried: the question with its numbers, Cancel, "not enough room", "the disk is full" half way, Stop
// half way, a file another program holds open (the copy stops and names it), a leftover temporary folder (Kona's own is cleaned, a stranger's is refused), the real copy with every step and
// count seen on the screen, the old folder left untouched, erasing it (refused for what is held open, done once it is let go), the way back, and a move inside one drive still being a rename.
// No model is called and nothing is spent. Everything it makes (on both drives, the project, its conversations) is removed again whatever happens.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { attach } from "./cdp.mjs";

const SWITCH = process.env.KONA_DEV_MOVE;
if (!SWITCH || !fs.existsSync(SWITCH)) { console.log("SKIP start the dev window with KONA_DEV_MOVE set to the path of an (empty) file"); process.exit(0); }
const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).then((v) => ({ v }), (e) => ({ e: String(e?.message ?? e) }))`).then((r) => { if (r.e !== undefined) throw new Error(r.e); return r.v; });
const invokeErr = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).then(() => 'ok', (e) => String(e?.message ?? e))`);
let failed = 0;
const ok = (name, v, detail = "") => { console.log((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).replace(/\s+/g, " ").slice(0, 320) + "]" : "")); if (!v) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name) => { if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, name + ".png")); } };
const slug = (p) => p.replace(/[^A-Za-z0-9]/g, "-");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
const gitOk = (cwd, ...args) => { try { git(cwd, ...args); return true; } catch { return false; } };
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const flat = (p) => p.replace(/\\/g, "/").toLowerCase();
const put = (base, rel, text) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const V = (p) => "\\\\?\\" + path.resolve(p); // the long form, for paths over 260 characters

const NAME = "kona-move-across";
const root = path.join(os.tmpdir(), `kona-across-${process.pid}`);
const here = path.parse(root).root.toUpperCase(); // the drive this PC's temp folder is on
const otherRoot = ["C:\\", "D:\\"].find((d) => d !== here && fs.existsSync(d));
if (!otherRoot) { console.log("SKIP this PC has no second drive (C: and D:)"); process.exit(0); }
const A = path.join(root, "work"), P0 = path.join(A, "moveme"), outsideWt = path.join(A, "moveme-outside-worktree");
const FAR = path.join(otherRoot, `kona-across-far-${process.pid}`), PF = path.join(FAR, "moveme"), TEMP = PF + ".kona-moving";
const BACK = path.join(root, "back"), PB = path.join(BACK, "moveme"), AGAIN = path.join(root, "again"), PA = path.join(AGAIN, "moveme");
let child = null;
const holders = [];
const hold = (file) => { const h = spawn("powershell.exe", ["-NoProfile", "-Command", `$f = [System.IO.File]::Open('${file.replace(/'/g, "''")}', 'Open', 'ReadWrite', 'None'); Start-Sleep -Seconds 900`], { stdio: "ignore" }); holders.push(h); return h; };
const release = async (h) => { try { h.kill(); } catch { /* ignore */ } await wait(900); };

const before = await invoke("list_projects");
const account = before.find((p) => p.account)?.account ?? null;
const accounts = await invoke("list_accounts");
const configDir = accounts.find((a) => a.id === account)?.config_dir ?? path.join(os.homedir(), ".claude");
const historyOf = (folder) => path.join(configDir, "projects", slug(folder));
const setSwitch = (text) => fs.writeFileSync(SWITCH, text);
const rm = (p) => { try { execFileSync("cmd", ["/c", "attrib", "-R", "-H", "-S", path.join(p, "*"), "/S", "/D"], { stdio: "ignore" }); } catch { /* ignore */ } try { fs.rmSync(V(p), { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }); } catch { /* ignore */ } };
const cleanup = async () => {
  setSwitch("");
  for (const h of holders) { try { h.kill(); } catch { /* ignore */ } }
  try { child?.kill(); } catch { /* ignore */ }
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch { /* ignore */ }
  for (const d of [P0, PF, PB, PA]) fs.rmSync(historyOf(d), { recursive: true, force: true });
  await wait(1200);
  for (const d of [FAR, root]) rm(d);
};
const projectNow = async () => (await invoke("list_projects")).find((p) => p.name === NAME);
const press = (scope, text) => c.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope)} + ' button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
const dialog = () => c.ev(`document.querySelector('[role="dialog"]')?.innerText ?? ''`);
const dialogs = () => c.ev(`[...document.querySelectorAll('[role="dialog"]')].map((d) => d.getAttribute('aria-label'))`);
const pressTop = (text) => c.ev(`(() => { const d = [...document.querySelectorAll('[role="dialog"]')].pop(); const b = d && [...d.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
const alerts = () => c.ev(`[...document.querySelectorAll('[role="alert"]')].map((e) => e.innerText).join(' | ')`);
const clickMove = async (parent) => { await c.ev(`window.__KONA_TEST_FOLDER__ = ${JSON.stringify(parent)}; true`); return c.ev(`(() => { const b = [...document.querySelectorAll('section[aria-label="Folder"] button')].find((b) => b.textContent.trim().startsWith('Move to another folder')); if (!b || b.disabled) return false; b.click(); return true; })()`); };
const waitDialog = (title, ms = 15000) => c.waitFor(`(document.querySelector('[role="dialog"]')?.getAttribute('aria-label') ?? '') === ${JSON.stringify(title)}`, ms, 150);
const waitAlert = (text, ms = 15000) => c.waitFor(`[...document.querySelectorAll('[role="alert"]')].some((e) => e.innerText.includes(${JSON.stringify(text)}))`, ms, 150);

// the same tree, as a list of "path size" (files) and "path/" (folders) and "path -> target" (links); links are not followed
const listing = (dir) => {
  const out = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(V(d), { withFileTypes: true })) {
      const p = path.join(d, e.name), r = rel ? rel + "/" + e.name : e.name;
      const st = fs.lstatSync(V(p));
      if (st.isSymbolicLink()) out.push(r + " -> link");
      else if (st.isDirectory()) { out.push(r + "/"); walk(p, r); }
      else out.push(r + " " + st.size);
    }
  };
  walk(dir, "");
  return out.sort();
};
const mine = (l) => l.filter((x) => !x.startsWith(".kona/") && !x.startsWith(".git/worktrees/") && !x.startsWith(".git/index"));
const untouched = (l) => l.filter((x) => !x.startsWith(".kona/"));
const countFiles = (l) => l.filter((x) => !x.endsWith("/") && !x.endsWith("-> link")).length;
const hash = (p) => crypto.createHash("sha256").update(fs.readFileSync(V(p))).digest("hex");
const attrib = (p) => execFileSync("attrib", ["/D", path.resolve(p)], { encoding: "utf8" }).slice(0, 12);

try {
  if (!account) { console.log("SKIP no project with an account to borrow"); process.exit(0); }
  for (const p of before) if (p.name === NAME) await invoke("remove_project", { id: p.id });
  for (const d of [A, FAR, BACK, AGAIN]) fs.mkdirSync(d, { recursive: true });

  // ---- a real Git folder, with what Windows makes difficult ----
  fs.mkdirSync(P0, { recursive: true });
  git(P0, "init", "-q");
  put(P0, "src/app.js", "console.log('hi');\n");
  put(P0, "start.ps1", `cd ${P0}\nnode src\\app.js\n`);
  put(P0, ".mcp.json", JSON.stringify({ mcpServers: { local: { command: "node", args: [P0 + "\\mcp.js"] } } }, null, 1));
  put(P0, "Résumé 日本 file.txt", "unicode and spaces\n");
  put(P0, "a folder/with spaces.md", "spaces\n");
  put(P0, "locked/hold-me.db", "a program may hold this open\n");
  put(P0, "read-only.txt", "read only\n");
  put(P0, "real/inside.txt", "inside the project\n");
  fs.mkdirSync(path.join(P0, "empty", "nested"), { recursive: true });
  fs.writeFileSync(path.join(P0, "big.bin"), crypto.randomBytes(12 * 1024 * 1024));
  for (let i = 0; i < 300; i++) put(P0, `many/d${i % 10}/f${i}.txt`, `file ${i}\n`);
  put(P0, ".hidden-folder/inside.txt", "hidden\n");
  let longDir = P0;
  for (let i = 0; i < 9; i++) longDir = path.join(longDir, `a-folder-with-a-fairly-long-name-${String(i).padStart(2, "0")}-xxxxxxxxxxxxxxxxxxxxxxxxxx`);
  fs.mkdirSync(V(longDir), { recursive: true });
  fs.writeFileSync(V(path.join(longDir, "deep-file.txt")), "deep\n");
  git(P0, "add", ".");
  git(P0, "commit", "-q", "-m", "first");
  execFileSync("cmd", ["/c", "attrib", "+R", path.join(P0, "read-only.txt")]);
  execFileSync("cmd", ["/c", "attrib", "+H", path.join(P0, ".hidden-folder"), "/D"]);
  execFileSync("cmd", ["/c", "mklink", "/J", path.join(P0, "link-to-real"), path.join(P0, "real")], { stdio: "ignore" });
  fs.mkdirSync(path.join(P0, ".kona", "worktrees"), { recursive: true });
  const wtIn = path.join(P0, ".kona", "worktrees", "T-0001");
  git(P0, "worktree", "add", "-q", "-b", "feat-in", wtIn);
  git(P0, "worktree", "add", "-q", "-b", "feat-out", outsideWt);
  put(P0, ".kona/tickets/T-0001.md", `---\nid: T-0001\ntitle: A ticket with a worktree\nstatus: in-progress\nrole: \nraised_by: owner\nsessions: \nnext: x\nwaiting: false\nown_copy: yes\nbranch: feat-in\nworktree: ${wtIn}\nblocked_by: \nworkflow: \ncreated: 2026-12-01 10:00\nupdated: 2026-12-01 10:00\n---\nbody\n`);
  put(historyOf(P0), "11111111-aaaa.jsonl", JSON.stringify({ type: "user", message: "hello" }) + "\n");
  const id = (await invoke("add_project", { folder: P0, name: NAME, account })).project.id;
  ok("the throwaway project is added", !!id);
  const L0 = listing(P0);
  console.log(`the throwaway folder: ${countFiles(L0)} files, ${L0.filter((x) => x.endsWith("/")).length} folders, one junction, a path of ${path.join(longDir, "deep-file.txt").length} characters, on ${here} (it goes to ${otherRoot})`);
  const bigHash = hash(path.join(P0, "big.bin"));
  const status0 = git(P0, "status", "--short");

  // ---- Settings of the project ----
  await c.send("Page.reload");
  await wait(1500);
  ok("the welcome page is back", await c.waitFor("document.body.innerText.includes('Welcome to Kona')", 20000, 200));
  ok("its card is ready to open", await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); return !!b && !b.disabled; })()`, 20000, 300));
  ok("the project opens", await c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...t.closest('.px-card').querySelectorAll('button')].find((x) => x.textContent.trim() === 'Open'); if (!b || b.disabled) return false; b.click(); return true; })()`));
  ok("it is the throwaway project that is open", await c.waitFor(`document.querySelector('header')?.innerText.includes(${JSON.stringify(NAME)})`, 10000, 200));
  ok("the office is drawn", await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200));
  ok("Settings opens", await c.ev(`(() => { const e = document.querySelector('[aria-label="Open Settings"]'); if (!e) return false; e.click(); return true; })()`));
  ok("the Folder section offers Move to another folder", await c.waitFor(`[...document.querySelectorAll('section[aria-label="Folder"] button')].some((b) => b.textContent.trim().startsWith('Move to another folder'))`, 6000, 200));

  // ---- the question, with its numbers ----
  const files0 = countFiles(listing(P0));
  ok("the move button is pressed", await clickMove(FAR));
  ok("a question comes first", await waitDialog(`Move ${NAME}?`), JSON.stringify(await dialogs()));
  const ask = await dialog();
  console.log(ask.split("\n").filter(Boolean).join(" / ").slice(0, 900));
  await shot("across-question");
  ok("it names both places", ask.includes(P0) && ask.includes("to " + PF));
  ok("it says Windows cannot rename onto another drive, so Kona copies", /cannot rename a folder onto another drive, so Kona copies it/.test(ask));
  ok("it counts the files exactly", ask.includes(`${files0.toLocaleString("en-US")} files`), ask.match(/[\d,]+ files, [\d.]+ [KMG]B/)?.[0]);
  ok("it says how much room it needs on which drive, and how much there is", new RegExp(`needs about [\\d.]+ [KMG]B on ${otherRoot.slice(0, 2)}, which has [\\d.]+ [KMG]B free`, "i").test(ask), ask.match(/needs about[^.]*\./)?.[0]);
  ok("it says the old folder is not touched and that Stop is there", /old folder is not touched/.test(ask) && /press Stop/.test(ask));
  ok("it names the one junction", /1 link to other folders will be made again as links/.test(ask));
  ok("its button says what happens", await c.ev(`[...document.querySelectorAll('[role="dialog"] button')].some((b) => b.textContent.trim() === 'Copy it and move')`));
  await press('[role="dialog"]', "Cancel");
  await wait(300);
  ok("Cancel changes nothing: the old folder, the project, and nothing on the other drive", same((await projectNow()).folder, P0) && fs.existsSync(path.join(P0, "src", "app.js")) && !fs.existsSync(PF) && !fs.existsSync(TEMP));

  // ---- not enough room: refused before anything is written ----
  setSwitch("free=1048576");
  ok("the move button is pressed", await clickMove(FAR));
  ok("it is refused with the numbers, and no question is asked", await waitAlert("not enough room"), await alerts());
  ok("it names the drive and says nothing was changed", /not enough room on [A-Z]:[^|]*Nothing was changed/.test(await alerts()));
  ok("and no question is on the screen, nothing was written", (await dialogs()).length === 0 && !fs.existsSync(PF) && !fs.existsSync(TEMP));
  setSwitch("");

  // ---- the disk fills up half way ----
  setSwitch("fail_after=40");
  await clickMove(FAR); await waitDialog(`Move ${NAME}?`);
  await press('[role="dialog"]', "Copy it and move");
  ok("the disk is full half way: Kona says so, in plain words, naming a file", await waitAlert("the disk is full", 30000), await alerts());
  ok("the dialog of the move closed", await c.waitFor(`document.querySelectorAll('[role="dialog"]').length === 0`, 8000, 150));
  ok("nothing is left on the other drive, not even the temporary folder", !fs.existsSync(PF) && !fs.existsSync(TEMP));
  ok("the old folder is whole, and the project is where it was", eq(untouched(listing(P0)), untouched(L0)) && same((await projectNow()).folder, P0));
  setSwitch("");

  // ---- Stop, half way ----
  setSwitch("slow_ms=30");
  await clickMove(FAR); await waitDialog(`Move ${NAME}?`);
  await press('[role="dialog"]', "Copy it and move");
  ok("the steps are on the screen, and the copy counts its files", await c.waitFor(`(() => { const e = document.querySelector('[data-step-count="copy"]'); return !!e && /^[\\d,]+ of [\\d,]+ files/.test(e.textContent) && Number(e.textContent.split(' ')[0].replace(/,/g, '')) > 5; })()`, 20000, 100), await c.ev(`document.querySelector('[data-move-progress]')?.innerText ?? ''`));
  await shot("across-copying");
  ok("a Stop button is there", await c.ev(`[...document.querySelectorAll('[role="dialog"] button')].some((b) => b.textContent.trim() === 'Stop')`));
  ok("Stop is pressed", await press('[role="dialog"]', "Stop"));
  ok("the copy stops and Kona says nothing was changed", await waitAlert("Stopped", 20000), await alerts());
  ok("the dialog closed", await c.waitFor(`document.querySelectorAll('[role="dialog"]').length === 0`, 8000, 150));
  ok("the partial copy is removed", !fs.existsSync(PF) && !fs.existsSync(TEMP));
  ok("the old folder is whole, and the project is where it was", eq(untouched(listing(P0)), untouched(L0)) && same((await projectNow()).folder, P0));
  setSwitch("");

  // ---- a program holds a file open ----
  const h1 = hold(path.join(P0, "locked", "hold-me.db"));
  await wait(2500);
  await clickMove(FAR); await waitDialog(`Move ${NAME}?`);
  await press('[role="dialog"]', "Copy it and move");
  ok("the copy stops and names the file, and says another program has it open", await waitAlert("locked/hold-me.db", 30000) && /another program has it open/.test(await alerts()), await alerts());
  ok("nothing is left on the other drive", await c.waitFor(`document.querySelectorAll('[role="dialog"]').length === 0`, 8000, 150) && !fs.existsSync(PF) && !fs.existsSync(TEMP));
  ok("the old folder is whole", eq(untouched(listing(P0)), untouched(L0)) && same((await projectNow()).folder, P0));
  await release(h1);

  // ---- a leftover temporary folder: a stranger's is refused, Kona's own is cleaned ----
  put(FAR, "moveme.kona-moving/theirs.txt", "not Kona's\n");
  const refusal = await invokeErr("plan_move", { id, parent: FAR });
  ok("a folder with that name that is not Kona's is refused, and left alone", /already something called moveme\.kona-moving/.test(refusal) && fs.readFileSync(path.join(TEMP, "theirs.txt"), "utf8") === "not Kona's\n", refusal);
  rm(TEMP);
  put(FAR, "moveme.kona-moving/.kona-move-in-progress", "x");
  put(FAR, "moveme.kona-moving/half/copied.txt", "half");
  ok("Kona's own leftover (it has the marker) is not an obstacle", (await invokeErr("plan_move", { id, parent: FAR })) === "ok");

  // ---- a folder that is a link back into the project is the project itself ----
  const alias = path.join(FAR, "alias-into-project");
  execFileSync("cmd", ["/c", "mklink", "/J", alias, path.join(P0, "real")], { stdio: "ignore" });
  const into = await invokeErr("plan_move", { id, parent: alias });
  ok("a junction on the other drive that leads back into the project is seen through and refused", /into itself/.test(into), into);
  fs.rmdirSync(alias);
  ok("the folder the junction led to is untouched", fs.readFileSync(path.join(P0, "real", "inside.txt"), "utf8") === "inside the project\n");

  // ---- the real move, the way you will do it ----
  await clickMove(FAR); await waitDialog(`Move ${NAME}?`);
  await c.ev(`(async () => {
    window.__moveEvents = []; window.__prog = [];
    const cb = window.__TAURI_INTERNALS__.transformCallback((e) => { const s = e.payload.step + ':' + (String(e.payload.state).startsWith('progress') ? 'progress' : e.payload.state); const l = window.__moveEvents; if (l[l.length - 1] !== s) l.push(s); });
    await window.__TAURI_INTERNALS__.invoke("plugin:event|listen", { event: "move-progress", target: { kind: "Any" }, handler: cb });
    new MutationObserver(() => { const d = document.querySelector('[data-move-progress]'); if (d) window.__prog.push(d.querySelector('[data-move-count]').textContent + ' | ' + [...d.querySelectorAll('li')].map((li) => li.dataset.state[0]).join('') + ' | ' + [...d.querySelectorAll('[data-step-count]')].map((e) => e.textContent).join(' ; ')); }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    return true; })()`);
  const t0 = Date.now();
  ok("Copy it and move is pressed", await press('[role="dialog"]', "Copy it and move"));
  await wait(500);
  await shot("across-moving");
  ok("the project is copied", await waitDialog("The project is copied to the other drive", 120000), JSON.stringify(await dialogs()) + " " + await alerts());
  console.log(`the copy took ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await wait(300);
  const said = await dialog();
  console.log(said.split("\n").filter(Boolean).slice(0, 16).join("\n"));
  await shot("across-done");
  const events = await c.ev("window.__moveEvents");
  ok("the window was told every step in order, the copy and the check counting as they went", JSON.stringify(events) === JSON.stringify(["space:start", "space:done", "copy:start", "copy:progress", "copy:done", "verify:start", "verify:progress", "verify:done", "switch:start", "switch:done", "save:start", "save:done", "history:start", "history:done", "git:start", "git:done", "tickets:start", "tickets:done", "claude:start", "claude:done", "scan:start", "scan:done"]), events.join(" "));
  const prog = await c.ev("window.__prog");
  const pct = prog.map((p) => Number(p.match(/· (\d+)%/)?.[1]));
  ok("a dialog with ten steps was on the screen while it ran, from 0%", prog.length > 0 && pct[0] === 0 && /of 10 /.test(prog[0]), prog[0]);
  ok("it counted up and never back, and ended at 10 of 10 and 100%", pct.every((n, i) => i === 0 || n >= pct[i - 1]) && prog[prog.length - 1].startsWith("10 of 10 · 100%"), prog[prog.length - 1]);
  ok("it showed the copy's own count under its step (files and size)", prog.some((p) => /[\d,]+ of [\d,]+ files · [\d.]+ [KMG]B of [\d.]+ [KMG]B/.test(p)), prog.find((p) => /files ·/.test(p)));
  ok("and the check's count (items)", prog.some((p) => /[\d,]+ of [\d,]+ items/.test(p)));
  ok("it says where the folder is now, that it was copied and checked", said.includes(PF) && /copied all of it to the other drive/.test(said) && /checked the copy/.test(said));
  ok("it says the old folder is still there and was not changed", said.includes(P0) && /still there and was not changed/.test(said));
  ok("it offers to erase the old folder", await c.ev(`[...document.querySelectorAll('[data-old-folder] button')].some((b) => b.textContent.trim() === 'Erase the old folder…')`));
  ok("it says the conversations, Git's links and the ticket followed", /earlier conversation was copied/.test(said) && /Git's links to its worktrees were mended/.test(said) && /1 ticket had the path of their worktree updated/.test(said), said.slice(0, 600));

  // ---- what is on the other drive, and what is left on this one ----
  const LF = listing(PF);
  const strip = mine;
  ok("the old folder is untouched (the same names, sizes and folders as before)", eq(untouched(listing(P0)), untouched(L0)));
  ok("the copy has the same names, sizes and folders (links as links)", eq(strip(LF), strip(L0)), `${LF.length} vs ${L0.length}`);
  ok("the big file is byte for byte the same", hash(path.join(PF, "big.bin")) === bigHash);
  ok("the Unicode name, the spaces and the empty folders arrived", fs.existsSync(path.join(PF, "Résumé 日本 file.txt")) && fs.existsSync(path.join(PF, "a folder", "with spaces.md")) && fs.existsSync(path.join(PF, "empty", "nested")));
  ok("the path of over 260 characters arrived", fs.readFileSync(V(path.join(PF, path.relative(P0, longDir), "deep-file.txt")), "utf8") === "deep\n");
  ok("the read-only file is still read-only, and the hidden folder is still hidden", /R/.test(attrib(path.join(PF, "read-only.txt"))) && /H/.test(attrib(path.join(PF, ".hidden-folder"))), attrib(path.join(PF, "read-only.txt")) + " | " + attrib(path.join(PF, ".hidden-folder")));
  const linkTarget = fs.readlinkSync(path.join(PF, "link-to-real")).replace(/^\\\\\?\\/, "");
  ok("the junction is a junction, and now points into the NEW folder", fs.lstatSync(path.join(PF, "link-to-real")).isSymbolicLink() && same(linkTarget, path.join(PF, "real")), linkTarget);
  ok("through it the file is there", fs.readFileSync(path.join(PF, "link-to-real", "inside.txt"), "utf8") === "inside the project\n");
  ok("no temporary folder and no marker is left", !fs.existsSync(TEMP) && !fs.existsSync(path.join(PF, ".kona-move-in-progress")));
  ok("Kona's list points at the new folder", same((await projectNow()).folder, PF));
  ok("the screen shows the new folder", await c.waitFor(`document.querySelector('section[aria-label="Folder"]')?.innerText.toLowerCase().includes(${JSON.stringify(PF.toLowerCase())})`, 4000, 150));
  ok("Git sees the copy as clean, with the same history", git(PF, "status", "--short") === status0 && git(PF, "log", "--oneline").includes("first"), git(PF, "status", "--short"));
  const wtIn1 = path.join(PF, ".kona", "worktrees", "T-0001");
  ok("the worktree inside the folder works, from the new place", gitOk(wtIn1, "status", "--short") && git(wtIn1, "branch", "--show-current") === "feat-in");
  ok("the worktree outside the folder works, and belongs to the new place", gitOk(outsideWt, "status", "--short") && git(outsideWt, "branch", "--show-current") === "feat-out");
  const listed = git(PF, "worktree", "list", "--porcelain").split(/\r?\n/).filter((l) => l.startsWith("worktree ")).map((l) => flat(l.slice(9).trim()));
  ok("the repository knows the new place of the main folder and both worktrees, and none of the old", [PF, wtIn1, outsideWt].every((p) => listed.includes(flat(p))) && !listed.some((p) => p === flat(P0) || p.startsWith(flat(P0) + "/")), listed.join(" | "));
  ok("the ticket's worktree path follows the folder", fs.readFileSync(path.join(PF, ".kona", "tickets", "T-0001.md"), "utf8").includes("worktree: " + wtIn1));
  ok("the earlier conversation is under the new place, and the old one stays", fs.existsSync(path.join(historyOf(PF), "11111111-aaaa.jsonl")) && fs.existsSync(path.join(historyOf(P0), "11111111-aaaa.jsonl")));
  ok("the project's files were not changed (they still name the old path, for a person to fix)", fs.readFileSync(path.join(PF, "start.ps1"), "utf8").includes(P0));

  // ---- erasing the old folder: held open, then let go ----
  const h2 = hold(path.join(P0, "locked", "hold-me.db"));
  await wait(2500);
  ok("Erase the old folder is pressed", await press('[data-old-folder]', "Erase the old folder…"));
  ok("a question comes first, with the path and the Recycle Bin warning", await c.waitFor(`(document.querySelectorAll('[role="dialog"]')[1]?.getAttribute('aria-label') ?? '') === 'Erase the old folder?'`, 5000, 150) && /does not go to the Recycle Bin/.test(await c.ev(`document.querySelectorAll('[role="dialog"]')[1].innerText`)));
  await shot("across-erase-question");
  ok("Erase it is pressed", await pressTop("Erase it"));
  ok("what is held open cannot be erased: the screen says so and names it", await c.waitFor(`!!document.querySelector('[data-erase-failed]')`, 30000, 200) && /hold-me\.db/.test(await c.ev(`document.querySelector('[data-erase-failed]').innerText`)), await c.ev(`document.querySelector('[data-erase-failed]')?.innerText ?? ''`));
  await shot("across-erase-held");
  ok("the rest of the old folder was erased, and the held file is still there", !fs.existsSync(path.join(P0, "src")) && fs.existsSync(path.join(P0, "locked", "hold-me.db")));
  ok("the new folder is whole and the project works", fs.existsSync(path.join(PF, "src", "app.js")) && git(PF, "status", "--short") === status0 && same((await projectNow()).folder, PF));
  await release(h2);
  ok("Erase the old folder is still offered, and is pressed again", await press('[data-old-folder]', "Erase the old folder…"));
  await wait(400);
  ok("Erase it is pressed again", await pressTop("Erase it"));
  ok("now it is erased, and the screen says so", await c.waitFor(`(document.querySelector('[role="dialog"]')?.innerText ?? '').includes('is erased.')`, 30000, 200), (await dialog()).slice(0, 300));
  ok("the old folder is gone, links, read-only files and the long path included", !fs.existsSync(P0));
  ok("the new folder still has everything (the junction's target was not followed)", eq(strip(listing(PF)), strip(L0)) && hash(path.join(PF, "big.bin")) === bigHash);
  ok("the erase button is gone", !(await c.ev(`[...document.querySelectorAll('[data-old-folder] button')].some((b) => b.textContent.trim() === 'Erase the old folder…')`)));
  await press('[role="dialog"]', "Done");
  await wait(400);

  // ---- and back to the first drive ----
  ok("the move back is pressed", await clickMove(BACK));
  ok("a question comes first, for the other direction too", await waitDialog(`Move ${NAME}?`) && /cannot rename a folder onto another drive/.test(await dialog()) && (await dialog()).includes(`to ${PB}`), (await dialog()).slice(0, 200));
  ok("Copy it and move is pressed", await press('[role="dialog"]', "Copy it and move"));
  ok("the project is copied back", await waitDialog("The project is copied to the other drive", 120000), await alerts());
  const backSaid = await dialog();
  ok("the way back says the same things", backSaid.includes(PB) && /copied all of it to the other drive/.test(backSaid) && /still there and was not changed/.test(backSaid));
  ok("Kona's list points at the first drive again", same((await projectNow()).folder, PB));
  ok("the copy back has the same names, sizes and folders, and Git is clean", eq(strip(listing(PB)), strip(L0)) && git(PB, "status", "--short") === status0 && hash(path.join(PB, "big.bin")) === bigHash);
  ok("both worktrees work from the first drive", gitOk(path.join(PB, ".kona", "worktrees", "T-0001"), "status", "--short") && gitOk(outsideWt, "status", "--short"));
  ok("the junction points into the folder on the first drive", same(fs.readlinkSync(path.join(PB, "link-to-real")).replace(/^\\\\\?\\/, ""), path.join(PB, "real")));
  await c.ev(`(() => { const b = [...document.querySelectorAll('[data-old-folder] button')].find((x) => x.textContent.trim() === 'Erase the old folder…'); if (b) b.click(); return !!b; })()`);
  await wait(400);
  await pressTop("Erase it");
  ok("the old folder on the other drive is erased", await c.waitFor(`(document.querySelector('[role="dialog"]')?.innerText ?? '').includes('is erased.')`, 30000, 200) && !fs.existsSync(PF));
  await press('[role="dialog"]', "Done");
  await wait(400);

  // ---- a move inside one drive is still a rename ----
  ok("a move inside the drive is pressed", await clickMove(AGAIN));
  ok("its question is the old one (a rename, with the put-back promise)", await waitDialog(`Move ${NAME}?`) && /put back where it was/.test(await dialog()) && !/Kona copies/.test(await dialog()) && await c.ev(`[...document.querySelectorAll('[role="dialog"] button')].some((b) => b.textContent.trim() === 'Move it')`), (await dialog()).slice(0, 250));
  await c.ev(`window.__moveEvents = []; true`);
  await press('[role="dialog"]', "Move it");
  ok("the project is moved", await waitDialog("The project is moved", 60000));
  ok("it is a rename: the steps are move first, and there is no erase button", JSON.stringify((await c.ev("window.__moveEvents")).slice(0, 2)) === JSON.stringify(["move:start", "move:done"]) && !(await c.ev(`!!document.querySelector('[data-old-folder]')`)));
  ok("the old place is gone at once, and Git works", !fs.existsSync(PB) && same((await projectNow()).folder, PA) && gitOk(PA, "status", "--short"));
  await press('[role="dialog"]', "Done");
} catch (e) {
  console.log("FAIL the test stopped: " + (e?.stack ?? e));
  failed++;
} finally {
  await cleanup();
  try { await c.send("Page.reload"); } catch { /* ignore */ }
  const left = (await invoke("list_projects").catch(() => [])).filter((p) => p.name === NAME).length;
  ok("the throwaway project and its folders on both drives are gone", left === 0 && !fs.existsSync(root) && !fs.existsSync(FAR) && !fs.existsSync(outsideWt));
  c.close();
  console.log(failed === 0 ? "ALL PASSED" : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
