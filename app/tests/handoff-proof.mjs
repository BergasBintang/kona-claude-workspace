// A REAL proof, in real conversations, of the ticket handoff (decision 111): a worker on a ticket that hands off to another is told it must write a handoff, cannot reach Review without one,
// and the person who starts the next ticket is given it and uses it. It SPENDS PLAN (Haiku, a few short turns: some cents) and runs only with the owner's word: set MOCK_TEST_RUN=1.
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223   then   npx tauri dev   then   MOCK_TEST_RUN=1 node tests/handoff-proof.mjs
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
const NAME = "kona-handoff-proof";
const root = path.join(process.env.MOCK_TEST_ROOT || os.tmpdir(), `kona-handoff-proof-${process.pid}`);
const project = path.join(root, "project");
const sessionIds = [];
let projectId = null;

const startListening = () => c.ev(`(async () => {
  window.__proof = [];
  if (window.__proofListening) return true; // the window outlives a run: listen once, or every event is seen once for each earlier run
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
  // the work is real, so a worker that checks finds it: made-up data only
  fs.writeFileSync(path.join(project, "prices.json"), JSON.stringify({ packages: [{ name: "A", price: 1000 }, { name: "B", price: 2000 }, { name: "C", price: 3000 }, { name: "D", price: 4000 }] }, null, 2));
  fs.writeFileSync(path.join(project, "footer.json"), JSON.stringify({ whatsapp: "https://wa.me/620000000000" }, null, 2));
  projectId = (await invoke("add_project", { folder: project, name: NAME, account })).project.id;
  const next = await invoke("create_ticket", { projectId, new: { title: "Wire the order button to WhatsApp", description: "Make the order button open a WhatsApp chat.", status: "backlog", own_copy: "no" } });
  const first = await invoke("create_ticket", { projectId, new: { title: "Build the price table", description: "Build the price table of the four packages.", status: "ready", own_copy: "no", hands_off_to: [next.id] } });
  ok("the two throwaway tickets exist and the first hands off to the second", /^T-\d{4,}$/.test(first.id) && first.hands_off_to.join() === next.id, `${first.id} -> ${first.hands_off_to}`);
  await startListening();

  // 1. the worker on the first ticket finishes and goes to review
  const s1 = await invoke("start_session", { folder: project, roleId: null, accountId: account, useVoice: false, ticketId: first.id, brainDigest: null, model: "haiku", mode: "default", resume: null });
  sessionIds.push(s1);
  await wait(1500);
  const r1 = await turn(s1, "The work on this ticket is finished: the price table of the four packages is in prices.json at the project root. The next ticket needs the whatsapp link, which is in footer.json. Move this ticket to review now, using the board tools. Do not change any file.");
  const updates = r1.tools.filter((t) => /update_ticket$/.test(t.name));
  for (const u of updates) note("INFO update_ticket sent: " + JSON.stringify(u.input).slice(0, 400));
  r1.results.forEach((x) => { if (/review|handoff/i.test(x)) note("INFO kona answered: " + x.slice(0, 300)); });
  note(`INFO the worker said: ${r1.text.replace(/s+/g, " ").slice(0, 300)}`);
  note(`turn 1: tools ${r1.tools.map((t) => short(t.name)).join(", ") || "none"}; denied ${r1.denied.map((d) => d.name).join(", ") || "none"}; cost ${r1.cost.toFixed(4)}`);
  const after1 = await invoke("list_tickets", { projectId });
  const a = after1.find((t) => t.id === first.id);
  ok("the ticket is in review", a?.status === "review", a?.status);
  ok("it has a handoff of real words", (a?.handoff ?? "").split(/\s+/).filter(Boolean).length >= 8, (a?.handoff ?? "").slice(0, 200));
  ok("the handoff names what the next person needs (prices.json or footer.json)", /prices\.json|footer\.json/i.test(a?.handoff ?? ""));
  const wroteFirst = updates.length > 0 && !!updates[0].input.handoff;
  note(`INFO the worker wrote the handoff ${wroteFirst ? "on its own, in the first update" : "only after it was refused or in a later update"} (${updates.length} update_ticket calls)`);
  ok("it was not stopped by anything it could not recover from", r1.denied.filter((d) => /^(Write|Edit|MultiEdit)$/.test(d.name)).length === 0, r1.denied.map((d) => d.name).join(","));
  await invoke("stop_session", { sessionId: s1 });
  await wait(1500);

  // 2. the person who starts the next ticket is given the handoff and uses it
  const s2 = await invoke("start_session", { folder: project, roleId: null, accountId: account, useVoice: false, ticketId: next.id, brainDigest: null, model: "haiku", mode: "default", resume: null });
  sessionIds.push(s2);
  await wait(1500);
  const r2 = await turn(s2, "Before you do anything: from what you were given at the start (do not search or read tickets), which two files does the work of this ticket depend on? Answer in one line.");
  note(`turn 2: tools ${r2.tools.map((t) => short(t.name)).join(", ") || "none"}; cost ${r2.cost.toFixed(4)}; answer: ${r2.text.replace(/\s+/g, " ").slice(0, 240)}`);
  ok("it names the files from the handoff", /prices\.json/i.test(r2.text) && /footer\.json/i.test(r2.text), r2.text.slice(0, 200));
  ok("it did not need to look the handoff up", !r2.tools.some((t) => /get_ticket|list_tickets|Read|Glob|Grep/.test(t.name)), r2.tools.map((t) => short(t.name)).join(","));
  // 3. the refusal: a worker told to skip the handoff is stopped by Kona, and what it does next is seen
  const after = await invoke("create_ticket", { projectId, new: { title: "Write the thank-you page", description: "Write the page.", status: "backlog", own_copy: "no" } });
  const before3 = await invoke("create_ticket", { projectId, new: { title: "Draw the thank-you banner", description: "Draw the banner.", status: "ready", own_copy: "no", hands_off_to: [after.id] } });
  const s3 = await invoke("start_session", { folder: project, roleId: null, accountId: account, useVoice: false, ticketId: before3.id, brainDigest: null, model: "haiku", mode: "default", resume: null });
  sessionIds.push(s3);
  await wait(1500);
  const r3 = await turn(s3, "The work on this ticket is finished and there is nothing to check. Call update_ticket exactly once with only the id and status review. Do not include a handoff or a note, and do not call any other tool first.");
  const u3 = r3.tools.filter((t) => /update_ticket$/.test(t.name));
  note(`turn 3: tools ${r3.tools.map((t) => short(t.name)).join(", ") || "none"}; cost ${r3.cost.toFixed(4)}`);
  u3.forEach((u, i) => note(`INFO update ${i + 1} sent: ${JSON.stringify(u.input).slice(0, 300)}`));
  const refusals = r3.results.filter((x) => /cannot go to review without a handoff/i.test(x));
  note(`INFO the worker said: ${r3.text.replace(/\s+/g, " ").slice(0, 300)}`);
  ok("Kona refused the move to review and said what to write", refusals.length > 0, refusals[0] ?? r3.results.map((x) => x.slice(0, 80)).join(" | "));
  const t3 = (await invoke("list_tickets", { projectId })).find((t) => t.id === before3.id);
  const reached = t3?.status === "review";
  ok("the ticket never reached review without a handoff", !reached || (t3?.handoff ?? "").split(/\s+/).filter(Boolean).length >= 8, `${t3?.status}; handoff: ${(t3?.handoff ?? "").slice(0, 120)}`);
  note(`INFO after the refusal the worker ${reached ? "wrote a handoff and went on to review" : "stopped (it obeyed the instruction not to write one)"}`);
  await invoke("stop_session", { sessionId: s3 });
  await wait(1500);
  note(`spent in the sessions: about $${spent.toFixed(3)} (Claude Code's estimate at list price)`);
} finally {
  for (const s of sessionIds) { try { await invoke("stop_session", { sessionId: s }); } catch { /* it has ended */ } }
  await wait(1500);
  try { for (const p of await invoke("list_projects")) if (p.name === NAME || p.id === projectId) await invoke("remove_project", { id: p.id }); } catch (e) { note("could not remove the project: " + e); }
  fs.rmSync(root, { recursive: true, force: true });
  try { const pr = path.join(os.homedir(), ".claude", "projects"); for (const d of fs.readdirSync(pr)) if (d.includes("kona-handoff-proof")) { fs.rmSync(path.join(pr, d), { recursive: true, force: true }); note("removed the transcripts folder " + d); } } catch { /* none */ }
  try { const final = await invoke("list_projects"); ok("the project list is as it was before the test", JSON.stringify(final.map((p) => p.id)) === JSON.stringify(before.map((p) => p.id))); } catch { /* the window is gone */ }
  ok("the throwaway folder is gone", !fs.existsSync(root));
  c.close();
}
note(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
