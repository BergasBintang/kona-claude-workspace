// A REAL proof, in a real conversation, that a worker uses the journey tools (journey_steps, journey_change; decision 131, lesson 15 of docs/LESSONS.md). A Product person (Kiki) is given a
// made-up project with a journey note of 60 steps, and is asked to mark one step built and add one step. The test checks which tools the worker used, how many letters moved through the
// tools in the turn, that only the asked changes were made to the note (every other step is the same, the words around the map are kept), and that a second question is answered from
// the list. It SPENDS PLAN (Haiku, two short turns: some cents) and runs only with the owner's word: set MOCK_TEST_RUN=1.
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223   then start a BUILT program   then   MOCK_TEST_RUN=1 node tests/journey-tools-proof.mjs
// It adds ONE throwaway project (a folder in the temp folder) and removes the project, its folder and the Claude transcripts of its session again whatever happens. A tool is allowed only
// when it reads or uses the board's brain tools; every other permission card is answered "no" and written down. Never run it on a window the owner has open.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";
import { parseJourney } from "../src/lib/brain/journey.ts";

if (process.env.MOCK_TEST_RUN !== "1") { console.log("SKIP this test makes real model calls and starts a real session; set MOCK_TEST_RUN=1 with the owner's word"); process.exit(0); }
const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
let failed = 0, spent = 0;
const note = (s) => console.log(s);
const ok = (name, v, detail = "") => { note((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).slice(0, 400) + "]" : "")); if (!v) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const NAME = "kona-journey-tools";
const root = path.join(process.env.MOCK_TEST_ROOT || os.tmpdir(), `kona-journey-tools-${process.pid}`);
const project = path.join(root, "project");
const brainDir = path.join(project, ".kona", "brain");
const NOTE = path.join(brainDir, "shop-journey.md");
const sessionIds = [];
let projectId = null;
let account = null;

// a journey of 60 steps: s01 to s20 built, the others not; lanes person, app and server
const lanes = ["person", "app", "server"];
const laneOf = (i) => (i % 4 === 0 ? "server" : i % 2 === 1 ? "app" : "person");
const steps = [];
for (let i = 1; i <= 60; i++) {
  const id = "s" + String(i).padStart(2, "0");
  const next = i < 60 ? [{ to: "s" + String(i + 1).padStart(2, "0") }] : [];
  steps.push({ id, name: `Shop step ${i}: the person does thing number ${i} in the shop`, lane: laneOf(i), layer: "main", ...(i === 1 ? { start: true } : {}), ...(i === 60 ? { end: true } : {}), next, status: i <= 20 ? "built" : "not-built", ...(i <= 20 ? { updated: "2026-12-01", tickets: ["T-0001"] } : {}) });
}
const map = { title: "Shop", lanes: lanes.map((l) => ({ id: l, name: l[0].toUpperCase() + l.slice(1), actor: l === "person" ? "person" : "system" })), users: [{ id: "buyer", name: "Buyer" }], layers: [{ id: "main", name: "Main" }], steps };
const FACTS = "## Facts the steps rely on\n\n- A buyer pays by card. The shop keeps no card number.\n- An order is cancelled by the buyer within one hour.";
const OPEN = "## Open points\n\n- None yet. This line must still be there after the change.";
const noteText = `---\ntitle: Shop journey\nkind: journey\ndate: 2026-12-01\nsource: agent\nsession: seed\n---\n# Shop journey\n\nThe map of what a buyer does.\n\n${FACTS}\n\n## The map\n\n\`\`\`journey\n{\n  "title": ${JSON.stringify(map.title)},\n  "lanes": ${JSON.stringify(map.lanes)},\n  "users": ${JSON.stringify(map.users)},\n  "layers": ${JSON.stringify(map.layers)},\n  "steps": [\n${steps.map((s) => "    " + JSON.stringify(s)).join(",\n")}\n  ]\n}\n\`\`\`\n\n${OPEN}\n`;

const startListening = () => c.ev(`(async () => {
  window.__proof = [];
  const cb = window.__TAURI_INTERNALS__.transformCallback((e) => window.__proof.push(e.payload));
  await window.__TAURI_INTERNALS__.invoke("plugin:event|listen", { event: "session-event", target: { kind: "Any" }, handler: cb });
  return true;
})()`);

