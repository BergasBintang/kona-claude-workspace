// The commands the Rust core offers, with their shapes (see src-tauri/src/lib.rs).
import type { Scan as JourneyScan } from "./brain/journeymarks.ts";
import { invoke } from "@tauri-apps/api/core";
import type { Branch } from "./skilltree.ts";

export type Project = { id: string; name: string; folder: string; account?: string | null; group?: string | null; /** a second line under the name: "IT Solution" */ subtitle?: string | null; max_sessions?: number | null; /** the folder is gone (deleted, renamed, or on a drive that is not plugged in) */ missing?: boolean };
export type AddResult = { project: Project; hidden_folder: boolean; git_ignored: boolean };
export type Role = { id: string; /** the person's own name: Kiki */ person: string; /** the job: Product */ name: string; group: string; model: string; mode: string; brief: string; persona?: string; voice: VoiceSettings; needs: string[]; own_copy?: boolean; /** how hard it thinks: low, medium, high, xhigh, max; empty is Claude Code's own choice */ effort?: string };
/** "Kiki, Product": the person and the job (decision 62). */
export const roleLabel = (r: { person?: string; name: string }) => (r.person ? `${r.person}, ${r.name}` : r.name);
/** How a person talks to the owner in chat (decision 63). The tone, in the owner's words, is the role's `persona`. */
export type VoiceSettings = { language: string; verbosity: string; humor: string; emoji: boolean; address: string; plain: boolean };
export type RoleProfile = { persona: string; brief: string; model: string; mode: string; voice: VoiceSettings; /** where its tickets work: its own copy of the repo (true) or the main folder (false); left out keeps what it has */ own_copy?: boolean; /** left out keeps what it has; empty means Claude Code's own choice */ effort?: string };
/** What one person may use in one project: their skills, their connectors, and for each skill a note on when to use it. */
export type RoleKit = { skills: string[]; mcp: string[]; notes: Record<string, string>; /** tools (ids of the fixed list) this project asks of this person, and tools hidden for this project */ tools_add?: string[]; tools_skip?: string[]; /** the tree the person chooses by: the job, then a branch for each kind of work, then skills */ branches?: Branch[] };
export type SkillInfo = { name: string; description: string; source: "project" | "computer" | "builtin"; tokens: number; /** the people (role ids) a built-in skill is written for */ roles?: string[]; /** how many files its folder holds: SKILL.md and what comes with it */ files?: number };
/** One MCP tool as a project sees it (decision 102): where it is from, whether this project uses it, and the people ticked for it (kept while it is off). `detail` is the program's name or the web address's host, never arguments. */
export type McpRow = { name: string; kind: string; detail: string; source: string; here: boolean; on: boolean; roles: string[]; /** the npm package it starts from, empty when there is nothing to keep (a web address, a program of its own) */ package: string; /** the version kept in Kona's own folder (decision 126), empty when not kept */ kept: string };
export type McpKept = { package: string; version: string; bin: string; args: string[]; previous?: string };
export type ToolInfo = { id: string; name: string; install: string; builtin: boolean; program: string; flag: string };
export type ToolStatus = { id: string; name: string; installed: boolean; version?: string | null; install: string };
export type Hint = { id: string; because: string };
export type Account = { id: string; label: string; config_dir?: string | null };
export type AccountStatus = { logged_in: boolean; method?: string | null; plan?: string | null; email?: string | null };
export type CostRow = {
  session_id: string; folder: string | null; role_id: string | null; account_id: string | null; model: string; day: string; first_at: string;
  turns: number; input: number; output: number; cache_read: number; cache_write: number; cost: number;
};
export type Lines = { greeting: string; started: string; ended: string; limit: string };
export type Persona = { enabled: boolean; name: string; language: string; verbosity: string; humor: string; emoji: boolean; address: string; plain: boolean; voice: string; lines: Lines };
export const PLAIN_LINES: Lines = { greeting: "Choose a role and start a session.", started: "Session started in {project}.", ended: "This session has ended.", limit: "Close to the limit." };
export type Ticket = {
  id: string; title: string; status: string; role: string | null; raised_by: string; sessions: string[]; next: string; waiting: boolean;
  created: string; updated: string; description: string; acceptance: string; history: string[];
  own_copy: string; branch: string; worktree: string; // where its sessions work: auto, yes (own copy of the repo) or no (main folder)
  blocked_by: string[]; workflow: string; // the tickets this one waits for, and the workflow it is a step of
  hands_off_to: string[]; handoff: string; // the tickets that carry on from this one, and what the next person must know (decision 111)
};
export type WorktreeStatus = { exists: boolean; branch: string; ahead: number; behind: number; changed: number; base: string };
export type TicketView = Ticket & { cost: number };
export type TicketPatch = Partial<{ title: string; description: string; acceptance: string; status: string; role: string; next: string; waiting: boolean; note: string; own_copy: string; hands_off_to: string[]; handoff: string }>;
export type WorktreeInfo = {
  path: string; branch: string; head: string; is_main: boolean; missing: boolean; ahead: number; behind: number; changed: number;
  conflicts: string[]; last_subject: string; last_when: string; ticket_id?: string | null; ticket_title?: string | null; running: number;
  /** a folder Git no longer knows, left by a removal that stopped half way; `changed` counts its files */ leftover: boolean;
};
export type RemoveStep = { id: "check" | "folder" | "forget" | "branch"; label: string; state: "waiting" | "running" | "done" | "kept" | "skipped" | "failed"; detail: string };
export type RemoveReport = { ok: boolean; message: string; hint: string; steps: RemoveStep[]; cleared: boolean };
export type LeftoverItem = {
  pid: number; key: string; name: string; cmd: string; ports: number[]; session_id: string; first_seen: string; age_secs: number; left_behind: boolean; ignored: boolean;
};
export type LeftoverOverview = { items: LeftoverItem[]; sessions: { id: string; ended: boolean; running: number; left_behind: number }[] };
export type TempInfo = { session_id: string; path: string; bytes: number; files: number; partial: boolean; modified: number; live: boolean };
export type BrainNote = { id: string; layer: string; text: string; path: string; mtime: number; readonly: boolean };
export type BrainData = { notes: BrainNote[]; memory_dir: string | null };
export type Wanted = { question: string; count: number; first: string; last: string };
/** A server that pulls a repo: which one, and where the read-only key is ON that server (a note: Kona never sees it) */
export type Pull = { server_id: string; key_path: string };
/** A server, or (kind "github") a GitHub repo card: host is the nickname from the ssh config, real_host the machine behind it, key_path the read-write key on this PC */
export type Server = { id: string; project_id: string; label: string; host: string; port: number; user: string; key_path: string; fingerprints: string[]; roles: string[]; notes: string; kind: string; real_host: string; repo: string; ro_key_path: string; pulled_by: Pull[] };
export type Fingerprint = { kind: string; fingerprint: string };
export type KeyState = { exists: boolean; is_file: boolean; inside_a_project: boolean; synced_folder: boolean };
export type Settings = { max_sessions: number; check_updates: boolean };
export type BackupInfo = { name: string; path: string; files: number; bytes: number };
export type Earlier = { id: string; title: string; modified: number; bytes: number; account_id: string; ticket_id: string | null };
export type Entry = { name: string; path: string; is_dir: boolean; size: number; modified: number | null };
export type FileView =
  | { kind: "text"; text: string; size: number; truncated: boolean }
  | { kind: "image"; mime: string; data: string; size: number }
  | { kind: "pdf"; data: string; size: number }
  | { kind: "binary"; size: number }
  | { kind: "toolarge"; size: number };

