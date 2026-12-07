// Moving a project's whole folder (decisions 124 and 125), and following it afterwards. Kona renames the folder (one atomic step on the same drive, so it either happened or it did not), checks that
// everything is still in it, and only then writes the new place. If any step that matters fails, the folder is put back and Kona's list is left as it was. What comes after (the conversations,
// the costs, Git's links to its worktrees, the worktree paths in Kona's own tickets, the settings Claude Code keeps for the project, and a search for the old path written inside the project's
// files) never undoes the move: each is reported in plain words, so the owner can see what was done and what still needs a person.
// To ANOTHER DRIVE a rename is impossible, so the folder is copied, checked and switched to instead (crossmove.rs); the old folder is left where it was until the owner says to erase it.
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

#[derive(Serialize, Default, Clone, Debug, PartialEq)]
pub struct Mention {
    /// the file, from the project's folder, with forward slashes
    pub file: String,
    pub count: usize,
}

/// What was done after the folder was in its new place, for the screen to say.
#[derive(Serialize, Default, Clone, Debug)]
pub struct Follow {
    pub conversations: usize,
    pub cost_rows: usize,
    /// "none" (not a Git folder), "unchanged" (nothing needed fixing), "repaired" or "problem"
    pub git: String,
    pub git_note: String,
    /// how many linked worktrees were looked at
    pub worktrees: usize,
    pub tickets_fixed: usize,
    /// "none" (Claude Code keeps nothing for the old place), "carried", "waiting" (Claude Code is open) or "failed"
    pub claude: String,
    pub claude_note: String,
    pub mentions: Vec<Mention>,
    pub mentions_total: usize,
    /// the search stopped at its limit, so there may be more
    pub scan_cut: bool,
}

/// What the screen is told after a move (or after the owner pointed Kona at a folder they had moved themselves).
#[derive(Serialize)]
pub struct MoveReport {
    pub project: crate::projects::Project,
    pub old: String,
    pub new: String,
    /// Kona moved the folder itself (false: the owner had moved it, and Kona only followed)
    pub moved: bool,
    /// Kona copied the folder to another drive: the old one is still there, and only the owner can say to erase it
    pub copied: bool,
    pub follow: Follow,
}

// ---------- before the move ----------

/// Is the folder going to another volume (another drive, or a folder that is a junction into one)? Then it cannot be renamed, only copied (crossmove.rs).
pub fn is_across(old: &Path, parent: &Path) -> bool { !crate::crossmove::same_volume(old, parent) }

/// Where the folder would go: `parent\<same name>`. Refuses, in plain words, everything that could go wrong before anything is touched. The same rules hold between drives.
pub fn plan(old: &Path, parent: &Path) -> Result<PathBuf, String> {
    if !old.is_dir() { return Err("The project's folder is not there. Use Find it again instead.".into()); }
    if !parent.is_dir() { return Err("That folder does not exist.".into()); }
    let name = old.file_name().ok_or("A whole drive cannot be moved.")?;
    let dest = parent.join(name);
    let (o, p, d) = (crate::projects::norm(old), crate::projects::norm(parent), crate::projects::norm(&dest));
    if d == o { return Err("The project is already in that folder.".into()); }
    if p == o || p.starts_with(&format!("{o}/")) { return Err("A folder cannot be moved into itself.".into()); }
    if dest.exists() { return Err(format!("There is already something called {} in that folder. Pick another folder.", name.to_string_lossy())); }
    Ok(dest)
}

fn top_names(dir: &Path) -> Result<Vec<String>, String> {
    let mut v: Vec<String> = fs::read_dir(dir).map_err(|e| e.to_string())?.filter_map(Result::ok).map(|e| e.file_name().to_string_lossy().to_string()).collect();
    v.sort();
    Ok(v)
}

fn is_git(dir: &Path) -> bool { dir.join(".git").exists() }

/// The checks after the rename: the same things are in the folder, and a Git folder is still a Git folder.
fn standard_check(dir: &Path, before: &[String], git_before: bool) -> Result<(), String> {
    if top_names(dir)? != before { return Err("The folder arrived with different contents than it left with.".into()); }
    if git_before && crate::worktrees::git(dir, &["rev-parse", "--git-dir"]).is_err() { return Err("Git no longer recognised the folder.".into()); }
    Ok(())
}

/// Rename the folder, check it, and put it back if the check fails. `Ok` means the folder is at `dest` and whole.
pub fn rename_whole(old: &Path, dest: &Path) -> Result<(), String> {
    rename_checked(old, dest, &standard_check)
}

pub fn rename_checked(old: &Path, dest: &Path, check: &dyn Fn(&Path, &[String], bool) -> Result<(), String>) -> Result<(), String> {
    let before = top_names(old)?;
    let git_before = is_git(old) && crate::worktrees::git(old, &["rev-parse", "--git-dir"]).is_ok();
    if let Err(e) = fs::rename(old, dest) {
        // the rename is one step: when it fails, nothing moved
        let busy = matches!(e.kind(), std::io::ErrorKind::PermissionDenied) || matches!(e.raw_os_error(), Some(5) | Some(32) | Some(33));
        return Err(if busy { "Something is using the folder (a terminal, a dev server, an editor or an Explorer window open inside it). Close it and try again. Nothing was changed.".into() } else { format!("The folder could not be moved: {e}. Nothing was changed.") });
    }
    if let Err(why) = check(dest, &before, git_before) {
        return match fs::rename(dest, old) {
            Ok(()) => Err(format!("{why} The folder was put back where it was.")),
            Err(e) => Err(format!("{why} Putting it back failed too ({e}): the folder is now at {}.", dest.display())),
        };
    }
    Ok(())
}

// ---------- after the move ----------

fn write_whole(file: &Path, text: &str) -> Result<(), String> {
    let tmp = file.with_extension(format!("kona-move.{}.tmp", std::process::id()));
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, file).map_err(|e| { let _ = fs::remove_file(&tmp); e.to_string() })
}

/// `p` written with the old prefix replaced by the new one (the part after the prefix keeps its own separators), or None when `p` is not inside the old place.
pub(crate) fn remap(p: &str, old: &str, new: &str) -> Option<String> {
    let (np, no) = (crate::skills::norm_path(p), crate::skills::norm_path(old));
    if np == no { return Some(new.to_string()); }
    if !np.starts_with(&format!("{no}/")) { return None; }
    let rest = &p[old.trim_end_matches(['/', '\\']).len()..];
    Some(format!("{}{}", new.trim_end_matches(['/', '\\']), rest))
}

