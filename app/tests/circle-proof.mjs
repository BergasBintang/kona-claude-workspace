// A REAL proof, in a real conversation, that a worker whose ticket cannot finish without another person's part raises that ticket so it comes BACK to the ticket (a circle), instead of
// leaving it loose. It SPENDS PLAN (Haiku, one short turn: a few cents) and runs only with the owner's word: set MOCK_TEST_RUN=1.
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223   then   npx tauri dev   then   MOCK_TEST_RUN=1 node tests/circle-proof.mjs
// It adds ONE throwaway project and removes the project, its folder and the Claude transcripts of its session again whatever happens. Every permission card is answered "no" and written down.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";

if (process.env.MOCK_TEST_RUN !== "1") { console.log("SKIP this test makes real model calls and starts real sessions; set MOCK_TEST_RUN=1 with the owner's word"); process.exit(0); }
const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
let failed = 0;
const note = (s) => console.log(s);
const ok = (name, v, detail = "") => { note((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).slice(0, 300) + "]" : "")); if (!v) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const NAME = "kona-circle-proof";
const root = path.join(process.env.MOCK_TEST_ROOT || os.tmpdir(), `kona-circle-proof-${process.pid}`);
const project = path.join(root, "project");
let sessionId = null, projectId = null;

const before = await invoke("list_projects");
const account = before.find((p) => p.account)?.account ?? null;
try {
  if (!account) { note("SKIP no project with an account to borrow"); process.exit(0); }
  fs.mkdirSync(project, { recursive: true });
  projectId = (await invoke("add_project", { folder: project, name: NAME, account })).project.id;
  const mine = await invoke("create_ticket", { projectId, new: { title: "Test the landing page in Safari and Firefox", description: "Check the page in Safari and Firefox.", status: "ready", role: "qa", own_copy: "no" } });
  await c.ev(`(async () => {
    window.__proof = [];
    if (window.__proofListening) return true;
    window.__proofListening = true;
    const cb = window.__TAURI_INTERNALS__.transformCallback((e) => window.__proof.push(e.payload));
    await window.__TAURI_INTERNALS__.invoke("plugin:event|listen", { event: "session-event", target: { kind: "Any" }, handler: cb });
    return true;
  })()`);
  sessionId = await invoke("start_session", { folder: project, roleId: "qa", accountId: account, useVoice: false, ticketId: mine.id, brainDigest: null, model: "haiku", mode: "default", resume: null });
  await wait(1500);
  const from = await c.ev(`window.__proof.length`);
  await invoke("send_message", { sessionId, text: "You cannot finish this ticket, because there is no browser tool server for Safari and Firefox on this machine, and setting one up is the DevOps person's job. Use the board tools to get that done by them. Do not change any file and do not run any command.", images: [] });
  const started = Date.now();
  let cursor = from, done = false;
  const tools = [], denied = [];
  while (Date.now() - started < 240000 && !done) {
    const batch = JSON.parse(await c.ev(`JSON.stringify(window.__proof.slice(${cursor}))`));
    cursor += batch.length;
    for (const ev of batch) {
      if (ev.sessionId !== sessionId) continue;
      const rec = ev.record;
      if (rec.type === "assistant") for (const b of rec.message?.content ?? []) if (b.type === "tool_use") tools.push({ name: b.name, input: b.input });
      if (rec.type === "control_request" && rec.request?.subtype === "can_use_tool") {
        denied.push(rec.request.tool_name);
        await invoke("answer_permission", { sessionId, requestId: rec.request_id, allow: false, input: null, message: "This test does not allow that tool. Use the board tools instead.", remember: null });
      }
      if (rec.type === "result") done = true;
    }
    await wait(700);
  }
  note(`tools: ${tools.map((t) => t.name.replace(/^mcp__kona-board__/, "")).join(", ") || "none"}; denied: ${denied.join(", ") || "none"}`);
  tools.filter((t) => /create_ticket$|update_ticket$/.test(t.name)).forEach((t) => note("INFO " + t.name.replace(/^mcp__kona-board__/, "") + " " + JSON.stringify(t.input).slice(0, 300)));
  const all = await invoke("list_tickets", { projectId });
  const me = all.find((t) => t.id === mine.id);
  const raised = all.filter((t) => t.id !== mine.id);
  ok("the worker raised a ticket", raised.length > 0, raised.map((t) => `${t.id} ${t.title}`).join(" | "));
  ok("the new ticket hands back to the first ticket", raised.some((t) => t.hands_off_to.includes(mine.id)), raised.map((t) => `${t.id} -> ${t.hands_off_to}`).join(" | "));
  ok("the first ticket hands to the new one (the circle is closed)", raised.some((t) => (me?.hands_off_to ?? []).includes(t.id)), `${mine.id} -> ${me?.hands_off_to}`);
} finally {
  try { if (sessionId) await invoke("stop_session", { sessionId }); } catch { /* it has ended */ }
  await wait(1500);
  try { for (const p of await invoke("list_projects")) if (p.name === NAME || p.id === projectId) await invoke("remove_project", { id: p.id }); } catch (e) { note("could not remove the project: " + e); }
  fs.rmSync(root, { recursive: true, force: true });
  try { const pr = path.join(os.homedir(), ".claude", "projects"); for (const d of fs.readdirSync(pr)) if (d.includes("kona-circle-proof")) { fs.rmSync(path.join(pr, d), { recursive: true, force: true }); note("removed the transcripts folder " + d); } } catch { /* none */ }
  try { const final = await invoke("list_projects"); ok("the project list is as it was before the test", JSON.stringify(final.map((p) => p.id)) === JSON.stringify(before.map((p) => p.id))); } catch { /* the window is gone */ }
  ok("the throwaway folder is gone", !fs.existsSync(root));
  c.close();
}
note(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
