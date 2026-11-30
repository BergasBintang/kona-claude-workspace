// A test of the diagrams in notes in the REAL window (the ```mermaid block: lib/brain/graph.ts and components/brain/GraphView.tsx), driven over the DevTools port.
//   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223 npx tauri dev     then     node tests/diagram-ui.mjs          (add `remove` to delete the throwaway project)
// It makes ONE throwaway project with one note of made-up diagrams (flowcharts with groups, a big one, a state and a sequence diagram), looks at zoom, the states of a box
// (rest, hover, focus, open) and the frames, and removes the project and its folder at the end. It starts no session and calls no model. SHOT_DIR keeps screenshots.
import fs from "node:fs";
import path from "node:path";
import { attach } from "./cdp.mjs";

const NAME = "Diagram demo (throwaway)";
const folder = path.join(process.env.MOCK_TEST_ROOT || "D:\\temp", "kona-diagram-demo");
const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (name, v, detail = "") => { console.log((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + detail + "]" : "")); if (!v) failed++; };
const shot = async (name) => { if (process.env.SHOT_DIR) { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await c.shot(path.join(process.env.SHOT_DIR, name + ".png")); } };
const mouse = (type, x, y) => c.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
const move = async (x, y) => { await mouse("mouseMoved", x, y); await wait(150); };
const click = async (x, y) => { await mouse("mouseMoved", x, y); await mouse("mousePressed", x, y); await mouse("mouseReleased", x, y); await wait(200); };
const key = async (k, code, vk) => { await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk }); await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk }); await wait(250); };

const remove = async () => {
  for (const p of await invoke("list_projects")) if (p.name === NAME) await invoke("remove_project", { id: p.id });
  fs.rmSync(folder, { recursive: true, force: true });
  console.log("removed the throwaway project; the folder is gone:", !fs.existsSync(folder));
};
if (process.argv[2] === "remove") { await remove(); c.close(); process.exit(0); }