/// Git remembers where each linked worktree is, and each worktree remembers where its repository is: after a move both are out of date. `git worktree repair` mends them.
/// Returns (state, note, how many worktrees).
fn repair_git(dir: &Path, old: &str, new: &str) -> (String, String, usize) {
    if !is_git(dir) { return ("none".into(), String::new(), 0); }
    let mut paths: Vec<PathBuf> = vec![];
    if let Ok(rd) = fs::read_dir(dir.join(".git").join("worktrees")) {
        for e in rd.filter_map(Result::ok) {
            let Ok(t) = fs::read_to_string(e.path().join("gitdir")) else { continue };
            let there = PathBuf::from(t.trim()); // `<worktree>/.git`
            let Some(wt) = there.parent() else { continue };
            let wt = wt.to_string_lossy().to_string();
            // a worktree inside the old place is now inside the new one (after a copy the old one is still there, so the new one is looked for first)
            let now = remap(&wt, old, new).filter(|n| Path::new(n).is_dir()).unwrap_or(wt);
            if Path::new(&now).is_dir() { paths.push(PathBuf::from(now)); }
        }
    }
    // Git says nothing on its output when it repairs, so "was anything out of date" is read before and after: a worktree that does not work, or a list that still names the old place
    let stale = |paths: &[PathBuf]| -> bool {
        let listed = crate::worktrees::git(dir, &["worktree", "list", "--porcelain"]).unwrap_or_default();
        count_mentions(&listed, old) > 0 || paths.iter().any(|p| crate::worktrees::git(p, &["rev-parse", "--git-dir"]).is_err())
    };
    let was_stale = stale(&paths);
    let mut args: Vec<String> = vec!["worktree".into(), "repair".into()];
    args.extend(paths.iter().map(|p| p.to_string_lossy().to_string()));
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    match crate::worktrees::git(dir, &refs) {
        Ok(_) if stale(&paths) => ("problem".into(), "Some linked worktrees still do not work from here. Run `git worktree repair` in the project, or ask a person to.".into(), paths.len()),
        Ok(_) => (if was_stale { "repaired" } else { "unchanged" }.into(), if was_stale { "Git's links to its worktrees were mended.".into() } else { String::new() }, paths.len()),
        Err(e) => ("problem".into(), format!("Git could not repair the links between the folder and its worktrees ({e}). Run `git worktree repair` in the project."), paths.len()),
    }
}

/// Kona's own tickets remember the folder of their worktree as a full path. Rewrite the ones that point into the old place. Returns how many tickets changed.
fn fix_tickets(dir: &Path, old: &str, new: &str) -> usize {
    let mut changed = 0;
    let Ok(rd) = fs::read_dir(dir.join(".kona").join("tickets")) else { return 0 };
    for e in rd.filter_map(Result::ok) {
        let p = e.path();
        if p.extension().and_then(|x| x.to_str()) != Some("md") { continue; }
        let Ok(text) = fs::read_to_string(&p) else { continue };
        let mut hit = false;
        let out: Vec<String> = text.split('\n').map(|line| {
            let (body, cr) = match line.strip_suffix('\r') { Some(b) => (b, "\r"), None => (line, "") };
            if let Some(v) = body.strip_prefix("worktree:") && let Some(next) = remap(v.trim(), old, new) { hit = true; return format!("worktree: {next}{cr}"); }
            line.to_string()
        }).collect();
        if hit && write_whole(&p, &out.join("\n")).is_ok() { changed += 1; }
    }
    changed
}

/// Claude Code keeps settings for each project in the `.claude.json` of the login folder, filed under the project's path (connectors added only for the project, and the approvals
/// of the ones in `.mcp.json`). Copy that entry to the new path. Only an entry that is there is copied; the old one stays; the file is saved whole through a temporary name, a copy
/// of the file as it was is kept next to it, and the result is read back: if it is not exactly the old file plus the new entry, the old file is put back.
/// Returns (state, note). `running`: Claude Code is open, which may rewrite the file at any moment, so nothing is written.
pub fn carry_claude(files: &[PathBuf], old: &str, new: &str, running: bool) -> (String, String) {
    use serde_json::Value;
    let (mut found, mut done) = (0, 0);
    let mut why = String::new();
    for file in files {
        let Ok(text) = fs::read_to_string(file) else { continue };
        let Ok(root) = serde_json::from_str::<Value>(&text) else { continue };
        let Some(projects) = root.get("projects").and_then(Value::as_object) else { continue };
        let want = crate::skills::norm_path(old);
        let Some((old_key, entry)) = projects.iter().find(|(k, _)| crate::skills::norm_path(k) == want) else { continue };
        if projects.keys().any(|k| crate::skills::norm_path(k) == crate::skills::norm_path(new)) { continue; } // already there
        found += 1;
        if running { continue; }
        // the new key is written the way the old one was (Claude Code may file Windows paths with forward slashes)
        let new_key = if old_key.contains('/') { new.replace('\\', "/") } else { new.to_string() };
        let mut next = root.clone();
        next["projects"][&new_key] = entry.clone();
        let backup = file.with_file_name(format!("{}.kona-before-move", file.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()));
        let attempt = (|| -> Result<(), String> {
            fs::copy(file, &backup).map_err(|e| e.to_string())?;
            write_whole(file, &serde_json::to_string_pretty(&next).map_err(|e| e.to_string())?)?;
            let back: Value = serde_json::from_str(&fs::read_to_string(file).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
            let mut check = back.clone();
            if let Some(m) = check.get_mut("projects").and_then(Value::as_object_mut) { m.remove(&new_key); }
            if back["projects"][&new_key] != *entry || check != root { return Err("the file did not read back as expected".into()); }
            Ok(())
        })();
        match attempt {
            Ok(()) => done += 1,
            Err(e) => { let _ = fs::copy(&backup, file); why = e; }
        }
    }
    if found == 0 { return ("none".into(), String::new()); }
    if running { return ("waiting".into(), "Claude Code is open, so Kona did not touch its settings file.".into()); }
    if done == found { return ("carried".into(), String::new()); }
    ("failed".into(), format!("Kona could not copy them ({why}). The settings file was left as it was."))
}

/// Is Claude Code open? Kona itself only ever starts the program `claude.exe` (see `find_claude`), and that is the process name Claude Code runs under, also when it was installed with npm.
/// A DEV build (never a release: `debug_assertions` is off there) lets a test say what is true with the environment variable KONA_DEV_CLAUDE_OPEN (1: open, 0: closed, or the path of a file that holds one of them, read at every call), so the case
/// "Claude Code is closed" can be tried in a real window while the developer's own Claude Code stays open.
pub fn claude_is_running() -> bool {
    #[cfg(debug_assertions)]
    if let Ok(v) = std::env::var("KONA_DEV_CLAUDE_OPEN") { return fs::read_to_string(&v).unwrap_or(v).trim() == "1"; } // a word (1 or 0), or the path of a file that holds it, read every time
    crate::winproc::snapshot().iter().any(|r| r.name.eq_ignore_ascii_case("claude.exe"))
}

/// The files Claude Code keeps its project settings in: the login folder of every account, and the PC's own.
pub fn claude_files(account_dirs: &[String]) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = account_dirs.iter().map(|d| PathBuf::from(d).join(".claude.json")).collect();
    if let Some(h) = crate::skills::home() { out.push(h.join(".claude.json")); }
    out
}

