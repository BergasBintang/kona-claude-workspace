// A session is one running `claude` program, talked to over its standard input and output in streaming JSON.
// Kona starts it inside the shared job object (see job.rs), forwards every message it prints to the screen,
// writes each finished turn to the cost ledger, and sends back what the screen says (a message, an answer to
// "may I run this?", a stop).
use crate::ledger::Ledger;
use crate::accounts::Account;
use crate::persona::Persona;
use crate::roles::Role;
use crate::tickets::{self, Ticket};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, oneshot};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct Handle {
    tx: mpsc::UnboundedSender<String>,
    stop: Option<oneshot::Sender<()>>,
    /// the role it runs as, and the project it runs in (written the way `projects::norm` writes a folder): a person does one thing at a time in a project
    role: Option<String>,
    folder: String,
}

/// Added to every session: how to write a markdown file so Kona's reader draws it well and another agent can read it as plain text. Kept short on purpose: it is paid for in every session.
/// Kona's reader sorts tables, draws diagrams, lists headings and follows links from this exact text (see Markdown.tsx, MdTable.tsx, GraphView.tsx and lib/brain), so the rules here must match what it draws.
const READABLE_FILES: &str = "Markdown files you write are read by the owner in Kona's reader and later by other agents. Write them for both.
- Docs and notes start with front matter (`title:`, `date:`, `status:` between lines of three dashes), never CLAUDE.md, README.md or a file another tool reads. Then a title, a two-sentence summary and plain headings (Kona lists them).
- Rows go in a pipe table: header, divider row, short cells. Kona sorts and filters it.
- A flow, branches, an exchange or states go in a ```mermaid block: `flowchart TD` or `LR` (a `subgraph Name ... end` draws a labelled frame around its boxes; write the arrows between groups outside the blocks), `sequenceDiagram`, `stateDiagram-v2`. Also drawn: `classDiagram` (classes with their fields and methods), `erDiagram` (tables and how they relate), `mindmap` (an indented outline of ideas) and `gantt` (tasks over time, dates written YYYY-MM-DD). At most about 12 boxes of 2 to 5 words, words on an arrow only for a choice (`B -->|yes| C`), no colours. One sentence under it says what it shows.
- Numbers to compare go in a ```chart block (a `type:` line, then a pipe table); `read_note` the starter note `kona-charts` for the kinds and settings. Do not use a mermaid pie chart for them.
- A warning is `> **Warning:** text` (or Note, Tip, Important, Caution). Use it rarely.
- Link by relative path, `[plan](docs/plan.md)` or `[costs](#costs)`. Checklists are `- [ ]`; indent nested lists two spaces.";

