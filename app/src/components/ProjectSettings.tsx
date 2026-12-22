// The settings of the project that is open (the Settings door of the office): what belongs to this project only.
// The settings of Kona itself (accounts, size, updates, backups) are on the welcome page. A field saves by itself and says Saved.
import { useEffect, useMemo, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { accountStatusCached, getSettings, moveProject, pickFolder, planMove, relocateProject, renameProject, setProjectAccount, setProjectGroup, setProjectSessions, setProjectSubtitle, type Account, type AccountStatus, type MovePlan, type MoveReport, type Project } from "../lib/api";
import { Button, Glyph } from "./ui";
import { RemoveProjectDialog } from "./RemoveProjectDialog";
import { MovedDialog } from "./MovedDialog";
import { beginMove, holdSteps } from "../lib/moveprogress";
import { sizeWord } from "../lib/movesteps";
import { Confirm } from "./Confirm";
import { Help } from "./Help";
import { Select } from "./pick";
import { toastOk, useErrorToast } from "../lib/toast";

const DEFAULT = "default";

export function ProjectSettings({ project, accounts, groups, runningHere, onProject, onRemoved }: {
  project: Project; accounts: Account[]; groups: string[]; runningHere: number; onProject: (next: Project) => void; onRemoved: (id: string) => void;
}) {
  const [status, setStatus] = useState<Record<string, AccountStatus>>({});
  const [fallback, setFallback] = useState(2); // the default number of sessions (Settings on the welcome page)
  const [name, setName] = useState(project.name);
  const [group, setGroup] = useState(project.group ?? "");
  const [subtitle, setSubtitle] = useState(project.subtitle ?? "");
  const [error, setError] = useState<string | null>(null);
  useErrorToast(error);
  const [drop, setDrop] = useState(false);
  const [planned, setPlanned] = useState<{ parent: string; plan: MovePlan } | null>(null); // the folder the project would be moved into and what that takes, waiting for the owner's yes
  const [counting, setCounting] = useState(false); // the folder is being counted, to say what a move to another drive takes
  const [moving, setMoving] = useState(false); // a move or a Find it again is running: the dialog shows its steps
  const [moved, setMoved] = useState<MoveReport | null>(null); // what was done, shown after a move

  useEffect(() => { setName(project.name); setGroup(project.group ?? ""); setSubtitle(project.subtitle ?? ""); }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { getSettings().then((s) => setFallback(s.max_sessions)).catch(() => {}); }, []);
  useEffect(() => {
    accounts.forEach((a) => { accountStatusCached(a.id).then((r) => setStatus((s) => ({ ...s, [a.id]: r }))).catch(() => setStatus((s) => ({ ...s, [a.id]: { logged_in: false } }))); });
  }, [accounts]);

  const save = async (what: string, go: () => Promise<Project>) => {
    setError(null);
    try { onProject(await go()); toastOk(`Saved. ${what}`); } catch (e) { setError(String(e)); }
  };
  const signedIn = useMemo(() => accounts.filter((a) => status[a.id]?.logged_in), [accounts, status]);
  const mine = accounts.find((a) => a.id === project.account) ?? null;
  const mineStatus = mine ? status[mine.id] : undefined;
  // the account the project has is always in the list, even while it is signed out, so the box never shows nothing
  const options = useMemo(() => {
    const list = signedIn.map((a) => ({ value: a.id, label: a.label, hint: status[a.id]?.email ?? undefined }));
    return mine && !list.some((o) => o.value === mine.id) ? [{ value: mine.id, label: mine.label, hint: "Signed out" }, ...list] : list;
  }, [signedIn, status, mine]);
  const cap = project.max_sessions ?? fallback;
  // the project is in another folder now: its conversations and costs follow it
  // a folder that is gone is found again (the owner moved it); a folder that is there is moved by Kona, into the folder the owner picks, after a yes
  const move = async () => {
    const folder = await pickFolder(project.missing ? "Where is the folder now?" : "Move this project into which folder?").catch(() => null);
    if (!folder) return;
    if (!project.missing) {
      setError(null); setCounting(true);
      try { setPlanned({ parent: folder, plan: await planMove(project.id, folder) }); } catch (e) { setError(String(e)); } finally { setCounting(false); }
      return;
    }
    setError(null);
    beginMove(false); setMoving(true);
    const t0 = Date.now();
    try { const r = await relocateProject(project.id, folder); await holdSteps(t0); onProject(r.project); setMoved(r); } catch (e) { setError(String(e)); }
    finally { setMoving(false); }
  };
  const doMove = async () => {
    if (!planned) return;
    const { parent, plan } = planned;
    setPlanned(null); setError(null);
    beginMove(true, plan.across); setMoving(true);
    const t0 = Date.now();
    try { const r = await moveProject(project.id, parent); await holdSteps(t0); onProject(r.project); setMoved(r); }
    catch (e) { setError(String(e)); }
    finally { setMoving(false); }
  };

  const field = "h-12 w-full px-2 text-[15px] text-text placeholder:text-text-tertiary";
  const h2 = "m-0 text-[18px] leading-7 font-bold";

  return (
    <main className="@container flex min-w-0 flex-1 flex-col overflow-y-auto">
      <div className="flex w-full max-w-[1600px] flex-col gap-8 px-8 pt-8 pb-10">
        <section className="px-card flex flex-wrap items-center justify-between gap-x-8 gap-y-3 p-2" aria-label="Folder">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="truncate text-[24px] leading-8 font-bold">{project.name}</span>
            {project.subtitle && <span className="font-pixel truncate text-[17px] leading-6 text-text-tertiary">{project.subtitle}</span>}
            <span className="flex min-w-0 flex-wrap items-center gap-x-3 text-[14px] leading-5 text-text-secondary">
              {project.group && <span className="font-bold">{project.group}</span>}
              <span className="min-w-0 truncate font-mono text-[13px]" title={project.folder}>{project.folder}</span>
            </span>
            {project.missing && <span role="status" className="flex items-center gap-2 text-[14px] leading-5 font-bold text-state-left"><Glyph state="left" size={16} />Folder not found</span>}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {!project.missing && <Button variant="quiet" small onClick={() => void revealItemInDir(project.folder)}>Show in Explorer</Button>}
            <Button variant="quiet" small disabled={runningHere > 0 || counting} title={runningHere > 0 ? "Stop the sessions of this project first" : undefined} onClick={() => void move()}>{project.missing ? "Find it again" : counting ? "Counting the files…" : "Move to another folder…"}</Button>
          </div>
        </section>

        <div className="grid grid-cols-1 items-start gap-x-16 gap-y-8 @2xl:grid-cols-2 @6xl:grid-cols-3">
        <section className="flex flex-col gap-3" aria-label="Account">
          <div className="flex items-center gap-2.5"><h2 className={h2}>Account</h2><Help title="Account"><p className="m-0">Every session in this project runs on this Claude login and spends its plan.</p><p className="m-0">The accounts themselves (adding one, signing in) are in Settings on the welcome page.</p></Help></div>
          <div className="max-w-[420px]">
            <Select ariaLabel="Account of this project" value={project.account ?? ""} placeholder={options.length === 0 ? "No account is signed in" : "Choose an account"} disabled={options.length === 0}
              onChange={(v) => void save("The account of this project.", () => setProjectAccount(project.id, v))} options={options} />
          </div>
          {mine && mineStatus && (
            <span className="flex items-center gap-2 text-[14px] leading-5">
              <Glyph state={mineStatus.logged_in ? "done" : "left"} size={16} />
              <span className={mineStatus.logged_in ? "text-text-secondary" : "font-bold text-state-left"}>{mineStatus.logged_in ? `Signed in${mineStatus.email ? ` · ${mineStatus.email}` : ""}` : "Signed out. Sign in from the welcome page, under Settings."}</span>
            </span>
          )}
        </section>

        <section className="flex flex-col gap-3" aria-label="Sessions at once">
          <div className="flex items-center gap-2.5"><h2 className={h2}>Sessions at once</h2><Help title="Sessions at once"><p className="m-0">How many sessions this project may run at the same time. Another project can have a different number.</p><p className="m-0">Each running session uses about 400 MB of this PC's memory, and Kona never runs more than 6 in all.</p></Help></div>
          <div className="max-w-[240px]">
            <Select ariaLabel="Sessions at once in this project" value={project.max_sessions ? String(project.max_sessions) : DEFAULT}
              onChange={(v) => void save("How many sessions this project runs at once.", () => setProjectSessions(project.id, v === DEFAULT ? null : Number(v)))}
              options={[{ value: DEFAULT, label: `Default (${fallback})`, hint: "From Settings on the welcome page" }, ...[1, 2, 3].map((n) => ({ value: String(n), label: `${n} ${n === 1 ? "session" : "sessions"}` }))]} />
          </div>
          <span className="flex items-center gap-2 text-[14px] leading-5 text-text-secondary"><Glyph state={runningHere > 0 ? "live" : "idle"} size={16} />{runningHere} of {cap} running now</span>
        </section>

        <section className="flex flex-col gap-3" aria-label="Name and group">
          <div className="flex items-center gap-2.5"><h2 className={h2}>Name and group</h2><Help title="Name and group"><p className="m-0">The name is what Kona shows. The folder keeps its own name.</p><p className="m-0">The subheading is a second line under the name, like “IT Solution”. Leave it empty for none.</p><p className="m-0">Groups file the projects on the welcome page, A to Z.</p></Help></div>
          <label className="flex flex-col gap-2 max-w-[420px]">
            <span className="text-[13px] leading-5 font-bold text-text-secondary">Name</span>
            <input data-autosaves value={name} onChange={(e) => setName(e.target.value)} className={field}
              onBlur={() => { if (name.trim() && name.trim() !== project.name) void save("The name.", () => renameProject(project.id, name)); else setName(project.name); }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
          </label>
          <label className="flex flex-col gap-2 max-w-[420px]">
            <span className="text-[13px] leading-5 font-bold text-text-secondary">Subheading</span>
            <input data-autosaves value={subtitle} maxLength={40} onChange={(e) => setSubtitle(e.target.value)} placeholder="None" className={field}
              onBlur={() => { if (subtitle.trim() !== (project.subtitle ?? "")) void save("The subheading.", () => setProjectSubtitle(project.id, subtitle.trim() || null)); }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
          </label>
          <div className="flex max-w-[420px] flex-col gap-2">
            <label className="flex flex-col gap-2">
              <span className="text-[13px] leading-5 font-bold text-text-secondary">Group</span>
              <input data-autosaves value={group} maxLength={40} onChange={(e) => setGroup(e.target.value)} placeholder="No group" className={field}
                onBlur={() => { if (group.trim() !== (project.group ?? "")) void save("The group.", () => setProjectGroup(project.id, group.trim() || null)); }}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
            </label>
            {groups.length > 0 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Groups that exist">
                {groups.map((g) => { const on = group.trim().toLowerCase() === g.toLowerCase(); return <Button key={g} variant="quiet" small on={on} aria-pressed={on} onClick={() => { setGroup(g); void save("The group.", () => setProjectGroup(project.id, g)); }}>{g}</Button>; })}
              </div>
            )}
          </div>
        </section>


        </div>

        <section className="flex items-center gap-5 border-t-2 border-line-subtle pt-6" aria-label="Remove">
          <h2 className={h2}>Remove</h2>
          <Button variant="danger" small onClick={() => setDrop(true)}>Remove from Kona…</Button>
        </section>
      </div>

      {planned && (
        <Confirm title={`Move ${project.name}?`} confirmLabel={planned.plan.across ? "Copy it and move" : "Move it"} onConfirm={() => void doMove()} onCancel={() => setPlanned(null)}>
          <p className="m-0">{planned.plan.across ? "Kona moves the whole project to another drive, with its code, its Git history and its .kona folder:" : "Kona moves the whole folder, with its code, its Git history and its .kona folder:"}</p>
          <p className="m-0 font-mono text-[13px] leading-5 break-all text-text">{project.folder}<br />to {planned.plan.dest}</p>
          {planned.plan.across && planned.plan.copy ? (
            <>
              <p className="m-0" data-move-plan>Windows cannot rename a folder onto another drive, so Kona copies it: {planned.plan.copy.files.toLocaleString("en-US")} files, {sizeWord(planned.plan.copy.bytes)}. It needs about {sizeWord(planned.plan.copy.need)} on {planned.plan.copy.drive}, which has {sizeWord(planned.plan.copy.free)} free. Then it checks the copy against the old folder, and only then switches the project to it.</p>
              <p className="m-0">The old folder is not touched. When it is done you choose whether to erase it. You can press Stop while it copies, and nothing will have changed. {planned.plan.copy.files > 20000 ? "With this many files it can take around ten minutes, because Windows checks every new file for viruses." : "It can take a few minutes."}</p>
              {planned.plan.copy.links > 0 && <p className="m-0">{planned.plan.copy.links} {planned.plan.copy.links === 1 ? "link" : "links"} to other folders will be made again as links in the new place.</p>}
              {planned.plan.copy.online_only > 0 && <p className="m-0">{planned.plan.copy.online_only} {planned.plan.copy.online_only === 1 ? "file is" : "files are"} kept online only (OneDrive or the like), so copying downloads them first.</p>}
              <p className="m-0">Close the editors, terminals and dev servers that use the folder first.</p>
            </>
          ) : (
            <p className="m-0">Close the editors, terminals and dev servers that use it first. If anything goes wrong, the folder is put back where it was and nothing else changes.</p>
          )}
        </Confirm>
      )}
      {moving && <MovedDialog report={null} onClose={() => {}} />}
      {moved && !moving && <MovedDialog report={moved} onClose={() => setMoved(null)} />}
      {drop && <RemoveProjectDialog project={project} onDone={onRemoved} onCancel={() => setDrop(false)} />}
    </main>
  );
}