// ---- the note ----
const big = ["flowchart TD", ...Array.from({ length: 36 }, (_, i) => [`S${i}[Step ${i}] --> M${i}{Check ${i}?}`, `M${i} -->|yes| E${i}([Done ${i}])`, `M${i} -->|no| S${(i + 1) % 36}`, `E${i} --> F${i}(Wrap ${i})`].join("\n"))].join("\n");
const note = `---
title: Diagram demo
kind: note
---

# Diagram demo

## A small flowchart

\`\`\`mermaid
flowchart LR
  A[Owner asks] --> B{Clear enough?}
  B -->|yes| C([Start the work])
  B -->|no| D(Ask again)
  D -.-> A
  C ==> E((Done))
\`\`\`

## Groups

\`\`\`mermaid
flowchart TD
  Start([Order comes in]) --> Check{In stock?}
  subgraph shop [The shop]
    Pack[Pack the box]
    subgraph pick [Picking]
      Label[Print the label]
    end
    Pack --> Label
  end
  subgraph supplier [The supplier]
    Order[Order more]
    Order --> Wait[Wait for the truck]
  end
  Check -->|yes| Pack
  Check -->|no| Order
  Label --> Send[Hand to the courier]
  Wait --> Pack
  Send --> Finish((Delivered))
\`\`\`

## Groups, left to right

\`\`\`mermaid
flowchart LR
  In[Request] --> A1
  subgraph one [First team]
    A1[Design] --> A2[Review]
  end
  subgraph two [Second team]
    B1[Build] --> B2[Test]
  end
  In --> B1
  A2 --> Out[Release]
  B2 --> Out
\`\`\`

## A big one

\`\`\`mermaid
${big}
\`\`\`

## A state diagram

\`\`\`mermaid
stateDiagram-v2
  [*] --> Backlog
  Backlog --> Ready: planned
  Ready --> InProgress: started
  InProgress --> Review: handoff written
  Review --> Done: owner agrees
  Done --> [*]
\`\`\`

## A sequence diagram

\`\`\`mermaid
sequenceDiagram
  Owner->>Kona: Start the ticket
  Kona->>Worker: Prompt with the handoff
  Worker-->>Kona: Review
\`\`\`

## A class diagram

\`\`\`mermaid
classDiagram
  class Animal {
    <<abstract>>
    +String name
    +int age
    +eat() void
  }
  class Dog {
    +bark() void
  }
  Animal <|-- Dog
  Animal <|-- Cat
  Dog "1" *-- "4" Leg : has
  Owner o-- Dog
  Dog --> Food : eats
  Dog ..> Vet : visits
\`\`\`

## An entity diagram

\`\`\`mermaid
erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ LINE_ITEM : contains
  PRODUCT ||--o{ LINE_ITEM : "is in"
  CUSTOMER {
    string name PK
    string email UK
    int age
  }
  ORDER {
    int id PK
    date placed
    int customer_id FK
  }
\`\`\`

## A mind map

\`\`\`mermaid
mindmap
  root((Kona))
    Office
      Cats
      Desks
    Board
      Kanban
      Flow
    Brain
      Notes
      Journey
      Diagrams
\`\`\`

## A Gantt chart

\`\`\`mermaid
gantt
  title The launch
  dateFormat YYYY-MM-DD
  section Build
  Design :done, d1, 2026-03-01, 10d
  Code :active, c1, after d1, 3w
  Test :crit, t1, after c1, 7d
  section Ship
  Review :r1, after t1, 5d
  Go live :milestone, m1, after r1, 0d
\`\`\`

## A pie chart

\`\`\`mermaid
pie showData title Where the time goes
  "Build" : 40
  "Review" : 25
  "Wait" : 10
\`\`\`
`;
fs.mkdirSync(path.join(folder, ".kona", "brain"), { recursive: true });
fs.writeFileSync(path.join(folder, ".kona", "brain", "diagram-demo.md"), note);

const projects = await invoke("list_projects");
const account = projects.find((p) => p.account)?.account ?? null;
if (!projects.some((p) => p.name === NAME)) await invoke("add_project", { folder, name: NAME, account });
await c.send("Page.reload");
await wait(2500);
ok("the demo project opens", await c.ev(`(() => { const h = [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && e.textContent.trim() === ${JSON.stringify(NAME)}); let n = h[0]; while (n && ![...n.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Open')) n = n.parentElement; const b = n && [...n.querySelectorAll('button')].filter((x) => x.textContent.trim() === 'Open'); if (!b || b.length !== 1) return false; b[0].click(); return true; })()`));
ok("the office is drawn", await c.waitFor(`document.querySelectorAll('[aria-label^="Open "]').length >= 10`, 20000, 200));
await c.ev(`window.__errs = []; addEventListener("error", (e) => window.__errs.push(String(e.message))); addEventListener("unhandledrejection", (e) => window.__errs.push("rejection " + String(e.reason))); true`);
await c.ev(`document.querySelector('[aria-label="Open Brain"]').click(); true`);
await c.waitFor(`document.querySelector('section[data-sheet]')?.getAttribute('aria-label') === 'Brain'`, 6000, 100);
await c.ev(`[...document.querySelectorAll('section[data-sheet] [role="tab"]')].find((b) => b.textContent.trim() === 'Notes').click(); true`);
await wait(900);
await c.ev(`(() => { const e = [...document.querySelectorAll('section[data-sheet] button, section[data-sheet] li, section[data-sheet] a')].find((x) => /Diagram demo/.test(x.textContent) && x.textContent.length < 120); e && e.click(); return !!e; })()`);
ok("the note draws its eleven diagrams", await c.waitFor(`document.querySelectorAll('figure').length >= 11 && document.querySelectorAll('figure svg[role=img]').length >= 10`, 20000, 200), String(await c.ev(`document.querySelectorAll('figure svg[role=img]').length`)));

