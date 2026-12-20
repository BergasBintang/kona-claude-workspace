import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getVersion } from "@tauri-apps/api/app";
import { effortProblem, initialState, loadPlans, reducer, savePlans, type Session } from "./lib/sessions";
import { PLAIN_LINES, leftoverOverview, listAccounts, roleLabel, listProjects, accountStatus, getPersona, listRoles, roleKits, workerOverrides, withOverride, type RoleOverride, samePlace, type Account, type AddResult, type Project, type Persona, type LeftoverOverview, type Role, type RoleKit, type TicketView } from "./lib/api";
import { TopBar } from "./components/TopBar";
import { PLACES, type Place } from "./lib/places";
import { Office } from "./components/Office";
import { OfficeEditor } from "./components/OfficeEditor";
import { STANDARD, ensurePages, parseMap } from "./office/map";
import type { OfficeMap } from "./office/engine/types";
import { Sheet, type Guard } from "./components/Sheet";
import { PageTray, type TrayItem } from "./components/PageTray";
import { MAX_KEPT, drawOrder, keepAdd, keepRemove, pageKey, parseKey } from "./lib/pages";
import { busyOf } from "./lib/pagebusy";
import { Confirm } from "./components/Confirm";
import { finishedByProject, officeLooks, looksSignature, waitingByProject } from "./lib/office";
import { Hello, WelcomeBar } from "./components/Hello";
import { ReleaseNotes } from "./components/ReleaseNotes";
import { AddProject } from "./components/AddProject";
import { PERSON_TABS, PersonSheet, type PersonTab } from "./components/PersonSheet";
import type { Attached } from "./components/Chat";
import { Files } from "./components/Files";
import { Mockups } from "./components/Mockups";
import { Kit } from "./components/Kit";
import { Costs } from "./components/Costs";
import { Board } from "./components/Board";
import { Meeting, MEETING_TABS, type MeetingTab } from "./components/Meeting";
import { useMeetings } from "./lib/usemeeting";
import { holdsSeats, seatedOf } from "./lib/meetingrun";
import cats from "./office/cats.json";
import { Worktrees } from "./components/Worktrees";
import { Leftovers } from "./components/Leftovers";
import { BRAIN_TABS, BrainPlace, type BrainTab } from "./components/brain/Brain";
import { SERVERS_TABS, ServersPage, type ServersTab } from "./components/ServersPage";
import { GeneralSettings } from "./components/Settings";
import { ProjectSettings } from "./components/ProjectSettings";
import { BOARD_TABS, type BoardView } from "./components/Board";
import { SETTINGS_TABS, WorkerSettings, type SettingsTab } from "./components/WorkerSettings";
import { groupNames } from "./lib/groups";
import { Toasts } from "./components/Toasts";
import { Tips } from "./components/Tips";
import { CloseAsk } from "./components/CloseAsk";
import { computerSkills, defaultRoleKit } from "./lib/api";
import { useFreshSkills } from "./lib/newskills";
import { toastFail, toastOk } from "./lib/toast";
import { autoNoteOn, buildDigest, writeSessionNote } from "./lib/brain/summary.ts";
import { localDate, redact } from "./lib/brain/text.ts";
import { loadZoom, stepZoom } from "./lib/zoom";
import { checkForUpdate } from "./lib/update";
import { useSyncTick } from "./lib/sync";
import { sendToSession } from "./lib/send";
import { UpdateCard } from "./components/UpdateCard";
import { mcpPeople } from "./lib/mcpstatus";
import { mcpStatusSave, getSettings, earlierSessions, HISTORY_PAGE, projectClaim, projectRelease, projectsTaken, saveNote, wantedRemove, officeSay, officeMapLoad, officeMapSave, officeMapReset, mockupTicketDraft, type Earlier } from "./lib/api";

const remembered = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const remember = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* the choice is just not kept */ } };

/** the chair each person takes at the meeting table: their place in the cat sheet */
const SEAT_OF: Record<string, number> = Object.fromEntries((cats as { rows: { id: string }[] }).rows.map((r, i) => [r.id, i]));

