// The MCP section of a project's Access page (decision 102). An MCP tool is a small program (or a web address) that gives a person new abilities, like shadcn's component search.
// Kona keeps one list for all projects: whatever one project (or the account) has shows here in every project, OFF. A project uses a tool only after you switch it on here, and then
// only the people you tick can use it. Switching it off keeps the ticks. A web address is added with the Add a web address button (it runs claude mcp add for this account); a program is added the way Claude Code does (claude mcp add, or the project's
// .mcp.json) and it appears. Each card says how the tool went in the open conversations (connected, could not start, not in that conversation yet).
import { useCallback, useEffect, useMemo, useState } from "react";
import { mcpAddWeb, mcpCatalog, mcpKeep, mcpLatest, mcpRemove, mcpSetOn, mcpSetRoles, mcpUninstall, mcpUpdate, type McpRow, type Project, type Role, type RoleKit } from "../lib/api";
import { mcpLines, type McpLine, type McpSession } from "../lib/mcpstatus";
import { Button, Glyph, RoleMark, type GlyphState } from "./ui";
import { Confirm } from "./Confirm";
import { Help } from "./Help";
import { useErrorToast } from "../lib/toast";

const LINE: Record<McpLine["state"], { glyph: GlyphState; text: (who: string) => string; bad?: boolean }> = {
  connected: { glyph: "done", text: (w) => `${w}: connected` },
  failed: { glyph: "left", text: (w) => `${w}: could not start it`, bad: true },
  starting: { glyph: "waiting", text: (w) => `${w}: still starting when the conversation began` },
  waiting: { glyph: "idle", text: (w) => `${w}: checked when the first message is sent` },
  older: { glyph: "waiting", text: (w) => `${w}: the open conversation began before this, a new one will have it` },
  still: { glyph: "waiting", text: (w) => `${w}: the open conversation keeps it until a new one starts` },
};

const label = "text-[13px] leading-5 font-bold text-text-secondary";