const SKIP: [&str; 13] = [".git", "node_modules", "target", "dist", "build", ".next", ".nuxt", ".venv", "venv", "__pycache__", ".cache", ".gradle", ".turbo"];
const MAX_FILES: usize = 20_000;
const MAX_BYTES: u64 = 1_000_000;

/// How many times `old` is written in `text`: with backslashes, with forward slashes, or doubled (as in JSON), and not as the start of a longer name (`D:\a` in `D:\a-new`).
pub fn count_mentions(text: &str, old: &str) -> usize {
    let plain = old.trim_end_matches(['/', '\\']).to_lowercase();
    let mut needles = vec![plain.replace('/', "\\"), plain.replace('\\', "/"), plain.replace('/', "\\").replace('\\', "\\\\")];
    needles.sort();
    needles.dedup();
    let hay = text.to_lowercase();
    let mut n = 0;
    for needle in needles.iter().filter(|x| !x.is_empty()) {
        let mut from = 0;
        while let Some(i) = hay[from..].find(needle.as_str()) {
            let end = from + i + needle.len();
            let next = hay[end..].chars().next();
            if !next.is_some_and(|c| c.is_alphanumeric() || c == '-' || c == '_' || c == '.') { n += 1; }
            from = end;
        }
    }
    n
}

/// The files of the project that still have the old place written in them. Skips what is not the project's own writing (Git's objects, installed packages, build output, the copies
/// Git made for tickets, files over 1 MB and binary files) and stops at 20,000 files or four seconds. Returns (files, total mentions, stopped early).
pub fn scan_mentions(dir: &Path, old: &str) -> (Vec<Mention>, usize, bool) {
    let started = Instant::now();
    let (mut found, mut total, mut seen, mut cut) = (Vec::<Mention>::new(), 0usize, 0usize, false);
    let mut stack = vec![dir.to_path_buf()];
    let one = |p: &Path, found: &mut Vec<Mention>, total: &mut usize| {
        let Ok(meta) = fs::metadata(p) else { return };
        if meta.len() > MAX_BYTES || meta.len() == 0 { return; }
        let Ok(bytes) = fs::read(p) else { return };
        if bytes.iter().take(4096).any(|b| *b == 0) { return; }
        let n = count_mentions(&String::from_utf8_lossy(&bytes), old);
        if n > 0 {
            *total += n;
            found.push(Mention { file: p.strip_prefix(dir).unwrap_or(p).to_string_lossy().replace('\\', "/"), count: n });
        }
    };
    one(&dir.join(".git").join("config"), &mut found, &mut total); // a hooks path or a worktree setting can hold a full path
    while let Some(d) = stack.pop() {
        let Ok(rd) = fs::read_dir(&d) else { continue };
        for e in rd.filter_map(Result::ok) {
            if started.elapsed() > Duration::from_secs(4) || seen >= MAX_FILES { cut = true; stack.clear(); break; }
            let p = e.path();
            let name = e.file_name().to_string_lossy().to_string();
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_symlink() { continue; }
            if ft.is_dir() {
                let rel = p.strip_prefix(dir).map(|r| r.to_string_lossy().replace('\\', "/")).unwrap_or_default();
                if SKIP.contains(&name.as_str()) || rel == ".kona/worktrees" { continue; }
                stack.push(p);
            } else {
                seen += 1;
                one(&p, &mut found, &mut total);
            }
        }
    }
    found.sort_by(|a, b| b.count.cmp(&a.count).then(a.file.cmp(&b.file)));
    found.truncate(40);
    (found, total, cut)
}

/// The whole move, in order: check the plan, rename the folder, write the new place. `progress` is told each step ("move", "save"). If the new place cannot be written the folder is put back,
/// so the list and the disk never disagree. Returns the project, and the old and new folder.
pub fn move_folder(projects: &crate::projects::Projects, id: &str, parent: &Path, progress: &dyn Fn(&str, &str)) -> Result<(crate::projects::Project, String, String), String> {
    let old = projects.all().into_iter().find(|p| p.id == id).ok_or("That project does not exist any more")?.folder;
    let dest = plan(Path::new(&old), parent)?;
    progress("move", "start");
    rename_whole(Path::new(&old), &dest)?;
    progress("move", "done");
    let new = dest.to_string_lossy().to_string();
    progress("save", "start");
    match projects.relocate(id, &new) {
        Ok((project, _)) => { progress("save", "done"); Ok((project, old, new)) }
        Err(e) => Err(match fs::rename(&dest, &old) {
            Ok(()) => format!("Kona could not save the new place ({e}). The folder was put back where it was."),
            Err(back) => format!("Kona could not save the new place ({e}), and putting the folder back failed too ({back}). It is now at {new}: use Find it again."),
        }),
    }
}

/// What the owner is told before a move: where the folder goes, and for another drive what the copy needs.
#[derive(Serialize)]
pub struct MovePlan {
    pub dest: String,
    pub across: bool,
    pub copy: Option<crate::crossmove::Plan>,
}

