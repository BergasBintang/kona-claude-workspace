// Worktrees: a second working copy of a project's repo on its own branch, so a ticket's session cannot step on the main folder
// or on another ticket (feature F10, and the base of the worktree graph, F9). Kona only runs Git's own `git worktree` commands.
// Copies live inside the project's hidden `.kona/worktrees/<ticket>` folder, which Git already ignores.
use serde::Serialize;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Run `git` in `dir` and return what it printed. Never asks anything on a terminal.
pub fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    let out = Command::new("git")
        .args(args)
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .creation_flags(0x0800_0000)
        .output()
        .map_err(|e| format!("Could not run Git: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if err.is_empty() { format!("Git said no (exit code {})", out.status.code().unwrap_or(-1)) } else { err })
    }
}

pub fn is_repo(dir: &Path) -> bool {
    dir.join(".git").exists()
}

/// `Login page!` becomes `login-page`: lower case, letters and digits, at most 30 characters.
pub fn slug(title: &str) -> String {
    let mut s = String::new();
    for c in title.to_lowercase().chars() {
        if c.is_ascii_alphanumeric() { s.push(c); } else if !s.ends_with('-') { s.push('-'); }
    }
    s.trim_matches('-').chars().take(30).collect::<String>().trim_end_matches('-').to_string()
}

pub fn dir_for(project: &Path, ticket_id: &str) -> PathBuf {
    project.join(".kona").join("worktrees").join(ticket_id)
}

pub fn norm(p: &str) -> String {
    p.replace('\\', "/").trim_end_matches('/').to_lowercase()
}

/// `git worktree list`: path, branch (empty when detached), head commit.
#[derive(Serialize, Clone)]
pub struct Entry {
    pub path: String,
    pub branch: String,
    pub head: String,
    pub is_main: bool,
}

pub fn list(project: &Path) -> Result<Vec<Entry>, String> {
    let text = git(project, &["worktree", "list", "--porcelain"])?;
    let mut out: Vec<Entry> = vec![];
    for block in text.split("\n\n") {
        let mut e = Entry { path: String::new(), branch: String::new(), head: String::new(), is_main: out.is_empty() };
        for l in block.lines() {
            if let Some(p) = l.strip_prefix("worktree ") { e.path = p.trim().to_string(); }
            else if let Some(h) = l.strip_prefix("HEAD ") { e.head = h.trim().chars().take(8).collect(); }
            else if let Some(b) = l.strip_prefix("branch ") { e.branch = b.trim().trim_start_matches("refs/heads/").to_string(); }
        }
        if !e.path.is_empty() { out.push(e); }
    }
    Ok(out)
}

pub struct Created {
    pub branch: String,
    pub path: PathBuf,
}

/// Make (or find again) the ticket's own copy: `.kona/worktrees/T-0012` on the branch `feat/T-0012-login-page`, started from where the
/// main folder is now. A copy that already exists is reused, so a second session on the ticket continues in the same place.
pub fn ensure(project: &Path, ticket_id: &str, title: &str) -> Result<Created, String> {
    if !is_repo(project) {
        return Err("This project is not a Git repository, so it cannot have its own copies".into());
    }
    git(project, &["rev-parse", "--verify", "HEAD"]).map_err(|_| "This repository has no commits yet, so it cannot have its own copies".to_string())?;
    let path = dir_for(project, ticket_id);
    let want = norm(&path.to_string_lossy());
    if let Some(e) = list(project)?.into_iter().find(|e| norm(&e.path) == want)
        && path.exists() {
            return Ok(Created { branch: e.branch, path });
        }
    let slug = slug(title);
    let branch = if slug.is_empty() { format!("feat/{ticket_id}") } else { format!("feat/{ticket_id}-{slug}") };
    let p = path.to_string_lossy().to_string();
    let _ = git(project, &["worktree", "prune"]); // forget copies whose folder was deleted by hand
    let exists = git(project, &["rev-parse", "--verify", "--quiet", &format!("refs/heads/{branch}")]).is_ok();
    if exists { git(project, &["worktree", "add", &p, &branch])?; } else { git(project, &["worktree", "add", "-b", &branch, &p])?; }
    Ok(Created { branch, path })
}

