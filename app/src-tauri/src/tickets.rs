// Tickets (feature F10): one plain file per ticket in the project, `.kona/tickets/T-0012.md`, so the owner can read, edit,
// back up and search them without Kona. A file starts with a few `key: value` lines between `---` marks, then the description,
// then `## Done when` and `## History`. Both Kona's window and the built-in tool server (mcp.rs) write through this file,
// so there is exactly one place that knows the format and the rules.
//   - Each write goes to a temporary file and is renamed over the ticket, so a reader never sees half a file.
//   - A new ticket reserves its number by creating the file with `create_new`, so two writers can never get the same number.
//   - Two writers changing the same ticket at the same instant could still lose one change; for one owner on one PC that is rare, and noted.
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

pub const STATUSES: [&str; 5] = ["backlog", "ready", "in-progress", "review", "done"];
pub const COPY_CHOICES: [&str; 3] = ["auto", "yes", "no"];

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Ticket {
    pub id: String,
    pub title: String,
    pub status: String,
    /// a role id, or None
    pub role: Option<String>,
    pub raised_by: String,
    pub sessions: Vec<String>,
    pub next: String,
    /// somebody (the owner, or an agent that needs an answer) says this card waits on the owner
    pub waiting: bool,
    pub created: String,
    pub updated: String,
    pub description: String,
    pub acceptance: String,
    pub history: Vec<String>,
    /// where its sessions work: "auto" (the role's setting), "yes" (its own copy of the repo) or "no" (the main folder)
    pub own_copy: String,
    /// the branch and the folder of its own copy, once one was made
    pub branch: String,
    pub worktree: String,
    /// the tickets that must be done before this one can start (a step of a workflow that comes after other steps)
    pub blocked_by: Vec<String>,
    /// the workflow this ticket is a step of, if any
    pub workflow: String,
    /// the tickets that carry on from this one: the next worker is given this ticket's handoff (decision 111)
    pub hands_off_to: Vec<String>,
    /// what the next worker must know: what is finished, what to know before starting, where to look. Written by the worker, before the ticket moves to review
    pub handoff: String,
}

#[derive(Deserialize, Default)]
pub struct NewTicket {
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub acceptance: String,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub next: String,
    #[serde(default)]
    pub own_copy: Option<String>,
    #[serde(default)]
    pub blocked_by: Vec<String>,
    #[serde(default)]
    pub workflow: String,
    #[serde(default)]
    pub hands_off_to: Vec<String>,
}

/// What to change. Every field is optional; only the ones present are touched. `role: ""` clears the role.
#[derive(Deserialize, Default)]
pub struct Patch {
    pub title: Option<String>,
    pub description: Option<String>,
    pub acceptance: Option<String>,
    pub status: Option<String>,
    pub role: Option<String>,
    pub next: Option<String>,
    pub waiting: Option<bool>,
    /// a line added to the history
    pub note: Option<String>,
    pub own_copy: Option<String>,
    /// the whole list of tickets this one waits for
    pub blocked_by: Option<Vec<String>>,
    /// the whole list of tickets that carry on from this one
    pub hands_off_to: Option<Vec<String>>,
    pub handoff: Option<String>,
    /// the name of the chain this ticket is in (every ticket of a chain carries the same one)
    pub workflow: Option<String>,
}

/// Local date and time as `2026-10-27 21:40`, asked of the SQLite already bundled (no time library needed).
pub fn now() -> String {
    Connection::open_in_memory()
        .and_then(|c| c.query_row("SELECT strftime('%Y-%m-%d %H:%M', 'now', 'localtime')", [], |r| r.get::<_, String>(0)))
        .unwrap_or_default()
}

pub fn dir(project_folder: &Path) -> PathBuf {
    project_folder.join(".kona").join("tickets")
}

pub fn valid_id(id: &str) -> bool {
    id.len() >= 6 && id.starts_with("T-") && id[2..].chars().all(|c| c.is_ascii_digit())
}