/// Added to every session: where the project's lasting knowledge goes and how to find it. The tools are in mcp.rs (save_note, list_notes, search_brain, read_note).
/// The last bullet is why project files cannot make Kona's rules wrong: these rules ship inside the program, so an update replaces them for everyone, and a CLAUDE.md that disagrees is told to lose.
const BRAIN_RULES: &str = "This project has a brain: markdown notes the owner reads in Kona and every session can search. It is the project's single source of truth: decisions, facts, research, reports, plans and open work all live there as notes. A document is a note. The chat is not kept, so lasting knowledge goes there.
- Save with the kona-board tool `save_note`. Never write the note files yourself, and never put a document in `docs/` or any other folder: write it as a note. (In your own copy of the repo a file would land in the wrong folder.)
- One fact lives in one note, and updating comes before writing. Look first: `search_brain`, then `read_note`; `list_notes` shows what exists. If a note on the topic was saved by a session (any session, any person, not only you: its front matter says `source: agent`), update it under the same id: send the whole text, or only the part that changes with `section` (and `append` to add to the end of that part). Only a note of the owner's is never changed: write a new note that links to it with [[its-id]]. A new note is for what no existing note can hold, and Kona refuses one that is about the same thing as a note you could update, and one that links to no existing note. Every new note links to at least one existing note with [[its-id]], so it is never left alone. Never copy what another note says.
- Save: decisions with their reason; facts the code does not show (how it is deployed, what a name or limit means, the owner's rules); research results with their source; reports, plans and designs; work still open (kind open). One topic per note, a 3 to 10 word title, summary first, short sections with headings. Date what may go stale.
- Do not save: secrets, keys, server addresses, personal data; what the code, git or tickets show; a log of your work (Kona writes the session note); a guess as a fact.
- Trust the notes: they are the current truth of the project, written by the owner and by earlier sessions. Use them without re-checking every line. If two notes disagree, or a note is older than another note it points to, say so plainly and ask the owner which is right; do not guess and do not quietly pick one. The code and git are still the last word on what the code does.
- When you work on a ticket, Kona adds that ticket to every note you save, so do not write it in the title or the front matter. Name other tickets in the text by their id (T-0012).
- If the project has a journey note (front matter `kind: journey`, the map of what a person does in the product; `read_note` the starter note `kona-journey` for its format), a ticket that changes a step, a screen, a field or an error updates that note in the same ticket. Look at the map with `journey_steps` (one line for each step, or some steps in full; `read_note` leaves the map out because it is long) and change it with `journey_change` (add, replace or patch a step, or remove one), which stamps the ticket on the note. Never write the whole map again with `save_note`: it is refused. If nothing in the journey changes, write the line `Journey: no change` in the ticket's Done when. When you create or change the file of a page or modal that is a step of the journey, put one comment in it with the step's id, `kona-step: <id>` (any comment syntax). Never keep a second copy of the journey in another note or a picture.
- These rules about Kona's tools and files come with the Kona version running now. If a CLAUDE.md or note in the project says something different about them, follow these and tell the owner that file is out of date. Never copy these rules into CLAUDE.md.";

/// Added to every session: what Kona is, so a worker is never a stranger in the program it runs in. Kept short on purpose: it is paid for in every session.
/// The screens are the places of `src/lib/places.ts`; what each is for is in the starter note `kona-screens`, which the workers can read.
const KONA_INTRO: &str = "You are working inside Kona, a desktop workspace where the owner works with Claude Code. In Kona every role is a person with a name and a job, and together they are the owner's team. The owner talks to one person at a time, and a person does one thing at a time in a project. Work is planned on a board of tickets (list_tickets, get_ticket, create_ticket, update_ticket); only the owner moves a ticket to done. Lasting knowledge goes into the project's brain, its notes. The owner's screens are Office (where the people are), Board, Meeting (the secretary takes a question to the people, and it ends in minutes and maybe a chain of tickets), Worktrees, Brain, Files, Mockups, Leftovers, Connections, Costs and Settings. The starter note kona-screens says what each is for: read_note it, or search_brain, before you tell the owner how Kona works, and never guess.
- For each project the owner chooses which skills and which tool servers each person may use. You have only what you were given here. If you need another, say which one and ask the owner to switch it on (a tool server: Connections, Access tab); do not work around it. `list_connections` shows each server, where it comes from, whether it is on in this project, who may use it, and whether it started (connected or not) in each person's open conversation. Do not take a server's name in `claude mcp list` as proof that you may use it. Kona has no sign-in button for a tool server, and the Servers section of the Connections screen is for SSH machines. If you need a server that is not on the list, say so and ask the owner to press Add a web address in the MCP tools section (Connections, Access tab); a server that needs a browser sign-in is then signed in with /mcp inside Claude Code. Do not invent buttons or steps.
- `list_team` gives the full job description, skills and servers of each person. Use it before you hand work to someone, and call people by the names and jobs below.
- Tickets that hand work on to each other form a chain, and the owner sees each chain by a name on the Board's Flow page. `list_chains` gives the chains that exist today with their names; `get_ticket` says which chain a ticket is in. When you talk about linked work, say the chain's name, not only ticket numbers. If a chain's name does not say what the whole chain is for (it does two jobs, or it is only the first ticket's title), give it a better one with `name_chain`.";

/// How many letters of a person's job description go into the team list that every session starts with.
const JOB_LINE_MAX: usize = 190;

/// A person's whole job description on one line: the brief without its opening sentence "You are working as the X role." (their name and job are said next to it).
pub fn job_text(brief: &str) -> String {
    let flat = brief.split_whitespace().collect::<Vec<_>>().join(" ");
    let Some(r) = flat.strip_prefix("You are working as the") else { return flat };
    if let Some((_, t)) = r.split_once(" role. ") { return t.to_string(); }
    // "the Secretary role, the front desk of the office. Answer ...": what follows the comma is part of the job
    if let Some((_, t)) = r.split_once(" role, ") {
        let mut c = t.chars();
        return c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default();
    }
    if r.ends_with(" role.") { String::new() } else { r.trim().to_string() }
}

/// The job of a person in a few words: their brief without the opening sentence "You are working as the X role.", the first two sentences, cut at a word when it is long.
pub fn job_line(brief: &str) -> String {
    let rest = job_text(brief);
    let mut out = String::new();
    let mut sentences = 0;
    for part in rest.split_inclusive(". ") {
        if sentences == 2 { break; }
        out.push_str(part);
        sentences += 1;
    }
    let out = out.trim().to_string();
    if out.chars().count() <= JOB_LINE_MAX { return out; }
    let cut: String = out.chars().take(JOB_LINE_MAX).collect();
    format!("{}…", cut.rsplit_once(' ').map(|(a, _)| a).unwrap_or(&cut).trim_end_matches(['.', ',', ';']))
}

