// Projects: one project is one repo folder (decision 27). The list lives in %APPDATA%\Kona\projects.json.
// Kona never deletes a project's files: removing a project only forgets it.
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Serialize, Deserialize, Clone)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub folder: String,
    /// no longer set or shown (the repos are cards on the Servers screen now); kept so that files saved before still read back
    #[serde(default)]
    pub github: Option<String>,
    /// the one account every session in this project uses (an account id); none until the owner picks one
    #[serde(default)]
    pub account: Option<String>,
    /// the group the welcome page files it under (a plain word or two); none means "No group"
    #[serde(default)]
    pub group: Option<String>,
    /// a second line under the name (a few words, like "IT Solution"); none means no second line
    #[serde(default)]
    pub subtitle: Option<String>,
    /// how many sessions may run at once in this project; none means the default of Settings on the welcome page
    #[serde(default)]
    pub max_sessions: Option<u32>,
}

/// A project as the screen gets it: the saved fields, and whether its folder is still there.
#[derive(Serialize)]
pub struct ProjectView {
    #[serde(flatten)]
    pub project: Project,
    pub missing: bool,
}

#[derive(Serialize)]
pub struct AddResult {
    pub project: Project,
    /// the hidden `.kona` folder for notes and tickets exists now
    pub hidden_folder: bool,
    /// Git was told to ignore it (through .git/info/exclude, so no tracked file changed)
    pub git_ignored: bool,
}

#[derive(Serialize, Deserialize)]
struct FileData {
    version: u32,
    projects: Vec<Project>,
}

pub struct Projects {
    file: PathBuf,
    list: Mutex<Vec<Project>>,
    stamp: crate::sync::Stamp,
}

