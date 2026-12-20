// The "New" mark of skills that come with Kona, and where an added skill goes, looked at in the REAL window, only in the throwaway project of tests/flow-demo.mjs. It takes ONE skill out of that project
// and out of two people's lists to set the scene, then checks: the count on the Skills tab (for a skill the project lacks, and for a skill that is in the project but missing from a person's own starting
// tree), the New tag, Mark all as seen, a skill going under the branch where Kona's starting tree puts it, and the picker when it has no place. It calls no model.
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223   then start the dev window   then   node tests/newskills-check.mjs
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
let failed = 0;
const ok = (name, v, detail = "") => { console.log((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).slice(0, 220) + "]" : "")); if (!v) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const inv = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const sheet = `document.querySelector('section[data-sheet]')`;
const clickIn = (scope, text) => c.ev(`(() => { const b = [...${scope}.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled); if (!b) return false; b.click(); return true; })()`);
const clickStarts = (scope, text) => c.ev(`(() => { const b = [...${scope}.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(text)}) && !x.disabled); if (!b) return false; b.click(); return true; })()`);
const tabs = () => c.ev(`JSON.stringify([...${sheet}.querySelectorAll('[role=tab]')].map((b) => b.textContent.trim()))`).then(JSON.parse);
const SKILL = "accessibility-check";
const NAME = "Flow demo (throwaway)";
const project = (await inv("list_projects")).find((p) => p.name === NAME);
if (!project) { console.log("SKIP the demo project is not there: run node tests/flow-demo.mjs first"); c.close(); process.exit(0); }
const setSeen = (names) => c.ev(`(() => { localStorage.setItem("kona.skills.seen", ${JSON.stringify(JSON.stringify(names))}); window.dispatchEvent(new Event("kona-skills-seen")); return true; })()`);
const kitOf = async (role) => (await inv("role_kits", { folder: project.folder }))[role];
const without = (kit) => ({ ...kit, skills: kit.skills.filter((s) => s !== SKILL), branches: (kit.branches ?? []).map((b) => ({ ...b, skills: b.skills.filter((s) => s !== SKILL) })) });
const branchOfSkill = (kit) => (kit?.branches ?? []).find((b) => b.skills.includes(SKILL))?.name ?? null;
const toWelcome = async () => {
  await c.ev(`(() => { document.querySelectorAll('section button[aria-label^="Close"]').forEach((b) => b.click()); return true; })()`);
  await wait(400);
  await c.ev(`(() => { const b = [...document.querySelectorAll('header button')].find((x) => x.textContent.trim() === 'Kona'); if (b) b.click(); return true; })()`);
  await wait(800);
};
const enter = async () => {
  await c.ev(`(() => { const card = [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Open').find((b) => { let e = b; for (let i = 0; i < 6 && e; i++, e = e.parentElement) if (e.textContent.includes(${JSON.stringify(NAME)}) && [...e.querySelectorAll('button')].filter((x) => x.textContent.trim() === 'Open').length === 1) return true; return false; }); card?.click(); return true; })()`);
  return c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 15000, 200);
};
const openPerson = (name) => c.ev(`(async () => { const el = document.querySelector('[aria-label=' + JSON.stringify('Open ' + ${JSON.stringify(name)}) + ']'); if (!el) return false; el.click(); await new Promise((r) => setTimeout(r, 700)); return !!document.querySelector('section[data-sheet]'); })()`);
const closeSheet = async () => { await c.ev(`(() => { const b = document.querySelector('section[data-sheet] header button[aria-label^="Close"]'); b?.click(); return true; })()`); await c.waitFor(`!document.querySelector('section[data-sheet]')`, 3000, 100); };
const column = (title) => c.ev(`(() => { const g = document.querySelector('section[aria-label=' + JSON.stringify(${JSON.stringify(title)}) + ']'); return g ? g.innerText : null; })()`);