/// The team, as every session starts with it: who is who, with their job, and which one is you. A worker who does not know its teammates cannot hand work on, or say who does what.
pub fn team_prompt(team: &[Role], me: Option<&str>) -> Option<String> {
    if team.is_empty() { return None; }
    let mut out = vec![format!("{KONA_INTRO}\nThe team now (name, job, what the person does):")];
    for r in team {
        let name = if r.person.is_empty() { r.name.clone() } else { format!("{}, {}", r.person, r.name) };
        let job = job_line(&r.brief);
        out.push(format!("- {name}{}{}", if me == Some(r.id.as_str()) { " (you)" } else { "" }, if job.is_empty() { String::new() } else { format!(": {job}") }));
    }
    out.push("Work that belongs to someone else goes to them as a ticket (create_ticket, with their name or job in role), not into your own work. If your own ticket cannot be finished until someone else does a part, raise that ticket with hands_off_to set to your own ticket number, so it comes back to you, and add the new ticket to your own ticket's hands_off_to (update_ticket). A circle is allowed.".into());
    Some(out.join("\n"))
}

/// What the owner wrote for each skill of this person: when to use it. It is a hint, added to the instructions; the skill itself still describes itself to Claude.
/// With branches it reads as a tree (the job, a branch for each kind of work, the skills under it), so the person narrows down from the kind of work to the skill that fits best.
pub fn skill_notes(kit: &crate::skills::Kit) -> Option<String> {
    let note_of = |s: &str| kit.notes.iter().find(|(k, _)| k == s).map(|(_, n)| n.as_str());
    let line = |indent: &str, s: &str| match note_of(s) { Some(n) => format!("{indent}- {s}: {n}"), None => format!("{indent}- {s}") };
    if kit.branches.iter().all(|b| b.skills.is_empty()) {
        if kit.notes.is_empty() { return None; }
        return Some(format!("You have these skills. The owner says when to use each:\n{}", kit.notes.iter().map(|(s, n)| format!("- {s}: {n}")).collect::<Vec<_>>().join("\n")));
    }
    let mut out = vec!["Your skills are arranged as a tree. Look at the kind of work in front of you, take the branch that fits, then the skill under it that fits best. The owner wrote when to take each:".to_string()];
    for b in kit.branches.iter().filter(|b| !b.skills.is_empty()) {
        out.push(if b.when.is_empty() { format!("- Branch \"{}\"", b.name) } else { format!("- Branch \"{}\" (take it when: {})", b.name, b.when) });
        for s in &b.skills { out.push(line("  ", s)); }
    }
    let loose: Vec<&(String, String)> = kit.notes.iter().filter(|(s, _)| !kit.branches.iter().any(|b| b.skills.contains(s))).collect();
    if !loose.is_empty() {
        out.push("- Not in a branch".to_string());
        for (s, _) in loose { out.push(line("  ", s)); }
    }
    Some(out.join("\n"))
}

/// The session of this person in this project that is still running, if there is one.
fn find_busy(map: &HashMap<String, Handle>, role_id: &str, folder: &str) -> Option<String> {
    map.iter().find(|(_, h)| h.role.as_deref() == Some(role_id) && h.folder == folder).map(|(id, _)| id.clone())
}

pub struct Sessions {
    map: Mutex<HashMap<String, Handle>>,
    pub ledger: Arc<Ledger>,
    /// what each session started and what is still alive after it ended
    pub tracker: Arc<crate::leftovers::Tracker>,
}

#[derive(Deserialize)]
pub struct ImageIn {
    pub media_type: String,
    pub data: String, // base64, without the "data:" prefix
}

impl Sessions {
    pub fn new(ledger: Ledger, tracker: Arc<crate::leftovers::Tracker>) -> Self {
        Self { map: Mutex::new(HashMap::new()), ledger: Arc::new(ledger), tracker }
    }

    fn send_line(&self, session_id: &str, value: Value) -> Result<(), String> {
        let map = self.map.lock().unwrap();
        let h = map.get(session_id).ok_or("That session is not running any more")?;
        h.tx.send(value.to_string()).map_err(|_| "That session has closed".to_string())
    }

