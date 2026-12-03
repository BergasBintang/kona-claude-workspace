// The Worker page of Settings (decision 110): every person in one table, grouped as in the office (Plan, Build, ...), so the whole team is set up at once. A choice saves by itself and says Saved.
// The longer text of a person (tone, job, voice) is in a dialog of its own (RoleSetup), opened from the row. What a person may use in a project is on the Skills and Tools tabs of their sheet.
import { useEffect, useMemo, useRef, useState } from "react";
import { roleLabel, saveRole, saveWorkerOverride, type Role, type RoleOverride } from "../lib/api";
import { modeWord } from "../lib/sessions";
import { Button, Glyph, RoleMark } from "./ui";
import { Help } from "./Help";
import { Select } from "./pick";
import { RoleSetup, type Text } from "./RoleSetup";
import { useErrorToast } from "../lib/toast";

export type SettingsTab = "project" | "worker";
export const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [{ id: "project", label: "Project" }, { id: "worker", label: "Worker" }];

export const MODELS = [{ value: "fable", label: "Fable", hint: "Most capable" }, { value: "sonnet", label: "Sonnet", hint: "Usual choice" }, { value: "opus", label: "Opus", hint: "Hard problems" }, { value: "haiku", label: "Haiku", hint: "Fast, cheap" }];
export const EFFORTS = [{ value: "", label: "Default", hint: "Claude Code's own choice" }, { value: "low", label: "Low", hint: "Quick and cheap, for simple jobs" }, { value: "medium", label: "Medium", hint: "A balance for everyday work" }, { value: "high", label: "High", hint: "Thinks longer, for harder work" }, { value: "xhigh", label: "Extra high", hint: "Thinks much longer, costs more of your plan" }, { value: "max", label: "Max", hint: "Thinks as long as it can, costs the most" }];
const MODES = [{ value: "plan", hint: "Reads only" }, { value: "default", hint: "Asks first" }, { value: "acceptEdits", hint: "Edits free" }, { value: "auto", hint: "A checker decides" }].map((m) => ({ ...m, label: modeWord(m.value) }));
const WHERE = [{ value: "own", label: "Own copy", hint: "A separate copy of the repo for each ticket" }, { value: "main", label: "Main folder", hint: "Straight in the project's folder" }];

/** The models are listed by name only (Fable, Sonnet, Opus, Haiku): each name means the newest of its kind, so no version number is shown or kept up to date here. A full model name saved earlier still shows as it is. */
function modelOptions(current: string) {
  return MODELS.some((m) => m.value === current) ? MODELS : [...MODELS, { value: current, label: current, hint: "Set before" }];
}

/** The groups in the order they first appear, each with its people */
export function groupRoles(roles: Role[]): { group: string; people: Role[] }[] {
  const out: { group: string; people: Role[] }[] = [];
  for (const r of roles) {
    const at = out.find((g) => g.group === r.group);
    if (at) at.people.push(r); else out.push({ group: r.group, people: [r] });
  }
  return out;
}

