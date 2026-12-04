// A REAL proof, in a real conversation, of the prompt that Kona gives the owner after a project's folder moved, to hand to one of their people (src/lib/moveprompt.ts). It SPENDS PLAN
// (a small model, one or two short turns: some cents) and runs only with the owner's word: set MOCK_TEST_RUN=1.
//   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223  npm run tauri dev     then     MOCK_TEST_RUN=1 node tests/move-prompt-proof.mjs
// It makes ONE throwaway project whose files name its old folder in several ways, moves it with Kona's own move (so the list of files is the one Kona really finds), builds the prompt
// the way the screen does, gives it to a worker, and checks what the worker did to the files. The worker may read and edit files inside the project and nothing else (every other permission
// card is answered "no" and written down). The project, its folders and the transcripts of its sessions are removed again whatever happens.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";
import { movePrompt } from "../src/lib/moveprompt.ts";

if (process.env.MOCK_TEST_RUN !== "1") { console.log("SKIP this test makes real model calls and starts real sessions; set MOCK_TEST_RUN=1 with the owner's word"); process.exit(0); }
const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
let failed = 0, spent = 0;
const note = (s) => console.log(s);
const ok = (name, v, detail = "") => { note((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).slice(0, 300) + "]" : "")); if (!v) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (p) => p.replace(/[^A-Za-z0-9]/g, "-");
const NAME = "kona-move-prompt-proof";
const root = path.join(process.env.MOCK_TEST_ROOT || os.tmpdir(), `kona-move-prompt-${process.pid}`);
const A = path.join(root, "a"), B = path.join(root, "b");
const P0 = path.join(A, "shop"), P1 = path.join(B, "shop");
const OTHER = "E:\\some-other-tool\\bin\\tool.exe"; // an absolute path that is NOT the old folder: it must stay as it is
const sessionIds = [];
let projectId = null, account = null, configDir = null;
const inside = (p) => typeof p === "string" && path.resolve(p).toLowerCase().startsWith(path.resolve(P1).toLowerCase() + path.sep);
const put = (rel, text) => { const f = path.join(P0, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

const startListening = () => c.ev(`(async () => {
  window.__proof = [];
  if (window.__proofListening) return true;
  window.__proofListening = true;
  const cb = window.__TAURI_INTERNALS__.transformCallback((e) => window.__proof.push(e.payload));
  await window.__TAURI_INTERNALS__.invoke("plugin:event|listen", { event: "session-event", target: { kind: "Any" }, handler: cb });
  return true;
})()`);

/** One turn: send, answer permission cards (files inside the project may be read and edited; anything else is refused and written down), wait for the result. */
async function turn(sessionId, text, limitMs = 300000) {
  const from = await c.ev(`window.__proof.length`);
  await invoke("send_message", { sessionId, text, images: [] });
  const started = Date.now();
  const seen = { tools: [], denied: [], allowed: [], text: "", cost: 0, done: 0 };
  let cursor = from;
  while (Date.now() - started < limitMs) {
    const batch = JSON.parse(await c.ev(`JSON.stringify(window.__proof.slice(${cursor}))`));
    cursor += batch.length;
    for (const ev of batch) {
      if (ev.sessionId !== sessionId) continue;
      const rec = ev.record;
      if (rec.type === "assistant") for (const b of rec.message?.content ?? []) if (b.type === "tool_use") seen.tools.push({ name: b.name, input: b.input });
      if (rec.type === "control_request" && rec.request?.subtype === "can_use_tool") {
        const { tool_name: name, input } = rec.request;
        const where = input?.file_path ?? input?.path ?? null;
        const fine = /^(Read|Glob|Grep|Edit|MultiEdit|Write)$/.test(name) && (where === null || inside(where));
        (fine ? seen.allowed : seen.denied).push({ name, input });
        await invoke("answer_permission", { sessionId, requestId: rec.request_id, allow: fine, input: fine ? input : null, message: fine ? null : "This test only allows reading and editing files inside the project.", remember: null });
      }
      if (rec.type === "result") { seen.done++; seen.text = String(rec.result ?? ""); seen.cost = Number(rec.kona_turn_cost_usd ?? rec.total_cost_usd ?? 0); }
    }
    if (seen.done > 0) break;
    await wait(700);
  }
  spent += seen.cost;
  return seen;
}

const before = await invoke("list_projects");
try {
  account = before.find((p) => p.account)?.account ?? null;
  if (!account) { note("SKIP no project with an account to borrow"); process.exit(0); }
  configDir = (await invoke("list_accounts")).find((a) => a.id === account)?.config_dir ?? path.join(os.homedir(), ".claude");
  fs.mkdirSync(B, { recursive: true });
  // made-up files that name the old folder in the ways real projects do, and files that must not change
  put("start.ps1", `# starts the shop\nSet-Location ${P0}\nnode src\\server.js\n`);
  put(".mcp.json", JSON.stringify({ mcpServers: { shop: { command: "node", args: [P0 + "\\tools\\mcp.js"] } } }, null, 2) + "\n");
  put("config/paths.json", JSON.stringify({ dataDir: P0.replace(/\\/g, "/") + "/data", logFile: P0.replace(/\\/g, "/") + "/logs/app.log", editor: OTHER }, null, 2) + "\n");
  put("README.md", `# Shop\n\nTo start it, open a terminal in ${P0} and run start.ps1.\n`);
  put("src/server.js", "console.log('shop is running');\n");
  put("clean.txt", "this file names no folder at all\n");
  const clean = { server: fs.readFileSync(path.join(P0, "src", "server.js"), "utf8"), clean: fs.readFileSync(path.join(P0, "clean.txt"), "utf8") };
  projectId = (await invoke("add_project", { folder: P0, name: NAME, account })).project.id;

  // Kona's own move: the list of files in the prompt is the one Kona really finds
  const report = await invoke("move_project", { id: projectId, parent: B });
  ok("Kona moved the folder, and found the files that name the old one", report.moved && report.follow.mentions.length === 4, report.follow.mentions.map((m) => m.file).join(", "));
  const prompt = movePrompt(report);
  note("---- the prompt given to the worker ----\n" + prompt + "\n----------------------------------------");
  await startListening();
  const s = await invoke("start_session", { folder: P1, roleId: null, accountId: account, useVoice: false, ticketId: null, brainDigest: null, model: "haiku", mode: "default", resume: null });
  sessionIds.push(s);
  await wait(1500);
  const r = await turn(s, prompt);
  note(`the worker used: ${r.tools.map((t) => t.name).join(", ") || "nothing"}; refused: ${r.denied.map((d) => d.name + (d.input?.command ? " " + String(d.input.command).slice(0, 60) : "")).join(" | ") || "none"}; cost ${r.cost.toFixed(4)}`);
  note("the worker said: " + r.text.replace(/\s+/g, " ").slice(0, 700));

  // what is in the files now
  const read = (rel) => fs.readFileSync(path.join(P1, rel), "utf8");
  const names = (text) => { const low = text.toLowerCase(); return [P0, P0.replace(/\\/g, "/"), P0.replace(/\\/g, "\\\\")].some((n) => low.includes(n.toLowerCase())); };
  for (const rel of ["start.ps1", ".mcp.json", "config/paths.json", "README.md"]) note(`--- ${rel} now:\n${read(rel).trim()}`);
  ok("no file names the old folder any more, in any spelling", ["start.ps1", ".mcp.json", "config/paths.json", "README.md"].every((rel) => !names(read(rel))), ["start.ps1", ".mcp.json", "config/paths.json", "README.md"].filter((rel) => names(read(rel))).join(", "));
  let mcp = null; try { mcp = JSON.parse(read(".mcp.json")); } catch { /* broken */ }
  ok(".mcp.json is still valid JSON with its server and a path that points at tools/mcp.js", !!mcp && mcp.mcpServers?.shop?.command === "node" && /tools[\\/]+mcp\.js$/.test(String(mcp.mcpServers.shop.args?.[0])), JSON.stringify(mcp?.mcpServers?.shop));
  const mcpArg = String(mcp?.mcpServers?.shop?.args?.[0] ?? "");
  ok("that path is relative (it does not start with a drive letter or a slash)", mcpArg !== "" && !/^([a-z]:|[\\/])/i.test(mcpArg), mcpArg);
  let paths = null; try { paths = JSON.parse(read("config/paths.json")); } catch { /* broken */ }
  ok("paths.json is valid JSON, and its two paths into the project are relative now", !!paths && !/^([a-z]:|[\\/])/i.test(String(paths.dataDir)) && !/^([a-z]:|[\\/])/i.test(String(paths.logFile)) && /data/.test(String(paths.dataDir)) && /app\.log/.test(String(paths.logFile)), JSON.stringify(paths));
  ok("the path to another tool (not the old folder) was left alone", paths?.editor === OTHER, paths?.editor);
  ok("start.ps1 still starts the server", /node\s+src[\\/]+server\.js/.test(read("start.ps1")), read("start.ps1").trim());
  ok("files that did not name the old folder are exactly as they were", read("src/server.js") === clean.server && read("clean.txt") === clean.clean);
  ok("the worker did not move the folder, or make another", fs.existsSync(P1) && !fs.existsSync(P0) && fs.readdirSync(B).join() === "shop" && fs.readdirSync(A).length === 0);
  ok("it only read and edited files inside the project", r.denied.filter((d) => /^(Write|Edit|MultiEdit|Read|Glob|Grep)$/.test(d.name)).length === 0, r.denied.map((d) => d.name).join(","));
  const said = r.text.toLowerCase();
  ok("it told what it changed (it names at least two of the files)", ["start.ps1", ".mcp.json", "paths.json", "readme"].filter((f) => said.includes(f)).length >= 2, r.text.slice(0, 200));
  ok("it said what it could not check (the test refuses running programs)", r.denied.length === 0 || /could not|couldn.t|can.t|cannot|unable|not able|did not run|didn.t run|not run|permission|wasn.t able|not tested|unverified|not verified/.test(said), r.text.slice(-300));
  note(`spent in the session: about $${spent.toFixed(3)} (Claude Code's estimate at list price)`);
} finally {
  for (const sid of sessionIds) { try { await invoke("stop_session", { sessionId: sid }); } catch { /* it has ended */ } }
  await wait(1500);
  try { for (const p of await invoke("list_projects")) if (p.name === NAME || p.id === projectId) await invoke("remove_project", { id: p.id }); } catch (e) { note("could not remove the project: " + e); }
  for (const f of [P0, P1]) for (const base of new Set([configDir, path.join(os.homedir(), ".claude")].filter(Boolean))) { try { fs.rmSync(path.join(base, "projects", slug(f)), { recursive: true, force: true }); } catch { /* none */ } }
  fs.rmSync(root, { recursive: true, force: true });
  try { const final = await invoke("list_projects"); ok("the project list is as it was before the test", JSON.stringify(final.map((p) => p.id)) === JSON.stringify(before.map((p) => p.id))); } catch { /* the window is gone */ }
  ok("the throwaway folder is gone", !fs.existsSync(root));
  c.close();
  console.log(failed === 0 ? "ALL PASSED" : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}