export default function App() {
  const [state, dispatch] = useReducer(reducer, undefined, () => ({ ...initialState, plans: loadPlans() }));
  if (import.meta.env.DEV) (window as unknown as { __konaDispatch: typeof dispatch }).__konaDispatch = dispatch; // for the test drivers in the dev window only
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [projectId, setProjectId] = useState<string | null>(remembered("kona.project"));
  const [baseRoles, setRoles] = useState<Role[]>([]); // each person's own setting; `roles` below is the same people as the open project sees them (decision 121)
  const [overrides, setOverrides] = useState<{ folder: string; all: Record<string, RoleOverride> }>({ folder: "", all: {} });
  const [persona, setPersona] = useState<Persona | null>(null);
  const [lo, setLo] = useState<LeftoverOverview>({ items: [], sessions: [] }); // what sessions started and left behind
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountsReady, setAccountsReady] = useState(false); // the welcome page needs the accounts, or every project looks accountless
  const [helloNote, setHelloNote] = useState<string | null>(null); // why the welcome page came back
  const [taken, setTaken] = useState<string[]>([]); // the projects another Kona window has open (they cannot be opened here)
  const [lastAccount, setLastAccount] = useState(remembered("kona.account") ?? ""); // the account used last
  const [place, setPlace] = useState<Place>("office"); // the page open in the sheet over the office; "office" means no page
  const sheetGuard = useRef<Guard | null>(null); // the open sheet, which asks before anything that would throw away unsaved text
  const [greeted, setGreeted] = useState(false); // the welcome page comes first on every launch
  const [welcomeView, setWelcomeView] = useState<"home" | "add" | "settings" | "releases">("home"); // what the welcome page shows: the projects, Add a project, the settings of Kona, or the release notes
  // the account of a project, or null when it has none (or its account was removed): then nothing starts until the owner picks one on the welcome page
  const accountOf = (p: Project | null | undefined) => (p?.account && accounts.some((a) => a.id === p.account) ? p.account : null);
  const NO_ACCOUNT = "This project has no account yet. Click the Kona mark and choose one.";
  const [person, setPerson] = useState<string | null>(null); // the person whose sheet is open (a role id): what a click on a cat opens
  const [tabs, setTabs] = useState<Record<string, PersonTab>>({}); // the tab each person's sheet shows (a minimized sheet keeps its own)
  const tab: PersonTab = (person && tabs[person]) || "chat";
  const setTab = (t: PersonTab) => { if (person) setTabs((m) => ({ ...m, [person]: t })); };
  const [kept, setKept] = useState<string[]>([]); // every page that is alive, the shown one and the minimized ones, in the order they were opened (decision 95): only an X ends one
  const keptRef = useRef<string[]>([]);
  keptRef.current = kept;
  useEffect(() => { setKept([]); }, [projectId]); // the open pages belong to the project that is open
  const guards = useRef<Record<string, Guard | null>>({}); // each sheet, shown or minimized, so it can be asked before it is closed
  const [keptAsk, setKeptAsk] = useState<{ reasons: string[]; go: () => void } | null>(null); // minimized pages that are still going, when the owner goes home
  const [brainTab, setBrainTab] = useState<BrainTab>("map");
  const [meetingTab, setMeetingTab] = useState<MeetingTab>("discuss");
  const [boardView, setBoardViewState] = useState<BoardView>(() => { try { return localStorage.getItem("kona.board.view") === "flow" ? "flow" : "kanban"; } catch { return "kanban"; } });
  const setBoardView = (v: BoardView) => { setBoardViewState(v); try { localStorage.setItem("kona.board.view", v); } catch { /* the page works without it */ } };
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("project");
  const [serversTab, setServersTab] = useState<ServersTab>("connections");
  const [fileTarget, setFileTarget] = useState<{ path: string; n: number } | null>(null); // a file the terminal asked to see in Files
  const [personError, setPersonError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<Record<string, true>>({}); // sessions the owner put away with New conversation: they stay in the list of what ran, but are not shown with the person
  const [kits, setKits] = useState<Record<string, RoleKit>>({}); // what each role may use in the open project (its skills and connectors)
  // the toasts at the bottom right (lib/toast.ts): a notice, or a failure; drawn by <Toasts />
  const setNotice = (t: string | null) => { if (t) toastOk(t); };
  const failNotice = toastFail;
  const [officeMap, setOfficeMap] = useState<OfficeMap>(STANDARD); // the office of the open project: its own map, or the standard one
  const [ownMap, setOwnMap] = useState(false); // the project has a map of its own
  const told = useRef(new Set<string>()); // the projects whose office was told about missing pieces in this run (once is enough)
  const [brokenMap, setBrokenMap] = useState<string | null>(null); // why the project's map file could not be used (the standard office is shown, the file is left alone)
  const [editing, setEditing] = useState(false); // the Edit the office screen
  const [version, setVersion] = useState("");
  // the latest of these, for the listener below (it is set up once, so it cannot read them from the render)
  const live = useRef({ state, projects, roles: baseRoles });
  live.current = { state, projects, roles: baseRoles };
  const noting = useRef(new Set<string>());
  const [earlier, setEarlier] = useState<Earlier[]>([]); // sessions Claude Code saved earlier, for History
  const [earlierTotal, setEarlierTotal] = useState(0); // how many conversations this person has in this project in all (History shows the newest ones, 30 at a time)
  const [historyAsk, setHistoryAsk] = useState<{ key: string; limit: number }>({ key: "", limit: HISTORY_PAGE }); // how many History asked for, for one project and person

  // the window size (100, 90, 80 percent) and the keys for it; the window itself never scrolls
  useEffect(() => {
    loadZoom();
    const keys = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey) return;
      if (e.key === "-" || e.key === "_") { e.preventDefault(); stepZoom(-1); }
      else if (e.key === "=" || e.key === "+") { e.preventDefault(); stepZoom(1); }
      else if (e.key === "0") { e.preventDefault(); stepZoom(0); }
    };
    // a reload (Ctrl+R, Ctrl+Shift+R, F5) makes the page forget the conversations that are still running behind it: kept for the developer's window only
    const noReload = (e: KeyboardEvent) => { if (!import.meta.env.DEV && (e.key === "F5" || (e.ctrlKey && e.key.toLowerCase() === "r"))) e.preventDefault(); };
    window.addEventListener("keydown", noReload);
    // the page's own right-click menu has a Refresh in it: left out of the installed app except where text is edited (copy and paste)
    const noMenu = (e: MouseEvent) => { if (!import.meta.env.DEV && !(e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]"))) e.preventDefault(); };
    window.addEventListener("contextmenu", noMenu);
    const stay = () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); };
    window.addEventListener("keydown", keys);
    window.addEventListener("scroll", stay);
    return () => { window.removeEventListener("keydown", noReload); window.removeEventListener("contextmenu", noMenu); window.removeEventListener("keydown", keys); window.removeEventListener("scroll", stay); };
  }, []);

  // a few seconds after start, look for a newer version (if the owner has not turned that off); offline or a failure stays quiet
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => { getSettings().then((s) => { if (live && s.check_updates) void checkForUpdate(false); }).catch(() => {}); }, 6000);
    return () => { live = false; clearTimeout(t); };
  }, []);


  // messages that waited for an answer go as soon as the person is ready again (one at a time, in order); this lives here, not in the chat, so it works with the page closed or minimized
  const sendingQueue = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const id of state.order) {
      const s = state.sessions[id];
      if (!s || s.run !== "ready" || s.queue.length === 0 || sendingQueue.current.has(id)) continue;
      const next = s.queue[0];
      sendingQueue.current.add(id);
      dispatch({ type: "queue-remove", sessionId: id, id: next.id });
      void sendToSession(dispatch as (a: unknown) => void, id, next.text, next.images).finally(() => sendingQueue.current.delete(id));
    }
  }, [state]);

  // a second Kona window changed one of the shared lists: read it again (see lib/sync.ts)
  const syncProjects = useSyncTick("projects"), syncRoles = useSyncTick("roles"), syncAccounts = useSyncTick("accounts"), syncVoice = useSyncTick("voice");
  useEffect(() => { if (syncProjects) listProjects().then(setProjects).catch(() => {}); }, [syncProjects]);
  useEffect(() => { if (syncRoles) listRoles().then(setRoles).catch(() => {}); }, [syncRoles]);
  useEffect(() => { if (syncAccounts) listAccounts().then(setAccounts).catch(() => {}); }, [syncAccounts]);
  useEffect(() => { if (syncVoice) getPersona().then(setPersona).catch(() => {}); }, [syncVoice]);

  useEffect(() => {
    getVersion().then(setVersion).catch(() => {});
    listProjects().then(setProjects).catch(() => setProjects([]));
    listRoles().then(setRoles).catch(() => setRoles([]));
    getPersona().then(setPersona).catch(() => setPersona(null));
    listAccounts().then((a) => { setAccounts(a); setAccountsReady(true); }).catch(() => { setAccounts([]); setAccountsReady(true); });
    // every message from every running `claude`, forwarded by the Rust core
    const un = listen<{ sessionId: string; record: unknown }>("session-event", (e) => {
      dispatch({ type: "event", sessionId: e.payload.sessionId, record: e.payload.record });
      // a session that ends writes its own note into the brain (unless the owner turned that off); a turn of a meeting does not: the minutes are the record
      if ((e.payload.record as { type?: string })?.type === "kona/exited" && autoNoteOn() && !meetingIdsRef.current.has(e.payload.sessionId)) void noteSession(e.payload.sessionId, false);
    });
    return () => { void un.then((f) => f()); };
  }, []);

  // Write a note about a session into the project's brain, with one cheap Haiku call (see lib/brain/summary.ts).
  const noteSession = async (id: string, manual: boolean) => {
    const { state: st, projects: ps, roles: rs } = live.current;
    const s = st.sessions[id];
    if (!s || s.turns < 1 || noting.current.has(id)) return;
    const p = ps?.find((x) => samePlace(x.folder, s.folder));
    if (!p) return;
    noting.current.add(id);
    try {
      // the plan's rule for background work: a note is written when no other session is busy (it uses the plan too), checking every 8 seconds for up to 4 minutes
      for (let i = 0; i < 30 && Object.values(live.current.state.sessions).some((x) => x.id !== id && x.run === "working"); i++) await new Promise((r) => setTimeout(r, 8000));
      const r = await writeSessionNote({ projectId: p.id, folder: p.folder, sessionId: id, workDir: s.workDir, accountId: s.accountId, roleId: s.roleId, roleName: rs.find((x) => x.id === s.roleId)?.name, ticketId: s.ticketId, sessionTitle: s.title });
      setNotice(r.existing ? `There is already a note about this session: “${r.title}”.` : `Wrote a note about the session: “${r.title}”. Find it in Brain.`);
    } catch (e) {
      if (manual) setNotice(`Could not write the note: ${String(e)}`);
    } finally { noting.current.delete(id); }
  };

  const project = useMemo(() => projects?.find((p) => p.id === projectId) ?? projects?.[0] ?? null, [projects, projectId]);
  const folderHere = project?.folder ?? "";
  useEffect(() => { if (!folderHere) return; let on = true; workerOverrides(folderHere).then((all) => on && setOverrides({ folder: folderHere, all })).catch(() => on && setOverrides({ folder: folderHere, all: {} })); return () => { on = false; }; }, [folderHere, syncRoles]);
  const roles = useMemo(() => { const mine = overrides.folder === folderHere ? overrides.all : {}; return baseRoles.map((r) => withOverride(r, mine[r.id])); }, [baseRoles, overrides, folderHere]);
  live.current = { state, projects, roles };
  // the skills that come with Kona and this project does not have yet: the new ones among them are counted on the Skills tab of every person (decision 114)
  const [builtinSkills, setBuiltinSkills] = useState<string[] | null>(null);
  useEffect(() => {
    if (!project || !accountsReady) { setBuiltinSkills(null); return; }
    let live = true;
    computerSkills(accountOf(project), project.folder).then((l) => { if (live) setBuiltinSkills(l.filter((s) => s.source === "builtin").map((s) => s.name)); }).catch(() => { if (live) setBuiltinSkills(null); });
    return () => { live = false; };
  }, [project?.id, project?.folder, accountsReady, greeted, kits]); // eslint-disable-line react-hooks/exhaustive-deps -- read again on entering the project and whenever a person's skills change
  // and each person's starting tree: the skills Kona planned for them that they do not have (the banner over their tree is about these)
  const [startKits, setStartKits] = useState<Record<string, RoleKit>>({});
  useEffect(() => {
    if (!project || roles.length === 0) { setStartKits({}); return; }
    let live = true;
    Promise.all(roles.map((r) => defaultRoleKit(r.id).then((k) => [r.id, k] as const).catch(() => null))).then((all) => { if (live) setStartKits(Object.fromEntries(all.filter((x): x is readonly [string, RoleKit] => x !== null))); });
    return () => { live = false; };
  }, [project?.id, roles]); // eslint-disable-line react-hooks/exhaustive-deps
  const startMissing = useMemo(() => Object.fromEntries(roles.filter((r) => r.id in kits && r.id in startKits).map((r) => [r.id, startKits[r.id].skills.filter((n) => !kits[r.id].skills.includes(n))])) as Record<string, string[]>, [roles, kits, startKits]);
  const freshSkills = useFreshSkills(builtinSkills === null ? null : [...new Set([...builtinSkills, ...Object.values(startMissing).flat()])]);
  /** how many new skills a person has to look at: the ones Kona has that the project lacks (everybody sees those) and the ones their own starting tree holds that they do not have */
  const freshFor = (roleId: string) => freshSkills.filter((n) => (builtinSkills ?? []).includes(n) || (startMissing[roleId] ?? []).includes(n)).length;
  // what each role may use in this project (its skills and connectors) is kept in the project, so it is read again whenever the project changes
  useEffect(() => {
    if (!project) { setKits({}); return; }
    let live = true;
    roleKits(project.folder).then((k) => { if (live) setKits(k); }).catch(() => { if (live) setKits({}); });
    return () => { live = false; };
  }, [project?.folder, greeted]); // eslint-disable-line react-hooks/exhaustive-deps -- also read again on entering the project, in case a kit was changed on disk meanwhile
  // the office of a project is kept in the project (.kona/office-map.json); a project with none, or with one that cannot be read, shows the standard office and its file is left as it is
  useEffect(() => {
    setEditing(false);
    setBrokenMap(null);
    if (!project) { setOfficeMap(STANDARD); setOwnMap(false); return; }
    let live = true;
    officeMapLoad(project.folder).then((text) => {
      if (!live) return;
      if (text == null) { setOfficeMap(STANDARD); setOwnMap(false); return; }
      const r = parseMap(text);
      if ("map" in r) {
        // a saved office that lacks a person's desk or a piece that opens a screen gets them put back (in memory; the file changes when the owner saves in Edit the office), and the owner is told once
        const e = ensurePages(r.map);
        setOfficeMap(e.map); setOwnMap(true);
        if ((e.added.length || e.failed.length) && !told.current.has(project.id)) {
          told.current.add(project.id);
          setNotice(e.failed.length ? `This project's office lacks things that open screens and some could not be placed: ${e.failed.join(" ")} Open Edit the office to fix it.` : `This project's office lacked ${e.added.join(", ")}, so they were put back. Open Edit the office and Save to keep them, and move them where you like.`);
        }
      }
      else { setOfficeMap(STANDARD); setOwnMap(false); setBrokenMap(r.error); setNotice(`The office map of this project could not be read (${r.error}), so the standard office is shown. The file was not touched.`); }
    }).catch((e) => { if (live) { setOfficeMap(STANDARD); setOwnMap(false); setBrokenMap("the file could not be opened"); setNotice(`The office map of this project could not be opened (${String(e)}), so the standard office is shown. The file was not touched.`); } });
    return () => { live = false; };
  }, [project?.folder]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!greeted || place !== "office") setEditing(false); }, [greeted, place]); // going anywhere else closes the editor (it asked first if there was something unsaved)
  const [seen, setSeen] = useState<Record<string, number>>({}); // for each session, how many turns the owner has seen: "Finish" over a cat stays until the owner opens that person's chat
  const looksSig = looksSignature(state, seen);
  const looks = useMemo(() => officeLooks(project, state, seen), [project, looksSig]); // eslint-disable-line react-hooks/exhaustive-deps
  const attention = useMemo(() => state.order.filter((id) => state.sessions[id].run === "waiting" && (!project || samePlace(state.sessions[id].folder, project.folder))).length, [state, project]); // only this project's, like the leftovers
  // one project is open in one window at a time: the welcome page asks which are taken (every 2 seconds, only while it is shown), and a window that is back on it lets go of its project
  useEffect(() => {
    if (greeted) return;
    let live = true;
    const look = () => projectsTaken().then((t) => { if (live) setTaken((cur) => (cur.join("|") === t.join("|") ? cur : t)); }).catch(() => {});
    void projectRelease().catch(() => {}).then(look);
    const t = setInterval(look, 2000);
    return () => { live = false; clearInterval(t); };
  }, [greeted]);
  const openProject = async (id: string) => {
    try { await projectClaim(id); } catch (e) { setHelloNote(String(e)); projectsTaken().then(setTaken).catch(() => {}); return; }
    pickProject(id); setHelloNote(null); setGreeted(true); setPlace("office");
  };
  const pickProject = useCallback((id: string) => { setProjectId(id); remember("kona.project", id); setPerson(null); setKept([]); }, []);
  // do a move that leaves the sheet's page (home, another page from the top bar), asking first if the page holds text that was not sent or saved
  // the page shown, and the moves that put it away: minimize keeps it alive in the tray, close ends it (decision 95)
  const shownKey = pageKey(place, person);
  // every shown page is alive (the effect below makes sure of it), so minimizing only hides it: it keeps its chip in the tray
  const keepShown = () => { setPlace("office"); setPerson(null); };
  useEffect(() => { if (shownKey && !keptRef.current.includes(shownKey)) { keptRef.current = [...keptRef.current, shownKey]; setKept((k) => (k.includes(shownKey) ? k : [...k, shownKey])); } }, [shownKey]);
  // a page is made alive when it is opened; refused (with a word) when MAX_KEPT pages are alive already, since each one uses memory
  const tryOpen = useCallback((key: string): boolean => {
    const r = keepAdd(keptRef.current, key);
    if (!r.ok) { setNotice(`${MAX_KEPT} pages are open already. Close one in the tray first: each page that stays open uses memory.`); return false; }
    keptRef.current = r.kept; setKept(r.kept);
    return true;
  }, []);
  // do a move that ends the visit to Kona's pages (home): the sheet asks first if the page would lose something (typed text, a running program) and then the owner minimizes it or closes it
  const leave = (go: () => void) => {
    if (!sheetGuard.current) { go(); return; }
    sheetGuard.current.leave((how) => { if (how === "minimize") keepShown(); go(); });
  };
  const endPage = (key: string) => { setKept((k) => keepRemove(k, key)); if (key === shownKey) { setPlace("office"); setPerson(null); } }; // the page is closed (the sheet itself already asked, if it had to)
  const closeKept = (key: string) => { // the X of a chip in the tray: the page is asked first, as it would be on its own sheet
    const g = guards.current[key];
    if (g) g.leave((how) => { if (how === "close") endPage(key); }, false); else endPage(key);
  };
  // show a page by its key (a chip of the tray): the page shown now stays alive in the tray, so nothing is asked and nothing is lost
  const showKey = (key: string) => {
    const ref = parseKey(key);
    if (!ref || key === shownKey) return;
    if (ref.kind === "place") { setPerson(null); setPlace(ref.id as Place); } else { setPlace("office"); setPerson(ref.id); }
  };
  // going home or to another project ends the minimized pages too: asked once when one of them is still going
  const endKept = (go: () => void) => {
    const reasons = kept.map((k) => busyOf(k)).filter((r): r is string => !!r);
    if (reasons.length > 0) { setKeptAsk({ reasons, go: () => { setKept([]); go(); } }); return; }
    setKept([]); go();
  };
  // the office's actions keep one identity, so the office does not redraw for a reason it cannot see
  const openPlace = useCallback((p: Place) => { if (!tryOpen(`place:${p}`)) return; setPerson(null); setPlace(p); }, [tryOpen]);
  const projectRef = useRef(project);
  const heldRef = useRef<Record<string, boolean>>({}); // the people the open meeting holds at its table
  const meetingIdsRef = useRef<Set<string>>(new Set()); // every session a meeting started: they are not a person's own conversations
  const meetingIds = { has: (id: string) => meetingIdsRef.current.has(id) };
  projectRef.current = project;
  // a click on a person opens their sheet, on the chat
  const openPerson = useCallback((roleId: string) => {
    const key = `person:${roleId}`, had = keptRef.current.includes(key);
    if (!tryOpen(key)) return;
    setPlace("office"); setPerson(roleId); setPersonError(null);
    if (!had) setTabs((m) => ({ ...m, [roleId]: "chat" }));
  }, [tryOpen]);
  // a person does one thing at a time in a project (decision 62): why a new conversation with them is refused, or null when they are free (the core refuses too, whatever asks)
  // `own` is the meeting itself asking for a turn: it may use the people it holds at the table; anybody else may not
  const busyMessage = (roleId: string | null, own = false): string | null => {
    const p = projectRef.current, st = live.current.state, r = live.current.roles.find((x) => x.id === roleId);
    if (!own && roleId && heldRef.current[roleId] !== undefined) return `${r?.person || "This person"} is in a meeting. Finish it, or start a new one, on the Meeting page before starting anything else.`;
    const s = roleId && p ? st.order.map((id) => st.sessions[id]).find((x) => x.roleId === roleId && x.run !== "ended" && samePlace(x.folder, p.folder)) : undefined;
    if (!s) return null;
    const who = r?.person || "This person";
    return `${who} is busy: ${s.ticketId ? `working on ${s.ticketId}` : "a conversation is open"} in this project. Click ${who} in the office to open it, or end it, before starting another.`;
  };
  const names = useMemo(() => Object.fromEntries(roles.map((r) => [r.id, roleLabel(r)])), [roles]);
  // the conversation shown with a person: their latest session in this project that the owner did not put away
  const sessionOf = (roleId: string | null): Session | null => (roleId && project ? state.order.map((id) => state.sessions[id]).filter((s) => !meetingIds.has(s.id) && s.roleId === roleId && samePlace(s.folder, project.folder) && !dismissed[s.id]).pop() ?? null : null);
  /** the open and ended conversations of this project, oldest first (the MCP section of the Access page reads what each started) */
  const projectSessions = (): Session[] => (project ? state.order.map((id) => state.sessions[id]).filter((s) => samePlace(s.folder, project.folder)) : []);
  // A worker's `list_connections` says how each tool server started in each person's open conversation. Claude Code tells only this window, so the window keeps it for the
  // board's tool server in a small file for each project (decision 107). Written when it changes; a project whose conversations all ended is written as empty once.
  const saidMcp = useRef(new Map<string, { folder: string; json: string }>());
  useEffect(() => {
    const keyOf = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
    const all = state.order.map((id) => state.sessions[id]);
    const folders = new Map<string, string>();
    for (const s of all) folders.set(keyOf(s.folder), s.folder);
    for (const [k, v] of saidMcp.current) if (!folders.has(k)) folders.set(k, v.folder);
    for (const [k, folder] of folders) {
      const people = mcpPeople(all.filter((s) => keyOf(s.folder) === k));
      const json = JSON.stringify(people);
      if (saidMcp.current.get(k)?.json === json || (!saidMcp.current.has(k) && people.length === 0)) continue;
      saidMcp.current.set(k, { folder, json });
      mcpStatusSave(folder, people).catch(() => {}); // not a project of Kona's: nothing to tell (a worker there reads "not known just now")
    }
  }, [state.sessions, state.order]);
  const shown = sessionOf(person);
  const current = shown; // (the account of the conversation that is open, for the plan bars)
  useEffect(() => { if (person && tab === "chat" && shown && seen[shown.id] !== shown.turns) setSeen((s) => ({ ...s, [shown.id]: shown.turns })); }, [person, tab, shown?.id, shown?.turns]); // eslint-disable-line react-hooks/exhaustive-deps

  const added = (r: AddResult) => {
    setProjects((cur) => [...(cur ?? []), r.project]);
    void projectClaim(r.project.id).catch(() => {}); // a project that was just added is open in this window
    pickProject(r.project.id);
    setGreeted(true);
    setWelcomeView("home");
    setNotice(r.hidden_folder ? `Added ${r.project.name}. A hidden folder for Kona's notes is inside it${r.git_ignored ? ", and Git ignores it" : ""}.` : `Added ${r.project.name}.`);
  };

  // what sessions left behind: looked at every 5 seconds, and only while there is a session to look at
  useEffect(() => {
    if (state.order.length === 0) return;
    let live = true;
    const look = () => leftoverOverview().then((o) => { if (live) setLo(o); }).catch(() => {});
    look();
    const t = setInterval(look, place === "leftovers" ? 2500 : 5000);
    return () => { live = false; clearInterval(t); };
  }, [state.order.length, place]);
  // only this project's: an item belongs here when the session that started it works in this project's folder. A program whose session cannot be told is shown everywhere, so nothing hides.
  const loHere = useMemo<LeftoverOverview>(() => {
    const mine = (sid: string) => { const s = state.sessions[sid]; return !s || !project || samePlace(s.folder, project.folder); };
    return { items: lo.items.filter((i) => mine(i.session_id)), sessions: lo.sessions.filter((x) => mine(x.id)) };
  }, [lo, state.sessions, project]);
  const leftTotal = loHere.items.filter((i) => i.left_behind && !i.ignored).length;

  // the earlier conversations of the open person: Claude Code's own transcript files of this project (and of its tickets' own copies), filed by the role the cost ledger says each one ran as (the core does
  // that); a conversation with no role on record is filed under the Secretary (the front desk), because the role of an old session was not recorded. The newest 30 are read; "Show more" asks for 30 more.
  const historyKey = `${project?.id ?? ""}/${person ?? ""}`;
  const historyLimit = historyAsk.key === historyKey ? historyAsk.limit : HISTORY_PAGE;
  // read again whenever a conversation ends or is put away (a stopped session, New conversation), not only when one starts: its file is complete only then
  const settledCount = state.order.filter((id) => state.sessions[id]?.run === "ended").length + Object.keys(dismissed).length;
  useEffect(() => {
    if (!project || !person) return;
    let live = true;
    earlierSessions(project.id, person, historyLimit).then((p) => { if (live) { setEarlier(p.items); setEarlierTotal(p.total); } }).catch(() => { if (live) { setEarlier([]); setEarlierTotal(0); } });
    return () => { live = false; };
  }, [project?.id, person, state.order.length, settledCount, historyLimit]); // eslint-disable-line react-hooks/exhaustive-deps
  const history = useMemo(() => earlier.filter((e) => !state.sessions[e.id] || dismissed[e.id]), [earlier, state.sessions, dismissed]);
  const historyMore = Math.max(0, earlierTotal - earlier.length); // conversations older than the ones read so far
  const showMoreHistory = () => setHistoryAsk({ key: historyKey, limit: historyLimit + HISTORY_PAGE });

  // Resume an earlier conversation of this person: the same session id, in the same folder. It keeps the account it was saved under: its transcript lives in that account's folder.
  const resume = async (role: Role, e: Earlier) => {
    if (!project || !persona) return;
    const busy = busyMessage(role.id);
    if (busy) { setNotice(busy); return; }
    try {
      const status = await accountStatus(e.account_id);
      if (!status.logged_in) throw new Error("The account of that conversation is not signed in. Sign in from the welcome page, under Settings.");
      await invoke<string>("start_session", { folder: project.folder, roleId: role.id, accountId: e.account_id, useVoice: persona.enabled, ticketId: e.ticket_id, brainDigest: null, model: role.model, mode: role.mode, resume: e.id }); // a conversation that ran in a ticket's own copy is resumed in that copy: Claude Code finds it only from the folder it ran in
      setDismissed((d) => { const { [e.id]: _gone, ...rest } = d; return rest; });
      setTab("chat");
    } catch (err) { setNotice(`Could not resume it: ${String(err)}`); }
  };

  // New conversation: end the open one (if it is still going) and put it away; the person is free and the chat is empty again
  const newConversation = async (s: Session) => {
    if (s.run !== "ended") await invoke("stop_session", { sessionId: s.id }).catch(() => {});
    setDismissed((d) => ({ ...d, [s.id]: true }));
    setPersonError(null);
  };

  // keep the plan readings for the next time Kona opens
  useEffect(() => { savePlans(state.plans); }, [state.plans]);

  // The first message to a person starts their session (nothing runs before it): the person's model, permissions and voice, the project's account, a digest of what the Brain knows.
  const sendFirst = async (role: Role, text: string, images: Attached[]) => {
    if (!project || !persona) return;
    setPersonError(null);
    const busy = busyMessage(role.id);
    if (busy) { setPersonError(busy); return; }
    try {
      if (/PRIVATE KEY-----/.test(text)) throw new Error(`The message holds the text of a private key. Keys stay in their files; give ${role.person || role.name} the path, never the key.`);
      const accountId = accountOf(project);
      if (!accountId) throw new Error(NO_ACCOUNT);
      const status = await accountStatus(accountId);
      if (!status.logged_in) throw new Error("That account is not signed in. Sign in from the welcome page, under Settings.");
      const brainDigest = await buildDigest(project.id, { roleId: role.id, roleName: role.name });
      const id = await invoke<string>("start_session", { folder: project.folder, roleId: role.id, accountId, useVoice: persona.enabled, ticketId: null, brainDigest, model: role.model, mode: role.mode, resume: null });
      setLastAccount(accountId); remember("kona.account", accountId);
      dispatch({ type: "user-sent", sessionId: id, text, images: images.map((i) => i.url) });
      await invoke("send_message", { sessionId: id, text, images: images.map((i) => ({ media_type: i.mediaType, data: i.data })) });
    } catch (e) { setPersonError(effortProblem(String(e), role.model, role.effort)); }
  };

  // Start a session from a ticket card: the role's model, mode and account, the voice as set, and the ticket told to Claude.
  // `anyway` is the owner's choice to start a ticket whose earlier tickets are not finished (decision 115); Kona refuses it otherwise
  const startTicket = async (t: TicketView, anyway = false) => {
    if (!project || !persona) return;
    const role = roles.find((r) => r.id === t.role);
    if (!role) throw new Error("Choose a role for this ticket first");
    const busy = busyMessage(role.id);
    if (busy) throw new Error(busy);
    const accountId = accountOf(project);
    if (!accountId) throw new Error(NO_ACCOUNT);
    const status = await accountStatus(accountId);
    if (!status.logged_in) throw new Error("That account is not signed in. Sign in from the welcome page, under Settings.");
    const brainDigest = await buildDigest(project.id, { roleId: role.id, roleName: role.name, ticketId: t.id });
    const id = await invoke<string>("start_session", { folder: project.folder, roleId: role.id, accountId, useVoice: persona.enabled, ticketId: t.id, brainDigest, model: role.model, mode: role.mode, resume: null, startAnyway: anyway });
    setLastAccount(accountId); remember("kona.account", accountId);
    const text = `Start on ticket ${t.id}: ${t.title}.`;
    dispatch({ type: "user-sent", sessionId: id, text, images: [] });
    await invoke("send_message", { sessionId: id, text, images: [] });
    openPerson(role.id);
  };

  // Kibby and Bako, the office boys, answer through the project's account (a cheap one-shot Haiku call; the talk is not kept).
  const sayToOffice = async (who: string, history: { who: string; text: string }[], message: string) => {
    if (!project) throw new Error("Open a project first");
    const accountId = accountOf(project);
    if (!accountId) throw new Error(NO_ACCOUNT);
    const status = await accountStatus(accountId);
    if (!status.logged_in) throw new Error("That account is not signed in. Sign in from the welcome page, under Settings.");
    return officeSay(project.id, accountId, who, history, message);
  };

  // Send from the Mockups sheet: the draft of a ticket from the pins is one cheap call through the project's account
  const draftMockupTicket = async (prompt: string) => {
    if (!project) throw new Error("Open a project first");
    const accountId = accountOf(project);
    if (!accountId) throw new Error(NO_ACCOUNT);
    const status = await accountStatus(accountId);
    if (!status.logged_in) throw new Error("That account is not signed in. Sign in from the welcome page, under Settings.");
    return mockupTicketDraft(project.id, accountId, prompt);
  };

  // Ask a question from the Brain: the Secretary (general questions) takes it, in a new session in plan-only mode (it can read, not change), with the question sent at once.
  const askClaude = async (question: string) => {
    if (!project) return;
    const kupa = roles.find((r) => r.id === "secretary");
    if (!kupa) throw new Error("The Secretary is not here to answer.");
    const busy = busyMessage(kupa.id);
    if (busy) throw new Error(busy);
    const accountId = accountOf(project);
    if (!accountId) throw new Error(NO_ACCOUNT);
    const status = await accountStatus(accountId);
    if (!status.logged_in) throw new Error("That account is not signed in. Sign in from the welcome page, under Settings.");
    const brainDigest = await buildDigest(project.id, { roleId: kupa.id, roleName: kupa.name });
    const id = await invoke<string>("start_session", { folder: project.folder, roleId: kupa.id, accountId, useVoice: persona?.enabled ?? false, ticketId: null, brainDigest, model: "sonnet", mode: "plan", resume: null });
    dispatch({ type: "brain-question", sessionId: id, question });
    dispatch({ type: "user-sent", sessionId: id, text: question, images: [] });
    await invoke("send_message", { sessionId: id, text: question, images: [] });
    openPerson(kupa.id);
  };

  // Keep a session's answer to a brain question as a note (a secret-looking piece is hidden first), and take the question off the wanted list.
  const saveAnswer = async (sessionId: string, answer: string) => {
    const s = live.current.state.sessions[sessionId];
    const p = live.current.projects?.find((x) => samePlace(x.folder, s?.folder ?? ""));
    if (!s?.brainQuestion || !p) return;
    const q = s.brainQuestion;
    try {
      const base = q.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "answer";
      const id = `answer-${base}`;
      const text = `---\ntitle: ${q.slice(0, 100)}\nkind: topic\ndate: ${localDate()}\nsession: ${sessionId}\nsource: brain-ask\n---\n# ${q.slice(0, 100)}\n\n${redact(answer).text}\n`;
      await saveNote(p.id, id, text);
      void wantedRemove(p.id, q);
      dispatch({ type: "brain-question", sessionId, question: null });
      setNotice("Saved the answer to the brain.");
    } catch (e) { setNotice(`Could not save the answer: ${String(e)}`); }
  };

  // The meetings (decision 78): every turn of a person is a short session of their own, in plan mode (they look and report, nobody changes a file). The people of a meeting that is going sit at the meeting table of the office.
  // Development builds only: `kona.meeting.model` in localStorage sets the model of every turn, so a real-window test can run on the cheapest one.
  const startMeetingTurn = async (role: Role, prompt: string): Promise<string> => {
    if (!project) throw new Error("Open a project first.");
    const busy = busyMessage(role.id, true);
    if (busy) throw new Error(busy);
    const accountId = accountOf(project);
    if (!accountId) throw new Error(NO_ACCOUNT);
    const status = await accountStatus(accountId);
    if (!status.logged_in) throw new Error("That account is not signed in. Sign in from the welcome page, under Settings.");
    const brainDigest = await buildDigest(project.id, { roleId: role.id, roleName: role.name });
    let model = role.model;
    if (import.meta.env.DEV) { try { model = localStorage.getItem("kona.meeting.model") || model; } catch { /* no storage */ } }
    const id = await invoke<string>("start_session", { folder: project.folder, roleId: role.id, accountId, useVoice: false, ticketId: null, brainDigest, model, mode: "plan", resume: null });
    setLastAccount(accountId); remember("kona.account", accountId);
    dispatch({ type: "user-sent", sessionId: id, text: prompt, images: [] });
    await invoke("send_message", { sessionId: id, text: prompt, images: [] });
    return id;
  };
  const meeting = useMeetings({
    project, roles, sessions: state.sessions, startTurn: startMeetingTurn, notify: setNotice, busy: (id) => busyMessage(id, true),
    stopSession: (id) => invoke<void>("stop_session", { sessionId: id }),
  });
  const seated = useMemo(() => seatedOf(meeting.meetings[0], SEAT_OF), [meeting.meetings]);
  meetingIdsRef.current = new Set(meeting.meetings.flatMap((m) => m.sessionIds ?? []));
  { const h = meeting.meetings[0]; heldRef.current = holdsSeats(h) ? Object.fromEntries([h.chair.role, ...h.seats.map((x) => x.role)].map((r) => [r, true])) : {}; } // the people at the table cannot start a conversation of their own (busyMessage reads this)

  if (import.meta.env.DEV && window.location.hash === "#kit") return <Kit />; // the base pickers on show, development only

  if (projects === null || persona === null || !accountsReady) return <div className="flex h-full items-center justify-center text-text-tertiary">Opening Kona…</div>;

  // the welcome page: the projects, Add a project and the settings of Kona are three views of it, so nothing here shows a project in the top bar, and Cancel or the back button return to the projects
  if (!greeted) {
    return (
      <div className="relative flex h-full flex-col overflow-hidden">
        {welcomeView !== "home" && welcomeView !== "releases" && <WelcomeBar onBack={() => setWelcomeView("home")} />}
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {welcomeView === "add"
            ? <AddProject first={projects.length === 0} accounts={accounts} groups={groupNames(projects)} onDone={added} onCancel={() => setWelcomeView("home")} onOpenAccounts={() => setWelcomeView("settings")} />
            : welcomeView === "settings"
              ? <GeneralSettings accounts={accounts} onAccounts={setAccounts} version={version} />
              : welcomeView === "releases"
              ? <ReleaseNotes version={version} onBack={() => setWelcomeView("home")} />
              : <Hello projects={projects} accounts={accounts} version={version} note={helloNote} waiting={waitingByProject(projects, state)} finished={finishedByProject(projects, state, seen)}
                  taken={taken} onOpen={(id) => void openProject(id)}
                  onAdd={() => setWelcomeView("add")} onOpenSettings={() => setWelcomeView("settings")} onOpenReleases={() => setWelcomeView("releases")} onProjects={setProjects} />}
        </div>
        <UpdateCard running={state.order.filter((id) => state.sessions[id].run !== "ended").length} />
        <Toasts />
        <Tips />
        <CloseAsk />
      </div>
    );
  }

  // the page of a place; the sheet shows it over the office
  const pageOf = (which: Place): React.ReactNode => {
    if (!project) return null;
    switch (which) {
      case "files": return <Files project={project} target={fileTarget} onUsed={() => setFileTarget(null)} />;
      case "mockups": return <Mockups project={project} send={{ designer: roles.find((r) => r.id === "design")?.person || "the designer", draft: draftMockupTicket, start: startTicket }} />;
      case "settings": if (settingsTab === "worker") return <WorkerSettings roles={roles} base={baseRoles} overrides={overrides.folder === folderHere ? overrides.all : {}} folder={folderHere} projectName={project?.name ?? ""} onOverrides={(all) => setOverrides({ folder: folderHere, all })} onSaved={(saved) => setRoles((all) => all.map((r) => (r.id === saved.id ? saved : r)))} />;
        return <ProjectSettings project={project} accounts={accounts} groups={groupNames(projects)} runningHere={state.order.filter((id) => state.sessions[id].run !== "ended" && samePlace(state.sessions[id].folder, project.folder)).length}
        onProject={(next) => setProjects((cur) => (cur ?? []).map((p) => (p.id === next.id ? next : p)))}
        onRemoved={(id) => { setProjects((cur) => (cur ?? []).filter((p) => p.id !== id)); setProjectId(null); remember("kona.project", ""); setPlace("office"); setPerson(null); setWelcomeView("home"); setGreeted(false); }} />;
      case "servers": return <ServersPage project={project} roles={roles} tab={serversTab} accountId={accountOf(project)} sessions={projectSessions()} onKits={setKits} onOpenFile={(path) => { setFileTarget({ path, n: Date.now() }); openPlace("files"); }} />;
      case "brain": return <BrainPlace project={project} tab={brainTab} onTab={setBrainTab} onAsk={askClaude} />;
      case "leftovers": return <Leftovers state={state} roles={roles} overview={loHere} folder={project?.folder}onRefresh={() => { void leftoverOverview().then(setLo); }} />;
      case "worktrees": return <Worktrees project={project} onChanged={() => {}} />;
      case "board": return <Board project={project} roles={roles} state={state} view={boardView} onFail={failNotice} onStart={startTicket} onOpenSession={(id) => openPerson(state.sessions[id]?.roleId ?? "secretary")} />;
      case "workflows": return <Meeting tab={meetingTab} onTab={setMeetingTab} project={project} roles={roles} meetings={meeting.meetings} sessions={state.sessions} dispatch={dispatch} notify={setNotice} onAsk={async (q) => { await meeting.ask(q); }} onAnswerAsk={meeting.answerAsk} onSetSeats={meeting.setSeats} onStart={meeting.start} onMore={meeting.more} onFinish={meeting.finish} onRetry={meeting.retry} onSay={meeting.say} onRemove={(id) => void meeting.remove(id)} onMakeChain={meeting.makeChain} onDecline={meeting.declineChain} onSaveNotes={meeting.saveNotes} />;
      case "costs": return <Costs project={project} roles={roles} accounts={accounts} />;
      default: return null;
    }
  };

  let content: React.ReactNode;
  let sheet: React.ReactNode = null;
  let tray: React.ReactNode = null;
  if (!project) {
    content = <div className="flex flex-1 items-center justify-center text-text-tertiary">Opening Kona…</div>; // only for a moment: with no project the welcome page is shown (above)
  } else {
    content = editing
      ? <OfficeEditor key={project.id} names={names} map={officeMap} hasOwn={ownMap} broken={brokenMap} guard={sheetGuard}
          onSave={async (m) => { await officeMapSave(project.folder, JSON.stringify(m)); setOfficeMap(m); setOwnMap(true); setBrokenMap(null); setNotice("Saved the office of this project."); }}
          onReset={async () => { await officeMapReset(project.folder); setOfficeMap(STANDARD); setOwnMap(false); setBrokenMap(null); setNotice("This project shows the standard office again."); }}
          onClose={() => setEditing(false)} />
      : <Office map={officeMap} looks={looks} seated={seated} sheetOpen={place !== "office" || person !== null} alerts={leftTotal > 0 ? { leftovers: leftTotal } : undefined} names={names} onOpen={openPlace} onOpenPerson={openPerson} onSay={sayToOffice} onEdit={() => setEditing(true)} />;
    const sheets: React.ReactNode[] = drawOrder(kept, shownKey).map((key) => {
      const ref = parseKey(key);
      if (!ref) return null;
      const hidden = key !== shownKey;
      if (ref.kind === "place") {
        const which = ref.id as Place;
        const info = PLACES.find((x) => x.id === which);
        const brainTabs = which === "brain" ? { tabs: BRAIN_TABS, active: brainTab, onTab: (id: string) => setBrainTab(id as BrainTab), keepDraftOnTab: true }
          : which === "servers" ? { tabs: SERVERS_TABS, active: serversTab, onTab: (id: string) => setServersTab(id as ServersTab), keepDraftOnTab: true }
          : which === "board" ? { tabs: BOARD_TABS, active: boardView, onTab: (id: string) => setBoardView(id as BoardView), keepDraftOnTab: true }
          : which === "workflows" ? { tabs: MEETING_TABS, active: meetingTab, onTab: (id: string) => setMeetingTab(id as MeetingTab), keepDraftOnTab: true }
          : which === "settings" ? { tabs: SETTINGS_TABS, active: settingsTab, onTab: (id: string) => setSettingsTab(id as SettingsTab), keepDraftOnTab: true } : {};
        return <Sheet key={key} pageKey={key} hidden={hidden} title={info?.label ?? which} {...brainTabs} onClose={() => endPage(key)} onMinimize={() => { if (hidden) return; keepShown(); }} busy={() => busyOf(key)} registry={guards} guard={sheetGuard}>{pageOf(which)}</Sheet>;
      }
      const role = roles.find((r) => r.id === ref.id);
      if (!role) return null;
      const mine = sessionOf(role.id);
      const myTab: PersonTab = tabs[role.id] || "chat";
      return (
        <Sheet key={key} pageKey={key} hidden={hidden} title={roleLabel(role)} tabs={freshFor(role.id) > 0 ? PERSON_TABS.map((t) => (t.id === "skills" ? { ...t, label: `Skills · ${freshFor(role.id)} new` } : t)) : PERSON_TABS} active={myTab} onTab={(id) => setTabs((m) => ({ ...m, [role.id]: id as PersonTab }))} keepDraftOnTab onClose={() => endPage(key)} onMinimize={() => { if (hidden) return; keepShown(); }} registry={guards} guard={sheetGuard}>
          <PersonSheet held={heldRef.current[role.id] === true} tab={myTab} onTab={(t) => setTabs((m) => ({ ...m, [role.id]: t }))} role={role} project={project} session={mine} history={history.filter((e) => !meetingIds.has(e.id))} historyMore={historyMore} onHistoryMore={showMoreHistory} accountId={accountOf(project)} kit={kits[role.id] ?? { skills: [], mcp: [], notes: {} }} error={hidden ? null : personError} dispatch={dispatch as (a: unknown) => void}
            onFirst={(text, images) => void sendFirst(role, text, images)} onResume={(e) => void resume(role, e)} onNew={() => mine && void newConversation(mine)} onNote={() => mine && void noteSession(mine.id, true)}
            onSaveAnswer={(text) => mine && void saveAnswer(mine.id, text)} onKitSaved={(id, kit) => setKits((all) => ({ ...all, [id]: kit }))} />
        </Sheet>
      );
    });
    sheet = sheets;
    // the tray: the pages that are alive (shown, or minimized by the owner), with their state
    const stateOf = (key: string): { state: TrayItem["state"]; word: string } => {
      const ref = parseKey(key);
      if (ref?.kind === "person") { const run = sessionOf(ref.id)?.run; return run === "waiting" ? { state: "waiting", word: "Waiting on you" } : run === "working" ? { state: "live", word: "Working" } : { state: "idle", word: "Quiet" }; }
      return busyOf(key) ? { state: "live", word: "Running" } : { state: "idle", word: "Open" };
    };
    const labelOf = (key: string): string => { const ref = parseKey(key); return ref?.kind === "person" ? names[ref.id] ?? ref.id : PLACES.find((x) => x.id === ref?.id)?.label ?? key; };
    const alive = drawOrder(kept, shownKey);
    if (alive.some((key) => key !== shownKey)) tray = <PageTray items={alive.map((key) => ({ key, label: labelOf(key), ...stateOf(key), shown: key === shownKey }))} open={alive.length} max={MAX_KEPT} onShow={showKey} onClose={closeKept} />;
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TopBar project={project} onHome={() => leave(() => endKept(() => { setWelcomeView("home"); setGreeted(false); }))} sheetOpen={shownKey !== null || editing} place={place}
        onPlace={(p) => { if (p === "office") { setPerson(null); setPlace("office"); } else openPlace(p); }} onAttention={() => { const w = state.order.map((id) => state.sessions[id]).find((s) => s.run === "waiting" && project && samePlace(s.folder, project.folder)); if (w) openPerson(w.roleId ?? "secretary"); }} attention={attention} leftBehind={leftTotal} plan={state.plans[current?.accountId ?? accountOf(project) ?? lastAccount]}
        limitLine={PLAIN_LINES.limit} accountLabel={project ? accounts.find((a) => a.id === (current?.accountId ?? accountOf(project)))?.label ?? null : null} version={version} tray={tray} />
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {content}
        {sheet}
        {keptAsk && (
          <Confirm title="Close the minimized pages?" confirmLabel="Close them" danger onCancel={() => setKeptAsk(null)} onConfirm={() => { const go = keptAsk.go; setKeptAsk(null); go(); }}>
            <p className="m-0">Some pages in the tray are still going:</p>
            <ul className="m-0 pl-5">{keptAsk.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            <p className="m-0">Closing them ends what they run.</p>
          </Confirm>
        )}
        <UpdateCard running={state.order.filter((id) => state.sessions[id].run !== "ended").length} />
        <Toasts />
        <Tips />
        <CloseAsk />
      </div>
    </div>
  );
}