export const listProjects = () => invoke<Project[]>("list_projects");
export const addProject = (folder: string, name?: string, account?: string, group?: string, subtitle?: string) => invoke<AddResult>("add_project", { folder, name: name ?? null, account: account ?? null, group: group ?? null, subtitle: subtitle ?? null });
export const setProjectSubtitle = (id: string, subtitle: string | null) => invoke<Project>("set_project_subtitle", { id, subtitle });
export const setProjectGroup = (id: string, group: string | null) => invoke<Project>("set_project_group", { id, group });
export const setProjectSessions = (id: string, maxSessions: number | null) => invoke<Project>("set_project_sessions", { id, maxSessions });
export const renameProject = (id: string, name: string) => invoke<Project>("rename_project", { id, name });
export const setProjectAccount = (id: string, account: string) => invoke<Project>("set_project_account", { id, account });
/** Forget a project. `eraseData` also deletes its conversations and costs; `eraseHidden` its hidden .kona folder. The project's own files are never deleted. */
export const removeProject = (id: string, eraseData = false, eraseHidden = false) => invoke<void>("remove_project", { id, eraseData, eraseHidden });
/** The project is in another folder now: its conversations and costs follow it. */
/** What was done after a project's folder changed place (see moveproject.rs). */
export type Follow = { conversations: number; cost_rows: number; git: "none" | "unchanged" | "repaired" | "problem"; git_note: string; worktrees: number; tickets_fixed: number; claude: "none" | "carried" | "waiting" | "failed"; claude_note: string; mentions: { file: string; count: number }[]; mentions_total: number; scan_cut: boolean };
export type MoveReport = { project: Project; old: string; new: string; /** Kona moved the folder itself (false: the owner had moved it) */ moved: boolean; /** Kona copied the folder to another drive: the old one is still there until the owner erases it */ copied: boolean; follow: Follow };
/** What a move to another drive needs (the folder counted, the room it takes, the room there is). */
export type CopyPlan = { files: number; folders: number; links: number; bytes: number; need: number; free: number; drive: string; online_only: number };
/** What a move into a folder would do, asked before the owner says yes (nothing is written). `copy` is there only when the folder goes to another drive. */
export type MovePlan = { dest: string; across: boolean; copy: CopyPlan | null };
export const planMove = (id: string, parent: string) => invoke<MovePlan>("plan_move", { id, parent });
/** Stop a copy to another drive: it stops after the file it is on and removes what it copied. */
export const cancelMove = () => invoke<void>("cancel_move");
/** What erasing the old folder did (`failed`: what could not be erased, each as a sentence). */
export type Erased = { old: string; gone: boolean; failed: string[] };
/** Erase the old folder a move to another drive left behind. Kona remembers which folder it is. */
export const eraseOldFolder = (id: string) => invoke<Erased>("erase_old_folder", { id });
/** The owner moved the folder in Explorer: point the project at it, and follow it. */
export const relocateProject = (id: string, folder: string) => invoke<MoveReport>("relocate_project", { id, folder });
/** Move the whole folder into another folder, then follow it. On the same drive it is renamed; to another drive it is copied, checked and switched to. Nothing is changed if anything goes wrong. */
export const moveProject = (id: string, parent: string) => invoke<MoveReport>("move_project", { id, parent });
/** Try again to copy the settings Claude Code keeps for the old place to the new one. */
export const carryClaudeSettings = (old: string, now: string) => invoke<[string, string]>("carry_claude_settings", { old, new: now });
export const listTools = () => invoke<ToolInfo[]>("list_tools");
export const saveTool = (tool: { id: string; name: string; program: string; flag: string; install: string }) => invoke<ToolInfo>("save_tool", { tool });
export const deleteTool = (id: string) => invoke<void>("delete_tool", { id });
export const checkTools = (ids: string[]) => invoke<ToolStatus[]>("check_tools", { ids });
export const projectHints = (folder: string) => invoke<Hint[]>("project_hints", { folder });
export const listTickets = (projectId: string) => invoke<TicketView[]>("list_tickets", { projectId });
/** Whether a note disagrees with the notes it links to: one cheap Haiku call on request (the prompt is built and cleaned in lib/brain/notecheck.ts). */
export const linkSuggest = (projectId: string, accountId: string | null, prompt: string) => invoke<string>("link_suggest", { projectId, accountId, prompt });
export const noteCheck = (projectId: string, accountId: string | null, prompt: string) => invoke<string>("note_check", { projectId, accountId, prompt });
export const createTicket = (projectId: string, n: { title: string; description?: string; acceptance?: string; role?: string | null; status?: string; next?: string; own_copy?: string; hands_off_to?: string[]; workflow?: string }) => invoke<Ticket>("create_ticket", { projectId, new: n });
export const updateTicket = (projectId: string, id: string, patch: TicketPatch) => invoke<Ticket>("update_ticket", { projectId, id, patch });
/** Give the chain a ticket is in a new name; answers what happened in words (its note follows). */
export const renameChain = (projectId: string, ticketId: string, name: string) => invoke<string>("rename_chain", { projectId, ticketId, name });
export const removeTicket = (projectId: string, id: string) => invoke<void>("remove_ticket", { projectId, id });
export const getPersona = () => invoke<Persona>("get_persona");
export const savePersona = (persona: Persona) => invoke<Persona>("save_persona", { persona });
export const personaPrompt = (persona: Persona) => invoke<string>("persona_prompt", { persona });
export const defaultPersona = () => invoke<Persona>("default_persona");
export const worktreeStatus = (projectId: string, ticketId: string) => invoke<WorktreeStatus>("worktree_status", { projectId, ticketId });
export const worktreeOverview = (projectId: string) => invoke<WorktreeInfo[]>("worktree_overview", { projectId });
export const mergeWorktree = (projectId: string, path: string) => invoke<string>("worktree_merge", { projectId, path });
export const removeWorktree = (projectId: string, path: string, discard: boolean) => invoke<RemoveReport>("worktree_remove", { projectId, path, discard });
export const leftoverOverview = () => invoke<LeftoverOverview>("leftovers");
export const stopLeftover = (key: string) => invoke<string>("leftover_stop", { key });
export const ignoreLeftover = (key: string) => invoke<void>("leftover_ignore", { key });
export const sessionTemp = (sessionIds: string[]) => invoke<TempInfo[]>("session_temp", { sessionIds });
export const sessionTempClean = (sessionId: string) => invoke<string>("session_temp_clean", { sessionId });
export const tempAll = () => invoke<TempInfo[]>("temp_all");
export const tempCleanAll = () => invoke<string>("temp_clean_all");
export const loadBrain = (projectId: string) => invoke<BrainData>("brain_load", { projectId });
export const saveNote = (projectId: string, id: string, text: string) => invoke<BrainNote>("brain_save", { projectId, id, text });
/** Write a note that a meeting proposed; resolves with its id (a taken id gets a number after it). */
export const meetingSaveNote = (projectId: string, n: { title: string; kind: string; topic: string; body: string; session: string; role: string }) => invoke<string>("meeting_save_note", { projectId, ...n });
export const deleteNote = (projectId: string, id: string) => invoke<void>("brain_delete", { projectId, id });
export const wantedList = (projectId: string) => invoke<Wanted[]>("brain_wanted", { projectId });
export const wantedAdd = (projectId: string, question: string) => invoke<Wanted[]>("brain_wanted_add", { projectId, question });
export const wantedRemove = (projectId: string, question: string) => invoke<Wanted[]>("brain_wanted_remove", { projectId, question });
export const sessionTranscript = (sessionId: string, workDir: string, accountId: string) => invoke<string>("session_transcript", { sessionId, workDir, accountId });
export const writeNoteWithHaiku = (a: { system: string; prompt: string; sessionId: string; folder: string; roleId: string | null; accountId: string }) =>
  invoke<string>("write_note_with_haiku", { system: a.system, prompt: a.prompt, sessionId: a.sessionId, folder: a.folder, roleId: a.roleId, accountId: a.accountId });
