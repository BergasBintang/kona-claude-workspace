// The tool programs of the MCP connectors, kept in Kona's own folder (decision 126) instead of in every project.
// A connector that starts from an npm package (`npx shadcn@latest mcp`, or `node node_modules/shadcn/dist/index.js mcp`, a path that only works inside the project that has the package) can be KEPT IN KONA:
//   `%APPDATA%\Kona\mcp-tools\<name>\<version>\` holds that one version, installed once. `tools.json` there says which version is the one in use.
//   A session of any project then starts the kept copy by its full path, run from the project's own folder (so the tool still reads that project's settings).
// Updating never touches the version in use until the new one has been installed AND answered a start check (the MCP `initialize` call). Fails: the old version stays, the new folder is erased, and the owner is told why.
// The version before the one in use is kept too: an open conversation may still be running it, and Windows does not let a running program's files go. Older ones are erased.
// Nothing here is a secret: a package name, a version number and a path inside Kona's own folder.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

/// A connector kept in Kona.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Tool {
    pub package: String,
    pub version: String,
    /// the program to run, inside that version's folder (`node_modules/shadcn/dist/index.js`), with forward slashes
    pub bin: String,
    /// what follows the program (`mcp`)
    #[serde(default)]
    pub args: Vec<String>,
    /// the version used before this one, still on disk
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous: Option<String>,
}

#[derive(Serialize, Deserialize, Default)]
struct Registry {
    #[serde(default)]
    tools: BTreeMap<String, Tool>,
}

/// What a connector's start command names: an npm package, maybe a version, and the arguments after it.
#[derive(Debug, PartialEq, Clone)]
pub struct Pkg {
    pub package: String,
    pub version: Option<String>,
    pub args: Vec<String>,
}

fn root(base: &Path) -> PathBuf { base.join("mcp-tools") }
fn registry_file(base: &Path) -> PathBuf { root(base).join("tools.json") }
fn version_dir(base: &Path, name: &str, version: &str) -> PathBuf { root(base).join(name).join(version) }

fn load(base: &Path) -> Registry {
    fs::read_to_string(registry_file(base)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn save(base: &Path, reg: &Registry) -> Result<(), String> {
    crate::connectors::write_whole(&registry_file(base), &serde_json::to_string_pretty(reg).map_err(|e| e.to_string())?)
}

/// What is kept for this connector, if anything.
pub fn kept(base: &Path, name: &str) -> Option<Tool> {
    load(base).tools.get(name).cloned()
}

/// A package name that is safe to hand to npm: letters, digits and `-._`, with an optional `@scope/`.
fn clean_package(p: &str) -> bool {
    let (scope, rest) = match p.strip_prefix('@') { Some(s) => match s.split_once('/') { Some((a, b)) => (Some(a), b), None => return false }, None => (None, p) };
    let ok = |s: &str| !s.is_empty() && !s.starts_with(['.', '-']) && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
    ok(rest) && scope.is_none_or(ok)
}

fn clean_version(v: &str) -> bool {
    !v.is_empty() && v.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '+'))
}

/// The npm package a start command names, or None for a command that is not one (a web address, a program of its own).
pub fn parse_package(def: &Value) -> Option<Pkg> {
    let command = def.get("command")?.as_str()?;
    let file = command.rsplit(['/', '\\']).next().unwrap_or(command).to_lowercase();
    let file = file.strip_suffix(".exe").or_else(|| file.strip_suffix(".cmd")).unwrap_or(&file).to_string();
    let mut args: Vec<String> = def.get("args").and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
    let mut runner = file;
    if runner == "cmd" && args.first().is_some_and(|a| a.eq_ignore_ascii_case("/c")) && args.len() > 1 {
        let next = args.remove(1);
        args.remove(0);
        let f = next.rsplit(['/', '\\']).next().unwrap_or(&next).to_lowercase();
        runner = f.strip_suffix(".cmd").or_else(|| f.strip_suffix(".exe")).unwrap_or(&f).to_string();
    }
    match runner.as_str() {
        "npx" => {
            let mut i = 0;
            while args.get(i).is_some_and(|a| a.starts_with('-')) { i += 1; }
            let spec = args.get(i)?.clone();
            let rest = args[i + 1..].to_vec();
            let (package, version) = match spec.rfind('@') { Some(p) if p > 0 => (spec[..p].to_string(), Some(spec[p + 1..].to_string())), _ => (spec, None) };
            let version = version.filter(|v| v != "latest" && clean_version(v));
            clean_package(&package).then_some(Pkg { package, version, args: rest })
        }
        "node" => {
            let first = args.first()?.replace('\\', "/");
            let after = first.split("node_modules/").nth(1)?;
            let mut parts = after.split('/');
            let a = parts.next()?;
            let package = if a.starts_with('@') { format!("{a}/{}", parts.next()?) } else { a.to_string() };
            clean_package(&package).then_some(Pkg { package, version: None, args: args[1..].to_vec() })
        }
        _ => None,
    }
}

