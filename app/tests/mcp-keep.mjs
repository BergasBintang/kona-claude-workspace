// A tool that starts from an npm package is kept in Kona when it is switched on, and updated from the Access page (decision 126), in the REAL window, with a REAL conversation (Sonnet, a few cents) in THROWAWAY projects, and the real npm. Start the DEVELOPMENT window with the test port:
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223   then   npx tauri dev   then   node tests/mcp-keep.mjs
// Project A holds shadcn written two ways (npx with a version, and a path that only works where the package is); B has nothing. In B's Access page: Used here asks and says it downloads (Cancel downloads nothing, the yes downloads 4.23.0),
// Update to the newest (asks, switches, the old one stays on disk), then Jiro in B (no node_modules there) calls a tool of the kept program in a real conversation. At the end the throwaway projects, the
// downloaded program and the changes to Kona's two files are put back. SHOTS=<folder> keeps a screenshot of each step.
// conversation keeps it, and a NEW conversation does not have it; removes the tool from Kona's list; and puts everything back (Kona's list file, both projects, their folders, the saved conversations).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (name, v, detail = "") => { console.log((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + detail + "]" : "")); if (!v) failed++; };
const text = () => c.ev(`document.body.innerText.replace(/\\s+/g, ' ')`);
const slug = (p) => p.replace(/[^A-Za-z0-9]/g, "-");
const NAME_A = "kona-keep-a", NAME_B = "kona-keep-b";
const root = path.join(os.tmpdir(), `kona-keep-${process.pid}`);
const A = path.join(root, "a"), B = path.join(root, "b");
const probeScript = path.join(path.dirname(fileURLToPath(import.meta.url)), "mcp-probe", "fake-mcp.mjs");
const listFile = path.join(process.env.APPDATA ?? "", "Kona", "mcp-servers.json");
const listBefore = fs.existsSync(listFile) ? fs.readFileSync(listFile, "utf8") : null;
const before = await invoke("list_projects");
let account = null;
const sessionsToRemove = [];