export const listServers = (projectId: string) => invoke<Server[]>("ssh_list", { projectId });
export const saveServer = (host: Server) => invoke<Server>("ssh_save", { host });
export const removeServer = (id: string) => invoke<void>("ssh_remove", { id });
export const readFingerprints = (host: string, port: number) => invoke<Fingerprint[]>("ssh_fingerprints", { host, port });
export const keyState = (path: string) => invoke<KeyState>("ssh_key_state", { path });
export const getSettings = () => invoke<Settings>("get_settings");
export const setSettings = (value: Settings) => invoke<Settings>("set_settings", { value });
export const backupNow = () => invoke<BackupInfo>("backup_now");
export const listBackups = () => invoke<BackupInfo[]>("list_backups");
export const deleteBackup = (name: string) => invoke<void>("delete_backup", { name });
/** One page of a person's earlier conversations: the newest `limit` of them, and how many there are in all. */
export type EarlierPage = { items: Earlier[]; total: number };
export const HISTORY_PAGE = 30;
/** A project is open in one Kona window at a time (lock.rs): claim it for this window (refused with a plain line when another window has it), let it go, and ask which ones another window has. */
export const projectClaim = (projectId: string) => invoke<void>("project_claim", { projectId });
export const projectRelease = () => invoke<void>("project_release");
export const projectsTaken = () => invoke<string[]>("projects_taken");
export const earlierSessions = (projectId: string, roleId: string, limit: number) => invoke<EarlierPage>("earlier_sessions", { projectId, roleId, limit });
export const costRows = (sinceDay: string | null) => invoke<CostRow[]>("cost_rows", { sinceDay });
/** what a folder spent in one local hour (`hour` reads YYYY-MM-DD HH): the points of today's chart */
export type HourRow = { folder: string | null; hour: string; cost: number };
export const costHours = (sinceDay: string) => invoke<HourRow[]>("cost_hours", { sinceDay });
export const listRoles = () => invoke<Role[]>("list_roles");
export const saveRole = (id: string, profile: RoleProfile) => invoke<Role>("save_role", { id, profile });
/** What one project changes on a person (decision 121): a field left out follows the person's own setting. */
export type RoleOverride = { model?: string; mode?: string; effort?: string; own_copy?: boolean; persona?: string; brief?: string; voice?: VoiceSettings };
export const workerOverrides = (folder: string) => invoke<Record<string, RoleOverride>>("worker_overrides", { folder });
export const saveWorkerOverride = (folder: string, roleId: string, over: RoleOverride) => invoke<Record<string, RoleOverride>>("save_worker_override", { folder, roleId, over });
/** the person as a project sees them: their own setting with the project's changes laid over it */
export const withOverride = (r: Role, o?: RoleOverride): Role => (o ? { ...r, ...(o.model !== undefined && { model: o.model }), ...(o.mode !== undefined && { mode: o.mode }), ...(o.effort !== undefined && { effort: o.effort }), ...(o.own_copy !== undefined && { own_copy: o.own_copy }), ...(o.persona !== undefined && { persona: o.persona }), ...(o.brief && { brief: o.brief }), ...(o.voice && { voice: o.voice }) } : r);
export const resetRole = (id: string) => invoke<Role>("reset_role", { id });
/** The text of the project's own office map, or null when it has none (the standard office is shown). */
export const officeMapLoad = (folder: string) => invoke<string | null>("office_map_load", { folder });
export const officeMapSave = (folder: string, map: string) => invoke<void>("office_map_save", { folder, map });
export const officeMapReset = (folder: string) => invoke<void>("office_map_reset", { folder });
/** One reply from an office boy, `who` being "kibby" or "bako" (a cheap Haiku call with no tools). `history` is what was said before; the new `message` is not in it. */
export const officeSay = (projectId: string, accountId: string, who: string, history: { who: string; text: string }[], message: string) => invoke<string>("office_say", { projectId, accountId, who, history, message });
export const skillCatalog = (folder: string) => invoke<SkillInfo[]>("skill_catalog", { folder });
export const computerSkills = (accountId: string | null, folder: string) => invoke<SkillInfo[]>("computer_skills", { accountId, folder });
export const readSkill = (folder: string, name: string) => invoke<string>("read_skill", { folder, name });
export const writeSkill = (folder: string, name: string, text: string, create: boolean) => invoke<SkillInfo>("write_skill", { folder, name, text, create });
/** A file beside a skill's SKILL.md; text is null for what cannot be changed on a screen (a picture, a very large file). */
export type SkillFile = { path: string; bytes: number; text: string | null };
export const readSkillFiles = (folder: string, name: string) => invoke<SkillFile[]>("read_skill_files", { folder, name });
/** Keep a skill's whole folder: its SKILL.md, the files written and the files removed, all at once. */
export const saveSkillFolder = (folder: string, name: string, text: string, create: boolean, writes: { path: string; text: string }[], deletes: string[]) => invoke<SkillInfo>("save_skill_folder", { folder, name, text, create, writes, deletes });
export const deleteSkill = (folder: string, name: string) => invoke<void>("delete_skill", { folder, name });
/** What Kona gives a person to start with (nothing is written). */
export const defaultRoleKit = (roleId: string) => invoke<RoleKit | null>("default_role_kit", { roleId });
/** Give a person their starting tree in this project; it joins what they already have. */
export const applyDefaultTree = (folder: string, roleId: string) => invoke<RoleKit>("apply_default_tree", { folder, roleId });
export const importSkill = (accountId: string | null, folder: string, name: string) => invoke<SkillInfo>("import_skill", { accountId, folder, name });
export const skillFolder = (folder: string) => invoke<string>("skill_folder", { folder });
export const roleKits = (folder: string) => invoke<Record<string, RoleKit>>("role_kits", { folder });
export const saveRoleKit = (folder: string, roleId: string, kit: RoleKit) => invoke<RoleKit>("save_role_kit", { folder, roleId, kit });
export const mcpCatalog = (accountId: string | null, folder: string) => invoke<McpRow[]>("mcp_catalog", { accountId, folder });
export const mcpSetOn = (folder: string, name: string, on: boolean) => invoke<void>("mcp_set_on", { folder, name, on });
/** exactly these people may use the tool in this project; gives back every person's choice as it is now */
/** Tell the board's tool server what the open conversations of a project say about their tool servers, so a worker can read it (decision 107). */
export const mcpStatusSave = (folder: string, people: { role: string; session: string; servers: { name: string; status: string }[] | null }[]) => invoke<void>("mcp_status_save", { folder, people });
export const mcpSetRoles =(folder: string, name: string, roleIds: string[]) => invoke<Record<string, RoleKit>>("mcp_set_roles", { folder, name, roleIds });
export const mcpKeep = (accountId: string | null, folder: string, name: string) => invoke<McpKept>("mcp_keep", { accountId, folder, name });
export const mcpLatest = (name: string) => invoke<string>("mcp_latest", { name });
export const mcpUpdate = (folder: string, name: string, version?: string) => invoke<McpKept>("mcp_update", { folder, name, version: version ?? null });
export const mcpUninstall = (name: string) => invoke<void>("mcp_uninstall", { name });
export const mcpRemove = (accountId: string | null, folder: string, name: string) => invoke<void>("mcp_remove", { accountId, folder, name });
export const mcpAddWeb = (accountId: string | null, folder: string, name: string, url: string) => invoke<void>("mcp_add_web", { accountId, folder, name, url });
export const listAccounts = () => invoke<Account[]>("list_accounts");
export const addAccount = async (label: string) => { try { return await invoke<Account>("add_account", { label }); } finally { statusCache.clear(); } };
export const renameAccount = (id: string, label: string) => invoke<Account>("rename_account", { id, label });
export const removeAccount = async (id: string) => { try { return await invoke<void>("remove_account", { id }); } finally { statusCache.clear(); } };
export const accountStatus = (id: string) => invoke<AccountStatus>("account_status", { id });
// Asking Claude Code is a process on this small PC, so the welcome page and the add-project form share one recent answer (a minute) per account.
const statusCache = new Map<string, { at: number; value: AccountStatus }>();
export async function accountStatusCached(id: string, maxAgeMs = 60_000): Promise<AccountStatus> {
  const hit = statusCache.get(id);
  if (hit && Date.now() - hit.at < maxAgeMs) return hit.value;
  const value = await accountStatus(id);
  statusCache.set(id, { at: Date.now(), value });
  return value;
}
export const forgetAccountStatus = (id: string) => { statusCache.delete(id); };
export const signInAccount = async (id: string) => { try { return await invoke<void>("sign_in_account", { id }); } finally { statusCache.clear(); } };
export const listDir = (path: string) => invoke<Entry[]>("list_dir", { path });
/** What Git says about the changed files of a project's folder (U new, A added, M changed, D deleted, C clash); empty when it is not a Git folder. */
export type GitMark = { path: string; code: string; dir: boolean };
export const gitMarks = (folder: string) => invoke<GitMark[]>("git_marks", { folder });
export const readFile = (path: string) => invoke<FileView>("read_file", { path });