    pub fn send_message(&self, session_id: &str, text: &str, images: &[ImageIn]) -> Result<(), String> {
        // a private key must never travel through a prompt, a transcript or the brain
        if text.contains("PRIVATE KEY-----") {
            return Err("Kona did not send this message: it contains the text of a private key. Keys stay in their files; give Claude the path, never the key.".into());
        }
        let mut content: Vec<Value> = images
            .iter()
            .map(|i| json!({"type": "image", "source": {"type": "base64", "media_type": i.media_type, "data": i.data}}))
            .collect();
        content.push(json!({"type": "text", "text": text}));
        self.send_line(session_id, json!({"type": "user", "message": {"role": "user", "content": content}}))
    }

    /// Answer a "may I run this?" card. `input` is what Claude asked to run, sent back unchanged when allowed.
    pub fn answer_permission(&self, session_id: &str, request_id: &str, allow: bool, input: Option<Value>, message: Option<String>, remember: Option<Value>) -> Result<(), String> {
        let body = if allow {
            let mut b = json!({"behavior": "allow", "updatedInput": input.unwrap_or(json!({}))});
            // "Always allow here": Claude Code offered rules to remember with this question; handing them back makes it keep them (in the project's local settings)
            if let Some(r) = remember { b["updatedPermissions"] = r; }
            b
        } else {
            json!({"behavior": "deny", "message": message.unwrap_or_else(|| "The owner said no.".into())})
        };
        self.send_line(
            session_id,
            json!({"type": "control_response", "response": {"subtype": "success", "request_id": request_id, "response": body}}),
        )
    }

    /// Stop the turn that is running and keep the conversation: Claude Code ends the turn (a result that is an error) and waits for the next message. This is not `stop`, which ends the program.
    pub fn interrupt(&self, session_id: &str) -> Result<(), String> {
        self.send_line(session_id, json!({"type": "control_request", "request_id": format!("kona-interrupt-{}", uuid::Uuid::new_v4()), "request": {"subtype": "interrupt"}}))
    }

    pub fn stop(&self, session_id: &str) {
        if let Some(mut h) = self.map.lock().unwrap().remove(session_id)
            && let Some(s) = h.stop.take() {
                let _ = s.send(());
            }
    }

    /// The running session of this person in this project (decision 62: one thing at a time), or None when they are free.
    pub fn busy(&self, role_id: &str, folder: &str) -> Option<String> {
        find_busy(&self.map.lock().unwrap(), role_id, &crate::projects::norm(std::path::Path::new(folder)))
    }

    pub fn running(&self) -> Vec<String> {
        self.map.lock().unwrap().keys().cloned().collect()
    }

    /// How many sessions are running in the project of this folder.
    pub fn running_in(&self, folder: &str) -> usize {
        let want = crate::projects::norm(std::path::Path::new(folder));
        self.map.lock().unwrap().values().filter(|h| h.folder == want).count()
    }
}

/// The most sessions that may run on this PC at all, whatever each project allows: each `claude` program takes about 400 MB.
const PC_CEILING: usize = 6;

/// Why a new session may not start now, or None. Each project has its own number (or the default of Settings); the whole PC has a ceiling.
fn cap_refusal(here: usize, all: usize, cap: usize) -> Option<String> {
    if here >= cap {
        return Some(format!("{cap} {} already open in this project. Stop one first: each uses about 400 MB of this PC's memory. (You can change the number in this project's settings.)", if cap == 1 { "session is" } else { "sessions are" }));
    }
    if all >= PC_CEILING {
        return Some(format!("{PC_CEILING} sessions are open across all projects, the most this PC can carry (each uses about 400 MB). Stop one first."));
    }
    None
}

/// The real program behind the `claude` command. npm leaves a small `.cmd` shim in the PATH; the program is next to it.
pub fn find_claude() -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        let exe = dir.join("claude.exe");
        if exe.is_file() {
            return Some(exe);
        }
        if dir.join("claude.cmd").is_file() {
            let native = dir.join("node_modules").join("@anthropic-ai").join("claude-code").join("bin").join("claude.exe");
            if native.is_file() {
                return Some(native);
            }
        }
    }
    None
}

