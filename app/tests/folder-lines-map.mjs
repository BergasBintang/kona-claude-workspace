// The changes of 2026-12-04 in the REAL window: (1) a project whose folder is gone, "Find it again" (move), and Remove with erase; (2) Journey lines that go round boxes,
// start at their own place on a box and keep their words off the boxes; (3) the Brain map that draws lines only for the dot picked, with arrowheads and both-ways lines.
// Run against the dev window started with the test port:
//   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223 npm run tauri dev      then      node tests/folder-lines-map.mjs
// It adds ONE throwaway project (a folder in the temp folder) with the account of the first project that has one, starts no session and calls no model, and removes the project,
// its folders and the fake conversation files it made, whatever happens. Screenshots go to SHOT_DIR when that is set.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
try { const w0 = await c.send("Browser.getWindowForTarget"); await c.send("Browser.setWindowBounds", { windowId: w0.result.windowId, bounds: { windowState: "maximized" } }); await new Promise((r) => setTimeout(r, 800)); } catch { /* fine */ }
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
let failed = 0;
const note = (s) => console.log(s);
const ok = (name, v, detail = "") => { note((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + detail + "]" : "")); if (!v) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name) => { if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, name + ".png")); } };
const slug = (p) => p.replace(/[^A-Za-z0-9]/g, "-");

const root = path.join(os.tmpdir(), `kona-folder-lines-map-${process.pid}`);
const NAME = "kona-folder-lines-map";
const p1 = path.join(root, "first-place"), p2 = path.join(root, "second-place"), p3 = path.join(root, "third-place");
const put = (base, rel, text) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const noteFile = (base, id, title, body) => put(base, `.kona/brain/${id}.md`, `---\ntitle: ${title}\n---\n# ${title}\n\n${body}\n`);
const journeyNote = (base, journey) => put(base, ".kona/brain/cv-journey.md", `---\ntitle: CV check\nkind: journey\n---\n# CV check\n\nWords around the map.\n\n\`\`\`journey\n${JSON.stringify(journey, null, 1)}\n\`\`\`\n`);

// the screenshot of the owner: three boxes in one row, and a line from the first that skips the second (its words are "scan, cannot read")
const journey = {
  title: "CV check",
  lanes: [{ id: "visitor", name: "Visitor", actor: "person" }, { id: "system", name: "System", actor: "system" }],
  steps: [
    { id: "read", name: "Read the CV text", lane: "system", start: true, next: [{ to: "scan", label: "text found" }], errors: [{ text: "scan, cannot read", to: "delete" }, { text: "no text at all", to: "ask" }], status: "built", updated: "2026-12-01" },
    { id: "scan", name: "Scan against the ATS rules (no AI model)", lane: "system", next: [{ to: "delete" }], status: "built", updated: "2026-12-01" },
    { id: "delete", name: "Delete the free-check file and its text at once", lane: "system", end: true, status: "built", updated: "2026-12-01" },
    { id: "ask", name: "Ask for another file", lane: "visitor", end: true, status: "not-built" },
  ],
};

