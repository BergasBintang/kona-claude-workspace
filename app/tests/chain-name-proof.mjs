// A REAL proof, in a real conversation, that a worker can give a chain a better name with name_chain (the chain does two jobs but was named after its first ticket): the worker calls the tool, every
// ticket of the chain carries the new name, and the chain's note takes the new title and keeps its one place. It SPENDS PLAN (Haiku, one short turn: a few cents) and runs only with the owner's word:
// set MOCK_TEST_RUN=1.
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223   then   npx tauri dev   then   MOCK_TEST_RUN=1 node tests/chain-name-proof.mjs
// It adds ONE throwaway project and removes the project, its folder and the Claude transcripts of its sessions again whatever happens. Every permission card is answered "no" and written down.
// Never run it on a window the owner has open.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";

if (process.env.MOCK_TEST_RUN !== "1") { console.log("SKIP this test makes real model calls and starts real sessions; set MOCK_TEST_RUN=1 with the owner's word"); process.exit(0); }
const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
let failed = 0, spent = 0;
const note = (s) => console.log(s);
const ok = (name, v, detail = "") => { note((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).slice(0, 300) + "]" : "")); if (!v) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const NAME = "kona-chain-name-proof";
const root = path.join(process.env.MOCK_TEST_ROOT || os.tmpdir(), `kona-chain-name-proof-${process.pid}`);
const project = path.join(root, "project");
const sessionIds = [];
let projectId = null;

const startListening = () => c.ev(`(async () => {
  window.__proof = [];
  if (window.__proofListening) return true;
  window.__proofListening = true;
  const cb = window.__TAURI_INTERNALS__.transformCallback((e) => window.__proof.push(e.payload));
  await window.__TAURI_INTERNALS__.invoke("plugin:event|listen", { event: "session-event", target: { kind: "Any" }, handler: cb });
  return true;
})()`);

async function turn(sessionId, text, limitMs = 240000) {
  for (let attempt = 1; ; attempt++) {
    const r = await turnOnce(sessionId, text, limitMs);
    if (attempt < 3 && /Failed to refresh OAuth token/i.test(r.text)) { note("the sign-in could not be refreshed; trying again in a minute"); await wait(60000); continue; }
    return r;
  }
}
async function turnOnce(sessionId, text, limitMs) {
  const from = await c.ev(`window.__proof.length`);
  await invoke("send_message", { sessionId, text, images: [] });
  const started = Date.now();
  const seen = { tools: [], results: [], denied: [], text: "", cost: 0, done: 0 };
  let cursor = from;
  while (Date.now() - started < limitMs) {
    const batch = JSON.parse(await c.ev(`JSON.stringify(window.__proof.slice(${cursor}))`));
    cursor += batch.length;
    for (const ev of batch) {
      if (ev.sessionId !== sessionId) continue;
      const rec = ev.record;
      if (rec.type === "assistant") for (const b of rec.message?.content ?? []) if (b.type === "tool_use") seen.tools.push({ name: b.name, input: b.input });
      if (rec.type === "user") for (const b of rec.message?.content ?? []) if (b.type === "tool_result") seen.results.push(typeof b.content === "string" ? b.content : JSON.stringify(b.content));
      if (rec.type === "control_request" && rec.request?.subtype === "can_use_tool") {
        seen.denied.push({ name: rec.request.tool_name, input: rec.request.input });
        await invoke("answer_permission", { sessionId, requestId: rec.request_id, allow: false, input: null, message: "This test does not allow that tool. Use the board tools instead.", remember: null });
      }
      if (rec.type === "result") { seen.done++; seen.text = String(rec.result ?? ""); seen.cost = Number(rec.kona_turn_cost_usd ?? rec.total_cost_usd ?? 0); }
    }
    if (seen.done > 0) break;
    await wait(700);
  }
  spent += seen.cost;
  return seen;
}
const short = (n) => n.replace(/^mcp__kona-board__/, "");