const fig = (n) => `document.querySelectorAll('figure')[${n}]`;
const scrollTo = (n) => c.ev(`${fig(n)}.scrollIntoView({ block: 'start' }); true`);
const box = (sel) => c.ev(`(() => { const e = ${sel}; if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`);
const centre = async (sel) => { const r = await box(sel); return r ? [r[0] + r[2] / 2, r[1] + r[3] / 2] : null; };

// ---- frames ----
await scrollTo(1); await wait(400);
ok("the groups draw frames with their titles", await c.ev(`(() => { const f = ${fig(1)}; const t = [...f.querySelectorAll('[data-frame] text')].map((x) => x.textContent); return t.includes('The shop') && t.includes('Picking') && t.includes('The supplier'); })()`));
// no box that is not in a group sits inside a frame it does not belong to
const stray = await c.ev(`(() => { const f = ${fig(1)}; const frames = Object.fromEntries([...f.querySelectorAll('[data-frame]')].map((g) => [g.dataset.frame, g.querySelector('rect').getBoundingClientRect()])); const inside = (r, b) => b.left >= r.left && b.right <= r.right && b.top >= r.top && b.bottom <= r.bottom; const bad = []; for (const n of f.querySelectorAll('[data-node]')) { const b = n.getBoundingClientRect(); const lab = n.getAttribute('aria-label'); const want = { 'Pack the box': ['shop'], 'Print the label': ['shop', 'pick'], 'Order more': ['supplier'], 'Wait for the truck': ['supplier'] }[lab] ?? []; for (const [id, r] of Object.entries(frames)) { const i = inside(r, b); if (i !== want.includes(id)) bad.push(lab + ' / ' + id + ' / ' + i); } } return bad.join('; '); })()`);
ok("every group holds exactly its own boxes", stray === "", stray);
await c.ev(`(() => { const b = ${fig(1)}.querySelector('[aria-label="Fit all of the picture in the window"]'); if (b && !b.disabled) b.click(); return true; })()`); await wait(300); await shot("1-groups");
await scrollTo(2); await wait(300);
const stray2 = await c.ev(`(() => { const f = ${fig(2)}; const frames = Object.fromEntries([...f.querySelectorAll('[data-frame]')].map((g) => [g.dataset.frame, g.querySelector('rect').getBoundingClientRect()])); const inside = (r, b) => b.left >= r.left && b.right <= r.right && b.top >= r.top && b.bottom <= r.bottom; const bad = []; for (const n of f.querySelectorAll('[data-node]')) { const b = n.getBoundingClientRect(); const lab = n.getAttribute('aria-label'); const want = { Design: ['one'], Review: ['one'], Build: ['two'], Test: ['two'] }[lab] ?? []; for (const [id, r] of Object.entries(frames)) { const i = inside(r, b); if (i !== want.includes(id)) bad.push(lab + ' / ' + id + ' / ' + i); } } return bad.join('; '); })()`);
ok("left to right, every group holds exactly its own boxes", stray2 === "", stray2);
await shot("2-groups-lr");

