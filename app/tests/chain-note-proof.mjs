// A REAL proof, in a real conversation, that a worker on a ticket of a chain adds to the chain's one note instead of writing a note of its own (decision 132, lesson 15 of docs/LESSONS.md).
// A made-up project has a chain of two tickets (T-0002 hands off to T-0001, the chain is named "Launch pages"). A Product person starts on T-0002 and is asked to keep one decision and one
// finding in the brain. The test checks: Kona made the chain note, the worker's lines went into it (a section, with the ticket number), no other note of the worker's was made (or, if it
// tried, that the refusal sent it to the chain note), and what the worker did. It SPENDS PLAN (Haiku, one short turn: some cents) and runs only with the owner's word: set MOCK_TEST_RUN=1.
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223   then start the program   then   MOCK_TEST_RUN=1 node tests/chain-note-proof.mjs
// It adds ONE throwaway project (a folder in the temp folder) and removes the project, its folder and the Claude transcripts of its session again whatever happens.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";

if (process.env.MOCK_TEST_RUN !== "1") { console.log("SKIP this test makes real model calls and starts a real session; set MOCK_TEST_RUN=1 with the owner's word"); process.exit(0); }
const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
let failed = 0;
const note = (s) => console.log(s);
const ok = (name, v, detail = "") => { note((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).slice(0, 500) + "]" : "")); if (!v) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const NAME = "kona-chain-note";
const root = path.join(os.tmpdir(), `kona-chain-note-${process.pid}`);
const project = path.join(root, "project");
const brainDir = path.join(project, ".kona", "brain");
const CHAIN_NOTE = path.join(brainDir, "chain-launch-pages.md");
const sessionIds = [];
let projectId = null, account = null;
const bars = () => c.ev(`(() => { const t = document.body.innerText; return [t.match(/(\\d+(?:\\.\\d+)?)\\s*hours?[^\\n]*/i)?.[0], t.match(/Week\\s*\\d+%/i)?.[0]].filter(Boolean).join(" | "); })()`);

const startListening = () => c.ev(`(async () => {
  window.__proof = [];
  const cb = window.__TAURI_INTERNALS__.transformCallback((e) => window.__proof.push(e.payload));
  await window.__TAURI_INTERNALS__.invoke("plugin:event|listen", { event: "session-event", target: { kind: "Any" }, handler: cb });
  return true;
})()`);

/** the test lets the worker read and use the board's tools only; every other permission is answered "no" and written down */
const allowed = (name) => /^(Read|Glob|Grep|Skill|LS|TodoWrite)$/.test(name) || /^mcp__kona-board__(list_tickets|get_ticket|update_ticket|list_chains|list_notes|search_brain|read_note|save_note)$/.test(name);

async function turn(sessionId, text, limitMs = 300000) {
  const from = await c.ev(`window.__proof.length`);
  await invoke("send_message", { sessionId, text, images: [] });
  const started = Date.now();
  const seen = { tools: [], results: [], denied: [], text: "", cost: 0, done: 0 };
  const names = new Map();
  let cursor = from;
  while (Date.now() - started < limitMs) {
    const batch = JSON.parse(await c.ev(`JSON.stringify(window.__proof.slice(${cursor}))`));
    cursor += batch.length;
    for (const ev of batch) {
      if (ev.sessionId !== sessionId) continue;
      const rec = ev.record;
      if (rec.type === "assistant") for (const b of rec.message?.content ?? []) if (b.type === "tool_use") { seen.tools.push({ name: b.name.replace(/^mcp__kona-board__/, ""), input: b.input }); names.set(b.id, b.name.replace(/^mcp__kona-board__/, "")); }
      if (rec.type === "user") for (const b of rec.message?.content ?? []) if (b?.type === "tool_result") seen.results.push({ tool: names.get(b.tool_use_id) ?? "", text: typeof b.content === "string" ? b.content : JSON.stringify(b.content) });
      if (rec.type === "control_request" && rec.request?.subtype === "can_use_tool") {
        const { tool_name: name, input } = rec.request;
        if (allowed(name)) await invoke("answer_permission", { sessionId, requestId: rec.request_id, allow: true, input, message: null, remember: null });
        else { seen.denied.push({ name, input }); await invoke("answer_permission", { sessionId, requestId: rec.request_id, allow: false, input: null, message: "This test does not allow that tool.", remember: null }); }
      }
      if (rec.type === "result") { seen.done++; seen.text = String(rec.result ?? ""); seen.cost = Number(rec.kona_turn_cost_usd ?? rec.total_cost_usd ?? 0); }
    }
    if (seen.done > 0) break;
    await wait(700);
  }
  return seen;
}

