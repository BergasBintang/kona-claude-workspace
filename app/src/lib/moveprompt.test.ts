import test from "node:test";
import assert from "node:assert/strict";
import { moveLines, movePrompt } from "./moveprompt.ts";

const follow = (extra: Record<string, unknown> = {}) => ({ conversations: 0, cost_rows: 0, git: "none", git_note: "", worktrees: 0, tickets_fixed: 0, claude: "none", claude_note: "", mentions: [], mentions_total: 0, scan_cut: false, ...extra }) as never;

test("a clean move says where the folder is and that nothing names the old place", () => {
  const l = moveLines({ moved: true, new: "E:\\work\\app", follow: follow() });
  assert.equal(l.length, 2);
  assert.ok(l[0].text.includes("E:\\work\\app") && l[0].text.includes("Kona moved all of it"));
  assert.deepEqual(l[1], { text: "No file in the project still has the old path.", state: "done" });
});

test("a folder the owner moved is not said to be moved by Kona", () => {
  assert.ok(moveLines({ moved: false, new: "E:\\x", follow: follow() })[0].text.startsWith("Kona now points at E:\\x"));
});

test("each thing that was done, or still needs someone, has its own line and state", () => {
  const l = moveLines({ moved: true, new: "E:\\x", follow: follow({ conversations: 3, git: "repaired", git_note: "mended", tickets_fixed: 1, claude: "waiting", mentions: [{ file: "a.ps1", count: 2 }], mentions_total: 2 }) });
  assert.ok(l.some((x) => /3 earlier conversations were copied/.test(x.text) && x.state === "done"));
  assert.ok(l.some((x) => x.text === "mended"));
  assert.ok(l.some((x) => /1 ticket had the path/.test(x.text)));
  assert.ok(l.some((x) => /Claude Code is open/.test(x.text) && x.state === "waiting"));
  assert.ok(l.some((x) => /written 2 times in 1 file/.test(x.text) && x.state === "waiting"));
  assert.ok(moveLines({ moved: true, new: "E:\\x", follow: follow({ git: "problem", git_note: "broken" }) }).some((x) => x.text === "broken" && x.state === "left"));
});

test("the prompt names the two folders and the files, and tells the person what to do and how to check", () => {
  const p = movePrompt({ old: "D:\\old\\app", new: "E:\\new\\app", follow: follow({ mentions: [{ file: "start.ps1", count: 2 }, { file: ".mcp.json", count: 1 }], mentions_total: 3 }) });
  assert.ok(p.includes("Old place: D:\\old\\app") && p.includes("New place: E:\\new\\app"));
  assert.ok(p.includes("- start.ps1 (2 times)") && p.includes("- .mcp.json (1 time)"));
  assert.ok(/relative to the project's root/.test(p) && /run the project's own check/.test(p) && /do not move the folder again/.test(p));
});

test("a long list is cut and says how many more", () => {
  const mentions = Array.from({ length: 31 }, (_, i) => ({ file: `f${i}.txt`, count: 1 }));
  const p = movePrompt({ old: "a", new: "b", follow: follow({ mentions }) });
  assert.ok(p.includes("f24.txt") && !p.includes("f25.txt") && p.includes("and 6 more files"));
});

test("with no file found the prompt still asks for a look", () => {
  assert.ok(movePrompt({ old: "a", new: "b", follow: follow() }).includes("found no file with the old path"));
});

test("a copy to another drive says so, and says the old folder is still there", () => {
  const l = moveLines({ moved: true, copied: true, old: "D:\old\app", new: "C:\new\app", follow: follow() });
  assert.ok(l[0].text.includes("C:\new\app") && l[0].text.includes("copied all of it to the other drive") && l[0].text.includes("checked the copy"));
  assert.ok(!l[0].text.includes("Kona moved all of it"));
  assert.deepEqual(l[1], { text: "The old folder at D:\old\app is still there and was not changed. Erase it below when you have looked at the new one.", state: "waiting" });
  assert.ok(l.some((x) => x.text === "No file in the project still has the old path."));
});
