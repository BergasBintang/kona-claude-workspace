// What belongs to a project but is kept outside its folder: the earlier conversations. Claude Code files them in the login folder of the account,
// under `projects\<the folder's path with every odd character turned into a dash>`, so they are tied to the path. This module copies them to a new path
// (when a project is moved) or erases them (when a project is removed and the owner asked for that). The project's own files are never touched here.
use std::fs;
use std::path::{Path, PathBuf};

/// The places conversations can be: the PC's own login folder and the login folder of every account.
pub fn roots(account_dirs: &[String]) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    if let Some(r) = crate::summary::config_root(None) { out.push(r); }
    for d in account_dirs {
        let p = PathBuf::from(d);
        if !out.iter().any(|o| crate::projects::norm(o) == crate::projects::norm(&p)) { out.push(p); }
    }
    out
}

/// The conversation folder of this project folder inside one login folder, when it exists (compared without case, as Windows does).
fn history_dir(root: &Path, folder: &str) -> Option<PathBuf> {
    let want = crate::summary::slug(folder).to_lowercase();
    if want.is_empty() { return None; }
    let rd = fs::read_dir(root.join("projects")).ok()?;
    rd.filter_map(Result::ok).find(|e| e.file_name().to_string_lossy().to_lowercase() == want && e.path().is_dir()).map(|e| e.path())
}

/// Copy the conversations of `old` so that History and Resume find them under `new`. A copy: the old ones stay, and a file already there is never overwritten.
/// Returns how many files were copied.
pub fn copy_history(roots: &[PathBuf], old: &str, new: &str) -> usize {
    let slug_new = crate::summary::slug(new);
    if slug_new.is_empty() || crate::summary::slug(old).to_lowercase() == slug_new.to_lowercase() { return 0; }
    let mut copied = 0;
    for root in roots {
        let Some(from) = history_dir(root, old) else { continue };
        let dest = history_dir(root, new).unwrap_or_else(|| root.join("projects").join(&slug_new));
        if fs::create_dir_all(&dest).is_err() { continue; }
        for f in fs::read_dir(&from).into_iter().flatten().filter_map(Result::ok) {
            let p = f.path();
            if p.extension().and_then(|x| x.to_str()) != Some("jsonl") { continue; }
            let target = dest.join(f.file_name());
            if !target.exists() && fs::copy(&p, &target).is_ok() { copied += 1; }
        }
        // Claude Code's own notes for the project (its auto-memory) sit in a `memory` folder beside the conversations
        copy_new_files(&from.join("memory"), &dest.join("memory"));
    }
    copied
}

/// Copy the files of a folder that are not already in the other, and its folders the same way. Nothing is overwritten.
fn copy_new_files(from: &Path, to: &Path) {
    let Ok(rd) = fs::read_dir(from) else { return };
    if fs::create_dir_all(to).is_err() { return; }
    for e in rd.filter_map(Result::ok) {
        let (src, dst) = (e.path(), to.join(e.file_name()));
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_symlink() { continue; }
        if ft.is_dir() { copy_new_files(&src, &dst); } else if !dst.exists() { let _ = fs::copy(&src, &dst); }
    }
}

/// Delete the conversations of this folder from every login folder. Returns how many conversation files went.
pub fn erase_history(roots: &[PathBuf], folder: &str) -> usize {
    let mut gone = 0;
    for root in roots {
        let Some(dir) = history_dir(root, folder) else { continue };
        // only a folder that sits directly in `<login folder>\projects`, and is not a link, is ever deleted
        if dir.parent().map(|p| p != root.join("projects")).unwrap_or(true) { continue; }
        if fs::symlink_metadata(&dir).map(|m| m.file_type().is_symlink()).unwrap_or(true) { continue; }
        gone += fs::read_dir(&dir).into_iter().flatten().filter_map(Result::ok).filter(|f| f.path().extension().and_then(|x| x.to_str()) == Some("jsonl")).count();
        let _ = fs::remove_dir_all(&dir);
    }
    gone
}

/// Delete the hidden `.kona` folder (tickets, notes, mockups, runs) of a project folder, when it is there. Returns whether it was.
pub fn erase_hidden(folder: &str) -> bool {
    let dir = Path::new(folder).join(".kona");
    match fs::symlink_metadata(&dir) {
        Ok(m) if m.is_dir() && !m.file_type().is_symlink() => fs::remove_dir_all(&dir).is_ok(),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("kona-projectdata-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn moved_conversations_are_copied_to_the_new_path_and_the_old_ones_stay() {
        let root = temp("copy");
        let old = root.join("projects").join(crate::summary::slug("C:\\Work\\my-app"));
        fs::create_dir_all(&old).unwrap();
        fs::write(old.join("a.jsonl"), "one").unwrap();
        fs::write(old.join("notes.txt"), "not a conversation").unwrap();
        fs::create_dir_all(old.join("memory")).unwrap();
        fs::write(old.join("memory").join("MEMORY.md"), "- a note").unwrap();
        assert_eq!(copy_history(&[root.clone()], "C:\\Work\\my-app", "D:\\Moved\\my-app"), 1);
        let new = root.join("projects").join(crate::summary::slug("D:\\Moved\\my-app"));
        assert_eq!(fs::read_to_string(new.join("a.jsonl")).unwrap(), "one");
        assert_eq!(fs::read_to_string(new.join("memory").join("MEMORY.md")).unwrap(), "- a note", "Claude Code's notes for the project follow");
        assert!(old.join("a.jsonl").is_file(), "the old copy stays");
        assert_eq!(copy_history(&[root.clone()], "C:\\Work\\my-app", "D:\\Moved\\my-app"), 0, "a second run copies nothing");
        assert_eq!(copy_history(&[root.clone()], "C:\\Work\\my-app", "c:/work/my-app"), 0, "the same place under another spelling is not copied onto itself");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn erasing_removes_only_the_conversations_of_that_folder() {
        let root = temp("erase");
        let mine = root.join("projects").join(crate::summary::slug("C:\\Work\\my-app"));
        let other = root.join("projects").join(crate::summary::slug("C:\\Work\\my-app-two"));
        for d in [&mine, &other] { fs::create_dir_all(d).unwrap(); fs::write(d.join("a.jsonl"), "x").unwrap(); fs::write(d.join("b.jsonl"), "y").unwrap(); }
        assert_eq!(erase_history(&[root.clone()], "c:\\work\\MY-APP"), 2);
        assert!(!mine.exists());
        assert!(other.join("a.jsonl").is_file(), "a project whose name only starts the same is left alone");
        assert_eq!(erase_history(&[root.clone()], "C:\\Work\\my-app"), 0, "nothing left to erase");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn the_hidden_folder_is_erased_only_when_it_is_there() {
        let proj = temp("hidden");
        assert!(!erase_hidden(&proj.to_string_lossy()));
        fs::create_dir_all(proj.join(".kona").join("tickets")).unwrap();
        fs::write(proj.join("keep.txt"), "mine").unwrap();
        assert!(erase_hidden(&proj.to_string_lossy()));
        assert!(!proj.join(".kona").exists());
        assert!(proj.join("keep.txt").is_file(), "the project's own files stay");
        let _ = fs::remove_dir_all(&proj);
    }
}