/// The refusals and, for another drive, the count and the room needed. Nothing is written.
pub fn plan_move(projects: &crate::projects::Projects, id: &str, parent: &Path, dev: &crate::crossmove::Dev) -> Result<MovePlan, String> {
    let old = projects.all().into_iter().find(|p| p.id == id).ok_or("That project does not exist any more")?.folder;
    let dest = plan(Path::new(&old), parent)?;
    if !is_across(Path::new(&old), parent) { return Ok(MovePlan { dest: dest.to_string_lossy().to_string(), across: false, copy: None }); }
    let (copy, _) = crate::crossmove::prepare(Path::new(&old), &dest, dev, &std::sync::atomic::AtomicBool::new(false))?;
    Ok(MovePlan { dest: dest.to_string_lossy().to_string(), across: true, copy: Some(copy) })
}

/// The move to another drive: check the room, copy, look at the copy, put it in place, write the new place. Until the copy is in place the old folder and Kona's list are untouched; if the
/// new place cannot be written, the copy is removed again. The old folder is never changed: it is remembered, so the owner can erase it afterwards (`erase_old`).
pub fn move_across(projects: &crate::projects::Projects, id: &str, parent: &Path, progress: &dyn Fn(&str, &str), cancel: &std::sync::atomic::AtomicBool, dev: &crate::crossmove::Dev) -> Result<(crate::projects::Project, String, String), String> {
    let old = projects.all().into_iter().find(|p| p.id == id).ok_or("That project does not exist any more")?.folder;
    let dest = plan(Path::new(&old), parent)?;
    progress("space", "start");
    let (_, sc) = crate::crossmove::prepare(Path::new(&old), &dest, dev, cancel)?;
    progress("space", "done");
    crate::crossmove::copy_to(Path::new(&old), &dest, &sc, &crate::crossmove::Ctl { cancel, say: progress, dev: *dev })?;
    let new = dest.to_string_lossy().to_string();
    progress("save", "start");
    match projects.relocate(id, &new) {
        Ok((project, _)) => { progress("save", "done"); crate::crossmove::remember_old(id, &old); Ok((project, old, new)) }
        Err(e) => {
            let left = crate::crossmove::remove_tree(&dest);
            Err(format!("Kona could not save the new place ({e}). The copy was removed and the project is where it was.{}", if left.is_empty() { String::new() } else { format!(" The copy could not be removed completely: it is at {new}; it is safe to delete.") }))
        }
    }
}

/// What erasing the old folder did.
#[derive(Serialize, Debug)]
pub struct Erased {
    pub old: String,
    /// the folder is gone
    pub gone: bool,
    /// what could not be erased (a program has it open, or Windows said no), each as a sentence
    pub failed: Vec<String>,
}

/// Erase the folder a move to another drive left behind. Only that folder, only when the project is now somewhere else and that place is there, never a folder that holds (or is) a project
/// Kona knows, and never while a session of the project is running. The window does not say which path: Kona remembers it.
pub fn erase_old(projects: &crate::projects::Projects, id: &str, running: usize) -> Result<Erased, String> {
    let old = crate::crossmove::old_of(id).ok_or("Kona has no old folder left to erase for this project.")?;
    if running > 0 { return Err("Stop the sessions of this project first".into()); }
    let all = projects.all();
    let now = all.iter().find(|p| p.id == id).ok_or("That project does not exist any more")?.folder.clone();
    let o = crate::projects::norm(Path::new(&old));
    if o.len() <= 3 { return Err("That is a whole drive. Kona will not erase it.".into()); }
    if let Some(p) = all.iter().find(|p| { let f = crate::projects::norm(Path::new(&p.folder)); f == o || f.starts_with(&format!("{o}/")) }) {
        return Err(format!("{} is, or is inside, the old folder. Kona keeps it.", p.name));
    }
    if !Path::new(&now).is_dir() { return Err("The project's new folder is not there, so Kona keeps the old one.".into()); }
    if !Path::new(&old).exists() { crate::crossmove::forget_old(id); return Ok(Erased { old, gone: true, failed: vec![] }); }
    let failed = crate::crossmove::remove_tree(Path::new(&old));
    let gone = !Path::new(&old).exists();
    if gone { crate::crossmove::forget_old(id); }
    Ok(Erased { old, gone, failed })
}