const before = await invoke("list_projects");
account = before.find((p) => p.account)?.account ?? null;
try {
  if (!account) { note("SKIP no project with an account to borrow"); process.exit(0); }
  fs.mkdirSync(brainDir, { recursive: true });
  fs.writeFileSync(path.join(project, "README.md"), "# Launch\n\nA made-up site used to test Kona.\n");
  projectId = (await invoke("add_project", { folder: project, name: NAME, account })).project.id;
  await invoke("create_ticket", { projectId, new: { title: "Build the pages", status: "ready", role: "product" } });
  await invoke("create_ticket", { projectId, new: { title: "Write the wording", status: "in-progress", role: "product", workflow: "Launch pages", hands_off_to: ["T-0001"] } });
  await startListening();
  note("plan bars before: " + await bars());
  const s1 = await invoke("start_session", { folder: project, roleId: "product", accountId: account, useVoice: false, ticketId: "T-0002", brainDigest: "", model: process.env.CHAIN_MODEL || "haiku", mode: "default", resume: null });
  sessionIds.push(s1);
  await wait(2500);
  ok("Kona made the chain note when the session started", fs.existsSync(CHAIN_NOTE));
  // CHAIN_NEW=1 asks for a note of its own on purpose, to see the refusal and whether the worker then follows it
  const ask = process.env.CHAIN_NEW === "1"
    ? "Write the decision that the launch pages use plain cards, with the reason 'they are quick to build', as a NEW note of its own titled 'Launch card decision' (kind decision), and the finding that every page needs a footer with the contact line as a second NEW note titled 'Launch footer finding'. Use the Kona board tools, then stop. You cannot ask me anything."
    : "Keep two things in this project's brain for the work you are on, with the Kona board tools, then stop: the decision that the launch pages use plain cards, with the reason 'they are quick to build'; and the finding that every page needs a footer with the contact line. You cannot ask me anything.";
  const r = await turn(s1, ask);
  note(`tools: ${r.tools.map((t) => t.name).join(", ") || "none"}`);
  note(`denied: ${r.denied.map((d) => d.name).join(", ") || "none"}`);
  note(`cost ${r.cost.toFixed(4)}; its answer: ${r.text.replace(/\s+/g, " ").slice(0, 400)}`);
  const saves = r.tools.filter((t) => t.name === "save_note");
  const refused = r.results.filter((x) => x.tool === "save_note" && /keeps one note/.test(x.text));
  note(`save_note calls: ${saves.length}, refused for the chain: ${refused.length}`);
  for (const t of saves) note("  save_note " + JSON.stringify({ ...t.input, body: String(t.input.body ?? "").slice(0, 60) }));
  for (const x of r.results.filter((y) => y.tool === "save_note")) note("  result: " + x.text.slice(0, 220));
  ok("it saved at least once with save_note", saves.length > 0);
  const files = fs.readdirSync(brainDir).filter((f) => f.endsWith(".md") && !/^(index|all-notes)/.test(f));
  note("notes in the brain now: " + files.join(", "));
  ok("the only note is the chain's", files.length === 1 && files[0] === "chain-launch-pages.md", files.join(", "));
  const text = fs.existsSync(CHAIN_NOTE) ? fs.readFileSync(CHAIN_NOTE, "utf8") : "";
  ok("the decision is in the chain note", /plain cards/i.test(text));
  ok("the finding is in the chain note", /footer/i.test(text));
  ok("the lines start with the ticket number", /T-0002/.test(text.split("## Summary")[1] ?? ""), text.slice(-400));
  ok("the note still has its four sections", ["## Summary", "## Decisions", "## Findings", "## Open work"].every((h) => text.includes(h)));
  ok("nothing was denied", r.denied.length === 0, r.denied.map((d) => d.name).join());
  note("plan bars after: " + await bars());
  note(`the worker's turn cost about $${r.cost.toFixed(3)} (Claude Code's estimate at list price)`);
} finally {
  for (const s of sessionIds) { try { await invoke("stop_session", { sessionId: s }); } catch { /* it has ended */ } }
  await wait(1500);
  try { for (const p of await invoke("list_projects")) if (p.name === NAME || p.id === projectId) await invoke("remove_project", { id: p.id }); } catch (e) { note("could not remove the project: " + e); }
  fs.rmSync(root, { recursive: true, force: true });
  const homes = [path.join(os.homedir(), ".claude", "projects")];
  if (account && process.env.APPDATA) homes.push(path.join(process.env.APPDATA, "Kona", "accounts", account, "projects"));
  for (const pr of homes) { try { for (const d of fs.readdirSync(pr)) if (d.includes("kona-chain-note")) { fs.rmSync(path.join(pr, d), { recursive: true, force: true }); note("removed the transcripts folder " + d); } } catch { /* nothing to remove */ } }
  try { const final = await invoke("list_projects"); ok("the project list is as it was before the test", JSON.stringify(final.map((p) => p.id)) === JSON.stringify(before.map((p) => p.id))); } catch { /* the window is gone */ }
  ok("the throwaway folder is gone", !fs.existsSync(root));
  c.close();
}
note(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