export function Mcp({ project, roles, accountId, sessions, onKits }: { project: Project; roles: Role[]; accountId: string | null; sessions: McpSession[]; onKits: (kits: Record<string, RoleKit>) => void }) {
  const [rows, setRows] = useState<McpRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useErrorToast(error);
  const [busy, setBusy] = useState<string | null>(null); // the tool being changed
  const [drop, setDrop] = useState<McpRow | null>(null);
  const [ask, setAsk] = useState<McpRow | null>(null); // a tool this project does not have itself, about to be switched on: the owner confirms it is on purpose

  const [newest, setNewest] = useState<Record<string, string>>({}); // the newest version npm has, for each tool kept in Kona (asked once when the page opens; no answer, no line)
  const [moved, setMoved] = useState<Record<string, string>>({}); // a tool changed in this window: what Kona now says about it
  const [moveAll, setMoveAll] = useState(false); // the tools already used here, about to be moved into Kona
  const [up, setUp] = useState<McpRow | null>(null); // a tool about to be updated
  const [upAll, setUpAll] = useState(false); // every tool with a newer version, about to be updated
  const [un, setUn] = useState<McpRow | null>(null); // a kept tool about to be erased from Kona
  const [adding, setAdding] = useState<{ name: string; url: string; busy: boolean } | null>(null); // the "Add a web address" dialog

  const load = useCallback(() => { mcpCatalog(accountId, project.folder).then(setRows).catch((e) => { setRows([]); setError(String(e)); }); }, [accountId, project.folder]);
  useEffect(() => { setRows(null); setError(null); load(); }, [load]);
  const keptNames = (rows ?? []).filter((r) => r.kept).map((r) => r.name).join(",");
  useEffect(() => {
    let live = true;
    for (const name of keptNames ? keptNames.split(",") : []) mcpLatest(name).then((v) => { if (live) setNewest((n) => ({ ...n, [name]: v })); }).catch(() => {});
    return () => { live = false; };
  }, [keptNames]);

  const addWeb = async () => {
    if (!adding) return;
    setAdding({ ...adding, busy: true }); setError(null);
    try { await mcpAddWeb(accountId, project.folder, adding.name.trim(), adding.url.trim()); setAdding(null); load(); }
    catch (e) { setError(String(e)); setAdding((a) => a && { ...a, busy: false }); }
  };

  const sorted = useMemo(() => rows && [...rows].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })), [rows]); // A to Z, not in the order they were added
  const who = (id: string) => { const r = roles.find((x) => x.id === id); return r ? r.person || r.name : "A removed person"; };
  /** run one change; afterwards the row shows what was saved */
  const change = async (r: McpRow, run: () => Promise<Partial<McpRow>>) => {
    setBusy(r.name); setError(null);
    try { const next = await run(); setRows((cur) => cur && cur.map((x) => (x.name === r.name ? { ...x, ...next } : x))); }
    catch (e) { setError(String(e)); }
    finally { setBusy(null); }
  };
  const setOn = (r: McpRow, on: boolean) => on === r.on ? undefined : change(r, async () => { await mcpSetOn(project.folder, r.name, on); return { on }; });
  const toggle = (r: McpRow, id: string) => change(r, async () => {
    const roleIds = r.roles.includes(id) ? r.roles.filter((x) => x !== id) : [...r.roles, id];
    onKits(await mcpSetRoles(project.folder, r.name, roleIds));
    return { roles: roleIds };
  });
  /** a tool that starts from an npm package is downloaded into Kona when it is switched on here; the download is the yes of the question that comes with Used here */
  const useIt = (r: McpRow) => change(r, async () => {
    const t = await mcpKeep(accountId, project.folder, r.name);
    await mcpSetOn(project.folder, r.name, true);
    return { kept: t.version, on: true };
  });
  const needsDownload = (r: McpRow) => !!r.package && !r.kept;
  const toMove = (rows ?? []).filter((r) => r.on && needsDownload(r));
  const moveIn = async () => { for (const r of toMove) await change(r, async () => ({ kept: (await mcpKeep(accountId, project.folder, r.name)).version })); };
  const updateIt = (r: McpRow) => change(r, async () => {
    const t = await mcpUpdate(project.folder, r.name, newest[r.name]);
    setMoved((m) => ({ ...m, [r.name]: `Open conversations keep ${r.kept}; a new one has ${t.version}.` }));
    return { kept: t.version };
  });
  const outdated = (rows ?? []).filter((r) => r.kept && newest[r.name] && newest[r.name] !== r.kept);
  const updateAll = async () => { for (const r of outdated) await updateIt(r); }; // one after the other: each is downloaded and started before the next begins
  const uninstallIt = (r: McpRow) => change(r, async () => {
    await mcpUninstall(r.name);
    setMoved((m) => { const n = { ...m }; delete n[r.name]; return n; });
    setNewest((n) => { const x = { ...n }; delete x[r.name]; return x; });
    return { kept: "" };
  });
  const remove = async (r: McpRow) => {
    try { await mcpRemove(accountId, project.folder, r.name); setDrop(null); setRows((cur) => cur && cur.filter((x) => x.name !== r.name)); }
    catch (e) { setError(String(e)); setDrop(null); }
  };

  const card = (r: McpRow) => {
    const lines = r.on || sessions.length ? mcpLines(r.name, r.on, r.roles, sessions) : [];
    return (
      <section key={r.name} aria-label={r.name} className="px-card flex flex-col gap-3 p-3">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
            <h3 className="m-0 truncate text-[18px] leading-7 font-bold">{r.name}</h3>
            <span className="truncate font-mono text-[14px] leading-5 text-text-secondary">{r.kind}{(r.kept ? "node" : r.detail) && ` · ${r.kept ? "node" : r.detail}`}</span>
            {(r.here || !r.kept) && <span className="text-[13px] leading-5 text-text-secondary">{r.source}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label={`${r.name} in ${project.name}`} className="flex gap-2">
              <Button variant="quiet" small on={!r.on} aria-pressed={!r.on} disabled={busy === r.name} onClick={() => void setOn(r, false)}>Not used here</Button>
              <Button variant="quiet" small on={r.on} aria-pressed={r.on} disabled={busy === r.name} onClick={() => r.here && !needsDownload(r) ? void setOn(r, true) : setAsk(r)}>Used here</Button>
            </div>
            {r.kept && newest[r.name] && newest[r.name] !== r.kept && <Button variant="ghost" small disabled={busy === r.name} onClick={() => setUp(r)}>{busy === r.name ? "Updating…" : `Update to ${newest[r.name]}…`}</Button>}
            {r.kept && <Button variant="ghost" small disabled={busy === r.name} onClick={() => setUn(r)}>{busy === r.name ? "Working…" : "Uninstall…"}</Button>}
            {!r.here && !r.kept && <Button variant="ghost" small onClick={() => setDrop(r)}>Remove…</Button>}
          </div>
        </div>
        {r.on && (
          <div className="flex flex-col gap-2">
            <span className={label}>People who may use it</span>
            <div role="group" aria-label={`People who may use ${r.name}`} className="flex flex-wrap gap-2">
              {roles.map((p) => {
                const chosen = r.roles.includes(p.id);
                return <Button key={p.id} variant="quiet" small on={chosen} aria-pressed={chosen} disabled={busy === r.name} onClick={() => void toggle(r, p.id)}><RoleMark roleId={p.id} size={20} />{p.person || p.name}</Button>;
              })}
            </div>
          </div>
        )}
        <div className="flex flex-col gap-1">
          {r.kept && <span className="flex items-center gap-2 text-[13px] leading-5 text-text-secondary"><Glyph state="done" size={14} />Kept in Kona, version {r.kept}{newest[r.name] === r.kept && ", the newest"}</span>}
          {moved[r.name] && <span className="flex items-center gap-2 text-[13px] leading-5 text-text-secondary"><Glyph state="done" size={14} />{moved[r.name]}</span>}
          {r.on && !r.here && !r.kept && <span className="flex items-center gap-2 text-[13px] leading-5 font-bold text-state-waiting"><Glyph state="waiting" size={14} />{project.name} does not have it itself: it runs from the copy Kona kept</span>}
          {r.on && r.roles.length === 0 && <span className="flex items-center gap-2 text-[13px] leading-5 font-bold text-state-waiting"><Glyph state="waiting" size={14} />No one can use it yet</span>}
          {r.on && r.roles.length > 0 && lines.length === 0 && <span className="flex items-center gap-2 text-[13px] leading-5 text-text-secondary"><Glyph state="idle" size={14} />No open conversation uses it yet</span>}
          {lines.map((l) => <span key={l.roleId} className={`flex items-center gap-2 text-[13px] leading-5 ${LINE[l.state].bad ? "font-bold text-state-left" : "text-text-secondary"}`}><Glyph state={LINE[l.state].glyph} size={14} />{LINE[l.state].text(who(l.roleId))}</span>)}
        </div>
      </section>
    );
  };

  return (
    <div role="group" aria-label="MCP tools" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4 border-b-2 border-line-strong pb-3">
        <h2 className="m-0 flex items-baseline gap-3 text-[22px] leading-8 font-bold">MCP tools<span className="text-[15px] font-normal text-text-tertiary">{rows?.length ?? 0}</span>
          <Help title="MCP tools">
            <p className="m-0">An MCP tool is a small program that gives a person new abilities, for example shadcn's search for components. Kona lists every tool it has found in any project.</p>
            <p className="m-0">A tool does nothing in {project.name} until you switch it on here, and then only the people you tick can use it. Switching it off keeps your ticks.</p>
            <p className="m-0">A change reaches new conversations. One that is already open keeps what it started with. To add a web address, press “Add a web address”. For a program, ask a person to run claude mcp add, or write it in the project's .mcp.json file.</p>
            <p className="m-0">“Remove” only takes a tool off Kona's list; nothing is uninstalled. “Uninstall” erases the copy Kona kept.</p>
            <p className="m-0">A tool that starts from an npm package is downloaded into Kona's own folder when you first switch it on, one copy for every project. Kona then tells you when a newer version exists, and “Update” switches to it only after the new one has started.</p>
          </Help>
        </h2>
        <div className="flex items-center gap-3">
        <Button variant="quiet" small onClick={() => setAdding({ name: "", url: "", busy: false })}>Add a web address</Button>
        {outdated.length > 1 && <Button variant="quiet" small disabled={busy !== null} onClick={() => setUpAll(true)}>{busy !== null ? "Updating…" : `Update all (${outdated.length})…`}</Button>}
        </div>
      </div>
      {toMove.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span className="flex min-w-[12rem] flex-1 items-start gap-2 text-[13px] leading-5 font-bold text-state-waiting"><Glyph state="waiting" size={14} />{toMove.map((r) => r.name).join(", ")} {toMove.length === 1 ? "still starts" : "still start"} from a copy outside Kona</span>
          <Button variant="quiet" small disabled={busy !== null} onClick={() => setMoveAll(true)}>{busy !== null ? "Downloading…" : "Move into Kona…"}</Button>
        </div>
      )}
      {rows === null && <p className="m-0 text-[14px] leading-5 text-text-tertiary">Looking…</p>}
      {rows?.length === 0 && !error && <p className="m-0 text-[14px] leading-5 text-text-secondary">None found yet.</p>}
      {sorted?.map(card)}
      {adding && (
        <Confirm title="Add a web address" confirmLabel="Add it" busy={adding.busy} disabled={!adding.name.trim() || !adding.url.trim()} onConfirm={() => void addWeb()} onCancel={() => setAdding(null)}>
          <label className="flex flex-col gap-2"><span className={label}>Name</span><input value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} placeholder="notion" aria-label="Name" className="h-12 min-w-0 px-2 text-[15px] text-text placeholder:text-text-tertiary" /></label>
          <label className="flex flex-col gap-2"><span className={label}>Address</span><input value={adding.url} onChange={(e) => setAdding({ ...adding, url: e.target.value })} placeholder="https://mcp.example.com/mcp" aria-label="Address" className="h-12 min-w-0 px-2 font-mono text-[15px] text-text placeholder:text-text-tertiary" /></label>
          <p className="m-0">Kona asks Claude Code to add it for this account, so it shows here in every project, off until you switch it on. If it needs a sign-in, open Claude Code in the project folder, type /mcp, pick it and choose Authenticate.</p>
        </Confirm>
      )}
      {ask && (
        <Confirm title={`Use ${ask.name} in ${project.name}?`} confirmLabel={needsDownload(ask) ? "Download and use it" : "Use it here"} onConfirm={() => { const r = ask; setAsk(null); void (needsDownload(r) ? useIt(r) : setOn(r, true)); }} onCancel={() => setAsk(null)}>
          {needsDownload(ask) && <p className="m-0">Kona downloads the package “{ask.package}” once, into its own folder, and checks that it starts. Every project then runs that one copy, so no project needs its own. It can take a minute. If it does not start, nothing changes.</p>}
          {!ask.here && <p className="m-0">{project.name} does not have “{ask.name}” itself. Kona kept a copy of how to start it, and if you switch it on, {project.name} runs that copy.</p>}
          <p className="m-0">It brings tools of its own that this project never chose. Switch it on only if you meant to.</p>
        </Confirm>
      )}
      {moveAll && (
        <Confirm title="Move these tools into Kona?" confirmLabel="Download them" onConfirm={() => { setMoveAll(false); void moveIn(); }} onCancel={() => setMoveAll(false)}>
          <p className="m-0">Kona downloads each of them once, into its own folder, and checks that each starts: {toMove.map((r) => r.name).join(", ")}. Every project then runs those copies.</p>
          <p className="m-0">It can take a minute for each. One that does not start stays as it was.</p>
        </Confirm>
      )}
      {up && (
        <Confirm title={`Update ${up.name} to ${newest[up.name]}?`} confirmLabel="Update it" onConfirm={() => { const r = up; setUp(null); void updateIt(r); }} onCancel={() => setUp(null)}>
          <p className="m-0">Kona downloads version {newest[up.name]} next to {up.kept} and checks that it starts. Only then does it switch. If it does not start, {up.kept} stays in use.</p>
          <p className="m-0">Conversations that are already open keep {up.kept}. A new conversation gets {newest[up.name]}.</p>
        </Confirm>
      )}
      {upAll && (
        <Confirm title={`Update ${outdated.length} tools?`} confirmLabel="Update them all" onConfirm={() => { setUpAll(false); void updateAll(); }} onCancel={() => setUpAll(false)}>
          <ul className="m-0 pl-5">{outdated.map((r) => <li key={r.name}>{r.name}: {r.kept} to {newest[r.name]}</li>)}</ul>
          <p className="m-0">Kona updates them one after the other. Each new version is downloaded next to the old one and must start before it is used. One that does not start stays on its old version.</p>
          <p className="m-0">Conversations that are already open keep what they started with.</p>
        </Confirm>
      )}
      {un && (
        <Confirm title={`Uninstall ${un.name} from Kona?`} confirmLabel="Uninstall it" danger onConfirm={() => { const r = un; setUn(null); void uninstallIt(r); }} onCancel={() => setUn(null)}>
          <p className="m-0">Kona erases its kept copy of “{un.package}” ({un.kept}) from its own folder. New conversations no longer get it from Kona. Your projects' files are not touched.</p>
          <p className="m-0">The tool stays on the list, and you can keep it again.</p>
        </Confirm>
      )}
      {drop && (
        <Confirm title="Remove this tool from the list?" confirmLabel="Remove it" danger onConfirm={() => void remove(drop)} onCancel={() => setDrop(null)}>
          <p className="m-0">“{drop.name}” is taken off Kona's list, in every project. Nothing is uninstalled. If a project or your Claude settings still have it, it comes back the next time that project looks.</p>
        </Confirm>
      )}
    </div>
  );
}