// ---- the states of a box ----
await scrollTo(0); await move(5, 5); await wait(300);
const stateOf = (label) => c.ev(`${fig(0)}.querySelector('[data-node][aria-label=${JSON.stringify(label)}]')?.dataset.state`);
const spot = (label) => centre(`${fig(0)}.querySelector('[data-node][aria-label=${JSON.stringify(label)}]')`);
ok("a box at rest says rest", (await stateOf("Clear enough?")) === "rest");
let [x, y] = await spot("Clear enough?");
await move(x, y);
ok("pointing at a box says hover", (await stateOf("Clear enough?")) === "hover");
const ways = await c.ev(`[...${fig(0)}.querySelectorAll('path[data-way]')].map((p) => p.dataset.way).sort().join(',')`);
ok("its arrows light up: one comes in, two go out", ways === "in,out,out", ways);
await shot("3-hover");
await click(x, y);
ok("a click holds it: focus", (await stateOf("Clear enough?")) === "focus");
await move(5, 5);
ok("moving away keeps the focus", (await stateOf("Clear enough?")) === "focus");
ok("a box that is not joined to it nearly vanishes", await c.ev(`(() => { const g = ${fig(0)}.querySelector('[data-node][aria-label="Done"]'); return g && Number(g.getAttribute('opacity')) < 0.2; })()`));
await shot("4-focus");
[x, y] = await spot("Clear enough?");
await click(x, y);
ok("a second click opens its details", (await stateOf("Clear enough?")) === "open" && await c.ev(`!!document.querySelector('[role=dialog]')`));
ok("the details name what leads in and out", await c.ev(`(() => { const d = document.querySelector('[role=dialog]'); return /Owner asks/.test(d.innerText) && /Start the work/.test(d.innerText) && /Ask again/.test(d.innerText); })()`));
await shot("5-open");
await key("Escape", "Escape", 27);
ok("Esc closes the details and keeps the focus", !(await c.ev(`!!document.querySelector('[role=dialog]')`)) && (await stateOf("Clear enough?")) === "focus");
await key("Escape", "Escape", 27);
ok("a second Esc lets go", (await stateOf("Clear enough?")) === "rest");
ok("the Brain is still open after Esc", await c.ev(`document.querySelector('section[data-sheet]')?.getAttribute('aria-label') === 'Brain'`));

