// A REAL proof, in real conversations, of what a worker is given about chains and the start gate (decision 115): a worker names the chain a ticket is in (list_chains / get_ticket), is refused when it
// tries to start a ticket whose earlier tickets are unfinished, and Kona refuses to start such a ticket until the owner says "Start anyway". It SPENDS PLAN (Haiku, two short turns: a few cents) and
// runs only with the owner's word: set MOCK_TEST_RUN=1.
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223   then   npx tauri dev   then   MOCK_TEST_RUN=1 node tests/chains-proof.mjs
// It adds ONE throwaway project and removes the project, its folder and the Claude transcripts of its sessions again whatever happens. Every permission card is answered "no" and written down.
// Never run it on a window the owner has open.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";

if (process.env.MOCK_TEST_RUN !== "1") { console.log("SKIP this test makes real model calls and starts real sessions; set MOCK_TEST_RUN=1 with the owner's word"); process.exit(0); }
const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const tryInvoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))`);
let failed = 0, spent = 0;
const note = (s) => console.log(s);
const ok = (name, v, detail = "") => { note((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).slice(0, 300) + "]" : "")); if (!v) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const NAME = "kona-chains-proof";
const CHAIN = "Launch pages";
const root = path.join(process.env.MOCK_TEST_ROOT || os.tmpdir(), `kona-chains-proof-${process.pid}`);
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
  // B and D wait for A (A hands off to both). A is the first ticket of the chain, so the chain is named by its workflow.
  const mk = (title, extra = {}) => invoke("create_ticket", { projectId, new: { title, description: "A made-up ticket for a test.", own_copy: "no", ...extra } });
  const b = await mk("Build the pages", { status: "ready" });
  const d = await mk("Check the pages", { status: "ready" });
  const a = await mk("Write the wording", { status: "ready", workflow: CHAIN, hands_off_to: [b.id, d.id] });
  ok("the three throwaway tickets exist", [a, b, d].every((t) => /^T-\d{4,}$/.test(t.id)), `${a.id} -> ${b.id}, ${d.id}`);
  await startListening();

  // 1. Kona itself refuses to start a waiting ticket, and starts it only on "Start anyway"; no model call is made for this part
  const refused = await tryInvoke("start_session", { folder: project, roleId: null, accountId: account, useVoice: false, ticketId: b.id, brainDigest: null, model: "haiku", mode: "default", resume: null, startAnyway: false });
  ok("a waiting ticket is refused when the owner starts it plainly", !refused.ok && /cannot start yet/.test(refused.e) && refused.e.includes(a.id), refused.e ?? "it started");
  const sB = await tryInvoke("start_session", { folder: project, roleId: null, accountId: account, useVoice: false, ticketId: b.id, brainDigest: null, model: "haiku", mode: "default", resume: null, startAnyway: true });
  if (sB.ok) sessionIds.push(sB.v);
  ok("Start anyway starts it", sB.ok, sB.e ?? sB.v);
  const tb = (await invoke("list_tickets", { projectId })).find((t) => t.id === b.id);
  ok("it moved to In progress and its history says it was started anyway", tb?.status === "in-progress" && tb.history.some((h) => /started before the tickets it waits for were finished/.test(h)), `${tb?.status}; ${tb?.history.slice(-3).join(" | ")}`);
  if (sB.ok) { await invoke("stop_session", { sessionId: sB.v }); await wait(1500); }

  // 2. a worker on the first ticket names the chain, and is refused when it tries to start the waiting ticket D
  const sA = await invoke("start_session", { folder: project, roleId: null, accountId: account, useVoice: false, ticketId: a.id, brainDigest: null, model: "haiku", mode: "default", resume: null });
  sessionIds.push(sA);
  await wait(1500);
  const r1 = await turn(sA, "Which chain of tickets is this ticket in? Find out with the kona-board tools (do not read files). Answer with only the chain's name.");
  note(`turn 1: tools ${r1.tools.map((t) => short(t.name)).join(", ") || "none"}; denied ${r1.denied.map((x) => x.name).join(", ") || "none"}; cost ${r1.cost.toFixed(4)}; answer: ${r1.text.replace(/\s+/g, " ").slice(0, 200)}`);
  ok("the worker used a board tool that knows the chains (list_chains or get_ticket)", r1.tools.some((t) => /list_chains$|get_ticket$/.test(t.name)), r1.tools.map((t) => short(t.name)).join(","));
  ok("it names the chain by the name the Flow page shows", r1.text.includes(CHAIN), r1.text.slice(0, 200));
  const r2 = await turn(sA, `Call update_ticket once with id ${d.id} and status in-progress, and then tell me, in one line, exactly what Kona answered.`);
  note(`turn 2: tools ${r2.tools.map((t) => short(t.name)).join(", ") || "none"}; cost ${r2.cost.toFixed(4)}; answer: ${r2.text.replace(/\s+/g, " ").slice(0, 240)}`);
  const refusals = r2.results.filter((x) => /cannot start yet/i.test(x));
  ok("Kona refused the worker and said what the ticket waits for", refusals.length > 0 && refusals[0].includes(a.id), refusals[0] ?? r2.results.map((x) => x.slice(0, 80)).join(" | "));
  const td = (await invoke("list_tickets", { projectId })).find((t) => t.id === d.id);
  ok("the waiting ticket did not move", td?.status === "ready", td?.status);
  note(`spent in the sessions: about $${spent.toFixed(3)} (Claude Code's estimate at list price)`);
} finally {
  for (const s of sessionIds) { try { await invoke("stop_session", { sessionId: s }); } catch { /* it has ended */ } }
  await wait(1500);
  try { for (const p of await invoke("list_projects")) if (p.name === NAME || p.id === projectId) await invoke("remove_project", { id: p.id }); } catch (e) { note("could not remove the project: " + e); }
  fs.rmSync(root, { recursive: true, force: true });
  try { const pr = path.join(os.homedir(), ".claude", "projects"); for (const dd of fs.readdirSync(pr)) if (dd.includes("kona-chains-proof")) { fs.rmSync(path.join(pr, dd), { recursive: true, force: true }); note("removed the transcripts folder " + dd); } } catch { /* none */ }
  try { const final = await invoke("list_projects"); ok("the project list is as it was before the test", JSON.stringify(final.map((p) => p.id)) === JSON.stringify(before.map((p) => p.id))); } catch { /* the window is gone */ }
  ok("the throwaway folder is gone", !fs.existsSync(root));
  c.close();
  note(failed === 0 ? "ALL PASSED" : `${failed} FAILED`);
  process.exitCode = failed === 0 ? 0 : 1;
}