// The mockup previewer (decision 75): a mockup is a card, a folder of `.kona/mockups`; its pages are loaded from `${mockBase}/${projectId}/${card}/${file}`.
/** The recipe of a Live card (decision 94): what is run, shown before the owner says yes; `approval` is sent back with Start */
export type LiveRecipe = { setup: string | null; start: string; cwd: string; port: number; entry: string; env: string[]; allow: string[]; bucket: boolean; keep: boolean; clean: string | null; approval: string };
/** What a Live card has kept from its runs (decision 94b): its data folder */
/** A made-up login of a card's demo data, listed by its setup in `accounts.json` of its data folder */
export type DemoAccount = { who: string; login: string; password: string; note: string | null };
export type LiveData = { exists: boolean; bytes: number; files: number; age_secs: number | null; place: string };
export type MockCard = { id: string; name: string; entry: string | null; files: number; modified: number | null; live: LiveRecipe | null; live_error: string | null };
export type LivePhase = "off" | "setup" | "starting" | "ready" | "failed" | "stopped";
export type LiveStatus = { project: string | null; card: string | null; phase: LivePhase; message: string | null; log: string[]; base: string | null };
export type MockFile = { path: string; size: number; modified: number | null };
export const mockBase = () => invoke<string>("mock_base");
export const mockCards = (projectId: string) => invoke<MockCard[]>("mock_cards", { projectId });
export const mockFiles = (projectId: string, card: string) => invoke<MockFile[]>("mock_files", { projectId, card });
export const liveBase = () => invoke<string>("live_base");
export const liveStatus = () => invoke<LiveStatus>("live_status");
/** `fresh`: take the last data away first and begin again (the default carries on with it) */
export const liveStart = (projectId: string, card: string, approved: string, fresh = false) => invoke<void>("live_start", { projectId, card, approved, fresh });
/** `deleteData`: also take the card's data away at once (otherwise it is kept, unless the recipe says `keep: false`) */
export const liveStop = (deleteData = false) => invoke<void>("live_stop", { deleteData });
export const liveAccounts = (projectId: string, card: string) => invoke<DemoAccount[]>("live_accounts", { projectId, card });
export const liveData = (projectId: string, card: string) => invoke<LiveData>("live_data", { projectId, card });
/** Runs the card's `clean` command (as shown), then deletes its data folder; the program must be stopped. Returns what was done, in words. */
export const liveDeleteData = (projectId: string, card: string, approved: string) => invoke<string>("live_delete_data", { projectId, card, approved });
/** The step markers (`kona-step: <id>`) found in the project's code: read only, runs off the window's thread (decision 91) */
/** On request, one cheap Haiku call: does the journey make sense (decision 91, ticket T-0041). The prompt is built by lib/brain/journeyai.ts. */
export const journeyCheck = (projectId: string, accountId: string | null, prompt: string) => invoke<string>("journey_check", { projectId, accountId, prompt });
export const brainChat = (projectId: string, accountId: string | null, prompt: string) => invoke<string>("brain_chat", { projectId, accountId, prompt });
/** The words visible on the mockup page a journey step names, or null */
export const mockPageText = (projectId: string, mockup: string) => invoke<string | null>("mock_page_text", { projectId, mockup });
export const journeyMarkers = (projectId: string) => invoke<JourneyScan>("journey_markers", { projectId });