fn one_line(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn render(t: &Ticket) -> String {
    let mut s = String::from("---\n");
    let mut kv = |k: &str, v: &str| s.push_str(&format!("{k}: {}\n", one_line(v)));
    kv("id", &t.id);
    kv("title", &t.title);
    kv("status", &t.status);
    kv("role", t.role.as_deref().unwrap_or(""));
    kv("raised_by", &t.raised_by);
    kv("sessions", &t.sessions.join(", "));
    kv("next", &t.next);
    kv("waiting", if t.waiting { "true" } else { "false" });
    kv("own_copy", &t.own_copy);
    kv("branch", &t.branch);
    kv("worktree", &t.worktree);
    kv("blocked_by", &t.blocked_by.join(", "));
    kv("workflow", &t.workflow);
    kv("hands_off_to", &t.hands_off_to.join(", "));
    kv("created", &t.created);
    kv("updated", &t.updated);
    s.push_str("---\n");
    s.push_str(t.description.trim());
    s.push_str("\n\n## Done when\n");
    s.push_str(t.acceptance.trim());
    if !t.handoff.trim().is_empty() {
        s.push_str("\n\n## Handoff\n");
        s.push_str(t.handoff.trim());
    }
    s.push_str("\n\n## History\n");
    for h in &t.history {
        s.push_str(&format!("- {}\n", one_line(h)));
    }
    s
}

fn parse(text: &str) -> Option<Ticket> {
    let text = text.replace("\r\n", "\n");
    let rest = text.strip_prefix("---\n")?;
    let (head, body) = rest.split_once("\n---\n").or_else(|| rest.split_once("---\n"))?;
    let mut t = Ticket::default();
    for line in head.lines() {
        let Some((k, v)) = line.split_once(':') else { continue };
        let v = v.trim().to_string();
        match k.trim() {
            "id" => t.id = v,
            "title" => t.title = v,
            "status" => t.status = v,
            "role" => t.role = if v.is_empty() { None } else { Some(v) },
            "raised_by" => t.raised_by = v,
            "sessions" => t.sessions = v.split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect(),
            "next" => t.next = v,
            "waiting" => t.waiting = v == "true",
            "own_copy" => t.own_copy = v,
            "branch" => t.branch = v,
            "worktree" => t.worktree = v,
            "blocked_by" => t.blocked_by = v.split(',').map(|x| x.trim().to_string()).filter(|x| valid_id(x)).collect(),
            "workflow" => t.workflow = v,
            "hands_off_to" => t.hands_off_to = v.split(',').map(|x| x.trim().to_string()).filter(|x| valid_id(x)).collect(),
            "created" => t.created = v,
            "updated" => t.updated = v,
            _ => {}
        }
    }
    if !valid_id(&t.id) {
        return None;
    }
    if !STATUSES.contains(&t.status.as_str()) {
        t.status = "backlog".into();
    }
    if !COPY_CHOICES.contains(&t.own_copy.as_str()) {
        t.own_copy = "auto".into();
    }
    let (desc_and_done, history) = match body.split_once("\n## History\n") {
        Some((a, h)) => (a.to_string(), h.to_string()),
        None => (body.to_string(), String::new()),
    };
    // the order in the file is description, Done when, Handoff, History: a "## Handoff" line counts only after "## Done when", so a ticket from before handoffs, whose own text happens to hold such a line, is read as it was
    let (desc, done_and_handoff) = match desc_and_done.split_once("\n## Done when\n") {
        Some((d, a)) => (d.to_string(), a.to_string()),
        None => (desc_and_done, String::new()),
    };
    let (done, handoff) = match done_and_handoff.split_once("\n## Handoff\n") {
        Some((a, h)) => (a.to_string(), h.to_string()),
        None => (done_and_handoff, String::new()),
    };
    t.handoff = handoff.trim().to_string();
    t.description = desc.trim().to_string();
    t.acceptance = done.trim().to_string();
    t.history = history.lines().filter_map(|l| l.strip_prefix("- ")).map(str::to_string).collect();
    Some(t)
}

fn path_of(dir: &Path, id: &str) -> PathBuf {
    dir.join(format!("{id}.md"))
}

fn write(dir: &Path, t: &Ticket) -> Result<(), String> {
    let tmp = dir.join(format!("{}.md.tmp", t.id));
    fs::write(&tmp, render(t)).map_err(|e| format!("Could not save the ticket: {e}"))?;
    fs::rename(&tmp, path_of(dir, &t.id)).map_err(|e| format!("Could not save the ticket: {e}"))
}

pub fn list(dir: &Path) -> Vec<Ticket> {
    let Ok(rd) = fs::read_dir(dir) else { return vec![] };
    let mut out: Vec<Ticket> = rd
        .filter_map(Result::ok)
        .filter(|e| e.file_name().to_string_lossy().ends_with(".md"))
        .filter_map(|e| fs::read_to_string(e.path()).ok())
        .filter_map(|t| parse(&t))
        .collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

pub fn get(dir: &Path, id: &str) -> Result<Ticket, String> {
    if !valid_id(id) {
        return Err("That is not a ticket number".into());
    }
    let text = fs::read_to_string(path_of(dir, id)).map_err(|_| format!("There is no ticket {id}"))?;
    parse(&text).ok_or_else(|| format!("Ticket {id} could not be read"))
}

fn check_text(label: &str, s: &str, max: usize) -> Result<(), String> {
    if s.chars().count() > max {
        return Err(format!("The {label} is too long (more than {max} characters)"));
    }
    Ok(())
}

/// Make a ticket. `who` is the history's name for the writer: "the owner", or "session ab12cd34 (role: QA)".
pub fn create(dir: &Path, n: NewTicket, who: &str) -> Result<Ticket, String> {
    let title = one_line(&n.title);
    if title.is_empty() {
        return Err("A ticket needs a title".into());
    }
    check_text("title", &title, 140)?;
    check_text("description", &n.description, 20_000)?;
    check_text("done-when text", &n.acceptance, 10_000)?;
    let own_copy = n.own_copy.unwrap_or_else(|| "auto".into());
    if !COPY_CHOICES.contains(&own_copy.as_str()) {
        return Err("That is not a choice for where the ticket works".into());
    }
    if !n.hands_off_to.iter().all(|b| valid_id(b)) {
        return Err("That is not a ticket number".into());
    }
    if !n.blocked_by.iter().all(|b| valid_id(b)) {
        return Err("That is not a ticket number".into());
    }
    let status = n.status.unwrap_or_else(|| "backlog".into());
    if !STATUSES.contains(&status.as_str()) {
        return Err("That is not a column on the board".into());
    }
    fs::create_dir_all(dir).map_err(|e| format!("Could not make the tickets folder: {e}"))?;
    let top = list(dir).iter().filter_map(|t| t.id[2..].parse::<u32>().ok()).max().unwrap_or(0);
    for attempt in 1..=50 {
        let id = format!("T-{:04}", top + attempt);
        match fs::OpenOptions::new().write(true).create_new(true).open(path_of(dir, &id)) {
            Ok(mut f) => {
                let _ = f.write_all(b""); // the number is reserved now
                let at = now();
                let t = Ticket {
                    id, title, status: status.clone(), role: n.role.filter(|r| !r.is_empty()), raised_by: who.to_string(), sessions: vec![], next: one_line(&n.next),
                    waiting: false, created: at.clone(), updated: at.clone(), description: n.description, acceptance: n.acceptance,
                    history: vec![format!("{at} raised by {who}")], own_copy: own_copy.clone(), branch: String::new(), worktree: String::new(), blocked_by: n.blocked_by, workflow: n.workflow, hands_off_to: n.hands_off_to, handoff: String::new(),
                };
                write(dir, &t)?;
                return Ok(t);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Could not make the ticket: {e}")),
        }
    }
    Err("Could not find a free ticket number".into())
}

pub fn update(dir: &Path, id: &str, p: Patch, who: &str) -> Result<Ticket, String> {
    let mut t = get(dir, id)?;
    let at = now();
    let mut said: Vec<String> = vec![];
    let mut finished = false;
    if let Some(title) = p.title {
        let title = one_line(&title);
        if title.is_empty() {
            return Err("A ticket needs a title".into());
        }
        check_text("title", &title, 140)?;
        if title != t.title { said.push(format!("title changed by {who}")); t.title = title; }
    }
    if let Some(d) = p.description { check_text("description", &d, 20_000)?; if d.trim() != t.description { said.push(format!("description changed by {who}")); t.description = d; } }
    if let Some(a) = p.acceptance { check_text("done-when text", &a, 10_000)?; if a.trim() != t.acceptance { said.push(format!("done-when text changed by {who}")); t.acceptance = a; } }
    if let Some(s) = p.status {
        if !STATUSES.contains(&s.as_str()) {
            return Err("That is not a column on the board".into());
        }
        if s != t.status { finished = s == "done"; said.push(format!("moved from {} to {s} by {who}", t.status)); t.status = s; }
    }
    if let Some(r) = p.role {
        let r = if r.is_empty() { None } else { Some(r) };
        if r != t.role { said.push(format!("role set to {} by {who}", r.as_deref().unwrap_or("none"))); t.role = r; }
    }
    if let Some(n) = p.next { let n = one_line(&n); if n != t.next { t.next = n; said.push(format!("next step updated by {who}")); } }
    if let Some(w) = p.waiting && w != t.waiting { t.waiting = w; said.push(if w { format!("marked waiting on the owner by {who}") } else { format!("no longer waiting, said {who}") }); }
    if let Some(c) = p.own_copy {
        if !COPY_CHOICES.contains(&c.as_str()) {
            return Err("That is not a choice for where the ticket works".into());
        }
        if c != t.own_copy { said.push(format!("where it works set to {c} by {who}")); t.own_copy = c; }
    }
    if let Some(b) = p.blocked_by {
        if b.iter().any(|x| !valid_id(x) || x == &t.id) {
            return Err("A ticket can only wait for other tickets".into());
        }
        if b != t.blocked_by { said.push(if b.is_empty() { format!("no longer waits for other tickets, said {who}") } else { format!("now waits for {} by {who}", b.join(", ")) }); t.blocked_by = b; }
    }
    if let Some(b) = p.hands_off_to {
        if b.iter().any(|x| !valid_id(x) || x == &t.id) {
            return Err("A ticket can only hand off to other tickets".into());
        }
        if b != t.hands_off_to { said.push(if b.is_empty() { format!("no longer hands off to another ticket, said {who}") } else { format!("now hands off to {} by {who}", b.join(", ")) }); t.hands_off_to = b; }
    }
    if let Some(w) = p.workflow {
        let w = one_line(&w);
        if w.chars().count() > CHAIN_NAME_MAX { return Err(format!("A chain's name is at most {CHAIN_NAME_MAX} letters")); }
        if w != t.workflow { said.push(if w.is_empty() { format!("chain name cleared by {who}") } else { format!("chain named \"{w}\" by {who}") }); t.workflow = w; }
    }
    if let Some(h) = p.handoff { check_text("handoff", &h, 6_000)?; if h.trim() != t.handoff { said.push(format!("handoff written by {who}")); t.handoff = h.trim().to_string(); } }
    if let Some(n) = p.note {
        let n = one_line(&n);
        if !n.is_empty() { check_text("note", &n, 1_000)?; said.push(format!("note from {who}: {n}")); }
    }
    if said.is_empty() {
        return Ok(t);
    }
    t.updated = at.clone();
    for s in said { t.history.push(format!("{at} {s}")); }
    write(dir, &t)?;
    if finished {
        release_waiting(dir);
    }
    Ok(t)
}

/// The steps of a workflow wait in Backlog for the tickets before them. When a ticket is done (or removed), move the waiting ones that no longer wait for anything
/// open to Ready, and say so in their history. Only a ticket still in Backlog moves: one the owner already put elsewhere stays where it is.
pub fn release_waiting(dir: &Path) -> Vec<Ticket> {
    let all = list(dir);
    let mut freed = vec![];
    for t in all.iter().filter(|t| t.status == "backlog" && !t.blocked_by.is_empty()) {
        if t.blocked_by.iter().all(|b| all.iter().find(|x| &x.id == b).is_none_or(|x| x.status == "done")) {
            let at = now();
            let mut t = t.clone();
            t.status = "ready".into();
            t.updated = at.clone();
            t.history.push(format!("{at} moved from backlog to ready: everything it waited for is done"));
            if write(dir, &t).is_ok() {
                freed.push(t);
            }
        }
    }
    freed
}

/// Record the ticket's own copy of the repo (branch and folder).
pub fn set_worktree(dir: &Path, id: &str, branch: &str, path: &str, who: &str) -> Result<Ticket, String> {
    let mut t = get(dir, id)?;
    if t.branch == branch && t.worktree == path {
        return Ok(t);
    }
    let at = now();
    t.branch = branch.to_string();
    t.worktree = path.to_string();
    t.updated = at.clone();
    t.history.push(format!("{at} its own copy made on branch {branch} ({who})"));
    write(dir, &t)?;
    Ok(t)
}

/// The ticket's own copy was removed: forget the folder and branch, and say so in the history.
pub fn clear_worktree(dir: &Path, id: &str, why: &str) -> Result<Ticket, String> {
    let mut t = get(dir, id)?;
    let at = now();
    t.branch = String::new();
    t.worktree = String::new();
    t.updated = at.clone();
    t.history.push(format!("{at} {why}"));
    write(dir, &t)?;
    Ok(t)
}

/// Record that a session works on this ticket. A card still in Backlog or Ready moves to In progress.
pub fn link_session(dir: &Path, id: &str, session_id: &str, who: &str) -> Result<Ticket, String> {
    let mut t = get(dir, id)?;
    let at = now();
    if !t.sessions.iter().any(|s| s == session_id) { t.sessions.push(session_id.to_string()); }
    t.history.push(format!("{at} session {} started ({who})", &session_id[..session_id.len().min(8)]));
    if t.status == "backlog" || t.status == "ready" {
        t.history.push(format!("{at} moved from {} to in-progress", t.status));
        t.status = "in-progress".into();
    }
    t.updated = at;
    write(dir, &t)?;
    Ok(t)
}

pub fn remove(dir: &Path, id: &str) -> Result<(), String> {
    if !valid_id(id) {
        return Err("That is not a ticket number".into());
    }
    fs::remove_file(path_of(dir, id)).map_err(|e| format!("Could not remove the ticket: {e}"))?;
    release_waiting(dir);
    Ok(())
}

/// The tickets that hand off to this one and have a handoff written: what the person who starts this ticket is given to read first.
pub fn incoming(dir: &Path, id: &str) -> Vec<Ticket> {
    list(dir).into_iter().filter(|t| t.hands_off_to.iter().any(|x| x == id) && !t.handoff.trim().is_empty()).collect()
}

/// The tickets a ticket still waits for before it may start (decision 115). A ticket that hands off to this one must be in Review or Done: it cannot reach Review without its handoff,
/// so this also means the notes for this ticket exist. A ticket this one waits for in a workflow (`blocked_by`) must be Done, as `release_waiting` already requires. A link to a ticket that is gone waits for nothing.
pub fn waiting_for(all: &[Ticket], t: &Ticket) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    for p in all {
        if p.id == t.id { continue; }
        let gives = p.hands_off_to.iter().any(|x| x == &t.id) && p.status != "review" && p.status != "done";
        let holds = t.blocked_by.iter().any(|x| x == &p.id) && p.status != "done";
        if (gives || holds) && !out.iter().any(|(id, _)| id == &p.id) { out.push((p.id.clone(), p.status.clone())); }
    }
    out.sort();
    out
}

/// The sentence that says why a ticket cannot start yet, or None when it can. Only a ticket in Backlog or Ready is held: one already in progress, in review or done is not started again.
pub fn why_not_yet(dir: &Path, id: &str) -> Option<String> {
    let all = list(dir);
    let t = all.iter().find(|t| t.id == id)?;
    if t.status != "backlog" && t.status != "ready" { return None; }
    let w = waiting_for(&all, t);
    if w.is_empty() { return None; }
    let names = w.iter().map(|(i, s)| format!("{i} ({s})")).collect::<Vec<_>>().join(", ");
    Some(format!("{id} cannot start yet: it waits for {names}. A ticket starts when the tickets before it are in Review or Done, so their handoff notes are written."))
}

/// The longest name a chain can have.
pub const CHAIN_NAME_MAX: usize = 80;

/// A chain of the Board's Flow page: the tickets joined by arrows (hands off to, or waits for), in either direction. Its name is what the Flow page shows over it: the name it was given
/// (the `workflow` its tickets carry; see `name_chains` and `rename_chain`), else the title of its first ticket (the lowest-numbered one that nothing hands off to). Same rule as `flowChains` in `src/lib/flow.ts`.
pub struct Chain { pub name: String, pub ids: Vec<String>, pub finished: bool }

/// The chains of these tickets, the ones with work going first, then by lowest ticket number. A ticket with no arrow at all is in no chain. The ids of a chain are in the order work is handed on.
pub fn chains(all: &[Ticket]) -> Vec<Chain> {
    use std::collections::{BTreeMap, HashMap, HashSet};
    let have: HashSet<&str> = all.iter().map(|t| t.id.as_str()).collect();
    let mut edges: Vec<(&str, &str)> = Vec::new();
    for t in all {
        for to in &t.hands_off_to { if to != &t.id && have.contains(to.as_str()) && !edges.contains(&(t.id.as_str(), to.as_str())) { edges.push((t.id.as_str(), to.as_str())); } }
        for from in &t.blocked_by { if from != &t.id && have.contains(from.as_str()) && !edges.contains(&(from.as_str(), t.id.as_str())) { edges.push((from.as_str(), t.id.as_str())); } }
    }
    let mut near: HashMap<&str, Vec<&str>> = HashMap::new();
    for (a, b) in &edges { near.entry(a).or_default().push(b); near.entry(b).or_default().push(a); }
    let by_id: BTreeMap<&str, &Ticket> = all.iter().map(|t| (t.id.as_str(), t)).collect();
    // each ticket's column: one more than the furthest column of anything that hands off to it (a loop cannot hang it)
    fn level<'a>(id: &'a str, edges: &[(&'a str, &'a str)], memo: &mut HashMap<&'a str, usize>, path: &mut HashSet<&'a str>) -> usize {
        if let Some(v) = memo.get(id) { return *v; }
        if !path.insert(id) { return 0; }
        let v = edges.iter().filter(|e| e.1 == id).map(|e| level(e.0, edges, memo, path) + 1).max().unwrap_or(0);
        path.remove(id);
        memo.insert(id, v);
        v
    }
    let mut memo: HashMap<&str, usize> = HashMap::new();
    let mut seen: HashSet<&str> = HashSet::new();
    let mut out: Vec<Chain> = Vec::new();
    for (&id, _) in &by_id {
        if seen.contains(id) || !near.contains_key(id) { continue; }
        let mut ids: Vec<&str> = Vec::new();
        let mut todo = vec![id];
        seen.insert(id);
        while let Some(x) = todo.pop() { ids.push(x); for n in near.get(x).into_iter().flatten() { if seen.insert(n) { todo.push(n); } } }
        ids.sort();
        let start = ids.iter().find(|i| !edges.iter().any(|e| e.1 == **i)).copied().unwrap_or(ids[0]);
        let first = by_id[start];
        // the name the chain was given (every ticket of it carries it): the first ticket's, else the first other ticket that has one, else the first ticket's title
        let name = std::iter::once(start).chain(ids.iter().copied()).map(|i| by_id[i].workflow.trim()).find(|w| !w.is_empty()).map(str::to_string).unwrap_or_else(|| first.title.clone());
        let finished = ids.iter().all(|i| by_id[i].status == "done");
        let mut ordered = ids.clone();
        ordered.sort_by_key(|i| (level(i, &edges, &mut memo, &mut HashSet::new()), *i));
        out.push(Chain { name, ids: ordered.into_iter().map(str::to_string).collect(), finished });
    }
    out.sort_by(|a, b| a.finished.cmp(&b.finished).then(a.ids.iter().min().cmp(&b.ids.iter().min())));
    out
}

/// A handoff is enough to pass on when it says something: more than a few words (Kona cannot judge it better than that; the owner reads it in Review).
pub fn handoff_enough(h: &str) -> bool {
    h.split_whitespace().count() >= 8
}

/// The paragraph that tells a session which ticket it works on. `before` are the tickets that hand off to it.
pub fn prompt_for(t: &Ticket, main_folder: &str, before: &[Ticket]) -> String {
    let mut p = format!("You are working on ticket {}: {}.", t.id, t.title);
    if !t.description.trim().is_empty() { p.push_str(&format!(" What it is: {}", one_line(&t.description))); }
    if !t.acceptance.trim().is_empty() { p.push_str(&format!(" It is done when: {}", one_line(&t.acceptance))); }
    if !t.worktree.is_empty() {
        p.push_str(&format!(" You are working in this ticket's own copy of the repository, on the branch {}. Commit your work there when it is ready; do not switch branches.", t.branch));
        // the copy holds only what Git tracks, and `.kona` is not tracked, so the owner's mockups are only in the main folder (read only, see `copy_read_rules`)
        p.push_str(&format!(" The mockups are not in your copy. They are in the main project folder, at {}/.kona/mockups/<card>/. You may read them there; do not change them.", slashes(main_folder)));
    }
    for b in before { p.push_str(&format!(" Handoff from {} ({}), read it before you start: {}", b.id, b.title, one_line(&b.handoff))); }
    if !t.hands_off_to.is_empty() { p.push_str(&format!(" This ticket hands off to {}. Before you move it to review, write its handoff with update_ticket (handoff): what is finished, what the next person must know before starting, and where to look (files, notes, ticket numbers). Kona does not let it move to review without one.", t.hands_off_to.join(", "))); }
    p.push_str(" You can read and change tickets with the kona-board tools. Keep this ticket's next step up to date with update_ticket. When your part is ready for the owner to look at, move it to review. Never move a ticket to done: only the owner does that.");
    p
}

fn slashes(p: &str) -> String {
    p.replace('\\', "/").trim_end_matches('/').to_string()
}

/// The one thing a ticket's own copy may read outside itself: the owner's mockups in the main folder. A read rule, so the session can read them and
/// still has to ask before it writes there (tried with Claude Code 2.1.293: `--add-dir` let a session write into them too).
/// The skills of the person live in `.kona/role-plugins` of the main folder too, and a skill's template files are read from there (a copy was refused them
/// in the same test), so the same kind of rule covers that folder.
pub fn copy_read_rules(main_folder: &str) -> Vec<String> {
    let main = slashes(main_folder);
    vec![format!("Read({main}/.kona/mockups/**)"), format!("Read({main}/.kona/role-plugins/**)")]
}

/// A title cut at a word to at most `CHAIN_NAME_MAX` letters, for the name a chain gets when nobody gave it one.
fn auto_name(title: &str) -> String {
    let t = one_line(title);
    if t.chars().count() <= CHAIN_NAME_MAX { return t; }
    let cut: String = t.chars().take(CHAIN_NAME_MAX).collect();
    let at = cut.rfind(' ').filter(|i| *i > CHAIN_NAME_MAX / 2).unwrap_or(cut.len());
    cut[..at].trim_end_matches([',', ':', ';', '-', ' ']).to_string()
}

/// Every chain has a name of its own that stays when a ticket's title is edited or a ticket is added in front: a chain none of whose tickets carries one gets the title of its first ticket
/// (cut at a word) written into all its tickets, and a ticket linked into a named chain takes the chain's name. A ticket with no arrow is in no chain and gets nothing. Writes only what is missing.
pub fn name_chains(dir: &Path) {
    let all = list(dir);
    for c in chains(&all) {
        let named = all.iter().any(|t| c.ids.contains(&t.id) && !t.workflow.trim().is_empty());
        let fill = if named { c.name.clone() } else { auto_name(&c.name) };
        for id in &c.ids {
            if all.iter().find(|t| &t.id == id).is_some_and(|t| t.workflow.trim().is_empty()) {
                let _ = update(dir, id, Patch { workflow: Some(fill.clone()), ..Default::default() }, "Kona");
            }
        }
    }
}

/// Give a chain its name: every ticket of it carries the same one. The ticket may be any of the chain; a ticket with no arrow is in no chain. Returns the chain as it was before (with its old name).
pub fn rename_chain(dir: &Path, ticket_id: &str, name: &str, who: &str) -> Result<Chain, String> {
    let name = one_line(name);
    if name.is_empty() { return Err("A chain needs a name".into()); }
    if name.chars().count() > CHAIN_NAME_MAX { return Err(format!("A chain's name is at most {CHAIN_NAME_MAX} letters")); }
    let c = chains(&list(dir)).into_iter().find(|c| c.ids.iter().any(|i| i == ticket_id)).ok_or("That ticket is in no chain: it has no arrow to another ticket")?;
    for id in &c.ids { update(dir, id, Patch { workflow: Some(name.clone()), ..Default::default() }, who)?; }
    Ok(c)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_session_in_a_ticket_copy_is_told_where_the_mockups_are_and_may_only_read_them() {
        let t = Ticket { id: "T-0001".into(), title: "Sign in".into(), worktree: "x".into(), branch: "feat/T-0001".into(), ..Default::default() };
        assert_eq!(copy_read_rules("D:\\work\\school\\"), ["Read(D:/work/school/.kona/mockups/**)", "Read(D:/work/school/.kona/role-plugins/**)"]);
        let p = prompt_for(&t, "D:\\work\\school", &[]);
        assert!(p.contains("D:/work/school/.kona/mockups/<card>/") && p.contains("do not change them"));
        // a session in the main folder has them already and is told nothing about them
        let main = Ticket { worktree: String::new(), ..t };
        assert!(!prompt_for(&main, "D:\\work\\school", &[]).contains("mockups"));
    }

    #[test]
    fn a_ticket_written_before_handoffs_is_read_whole_and_kept_when_it_is_saved_again() {
        let dir = std::env::temp_dir().join(format!("kona-tickets-old-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        // the format of 0.51.0: no hands_off_to line, no Handoff section; its own text even holds a heading called Handoff
        let old = "---\nid: T-0007\ntitle: Old ticket\nstatus: review\nrole: frontend\nraised_by: the owner\nsessions: \nnext: \nwaiting: false\nown_copy: auto\nbranch: \nworktree: \nblocked_by: T-0003\nworkflow: launch\ncreated: 2026-11-01 10:00\nupdated: 2026-11-02 10:00\n---\nDescribe the page.\n\n## Handoff\nthis is part of the description\n\n## Done when\nIt looks right.\n\n## History\n- 2026-11-01 10:00 raised by the owner\n";
        fs::write(dir.join("T-0007.md"), old).unwrap();
        let t = get(&dir, "T-0007").unwrap();
        assert!(t.hands_off_to.is_empty() && t.handoff.is_empty(), "nothing is invented");
        assert!(t.description.contains("part of the description") && t.acceptance == "It looks right.", "{} / {}", t.description, t.acceptance);
        assert_eq!((t.status.as_str(), t.blocked_by.clone(), t.workflow.as_str()), ("review", vec!["T-0003".to_string()], "launch"), "what was there is kept");
        // saving it again with something new keeps all of it
        let saved = update(&dir, "T-0007", Patch { handoff: Some("Finished. The page is in index.html. Next read the footer file before you start.".into()), hands_off_to: Some(vec!["T-0008".into()]), ..Default::default() }, "the owner").unwrap();
        assert_eq!(saved.workflow, "launch");
        let again = get(&dir, "T-0007").unwrap();
        assert!(again.description.contains("part of the description") && again.acceptance == "It looks right." && again.handoff.starts_with("Finished.") && again.hands_off_to == vec!["T-0008".to_string()]);
        assert_eq!(again.history.len(), 3, "the history grew by the two changes");
        let _ = fs::remove_dir_all(&dir);
    }
}
