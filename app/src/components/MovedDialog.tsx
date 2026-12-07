// What was done after a project's folder changed place: one line for each thing, the files that still name the old path, and the prompt to give to one of the owner's people to fix them.
// Shown after "Move to another folder" and after "Find it again". The settings Claude Code keeps for the project can be tried again from here when Claude Code was open. After a copy to
// another drive the old folder is still there: it can be erased from here, after a question, and never by itself.
import { useMemo, useState } from "react";
import { cancelMove, carryClaudeSettings, eraseOldFolder, type Erased, type MoveReport } from "../lib/api";
import { moveLines, movePrompt } from "../lib/moveprompt";
import { useMoveProgress } from "../lib/moveprogress";
import { countWord, progress } from "../lib/movesteps";
import { Button, Glyph } from "./ui";
import { Confirm } from "./Confirm";
import { CopyButton } from "./brain/Copy";

/** The dialog of a move: while it runs (`report` is null) the steps and how many are done; when it is over, what was done. */
export function MovedDialog({ report, onClose }: { report: MoveReport | null; onClose: () => void }) {
  return report ? <Done report={report} onClose={onClose} /> : <Working />;
}

function Working() {
  const { steps, states, counts } = useMoveProgress();
  const [stopping, setStopping] = useState(false);
  const p = progress(states, counts);
  const copies = steps.some((s) => s.id === "copy");
  // Stop is there while the copy is being made and checked; once the copy is being put in place there is nothing to stop any more
  const canStop = copies && ["space", "copy", "verify"].some((id) => states[id] === "live" || (states[id] === "idle" && states.switch === "idle"));
  return (
    <Confirm title="Moving the project" confirmLabel="" noConfirm noActions onCancel={() => {}} onConfirm={() => {}}>
      <div data-move-progress className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <div role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent} className="h-3 flex-1 border border-line-strong bg-inset">
            <div className="h-full bg-accent" style={{ width: `${p.percent}%`, transition: "width 160ms var(--ease-out, ease-out)" }} />
          </div>
          <span className="w-24 shrink-0 text-right text-[13px] leading-5 text-text-secondary" data-move-count>{p.done} of {p.total} · {p.percent}%</span>
        </div>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {steps.map((s) => (
            <li key={s.id} data-step={s.id} data-state={states[s.id]} className="flex flex-col gap-0.5 text-[14px] leading-5">
              <span className="flex items-center gap-2.5">
                <Glyph state={states[s.id] === "done" ? "done" : states[s.id] === "live" ? "live" : "idle"} size={16} />
                <span className={states[s.id] === "idle" ? "text-text-tertiary" : "text-text"}>{s.word}</span>
              </span>
              {states[s.id] === "live" && counts[s.id] && <span data-step-count={s.id} className="ml-[26px] text-[13px] leading-5 text-text-secondary">{countWord(s.id, counts[s.id])}</span>}
            </li>
          ))}
        </ul>
        {copies && <span className="text-[13px] leading-5 text-text-secondary">The old folder is not touched while this runs. It can take a few minutes.</span>}
        <span className="text-[13px] leading-5 text-text-tertiary">Please keep Kona open until this is done.</span>
        {canStop && <div><Button variant="quiet" small disabled={stopping} onClick={() => { setStopping(true); void cancelMove(); }}>{stopping ? "Stopping…" : "Stop"}</Button></div>}
      </div>
    </Confirm>
  );
}

type Erasing = { state: "asking" | "busy" | "done"; result?: Erased; error?: string };