// ---- zoom ----
await scrollTo(3); await wait(400);
const wOf = () => c.ev(`Number(${fig(3)}.querySelector('svg[role=img]').getAttribute('width'))`);
const btn = (label) => c.ev(`${fig(3)}.querySelector('[aria-label=${JSON.stringify(label)}]')`).then(() => c.ev(`(() => { const b = ${fig(3)}.querySelector('[aria-label=${JSON.stringify(label)}]'); if (!b || b.disabled) return false; b.click(); return true; })()`));
const w0 = await wOf();
await btn("Zoom in"); await wait(200);
const w1 = await wOf();
ok("zoom in makes the picture bigger", w1 > w0, `${Math.round(w0)} to ${Math.round(w1)}`);
await btn("Zoom out"); await btn("Zoom out"); await wait(200);
const w2 = await wOf();
ok("zoom out makes it smaller", w2 < w0, `${Math.round(w2)}`);
await btn("Fit all of the picture in the window"); await wait(250);
const fitted = await c.ev(`(() => { const f = ${fig(3)}; const s = f.querySelector('svg[role=img]'); const box = s.parentElement; return s.getBoundingClientRect().width <= box.clientWidth + 1 && s.getBoundingClientRect().height <= box.clientHeight + 1; })()`);
const dims = await c.ev(`(() => { const s = ${fig(3)}.querySelector('svg[role=img]'); const b = s.parentElement; const r = s.getBoundingClientRect(); return JSON.stringify({ svg: [Math.round(r.width), Math.round(r.height)], box: [b.clientWidth, b.clientHeight], inner: innerHeight }); })()`);
ok("centre fits the whole big diagram in its box", fitted, dims);
await shot("6-big-fit");
ok("the big diagram has all its boxes", (await c.ev(`${fig(3)}.querySelectorAll('[data-node]').length`)) >= 140, String(await c.ev(`${fig(3)}.querySelectorAll('[data-node]').length`)));
ok("a sequence diagram has the zoom icons too", await c.ev(`!!${fig(5)}.querySelector('[aria-label="Zoom in"]')`));
ok("the state diagram has boxes to point at", (await c.ev(`${fig(4)}.querySelectorAll('[data-node]').length`)) >= 5);
// ---- the other kinds ----
const fitFig = async (n) => { await c.ev(`(() => { const b = ${fig(n)}.querySelector('[aria-label="Fit all of the picture in the window"]'); if (b && !b.disabled) b.click(); return true; })()`); await wait(250); };
await scrollTo(6); await move(5, 5); await fitFig(6);
ok("the class diagram has its seven classes", (await c.ev(`${fig(6)}.querySelectorAll('[data-node]').length`)) === 7, String(await c.ev(`${fig(6)}.querySelectorAll('[data-node]').length`)));
ok("a class shows its note and its rows", await c.ev(`(() => { const t = ${fig(6)}.innerText + [...${fig(6)}.querySelectorAll('text')].map((x) => x.textContent).join(' '); return t.includes('<<abstract>>') && t.includes('+bark() void') && t.includes('+String name'); })()`));
ok("the ends of the arrows have their own marks", await c.ev(`(() => { const p = [...${fig(6)}.querySelectorAll('path[marker-start], path[marker-end]')]; const used = new Set(p.flatMap((x) => [x.getAttribute('marker-start'), x.getAttribute('marker-end')]).filter(Boolean).map((u) => /e-([a-zA-Z]+)-/.exec(u)?.[1])); return ['triangle', 'diamond', 'diamondOpen', 'arrow'].every((k) => used.has(k)); })()`));
ok("the counts at the two ends are written", await c.ev(`(() => { const t = [...${fig(6)}.querySelectorAll('text')].map((x) => x.textContent); return t.includes('1') && t.includes('4'); })()`));
const animal = await centre(`${fig(6)}.querySelector('[data-node][aria-label="Animal"]')`);
await move(animal[0], animal[1]);
ok("pointing at a class lights up its arrows", (await c.ev(`${fig(6)}.querySelectorAll('path[data-way]').length`)) === 2);
await move(5, 5);
await shot("7-class");
await scrollTo(7); await fitFig(7);
ok("the entity diagram has its four entities with their keys", (await c.ev(`${fig(7)}.querySelectorAll('[data-node]').length`)) === 4 && await c.ev(`${fig(7)}.innerHTML.includes('string name  PK') || [...${fig(7)}.querySelectorAll('text')].some((x) => /string name\\s+PK/.test(x.textContent))`));
ok("the relationships have crow's feet", await c.ev(`/e-(many|zeroMany)-/.test(${fig(7)}.innerHTML)`));
await shot("8-er");
await scrollTo(8); await fitFig(8);
ok("the mind map has every node", await c.ev(`(() => { const t = ${fig(8)}.innerText + [...${fig(8)}.querySelectorAll('text')].map((x) => x.textContent).join(' '); return ['Kona', 'Office', 'Cats', 'Kanban', 'Flow', 'Diagrams'].every((w) => t.includes(w)); })()`));
await shot("9-mind");
await scrollTo(9); await fitFig(9);
ok("the Gantt chart has its five tasks and a milestone", (await c.ev(`${fig(9)}.querySelectorAll('[data-task]').length`)) === 5 && await c.ev(`!!${fig(9)}.querySelector('[data-task="m1"] path')`));
ok("the Gantt chart says its states in words", await c.ev(`(() => { const t = [...${fig(9)}.querySelectorAll('text')].map((x) => x.textContent).join(' '); return /Done/.test(t) && /Active/.test(t) && /Planned/.test(t) && /Critical/.test(t); })()`));
await shot("10-gantt");
await scrollTo(10); await wait(400);
ok("the pie is drawn by the chart code, with its slices", await c.ev(`(() => { const f = ${fig(10)}; return !!f.querySelector('svg') && /Build/.test(f.innerText) && /Review/.test(f.innerText); })()`));
await shot("11-pie");

ok("nothing threw",(await c.ev(`window.__errs.length`)) === 0, JSON.stringify(await c.ev(`window.__errs`)));

await remove();
c.close();
console.log(failed === 0 ? "ALL PASSED" : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