/** may the test let this tool run? reads and the board's brain tools only */
function allowed(name) {
  if (/^(Read|Glob|Grep|Skill|LS|TodoWrite)$/.test(name)) return true;
  return /^mcp__kona-board__(list_tickets|list_notes|search_brain|read_note|save_note|journey_steps|journey_change)$/.test(name);
}

async function turn(sessionId, text, limitMs = 420000) {
  const from = await c.ev(`window.__proof.length`);
  await invoke("send_message", { sessionId, text, images: [] });
  const started = Date.now();
  const seen = { tools: [], denied: [], text: "", cost: 0, results: 0, inChars: 0, outChars: 0 };
  const names = new Map();
  let cursor = from;
  while (Date.now() - started < limitMs) {
    const batch = JSON.parse(await c.ev(`JSON.stringify(window.__proof.slice(${cursor}))`));
    cursor += batch.length;
    for (const ev of batch) {
      if (ev.sessionId !== sessionId) continue;
      const rec = ev.record;
      if (rec.type === "assistant") for (const b of rec.message?.content ?? []) if (b.type === "tool_use") { seen.tools.push({ name: b.name, input: b.input }); names.set(b.id, b.name); seen.inChars += JSON.stringify(b.input).length; }
      if (rec.type === "user") for (const b of rec.message?.content ?? []) if (b?.type === "tool_result" && /^mcp__kona-board__/.test(names.get(b.tool_use_id) ?? "")) seen.outChars += (typeof b.content === "string" ? b.content : JSON.stringify(b.content)).length;
      if (rec.type === "control_request" && rec.request?.subtype === "can_use_tool") {
        const { tool_name: name, input } = rec.request;
        if (allowed(name)) await invoke("answer_permission", { sessionId, requestId: rec.request_id, allow: true, input, message: null, remember: null });
        else { seen.denied.push({ name, input }); await invoke("answer_permission", { sessionId, requestId: rec.request_id, allow: false, input: null, message: "This test does not allow that tool.", remember: null }); }
      }
      if (rec.type === "result") { seen.results++; seen.text = String(rec.result ?? ""); seen.cost = Number(rec.kona_turn_cost_usd ?? rec.total_cost_usd ?? 0); }
    }
    if (seen.results > 0) break;
    await wait(700);
  }
  spent += seen.cost;
  return seen;
}
const toolNames = (r) => r.tools.map((t) => t.name.replace(/^mcp__kona-board__/, ""));

