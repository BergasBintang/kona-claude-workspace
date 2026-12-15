// Draws the proposed "select and reply" look on top of the real window (its fonts and colours), takes pictures, and puts the window back. Nothing is saved.
import fs from "node:fs";
import path from "node:path";
import { attach } from "./cdp.mjs";
const c = await attach(Number(process.env.PORT ?? 9223));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const css = `
.m .card2{border:1px solid var(--color-line-subtle);background:var(--color-surface-1)}
.m .note{padding:8px 12px 8px 16px;font-size:15px;line-height:22px;border-top:1px dashed var(--color-line-subtle);min-height:22px}
.m .note.ph{color:var(--color-text-tertiary)}

.m{position:fixed;inset:0;z-index:99999;background:var(--color-surface-1);color:var(--color-text);display:flex;flex-direction:column}
.m .bar{padding:14px 32px;border-bottom:1px solid var(--color-line-subtle);font-weight:700;font-size:18px}
.m .log{flex:1;overflow:hidden;padding:24px 32px;display:flex;flex-direction:column;gap:18px}
.m .who{font-size:13px;color:var(--color-text-tertiary);margin-bottom:4px;font-weight:700}
.m .msg{max-width:760px;font-size:15px;line-height:24px}
.m .me{align-self:flex-end;background:var(--color-surface-2);border:1px solid var(--color-line-subtle);padding:10px 14px;max-width:620px}
.m .sel{background:rgba(31,110,100,.28);padding:1px 0}
.m .pop{position:absolute;transform:translateY(-8px);}
.m .btn{font-weight:700;font-size:13px;padding:6px 14px;border:2px solid var(--color-text);background:var(--color-surface-2);box-shadow:3px 3px 0 var(--color-text);cursor:pointer}
.m .btn.pri{background:#1f6e64;color:#fff;border-color:#14443d}
.m .box{margin:0 32px 24px;border:1px solid var(--color-line-strong);background:var(--color-surface-2);padding:14px 18px 12px;display:flex;flex-direction:column;gap:10px}
.m .card{display:flex;gap:12px;align-items:flex-start;border:1px solid var(--color-line-subtle);border-left:4px solid #1f6e64;background:var(--color-surface-1);padding:8px 12px}
.m .card .t{flex:1;font-size:14px;line-height:20px;color:var(--color-text-secondary)}
.m .card .f{font-size:12px;color:var(--color-text-tertiary);font-weight:700;display:block}
.m .quiet{font-size:13px;font-weight:700;color:var(--color-text-secondary);border:1px solid var(--color-line-subtle);padding:2px 10px;background:transparent}
.m .ta{font-size:15px;line-height:24px;min-height:48px;color:var(--color-text)}
.m .ph{color:var(--color-text-tertiary)}
.m .row{display:flex;justify-content:space-between;align-items:center}
.m .cap{position:absolute;left:32px;top:420px;max-width:300px;font-size:13px;line-height:20px;color:var(--color-text-secondary);border:1px dashed var(--color-line-strong);padding:8px 12px;background:var(--color-surface-2)}
`;
const worker = (sel) => `<div class="msg"><div class="who">Kiki, Product</div>I looked at both options. ${sel ? '<span class="sel">We could do A, which is faster to build. But B keeps the old data safe, and nobody has to move anything by hand.</span>' : 'We could do A, which is faster to build. But B keeps the old data safe, and nobody has to move anything by hand.'}<br><br>Which one do you want me to start with? I would suggest B, then A once the data is checked.</div>`;
const card = (who, t) => `<div class="card"><div class="t"><span class="f">${who} said</span>${t}</div><button class="quiet">Remove</button></div>`;
const note = (t) => t ? `<div class="note">${t}</div>` : `<div class="note ph">Your answer to this part…</div>`;
const card2 = (who, t, n) => `<div class="card2"><div class="card" style="border:0;border-left:4px solid #1f6e64"><div class="t"><span class="f">${who} said</span>${t}</div><button class="quiet">Remove</button></div>${note(n)}</div>`;
const card3 = (who, t, n) => `<div class="card2"><div class="card" style="border:0;border-left:4px solid #1f6e64"><div class="t"><span class="f">${who} said</span>${t}</div></div><div class="note" style="border-top:1px solid var(--color-line-subtle)">${n}</div></div>`;
const frames = {
  "quote-1-select.png": `<div class="bar">Kiki, Product</div><div class="log">
    <div class="msg me"><div class="who">You</div>Can you compare the two ways to store the old data?</div>${worker(true)}</div>
    <div style="position:absolute;left:190px;top:236px"><button class="btn">Reply to this</button></div>
    <div class="cap">1. Select any text. The button appears just below where the selection ends.</div>
    <div class="box"><div class="ta ph">Message Kiki. Press Enter to send, or paste a picture.</div><div class="row"><button class="btn" style="box-shadow:none">Add image</button><button class="btn pri" style="opacity:.5">Send</button></div></div>`,
  "quote-2-box.png": `<div class="bar">Kiki, Product</div><div class="log">
    <div class="msg me"><div class="who">You</div>Can you compare the two ways to store the old data?</div>${worker(false)}</div>
    <div class="cap">2. Each part you pick becomes its own card with its own answer line. Nothing is sent yet.</div>
    <div class="box">${card2("Kiki","We could do A, which is faster to build. But B keeps the old data safe, and nobody has to move anything by hand.","Good, but how long would A take?")}${card2("Kiki","I would suggest B, then A once the data is checked.","")}
      <div class="ta ph">Anything else for Kiki? (optional)</div>
      <div class="row"><button class="btn" style="box-shadow:none">Add image</button><button class="btn pri">Send</button></div></div>`,
  "quote-3-sent.png": `<div class="bar">Kiki, Product</div><div class="log">
    <div class="msg me"><div class="who">You</div>Can you compare the two ways to store the old data?</div>${worker(false)}
    <div class="msg me" style="display:flex;flex-direction:column;gap:8px;min-width:560px"><div class="who" style="margin:0">You</div>${card3("Kiki","We could do A, which is faster to build. But B keeps the old data safe, and nobody has to move anything by hand.","Good, but how long would A take?")}${card3("Kiki","I would suggest B, then A once the data is checked.","Yes, start with B. For A, wait until I say so.")}</div></div>
    <div class="cap">3. After Send, the message keeps each part next to your answer to it. Kiki gets "> quote" followed by your answer, one pair after another.</div>
    <div class="box"><div class="ta ph">Message Kiki. Press Enter to send, or paste a picture.</div><div class="row"><button class="btn" style="box-shadow:none">Add image</button><button class="btn pri" style="opacity:.5">Send</button></div></div>`,
};
fs.mkdirSync(process.env.SHOT_DIR, { recursive: true });
try {
  for (const [name, html] of Object.entries(frames)) {
    await c.ev(`(() => { document.getElementById('mock-q')?.remove(); const s = document.createElement('style'); s.id = 'mock-q-s'; s.textContent = ${JSON.stringify(css)}; document.head.appendChild(s); const d = document.createElement('div'); d.id = 'mock-q'; d.className = 'm'; d.innerHTML = ${JSON.stringify(html)}; document.body.appendChild(d); return true; })()`);
    await wait(500);
    await c.shot(path.join(process.env.SHOT_DIR, name));
    console.log("shot", name);
  }
} finally {
  await c.ev(`document.getElementById('mock-q')?.remove(); document.getElementById('mock-q-s')?.remove(); true`);
  c.close();
}