const openProject = async (name) => {
  await c.send("Page.reload"); await wait(1500);
  await c.waitFor("document.body.innerText.includes('Welcome to Kona')", 20000, 200);
  // the Open button of a card stays off until the welcome page has asked whether another window has the project, so press it once it is on
  const click = `(() => { const isOpen = (x) => /^Open$/.test(x.textContent.trim()); const title = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent.trim() === ${JSON.stringify(name)}); if (!title) return false; let n = title; while (n && ![...n.querySelectorAll('button')].some(isOpen)) n = n.parentElement; const b = n && [...n.querySelectorAll('button')].find(isOpen); if (!b || b.disabled) return false; b.click(); return true; })()`;
  const opened = await c.waitFor(click, 15000, 300);
  return opened && await c.waitFor(`document.querySelector('header')?.innerText.includes(${JSON.stringify(name)})`, 15000, 200) && await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200);
};
const openAccess = async () => {
  // a page that is open (a person's conversation) is put away first, kept alive in the tray, so the office with its Connections door is in reach
  await c.ev(`document.querySelector('section[data-sheet]:not([hidden]) [aria-label^="Minimize"]')?.click(); true`); await wait(500);
  await c.ev(`document.querySelector('[aria-label="Open Connections"]')?.click(); true`);
  return c.waitFor(`(() => { const g = document.querySelector('[role="group"][aria-label="MCP tools"]'); return !!g && !g.innerText.includes("Looking…"); })()`, 8000, 100);
};
const card = (n) => `document.querySelector('section[aria-label="${n}"]')`;
const press = (label, scope) => c.ev(`(() => { const b = [...${scope}.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
const talk = async (who, say) => {
  await c.ev(`document.querySelector('[aria-label="Open ${who}"]').click(); true`);
  const sheet = `section[data-sheet]:not([hidden])`;
  await c.waitFor(`document.querySelector('${sheet}')?.getAttribute('aria-label') === ${JSON.stringify(who)}`, 6000, 100);
  await c.ev(`document.querySelector('${sheet} textarea').focus(); true`);
  await c.send("Input.insertText", { text: say }); await wait(300);
  await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  const t0 = Date.now(); let done = false;
  while (Date.now() - t0 < 240000 && !done) {
    await wait(3000);
    await c.ev(`(() => { const b = [...document.querySelectorAll('${sheet} button')].find((x) => x.textContent.trim() === 'Allow once' && !x.disabled); if (b) b.click(); return !!b; })()`);
    done = await c.ev(`(() => { const bs = [...document.querySelectorAll('${sheet} button')].map((b) => b.textContent.trim()); return bs.includes('Send') && !bs.includes('Stop'); })()`);
  }
  return done;
};
/** the tools a conversation used, from its saved transcript in the account's folder */
const transcript = (proj) => {
  const dir = path.join(account.config_dir ?? path.join(os.homedir(), ".claude"), "projects", slug(proj));
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".jsonl")).sort()) {
    const uses = [], results = []; let reply = "";
    for (const line of fs.readFileSync(path.join(dir, f), "utf8").split(String.fromCharCode(10))) {
      try { const j = JSON.parse(line);
        if (j.type === "assistant") for (const b of j.message.content ?? []) { if (b.type === "tool_use") uses.push(b.name + " " + JSON.stringify(b.input)); if (b.type === "text") reply = b.text; }
        if (j.type === "user" && Array.isArray(j.message?.content)) for (const b of j.message.content) if (b.type === "tool_result") results.push(JSON.stringify(b.content));
      } catch {}
    }
    out.push({ file: f, uses, results, reply });
  }
  return out;
};
const toolsFile = path.join(process.env.APPDATA ?? "", "Kona", "mcp-tools", "tools.json");
const toolsDir = path.join(process.env.APPDATA ?? "", "Kona", "mcp-tools", "kona-keep");
const toolsBefore = fs.existsSync(toolsFile) ? fs.readFileSync(toolsFile, "utf8") : null;
const shot = (name) => c.shot(path.join(process.env.SHOTS ?? os.tmpdir(), name));

try {
  for (const a of await invoke("list_accounts")) { if ((await invoke("account_status", { id: a.id })).logged_in) { account = a; break; } }
  if (!account) throw new Error("no signed-in account");
  const roles = await invoke("list_roles");
  const jiro = roles.find((r) => r.id === "frontend");
  const who = `${jiro.person}, ${jiro.name}`;
  fs.mkdirSync(A, { recursive: true }); fs.mkdirSync(B, { recursive: true });
  // A holds shadcn written the two ways that exist in the wild: with npx (a version in the name), and with a path that only works inside the project that has the package (the one that failed in Nimbus)
  fs.writeFileSync(path.join(A, ".mcp.json"), JSON.stringify({ mcpServers: {
    "kona-keep": { command: "npx", args: ["-y", "shadcn@4.23.0", "mcp"] },
    "kona-rel": { command: "node", args: ["node_modules/shadcn/dist/index.js", "mcp"] },
    web: { type: "http", url: "https://mcp.example.com/mcp" },
  } }));
  await invoke("add_project", { folder: A, name: NAME_A, account: account.id });
  await invoke("add_project", { folder: B, name: NAME_B, account: account.id });

  // 1. the list says what can be kept
  await invoke("mcp_catalog", { accountId: account.id, folder: A }); // looking at A is how Kona learns what A has
  const rowsB = await invoke("mcp_catalog", { accountId: account.id, folder: B });
  const rk = rowsB.find((r) => r.name === "kona-keep"), rr = rowsB.find((r) => r.name === "kona-rel"), rw = rowsB.find((r) => r.name === "web");
  ok("both ways of writing shadcn name the package shadcn, and none is kept yet", rk?.package === "shadcn" && rr?.package === "shadcn" && rk.kept === "" && rr.kept === "", JSON.stringify([rk, rr]));
  ok("a web address has nothing to keep", rw && rw.package === "" && rw.kept === "");

  // 2. the screen: switching on downloads the tool (the tool kona-rel is switched on first, so the banner has something to move in)
  await invoke("mcp_set_on", { folder: B, name: "kona-rel", on: true });
  ok("B opens", await openProject(NAME_B));
  ok("the Access page shows the MCP tools", await openAccess());
  const body = () => c.ev(`${card("kona-keep")}.innerText.replace(/\\s+/g, ' ')`);
  ok("no card has a Keep in Kona button: Kona keeps a tool when it is switched on", !(await c.ev(`document.querySelector('[role="group"][aria-label="MCP tools"]').innerText`)).includes("Keep in Kona"));
  ok("the banner names the tool that is already used here and starts from a copy outside Kona", await c.waitFor(`document.querySelector('[role="group"][aria-label="MCP tools"]').innerText.includes("kona-rel still starts from a copy outside Kona")`, 5000, 100), await c.ev(`document.querySelector('[role="group"][aria-label="MCP tools"]').innerText.slice(0, 400)`));
  await shot("keep-1-before.png");
  const dialog = `(document.querySelector('[role="dialog"]')?.innerText ?? '').replace(/\\s+/g, ' ')`;
  ok("Used here asks first and says it downloads", await press("Used here", card("kona-keep")) && await c.waitFor(`${dialog}.includes('Use kona-keep in ${NAME_B}?')`, 4000, 100) && (await c.ev(dialog)).includes("downloads the package “shadcn”") && (await c.ev(dialog)).includes("Download and use it"), await c.ev(dialog));
  await shot("keep-2-dialog.png");
  ok("Cancel downloads nothing", await press("Cancel", `document.querySelector('[role="dialog"]')`) && await c.waitFor(`!document.querySelector('[role="dialog"]')`, 3000, 100) && !fs.existsSync(toolsDir) && !(await c.ev(`${card("kona-keep")}.innerText`)).includes("People who may use it"));
  ok("Download and use it starts", await press("Used here", card("kona-keep")) && await c.waitFor(`!!document.querySelector('[role="dialog"]')`, 4000, 100) && await press("Download and use it", `document.querySelector('[role="dialog"]')`));
  ok("while it downloads its buttons cannot be pressed twice", await c.ev(`[...${card("kona-keep")}.querySelectorAll('button')].filter((b) => ["Used here", "Not used here"].includes(b.textContent.trim())).every((b) => b.disabled)`));
  await shot("keep-3-downloading.png");
  ok("it ends as kept at 4.23.0", await c.waitFor(`${card("kona-keep")}.innerText.includes('Kept in Kona, version 4.23.0')`, 180000, 500) && await c.waitFor(`${card("kona-keep")}.innerText.includes('People who may use it')`, 5000, 100), await body());
  ok("Kona's own file says so, with the program inside Kona's folder", (() => { const t = JSON.parse(fs.readFileSync(toolsFile, "utf8")).tools["kona-keep"]; return t?.version === "4.23.0" && fs.existsSync(path.join(toolsDir, "4.23.0", t.bin)); })());
  ok("a kept tool says what it is once, and runs as node from Kona", (await body()).split("Kept in Kona").length === 2 && (await body()).includes("program · node"), await body());
  // 3. the newest version is found and offered
  ok("Update to the newest is offered", await c.waitFor(`[...${card("kona-keep")}.querySelectorAll('button')].some((b) => /^Update to \\d/.test(b.textContent.trim()))`, 30000, 300), await body());
  const newestLabel = await c.ev(`[...${card("kona-keep")}.querySelectorAll('button')].find((b) => /^Update to \\d/.test(b.textContent.trim())).textContent.trim()`);
  const newest = newestLabel.replace(/^Update to /, "").replace("…", "");
  await shot("keep-4-update-offered.png");
  ok("the Update dialog names both versions and says the old stays if it fails", await press(newestLabel, card("kona-keep")) && await c.waitFor(`${dialog}.includes('Update kona-keep to ${newest}?')`, 4000, 100) && (await c.ev(dialog)).includes("4.23.0 stays in use"), await c.ev(dialog));
  await shot("keep-5-update-dialog.png");
  ok("Update it", await press("Update it", `document.querySelector('[role="dialog"]')`));
  ok("it ends updated, and the card says what open conversations keep", await c.waitFor(`${card("kona-keep")}.innerText.includes('Kept in Kona, version ${newest}')`, 180000, 500) && (await body()).includes("Open conversations keep 4.23.0; a new one has"), await body());
  ok("the version before is kept on disk", fs.existsSync(path.join(toolsDir, "4.23.0")) && fs.existsSync(path.join(toolsDir, newest)));
  ok("no Update button once it is the newest", !(await c.ev(`[...${card("kona-keep")}.querySelectorAll('button')].some((b) => /^Update to/.test(b.textContent.trim()))`)));
  await shot("keep-6-updated.png");

  ok("Move into Kona… asks first and names the tool", await press("Move into Kona…", `document.querySelector('[role="group"][aria-label="MCP tools"]')`) && await c.waitFor(`${dialog}.includes('Move these tools into Kona?')`, 4000, 100) && (await c.ev(dialog)).includes("kona-rel"), await c.ev(dialog));
  ok("Download them moves it in, and the banner goes", await press("Download them", `document.querySelector('[role="dialog"]')`) && await c.waitFor(`${card("kona-rel")}.innerText.includes('Kept in Kona, version')`, 180000, 500) && await c.waitFor(`!document.querySelector('[role="group"][aria-label="MCP tools"]').innerText.includes("still starts from a copy")`, 5000, 100), await c.ev(`${card("kona-rel")}.innerText`));

  // 4. a real conversation in a project that has no node_modules of its own
  ok("Jiro is ticked for kona-keep, which the same press switched on", await press(jiro.person, card("kona-keep")));
  ok("B opens again", await openProject(NAME_B));
  ok(`${jiro.person} finished the turn`, await talk(who, "Call the get_project_registries tool of the kona-keep server, once. Then reply with one short sentence: did the tool run, and what did it say (an error is an acceptable answer)."));
  await wait(2000);
  const first = transcript(B)[0];
  ok("the conversation called the tool of the kept program", first?.uses.some((u) => u.startsWith("mcp__kona-keep__get_project_registries")), (first?.uses.join(" | ").slice(0, 300) ?? "") + " reply: " + (first?.reply ?? "").slice(0, 300));
  ok("the tool answered (a result, not 'no such tool')", first?.results.some((r) => r.length > 2 && !/No such tool|not found/i.test(r)), first?.results.join(" | ").slice(0, 300));
  const opened = await openAccess();
  ok("Access says connected for that person", opened && await c.waitFor(`${card("kona-keep")}.innerText.includes(${JSON.stringify(jiro.person + ": connected")})`, 10000, 200), (await body()));
  await shot("keep-7-connected.png");
  ok("a kept tool is not described as 'the copy Kona kept' (the line says it once)", !(await body()).includes("does not have it itself"), await body());

  // 5. the card at every width a window can have: nothing sticks out of its card, the page and the sheet do not scroll sideways
  for (const w of [1440, 1100, 960, 760, 560, 420]) {
    await c.send("Emulation.setDeviceMetricsOverride", { width: w, height: 800, deviceScaleFactor: 1, mobile: false });
    await wait(500);
    await c.ev(`${card("kona-keep")}.scrollIntoView({ block: "center" }); true`); await wait(200);
    const r = await c.ev(`(() => { const g = document.querySelector('[role="group"][aria-label="MCP tools"]'); const bad = []; for (const sec of g.querySelectorAll('section')) { const sb = sec.getBoundingClientRect(); for (const el of sec.querySelectorAll('button, h3, span')) { const b = el.getBoundingClientRect(); if (b.width && (b.right > sb.right + 1 || b.left < sb.left - 1)) bad.push(sec.getAttribute('aria-label') + ': ' + el.textContent.trim().slice(0, 24)); } } const sheet = g.closest('section[data-sheet]') ?? document.body; return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, sheet: sheet.scrollWidth - sheet.clientWidth, bad }; })()`);
    ok(`at ${w} px wide nothing sticks out of its card and nothing scrolls sideways`, r.page <= 0 && r.sheet <= 0 && r.bad.length === 0, JSON.stringify(r));
    await shot(`keep-w${w}.png`);
  }
  await c.send("Emulation.clearDeviceMetricsOverride");
  ok("no card names a project as the place it was found", !/Found in/.test(await c.ev(`document.querySelector('[role="group"][aria-label="MCP tools"]').innerText`)));

  // 6. Uninstall erases the kept copy (the conversation is closed first: Windows keeps the files of a running program)
  for (const x of (await invoke("leftovers")).sessions ?? []) await invoke("stop_session", { sessionId: x.id });
  await wait(3000);
  ok("B opens for the uninstall", await openProject(NAME_B) && await openAccess());
  ok("Uninstall… asks first and says nothing of the project is touched", await press("Uninstall…", card("kona-keep")) && await c.waitFor(`${dialog}.includes('Uninstall kona-keep from Kona?')`, 4000, 100) && (await c.ev(dialog)).includes("Your projects' files are not touched"), await c.ev(dialog));
  ok("Cancel keeps it", await press("Cancel", `document.querySelector('[role="dialog"]')`) && await c.waitFor(`!document.querySelector('[role="dialog"]')`, 3000, 100) && fs.existsSync(toolsDir));
  ok("Uninstall it erases the program and the record", await press("Uninstall…", card("kona-keep")) && await c.waitFor(`!!document.querySelector('[role="dialog"]')`, 4000, 100) && await press("Uninstall it", `document.querySelector('[role="dialog"]')`) && await c.waitFor(`!${card("kona-keep")}.innerText.includes('Kept in Kona')`, 20000, 200) && !fs.existsSync(toolsDir) && !JSON.parse(fs.readFileSync(toolsFile, "utf8")).tools["kona-keep"], await body());
  ok("the tool is still listed and goes back to asking before it downloads", (await body()).includes("Used here") && !(await body()).includes("Kept in Kona"), await body());
} catch (e) { console.log("FAIL the test stopped: " + String(e.stack ?? e).slice(0, 600)); failed++; }
finally {
  try { for (const x of (await invoke("leftovers")).sessions ?? []) await invoke("stop_session", { sessionId: x.id }); } catch {}
  await wait(2500);
  try { for (const n of ["kona-keep", "kona-rel", "web"]) await invoke("mcp_remove", { accountId: account?.id ?? null, folder: B, name: n }).catch(() => {}); } catch {}
  try { for (const p of await invoke("list_projects")) if ([NAME_A, NAME_B].includes(p.name)) await invoke("remove_project", { id: p.id }); } catch (e) { console.log("could not remove a project: " + e); }
  try { const dir = path.join(account?.config_dir ?? path.join(os.homedir(), ".claude"), "projects"); for (const n of fs.readdirSync(dir)) if (n.toLowerCase().includes(slug(root).toLowerCase())) fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } catch {}
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(toolsDir, { recursive: true, force: true }); fs.rmSync(path.join(path.dirname(toolsDir), "kona-rel"), { recursive: true, force: true }); if (toolsBefore !== null) fs.writeFileSync(toolsFile, toolsBefore); } catch (e) { console.log("could not put the tools folder back: " + e); }
  try {
    const f = await invoke("list_projects");
    ok("the project list is as it was, and the folders are gone", JSON.stringify(f.map((p) => p.id)) === JSON.stringify(before.map((p) => p.id)) && !fs.existsSync(root));
    ok("Kona's tools file is as it was, and the throwaway program is gone", fs.readFileSync(toolsFile, "utf8") === toolsBefore && !fs.existsSync(toolsDir));
    const now = fs.existsSync(listFile) ? fs.readFileSync(listFile, "utf8") : null;
    ok("Kona's list of tools is as it was", now === listBefore || Object.keys(JSON.parse(now ?? "{}").servers ?? {}).join() === Object.keys(JSON.parse(listBefore ?? "{}").servers ?? {}).join());
  } catch {}
  c.close();
}
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