function Done({ report, onClose }: { report: MoveReport; onClose: () => void }) {
  const [claude, setClaude] = useState<{ state: string; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [erase, setErase] = useState<Erasing | null>(null);
  // after a retry the Claude Code line says what happened then
  const shown = useMemo(() => ({ ...report, follow: { ...report.follow, ...(claude ? { claude: claude.state as MoveReport["follow"]["claude"], claude_note: claude.note } : {}) } }), [report, claude]);
  const lines = moveLines(shown);
  const prompt = useMemo(() => movePrompt(shown), [shown]);
  const retry = () => { setBusy(true); carryClaudeSettings(report.old, report.new).then(([state, note]) => setClaude({ state: state === "none" ? "carried" : state, note })).catch((e) => setClaude({ state: "failed", note: String(e) })).finally(() => setBusy(false)); };
  const doErase = () => {
    setErase({ state: "busy" });
    eraseOldFolder(report.project.id).then((result) => setErase({ state: "done", result })).catch((e) => setErase({ state: "done", error: String(e) }));
  };
  const f = shown.follow;
  const gone = erase?.state === "done" && erase.result?.gone;
  return (
    <>
    <Confirm title={report.copied ? "The project is copied to the other drive" : report.moved ? "The project is moved" : "The folder is found"} confirmLabel="" noConfirm cancelLabel="Done" onCancel={onClose} onConfirm={onClose}>
      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="What was done">
        {lines.map((l, i) => {
          const oldLine = report.copied && i === 1; // the line about the old folder: once it is erased it says so
          const state = oldLine && gone ? "done" : l.state;
          const text = oldLine && gone ? `The old folder at ${report.old} is erased.` : l.text;
          return (
            <li key={i} className="flex items-start gap-2.5 text-[14px] leading-5">
              <span className="mt-0.5"><Glyph state={state === "done" ? "done" : state === "waiting" ? "waiting" : "left"} size={16} /></span>
              <span className={state === "done" ? "text-text-secondary" : "text-text"}>{text}</span>
            </li>
          );
        })}
      </ul>
      {report.copied && !gone && (
        <div className="flex flex-col gap-2" data-old-folder>
          <span className="font-mono text-[13px] leading-5 break-all text-text-secondary">{report.old}</span>
          <div><Button variant="danger" small disabled={erase?.state === "busy"} onClick={() => setErase({ state: "asking" })}>{erase?.state === "busy" ? "Erasing…" : "Erase the old folder…"}</Button></div>
          {erase?.state === "done" && erase.error && <span role="status" className="flex items-start gap-2 text-[14px] leading-5 font-bold text-state-left"><Glyph state="left" size={16} />{erase.error}</span>}
          {erase?.state === "done" && erase.result && !erase.result.gone && (
            <div role="status" className="flex flex-col gap-1 text-[14px] leading-5" data-erase-failed>
              <span className="flex items-start gap-2 font-bold text-state-left"><Glyph state="left" size={16} />{erase.result.failed.length} {erase.result.failed.length === 1 ? "thing" : "things"} could not be erased. Close the programs that use the old folder, then try again.</span>
              <ul className="m-0 flex max-h-28 list-none flex-col gap-0.5 overflow-y-auto p-0 text-[13px] leading-5 text-text-secondary">{erase.result.failed.slice(0, 8).map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          )}
        </div>
      )}
      {f.claude === "waiting" && <div><Button variant="quiet" small disabled={busy} onClick={retry}>{busy ? "Trying…" : "Try again"}</Button></div>}
      {f.mentions.length > 0 && (
        <div className="flex flex-col gap-1.5" data-moved-files>
          <span className="text-[13px] leading-5 font-bold text-text">Files with the old path</span>
          <ul className="m-0 flex max-h-40 list-none flex-col gap-0.5 overflow-y-auto p-0 font-mono text-[13px] leading-5 text-text-secondary">
            {f.mentions.slice(0, 40).map((m) => <li key={m.file} className="truncate" title={m.file}>{m.file} <span className="text-text-tertiary">· {m.count}</span></li>)}
          </ul>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] leading-5 font-bold text-text">A prompt for one of your people</span>
        <pre className="m-0 max-h-40 overflow-y-auto border border-line-subtle bg-inset p-2 text-[12px] leading-4.5 whitespace-pre-wrap text-text-secondary" data-moved-prompt>{prompt}</pre>
        <div><CopyButton text={prompt} label="Copy the prompt" /></div>
      </div>
    </Confirm>
    {erase?.state === "asking" && (
      <Confirm title="Erase the old folder?" confirmLabel="Erase it" danger onConfirm={doErase} onCancel={() => setErase(null)}>
        <p className="m-0">Kona erases this folder, and everything in it, for good. It does not go to the Recycle Bin.</p>
        <p className="m-0 font-mono text-[13px] leading-5 break-all text-text">{report.old}</p>
        <p className="m-0">The project is now at {report.new}, and that copy is kept. Open it first and look, if you have not.</p>
      </Confirm>
    )}
    </>
  );
}
