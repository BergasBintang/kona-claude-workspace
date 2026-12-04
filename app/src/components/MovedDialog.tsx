// What was done after a project's folder changed place: one line for each thing, the files that still name the old path, and the prompt to give to one of the owner's people to fix them.
// Shown after "Move to another folder" and after "Find it again". The settings Claude Code keeps for the project can be tried again from here when Claude Code was open.
import { useMemo, useState } from "react";
import { carryClaudeSettings, type MoveReport } from "../lib/api";
import { moveLines, movePrompt } from "../lib/moveprompt";
import { useMoveProgress } from "../lib/moveprogress";
import { progress } from "../lib/movesteps";
import { Button, Glyph } from "./ui";
import { Confirm } from "./Confirm";
import { CopyButton } from "./brain/Copy";

/** The dialog of a move: while it runs (`report` is null) the steps and how many are done; when it is over, what was done. */
export function MovedDialog({ report, onClose }: { report: MoveReport | null; onClose: () => void }) {
  return report ? <Done report={report} onClose={onClose} /> : <Working />;
}

function Working() {
  const { steps, states } = useMoveProgress();
  const p = progress(states);
  return (
    <Confirm title="Moving the project" confirmLabel="" noConfirm noActions onCancel={() => {}} onConfirm={() => {}}>
      <div data-move-progress className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <div role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={p.done} className="h-3 flex-1 border border-line-strong bg-inset">
            <div className="h-full bg-accent" style={{ width: `${p.percent}%`, transition: "width 160ms var(--ease-out, ease-out)" }} />
          </div>
          <span className="w-24 shrink-0 text-right text-[13px] leading-5 text-text-secondary" data-move-count>{p.done} of {p.total} · {p.percent}%</span>
        </div>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {steps.map((s) => (
            <li key={s.id} data-step={s.id} data-state={states[s.id]} className="flex items-center gap-2.5 text-[14px] leading-5">
              <Glyph state={states[s.id] === "done" ? "done" : states[s.id] === "live" ? "live" : "idle"} size={16} />
              <span className={states[s.id] === "idle" ? "text-text-tertiary" : "text-text"}>{s.word}</span>
            </li>
          ))}
        </ul>
        <span className="text-[13px] leading-5 text-text-tertiary">Please keep Kona open until this is done.</span>
      </div>
    </Confirm>
  );
}

function Done({ report, onClose }: { report: MoveReport; onClose: () => void }) {
  const [claude, setClaude] = useState<{ state: string; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // after a retry the Claude Code line says what happened then
  const shown = useMemo(() => ({ ...report, follow: { ...report.follow, ...(claude ? { claude: claude.state as MoveReport["follow"]["claude"], claude_note: claude.note } : {}) } }), [report, claude]);
  const lines = moveLines(shown);
  const prompt = useMemo(() => movePrompt(shown), [shown]);
  const retry = () => { setBusy(true); carryClaudeSettings(report.old, report.new).then(([state, note]) => setClaude({ state: state === "none" ? "carried" : state, note })).catch((e) => setClaude({ state: "failed", note: String(e) })).finally(() => setBusy(false)); };
  const f = shown.follow;
  return (
    <Confirm title={report.moved ? "The project is moved" : "The folder is found"} confirmLabel="" noConfirm cancelLabel="Done" onCancel={onClose} onConfirm={onClose}>
      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="What was done">
        {lines.map((l, i) => (
          <li key={i} className="flex items-start gap-2.5 text-[14px] leading-5">
            <span className="mt-0.5"><Glyph state={l.state === "done" ? "done" : l.state === "waiting" ? "waiting" : "left"} size={16} /></span>
            <span className={l.state === "done" ? "text-text-secondary" : "text-text"}>{l.text}</span>
          </li>
        ))}
      </ul>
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
  );
}
