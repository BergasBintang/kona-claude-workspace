// Makes ONE throwaway project with made-up linked tickets, so the Flow page of the Board can be looked at. It calls no model and spends nothing.
//   node tests/flow-demo.mjs          adds the project "Flow demo (throwaway)" and its tickets
//   node tests/flow-demo.mjs remove   removes the project and deletes its folder
// Needs the dev window started with the debug port (set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223).
import fs from "node:fs";
import path from "node:path";
import { attach } from "./cdp.mjs";

const NAME = "Flow demo (throwaway)";
const folder = path.join(process.env.MOCK_TEST_ROOT || "D:\\temp", "kona-flow-demo");
const c = await attach(Number(process.env.PORT ?? 9223));
const invoke = (cmd, args = {}) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);

try {
  const projects = await invoke("list_projects");
  if (process.argv[2] === "remove") {
    for (const p of projects) if (p.name === NAME) { await invoke("remove_project", { id: p.id }); console.log("removed the project"); }
    fs.rmSync(folder, { recursive: true, force: true });
    console.log("the folder is gone:", !fs.existsSync(folder));
  } else {
    if (projects.some((p) => p.name === NAME)) { console.log("it is there already"); process.exit(0); }
    const account = projects.find((p) => p.account)?.account ?? null;
    fs.mkdirSync(folder, { recursive: true });
    const projectId = (await invoke("add_project", { folder, name: NAME, account })).project.id;
    const mk = (title, extra = {}) => invoke("create_ticket", { projectId, new: { title, description: "A made-up ticket to look at the Flow page.", own_copy: "no", ...extra } });
    // the last tickets first, so each earlier one can point at them
    const launch = await mk("Launch the site", { status: "backlog" });
    const qa = await mk("Check every page on a phone", { status: "backlog", hands_off_to: [launch.id], role: "qa" });
    const button = await mk("Wire the order button to WhatsApp", { status: "ready", hands_off_to: [qa.id], role: "frontend" });
    const prices = await mk("Build the price table", { status: "ready", hands_off_to: [button.id, qa.id], role: "frontend" });
    const copy = await mk("Write the words for every section", { status: "ready", hands_off_to: [prices.id], role: "content" });
    const brand = await mk("Choose the colours and fonts", { status: "ready", hands_off_to: [prices.id, copy.id], role: "design" });
    await mk("Rename the folder (not linked to anything)", { status: "backlog" });
    await mk("Ask the owner about the logo (not linked to anything)", { status: "backlog", role: "product" });
    // move some along, and write one handoff, so the boxes show different states
    await invoke("update_ticket", { projectId, id: brand.id, patch: { handoff: "The colours and fonts are chosen. Gold on cream, serif headings. They are in the brand note and in tokens.css. The price table and the copy both use them.", status: "done" } });
    await invoke("update_ticket", { projectId, id: copy.id, patch: { status: "in-progress" } });
    await invoke("update_ticket", { projectId, id: prices.id, patch: { status: "in-progress" } });
    console.log("added the project", NAME, "with", (await invoke("list_tickets", { projectId })).length, "tickets");
  }
} finally {
  c.close();
}