/** The same place, written the same way, whatever the case or slashes. */
export const samePlace = (a: string, b: string) => a.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() === b.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
export const baseName = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
export const humanSize = (n: number) => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** The file dialog (for the key file's path). In development a test can answer it in advance; a release build has no such door. */
export async function pickFile(title: string): Promise<string | null> {
  if (import.meta.env.DEV) {
    const preset = (window as unknown as { __KONA_TEST_FILE__?: string }).__KONA_TEST_FILE__;
    if (preset) return preset;
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const p = await open({ directory: false, multiple: false, title });
  return typeof p === "string" ? p : null;
}

/** The folder dialog. In development a test can answer it in advance (a native dialog cannot be clicked by a script); a release build has no such door. */
export async function pickFolder(title: string): Promise<string | null> {
  if (import.meta.env.DEV) {
    const preset = (window as unknown as { __KONA_TEST_FOLDER__?: string }).__KONA_TEST_FOLDER__;
    if (preset) return preset;
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const p = await open({ directory: true, multiple: false, title });
  return typeof p === "string" ? p : null;
}
/** The pins of a mockup written into a ticket draft by one cheap Haiku call (the prompt is built and cleaned in lib/mockdraft.ts). */
export const mockupTicketDraft = (projectId: string, accountId: string, prompt: string) => invoke<string>("mockup_ticket_draft", { projectId, accountId, prompt });
/** The meetings of a project, as the core keeps them (one plain file each, under the old name "runs"); lib/meetingrun.ts reads and checks them. */
export const runList = (folder: string) => invoke<unknown[]>("run_list", { folder });
export const runSave = (folder: string, run: unknown) => invoke<void>("run_save", { folder, run });
export const runDelete = (folder: string, id: string) => invoke<void>("run_delete", { folder, id });