/// The start definition of a kept connector: Kona's copy of the program, by its full path. None when nothing is kept (or the files are gone, so a session falls back to the connector's own definition).
pub fn definition(base: &Path, name: &str) -> Option<Value> {
    let t = kept(base, name)?;
    let entry = version_dir(base, name, &t.version).join(&t.bin);
    if !entry.is_file() { return None; }
    let mut args = vec![entry.to_string_lossy().into_owned()];
    args.extend(t.args);
    Some(json!({"command": "node", "args": args}))
}

fn no_window(c: &mut Command) {
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    #[cfg(not(windows))]
    let _ = c;
}

fn npm() -> Command {
    let mut c = Command::new(if cfg!(windows) { "npm.cmd" } else { "npm" });
    no_window(&mut c);
    c
}

/// The newest version npm has for a package.
pub fn latest(package: &str) -> Result<String, String> {
    if !clean_package(package) { return Err(format!("\"{package}\" is not a valid package name")); }
    let out = npm().args(["view", package, "version"]).stdin(Stdio::null()).output().map_err(|e| format!("could not run npm: {e}"))?;
    let v = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if !out.status.success() || !clean_version(&v) { return Err(format!("npm could not say the newest version of {package}: {}", String::from_utf8_lossy(&out.stderr).trim())); }
    Ok(v)
}

/// The real installer: `npm install` of one exact version into its own folder, without running the package's install scripts.
fn npm_install(dir: &Path, package: &str, version: &str) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let out = npm().arg("install").arg("--prefix").arg(dir).args(["--no-audit", "--no-fund", "--ignore-scripts", "--loglevel=error"]).arg(format!("{package}@{version}"))
        .stdin(Stdio::null()).output().map_err(|e| format!("could not run npm: {e}"))?;
    if out.status.success() { return Ok(()); }
    let err = String::from_utf8_lossy(&out.stderr);
    let clean = |l: &str| l.trim().trim_start_matches("npm error").trim().to_string();
    let reason = err.lines().find(|l| l.contains("No matching version")).map(clean)
        .or_else(|| err.lines().rev().find(|l| !l.trim().is_empty() && !l.contains("complete log") && !l.contains(".log")).map(clean))
        .unwrap_or_else(|| "no reason given".to_string());
    Err(format!("npm could not install {package} {version}: {reason}"))
}

/// The program a package starts, from its package.json `bin` (the one named like the package, else the only one).
fn find_bin(dir: &Path, package: &str) -> Result<String, String> {
    let pj: Value = fs::read_to_string(dir.join("node_modules").join(package).join("package.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).ok_or_else(|| format!("{package} was installed but has no package.json"))?;
    let short = package.rsplit('/').next().unwrap_or(package);
    let rel = match pj.get("bin") {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Object(m)) => m.get(short).or_else(|| if m.len() == 1 { m.values().next() } else { None }).and_then(Value::as_str).map(String::from).ok_or_else(|| format!("{package} has several programs and none is named {short}"))?,
        _ => return Err(format!("{package} has no program to start")),
    };
    let rel = rel.trim_start_matches("./").replace('\\', "/");
    Ok(format!("node_modules/{package}/{rel}"))
}

/// Start the program the way Claude Code would, ask it the MCP `initialize` question and wait for the answer. The program runs in `cwd` (a project's folder), and is stopped afterwards.
fn start_check(bin: &Path, args: &[String], cwd: &Path) -> Result<(), String> {
    let mut cmd = Command::new("node");
    cmd.arg(bin).args(args).current_dir(cwd).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    no_window(&mut cmd);
    let mut child = cmd.spawn().map_err(|e| format!("could not start node: {e}"))?;
    let mut stdin = child.stdin.take().ok_or("no input pipe")?;
    let stdout = child.stdout.take().ok_or("no output pipe")?;
    let (tx, rx) = mpsc::channel::<bool>();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Ok(v) = serde_json::from_str::<Value>(&line) && v.get("id") == Some(&json!(1)) {
                let _ = tx.send(v.get("result").is_some());
                return;
            }
        }
        let _ = tx.send(false); // the program ended without answering
    });
    let hello = json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2024-11-05", "capabilities": {}, "clientInfo": {"name": "kona", "version": "0"}}});
    let _ = writeln!(stdin, "{hello}");
    let _ = stdin.flush();
    let answered = rx.recv_timeout(Duration::from_secs(30));
    let _ = child.kill();
    let mut stderr_text = String::new();
    if let Some(mut e) = child.stderr.take() { use std::io::Read; let _ = e.read_to_string(&mut stderr_text); }
    let _ = child.wait();
    match answered {
        Ok(true) => Ok(()),
        Ok(false) => Err(format!("it did not start{}", why(&stderr_text))),
        Err(_) => Err(format!("it did not answer within 30 seconds{}", why(&stderr_text))),
    }
}

