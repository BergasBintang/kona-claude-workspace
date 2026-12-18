// A REAL session, to see where its temporary files go (decision 130): Kona sets TEMP, TMP and TMPDIR to a folder of the session's own in its data folder. It SPENDS a little plan
// (one short Haiku turn) and runs only with the owner's word: set MOCK_TEST_RUN=1. It needs the DEVELOPMENT window started with
// WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223 and no other window of yours open. It adds ONE throwaway project (a tiny folder in the temp folder) and removes the
// project, the session's temp folder, the folder and the Claude transcripts again, whatever happens.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";

if (process.env.MOCK_TEST_RUN !== "1") { console.log("SKIP: this test spends plan. Set MOCK_TEST_RUN=1 to run it."); process.exit(0); }
const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).then((v) => ({ ok: v }), (e) => ({ err: String(e) }))`).then((r) => { if (r?.err) throw new Error(r.err); return r?.ok; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (name, v, detail = "") => { console.log((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + detail + "]" : "")); if (!v) failed++; };
const NAME = "kona-temp-probe";
const root = path.join(os.tmpdir(), `kona-temp-${process.pid}`);
const proj = path.join(root, "project");
const slug = (p) => p.replace(/[^A-Za-z0-9]/g, "-");
const base = path.join(process.env.KONA_DATA_DIR || path.join(process.env.APPDATA, "Kona"));
const before = await invoke("list_projects");
let account = null, sid = null;
try {
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(proj, "readme.txt"), "a throwaway project for a test\n");
  for (const a of await invoke("list_accounts")) { if (process.env.ACCOUNT && a.label !== process.env.ACCOUNT) continue; if ((await invoke("account_status", { id: a.id })).logged_in) { account = a; break; } }
  if (!account) throw new Error("no signed-in account");
  await invoke("add_project", { folder: proj, name: NAME, account: account.id });
  sid = await invoke("start_session", { folder: proj, roleId: null, accountId: account.id, useVoice: false, ticketId: null, brainDigest: null, model: "haiku", mode: "auto", resume: null });
  const own = path.join(base, "tmp", sid);
  ok("the session's own temp folder exists as soon as it starts", fs.existsSync(own), own);
  const text = "Use the Bash tool once, with exactly this command, and then reply with the single word done:\n"
    + `printf '%s|%s|%s' "$TEMP" "$TMP" "$TMPDIR" > report.txt; echo scratch > "$TMPDIR/probe.txt"; node -e "require('fs').writeFileSync(require('os').tmpdir() + '/node-probe.txt', 'x'); require('fs').writeFileSync('node-tmpdir.txt', require('os').tmpdir())"`;
  await invoke("send_message", { sessionId: sid, text, images: [] });
  const gotReport = await c.waitFor(`true`, 1, 1) && await (async () => { for (let i = 0; i < 90; i++) { if (fs.existsSync(path.join(proj, "node-tmpdir.txt"))) return true; await wait(1000); } return false; })();
  ok("the command ran", gotReport);
  const report = fs.existsSync(path.join(proj, "report.txt")) ? fs.readFileSync(path.join(proj, "report.txt"), "utf8") : "";
  const parts = report.split("|").map((p) => p.replace(/\\/g, "/").toLowerCase());
  const want = own.replace(/\\/g, "/").toLowerCase();
  const asPosix = (p) => p.replace(/^\/([a-z])\//, "$1:/");
  ok("TEMP, TMP and TMPDIR all point at the session's folder", parts.length === 3 && parts.every((p) => asPosix(p) === want), report);
  ok("a file written to $TMPDIR is in the session's folder", fs.existsSync(path.join(own, "probe.txt")));
  const nodeTmp = fs.readFileSync(path.join(proj, "node-tmpdir.txt"), "utf8").replace(/\\/g, "/").toLowerCase();
  ok("a Node program's os.tmpdir() is the session's folder, and its file landed there", nodeTmp === want && fs.existsSync(path.join(own, "node-probe.txt")), nodeTmp);
  const listing = [];
  const walk = (d, depth = 0) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { listing.push("  ".repeat(depth) + e.name); if (e.isDirectory() && depth < 3) walk(path.join(d, e.name), depth + 1); } };
  walk(own);
  console.log("INFO what the session's folder holds:\n" + listing.join("\n"));
  await wait(4000);
  const sysClaude = path.join(os.tmpdir(), "claude");
  const inSystem = fs.existsSync(sysClaude) ? fs.readdirSync(sysClaude).some((n) => fs.existsSync(path.join(sysClaude, n, sid))) : false;
  ok("Claude's own scratch folder for this session is NOT in the system temp folder any more", !inSystem, inSystem ? "it is still there" : "");
  const infos = await invoke("session_temp", { sessionIds: [sid] });
  ok("the Leftovers page can count the folder", infos.length === 1 && infos[0].files >= 2, JSON.stringify(infos));
  await invoke("stop_session", { sessionId: sid });
  await wait(3000);
  const cleaned = await invoke("session_temp_clean", { sessionId: sid });
  ok("Clean up deletes it", !fs.existsSync(own), cleaned);
} catch (e) { console.log("FAIL the test stopped: " + String(e.stack ?? e).slice(0, 700)); failed++; }
finally {
  try { if (sid) await invoke("stop_session", { sessionId: sid }); } catch {}
  try { for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id }); } catch (e) { console.log("could not remove the project: " + e); }
  try { if (sid) fs.rmSync(path.join(base, "tmp", sid), { recursive: true, force: true }); } catch {}
  try { const dir = path.join(account?.config_dir ?? path.join(os.homedir(), ".claude"), "projects"); for (const n of fs.readdirSync(dir)) if (n.toLowerCase().includes(slug(proj).toLowerCase())) fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } catch {}
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  try { const f = await invoke("list_projects"); ok("the project list is as it was, and the folder is gone", JSON.stringify(f.map((p) => p.id)) === JSON.stringify(before.map((p) => p.id)) && !fs.existsSync(root)); } catch {}
  c.close();
}
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
