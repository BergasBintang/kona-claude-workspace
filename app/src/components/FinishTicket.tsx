// The steps behind "Done" for a ticket that works in its own copy of the repo: merge the copy into the main branch, mark the ticket Done, remove the copy.
// Done is never held back by the removal: a copy that cannot be removed (Windows still holds a file) is left for the Worktrees page, and the ticket card says so.
// A merge that fails stops everything before the ticket is marked, because a Done ticket whose work is not in the main branch would be a lie.
import { useRef, useState } from "react";
import { mergeWorktree, removeWorktree, type TicketView } from "../lib/api";
import { Button } from "./ui";
import { Confirm } from "./Confirm";
import { Steps, type StepRow } from "./Worktrees";
import { toastOk } from "../lib/toast";

/** What the caller does next: "go" marks the ticket Done itself without touching the copy, "done" means the steps did it, "stop" leaves everything as it was */
export type Guard = "go" | "done" | "stop";

const pause = (ms: number) => new Promise((f) => setTimeout(f, ms));

export function FinishTicket({ projectId, ticket, ahead, markDone, onResult }: { projectId: string; ticket: TicketView; ahead: number; markDone: () => Promise<void>; onResult: (g: Guard) => void }) {
  const [rows, setRows] = useState<StepRow[]>(() => [
    { id: "merge", label: "Merge the copy into the main branch", state: ahead > 0 ? "waiting" : "skipped", detail: ahead > 0 ? "" : "Nothing to merge" },
    { id: "done", label: `Mark ${ticket.id} Done`, state: "waiting", detail: "" },
    { id: "remove", label: "Remove the copy", state: "waiting", detail: "" },
  ]);
  const [phase, setPhase] = useState<"ask" | "working" | "stopped" | "finished">("ask");
  const merged = useRef(ahead === 0);
  const marked = useRef(false);
  const put = (id: string, state: StepRow["state"], detail = "") => setRows((r) => r.map((x) => (x.id === id ? { ...x, state, detail } : x)));
  const why = (e: unknown) => String(e).replace(/^Error:\s*/, "");

  const run = async () => {
    setPhase("working");
    if (!merged.current) {
      put("merge", "running");
      try { await mergeWorktree(projectId, ticket.worktree); merged.current = true; put("merge", "done"); } catch (e) { put("merge", "failed", why(e)); setPhase("stopped"); return; }
    }
    if (!marked.current) {
      put("done", "running");
      try { await markDone(); marked.current = true; put("done", "done"); } catch (e) { put("done", "failed", why(e)); setPhase("stopped"); return; }
    }
    put("remove", "running");
    try {
      const r = await removeWorktree(projectId, ticket.worktree, false);
      if (r.ok) { put("remove", "done"); await pause(900); toastOk(`${ticket.id} is done and its copy is removed.`); onResult("done"); return; }
      put("remove", "failed", r.steps.find((s) => s.state === "failed")?.detail || r.hint || r.message);
    } catch (e) { put("remove", "failed", why(e)); }
    setPhase("finished");
  };

  const skip = <Button variant="quiet" small onClick={() => onResult("go")}>Mark Done without merging</Button>;
  if (phase === "working") return <Confirm title={`Finishing ${ticket.id}`} confirmLabel="Finish" noActions onConfirm={() => {}} onCancel={() => {}}><Steps steps={rows} /></Confirm>;
  if (phase === "finished") {
    return (
      <Confirm title={`${ticket.id} is done, its copy is still there`} confirmLabel="Close" noConfirm cancelLabel="Close" onConfirm={() => {}} onCancel={() => onResult("done")}>
        <Steps steps={rows} />
        <p className="m-0 text-text">Remove it later from the Worktrees page.</p>
      </Confirm>
    );
  }
  if (phase === "stopped") {
    return (
      <Confirm title={`Finishing ${ticket.id} stopped`} confirmLabel="Try again" cancelLabel="Close" onConfirm={() => void run()} onCancel={() => onResult(marked.current ? "done" : "stop")}>
        <Steps steps={rows} />
        {!marked.current && <div className="flex">{skip}</div>}
      </Confirm>
    );
  }
  return (
    <Confirm title={`Finish ${ticket.id}?`} confirmLabel="Finish" onConfirm={() => void run()} onCancel={() => onResult("stop")}>
      <Steps steps={rows} />
      <div className="flex">{skip}</div>
    </Confirm>
  );
}