#[derive(Serialize, Default)]
pub struct Status {
    pub exists: bool,
    pub branch: String,
    /// commits on the branch that the main folder's branch does not have
    pub ahead: u32,
    /// commits on the main folder's branch that the branch does not have
    pub behind: u32,
    /// files changed and not committed
    pub changed: u32,
    /// the branch the main folder is on
    pub base: String,
}

pub fn status(project: &Path, worktree: &Path, branch: &str) -> Status {
    let mut s = Status { branch: branch.to_string(), ..Default::default() };
    if !worktree.exists() {
        return s;
    }
    s.exists = true;
    s.base = git(project, &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap_or_default();
    if let Ok(t) = git(worktree, &["status", "--porcelain"]) {
        s.changed = t.lines().filter(|l| !l.trim().is_empty()).count() as u32;
    }
    if !branch.is_empty() && !s.base.is_empty()
        && let Ok(t) = git(project, &["rev-list", "--left-right", "--count", &format!("{}...{}", s.base, branch)]) {
            let mut it = t.split_whitespace();
            s.behind = it.next().and_then(|x| x.parse().ok()).unwrap_or(0);
            s.ahead = it.next().and_then(|x| x.parse().ok()).unwrap_or(0);
        }
    s
}

/// Run `git` and return the exit code with what it printed, for commands where a non-zero exit is an answer, not a failure.
fn git_code(dir: &Path, args: &[&str]) -> (i32, String) {
    match Command::new("git").args(args).current_dir(dir).env("GIT_TERMINAL_PROMPT", "0").creation_flags(0x0800_0000).output() {
        Ok(o) => (o.status.code().unwrap_or(-1), String::from_utf8_lossy(&o.stdout).trim().to_string()),
        Err(_) => (-1, String::new()),
    }
}

/// One line of the worktree graph.
#[derive(Serialize)]
pub struct Info {
    pub path: String,
    pub branch: String,
    pub head: String,
    pub is_main: bool,
    /// the folder is gone (deleted by hand); `git worktree prune` forgets it
    pub missing: bool,
    pub ahead: u32,
    pub behind: u32,
    pub changed: u32,
    /// files that would clash if this branch were merged into the main folder's branch (empty when it merges cleanly)
    pub conflicts: Vec<String>,
    pub last_subject: String,
    pub last_when: String,
    /// a folder under `.kona/worktrees` that Git no longer knows (a removal that stopped half way); `changed` then counts the files in it
    pub leftover: bool,
}

const DEPS: [&str; 6] = ["node_modules", ".astro", ".next", "dist", "target", ".git"];

/// Files in a leftover folder that are not just rebuildable folders (`node_modules` and the like). Stops counting at 5000.
fn real_files(dir: &Path) -> u32 {
    fn walk(d: &Path, n: &mut u32) {
        let Ok(rd) = std::fs::read_dir(d) else { return };
        for e in rd.flatten() {
            if *n >= 5000 { return; }
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_symlink() { continue; }
            if ft.is_dir() {
                if !DEPS.iter().any(|x| e.file_name().to_string_lossy().eq_ignore_ascii_case(x)) { walk(&e.path(), n); }
            } else { *n += 1; }
        }
    }
    let mut n = 0;
    walk(dir, &mut n);
    n
}

/// Folders in `.kona/worktrees` that `git worktree list` does not show: what is left when a removal stopped half way.
/// The branch is guessed from the folder name (`T-0012` is `feat/T-0012-...`).
pub fn orphans(project: &Path, listed: &[Entry]) -> Vec<Entry> {
    let Ok(rd) = std::fs::read_dir(project.join(".kona").join("worktrees")) else { return vec![] };
    let known: Vec<String> = listed.iter().map(|e| norm(&e.path)).collect();
    let mut out: Vec<Entry> = vec![];
    for e in rd.flatten() {
        if !e.file_type().map(|t| t.is_dir()).unwrap_or(false) { continue; }
        let path = e.path().to_string_lossy().to_string();
        if known.contains(&norm(&path)) { continue; }
        let id = e.file_name().to_string_lossy().to_string();
        let branch = git(project, &["branch", "--format=%(refname:short)", "--list", &format!("feat/{id}"), &format!("feat/{id}-*")]).ok()
            .and_then(|t| t.lines().next().map(|l| l.trim().to_string())).unwrap_or_default();
        out.push(Entry { path, branch, head: String::new(), is_main: false });
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    out
}

fn counts(project: &Path, base: &str, branch: &str) -> (u32, u32) {
    // `base...branch` with --left-right: the left number is what only the base has (behind), the right what only the branch has (ahead)
    let (code, t) = git_code(project, &["rev-list", "--left-right", "--count", &format!("{base}...{branch}")]);
    if code != 0 { return (0, 0); }
    let mut it = t.split_whitespace();
    let behind = it.next().and_then(|x| x.parse().ok()).unwrap_or(0);
    let ahead = it.next().and_then(|x| x.parse().ok()).unwrap_or(0);
    (ahead, behind)
}

/// What a merge of `branch` into `base` would clash on, without touching anything (`git merge-tree`, Git 2.38 or newer).
pub fn conflicts_of(project: &Path, base: &str, branch: &str) -> Vec<String> {
    let (code, out) = git_code(project, &["merge-tree", "--write-tree", "--name-only", "--no-messages", base, branch]);
    if code != 1 { return vec![]; }
    out.lines().skip(1).map(|l| l.trim().to_string()).filter(|l| !l.is_empty()).collect()
}

pub fn overview(project: &Path) -> Result<Vec<Info>, String> {
    let mut entries = list(project)?;
    let base = entries.first().map(|e| e.branch.clone()).unwrap_or_default();
    let left: Vec<String> = orphans(project, &entries).into_iter().map(|e| { let p = norm(&e.path); entries.push(e); p }).collect();
    Ok(entries.into_iter().map(|e| {
        let leftover = left.contains(&norm(&e.path));
        let missing = !leftover && !Path::new(&e.path).exists();
        let mut i = Info { path: e.path.clone(), branch: e.branch.clone(), head: e.head.clone(), is_main: e.is_main, missing, ahead: 0, behind: 0, changed: 0, conflicts: vec![], last_subject: String::new(), last_when: String::new(), leftover };
        if leftover {
            i.changed = real_files(Path::new(&e.path));
        } else if !missing {
            if let Ok(t) = git(Path::new(&e.path), &["status", "--porcelain", "--untracked-files=normal"]) {
                i.changed = t.lines().filter(|l| !l.trim().is_empty()).count() as u32;
            }
            let (_, log) = git_code(Path::new(&e.path), &["log", "-1", "--format=%s%x1f%cr"]);
            let mut parts = log.split('\u{1f}');
            i.last_subject = parts.next().unwrap_or("").to_string();
            i.last_when = parts.next().unwrap_or("").to_string();
        }
        if !e.is_main && !e.branch.is_empty() && !base.is_empty() {
            let (a, b) = counts(project, &base, &e.branch);
            i.ahead = a;
            i.behind = b;
            if a > 0 && !leftover { i.conflicts = conflicts_of(project, &base, &e.branch); }
        }
        i
    }).collect())
}

/// The copy at `path`, the main folder's branch, and whether it is a leftover folder Git has already forgotten.
fn find(project: &Path, path: &str) -> Result<(Entry, String, bool), String> {
    let entries = list(project)?;
    let base = entries.first().map(|e| e.branch.clone()).unwrap_or_default();
    let want = norm(path);
    let lost = orphans(project, &entries);
    if let Some(e) = entries.into_iter().find(|e| norm(&e.path) == want) {
        if e.is_main { return Err("That is the main folder, not a copy".into()); }
        return Ok((e, base, false));
    }
    let e = lost.into_iter().find(|e| norm(&e.path) == want).ok_or("That folder is not one of this project's worktrees")?;
    Ok((e, base, true))
}

/// Merge a copy's branch into the main folder's branch with a merge commit. Refuses unless the main folder has no uncommitted changes
/// to tracked files and the merge would be clean; if Git fails half way, the merge is undone.
pub fn merge(project: &Path, path: &str, label: &str) -> Result<String, String> {
    let (e, base, leftover) = find(project, path)?;
    if leftover { return Err("That is a leftover folder Git no longer knows, not a working copy. Remove it instead".into()); }
    if e.branch.is_empty() { return Err("That copy is not on a branch".into()); }
    if base.is_empty() { return Err("The main folder is not on a branch".into()); }
    let dirty = git(project, &["status", "--porcelain", "--untracked-files=no"])?;
    if !dirty.trim().is_empty() { return Err(format!("The main folder has changes that are not committed. Commit or put them away first, then merge. (Branch: {base})")); }
    let (ahead, _) = counts(project, &base, &e.branch);
    if ahead == 0 { return Err("There is nothing to merge: the branch has no commits the main folder lacks".into()); }
    let clash = conflicts_of(project, &base, &e.branch);
    if !clash.is_empty() { return Err(format!("The merge would clash on: {}", clash.join(", "))); }
    let msg = if label.is_empty() { format!("Merge branch '{}'", e.branch) } else { format!("Merge branch '{}' ({label})", e.branch) };
    match git(project, &["merge", "--no-ff", "-m", &msg, &e.branch]) {
        Ok(_) => Ok(format!("Merged {} into {} ({} {}).", e.branch, base, ahead, if ahead == 1 { "commit" } else { "commits" })),
        Err(err) => { let _ = git(project, &["merge", "--abort"]); Err(format!("Git could not merge, and the merge was undone: {err}")) }
    }
}

/// Remove a copy's folder. Without `discard` it refuses while files are changed and not committed, and keeps a branch that has
/// commits the main folder lacks. With `discard` it throws the changes and the unmerged branch away.
///
/// It works in four steps and reports each one, so the screen can show which step stopped and why. A step that stops (a locked
/// folder on Windows, say) leaves the later ones waiting; running it again picks up where it stopped, also when Git has already
/// forgotten the copy and only the leftover folder is there.
#[derive(Serialize, Clone)]
pub struct Step {
    pub id: String,
    pub label: String,
    /// waiting, done, kept (done on purpose, nothing deleted), skipped (nothing to do) or failed
    pub state: String,
    pub detail: String,
}

#[derive(Serialize)]
pub struct Report {
    pub ok: bool,
    pub message: String,
    /// what the owner can do about the step that failed
    pub hint: String,
    pub steps: Vec<Step>,
    /// the folder is gone and Git has forgotten the copy (the ticket may start a new one)
    pub cleared: bool,
}

fn plural(n: u32, one: &str, many: &str) -> String { format!("{n} {}", if n == 1 { one } else { many }) }

/// What Windows meant, in words.
fn why(e: &std::io::Error) -> String {
    match e.raw_os_error() {
        Some(32) => "another program is using it".into(),
        Some(5) => "Windows refused access (a program may be using it)".into(),
        Some(145) => "the folder is not empty".into(),
        _ => e.to_string(),
    }
}

fn unlock(p: &Path) {
    if let Ok(m) = std::fs::metadata(p) {
        let mut perm = m.permissions();
        if perm.readonly() {
            #[allow(clippy::permissions_set_readonly_false)]
            perm.set_readonly(false);
            let _ = std::fs::set_permissions(p, perm);
        }
    }
}

/// Delete everything inside `dir` that can be deleted and list what could not, with the reason.
fn sweep(dir: &Path, blocked: &mut Vec<(PathBuf, String)>) {
    let rd = match std::fs::read_dir(dir) { Ok(r) => r, Err(e) => { blocked.push((dir.to_path_buf(), why(&e))); return; } };
    for ent in rd.flatten() {
        let p = ent.path();
        let Ok(ft) = ent.file_type() else { continue };
        if ft.is_dir() && !ft.is_symlink() {
            sweep(&p, blocked);
            if let Err(e) = std::fs::remove_dir(&p) { if p.exists() { blocked.push((p, why(&e))); } }
        } else {
            // a file, or a link (a junction or a folder link is taken off, never followed)
            let r = std::fs::remove_file(&p)
                .or_else(|_| { unlock(&p); std::fs::remove_file(&p) })
                .or_else(|e| if ft.is_symlink() { std::fs::remove_dir(&p) } else { Err(e) });
            if let Err(e) = r { if p.exists() { blocked.push((p, why(&e))); } }
        }
    }
}

/// Delete a folder the way Git cannot on Windows: long paths, read-only files, and a program that lets go a moment later.
/// Tries three times. Returns what is still there, with the reasons (empty when the folder is gone).
pub fn force_delete(dir: &Path) -> Vec<(PathBuf, String)> {
    let mut blocked = vec![];
    for attempt in 0..3 {
        blocked.clear();
        sweep(dir, &mut blocked);
        if blocked.is_empty() { if let Err(e) = std::fs::remove_dir(dir) { if dir.exists() { blocked.push((dir.to_path_buf(), why(&e))); } } }
        if !dir.exists() { return vec![]; }
        if attempt < 2 { std::thread::sleep(std::time::Duration::from_millis(400)); }
    }
    blocked
}

fn set(steps: &mut [Step], id: &str, state: &str, detail: impl Into<String>) {
    if let Some(s) = steps.iter_mut().find(|s| s.id == id) { s.state = state.into(); s.detail = detail.into(); }
}

fn blocked_text(dir: &Path, blocked: &[(PathBuf, String)]) -> String {
    let rel = |p: &Path| p.strip_prefix(dir).map(|r| r.to_string_lossy().to_string()).unwrap_or_else(|_| p.to_string_lossy().to_string());
    // a parent folder that "is not empty" is only the result of the real blocker below it, so it is left out when there is one
    let real: Vec<&(PathBuf, String)> = blocked.iter().filter(|(_, w)| !w.contains("not empty")).collect();
    let shown: Vec<&(PathBuf, String)> = if real.is_empty() { blocked.iter().collect() } else { real };
    let mut t = shown.iter().take(3).map(|(p, w)| format!("{}: {}", rel(p), w)).collect::<Vec<_>>().join("; ");
    if shown.len() > 3 { t.push_str(&format!("; and {} more", shown.len() - 3)); }
    t
}

fn fail(mut steps: Vec<Step>, id: &str, detail: String, hint: &str) -> Result<Report, String> {
    set(&mut steps, id, "failed", detail.clone());
    let label = steps.iter().find(|s| s.id == id).map(|s| s.label.clone()).unwrap_or_default();
    Ok(Report { ok: false, message: format!("Stopped at “{label}”. {detail}"), hint: hint.to_string(), steps, cleared: false })
}

#[cfg(test)]
pub fn remove(project: &Path, path: &str, discard: bool) -> Result<Report, String> { remove_with(project, path, discard, &|_| {}) }

/// Like `remove`, and `on` hears the steps each time one starts ("running") or ends, so the screen can show them while they happen.
pub fn remove_with(project: &Path, path: &str, discard: bool, on: &dyn Fn(&[Step])) -> Result<Report, String> {
    let (e, base, leftover) = find(project, path)?;
    let dir = PathBuf::from(&e.path);
    let mut steps: Vec<Step> = [("check", "Look for work that is not saved"), ("folder", "Delete the folder"), ("forget", "Tell Git the copy is gone"), ("branch", "Delete the branch")]
        .iter().map(|(id, label)| Step { id: id.to_string(), label: label.to_string(), state: "waiting".into(), detail: String::new() }).collect();

    // 1. work that would be lost
    set(&mut steps, "check", "running", ""); on(&steps);
    let exists = dir.exists();
    let changed = if leftover { real_files(&dir) } else if exists { git(&dir, &["status", "--porcelain", "--untracked-files=normal"]).map(|t| t.lines().filter(|l| !l.trim().is_empty()).count() as u32).unwrap_or(0) } else { 0 };
    let (ahead, _) = if !e.branch.is_empty() && !base.is_empty() { counts(project, &base, &e.branch) } else { (0, 0) };
    if changed > 0 && !discard {
        let d = if leftover { format!("{} in this leftover folder that Git no longer tracks.", plural(changed, "file is", "files are")) } else { format!("{} changed and not committed in that copy.", plural(changed, "file is", "files are")) };
        return fail(steps, "check", d, "Save what you need from the folder, or tick the box to throw it away, then try again.");
    }
    set(&mut steps, "check", "done", if changed > 0 { format!("{} will be thrown away.", plural(changed, "file", "files")) } else { "Nothing unsaved.".into() });
    on(&steps);

    // 2. the folder: Git first, then Kona itself for what Git leaves behind
    if !exists {
        set(&mut steps, "folder", "skipped", "The folder was already gone.");
    } else {
        set(&mut steps, "folder", "running", ""); on(&steps);
        let mut note = String::from("Git deleted it.");
        if !leftover {
            let mut args = vec!["worktree", "remove"];
            if discard { args.push("--force"); }
            args.push(&e.path);
            if let Err(g) = git(project, &args) {
                let first = g.lines().next().unwrap_or("").to_string();
                if g.contains("locked working tree") { return fail(steps, "folder", first, "The copy is locked in Git. Run “git worktree unlock” on it, then try again."); }
                if g.contains("use --force") && !discard { return fail(steps, "folder", first, "Git wants the changes dealt with first. Tick the box to throw them away, then try again."); }
                note = format!("Git could not delete all of it ({first}), so Kona deleted the rest itself.");
            }
        } else {
            note = "Kona deleted the leftover folder.".into();
        }
        if dir.exists() {
            let blocked = force_delete(&dir);
            if !blocked.is_empty() {
                let d = format!("Still there: {}", blocked_text(&dir, &blocked));
                return fail(steps, "folder", d, "Close any terminal, editor or dev server that is using this folder (Leftovers lists programs Kona started), then press Try again. Only the steps not done yet run again.");
            }
        }
        set(&mut steps, "folder", "done", note);
    }
    on(&steps);

    // 3. Git's own list
    set(&mut steps, "forget", "running", ""); on(&steps);
    let _ = git(project, &["worktree", "prune"]);
    let listed = list(project).map(|l| l.iter().any(|x| norm(&x.path) == norm(&e.path))).unwrap_or(false);
    if listed { return fail(steps, "forget", "Git still lists the copy.".into(), "Press Try again. If it stays, run “git worktree prune” in the project folder."); }
    set(&mut steps, "forget", "done", if leftover { "Git had already forgotten it." } else { "Git no longer lists it." });
    set(&mut steps, "branch", "running", ""); on(&steps);

    // 4. the branch
    let mut message = if leftover { "Removed the leftover folder.".to_string() } else { "Removed the copy.".to_string() };
    let branch_exists = !e.branch.is_empty() && git(project, &["rev-parse", "--verify", "--quiet", &format!("refs/heads/{}", e.branch)]).is_ok();
    if e.branch.is_empty() {
        set(&mut steps, "branch", "skipped", "The copy was not on a branch.");
    } else if !branch_exists {
        set(&mut steps, "branch", "skipped", format!("The branch {} is already gone.", e.branch));
    } else if ahead == 0 || discard {
        let flag = if ahead == 0 { "-d" } else { "-D" };
        match git(project, &["branch", flag, &e.branch]) {
            Ok(_) => {
                if ahead == 0 {
                    set(&mut steps, "branch", "done", format!("Deleted {} (it was merged).", e.branch));
                    message = format!("Removed the copy and its branch {} (it was merged).", e.branch);
                } else {
                    set(&mut steps, "branch", "done", format!("Threw away {} with {} unmerged.", e.branch, plural(ahead, "commit", "commits")));
                    message = format!("Removed the copy and threw away its branch {} with {} unmerged.", e.branch, plural(ahead, "commit", "commits"));
                }
            }
            Err(g) => {
                let d = g.lines().next().unwrap_or("").to_string();
                let rep = fail(steps, "branch", format!("The folder is gone, but the branch {} is still there: {d}", e.branch), "Delete the branch by hand in your Git tool.")?;
                return Ok(Report { cleared: true, ..rep });
            }
        }
    } else {
        set(&mut steps, "branch", "kept", format!("Kept {} because it has {} that are not merged.", e.branch, plural(ahead, "commit", "commits")));
        message = format!("Removed the copy. The branch {} is kept because it has {} that are not merged.", e.branch, plural(ahead, "commit", "commits"));
    }
    Ok(Report { ok: true, message, hint: String::new(), steps, cleared: true })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("kona-worktrees-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }
    fn put(base: &Path, rel: &str, text: &str) { let f = base.join(rel); fs::create_dir_all(f.parent().unwrap()).unwrap(); fs::write(f, text).unwrap(); }
    fn g(dir: &Path, args: &[&str]) -> String {
        let o = Command::new("git").args(args).current_dir(dir).env("GIT_AUTHOR_NAME", "t").env("GIT_AUTHOR_EMAIL", "t@t").env("GIT_COMMITTER_NAME", "t").env("GIT_COMMITTER_EMAIL", "t@t").output().unwrap();
        assert!(o.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&o.stderr));
        String::from_utf8_lossy(&o.stdout).trim().to_string()
    }
    fn repo(name: &str) -> PathBuf {
        let p = temp(name);
        g(&p, &["init", "-q", "-b", "main"]);
        put(&p, "a.txt", "a");
        put(&p, ".gitignore", ".kona/\nnode_modules/\n");
        g(&p, &["add", "."]);
        g(&p, &["commit", "-q", "-m", "first"]);
        p
    }
    fn state<'a>(r: &'a Report, id: &str) -> &'a str { &r.steps.iter().find(|s| s.id == id).unwrap().state }

    #[test]
    fn a_merged_copy_is_removed_step_by_step_with_its_branch() {
        let p = repo("normal");
        let c = ensure(&p, "T-0001", "Login page").unwrap();
        put(&c.path, "node_modules/x/y.js", "y"); // ignored folder Git cannot see
        let r = remove(&p, &c.path.to_string_lossy(), false).unwrap();
        assert!(r.ok && r.cleared, "{}", r.message);
        assert!(["check", "folder", "forget", "branch"].iter().all(|i| state(&r, i) == "done"), "every step done: {:?}", r.steps.iter().map(|s| (&s.id, &s.state)).collect::<Vec<_>>());
        assert!(!c.path.exists());
        assert!(g(&p, &["branch", "--list", "feat/*"]).is_empty(), "the merged branch is gone");
    }

    #[test]
    fn a_leftover_folder_git_forgot_can_still_be_removed_and_its_branch_goes() {
        let p = repo("leftover");
        let c = ensure(&p, "T-0002", "Old one").unwrap();
        g(&p, &["worktree", "remove", "--force", &c.path.to_string_lossy()]);
        put(&c.path, "node_modules/x/y.js", "y"); // what a failed removal leaves
        let info = overview(&p).unwrap();
        let l = info.iter().find(|i| i.leftover).expect("the leftover shows up in the overview");
        assert_eq!((l.branch.as_str(), l.changed), ("feat/T-0002-old-one", 0));
        let r = remove(&p, &c.path.to_string_lossy(), false).unwrap();
        assert!(r.ok, "{}", r.message);
        assert!(!c.path.exists() && g(&p, &["branch", "--list", "feat/*"]).is_empty());
    }

    #[test]
    fn a_leftover_with_real_files_is_refused_until_the_owner_agrees() {
        let p = repo("realfiles");
        let dir = dir_for(&p, "T-0003");
        put(&dir, "src/work.txt", "unsaved");
        let r = remove(&p, &dir.to_string_lossy(), false).unwrap();
        assert!(!r.ok && state(&r, "check") == "failed" && state(&r, "folder") == "waiting");
        assert!(dir.join("src").join("work.txt").exists(), "nothing was deleted");
        assert!(remove(&p, &dir.to_string_lossy(), true).unwrap().ok && !dir.exists());
    }

    #[test]
    fn a_branch_with_unmerged_commits_is_kept_unless_thrown_away() {
        let p = repo("unmerged");
        let c = ensure(&p, "T-0004", "Work").unwrap();
        put(&c.path, "b.txt", "b");
        g(&c.path, &["add", "."]);
        g(&c.path, &["commit", "-q", "-m", "work"]);
        let r = remove(&p, &c.path.to_string_lossy(), false).unwrap();
        assert!(r.ok && state(&r, "branch") == "kept" && !c.path.exists());
        assert!(!g(&p, &["branch", "--list", "feat/T-0004*"]).is_empty());
    }

    #[test]
    fn a_locked_file_stops_the_removal_at_the_folder_step_and_a_second_try_finishes_it() {
        use std::os::windows::fs::OpenOptionsExt;
        let p = repo("locked");
        let c = ensure(&p, "T-0005", "Locked").unwrap();
        put(&c.path, "node_modules/lib/busy.node", "x");
        // a program holding the file open without letting anyone delete it
        let held = fs::OpenOptions::new().read(true).share_mode(1).open(c.path.join("node_modules/lib/busy.node")).unwrap();
        let r = remove(&p, &c.path.to_string_lossy(), false).unwrap();
        assert!(!r.ok && !r.cleared);
        assert_eq!(state(&r, "folder"), "failed");
        assert!(r.steps.iter().find(|s| s.id == "folder").unwrap().detail.contains("busy.node"), "names the blocked file: {}", r.message);
        assert_eq!((state(&r, "forget"), state(&r, "branch")), ("waiting", "waiting"));
        assert!(!r.hint.is_empty());
        drop(held);
        let r2 = remove(&p, &c.path.to_string_lossy(), false).unwrap();
        assert!(r2.ok && r2.cleared, "{}", r2.message);
        assert!(!c.path.exists() && g(&p, &["branch", "--list", "feat/*"]).is_empty());
    }
}