const before = await invoke("list_projects");
const account = before.find((p) => p.account)?.account ?? null;
const accounts = await invoke("list_accounts");
const configDir = accounts.find((a) => a.id === account)?.config_dir ?? path.join(os.homedir(), ".claude");
const historyOf = (folder) => path.join(configDir, "projects", slug(folder));
let id = null;
const cleanup = async () => {
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch { /* ignore */ }
  for (const d of [p1, p2, p3]) fs.rmSync(historyOf(d), { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
};
try {
  if (!account) { note("SKIP no project with an account to borrow"); process.exit(0); }
  for (const p of before) if (p.name === NAME) await invoke("remove_project", { id: p.id });
  fs.mkdirSync(p1, { recursive: true });
  put(p1, "keep.txt", "the project's own file");
  // the fake conversation Claude Code would have filed under the first place
  put(historyOf(p1), "11111111-aaaa.jsonl", JSON.stringify({ type: "user", message: "hello" }) + "\n");

  // ===== 1. a project whose folder is gone =====
  id = (await invoke("add_project", { folder: p1, name: NAME, account })).project.id;
  ok("a project is not marked missing while its folder is there", (await invoke("list_projects")).find((p) => p.id === id)?.missing === false);
  fs.rmSync(p1, { recursive: true, force: true });
  ok("when the folder is deleted the project is marked missing, and is still on the list", (await invoke("list_projects")).find((p) => p.id === id)?.missing === true);
  await c.send("Page.reload");
  await wait(1500);
  ok("the welcome page is back", await c.waitFor("document.body.innerText.includes('Welcome to Kona')", 20000, 200));
  const card = (js) => c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); if (!t) return null; let n = t; while (n && !n.classList.contains('px-card')) n = n.parentElement; if (!n) return null; ${js} })()`);
  ok("the card says Folder not found", await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); return !!t && t.closest('.px-card').innerText.includes('Folder not found'); })()`, 8000, 200));
  const buttons = await card("return [...n.querySelectorAll('button')].map((b) => b.textContent.trim());");
  ok("it offers Find it again and Remove from Kona, and no Open", buttons.includes("Find it again") && buttons.includes("Remove from Kona") && !buttons.includes("Open"), buttons.join());
  ok("it no longer asks which account the project uses", !(await card("return n.innerText.includes('Which account');")));
  await shot("missing-card");

  // Remove from the card: the dialog has one choice only (a missing folder has no .kona folder), and Cancel changes nothing
  await card("[...n.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Remove from Kona').click(); return true;");
  ok("the Remove dialog opens", await c.waitFor(`!!document.querySelector('[role="dialog"]')`, 4000, 100));
  const dlg = await c.ev(`(() => { const d = document.querySelector('[role="dialog"]'); return { text: d.innerText, toggles: [...d.querySelectorAll('[aria-pressed]')].map((b) => b.textContent.trim()), confirm: [...d.querySelectorAll('button')].map((b) => b.textContent.trim()) }; })()`);
  ok("it offers only the conversations-and-costs choice", dlg.toggles.length === 1 && /conversations and costs/.test(dlg.toggles[0]), dlg.toggles.join(" | "));
  ok("the default says what stays", /stay, and adding the project again brings them back/.test(dlg.text), dlg.text.slice(0, 200));
  await shot("remove-dialog");
  await c.ev(`[...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent.trim() === 'Cancel').click(); true`);
  await wait(300);
  ok("Cancel leaves the project on the list", (await invoke("list_projects")).some((p) => p.id === id));

  // Find it again: the folder is chosen (the test answers the dialog in advance) and the conversation follows
  fs.mkdirSync(p2, { recursive: true });
  put(p2, "keep.txt", "the project's own file, moved");
  await c.ev(`window.__KONA_TEST_FOLDER__ = ${JSON.stringify(p2)}; true`);
  await card("[...n.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Find it again').click(); return true;");
  ok("the card shows the new folder and no longer says Folder not found", await c.waitFor(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const t2 = t?.closest('.px-card')?.innerText ?? ''; return t2.includes('second-place') && !t2.includes('Folder not found'); })()`, 8000, 200));
  const listed = (await invoke("list_projects")).find((p) => p.id === id);
  ok("the project kept its id and its name, and points at the new folder", listed && path.resolve(listed.folder) === path.resolve(p2) && listed.missing === false, listed?.folder);
  ok("the conversation was copied to the new place", fs.existsSync(path.join(historyOf(p2), "11111111-aaaa.jsonl")));
  ok("the old conversation was left where it was", fs.existsSync(path.join(historyOf(p1), "11111111-aaaa.jsonl")));
  ok("the .kona folder exists in the new place", fs.existsSync(path.join(p2, ".kona")));
  ok("the project's own file is untouched", fs.readFileSync(path.join(p2, "keep.txt"), "utf8") === "the project's own file, moved");
  const nowhere = await invoke("relocate_project", { id, folder: path.join(root, "does-not-exist") }).then(() => "moved", (e) => String(e));
  ok("a folder that does not exist is refused, and the project stays where it was", /does not exist/.test(nowhere) && path.resolve((await invoke("list_projects")).find((p) => p.id === id).folder) === path.resolve(p2), nowhere);
  await c.ev(`delete window.__KONA_TEST_FOLDER__; true`);
  await shot("found-again");

  // Remove with erase, folder still there: forget + conversations + .kona, project files stay
  fs.mkdirSync(path.join(p2, ".kona", "tickets"), { recursive: true });
  fs.writeFileSync(path.join(p2, ".kona", "tickets", "T-0001.md"), "x");
  await invoke("remove_project", { id, eraseData: true, eraseHidden: true });
  ok("the project is gone from the list", !(await invoke("list_projects")).some((p) => p.id === id));
  ok("its conversations were erased from the new place", !fs.existsSync(historyOf(p2)));
  ok("its .kona folder was erased", !fs.existsSync(path.join(p2, ".kona")));
  ok("its own files stay", fs.existsSync(path.join(p2, "keep.txt")));
  ok("the conversations at the old place were erased too only when asked (they were not, the old place is another path)", fs.existsSync(historyOf(p1)));
  id = null;
  // a plain remove keeps everything
  fs.mkdirSync(p3, { recursive: true });
  put(p3, "keep.txt", "x");
  put(historyOf(p3), "22222222-bbbb.jsonl", "{}\n");
  const id3 = (await invoke("add_project", { folder: p3, name: NAME, account })).project.id;
  await invoke("remove_project", { id: id3 });
  ok("a plain remove keeps the folder, the .kona folder and the conversations", fs.existsSync(path.join(p3, ".kona")) && fs.existsSync(historyOf(p3)) && fs.existsSync(path.join(p3, "keep.txt")));

  // ===== 2 and 3. the project that has the journey and the notes =====
  fs.rmSync(historyOf(p3), { recursive: true, force: true });
  journeyNote(p3, journey);
  noteFile(p3, "start-here", "Start here", "The middle of the map. See [[Pricing rules]], [[Terms page]] and [[Refund policy]].");
  noteFile(p3, "pricing-rules", "Pricing rules", "Back to [[Start here]] (both ways). Also see [[Terms page]].");
  noteFile(p3, "terms-page", "Terms page", "Only says something about itself.");
  noteFile(p3, "login-flow", "Login flow", "Goes to [[Start here]] and to [[Refund policy]].");
  noteFile(p3, "refund-policy", "Refund policy", "Nothing leaves this note.");
  id = (await invoke("add_project", { folder: p3, name: NAME, account })).project.id;
  await c.send("Page.reload");
  await wait(1500);
  ok("the welcome page is back", await c.waitFor("document.body.innerText.includes('Welcome to Kona')", 20000, 200));
  ok("the project opens", await c.ev(`(() => { const t = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === ${JSON.stringify(NAME)}); const b = [...(t?.closest('.px-card')?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Open'); if (!b || b.disabled) return false; b.click(); return true; })()`));
  ok("it is the throwaway project that is open", await c.waitFor(`document.querySelector('header')?.innerText.includes(${JSON.stringify(NAME)})`, 10000, 200));
  ok("the office is drawn", await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200));
  await c.ev(`window.__errs = []; addEventListener("error", (e) => window.__errs.push(String(e.message))); addEventListener("unhandledrejection", (e) => window.__errs.push("rejection " + String(e.reason))); true`);

  // ---- Project Settings: the folder section ----
  ok("Settings opens from its door", await c.ev(`(() => { const e = document.querySelector('[aria-label="Open Settings"]'); if (!e) return false; e.click(); return true; })()`));
  ok("the Folder section offers Show in Explorer and Move to another folder", await c.waitFor(`(() => { const s = document.querySelector('section[aria-label="Folder"]'); const t = s ? [...s.querySelectorAll('button')].map((b) => b.textContent.trim()) : []; return t.includes('Show in Explorer') && t.some((x) => x.startsWith('Move to another folder')); })()`, 6000, 200));
  ok("and the Remove section has its button", await c.ev(`[...document.querySelectorAll('section[aria-label="Remove"] button')].some((b) => b.textContent.trim().startsWith('Remove from Kona'))`));
  await c.ev(`[...document.querySelectorAll('section[aria-label="Remove"] button')][0].click(); true`);
  ok("the Remove dialog from Settings has both choices (the folder is there)", await c.waitFor(`document.querySelectorAll('[role="dialog"] [aria-pressed]').length === 2`, 4000, 100));
  await shot("remove-dialog-settings");
  await c.ev(`[...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent.trim() === 'Cancel').click(); true`);
  await wait(300);
  await c.ev(`(() => { const h = [...document.querySelectorAll('button')].find((b) => /^(Close|Back)/.test(b.getAttribute('aria-label') ?? '')); return !!h; })()`);
  await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await wait(500);

  const mouse = (type, x, y) => c.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  const clickAt = async (x, y) => { await mouse("mouseMoved", x, y); await mouse("mousePressed", x, y); await mouse("mouseReleased", x, y); };
  const openBrain = async (tab) => {
    if (!(await c.ev(`!!document.querySelector('section[data-sheet][aria-label="Brain"]')`))) {
      await c.ev(`document.querySelector('[aria-label="Open Brain"]')?.click(); true`);
      await c.waitFor(`document.querySelector('section[data-sheet]')?.getAttribute('aria-label') === 'Brain'`, 8000, 200);
    }
    await c.ev(`[...document.querySelectorAll('section[data-sheet] [role="tab"]')].find((b) => b.textContent.trim() === ${JSON.stringify(tab)})?.click(); true`);
  };

  // ---- the Journey: lines go round boxes, start at their own place, words stay off the boxes ----
  await openBrain("Journey");
  ok("the Journey draws the four steps", await c.waitFor(`document.querySelectorAll('svg g[data-step]').length === 4`, 8000, 100), String(await c.ev(`document.querySelectorAll('svg g[data-step]').length`)));
  await wait(500);
  const geo = await c.ev(`(() => {
    const svg = document.querySelector('svg[role="img"]');
    const box = (sid) => { const g = svg.querySelector('g[data-step="' + sid + '"]'); const t = g.getAttribute('transform').match(/translate\\(([-\\d.]+) ([-\\d.]+)\\)/); const r = g.querySelector('rect.journey-frame'); return { x: +t[1], y: +t[2], w: +r.getAttribute('width'), h: +r.getAttribute('height') }; };
    const boxes = { read: box('read'), scan: box('scan'), delete: box('delete'), ask: box('ask') };
    const line = (k) => svg.querySelector('[data-edge="' + k + '"] path');
    const pts = (k) => { const p = line(k); if (!p) return null; const L = p.getTotalLength(), out = []; for (let i = 0; i <= 200; i++) { const q = p.getPointAtLength(L * i / 200); out.push([q.x, q.y]); } return out; };
    const start = (k) => { const m = line(k)?.getAttribute('d').match(/^M([-\\d.]+) ([-\\d.]+)/); return m ? [+m[1], +m[2]] : null; };
    const labels = [...svg.querySelectorAll('[data-edge-label]')].map((g) => { const r = g.querySelector('rect'); return { k: g.getAttribute('data-edge-label'), x: +r.getAttribute('x'), y: +r.getAttribute('y'), w: +r.getAttribute('width'), h: +r.getAttribute('height'), text: g.textContent }; });
    const last = (k) => { const p = line(k); if (!p) return null; const q = p.getPointAtLength(p.getTotalLength()); return [q.x, q.y]; };
    return { last: Object.fromEntries(['read>scan', 'read>delete', 'read>ask', 'scan>delete'].map((k) => [k, last(k)])), allPts: Object.fromEntries(['read>scan', 'read>delete', 'read>ask', 'scan>delete'].map((k) => [k, pts(k)])), boxes, skip: pts('read>delete'), toScan: pts('read>scan'), startSkip: start('read>delete'), startScan: start('read>scan'), startAsk: start('read>ask'), labels, edges: [...svg.querySelectorAll('[data-edge]')].map((g) => g.getAttribute('data-edge')) };
  })()`);
  note("lines: " + geo.edges.join(", "));
  const inside = (pt, b, m = 2) => pt[0] > b.x - m && pt[0] < b.x + b.w + m && pt[1] > b.y - m && pt[1] < b.y + b.h + m;
  const hitBox = (pts, ids) => ids.find((k) => pts.some((p) => inside(p, geo.boxes[k])));
  ok("the line from Read the CV text to Delete the file is drawn", !!geo.skip);
  ok("it does not pass through the box it skips (Scan against the ATS rules)", geo.skip && !hitBox(geo.skip, ["scan"]), String(geo.skip && hitBox(geo.skip, ["scan"])));
  ok("it leaves from the top edge of the first box, and goes over the one it skips", geo.skip && Math.abs(geo.startSkip[1] - geo.boxes.read.y) < 1 && geo.skip.some((p) => p[1] < geo.boxes.scan.y));
  const into = (k, id) => geo.last[k] && Math.abs(geo.last[k][0] - (geo.boxes[id].x - 3)) < 1.5 && Math.abs(geo.last[k][1] - (geo.boxes[id].y + geo.boxes[id].h / 2)) < 1.5;
  ok("every line comes into the left side of its box, in the middle", into("read>scan", "scan") && into("read>delete", "delete") && into("read>ask", "ask") && into("scan>delete", "delete"), JSON.stringify(geo.last));
  ok("two lines into the Delete box meet at the same point", geo.last["read>delete"] && geo.last["scan>delete"] && Math.abs(geo.last["read>delete"][1] - geo.last["scan>delete"][1]) < 1);
  ok("no line passes through a box that is not its own end", Object.entries(geo.allPts).every(([k, pts]) => { const [f, t] = k.split(">"); return !hitBox(pts, Object.keys(geo.boxes).filter((x) => x !== f && x !== t)); }));
  ok("the two lines that leave from the right side start at different heights", geo.startScan && geo.startAsk && Math.abs(geo.startScan[1] - geo.startAsk[1]) > 8 && Math.abs(geo.startScan[0] - (geo.boxes.read.x + geo.boxes.read.w)) < 2 && Math.abs(geo.startAsk[0] - (geo.boxes.read.x + geo.boxes.read.w)) < 2, JSON.stringify([geo.startScan, geo.startAsk]));
  const overlap = (l, b) => l.x < b.x + b.w && l.x + l.w > b.x && l.y < b.y + b.h && l.y + l.h > b.y;
  const onBoxes = geo.labels.filter((l) => Object.values(geo.boxes).some((b) => overlap(l, b)));
  ok("no word on a line stands on a box", onBoxes.length === 0, onBoxes.map((l) => l.text).join(" | "));
  await shot("journey-lines");
  // pointing at the first box makes every word of its lines show: still none on a box
  const rb = await c.ev(`(() => { const g = document.querySelector('svg g[data-step="read"]'); g.scrollIntoView({ block: "center", inline: "center" }); const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await wait(600);
  await mouse("mouseMoved", rb.x, rb.y); await wait(400);
  const labels2 = await c.ev(`(() => { const svg = document.querySelector('svg[role="img"]'); const box = (sid) => { const g = svg.querySelector('g[data-step="' + sid + '"]'); const t = g.getAttribute('transform').match(/translate\\(([-\\d.]+) ([-\\d.]+)\\)/); const r = g.querySelector('rect.journey-frame'); return { x: +t[1], y: +t[2], w: +r.getAttribute('width'), h: +r.getAttribute('height') }; }; const bs = ['read','scan','delete','ask'].map(box); return [...svg.querySelectorAll('[data-edge-label]')].map((g) => { const r = g.querySelector('rect'); const l = { x: +r.getAttribute('x'), y: +r.getAttribute('y'), w: +r.getAttribute('width'), h: +r.getAttribute('height') }; return { text: g.textContent, on: bs.some((b) => l.x < b.x + b.w && l.x + l.w > b.x && l.y < b.y + b.h && l.y + l.h > b.y) }; }); })()`);
  ok("with the first box pointed at, its words show and none stands on a box", labels2.length >= 2 && labels2.every((l) => !l.on), JSON.stringify(labels2));
  await shot("journey-lines-focus");

  // ---- the Brain map: no lines at rest, lines with arrowheads for the dot picked ----
  await openBrain("Map");
  ok("the map draws dots", await c.waitFor(`document.querySelectorAll('svg g[role="button"]').length >= 5`, 8000, 100));
  await wait(600);
  ok("at rest the map draws no lines", (await c.ev(`document.querySelectorAll('svg line[data-link]').length`)) === 0);
  const dot = (title) => c.ev(`(() => { const g = [...document.querySelectorAll('svg g[role="button"]')].find((e) => (e.getAttribute('aria-label') ?? '').startsWith(${JSON.stringify(title + ",")})); if (!g) return null; const r = g.querySelector('circle').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const here = await dot("Start here");
  ok("the Start here dot is on the map", !!here);
  await mouse("mouseMoved", here.x, here.y); await wait(300);
  ok("with the pointer on a dot its lines are drawn (a preview)", (await c.ev(`document.querySelectorAll('svg line[data-link]').length`)) === 4);
  await clickAt(here.x, here.y);
  await wait(400);
  const lines = await c.ev(`[...document.querySelectorAll('svg line[data-link]')].map((l) => ({ k: l.getAttribute('data-link'), way: l.getAttribute('data-way'), start: !!l.getAttribute('marker-start'), end: !!l.getAttribute('marker-end') }))`);
  note("lines: " + JSON.stringify(lines));
  const wayOf = (way) => lines.filter((l) => l.way === way).length;
  ok("four lines for the picked dot: one both ways, two out, one in", lines.length === 4 && wayOf("both") === 1 && wayOf("out") === 2 && wayOf("in") === 1, JSON.stringify(lines.map((l) => l.way)));
  ok("a line that goes out has an arrowhead at its far end only", lines.filter((l) => l.way === "out").every((l) => l.end && !l.start));
  ok("a line that comes in has an arrowhead at the picked dot only", lines.filter((l) => l.way === "in").every((l) => l.start && !l.end));
  ok("a line that goes both ways has an arrowhead at each end", lines.filter((l) => l.way === "both").every((l) => l.start && l.end));
  const panel = await c.ev(`[...document.querySelectorAll('aside [data-links]')].map((d) => d.getAttribute('data-links') + ': ' + d.innerText.replace(/\\n/g, ' / '))`);
  note("panel: " + panel.join(" || "));
  ok("the side panel lists the notes under Both ways, Links to and Linked from", panel.some((t) => /^both: Both ways \(1\)/.test(t) && t.includes("Pricing rules")) && panel.some((t) => /^out: Links to \(2\)/.test(t)) && panel.some((t) => /^in: Linked from \(1\)/.test(t) && t.includes("Login flow")), panel.join(" || "));
  await shot("map-picked");
  // a click on the empty map puts it back
  const emptyAt = await c.ev(`(() => { const r = document.querySelector('svg[role="img"]').getBoundingClientRect(); return { x: r.left + 8, y: r.top + 8 }; })()`);
  await clickAt(emptyAt.x, emptyAt.y);
  await mouse("mouseMoved", emptyAt.x + 4, emptyAt.y + 4);
  await wait(400);
  ok("a click on the empty map takes the lines away again", (await c.ev(`document.querySelectorAll('svg line[data-link]').length`)) === 0);
  const errs = await c.ev(`window.__errs ?? []`);
  ok("no error was raised in the window", errs.length === 0, errs.join(" | ").slice(0, 300));
} catch (e) {
  console.log("FAIL the test stopped: " + (e?.stack ?? e));
  failed++;
} finally {
  await cleanup();
  const left = (await invoke("list_projects").catch(() => [])).filter((p) => p.name === NAME).length;
  ok("the throwaway project and its folders are gone", left === 0 && !fs.existsSync(root));
  c.close();
  console.log(failed === 0 ? "ALL PASSED" : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}
