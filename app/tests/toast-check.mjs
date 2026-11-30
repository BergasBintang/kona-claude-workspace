// The toast of lib/toast.ts looked at in the REAL window, over the DevTools port. It calls no model and adds nothing: it sends toast events, reads what is drawn, and opens and closes one dialog.
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223   then start the dev window   then   node tests/toast-check.mjs
// Run it on the welcome page with nothing open and nothing unsaved. (That a toast is above a dialog is looked at inside a project: tests/toast-dialog.mjs.)
import { attach } from "./cdp.mjs";

const c = await attach(Number(process.env.PORT ?? 9223));
let failed = 0;
const ok = (name, v, detail = "") => { console.log((v ? "PASS " : "FAIL ") + name + (detail !== "" ? "  [" + String(detail).slice(0, 200) + "]" : "")); if (!v) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (text, bad) => c.ev(`window.dispatchEvent(new CustomEvent("kona-toast", { detail: { id: Math.floor(Math.random() * 1e9), text: ${JSON.stringify(text)}, bad: ${bad} } })); true`);
const toasts = () => c.ev(`JSON.stringify([...document.querySelectorAll('[role=alert],[role=status]')].filter((e) => e.querySelector('button[aria-label=Close]')).map((e) => ({ role: e.getAttribute('role'), text: e.textContent.trim() })))`).then(JSON.parse);

try {
  ok("starts with no toast", (await toasts()).length === 0);
  await send("Could not save the ticket. The file is locked.", true);
  await send("Saved.", false);
  await wait(300);
  let t = await toasts();
  ok("a failure and a notice are both shown", t.length === 2 && t.some((x) => x.role === "alert" && /locked/.test(x.text)) && t.some((x) => x.role === "status" && x.text === "Saved."), JSON.stringify(t));
  await send("Could not save the ticket. The file is locked.", true);
  await wait(300);
  ok("the same words are not shown twice", (await toasts()).filter((x) => /locked/.test(x.text)).length === 1);
  for (let i = 0; i < 8; i++) await send("message " + i, true);
  await wait(300);
  ok("no more than four stay", (await toasts()).length === 4);
  const box = JSON.parse(await c.ev(`(() => { const e = [...document.querySelectorAll('[role=alert]')].pop(); const r = e.getBoundingClientRect(); return JSON.stringify({ right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom), w: Math.round(r.width) }); })()`));
  ok("it sits at the bottom right", box.right >= 12 && box.right <= 40 && box.bottom >= 12 && box.bottom <= 40, JSON.stringify(box));
  // the x closes one at once
  const before = (await toasts()).length;
  await c.ev(`document.querySelector('[role=alert] button[aria-label=Close]').click(); true`);
  await wait(200);
  ok("the x closes it at once", (await toasts()).length === before - 1);
  // by itself: a notice after about nine seconds, a failure after about fifteen
  await c.ev(`[...document.querySelectorAll('[role=alert] button[aria-label=Close], [role=status] button[aria-label=Close]')].forEach((b) => b.click()); true`);
  await wait(300);
  await send("A notice.", false);
  await send("A failure.", true);
  await wait(10000);
  t = await toasts();
  ok("after ten seconds the notice has gone and the failure is still there", t.length === 1 && t[0].text === "A failure.", JSON.stringify(t));
  await wait(6500);
  ok("after sixteen seconds the failure has gone too", (await toasts()).length === 0);
} finally {
  c.close();
}
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
