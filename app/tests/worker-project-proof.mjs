// Proof of decision 121 (the Worker page of Settings is per project): no model calls, no plan spent. Two throwaway projects are added to the real Kona config and removed again whatever happens.
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223   then   npx tauri dev   then   node tests/worker-project-proof.mjs
// Do not run it on a window the owner has open: it reloads the page.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
let failed = 0;
const ok = (name, v, detail = "") => { console.log((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).slice(0, 300) + "]" : "")); if (!v) failed++; };
const A = "kona-worker-proof-a", B = "kona-worker-proof-b";
const root = path.join(os.tmpdir(), `kona-worker-proof-${process.pid}`);
const ids = {};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (sel) => c.ev(`document.querySelector(${JSON.stringify(sel)})?.textContent.trim() ?? null`);
const clickText = (re, within = "document") => c.ev(`(() => { const b = [...${within}.querySelectorAll('button')].find((x) => ${re}.test(x.textContent.trim())); if (!b || b.disabled) return false; b.click(); return true; })()`);

const before = await invoke("list_projects");
const account = before.find((p) => p.account)?.account ?? null;
const baseRoles = await invoke("list_roles");
const qaBefore = baseRoles.find((r) => r.id === "qa");
try {
  for (const [key, name] of [["a", A], ["b", B]]) {
    const dir = path.join(root, key); fs.mkdirSync(dir, { recursive: true });
    ids[key] = (await invoke("add_project", { folder: dir, name, account })).project.id;
  }
  const folder = (k) => path.join(root, k);

  // 1. the core: a change is kept for one project and not for the other, and the person's own setting is untouched
  const saved = await invoke("save_worker_override", { folder: folder("a"), roleId: "qa", over: { model: "opus", effort: "high", own_copy: true, persona: "Blunt for A", brief: "Only test the login of A." } });
  ok("project A keeps its change", saved.qa?.model === "opus" && saved.qa?.persona === "Blunt for A", JSON.stringify(saved.qa));
  ok("project B has none", Object.keys(await invoke("worker_overrides", { folder: folder("b") })).length === 0);
  const after = (await invoke("list_roles")).find((r) => r.id === "qa");
  ok("the person's own setting did not change", after.model === qaBefore.model && after.persona === qaBefore.persona && after.brief === qaBefore.brief, `${after.model}`);
  ok("a bad model name is refused", await invoke("save_worker_override", { folder: folder("a"), roleId: "qa", over: { model: "--help" } }).then(() => false, () => true));
  ok("the file sits inside the project", fs.existsSync(path.join(folder("a"), ".kona", "worker-settings.json")) && !fs.existsSync(path.join(folder("b"), ".kona", "worker-settings.json")));

  // 2. the screen: open project A, Settings, Worker
  await c.send("Page.reload"); await wait(2500);
  await c.waitFor(`document.body.innerText.includes(${JSON.stringify(A)})`, 20000);
  const open = (name) => c.ev(`(() => { const t = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent.trim() === ${JSON.stringify(name)}); let n = t; while (n && ![...n.querySelectorAll('button')].some((b) => /^Open/.test(b.textContent.trim()))) n = n.parentElement; const b = n && [...n.querySelectorAll('button')].find((x) => /^Open/.test(x.textContent.trim())); if (!b || b.disabled) return false; b.click(); return true; })()`);
  const toWorker = async () => {
    await c.waitFor(`[...document.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === 'Open Settings')`, 15000);
    await c.ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === 'Open Settings'); b?.click(); })()`);
    await wait(600);
    await c.ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /^Worker$/.test(x.textContent.trim())); b?.click(); })()`);
    return c.waitFor(`!!document.querySelector('[aria-label="Model of Sen, QA"]')`, 10000);
  };
  ok("project A opens", await open(A));
  ok("A: the Worker page shows", await toWorker());
  const modelA = await text('[aria-label="Model of Sen, QA"]');
  ok("A: Sen's model is Opus (the project's change)", /Opus/.test(modelA ?? ""), modelA);
  ok("A: the row says it is changed here", await c.ev(`document.body.innerText.includes('Changed here')`));
  await c.shot(path.join(root, "a-worker.png"));

  // 3. the dialog: the text for A, then Save for A
  ok("A: Edit tone and job opens", await c.ev(`(() => { const row = [...document.querySelectorAll('tr')].find((r) => r.innerText.includes('Sen, QA')); const b = row && [...row.querySelectorAll('button')].find((x) => /Edit tone and job/.test(x.textContent)); b?.click(); return !!b; })()`));
  await wait(600);
  const tone = await c.ev(`document.querySelector('[role=dialog] textarea')?.value ?? null`);
  ok("the dialog shows A's tone", tone === "Blunt for A", tone);
  ok("the dialog names the project and has the three actions", await c.ev(`(() => { const t = document.querySelector('[role=dialog]')?.innerText ?? ''; return t.includes(${JSON.stringify(A)}) && t.includes('Save for every project') && t.includes('Put back'); })()`));
  await c.ev(`(() => { const b = [...document.querySelectorAll('[role=dialog] button')].find((x) => /^Close$/.test(x.textContent.trim())); b?.click(); })()`);

  // 4. the other project: back to the welcome page, open B, same row shows the person's own setting
  await c.ev(`document.querySelector('button[aria-label="Close (Esc)"]')?.click()`); await wait(600); // the Settings sheet first: the way home is off while a sheet is open
  await c.ev(`document.querySelector('header button[aria-label^="Kona, back to the welcome page"]')?.click()`); await wait(800);
  ok("project B opens", await open(B));
  ok("B: the Worker page shows", await toWorker());
  const modelB = await text('[aria-label="Model of Sen, QA"]');
  ok("B: Sen's model is their own setting, not Opus", new RegExp(qaBefore.model, "i").test(modelB ?? "") && !/Opus/.test(modelB ?? "") || qaBefore.model === "opus", `${modelB} (own: ${qaBefore.model})`);
  ok("B: nothing is marked changed", await c.ev(`!document.body.innerText.includes('Changed here')`));
  await c.shot(path.join(root, "b-worker.png"));

  // 5. Put back in A clears the change
  const cleared = await invoke("save_worker_override", { folder: folder("a"), roleId: "qa", over: {} });
  ok("an empty change puts the person back", !("qa" in cleared));
} catch (e) {
  ok("the proof ran to the end", false, e);
} finally {
  for (const p of await invoke("list_projects").catch(() => [])) if (p.name === A || p.name === B) await invoke("remove_project", { id: p.id }).catch(() => {});
  console.log("screenshots kept in " + root);
  c.close();
}
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