export function WorkerSettings({ roles, base, overrides, folder, projectName, onOverrides, onSaved }: { roles: Role[]; /** each person's own setting, before this project's changes */ base: Role[]; overrides: Record<string, RoleOverride>; folder: string; projectName: string; onOverrides: (all: Record<string, RoleOverride>) => void; onSaved: (r: Role) => void }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useErrorToast(error);
  const [open, setOpen] = useState<string | null>(null);
  const groups = useMemo(() => groupRoles(roles), [roles]);
  const person = roles.find((r) => r.id === open) ?? null;

  useEffect(() => { if (!saved) return; const t = setTimeout(() => setSaved(null), 4000); return () => clearTimeout(t); }, [saved]);

  /** A choice is kept for this project only (decision 121). Choosing what the person's own setting already is takes the change off again. */
  const change = async (r: Role, what: string, patch: RoleOverride) => {
    setError(null);
    const own = base.find((x) => x.id === r.id) ?? r;
    const next: RoleOverride = { ...(overrides[r.id] ?? {}) };
    for (const [k, v] of Object.entries(patch) as [keyof RoleOverride, string | boolean][]) {
      const same = k === "own_copy" ? v === !!own.own_copy : v === ((own[k] as string | undefined) ?? "");
      if (same) delete next[k]; else (next as Record<string, string | boolean>)[k] = v;
    }
    try {
      onOverrides(await saveWorkerOverride(folder, r.id, next));
      setSaved(`${roleLabel(r)}: ${what}, in ${projectName} only. It is used by their next conversation here.`);
    } catch (e) { setError(String(e)); }
  };
  const putBack = async (r: Role) => {
    setError(null);
    try { onOverrides(await saveWorkerOverride(folder, r.id, {})); setSaved(`${roleLabel(r)}: back to their own setting in ${projectName}.`); } catch (e) { setError(String(e)); }
  };

  /** the tone, the job and the voice for this project: a part that is the person's own text is not kept as a change */
  const saveHere = async (r: Role, t: Text): Promise<Role> => {
    const own = base.find((x) => x.id === r.id) ?? r;
    const next: RoleOverride = { ...(overrides[r.id] ?? {}) };
    if (t.persona.trim() === (own.persona ?? "").trim()) delete next.persona; else next.persona = t.persona;
    if (t.brief.trim() === own.brief.trim()) delete next.brief; else next.brief = t.brief;
    if (JSON.stringify(t.voice) === JSON.stringify(own.voice)) delete next.voice; else next.voice = t.voice;
    const all = await saveWorkerOverride(folder, r.id, next);
    onOverrides(all);
    return { ...own, ...all[r.id], persona: all[r.id]?.persona ?? own.persona, brief: all[r.id]?.brief ?? own.brief, voice: all[r.id]?.voice ?? own.voice };
  };
  const saveAll = async (r: Role, t: Text): Promise<Role> => {
    const own = base.find((x) => x.id === r.id) ?? r;
    const out = await saveRole(r.id, { persona: t.persona, brief: t.brief, voice: t.voice, model: own.model, mode: own.mode, own_copy: !!own.own_copy, effort: own.effort ?? "" });
    onSaved(out);
    const mine = { ...(overrides[r.id] ?? {}) }; delete mine.persona; delete mine.brief; delete mine.voice; // saved for everyone: this project follows it too
    onOverrides(await saveWorkerOverride(folder, r.id, mine));
    return out;
  };
  const putBackText = async (r: Role): Promise<Role> => {
    const own = base.find((x) => x.id === r.id) ?? r;
    const mine = { ...(overrides[r.id] ?? {}) }; delete mine.persona; delete mine.brief; delete mine.voice;
    onOverrides(await saveWorkerOverride(folder, r.id, mine));
    return own;
  };

  const th = "px-3 py-2 text-left text-[13px] leading-5 font-bold text-text-secondary";
  return (
    <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
      <div className="flex w-full flex-col gap-6 px-8 pt-8 pb-10">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="m-0 text-[18px] leading-7 font-bold">Workers</h2>
          <Help title="Workers"><p className="m-0">A choice here is for this project only; other projects keep their own. A person who was not changed here follows their own setting, which is what a new project starts with. A choice is kept at once and used by the next conversation of that person in this project.</p><p className="m-0">Own copy: each ticket gets a separate copy of the repo, so two people never change the same file. Main folder: the person works straight in the project's folder. A ticket can still choose for itself.</p><p className="m-0">Model: the newest of each kind. Effort: how long the person thinks before answering; more costs more of your plan, and Default leaves it to Claude Code.</p><p className="m-0">Tone, job and voice are behind Edit.</p></Help>
          <div role="status" aria-live="polite" className="min-h-5 empty:hidden">
            {saved && <span className="flex items-center gap-2 text-[14px] leading-5 text-text-secondary"><Glyph state="done" size={16} />Saved. {saved}</span>}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse">
            <thead>
              <tr className="border-b border-line-subtle"><th className={th}>Worker</th><th className={th}>Model</th><th className={th}>Effort</th><th className={th}>Permissions</th><th className={th}>Works in</th><th className={th}><span className="sr-only">Tone, job and voice</span></th></tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.group}>
                <tr><th colSpan={6} scope="colgroup" className="bg-surface-1 px-3 py-2 text-left text-[13px] leading-5 font-bold text-text-secondary">{g.group}</th></tr>
                {g.people.map((r) => (
                  <tr key={r.id} className="border-b border-line-subtle align-middle">
                    <td className="px-3 py-2"><div className="flex items-center gap-3"><RoleMark roleId={r.id} size={32} /><span className="text-[15px] leading-6 font-bold">{roleLabel(r)}</span>{overrides[r.id] && <span className="flex items-center gap-1 text-[13px] leading-5 text-text-secondary"><Glyph state="done" size={14} />Changed here<Button variant="quiet" small onClick={() => void putBack(r)}>Put back</Button></span>}</div></td>
                    <td className="w-[170px] px-3 py-2"><Select small ariaLabel={`Model of ${roleLabel(r)}`} value={r.model} options={modelOptions(r.model)} onChange={(v) => v !== r.model && void change(r, "The model", { model: v })} /></td>
                    <td className="w-[170px] px-3 py-2"><Select small ariaLabel={`Effort of ${roleLabel(r)}`} value={r.effort ?? ""} options={EFFORTS} onChange={(v) => v !== (r.effort ?? "") && void change(r, "The effort", { effort: v })} /></td>
                    <td className="w-[230px] px-3 py-2"><Select small ariaLabel={`Permissions of ${roleLabel(r)}`} value={r.mode} options={MODES} onChange={(v) => v !== r.mode && void change(r, "The permissions", { mode: v })} /></td>
                    <td className="w-[190px] px-3 py-2"><Select small ariaLabel={`Where ${roleLabel(r)} works`} value={r.own_copy ? "own" : "main"} options={WHERE} onChange={(v) => (v === "own") !== !!r.own_copy && void change(r, "Where they work", { own_copy: v === "own" })} /></td>
                    <td className="px-3 py-2 text-right"><Button variant="quiet" small onClick={() => setOpen(r.id)}>Edit tone and job</Button></td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </div>
      {person && <PersonDialog role={person} projectName={projectName} changedHere={!!(overrides[person.id]?.persona !== undefined || overrides[person.id]?.brief || overrides[person.id]?.voice)} onSaveHere={(t) => saveHere(person, t)} onSaveAll={(t) => saveAll(person, t)} onPutBack={() => putBackText(person)} onClose={() => setOpen(null)} />}
    </main>
  );
}

/** The tone, the job and the voice of one person, in a dialog: Esc or the button closes it */
function PersonDialog({ role, projectName, changedHere, onSaveHere, onSaveAll, onPutBack, onClose }: { role: Role; projectName: string; changedHere: boolean; onSaveHere: (t: Text) => Promise<Role>; onSaveAll: (t: Text) => Promise<Role>; onPutBack: () => Promise<Role>; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Tone and job of ${roleLabel(role)}`} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
        className="flex max-h-full min-h-0 w-full max-w-[1100px] flex-col gap-2 px-card px-shadow p-3 outline-none">
        <div className="flex items-center justify-between gap-3 px-5 pt-3">
          <h2 className="m-0 text-[20px] leading-7 font-bold">{roleLabel(role)}</h2>
          <Button variant="quiet" small onClick={onClose}>Close</Button>
        </div>
        <div className="flex min-h-0 flex-1"><RoleSetup key={role.id} role={role} projectName={projectName} changedHere={changedHere} onSaveHere={onSaveHere} onSaveAll={onSaveAll} onPutBack={onPutBack} /></div>
      </div>
    </div>
  );
}