fn why(stderr: &str) -> String {
    stderr.lines().rev().find(|l| !l.trim().is_empty()).map(|l| format!(": {}", l.trim().chars().take(200).collect::<String>())).unwrap_or_default()
}

/// Install one exact version of a package for a connector, check that it starts, then make it the one in use. `install` puts the package into the given folder (npm, or a stand-in in a test).
/// A failure leaves what was in use as it was and erases the new folder.
fn put_in_use(base: &Path, name: &str, pkg: &Pkg, version: &str, cwd: &Path, install: &dyn Fn(&Path, &str, &str) -> Result<(), String>) -> Result<Tool, String> {
    if !crate::roles::clean_name(name) { return Err(format!("\"{name}\" is not a valid connector name")); }
    if !clean_package(&pkg.package) || !clean_version(version) { return Err("that package or version is not valid".into()); }
    // One install at a time: a second click (or a second window) used to erase the folder the first install was still writing into ("enoent").
    // The second one waits, then finds the version already in use and returns at once.
    static ONE_AT_A_TIME: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _turn = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let before = kept(base, name);
    if before.as_ref().is_some_and(|t| t.version == version && definition(base, name).is_some()) { return Ok(before.unwrap()); }
    let dir = version_dir(base, name, version);
    let _ = fs::remove_dir_all(&dir); // a half-finished earlier try
    let undo = |dir: &Path| { let _ = fs::remove_dir_all(dir); };
    let step = (|| {
        install(&dir, &pkg.package, version)?;
        let bin = find_bin(&dir, &pkg.package)?;
        start_check(&dir.join(&bin), &pkg.args, cwd).map_err(|e| format!("{} {version} installed, but {e}", pkg.package))?;
        Ok::<String, String>(bin)
    })();
    let bin = match step { Ok(b) => b, Err(e) => { undo(&dir); return Err(e); } };
    let tool = Tool { package: pkg.package.clone(), version: version.to_string(), bin, args: pkg.args.clone(), previous: before.as_ref().map(|t| t.version.clone()).filter(|v| v != version) };
    let mut reg = load(base);
    reg.tools.insert(name.to_string(), tool.clone());
    if let Err(e) = save(base, &reg) { undo(&dir); return Err(e); }
    // erase what is older than the one before this
    if let Ok(rd) = fs::read_dir(root(base).join(name)) {
        for e in rd.flatten() {
            let v = e.file_name().to_string_lossy().into_owned();
            if v != tool.version && Some(&v) != tool.previous.as_ref() { let _ = fs::remove_dir_all(e.path()); }
        }
    }
    Ok(tool)
}

/// Take a kept connector out of Kona: the program and its record are erased, and the connector starts from its own definition again (a project's own file, or Kona's list). An open conversation may still run it:
/// Windows then keeps some files, and the answer says so (the record is gone either way, so no new conversation uses it).
pub fn uninstall(base: &Path, name: &str) -> Result<(), String> {
    if !crate::roles::clean_name(name) { return Err(format!("\"{name}\" is not a valid connector name")); }
    let mut reg = load(base);
    if reg.tools.remove(name).is_none() { return Err(format!("\"{name}\" is not kept in Kona")); }
    save(base, &reg)?;
    let dir = root(base).join(name);
    if dir.exists() && let Err(e) = fs::remove_dir_all(&dir) { return Err(format!("{name} is no longer used by new conversations, but some of its files are still in use by an open conversation ({e}). Close it and uninstall again to erase them.")); }
    Ok(())
}