/// Lower-case, forward-slash form of a path, so `D:\Repo` and `d:/repo` count as the same place (CloudCLI listed one project twice for this).
pub fn norm(p: &Path) -> String {
    let s = fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    s.to_string_lossy().trim_start_matches(r"\\?\").replace('\\', "/").trim_end_matches('/').to_lowercase()
}

/// A group name as kept: trimmed, one line, short; empty means none.
fn clean_group(g: Option<String>) -> Option<String> {
    clean_line(g, 40)
}

/// A line of words as kept: trimmed, one line, at most `max` letters; empty means none.
fn clean_line(g: Option<String>, max: usize) -> Option<String> {
    let g: String = g?.split_whitespace().collect::<Vec<_>>().join(" ");
    let g: String = g.chars().take(max).collect();
    if g.is_empty() { None } else { Some(g) }
}

impl Projects {
    fn read(file: &Path) -> Vec<Project> {
        fs::read_to_string(file).ok().and_then(|t| serde_json::from_str::<FileData>(&t).ok()).map(|d| d.projects).unwrap_or_default()
    }

    pub fn load(base: &Path) -> Self {
        let file = base.join("projects.json");
        let stamp = crate::sync::Stamp::new(&file);
        let list = Self::read(&file);
        Self { file, list: Mutex::new(list), stamp }
    }

    /// Another Kona window changed the file: read the list again. True when it was read (the screen is then told).
    pub fn reload(&self) -> bool {
        if !self.stamp.changed() { return false; }
        let list = Self::read(&self.file);
        *self.list.lock().unwrap() = list;
        self.stamp.mark();
        true
    }

    fn save(&self, list: &[Project]) -> Result<(), String> {
        if let Some(dir) = self.file.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let data = FileData { version: 1, projects: list.to_vec() };
        let done = fs::write(&self.file, serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?).map_err(|e| e.to_string());
        self.stamp.mark();
        done
    }

    pub fn all(&self) -> Vec<Project> {
        self.list.lock().unwrap().clone()
    }

    /// Every project, each with a mark when its folder is gone (deleted, renamed, or on a drive that is not plugged in). Kona never forgets a project by itself.
    pub fn views(&self) -> Vec<ProjectView> {
        self.all().into_iter().map(|project| { let missing = !Path::new(&project.folder).is_dir(); ProjectView { project, missing } }).collect()
    }

    /// The project's folder is somewhere else now. Returns the project and the folder it had. Its `.kona` folder is made in the new place when it is not there.
    pub fn relocate(&self, id: &str, folder: &str) -> Result<(Project, String), String> {
        let path = Path::new(folder);
        if !path.is_dir() { return Err("That folder does not exist".into()); }
        let mut list = self.list.lock().unwrap();
        if list.iter().any(|p| p.id != id && norm(Path::new(&p.folder)) == norm(path)) { return Err("That folder is already another project".into()); }
        let p = list.iter_mut().find(|p| p.id == id).ok_or("That project does not exist any more")?;
        let old = std::mem::replace(&mut p.folder, folder.to_string());
        let out = p.clone();
        let _ = fs::create_dir_all(path.join(".kona"));
        if let Err(e) = self.save(&list) {
            // not written: the list in memory goes back too, or this window would say the folder moved while the file says it did not
            if let Some(p) = list.iter_mut().find(|p| p.id == id) { p.folder = old.clone(); }
            return Err(e);
        }
        Ok((out, old))
    }

    pub fn add(&self, folder: &str, name: Option<String>, account: Option<String>, group: Option<String>) -> Result<AddResult, String> {
        let path = Path::new(folder);
        if !path.is_dir() {
            return Err("That folder does not exist".into());
        }
        let mut list = self.list.lock().unwrap();
        if list.iter().any(|p| norm(Path::new(&p.folder)) == norm(path)) {
            return Err("That folder is already a project".into());
        }
        let name = name.filter(|n| !n.trim().is_empty()).unwrap_or_else(|| path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| folder.to_string()));
        let project = Project { id: uuid::Uuid::new_v4().to_string(), name, folder: folder.to_string(), github: None, account: account.filter(|a| !a.trim().is_empty()), group: clean_group(group), subtitle: None, max_sessions: None };

        // the hidden folder for Kona's notes and tickets, kept out of Git without touching any tracked file
        let hidden_folder = fs::create_dir_all(path.join(".kona")).is_ok();
        let mut git_ignored = false;
        if path.join(".git").is_dir() {
            let exclude = path.join(".git").join("info").join("exclude");
            let _ = fs::create_dir_all(exclude.parent().unwrap());
            let current = fs::read_to_string(&exclude).unwrap_or_default();
            if current.lines().any(|l| l.trim() == ".kona/" || l.trim() == ".kona") {
                git_ignored = true;
            } else {
                let sep = if current.is_empty() || current.ends_with('\n') { "" } else { "\n" };
                git_ignored = fs::write(&exclude, format!("{current}{sep}.kona/\n")).is_ok();
            }
        }
        list.push(project.clone());
        self.save(&list)?;
        Ok(AddResult { project, hidden_folder, git_ignored })
    }

    /// The account of a project. Every session in the project uses it (decision 42).
    pub fn set_account(&self, id: &str, account: &str) -> Result<Project, String> {
        let mut list = self.list.lock().unwrap();
        let p = list.iter_mut().find(|p| p.id == id).ok_or("That project does not exist any more")?;
        p.account = if account.trim().is_empty() { None } else { Some(account.trim().to_string()) };
        let out = p.clone();
        self.save(&list)?;
        Ok(out)
    }

    /// File the project under a group of the welcome page (an empty word means no group).
    pub fn set_group(&self, id: &str, group: Option<String>) -> Result<Project, String> {
        let mut list = self.list.lock().unwrap();
        let p = list.iter_mut().find(|p| p.id == id).ok_or("That project does not exist any more")?;
        p.group = clean_group(group);
        let out = p.clone();
        self.save(&list)?;
        Ok(out)
    }

    /// The second line under the name (an empty word means none).
    pub fn set_subtitle(&self, id: &str, subtitle: Option<String>) -> Result<Project, String> {
        let mut list = self.list.lock().unwrap();
        let p = list.iter_mut().find(|p| p.id == id).ok_or("That project does not exist any more")?;
        p.subtitle = clean_line(subtitle, 40);
        let out = p.clone();
        self.save(&list)?;
        Ok(out)
    }

    /// How many sessions may run at once in this project (none: the default of Settings).
    pub fn set_sessions(&self, id: &str, n: Option<u32>) -> Result<Project, String> {
        if let Some(n) = n && !(1..=3).contains(&n) { return Err("The number of sessions must be between 1 and 3".into()); }
        let mut list = self.list.lock().unwrap();
        let p = list.iter_mut().find(|p| p.id == id).ok_or("That project does not exist any more")?;
        p.max_sessions = n;
        let out = p.clone();
        self.save(&list)?;
        Ok(out)
    }

    /// Change the name Kona shows (the folder is never renamed).
    pub fn rename(&self, id: &str, name: &str) -> Result<Project, String> {
        let name = name.trim();
        if name.is_empty() { return Err("A project needs a name".into()); }
        let mut list = self.list.lock().unwrap();
        let p = list.iter_mut().find(|p| p.id == id).ok_or("That project does not exist any more")?;
        p.name = name.to_string();
        let out = p.clone();
        self.save(&list)?;
        Ok(out)
    }

    /// The most sessions that may run at once in the project of this folder, when it has a number of its own.
    pub fn sessions_cap(&self, folder: &str) -> Option<u32> {
        let want = norm(Path::new(folder));
        self.list.lock().unwrap().iter().find(|p| norm(Path::new(&p.folder)) == want).and_then(|p| p.max_sessions)
    }

    /// An account was removed: the projects that used it have none until the owner picks another.
    pub fn clear_account(&self, account: &str) -> Result<(), String> {
        let mut list = self.list.lock().unwrap();
        let mut changed = false;
        for p in list.iter_mut().filter(|p| p.account.as_deref() == Some(account)) { p.account = None; changed = true; }
        if changed { self.save(&list) } else { Ok(()) }
    }

    pub fn remove(&self, id: &str) -> Result<(), String> {
        let mut list = self.list.lock().unwrap();
        list.retain(|p| p.id != id);
        self.save(&list)
    }

    /// Is this path inside a project? Only such paths may be listed or read.
    pub fn allows(&self, path: &Path) -> bool {
        let target = norm(path);
        self.list.lock().unwrap().iter().any(|p| {
            let root = norm(Path::new(&p.folder));
            target == root || target.starts_with(&format!("{root}/"))
        })
    }
}
