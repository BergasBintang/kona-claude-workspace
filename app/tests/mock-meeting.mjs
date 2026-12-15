// Draws the proposed Meeting page on top of the real window (its fonts and colours), takes one picture per step, and puts the window back. Nothing is saved.
import fs from "node:fs";
import path from "node:path";
import { attach } from "./cdp.mjs";
const c = await attach(Number(process.env.PORT ?? 9223));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const css = `
.mm{position:fixed;inset:0;z-index:99999;background:var(--color-surface-1);color:var(--color-text);display:flex;flex-direction:column;font-size:15px;line-height:24px}
.mm *{box-sizing:border-box}
.mm .top{display:flex;align-items:center;gap:14px;padding:14px 32px;border-bottom:1px solid var(--color-line-subtle)}
.mm .top h1{margin:0;font-size:22px}
.mm .tab{font-weight:700;font-size:13px;padding:6px 14px;border:2px solid var(--color-line-strong);background:var(--color-surface-2)}
.mm .tab.on{background:var(--color-surface-3)}
.mm .body{flex:1;overflow:hidden;padding:24px 32px;display:flex;flex-direction:column;gap:16px}
.mm .chair{display:flex;align-items:center;gap:12px}
.mm .av{width:36px;height:36px;display:flex;align-items:center;justify-content:center;font-weight:700;color:#fff;background:#8a4e2b;border:2px solid var(--color-text);flex:none}
.mm .av.s{width:28px;height:28px;font-size:13px}
.mm .muted{color:var(--color-text-secondary)}
.mm .tert{color:var(--color-text-tertiary);font-size:13px}
.mm .btn{font-weight:700;font-size:13px;padding:8px 16px;border:2px solid var(--color-text);background:var(--color-surface-2);box-shadow:3px 3px 0 var(--color-text)}
.mm .btn.pri{background:#1f6e64;color:#fff;border-color:#14443d;box-shadow:3px 3px 0 #14443d}
.mm .btn.q{box-shadow:none;border-color:var(--color-line-strong)}
.mm .row{display:flex;gap:12px;align-items:center}
.mm .sp{justify-content:space-between}
.mm .box{border:1px solid var(--color-line-strong);background:var(--color-surface-2);padding:14px 18px}
.mm .card{border:1px solid var(--color-line-subtle);background:var(--color-surface-2);padding:12px 16px;display:flex;gap:14px;align-items:flex-start}
.mm .card b{display:block}
.mm .chip{font-size:12px;font-weight:700;border:1px solid var(--color-line-strong);padding:0 8px;line-height:20px}
.mm .bub{display:flex;gap:12px;max-width:820px}
.mm .bub .t{background:var(--color-surface-2);border:1px solid var(--color-line-subtle);padding:10px 14px}
.mm .bub .t .n{font-size:13px;font-weight:700;color:var(--color-text-tertiary)}
.mm .tick{border:1px solid var(--color-line-subtle);border-left:4px solid #1f6e64;background:var(--color-surface-2);padding:14px 18px;display:flex;flex-direction:column;gap:8px}
.mm .stat{display:flex;gap:18px;align-items:center;font-size:13px;color:var(--color-text-secondary);padding:8px 14px;border:1px solid var(--color-line-subtle);background:var(--color-surface-2)}
.mm .cap{position:absolute;right:32px;bottom:130px;max-width:330px;font-size:13px;line-height:20px;color:var(--color-text-secondary);border:1px dashed var(--color-line-strong);padding:8px 12px;background:var(--color-surface-2)}
.mm .step{border:1px solid var(--color-line-subtle);background:var(--color-surface-1);padding:10px 14px;display:flex;gap:12px;align-items:flex-start}
.mm .num{width:26px;height:26px;flex:none;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;border:2px solid var(--color-text);background:var(--color-surface-3)}
.mm .step b{display:block}
.mm .arrow{margin-left:13px;height:14px;border-left:2px solid #1f6e64}
.mm .ph{color:var(--color-text-tertiary)}
`;
const top = (n) => `<div class="top"><h1>Meeting</h1></div>`;
const chairRow = (say) => `<div class="chair"><div class="av">K</div><div><b>Kupa, Secretary</b> <span class="tert">· in the chair</span><div class="muted">${say}</div></div></div>`;
const person = (i, name, role, color) => `<div class="av s" style="background:${color}">${i}</div>`;
const frames = {
  "meeting-1-ask.png": `${top()}<div class="body">
    ${chairRow("Tell me what the meeting should find out. I will say who I would call.")}
    <div class="box" style="min-height:130px"><div>Should we move the old customer data to the new storage now, or wait?</div></div>
    <div class="row sp"><span class="tert">Nobody works until you press Start the meeting.</span><button class="btn pri">Ask Kupa who to call</button></div>
    <div class="cap">1. You write only the question.</div></div>`,
  "meeting-2-list.png": `${top()}<div class="body">
    ${chairRow("For this I would call three people.")}
    <div class="card"><div class="av s" style="background:#4a6f8a">J</div><div style="flex:1"><b>Jiro, Frontend</b><span class="muted">The screens read this data, so he knows what breaks when it moves.</span></div><span class="tert">about $0.12</span><button class="btn q">Remove</button></div>
    <div class="card"><div class="av s" style="background:#6b4a8a">S</div><div style="flex:1"><b>Sen, Backend</b><span class="muted">He owns the storage and any move of the data.</span></div><span class="tert">about $0.15</span><button class="btn q">Remove</button></div>
    <div class="card"><div class="av s" style="background:#2b7a5a">B</div><div style="flex:1"><b>Bejo, Compliance</b><span class="muted">Old customer data has rules for how long it may be kept.</span></div><span class="tert">about $0.10</span><button class="btn q">Remove</button></div>
    <div class="row sp"><button class="btn q">Add someone…</button><span class="tert">Up to 5 people · 3 rounds at most</span></div>
    <div class="row sp"><span class="muted">About <b>$0.45</b> in total (estimated)</span><span class="row"><button class="btn q">Cancel</button><button class="btn pri">Start the meeting</button></span></div>
    <div class="cap">2. Kupa proposes who and why. Nothing starts until you press Start.</div></div>`,
  "meeting-3-running.png": `${top()}<div class="body" style="gap:12px">
    <div class="stat"><b style="color:var(--color-text)">Round 2 of 3: answering each other</b><span>Sen is writing…</span><span style="margin-left:auto">$0.28 so far</span><button class="btn q" style="padding:4px 12px">End the meeting</button></div>
    <div class="bub"><div class="av s">K</div><div class="t"><div class="n">Kupa, Secretary</div>Round 1 is done. Jiro found two screens that read the old table. Sen, can you answer that?</div></div>
    <div class="bub"><div class="av s" style="background:#6b4a8a">S</div><div class="t"><div class="n">Sen, Backend</div>I can keep the old table for 30 days and copy only what the screens need. Moving all of it now is risky, because there is no tested way back.</div></div>
    <div class="bub"><div class="av s" style="background:#2b7a5a">B</div><div class="t"><div class="n">Bejo, Compliance</div>Agree with Sen. Also, the old data holds ID numbers. Copying them everywhere adds more places that must be protected.</div></div>
    <div class="bub"><div class="av s" style="background:#4a6f8a">J</div><div class="t"><div class="n">Jiro, Frontend</div>Then I only need the name and the date. I can read those from the new place.</div></div>
    <div class="box" style="margin-top:auto"><div class="ph">Say something to the meeting, or call on a person…</div><div class="row sp" style="margin-top:10px"><span class="row"><span class="chip">Call on Jiro</span><span class="chip">Sen</span><span class="chip">Bejo</span></span><button class="btn pri">Send</button></div></div>
    <div class="cap" style="bottom:190px">3. Everyone talks in one chat. You can join in, call on someone, or quote a message.</div></div>`,
  "meeting-4-verdict.png": `${top()}<div class="body" style="gap:12px">
    <div class="stat"><b style="color:var(--color-text)">The meeting is finished</b><span>3 rounds · $0.41</span></div>
    <div class="bub"><div class="av s">K</div><div class="t"><div class="n">Kupa, Secretary · the minutes</div><b>Agreed:</b> do not move everything now. Keep the old table 30 days and copy only name and date.<br><b>Open:</b> nobody has tried to restore from a backup yet.</div></div>
    <div class="tick"><span class="tert">A chain of 3 tickets, one after the other</span><b>Move the old data safely</b>
      <div class="step"><span class="num">1</span><div style="flex:1"><b>Test a restore from the backup</b><span class="muted">Sen, Backend · hands to 2: what the backup holds and how long a restore took</span></div></div><div class="arrow"></div>
      <div class="step"><span class="num">2</span><div style="flex:1"><b>Copy name and date to the new storage, keep the old table 30 days</b><span class="muted">Sen, Backend · hands to 3: which fields now come from the new place</span></div></div><div class="arrow"></div>
      <div class="step"><span class="num">3</span><div style="flex:1"><b>Read name and date from the new place</b><span class="muted">Jiro, Frontend · the last step</span></div></div>
      <div class="row sp"><span class="tert">Nothing is made until you press the button. The first ticket starts; the others wait their turn.</span><span class="row"><button class="btn q">Change steps</button><button class="btn q">Not now</button><button class="btn pri">Make the chain</button></span></div></div>
    <div class="cap">4. The result: a chain of tickets (who does what, and what each hands to the next). One button makes all of it.</div></div>`,
  "meeting-5-nothing.png": `${top()}<div class="body" style="gap:12px">
    <div class="stat"><b style="color:var(--color-text)">The meeting is finished</b><span>2 rounds · $0.22</span></div>
    <div class="bub"><div class="av s">K</div><div class="t"><div class="n">Kupa, Secretary · the minutes</div><b>Agreed:</b> the old data is already backed up and nothing reads it any more.</div></div>
    <div class="tick" style="border-left-color:var(--color-line-strong)"><b>Nothing to do</b><span class="muted">All three checked and found nothing that needs work. Nobody had a different view.</span><div class="row sp"><span class="tert">No chain was made.</span><button class="btn q">Close the meeting</button></div></div>
    <div class="cap">5. When there is nothing to do, Kupa says so and why. No ticket.</div></div>`,
};
fs.mkdirSync(process.env.SHOT_DIR, { recursive: true });
try {
  for (const [name, html] of Object.entries(frames)) {
    await c.ev(`(() => { document.getElementById('mock-m')?.remove(); document.getElementById('mock-m-s')?.remove(); const s = document.createElement('style'); s.id = 'mock-m-s'; s.textContent = ${JSON.stringify(css)}; document.head.appendChild(s); const d = document.createElement('div'); d.id = 'mock-m'; d.className = 'mm'; d.innerHTML = ${JSON.stringify(html)}; document.body.appendChild(d); return true; })()`);
    await wait(500);
    await c.shot(path.join(process.env.SHOT_DIR, name));
    console.log("shot", name);
  }
} finally {
  await c.ev(`document.getElementById('mock-m')?.remove(); document.getElementById('mock-m-s')?.remove(); true`);
  c.close();
}