const before = await invoke("list_projects");
const account = before.find((p) => p.account)?.account ?? null;
try {
  if (!account) { note("SKIP no project with an account to borrow"); process.exit(0); }
  fs.mkdirSync(project, { recursive: true });
  projectId = (await invoke("add_project", { folder: project, name: NAME, account })).project.id;
  const mk = (title, extra = {}) => invoke("create_ticket", { projectId, new: { title, description: "A made-up ticket for a test.", own_copy: "no", status: "ready", ...extra } });
  const b = await mk("Retest the Rasionalisasi PTN test and compare it with the earlier results");
  const a = await mk("TMB folder: retest every step and compare with the earlier results", { hands_off_to: [b.id] });
  await startListening();
  const sA = await invoke("start_session", { folder: project, roleId: null, accountId: account, useVoice: false, ticketId: a.id, brainDigest: null, model: "haiku", mode: "default", resume: null });
  sessionIds.push(sA);
  await wait(1500);
  const r1 = await turn(sA, "The chain this ticket is in does two jobs: the TMB retest and the Rasionalisasi PTN retest, but its name only mentions the first. Look at the chain with the kona-board tools (do not read files) and, if its name does not cover both jobs, give it a better name that does, in a few plain words. Then answer with only the new name.");
  note(`turn 1: tools ${r1.tools.map((t) => short(t.name)).join(", ") || "none"}; denied ${r1.denied.map((x) => x.name).join(", ") || "none"}; cost ${r1.cost.toFixed(4)}; answer: ${r1.text.replace(/\s+/g, " ").slice(0, 200)}`);
  ok("the worker called name_chain", r1.tools.some((t) => /name_chain$/.test(t.name)), r1.tools.map((t) => short(t.name)).join(","));
  const said = r1.results.find((x) => /now called/.test(x));
  ok("Kona told the worker the chain has its new name", !!said, said ?? r1.results.map((x) => x.slice(0, 80)).join(" | "));
  const all = await invoke("list_tickets", { projectId });
  const wa = all.find((t) => t.id === a.id).workflow, wb = all.find((t) => t.id === b.id).workflow;
  ok("both tickets carry the same new name, not the first ticket's title", wa !== "" && wa === wb && !wa.startsWith("TMB folder: retest every step"), `${wa} | ${wb}`);
  ok("the new name covers both jobs", /TMB/i.test(wa) && /PTN|Rasionalisasi/i.test(wa), wa);
  const notes = (await invoke("brain_load", { projectId })).notes.filter((n) => n.id.startsWith("chain-"));
  ok("the chain still has exactly one note", notes.length === 1, notes.map((n) => n.id).join(", "));
  ok("the note has the new title", notes.length === 1 && notes[0].text.includes(`title: Chain: ${wa}`), notes[0]?.text.slice(0, 120));
  note(`spent in the session: about $${spent.toFixed(3)} (Claude Code's estimate at list price)`);
} finally {
  for (const s of sessionIds) { try { await invoke("stop_session", { sessionId: s }); } catch { /* it has ended */ } }
  await wait(1500);
  try { for (const p of await invoke("list_projects")) if (p.name === NAME || p.id === projectId) await invoke("remove_project", { id: p.id }); } catch (e) { note("could not remove the project: " + e); }
  fs.rmSync(root, { recursive: true, force: true });
  try { const pr = path.join(os.homedir(), ".claude", "projects"); for (const dd of fs.readdirSync(pr)) if (dd.includes("kona-chain-name-proof")) { fs.rmSync(path.join(pr, dd), { recursive: true, force: true }); note("removed the transcripts folder " + dd); } } catch { /* none */ }
  try { const final = await invoke("list_projects"); ok("the project list is as it was before the test", JSON.stringify(final.map((p) => p.id)) === JSON.stringify(before.map((p) => p.id))); } catch { /* the window is gone */ }
  ok("the throwaway folder is gone", !fs.existsSync(root));
  c.close();
  note(failed === 0 ? "ALL PASSED" : `${failed} FAILED`);
  process.exitCode = failed === 0 ? 0 : 1;
}