try {
  await toWelcome();

  // A. a skill the PROJECT lacks: counted, tagged, cleared, and placed. Kiki's starting tree has no place for it, so she is asked.
  try { await inv("delete_skill", { folder: project.folder, name: SKILL }); } catch { /* it is not there already */ }
  await setSeen(["some-other-skill"]);
  ok("the project is entered", await enter());
  ok("Kiki opens", await openPerson("Kiki, Product"));
  await wait(1500);
  ok("the Skills tab says one is new", (await tabs()).includes("Skills · 1 new"), JSON.stringify(await tabs()));
  await clickStarts(sheet, "Skills");
  await wait(1200);
  const list = await column("Come with Kona");
  ok("Come with Kona is the first list on the right, with the skill and a New tag", !!list && list.includes(SKILL) && /\nNew\b/.test(list), (list ?? "no list").split("\n").slice(0, 5).join(" | "));
  const firstList = await c.ev(`[...document.querySelectorAll('aside[aria-label="Add a skill"] section')].map((s) => s.getAttribute('aria-label'))[0]`);
  ok("it is at the top of the column", firstList === "Come with Kona", firstList);
  ok("Mark all as seen clears the tag and the count", await clickIn(sheet, "Mark all as seen") && await (async () => { await wait(500); return !/\nNew\b/.test((await column("Come with Kona")) ?? "") && (await tabs()).includes("Skills"); })());
  await setSeen(["some-other-skill"]);
  await wait(500);
  ok("Add for Kiki is pressed", await c.ev(`(() => { const g = document.querySelector('section[aria-label="Come with Kona"]'); const b = [...g.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith('Add for')); if (!b) return false; b.click(); return true; })()`));
  ok("Kona's tree has no place for it for Kiki, so she is asked which branch", await c.waitFor(`!!document.querySelector('[role=dialog][aria-label^="Which branch for"]')`, 6000, 200));
  ok("the dialog is confirmed with the first branch", await clickIn(`document.querySelector('[role=dialog]')`, "Put it there"));
  await wait(1500);
  const kiki = await kitOf("product");
  ok("the skill is on Kiki's list and under her first branch", kiki.skills.includes(SKILL) && branchOfSkill(kiki) === kiki.branches[0].name, `${kiki.branches[0].name} -> ${branchOfSkill(kiki)}`);
  ok("the tab count is gone", (await tabs()).includes("Skills"));
  // No branch: take it away and give it again, and answer No branch
  await inv("save_role_kit", { folder: project.folder, roleId: "product", kit: without(await kitOf("product")) });
  await toWelcome();
  await enter();
  await openPerson("Kiki, Product");
  await wait(800);
  await clickStarts(sheet, "Skills");
  await wait(1200);
  const giveRow = (who) => c.ev(`(() => { const g = document.querySelector('section[aria-label^="In "]'); const row = g && [...g.querySelectorAll('div')].find((d) => d.innerText.startsWith(${JSON.stringify(SKILL)}) && d.querySelector('button')); const b = row?.querySelector('button'); if (!b || !b.textContent.includes(${JSON.stringify(who)})) return false; b.click(); return true; })()`);
  ok("Give to Kiki is pressed on the row of the skill (it is in the project now)", await giveRow("Kiki"));
  await c.waitFor(`!!document.querySelector('[role=dialog][aria-label^="Which branch for"]')`, 6000, 200);
  ok("No branch leaves it straight under the job", await clickIn(`document.querySelector('[role=dialog]')`, "No branch") && await (async () => { await wait(1200); const k = await kitOf("product"); return k.skills.includes(SKILL) && branchOfSkill(k) === null; })());
  await closeSheet();

  // B. a skill that is IN the project but missing from a person's own starting tree: counted for that person, and "Give to" puts it under the branch Kona's tree names
  await inv("save_role_kit", { folder: project.folder, roleId: "design", kit: without(await kitOf("design")) });
  await setSeen(["some-other-skill"]);
  await toWelcome();
  ok("the project is entered again", await enter());
  ok("Nokka opens", await openPerson("Nokka, Design"));
  await wait(2500);
  ok("her Skills tab says one is new (the banner is about it)", (await tabs()).includes("Skills · 1 new"), JSON.stringify(await tabs()));
  ok("Kiki's tab does not (it is not in her tree)", await (async () => { await closeSheet(); await openPerson("Kiki, Product"); await wait(800); const t = await tabs(); await closeSheet(); return t.includes("Skills"); })());
  await openPerson("Nokka, Design");
  await clickStarts(sheet, "Skills");
  await wait(1200);
  ok("the banner of the starting tree is there", await c.ev(`!!${sheet}.querySelector('[aria-label="Kona\\'s starting tree"]')`));
  ok("the skill is in the list of the project's skills, tagged New", await c.ev(`(() => { const g = document.querySelector('section[aria-label^="In "]'); return !!g && g.innerText.includes(${JSON.stringify(SKILL)}) && /\\nNew\\b/.test(g.innerText); })()`));
  ok("Give to Nokka is pressed on the row of the skill", await giveRow("Nokka"));
  await wait(1800);
  const nokka = await kitOf("design");
  ok("it went under 'Judging a screen', the branch Kona's tree names, and no picker was asked", branchOfSkill(nokka) === "Judging a screen" && !(await c.ev(`!!document.querySelector('[role=dialog][aria-label^="Which branch for"]')`)), String(branchOfSkill(nokka)));
  ok("her tab count is gone", (await tabs()).includes("Skills"));
} finally {
  await c.ev(`(() => { localStorage.removeItem("kona.skills.seen"); return true; })()`);
  await toWelcome();
  c.close();
}
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