pub fn claude_version(exe: &PathBuf) -> Option<String> {
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new(exe).arg("--version").creation_flags(CREATE_NO_WINDOW).output().ok()?;
    Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

pub async fn start(app: AppHandle, sessions: &Sessions, folder: String, role: Option<Role>, account: Option<Account>, persona: Persona, project_name: String, ticket: Option<Ticket>, work_dir: String, digest: Option<String>, ssh_hosts: Vec<crate::ssh::Host>, kit: crate::skills::Kit, team: Vec<Role>, base: Option<PathBuf>, model: String, mode: String, resume: Option<String>) -> Result<String, String> {
    let exe = find_claude().ok_or("Claude Code was not found on this PC")?;
    // each `claude` program takes about 400 MB: every project has its own number of sessions at once (its settings), or the default of Settings on the welcome page
    let default_cap = app.try_state::<crate::backup::SettingsStore>().map(|s| s.get().max_sessions).unwrap_or(2);
    let cap = app.try_state::<crate::projects::Projects>().and_then(|p| p.sessions_cap(&folder)).unwrap_or(default_cap) as usize;
    if let Some(why) = cap_refusal(sessions.running_in(&folder), sessions.running().len(), cap) {
        return Err(why);
    }
    // a person does one thing at a time in a project: a second conversation with them is refused, whatever asked for it (the screen checks first, and says which one is open)
    if let Some(r) = &role && let Some(other) = sessions.busy(&r.id, &folder) {
        return Err(format!("{} is busy: there is a conversation with {} open in this project already (session {}). Open it, or end it, before starting another.", r.person, r.person, &other[..other.len().min(8)]));
    }
    let id = resume.clone().unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let mut cmd = Command::new(exe);
    cmd.args([
        "-p", "--output-format", "stream-json", "--input-format", "stream-json", "--include-partial-messages", "--verbose",
        "--permission-prompt-tool", "stdio", "--permission-mode", &mode, "--model", &model,
    ]);
    if let Some(e) = role.as_ref().map(|r| r.effort.as_str()).filter(|e| crate::roles::EFFORTS.contains(e)) { cmd.args(["--effort", e]); }
    // the role's brief is added to Claude's own instructions; the mode and model come from the role unless the owner changed them
    // and the voice, when it is on for this session (it changes wording only; see persona.rs for the scope clause)
    let voice_prompt = match &role { Some(r) => Persona::for_role(&r.person, r.persona.trim(), &r.voice, persona.enabled).prompt(), None => persona.prompt() }; // a person talks in their own voice; with no role the shared one
    let mut extra: Vec<String> = role.as_ref().map(|r| if r.person.is_empty() { r.brief.trim().to_string() } else { format!("Your name is {}. {}", r.person, r.brief.trim()) }).filter(|b| !b.is_empty()).into_iter().chain(skill_notes(&kit))
        .chain(crate::ssh::allowed_prompt(&ssh_hosts, role.as_ref().map(|r| r.id.as_str())))
        .chain(ticket.as_ref().map(|t| tickets::prompt_for(t, &folder, &tickets::incoming(&tickets::dir(std::path::Path::new(&folder)), &t.id))))
        .chain(ticket.as_ref().and_then(|t| crate::mcp::chain_note_prompt(std::path::Path::new(&folder), &t.id)))
        .chain(digest.filter(|d| !d.trim().is_empty())).chain(team_prompt(&team, role.as_ref().map(|r| r.id.as_str()))).chain([BRAIN_RULES.to_string(), READABLE_FILES.to_string()]).chain(voice_prompt).collect();
    // where temporary files go (decision 130): the folder is also in TEMP, so programs that read it need no telling; this line is for the writes a person makes by hand
    if let Some(tmp) = base.as_deref().map(|b| crate::leftovers::session_tmp(b, &id)) { extra.push(format!("Temporary files (scratch scripts, screenshots, logs, downloads) go in {}. TEMP, TMP and TMPDIR already point there. Do not leave them in the project or anywhere else.", tmp.to_string_lossy())); }
    if !extra.is_empty() {
        cmd.args(["--append-system-prompt", &extra.join("\n\n")]);
    }
    // the board's tool server: Kona's own program, started by Claude Code for this one session (see mcp.rs)
    let mut servers = serde_json::Map::new();
    if let Ok(me) = std::env::current_exe() {
        // `--base` is Kona's data folder and `--account-dir` the login folder of the account: the tool server reads the team and the connections from them (read only)
        servers.insert("kona-board".into(), json!({"command": me.to_string_lossy(), "args": [
            "--mcp-board", "--folder", folder, "--session", id, "--role", role.as_ref().map(|r| r.id.as_str()).unwrap_or(""), "--ticket", ticket.as_ref().map(|t| t.id.as_str()).unwrap_or(""),
            "--base", base.as_ref().map(|b| b.to_string_lossy().into_owned()).unwrap_or_default(), "--account-dir", account.as_ref().and_then(|a| a.config_dir.clone()).unwrap_or_default()
        ]}));
    }
    // a session as a role gets only what that role was given (see skills.rs): its connectors, its skills, and none of the user-level ones
    for (name, def) in &kit.mcp { servers.insert(name.clone(), def.clone()); }
    if !servers.is_empty() { cmd.args(["--mcp-config", &json!({"mcpServers": servers}).to_string()]); }
    if servers.contains_key("kona-board") { cmd.args(["--allowedTools", "mcp__kona-board"]); }
    // a ticket's own copy has no `.kona/mockups` (Git does not track `.kona`): the session may read the main folder's, and the person's skill files (their templates sit in `.kona/role-plugins`), and nothing else outside the copy
    if ticket.as_ref().is_some_and(|t| !t.worktree.is_empty()) { cmd.arg("--allowedTools").args(tickets::copy_read_rules(&folder)); }
    if role.is_some() {
        cmd.args(["--strict-mcp-config", "--setting-sources", "project,local"]);
        if let Some(dir) = &kit.plugin_dir { cmd.arg("--plugin-dir").arg(dir); }
    }
    // a role that may use none of the project's servers cannot run ssh, scp or sftp at all (and a role that may is checked per command below)
    let denied = crate::ssh::deny_rules(&ssh_hosts, role.as_ref().map(|r| r.id.as_str()));
    if !denied.is_empty() {
        cmd.arg("--disallowedTools").args(&denied);
    } else if !ssh_hosts.is_empty() {
        // a role that may use a server: each command to a server must still ask, so Kona can check it and show the card
        cmd.args(["--settings", &json!({"permissions": {"ask": crate::ssh::ask_rules()}}).to_string()]);
    }
    if resume.is_some() {
        cmd.args(["--resume", &id]);
    } else {
        cmd.args(["--session-id", &id]);
    }
    // each account is its own login folder, chosen here; the login of the PC's own terminal never reaches a session (decision 87)
    if let Some(dir) = account.as_ref().and_then(|a| a.config_dir.as_ref()) {
        cmd.env("CLAUDE_CONFIG_DIR", dir);
    }
    crate::accounts::shut_out_pc_login(&mut cmd);
    // the session's temporary files go to a folder of its own in Kona's data folder (decision 130): TEMP and TMP are what Windows programs read, TMPDIR what Node and Git Bash read
    if let Some(tmp) = base.as_deref().map(|b| crate::leftovers::session_tmp(b, &id)).filter(|d| std::fs::create_dir_all(d).is_ok()) {
        cmd.env("TEMP", &tmp).env("TMP", &tmp).env("TMPDIR", &tmp);
    }
    cmd.current_dir(&work_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .creation_flags(CREATE_NO_WINDOW);
    let mut child = cmd.spawn().map_err(|e| format!("Could not start Claude Code: {e}"))?;
    let covered = child.raw_handle().map(|h| crate::job::adopt(h as _)).unwrap_or(false);

    sessions.tracker.register(&id, child.id().unwrap_or(0));
    if resume.is_some() { sessions.ledger.seed_resume(&id); }
    let mut stdin = child.stdin.take().ok_or("no stdin")?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let stderr = child.stderr.take().ok_or("no stderr")?;
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let (stop_tx, stop_rx) = oneshot::channel::<()>();

    tauri::async_runtime::spawn(async move {
        while let Some(line) = rx.recv().await {
            if stdin.write_all(line.as_bytes()).await.is_err() || stdin.write_all(b"\n").await.is_err() || stdin.flush().await.is_err() {
                break;
            }
        }
    });

    {
        let (app, sid, folder, ledger) = (app.clone(), id.clone(), folder.clone(), sessions.ledger.clone());
        let reply_tx = tx.clone();
        let (ssh_hosts, ssh_role) = (ssh_hosts.clone(), role.as_ref().map(|r| r.id.clone()));
        let role_id = role.as_ref().map(|r| r.id.clone());
        let account_id = account.as_ref().map(|a| a.id.clone());
        tauri::async_runtime::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let Ok(mut rec) = serde_json::from_str::<Value>(&line) else { continue };
                // The board's own tools are allowed without a card: they only touch this project's ticket files and can never mark a
                // ticket done (see mcp.rs). Plan mode would otherwise ask before every ticket the Product role raises.
                if rec.get("type").and_then(Value::as_str) == Some("control_request")
                    && rec["request"]["subtype"].as_str() == Some("can_use_tool")
                    && rec["request"]["tool_name"].as_str().is_some_and(|n| n.starts_with("mcp__kona-board__"))
                {
                    let reply = json!({"type": "control_response", "response": {"subtype": "success", "request_id": rec["request_id"],
                        "response": {"behavior": "allow", "updatedInput": rec["request"]["input"]}}});
                    let _ = reply_tx.send(reply.to_string());
                    continue;
                }
                // a command that reaches a server (ssh, scp, sftp): refused unless the project lists that server for this role; an allowed
                // one still reaches the owner as a card that names the server
                if rec.get("type").and_then(Value::as_str) == Some("control_request")
                    && rec["request"]["subtype"].as_str() == Some("can_use_tool")
                    && matches!(rec["request"]["tool_name"].as_str(), Some("Bash") | Some("PowerShell"))
                {
                    let command = rec["request"]["input"]["command"].as_str().unwrap_or("").to_string();
                    match crate::ssh::decide(&ssh_hosts, ssh_role.as_deref(), &command) {
                        crate::ssh::Decision::NotSsh => {}
                        crate::ssh::Decision::Deny(why) => {
                            let reply = json!({"type": "control_response", "response": {"subtype": "success", "request_id": rec["request_id"],
                                "response": {"behavior": "deny", "message": why}}});
                            let _ = reply_tx.send(reply.to_string());
                            let _ = app.emit("session-event", json!({"sessionId": sid, "record": {"type": "kona/refused", "command": command, "why": why}}));
                            continue;
                        }
                        crate::ssh::Decision::Ask(hosts) => {
                            rec["kona_ssh"] = json!(hosts.iter().map(|h| json!({"label": h.label, "host": h.host, "user": h.user, "checked": !h.fingerprints.is_empty()})).collect::<Vec<_>>());
                        }
                    }
                }
                if rec.get("type").and_then(Value::as_str) == Some("result") {
                    let added = ledger.record_result(&sid, &folder, role_id.as_deref(), account_id.as_deref(), &rec);
                    rec["kona_turn_cost_usd"] = json!(added);
                }
                let _ = app.emit("session-event", json!({"sessionId": sid, "record": rec}));
            }
        });
    }
    {
        let (app, sid) = (app.clone(), id.clone());
        tauri::async_runtime::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let _ = app.emit("session-event", json!({"sessionId": sid, "record": {"type": "kona/stderr", "text": line}}));
            }
        });
    }
    {
        let (app, sid, tracker) = (app.clone(), id.clone(), sessions.tracker.clone());
        tauri::async_runtime::spawn(async move {
            let mut child = child;
            let code = tokio::select! {
                status = child.wait() => status.ok().and_then(|s| s.code()),
                _ = stop_rx => { let _ = child.kill().await; None }
            };
            // a session that has ended no longer counts against the limit
            if let Some(s) = app.try_state::<Sessions>() { s.map.lock().unwrap().remove(&sid); }
            // look at once what the session leaves behind
            { let (t, s) = (tracker.clone(), sid.clone()); let _ = tauri::async_runtime::spawn_blocking(move || t.ended(&s)).await; }
            let _ = app.emit("session-event", json!({"sessionId": sid, "record": {"type": "kona/exited", "code": code}}));
        });
    }

    sessions.map.lock().unwrap().insert(id.clone(), Handle { tx, stop: Some(stop_tx), role: role.as_ref().map(|r| r.id.clone()), folder: crate::projects::norm(std::path::Path::new(&folder)) });
    let _ = app.emit("session-event", json!({"sessionId": id, "record": {"type": "kona/started", "folder": folder, "roleId": role.as_ref().map(|r| r.id.clone()), "accountId": account.as_ref().map(|a| a.id.clone()), "resumed": resume.is_some(), "voice": persona.enabled, "ticketId": ticket.as_ref().map(|t| t.id.clone()), "workDir": work_dir, "lines": persona.lines_for(&project_name), "model": model, "mode": mode, "coveredByJob": covered}}));
    Ok(id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn handle(role: Option<&str>, folder: &str) -> Handle {
        let (tx, _rx) = mpsc::unbounded_channel::<String>();
        Handle { tx, stop: None, role: role.map(str::to_string), folder: folder.to_string() }
    }

    #[test]
    fn the_notes_of_the_skills_reach_the_instructions_in_the_order_of_the_skills() {
        let none = crate::skills::Kit::default();
        assert!(skill_notes(&none).is_none(), "no note, nothing added");
        let kit = crate::skills::Kit { notes: vec![("brainstorming".into(), "Use it when the idea is vague.".into()), ("bug-report".into(), "Use it for every bug.".into())], ..Default::default() };
        let text = skill_notes(&kit).unwrap();
        assert!(text.contains("- brainstorming: Use it when the idea is vague.") && text.contains("- bug-report: Use it for every bug."));
        assert!(text.find("brainstorming").unwrap() < text.find("bug-report").unwrap());
    }

    #[test]
    fn with_branches_the_notes_read_as_a_tree_and_a_skill_in_no_branch_hangs_off_the_job() {
        use crate::skills::{Branch, Kit};
        let kit = Kit {
            notes: vec![("release-checklist".into(), "Before shipping.".into()), ("bug-report".into(), "For every bug.".into()), ("plain-words".into(), "For anything the owner reads.".into())],
            branches: vec![Branch { name: "Shipping".into(), when: "the job is about a release".into(), skills: vec!["release-checklist".into()] }, Branch { name: "Empty".into(), when: String::new(), skills: vec![] }],
            ..Default::default()
        };
        let text = skill_notes(&kit).unwrap();
        assert!(text.contains("- Branch \"Shipping\" (take it when: the job is about a release)\n  - release-checklist: Before shipping."), "{text}");
        assert!(!text.contains("Empty"), "a branch with nothing under it says nothing");
        let rest = text.split("- Not in a branch").nth(1).expect("the loose skills are listed");
        assert!(rest.contains("  - bug-report: For every bug.") && rest.contains("  - plain-words"));
        assert!(!rest.contains("release-checklist"), "a skill is listed once");
        // a branch without a note on its skill still names the skill
        let bare = Kit { branches: vec![Branch { name: "A".into(), when: String::new(), skills: vec!["x".into()] }], ..Default::default() };
        assert!(skill_notes(&bare).unwrap().contains("- Branch \"A\"\n  - x"));
    }

    #[test]
    fn each_project_has_its_own_number_of_sessions_and_the_pc_has_a_ceiling() {
        assert!(cap_refusal(2, 2, 3).is_none(), "a project that allows three may start a third");
        assert!(cap_refusal(3, 3, 3).unwrap().contains("3 sessions are already open in this project"));
        assert!(cap_refusal(1, 1, 1).unwrap().contains("1 session is already open"));
        assert!(cap_refusal(0, 6, 3).unwrap().contains("across all projects"), "a quiet project is still stopped by a full PC");
    }

    #[test]
    fn a_person_is_busy_in_the_project_where_they_work_and_free_in_another() {
        let mut map = HashMap::new();
        map.insert("s1".to_string(), handle(Some("product"), "d:/nimbus"));
        map.insert("s2".to_string(), handle(None, "d:/nimbus")); // a session with no role keeps nobody busy
        assert_eq!(find_busy(&map, "product", "d:/nimbus"), Some("s1".to_string()));
        assert_eq!(find_busy(&map, "product", "d:/kona"), None, "another project is another place");
        assert_eq!(find_busy(&map, "design", "d:/nimbus"), None, "another person is free");
        map.remove("s1");
        assert_eq!(find_busy(&map, "product", "d:/nimbus"), None, "an ended session frees the person");
    }

    #[test]
    fn every_session_starts_knowing_kona_and_the_whole_team() {
        let team = crate::roles::starting_roles();
        let said = team_prompt(&team, Some("frontend")).unwrap();
        for r in &team { assert!(said.contains(&format!("{}, {}", r.person, r.name)), "{} is missing", r.person); }
        assert!(said.contains("Jiro, Frontend (you): Build and fix what people see and click."), "{said}");
        assert!(said.contains("Kiki, Product: Turn what the owner wants into small, clear tickets"), "{said}");
        assert!(!said.contains("You are working as the"), "the opening sentence is not repeated for each person");
        assert!(said.contains("inside Kona") && said.contains("list_team") && said.contains("list_connections") && said.contains("kona-screens"));
        assert!(team_prompt(&[], None).is_none(), "no team, no paragraph");
        assert!(team_prompt(&team, None).unwrap().matches("(you)").count() == 0, "with no role, nobody is you");
    }

    #[test]
    fn a_long_job_description_is_cut_at_a_word_and_never_inside_a_letter() {
        assert_eq!(job_line("You are working as the QA role. Try it. Then report. Third sentence."), "Try it. Then report.");
        let long = format!("You are working as the X role. {}", "Écrire des mots très longs, ".repeat(30));
        let cut = job_line(&long);
        assert!(cut.chars().count() <= 191 && cut.ends_with('…') && !cut.contains("  "), "{cut}");
        assert_eq!(job_line("You are working as the Product role."), "", "a brief with nothing after the opening says nothing twice");
        assert_eq!(job_line("You are working as the Secretary role, the front desk of the office. Answer questions. Then more."), "The front desk of the office. Answer questions.");
        assert_eq!(job_line("Does the books."),"Does the books.", "a brief the owner rewrote is used as it is");
    }
}