/// Keep a connector in Kona for the first time: the version its command names, else `version`, else the one it uses in the project's own folder, else the newest.
pub fn keep(base: &Path, name: &str, def: &Value, version: Option<&str>, project: &Path) -> Result<Tool, String> {
    let pkg = parse_package(def).ok_or_else(|| format!("\"{name}\" does not start from an npm package, so there is nothing to keep"))?;
    let version = match version.map(String::from).or(pkg.version.clone()).or_else(|| project_version(project, &pkg.package)) { Some(v) => v, None => latest(&pkg.package)? };
    put_in_use(base, name, &pkg, &version, project, &npm_install)
}

/// Move a kept connector to another version (the newest when none is given).
pub fn update(base: &Path, name: &str, version: Option<&str>, project: &Path) -> Result<Tool, String> {
    let cur = kept(base, name).ok_or_else(|| format!("\"{name}\" is not kept in Kona"))?;
    let version = match version { Some(v) => v.to_string(), None => latest(&cur.package)? };
    let pkg = Pkg { package: cur.package.clone(), version: None, args: cur.args.clone() };
    put_in_use(base, name, &pkg, &version, project, &npm_install)
}

/// The version of a package the project has in its own `node_modules`.
fn project_version(project: &Path, package: &str) -> Option<String> {
    let v: Value = fs::read_to_string(project.join("node_modules").join(package).join("package.json")).ok().and_then(|t| serde_json::from_str(&t).ok())?;
    v.get("version").and_then(Value::as_str).filter(|v| clean_version(v)).map(String::from)
}

