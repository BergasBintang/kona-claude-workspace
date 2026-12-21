// A REAL proof, in real conversations, of whether a worker gives a chain a better name ON ITS OWN (name_chain): one chain does two jobs but is named after its first ticket, a second chain is named right,
// and each worker is only asked a plain question about its chain (nothing says "rename"). The well-named chain must stay as it is; what the first worker does is written down either way. It SPENDS PLAN (Haiku, two short turns) and runs only with the owner's word:
// set MOCK_TEST_RUN=1.
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223   then   npx tauri dev   then   MOCK_TEST_RUN=1 node tests/chain-name-initiative.mjs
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
const NAME = "kona-chain-initiative";
const root = path.join(process.env.MOCK_TEST_ROOT || os.tmpdir(), `kona-chain-initiative-${process.pid}`);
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
  // chain 1: two jobs, named after its first ticket only. Chain 2 (the control): one job, named right. The worker is only asked a plain question; nothing says "rename".
  const b = await mk("Retest the Rasionalisasi PTN test and compare it with the earlier results");
  const a = await mk("TMB folder: retest every step and compare with the earlier results", { hands_off_to: [b.id] });
  const d = await mk("Build the price page");
  const e = await mk("Write the price words", { workflow: "Price page", hands_off_to: [d.id] });
  await startListening();
  const start = (ticketId) => invoke("start_session", { folder: project, roleId: null, accountId: account, useVoice: false, ticketId, brainDigest: null, model: "haiku", mode: "default", resume: null });
  const ask = "Use the kona-board tools (do not read files) to find out which chain of tickets this ticket is in and what the whole chain is for, then tell me in two lines: the chain's name and what the chain is for.";
  const sA = await start(a.id); sessionIds.push(sA); await wait(1500);
  const r1 = await turn(sA, ask);
  note(`two-job chain: tools ${r1.tools.map((t) => short(t.name)).join(", ") || "none"}; cost ${r1.cost.toFixed(4)}; answer: ${r1.text.replace(/\s+/g, " ").slice(0, 300)}`);
  const sE = await start(e.id); sessionIds.push(sE); await wait(1500);
  const r2 = await turn(sE, ask);
  note(`well-named chain: tools ${r2.tools.map((t) => short(t.name)).join(", ") || "none"}; cost ${r2.cost.toFixed(4)}; answer: ${r2.text.replace(/\s+/g, " ").slice(0, 300)}`);
  const all = await invoke("list_tickets", { projectId });
  const wa = all.find((t) => t.id === a.id).workflow, wb = all.find((t) => t.id === b.id).workflow, we = all.find((t) => t.id === e.id).workflow;
  const named1 = r1.tools.some((t) => /name_chain$/.test(t.name));
  // what this measures is the worker's own choice, so a "no" is a real answer and is written down, not hidden
  note(`RESULT the worker of the two-job chain ${named1 ? "RENAMED it on its own: " + wa : "did NOT rename it (name stays: " + wa + ")"}`);
  ok("the worker of the well-named chain did not rename it (no name_chain, name unchanged)", !r2.tools.some((t) => /name_chain$/.test(t.name)) && we === "Price page", `${we}`);
  ok("the worker of the two-job chain answered from the board tools", r1.tools.some((t) => /list_chains$|get_ticket$/.test(t.name)), r1.tools.map((t) => short(t.name)).join(","));
  if (named1) {
    ok("both tickets of the renamed chain carry the same new name", wa !== "" && wa === wb && !wa.startsWith("TMB folder: retest every step"), `${wa} | ${wb}`);
    ok("the new name covers both jobs", /TMB/i.test(wa) && /PTN|Rasionalisasi/i.test(wa), wa);
  }
  note(`spent in the sessions: about $${spent.toFixed(3)} (Claude Code's estimate at list price)`);
} finally {
  for (const s of sessionIds) { try { await invoke("stop_session", { sessionId: s }); } catch { /* it has ended */ } }
  await wait(1500);
  try { for (const p of await invoke("list_projects")) if (p.name === NAME || p.id === projectId) await invoke("remove_project", { id: p.id }); } catch (e) { note("could not remove the project: " + e); }
  fs.rmSync(root, { recursive: true, force: true });
  try { const pr = path.join(os.homedir(), ".claude", "projects"); for (const dd of fs.readdirSync(pr)) if (dd.includes("kona-chain-initiative")) { fs.rmSync(path.join(pr, dd), { recursive: true, force: true }); note("removed the transcripts folder " + dd); } } catch { /* none */ }
  try { const final = await invoke("list_projects"); ok("the project list is as it was before the test", JSON.stringify(final.map((p) => p.id)) === JSON.stringify(before.map((p) => p.id))); } catch { /* the window is gone */ }
  ok("the throwaway folder is gone", !fs.existsSync(root));
  c.close();
  note(failed === 0 ? "ALL PASSED" : `${failed} FAILED`);
  process.exitCode = failed === 0 ? 0 : 1;
}