const before = await invoke("list_projects");
account = before.find((p) => p.account)?.account ?? null;
try {
  if (!account) { note("SKIP no project with an account to borrow"); process.exit(0); }
  fs.mkdirSync(brainDir, { recursive: true });
  fs.writeFileSync(path.join(project, "README.md"), "# Shop\n\nA made-up shop used to test Kona.\n");
  fs.writeFileSync(NOTE, noteText);
  note(`the seeded note is ${(fs.statSync(NOTE).size / 1024).toFixed(1)} KB`);
  projectId = (await invoke("add_project", { folder: project, name: NAME, account })).project.id;
  await startListening();
  const s1 = await invoke("start_session", { folder: project, roleId: "product", accountId: account, useVoice: false, ticketId: null, brainDigest: "", model: process.env.JOURNEY_MODEL || "haiku", mode: "default", resume: null });
  sessionIds.push(s1);
  await wait(2000);
  const r1 = await turn(s1, "This project has a journey note in its brain. Change it, with the Kona board tools, and then stop: (1) the step s30 is now built, last checked 2026-12-21; (2) add a new step with the id send-receipt, the name 'Send the receipt by e-mail', in the lane server and the layer main, not built, leading to s31, placed right after s30. You cannot ask me anything.");
  note(`turn 1: tools ${toolNames(r1).join(", ") || "none"}`);
  note(`denied: ${r1.denied.map((d) => d.name + " " + JSON.stringify(d.input).slice(0, 100)).join(" | ") || "none"}`);
  note(`letters through the board's tools in turn 1: sent ${r1.inChars}, received ${r1.outChars}; cost ${r1.cost.toFixed(4)}; its answer: ${r1.text.replace(/\s+/g, " ").slice(0, 500)}`);

  ok("it used journey_change", toolNames(r1).includes("journey_change"));
  const saves = r1.tools.filter((t) => /save_note$/.test(t.name));
  ok("it did not write the map with save_note", saves.every((t) => !String(t.input.body ?? "").includes("```journey")), saves.map((t) => String(t.input.body ?? "").length).join());
  ok("it did not read the whole note over and over (read_note at most twice)", toolNames(r1).filter((n) => n === "read_note").length <= 2, toolNames(r1).join());
  ok("what moved through the board's tools stays small (under 30,000 letters; the note is " + Math.round(noteText.length / 1000) + ",000)", r1.inChars + r1.outChars < 30000, r1.inChars + r1.outChars);
  ok("nothing was denied", r1.denied.length === 0, r1.denied.map((d) => d.name).join());

  const after = fs.readFileSync(NOTE, "utf8");
  const read = parseJourney(after);
  const errors = read.problems.filter((p) => p.level === "error");
  ok("the note still reads, with no error", !!read.journey && errors.length === 0, errors.map((e) => e.text).join(" | "));
  const j = read.journey;
  if (j) {
    const ids = j.steps.map((s) => s.id);
    ok("61 steps, the new one right after s30", j.steps.length === 61 && ids[ids.indexOf("s30") + 1] === "send-receipt", ids.slice(28, 34).join());
    const s30 = j.steps.find((s) => s.id === "s30"), added = j.steps.find((s) => s.id === "send-receipt");
    ok("s30 is built and checked on 2026-12-21", s30?.status === "built" && s30?.updated === "2026-12-21", JSON.stringify(s30));
    ok("the new step is in the lane server and the layer main, leads to s31", added?.lane === "server" && added?.layer === "main" && added?.next?.some((n) => n.to === "s31"), JSON.stringify(added));
    const same = steps.filter((s) => s.id !== "s30").every((s) => { const now = j.steps.find((x) => x.id === s.id); return now && now.name === s.name && now.lane === s.lane && now.status === s.status && JSON.stringify(now.next.map((n) => n.to)) === JSON.stringify(s.next.map((n) => n.to)); });
    ok("every other step is as it was", same);
  }
  ok("the words around the map are kept", after.includes(FACTS) && after.includes(OPEN) && after.includes("The map of what a buyer does."));

  const r2 = await turn(s1, "How many steps of the shop journey are built now, and which lane has the most steps? Use the board's tools, and answer in one line.");
  note(`turn 2: tools ${toolNames(r2).join(", ") || "none"}; letters sent ${r2.inChars}, received ${r2.outChars}; cost ${r2.cost.toFixed(4)}; its answer: ${r2.text.replace(/\s+/g, " ").slice(0, 300)}`);
  ok("it looked with journey_steps", toolNames(r2).includes("journey_steps"));
  ok("the answer says 21 built and the lane app", /\b21\b/.test(r2.text) && /\bapp\b/i.test(r2.text), r2.text);
  ok("the note was not changed by a question", fs.readFileSync(NOTE, "utf8") === after);
  note(`spent in the session: about $${spent.toFixed(3)} (Claude Code's estimate at list price)`);
} finally {
  for (const s of sessionIds) { try { await invoke("stop_session", { sessionId: s }); } catch { /* it has ended */ } }
  await wait(1500);
  try { for (const p of await invoke("list_projects")) if (p.name === NAME || p.id === projectId) await invoke("remove_project", { id: p.id }); } catch (e) { note("could not remove the project: " + e); }
  fs.rmSync(root, { recursive: true, force: true });
  const homes = [path.join(os.homedir(), ".claude", "projects")];
  if (account && process.env.APPDATA) homes.push(path.join(process.env.APPDATA, "Kona", "accounts", account, "projects"));
  for (const pr of homes) { try { for (const d of fs.readdirSync(pr)) if (d.includes("kona-journey-tools")) { fs.rmSync(path.join(pr, d), { recursive: true, force: true }); note("removed the transcripts folder " + d); } } catch { /* nothing to remove */ } }
  try { const final = await invoke("list_projects"); ok("the project list is as it was before the test", JSON.stringify(final.map((p) => p.id)) === JSON.stringify(before.map((p) => p.id))); } catch { /* the window is gone */ }
  ok("the throwaway folder is gone", !fs.existsSync(root));
  c.close();
}
note(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