/// `app --mcp-tools <list|keep|latest|update> --base <Kona data folder> [--name N] [--folder F] [--version V]`: the same work as the Access page, from a terminal. Prints JSON.
pub fn cli(args: &[String]) {
    let arg = |n: &str| args.iter().position(|a| a == n).and_then(|i| args.get(i + 1)).cloned().unwrap_or_default();
    let (base, name, folder, version) = (PathBuf::from(arg("--base")), arg("--name"), arg("--folder"), arg("--version"));
    let version = (!version.is_empty()).then_some(version.as_str());
    let folder = if folder.is_empty() { base.clone() } else { PathBuf::from(folder) };
    let result: Result<Value, String> = match args.get(2).map(String::as_str) {
        Some("list") => Ok(json!(load(&base).tools)),
        Some("latest") => kept(&base, &name).map(|t| t.package).ok_or_else(|| "not kept".to_string()).and_then(|p| latest(&p)).map(|v| json!(v)),
        Some("keep") => {
            let def = fs::read_to_string(base.join("mcp-servers.json")).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok())
                .and_then(|j| j.get("servers").and_then(|s| s.get(&name)).and_then(|e| e.get("def")).cloned()).ok_or_else(|| format!("\"{name}\" is not in mcp-servers.json"));
            def.and_then(|d| keep(&base, &name, &d, version, &folder)).map(|t| json!(t))
        }
        Some("update") => update(&base, &name, version, &folder).map(|t| json!(t)),
        Some("uninstall") => uninstall(&base, &name).map(|_| json!("ok")),
        _ => Err("use: --mcp-tools list|keep|latest|update|uninstall --base <folder> [--name N] [--folder F] [--version V]".into()),
    };
    match result {
        Ok(v) => println!("{}", serde_json::to_string_pretty(&v).unwrap_or_default()),
        Err(e) => { eprintln!("{e}"); std::process::exit(1); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("kona-test-mcptools-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    /// a stand-in for npm: writes a tiny package whose program answers `initialize` (or does not, or ends at once)
    fn fake(kind: &'static str) -> impl Fn(&Path, &str, &str) -> Result<(), String> {
        move |dir, package, version| {
            let p = dir.join("node_modules").join(package);
            fs::create_dir_all(p.join("dist")).unwrap();
            fs::write(p.join("package.json"), json!({"name": package, "version": version, "bin": {package.rsplit('/').next().unwrap(): "./dist/index.js"}}).to_string()).unwrap();
            let body = match kind {
                "ok" => "process.stdin.on('data', d => { const m = JSON.parse(String(d).split('\\n')[0]); console.log(JSON.stringify({jsonrpc:'2.0', id:m.id, result:{serverInfo:{name:'fake', version:'%V%'}}})); });",
                "dies" => "console.error('boom: missing thing'); process.exit(1);",
                _ => "setInterval(() => {}, 1000);",
            };
            fs::write(p.join("dist").join("index.js"), body.replace("%V%", version)).unwrap();
            Ok(())
        }
    }

    fn pkg() -> Pkg { Pkg { package: "shadcn".into(), version: None, args: vec!["mcp".into()] } }

    #[test]
    fn the_package_a_start_command_names_is_found_in_every_form_it_is_written() {
        let p = |v: Value| parse_package(&v);
        assert_eq!(p(json!({"command": "npx", "args": ["shadcn@latest", "mcp"]})), Some(Pkg { package: "shadcn".into(), version: None, args: vec!["mcp".into()] }));
        assert_eq!(p(json!({"command": "npx", "args": ["-y", "@upstash/context7-mcp@2.1.0"]})), Some(Pkg { package: "@upstash/context7-mcp".into(), version: Some("2.1.0".into()), args: vec![] }));
        assert_eq!(p(json!({"command": "cmd", "args": ["/c", "npx", "-y", "@playwright/mcp@0.0.86", "--browser", "firefox"]})).unwrap().args, vec!["--browser", "firefox"]);
        assert_eq!(p(json!({"command": "node", "args": ["node_modules/shadcn/dist/index.js", "mcp"]})), Some(Pkg { package: "shadcn".into(), version: None, args: vec!["mcp".into()] }));
        assert_eq!(p(json!({"command": "node", "args": ["C:\\a\\node_modules\\@scope\\tool\\bin.js"]})).unwrap().package, "@scope/tool");
        assert_eq!(p(json!({"type": "http", "url": "https://x.example/mcp"})), None, "a web address has nothing to keep");
        assert_eq!(p(json!({"command": "C:\\tools\\server.exe", "args": ["--token", "S"]})), None, "a program of its own has nothing to keep");
        assert_eq!(p(json!({"command": "node", "args": ["server.js"]})), None);
        assert_eq!(p(json!({"command": "npx", "args": ["x; rm -rf /"]})), None, "a name npm would read as something else is refused");
    }

    #[test]
    fn a_kept_tool_starts_from_kona_by_its_full_path_and_an_update_keeps_the_old_one_until_it_has_started() {
        let (base, project) = (temp("flow-base"), temp("flow-project"));
        let t1 = put_in_use(&base, "shadcn", &pkg(), "4.23.0", &project, &fake("ok")).unwrap();
        assert_eq!((t1.version.as_str(), t1.previous.clone()), ("4.23.0", None));
        let def = definition(&base, "shadcn").unwrap();
        assert_eq!(def["command"], "node");
        let entry = def["args"][0].as_str().unwrap();
        assert!(Path::new(entry).is_absolute() && Path::new(entry).is_file() && entry.contains("4.23.0"), "{entry}");
        assert_eq!(def["args"][1], "mcp");
        // the same version again changes nothing
        assert_eq!(put_in_use(&base, "shadcn", &pkg(), "4.23.0", &project, &fake("dies")).unwrap(), t1);
        // an update whose program does not start leaves the old one in use and erases the new folder
        let err = put_in_use(&base, "shadcn", &pkg(), "4.24.1", &project, &fake("dies")).unwrap_err();
        assert!(err.contains("4.24.1") && err.contains("boom"), "{err}");
        assert_eq!(kept(&base, "shadcn").unwrap().version, "4.23.0");
        assert!(!version_dir(&base, "shadcn", "4.24.1").exists());
        // one that never answers is refused too (stand-in for a stuck program is skipped here: it would wait the full 30 seconds)
        // a good update becomes the one in use, and the one before is kept
        let t2 = put_in_use(&base, "shadcn", &pkg(), "4.24.1", &project, &fake("ok")).unwrap();
        assert_eq!((t2.version.as_str(), t2.previous.as_deref()), ("4.24.1", Some("4.23.0")));
        assert!(definition(&base, "shadcn").unwrap()["args"][0].as_str().unwrap().contains("4.24.1"));
        assert!(version_dir(&base, "shadcn", "4.23.0").exists(), "an open conversation may still run it");
        // a third update erases what is older than the one before
        put_in_use(&base, "shadcn", &pkg(), "4.25.0", &project, &fake("ok")).unwrap();
        assert!(!version_dir(&base, "shadcn", "4.23.0").exists() && version_dir(&base, "shadcn", "4.24.1").exists() && version_dir(&base, "shadcn", "4.25.0").exists());
        // the files gone: a session falls back to the connector's own definition
        fs::remove_dir_all(version_dir(&base, "shadcn", "4.25.0")).unwrap();
        assert!(definition(&base, "shadcn").is_none());
        for d in [base, project] { let _ = fs::remove_dir_all(d); }
    }

    #[test]
    fn the_program_runs_in_the_project_folder_and_a_name_that_is_not_safe_is_refused() {
        let (base, project) = (temp("cwd-base"), temp("cwd-project"));
        // the stand-in answers with its working folder, so the check proves where it ran
        let install = |dir: &Path, package: &str, version: &str| {
            let p = dir.join("node_modules").join(package);
            fs::create_dir_all(&p).unwrap();
            fs::write(p.join("package.json"), json!({"name": package, "version": version, "bin": "index.js"}).to_string()).unwrap();
            fs::write(p.join("index.js"), "process.stdin.on('data', d => { const m = JSON.parse(String(d).split('\\n')[0]); const ok = require('fs').existsSync('marker.txt'); console.log(JSON.stringify(ok ? {jsonrpc:'2.0', id:m.id, result:{}} : {jsonrpc:'2.0', id:m.id, error:{message:'no marker here'}})); });").unwrap();
            Ok(())
        };
        assert!(put_in_use(&base, "t", &pkg(), "1.0.0", &project, &install).is_err(), "no marker.txt in the project folder");
        fs::write(project.join("marker.txt"), "x").unwrap();
        assert!(put_in_use(&base, "t", &pkg(), "1.0.0", &project, &install).is_ok(), "it ran in the project folder");
        assert!(put_in_use(&base, "../t", &pkg(), "1.0.0", &project, &install).is_err());
        assert!(put_in_use(&base, "t", &pkg(), "1.0.0 && calc", &project, &install).is_err());
        for d in [base, project] { let _ = fs::remove_dir_all(d); }
    }

    #[test]
    fn uninstalling_erases_the_program_and_the_record_and_the_connector_goes_back_to_its_own_definition() {
        let (base, project) = (temp("un-base"), temp("un-project"));
        put_in_use(&base, "shadcn", &pkg(), "4.23.0", &project, &fake("ok")).unwrap();
        put_in_use(&base, "shadcn", &pkg(), "4.24.1", &project, &fake("ok")).unwrap();
        put_in_use(&base, "other", &pkg(), "1.0.0", &project, &fake("ok")).unwrap();
        uninstall(&base, "shadcn").unwrap();
        assert!(kept(&base, "shadcn").is_none() && definition(&base, "shadcn").is_none());
        assert!(!root(&base).join("shadcn").exists(), "both versions erased");
        assert!(kept(&base, "other").is_some() && definition(&base, "other").is_some(), "another tool is left alone");
        assert!(uninstall(&base, "shadcn").is_err() && uninstall(&base, "../x").is_err());
        for d in [base, project] { let _ = fs::remove_dir_all(d); }
    }

    #[test]
    fn two_installs_of_the_same_version_at_once_do_not_erase_each_others_folder() {
        // a second click on Update (or a second window) used to erase the folder the first install was still writing into; npm then failed with "enoent"
        let (base, project) = (temp("twice-base"), temp("twice-project"));
        let slow = |dir: &Path, package: &str, version: &str| {
            fs::create_dir_all(dir).unwrap();
            fs::write(dir.join("marker"), "x").unwrap();
            std::thread::sleep(Duration::from_millis(800));
            if !dir.join("marker").exists() { return Err("the folder was erased while the install was still writing into it".to_string()); }
            fake("ok")(dir, package, version)
        };
        let results: Vec<Result<Tool, String>> = std::thread::scope(|s| {
            let first = s.spawn(|| put_in_use(&base, "shadcn", &pkg(), "4.24.1", &project, &slow));
            std::thread::sleep(Duration::from_millis(200));
            let second = s.spawn(|| put_in_use(&base, "shadcn", &pkg(), "4.24.1", &project, &slow));
            vec![first.join().unwrap(), second.join().unwrap()]
        });
        assert!(results.iter().all(|r| r.as_ref().is_ok_and(|t| t.version == "4.24.1")), "{results:?}");
        assert!(definition(&base, "shadcn").is_some());
        for d in [base, project] { let _ = fs::remove_dir_all(d); }
    }

    #[test]
    fn the_version_a_project_already_uses_is_found_before_asking_npm() {
        let project = temp("pv");
        fs::create_dir_all(project.join("node_modules").join("shadcn")).unwrap();
        fs::write(project.join("node_modules").join("shadcn").join("package.json"), r#"{"version":"4.23.0"}"#).unwrap();
        assert_eq!(project_version(&project, "shadcn").as_deref(), Some("4.23.0"));
        assert_eq!(project_version(&project, "other"), None);
        let _ = fs::remove_dir_all(project);
    }
}