/// Everything that follows a folder to its new place (the conversations, Git's worktrees, tickets, Claude Code's settings, the search); `progress` is told each step. The costs are moved by the
/// caller. Nothing here undoes the move. `claude_running`: Claude Code is open (see `claude_is_running`).
pub fn follow(old: &str, new: &str, account_dirs: &[String], claude_running: bool, progress: &dyn Fn(&str, &str)) -> Follow {
    let dir = Path::new(new);
    let mut f = Follow::default();
    progress("history", "start");
    f.conversations = crate::projectdata::copy_history(&crate::projectdata::roots(account_dirs), old, new);
    progress("history", "done");
    progress("git", "start");
    let (git, note, n) = repair_git(dir, old, new);
    f.git = git; f.git_note = note; f.worktrees = n;
    progress("git", "done");
    progress("tickets", "start");
    f.tickets_fixed = fix_tickets(dir, old, new);
    progress("tickets", "done");
    progress("claude", "start");
    let (claude, note) = carry_claude(&claude_files(account_dirs), old, new, claude_running);
    f.claude = claude; f.claude_note = note;
    progress("claude", "done");
    progress("scan", "start");
    let (mentions, total, cut) = scan_mentions(dir, old);
    f.mentions = mentions; f.mentions_total = total; f.scan_cut = cut;
    progress("scan", "done");
    f
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("kona-moveproject-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }
    fn put(base: &Path, rel: &str, text: &str) { let f = base.join(rel); fs::create_dir_all(f.parent().unwrap()).unwrap(); fs::write(f, text).unwrap(); }
    fn git_ok() -> bool { Command::new("git").arg("--version").output().map(|o| o.status.success()).unwrap_or(false) }
    fn git(dir: &Path, args: &[&str]) { let o = Command::new("git").args(args).current_dir(dir).env("GIT_AUTHOR_NAME", "t").env("GIT_AUTHOR_EMAIL", "t@t").env("GIT_COMMITTER_NAME", "t").env("GIT_COMMITTER_EMAIL", "t@t").output().unwrap(); assert!(o.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&o.stderr)); }

    #[test]
    fn the_plan_refuses_what_could_go_wrong_before_anything_is_touched() {
        let root = temp("plan");
        let proj = root.join("app");
        let other = root.join("elsewhere");
        fs::create_dir_all(&proj).unwrap();
        fs::create_dir_all(&other).unwrap();
        assert_eq!(plan(&proj, &other).unwrap(), other.join("app"));
        assert!(plan(&root.join("gone"), &other).unwrap_err().contains("not there"));
        assert!(plan(&proj, &root.join("nope")).unwrap_err().contains("does not exist"));
        assert!(plan(&proj, &root).unwrap_err().contains("already in that folder"), "its own parent");
        fs::create_dir_all(proj.join("inner")).unwrap();
        assert!(plan(&proj, &proj.join("inner")).unwrap_err().contains("into itself"));
        assert!(plan(&proj, &proj).unwrap_err().contains("into itself"));
        fs::create_dir_all(other.join("app")).unwrap();
        assert!(plan(&proj, &other).unwrap_err().contains("already something called app"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn the_folder_is_renamed_whole_and_a_failed_check_puts_it_back() {
        let root = temp("rename");
        let proj = root.join("app");
        let other = root.join("elsewhere");
        put(&proj, "src/a.txt", "a");
        put(&proj, ".kona/tickets/T-0001.md", "x");
        fs::create_dir_all(&other).unwrap();
        // a check that fails: the folder goes back, with everything in it
        let r = rename_checked(&proj, &other.join("app"), &|_, _, _| Err("The folder arrived with different contents than it left with.".into()));
        assert!(r.unwrap_err().contains("put back where it was"));
        assert!(proj.join("src").join("a.txt").is_file() && proj.join(".kona").is_dir() && !other.join("app").exists());
        // the real move
        rename_whole(&proj, &other.join("app")).unwrap();
        assert!(!proj.exists() && other.join("app").join("src").join("a.txt").is_file() && other.join("app").join(".kona").is_dir());
        // a failing rename changes nothing (the target's parent is not there)
        let q = rename_whole(&other.join("app"), &root.join("missing").join("app")).unwrap_err();
        assert!(q.contains("Nothing was changed"), "{q}");
        assert!(other.join("app").join("src").is_dir());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn git_and_its_worktrees_work_again_after_a_move() {
        if !git_ok() { return; }
        let root = temp("git");
        let proj = root.join("app");
        fs::create_dir_all(&proj).unwrap();
        git(&proj, &["init", "-q"]);
        put(&proj, "a.txt", "one");
        git(&proj, &["add", "."]);
        git(&proj, &["commit", "-q", "-m", "first"]);
        let wt = proj.join(".kona").join("worktrees").join("T-0001");
        fs::create_dir_all(wt.parent().unwrap()).unwrap();
        git(&proj, &["worktree", "add", "-q", "-b", "feat", wt.to_str().unwrap()]);
        let outside = root.join("outside-worktree");
        git(&proj, &["worktree", "add", "-q", "-b", "feat2", outside.to_str().unwrap()]);
        let other = root.join("elsewhere");
        fs::create_dir_all(&other).unwrap();
        let new = other.join("app");
        rename_whole(&proj, &new).unwrap();
        let (state, note, n) = repair_git(&new, &proj.to_string_lossy(), &new.to_string_lossy());
        assert_eq!(n, 2, "both linked worktrees are found: {note}");
        assert_eq!(state, "repaired", "{note}");
        assert!(crate::worktrees::git(&new.join(".kona").join("worktrees").join("T-0001"), &["status", "--short"]).is_ok(), "the worktree inside the folder works");
        assert!(crate::worktrees::git(&outside, &["status", "--short"]).is_ok(), "the worktree outside the folder works");
        assert!(crate::worktrees::git(&new, &["worktree", "list"]).unwrap().to_lowercase().contains("elsewhere"), "the main folder knows its new place");
        let (again, _, _) = repair_git(&new, &proj.to_string_lossy(), &new.to_string_lossy());
        assert_eq!(again, "unchanged", "a second run has nothing to mend");
        assert_eq!(repair_git(&root.join("not-git"), "x", "y").0, "none");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn tickets_that_point_into_the_old_place_follow_the_folder() {
        let root = temp("tickets");
        let proj = root.join("new-place");
        put(&proj, ".kona/tickets/T-0001.md", "---\nid: T-0001\nbranch: feat\nworktree: D:\\old-place\\.kona\\worktrees\\T-0001\nstatus: ready\n---\nbody mentions worktree: D:\\old-place\n");
        put(&proj, ".kona/tickets/T-0002.md", "---\nid: T-0002\nworktree: \n---\n");
        put(&proj, ".kona/tickets/T-0003.md", "---\nid: T-0003\nworktree: E:\\somewhere-else\\wt\n---\n");
        assert_eq!(fix_tickets(&proj, "D:\\old-place", &proj.to_string_lossy()), 1);
        let t1 = fs::read_to_string(proj.join(".kona/tickets/T-0001.md")).unwrap();
        assert!(t1.contains(&format!("worktree: {}\\.kona\\worktrees\\T-0001", proj.to_string_lossy())), "{t1}");
        assert!(t1.contains("branch: feat") && t1.contains("body mentions worktree: D:\\old-place"), "only the field is rewritten");
        assert!(fs::read_to_string(proj.join(".kona/tickets/T-0003.md")).unwrap().contains("E:\\somewhere-else\\wt"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn the_settings_claude_code_keeps_for_the_project_are_copied_carefully() {
        let root = temp("claude");
        let file = root.join(".claude.json");
        let original = serde_json::json!({"oauthAccount": {"emailAddress": "x"}, "numStartups": 12, "projects": {"D:/old-place": {"mcpServers": {"only-here": {"command": "node"}}, "enabledMcpjsonServers": ["a"]}, "D:/other": {"x": 1}}});
        fs::write(&file, original.to_string()).unwrap();
        // Claude Code is open: nothing is written
        assert_eq!(carry_claude(&[file.clone()], "D:\\old-place", "E:\\new\\old-place", true).0, "waiting");
        assert_eq!(serde_json::from_str::<serde_json::Value>(&fs::read_to_string(&file).unwrap()).unwrap(), original);
        // not open: the entry is copied under the new path, written the way the old key was, and everything else is as it was
        assert_eq!(carry_claude(&[file.clone()], "D:\\old-place", "E:\\new\\old-place", false).0, "carried");
        let now: serde_json::Value = serde_json::from_str(&fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(now["projects"]["E:/new/old-place"], original["projects"]["D:/old-place"]);
        assert_eq!(now["projects"]["D:/old-place"], original["projects"]["D:/old-place"], "the old entry stays");
        assert_eq!(now["oauthAccount"], original["oauthAccount"]);
        assert_eq!(now["numStartups"], original["numStartups"]);
        assert!(root.join(".claude.json.kona-before-move").is_file(), "a copy of the file as it was");
        // a second run finds it already there; a file with nothing for the old place is left alone; a file that is not JSON is left alone
        assert_eq!(carry_claude(&[file.clone()], "D:\\old-place", "E:\\new\\old-place", false).0, "none");
        let quiet = root.join("quiet.json");
        fs::write(&quiet, "{\"projects\": {}}").unwrap();
        let junk = root.join("junk.json");
        fs::write(&junk, "not json").unwrap();
        assert_eq!(carry_claude(&[quiet.clone(), junk.clone(), root.join("missing.json")], "D:\\old-place", "E:\\x", false).0, "none");
        assert_eq!(fs::read_to_string(&junk).unwrap(), "not json");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn the_old_path_is_found_in_every_spelling_and_not_in_a_longer_name() {
        assert_eq!(count_mentions("cd D:\\old-place\\src and d:/old-place/src and \"D:\\\\old-place\\\\src\"", "D:\\old-place"), 3);
        assert_eq!(count_mentions("D:\\old-place-new\\src and D:\\old-place2", "D:\\old-place"), 0, "a longer name is another place");
        assert_eq!(count_mentions("D:\\old-place", "D:\\old-place\\"), 1);
        assert_eq!(count_mentions("nothing here", "D:\\old-place"), 0);
    }

    #[test]
    fn the_scan_lists_the_files_with_the_old_path_and_skips_what_is_not_the_projects_own_writing() {
        let root = temp("scan");
        let proj = root.join("app");
        put(&proj, "start.ps1", "cd D:\\old-place\\app\nnode server.js\n");
        put(&proj, ".mcp.json", "{\"command\": \"node\", \"args\": [\"D:\\\\old-place\\\\app\\\\mcp.js\", \"D:/old-place/app/x\"]}");
        put(&proj, "clean.txt", "no paths here");
        put(&proj, "node_modules/pkg/index.js", "D:\\old-place\\app");
        put(&proj, ".git/objects/aa", "D:\\old-place\\app");
        put(&proj, ".git/config", "[core]\n\thooksPath = D:/old-place/app/hooks\n");
        put(&proj, ".kona/worktrees/T-0001/copy.txt", "D:\\old-place\\app");
        put(&proj, ".kona/brain/note.md", "The project lives in D:\\old-place\\app today.");
        fs::write(proj.join("binary.bin"), [0u8, 1, 2, b'D', b':', b'\\']).unwrap();
        let (found, total, cut) = scan_mentions(&proj, "D:\\old-place\\app");
        let names: Vec<&str> = found.iter().map(|m| m.file.as_str()).collect();
        assert_eq!(names, vec![".mcp.json", ".git/config", ".kona/brain/note.md", "start.ps1"], "{names:?}");
        assert_eq!(found[0], Mention { file: ".mcp.json".into(), count: 2 }, "most mentions first");
        assert_eq!(total, 5, "{found:?}");
        assert!(!cut);
        for skipped in ["node_modules", ".git/objects", "worktrees", "binary", "clean"] { assert!(!names.iter().any(|n| n.contains(skipped)), "{skipped} was skipped"); }
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn remapping_keeps_the_separators_of_the_part_after_the_old_place() {
        assert_eq!(remap("D:\\old\\.kona\\wt\\T-1", "D:\\old", "E:\\new").unwrap(), "E:\\new\\.kona\\wt\\T-1");
        assert_eq!(remap("d:/old/x", "D:\\old", "E:\\new").unwrap(), "E:\\new/x");
        assert_eq!(remap("D:\\old", "D:\\old", "E:\\new").unwrap(), "E:\\new");
        assert!(remap("D:\\older\\x", "D:\\old", "E:\\new").is_none(), "a longer name is not inside it");
    }

    #[test]
    fn a_move_whose_new_place_cannot_be_saved_puts_the_folder_back_and_the_list_stays_as_it_was() {
        let root = temp("revert");
        let base = root.join("kona-data");
        let a = root.join("a");
        let b = root.join("b");
        let proj = a.join("moveme");
        put(&proj, "src/app.js", "x");
        put(&proj, ".kona/tickets/T-0001.md", "x");
        fs::create_dir_all(&b).unwrap();
        fs::create_dir_all(&base).unwrap();
        let projects = crate::projects::Projects::load(&base);
        let id = projects.add(&proj.to_string_lossy(), Some("Move me".into()), None, None).unwrap().project.id;
        let said = std::cell::RefCell::new(Vec::<String>::new());
        let say = |s: &str, st: &str| said.borrow_mut().push(format!("{s}:{st}"));
        // the file Kona saves its list in cannot be written: a folder stands where the file should be
        fs::remove_file(base.join("projects.json")).unwrap();
        fs::create_dir(base.join("projects.json")).unwrap();
        let err = move_folder(&projects, &id, &b, &say).err().expect("it must fail");
        assert!(err.contains("put back where it was"), "{err}");
        assert!(proj.join("src").join("app.js").is_file() && proj.join(".kona").join("tickets").is_dir() && !b.join("moveme").exists(), "the folder is back, whole");
        assert_eq!(projects.all()[0].folder, proj.to_string_lossy(), "the list in memory says it is where it was");
        assert_eq!(said.borrow().as_slice(), ["move:start", "move:done", "save:start"], "the steps said what was tried");
        // the file can be written again: the same move now works, and says every step
        fs::remove_dir(base.join("projects.json")).unwrap();
        said.borrow_mut().clear();
        let (project, old, new) = move_folder(&projects, &id, &b, &say).unwrap();
        assert_eq!(project.folder, b.join("moveme").to_string_lossy());
        assert_eq!((old, new), (proj.to_string_lossy().to_string(), b.join("moveme").to_string_lossy().to_string()));
        assert_eq!(said.borrow().as_slice(), ["move:start", "move:done", "save:start", "save:done"]);
        assert!(b.join("moveme").join("src").join("app.js").is_file() && !proj.exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn everything_that_follows_a_move_is_done_in_order_and_the_claude_settings_are_copied_when_claude_is_not_open() {
        let root = temp("follow");
        let new = root.join("new-place").join("app");
        let login = root.join("login");
        let old = "D:\\somewhere-else\\app".to_string();
        put(&new, "start.ps1", &format!("cd {old}\n"));
        put(&new, ".kona/tickets/T-0001.md", &format!("---\nid: T-0001\nworktree: {old}\\.kona\\worktrees\\T-0001\n---\n"));
        let slug_old = crate::summary::slug(&old);
        put(&login.join("projects").join(&slug_old), "a.jsonl", "{}\n");
        fs::write(login.join(".claude.json"), serde_json::json!({"oauthAccount": {"e": "x"}, "projects": {old.replace('\\', "/"): {"mcpServers": {"only-here": {"command": "node"}}}}}).to_string()).unwrap();
        let said = std::cell::RefCell::new(Vec::<String>::new());
        let say = |s: &str, st: &str| said.borrow_mut().push(format!("{s}:{st}"));
        let dirs = vec![login.to_string_lossy().to_string()];
        let waiting = follow(&old, &new.to_string_lossy(), &dirs, true, &say);
        assert_eq!((waiting.conversations, waiting.tickets_fixed, waiting.claude.as_str(), waiting.git.as_str()), (1, 1, "waiting", "none"), "{waiting:?}");
        assert!(!login.join(".claude.json.kona-before-move").exists(), "Claude Code is open: the file is not written");
        assert_eq!(waiting.mentions.iter().map(|m| m.file.as_str()).collect::<Vec<_>>(), vec!["start.ps1"]);
        // Claude Code is closed and the owner tries again: the settings are copied, and what was done before is not done twice
        let again = follow(&old, &new.to_string_lossy(), &dirs, false, &|_, _| {});
        assert_eq!((again.conversations, again.tickets_fixed, again.claude.as_str()), (0, 0, "carried"), "{again:?}");
        let now: serde_json::Value = serde_json::from_str(&fs::read_to_string(login.join(".claude.json")).unwrap()).unwrap();
        assert!(now["projects"].as_object().unwrap().keys().any(|k| k.to_lowercase().ends_with("new-place/app")), "{now}");
        assert_eq!(now["oauthAccount"]["e"], "x");
        assert_eq!(said.borrow().as_slice(), ["history:start", "history:done", "git:start", "git:done", "tickets:start", "tickets:done", "claude:start", "claude:done", "scan:start", "scan:done"], "every step said what it was doing");
        let _ = fs::remove_dir_all(&root);
    }

    // ---------- to another drive ----------

    fn log() -> (std::cell::RefCell<Vec<String>>, ) { (std::cell::RefCell::new(Vec::new()), ) }

    #[test]
    fn a_project_goes_to_another_drive_with_its_git_worktrees_tickets_and_conversations_and_the_old_folder_is_erased_only_on_request() {
        if !git_ok() { return; }
        let root = temp("across");
        let (far, real_drive) = match crate::crossmove::other_drive_dir("across") { Some(d) => (d, true), None => (root.join("far"), false) };
        fs::create_dir_all(&far).unwrap();
        let base = root.join("kona-data");
        fs::create_dir_all(&base).unwrap();
        let proj = root.join("work").join("app");
        fs::create_dir_all(&proj).unwrap();
        git(&proj, &["init", "-q"]);
        put(&proj, "a.txt", "one");
        put(&proj, "start.ps1", &format!("cd {}\n", proj.display()));
        git(&proj, &["add", "."]);
        git(&proj, &["commit", "-q", "-m", "first"]);
        let wt_in = proj.join(".kona").join("worktrees").join("T-0001");
        fs::create_dir_all(wt_in.parent().unwrap()).unwrap();
        git(&proj, &["worktree", "add", "-q", "-b", "feat-in", wt_in.to_str().unwrap()]);
        let wt_out = root.join("work").join("outside-worktree");
        git(&proj, &["worktree", "add", "-q", "-b", "feat-out", wt_out.to_str().unwrap()]);
        put(&proj, ".kona/tickets/T-0001.md", &format!("---\nid: T-0001\nworktree: {}\n---\n", wt_in.display()));
        let projects = crate::projects::Projects::load(&base);
        let id = projects.add(&proj.to_string_lossy(), Some("Across".into()), None, None).unwrap().project.id;
        let login = root.join("login");
        put(&login.join("projects").join(&crate::summary::slug(&proj.to_string_lossy())), "a.jsonl", "{}\n");

        // the plan says it is another drive (when this PC has one), counts the folder, and writes nothing
        let planned = plan_move(&projects, &id, &far, &crate::crossmove::Dev::default()).unwrap();
        assert_eq!(planned.across, real_drive, "another drive means a copy");
        if real_drive {
            let c = planned.copy.as_ref().unwrap();
            assert!(c.files > 10 && c.need > c.bytes && c.free > c.need, "{c:?}");
            assert!(!far.join("app").exists() && !far.join("app.kona-moving").exists(), "the plan wrote nothing");
        }

        let (said,) = log();
        let say = |s: &str, st: &str| { if !st.starts_with("progress") { said.borrow_mut().push(format!("{s}:{st}")); } };
        let cancel = std::sync::atomic::AtomicBool::new(false);
        let (project, old, new) = move_across(&projects, &id, &far, &say, &cancel, &crate::crossmove::Dev::default()).unwrap();
        assert_eq!(new, far.join("app").to_string_lossy());
        assert_eq!(project.folder, new);
        assert_eq!(said.borrow().as_slice(), ["space:start", "space:done", "copy:start", "copy:done", "verify:start", "verify:done", "switch:start", "switch:done", "save:start", "save:done"]);
        assert!(proj.join("a.txt").is_file() && proj.join(".git").exists() && wt_in.is_dir(), "the old folder is as it was");
        assert!(far.join("app").join("a.txt").is_file() && !far.join("app.kona-moving").exists());
        assert_eq!(crate::crossmove::old_of(&id).as_deref(), Some(old.as_str()), "Kona remembers the old folder, to offer to erase it");
        assert_eq!(crate::worktrees::git(&far.join("app"), &["status", "--short"]).unwrap().trim(), "", "Git sees the copy as clean (the times were kept)");

        // what follows
        let dirs = vec![login.to_string_lossy().to_string()];
        let f = follow(&old, &new, &dirs, true, &|_, _| {});
        assert_eq!((f.conversations, f.tickets_fixed, f.git.as_str(), f.worktrees), (1, 1, "repaired", 2), "{f:?}");
        let new_in = far.join("app").join(".kona").join("worktrees").join("T-0001");
        assert!(crate::worktrees::git(&new_in, &["status", "--short"]).is_ok() && crate::worktrees::git(&new_in, &["branch", "--show-current"]).unwrap().trim() == "feat-in", "the worktree inside works, from the new place");
        assert!(crate::worktrees::git(&wt_out, &["status", "--short"]).is_ok(), "the worktree outside works");
        let listed = crate::worktrees::git(&far.join("app"), &["worktree", "list", "--porcelain"]).unwrap().to_lowercase().replace('\\', "/");
        assert!(!listed.contains(&proj.to_string_lossy().to_lowercase().replace('\\', "/")), "the repository no longer names the old place: {listed}");
        assert!(fs::read_to_string(far.join("app").join(".kona/tickets/T-0001.md")).unwrap().contains(&format!("worktree: {}", new_in.display())));
        assert!(fs::read_to_string(proj.join(".kona/tickets/T-0001.md")).unwrap().contains(&wt_in.to_string_lossy().to_string()), "the old folder's ticket is untouched");

        // erasing the old folder: refused while a session runs, refused for a project nobody left behind, refused while another project sits inside it
        assert!(erase_old(&projects, "nobody", 0).unwrap_err().contains("no old folder"));
        assert!(erase_old(&projects, &id, 1).unwrap_err().contains("Stop the sessions"));
        fs::create_dir_all(proj.join("inner")).unwrap();
        let inner = projects.add(&proj.join("inner").to_string_lossy(), Some("Inner".into()), None, None).unwrap().project.id;
        assert!(erase_old(&projects, &id, 0).unwrap_err().contains("Inner is, or is inside"), "a project Kona knows is never erased with it");
        projects.remove(&inner).unwrap();
        assert!(proj.join("a.txt").is_file(), "all those refusals changed nothing");
        let e = erase_old(&projects, &id, 0).unwrap();
        assert!(e.gone && e.failed.is_empty() && !proj.exists(), "{:?}", e.failed);
        assert!(crate::crossmove::old_of(&id).is_none());
        assert!(erase_old(&projects, &id, 0).is_err(), "nothing is left to erase");
        // and the project works without its old folder
        assert!(crate::worktrees::git(&far.join("app"), &["log", "--oneline"]).unwrap().contains("first"));
        assert!(crate::worktrees::git(&new_in, &["status", "--short"]).is_ok() && crate::worktrees::git(&wt_out, &["status", "--short"]).is_ok());
        assert_eq!(fs::read_to_string(far.join("app").join("a.txt")).unwrap(), "one");
        let _ = fs::remove_dir_all(&root);
        let _ = crate::crossmove::remove_tree(&far);
    }

    #[test]
    fn a_copy_whose_new_place_cannot_be_saved_is_removed_and_the_project_stays_where_it_was() {
        let root = temp("across-revert");
        let base = root.join("kona-data");
        fs::create_dir_all(&base).unwrap();
        let proj = root.join("work").join("app");
        put(&proj, "src/a.txt", "a");
        put(&proj, ".kona/tickets/T-0001.md", "x");
        let far = root.join("far");
        fs::create_dir_all(&far).unwrap();
        let projects = crate::projects::Projects::load(&base);
        let id = projects.add(&proj.to_string_lossy(), Some("Revert".into()), None, None).unwrap().project.id;
        fs::remove_file(base.join("projects.json")).unwrap();
        fs::create_dir(base.join("projects.json")).unwrap(); // Kona's list cannot be written
        let cancel = std::sync::atomic::AtomicBool::new(false);
        let err = move_across(&projects, &id, &far, &|_, _| {}, &cancel, &crate::crossmove::Dev::default()).err().expect("it must fail");
        assert!(err.contains("The copy was removed and the project is where it was"), "{err}");
        assert!(!far.join("app").exists() && !far.join("app.kona-moving").exists(), "no copy is left");
        assert!(proj.join("src").join("a.txt").is_file(), "the old folder is whole");
        assert_eq!(projects.all()[0].folder, proj.to_string_lossy(), "and the list says so");
        assert!(crate::crossmove::old_of(&id).is_none(), "nothing is remembered for erasing");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn the_same_refusals_hold_between_drives_and_a_link_back_into_the_folder_is_seen_through() {
        let root = temp("across-plan");
        let proj = root.join("app");
        put(&proj, "inner/x.txt", "x");
        // a folder that is a link to a place inside the project is the project itself, whatever it is called
        let link = root.join("alias");
        crate::crossmove::make_junction_for_tests(&link, &proj.join("inner")).unwrap();
        assert!(plan(&proj, &link).unwrap_err().contains("into itself"), "through a junction");
        // the other drive does not turn a refusal into a copy
        if let Some(far) = crate::crossmove::other_drive_dir("across-plan") {
            assert!(plan(&proj, &far).is_ok(), "another drive is no longer refused");
            let drive_root = far.ancestors().last().unwrap().to_path_buf();
            assert_eq!(plan(&proj, &drive_root).unwrap(), drive_root.join("app"), "the top of a drive is a place a project can go");
            fs::create_dir_all(far.join("app")).unwrap();
            assert!(plan(&proj, &far).unwrap_err().contains("already something called app"));
            assert!(is_across(&proj, &far) && !is_across(&proj, &root));
            let into_other = root.join("goes-to-other-drive");
            crate::crossmove::make_junction_for_tests(&into_other, &far).unwrap();
            assert!(is_across(&proj, &into_other), "a junction into another drive is another drive, though its letter is this one's");
            let _ = crate::crossmove::remove_tree(&far);
        }
        let _ = crate::crossmove::remove_tree(&root);
    }
}
