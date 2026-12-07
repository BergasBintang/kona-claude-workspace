// Moving a project's folder to ANOTHER DRIVE (decision 125). Inside one drive Kona renames the folder (one atomic step, see moveproject.rs). Between two drives Windows cannot rename:
// it copies every file and then deletes the old ones, and a stop in the middle leaves half in each place. So Kona does it in the order that can always be undone:
//   1. count the folder and check that the other drive has room, before anything is written;
//   2. copy everything into a temporary folder BESIDE the final place (`<name>.kona-moving`), reading the old folder only;
//   3. look at the copy against the old folder, item by item (names, sizes, times, attributes, links, the content of the files); if the old folder changed while it was copied,
//      mend the differences once and look again;
//   4. rename the temporary folder to its real name (one atomic step on the new drive);
// and the caller then writes the new place into Kona's list. The old folder is never changed or deleted by any of this: the owner decides, afterwards, whether to erase it
// (`remove_tree`, only for a folder Kona itself left behind). Any failure, and a stop asked for by the owner, removes the temporary folder and leaves everything as it was.
//
// What Windows does to a copy, and what is done about it (each is tried in the tests below):
//   - names that Win32 would change (a name that ends with a dot or a space) and paths over 260 characters: every path is used in its `\\?\` form;
//   - read-only, hidden and system files and folders keep their attributes; folders keep their times; files keep theirs (CopyFileEx), also their extra data streams;
//   - junctions and symbolic links are never followed (a loop, or a link to another drive, would copy the world): they are made again as links, pointing at the new place when they
//     pointed inside the old folder; if one cannot be made (a symbolic link needs a privilege) the move stops and says which;
//   - a file another program holds open, a file the user may not read, a full disk, a name the new drive does not accept, a file too big for the new drive's format, an unplugged
//     drive: each stops the move with a plain sentence that names the file;
//   - a virus scanner or the search indexer holds a freshly written folder for a moment: the final rename and the deletes are tried again a few times;
//   - Windows needs room for whole clusters, not the sum of the sizes: the room needed is counted in 4 KB pieces, with a margin.
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{self, Read, Seek, SeekFrom};
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::{FileTimesExt, MetadataExt, OpenOptionsExt};
use std::os::windows::io::AsRawHandle;
use std::path::{Component, Path, PathBuf, Prefix};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::time::{Duration, Instant, SystemTime};

/// The owner pressed Stop (see `cancel_move` in lib.rs). One move runs at a time.
pub static CANCEL: AtomicBool = AtomicBool::new(false);

pub const STOPPED: &str = "Stopped. The old folder was not touched and the partial copy was removed. Nothing was changed.";
const MARKER: &str = ".kona-move-in-progress";
const ATTR_READONLY: u32 = 0x1;
const ATTR_DIRECTORY: u32 = 0x10;
const ATTR_KEEP: u32 = 0x1 | 0x2 | 0x4 | 0x20 | 0x2000; // read-only, hidden, system, archive, not indexed
const ATTR_SHOWN: u32 = 0x1 | 0x2 | 0x4; // what is compared after the copy
const ATTR_ONLINE_ONLY: u32 = 0x1000 | 0x40000 | 0x400000; // offline, recall on open, recall on data access (OneDrive and the like)
const BACKUP_SEMANTICS: u32 = 0x0200_0000;
const OPEN_REPARSE_POINT: u32 = 0x0020_0000;
const CLUSTER: u64 = 4096;
const TIME_SLACK: Duration = Duration::from_secs(2); // FAT keeps times to two seconds

// ---------- the dev-only switch ----------

/// What a test may ask of a DEV build (never a release: `debug_assertions` is off there) with the environment variable KONA_DEV_MOVE: the path of a file, read at every move, with lines
/// `free=<bytes>` (pretend the other drive has this much room), `fail_after=<files>` (the copy meets "the disk is full" after this many files) and `slow_ms=<ms>` (wait this long after
/// each file, so a person or a script has time to press Stop). Without the variable, or with an empty file, nothing changes.
#[derive(Clone, Copy, Default, Debug)]
pub struct Dev {
    pub free: Option<u64>,
    pub fail_after: Option<u64>,
    pub slow_ms: u64,
}

impl Dev {
    pub fn read() -> Dev {
        #[cfg(debug_assertions)]
        if let Ok(v) = std::env::var("KONA_DEV_MOVE") {
            let text = fs::read_to_string(&v).unwrap_or(v);
            let get = |key: &str| text.lines().filter_map(|l| l.trim().split_once('=')).find(|(k, _)| k.trim() == key).and_then(|(_, v)| v.trim().parse::<u64>().ok());
            return Dev { free: get("free"), fail_after: get("fail_after"), slow_ms: get("slow_ms").unwrap_or(0) };
        }
        Dev::default()
    }
}

// ---------- paths ----------

/// The path in the `\\?\` form, which Windows does not shorten, normalise or limit to 260 characters. `.` and `..` are resolved here, because that form does not.
pub fn verbatim(p: &Path) -> PathBuf {
    let p = if p.is_absolute() { p.to_path_buf() } else { std::path::absolute(p).unwrap_or_else(|_| p.to_path_buf()) };
    let mut comps = p.components();
    let mut out = PathBuf::new();
    match comps.next() {
        Some(Component::Prefix(pre)) => match pre.kind() {
            Prefix::Disk(d) => out.push(format!(r"\\?\{}:", d as char)),
            Prefix::UNC(server, share) => { let mut s = std::ffi::OsString::from(r"\\?\UNC\"); s.push(server); s.push(r"\"); s.push(share); out.push(s); }
            _ => return p,
        },
        _ => return p,
    }
    out.push(r"\");
    let base = out.clone();
    for c in comps {
        match c {
            Component::Normal(n) => out.push(n),
            Component::ParentDir => { if out != base { out.pop(); } }
            _ => {}
        }
    }
    out
}

/// A path as people write it: without the `\\?\` or `\??\` in front.
pub fn plain(p: &Path) -> PathBuf {
    let s = p.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\").or_else(|| s.strip_prefix(r"\??\UNC\")) { return PathBuf::from(format!(r"\\{rest}")); }
    if let Some(rest) = s.strip_prefix(r"\\?\").or_else(|| s.strip_prefix(r"\??\")) { return PathBuf::from(rest); }
    p.to_path_buf()
}

fn wide(p: &Path) -> Vec<u16> { p.as_os_str().encode_wide().chain(Some(0)).collect() }

/// The drive of a path as the owner knows it ("C:"), followed through links (a folder that is a junction to another drive is on that drive).
pub fn drive_name(p: &Path) -> String {
    let real = fs::canonicalize(p).map(|c| plain(&c)).unwrap_or_else(|_| p.to_path_buf());
    match real.components().next() {
        Some(Component::Prefix(x)) => x.as_os_str().to_string_lossy().to_uppercase(),
        _ => "that drive".into(),
    }
}

/// The serial number of the volume a folder is on. Two folders with the same one are on the same volume, whatever their drive letters say (a letter made with `subst` is the same
/// volume; a folder that is a junction into another drive is not).
pub fn volume_serial(dir: &Path) -> Option<u32> {
    use windows_sys::Win32::Storage::FileSystem::{BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle};
    let f = fs::OpenOptions::new().read(true).custom_flags(BACKUP_SEMANTICS).open(verbatim(dir)).ok()?;
    let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
    if unsafe { GetFileInformationByHandle(f.as_raw_handle(), &mut info) } == 0 { return None; }
    Some(info.dwVolumeSerialNumber)
}

/// Is the folder `a` on the same volume as `b`? When Windows will not say, the drive letters decide.
pub fn same_volume(a: &Path, b: &Path) -> bool {
    match (volume_serial(a), volume_serial(b)) {
        (Some(x), Some(y)) => x == y,
        _ => drive_name(a) == drive_name(b),
    }
}

/// Bytes free on the drive of `dir` for this user.
pub fn free_bytes(dir: &Path) -> io::Result<u64> {
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let (mut avail, mut total, mut free) = (0u64, 0u64, 0u64);
    let ok = unsafe { GetDiskFreeSpaceExW(wide(&verbatim(dir)).as_ptr(), &mut avail, &mut total, &mut free) };
    if ok == 0 { return Err(io::Error::last_os_error()); }
    Ok(avail)
}

pub fn human(bytes: u64) -> String {
    const GB: f64 = 1024.0 * 1024.0 * 1024.0;
    const MB: f64 = 1024.0 * 1024.0;
    let b = bytes as f64;
    if b >= GB { format!("{:.1} GB", b / GB) } else if b >= MB { format!("{:.0} MB", b / MB) } else { format!("{:.0} KB", (b / 1024.0).max(1.0)) }
}

fn set_attributes(p: &Path, attrs: u32) -> io::Result<()> {
    use windows_sys::Win32::Storage::FileSystem::SetFileAttributesW;
    if unsafe { SetFileAttributesW(wide(&verbatim(p)).as_ptr(), attrs) } == 0 { Err(io::Error::last_os_error()) } else { Ok(()) }
}

/// Why a failure happened, in plain words (the end of a sentence, with no full stop).
fn why_of(e: &io::Error) -> String {
    match e.raw_os_error() {
        Some(5) => "Windows did not allow it (access denied)".to_string(),
        Some(32) | Some(33) => "another program has it open. Close that program and try again".to_string(),
        Some(112) | Some(39) => "the disk is full".to_string(),
        Some(223) => "it is too big for the way that drive is formatted (a FAT32 drive cannot hold a file over 4 GB)".to_string(),
        Some(206) => "its path is too long for that drive".to_string(),
        Some(123) | Some(161) => "that drive does not accept this name".to_string(),
        Some(19) => "the drive is write-protected".to_string(),
        Some(21) => "the drive is not ready (is it plugged in?)".to_string(),
        Some(23) | Some(1117) | Some(1392) => "the disk could not read or write it (it may be damaged)".to_string(),
        Some(1314) => "Windows needs a privilege to make this kind of link (turn on Developer Mode in Windows settings, or run Kona as administrator)".to_string(),
        Some(1920) | Some(1921) => "it could not be read (a broken link, or a file kept online only that could not be downloaded)".to_string(),
        _ => e.to_string(),
    }
}

/// A sentence for a failure, naming the item (from the project's folder) and saying why in plain words.
fn explain(rel: &Path, e: &io::Error, doing: &str) -> String {
    let name = rel.to_string_lossy().replace('\\', "/");
    let name = if name.is_empty() { "the folder".to_string() } else { name };
    format!("Could not {doing} {name}: {}.", why_of(e))
}

/// Run a step again a few times when Windows says the thing is in use or denied: a virus scanner or the indexer may hold a freshly written file for a moment.
fn retry<T>(mut f: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    let mut wait = 120;
    for _ in 0..7 {
        match f() {
            Err(e) if matches!(e.raw_os_error(), Some(5) | Some(32) | Some(33) | Some(145) | Some(1224)) => { std::thread::sleep(Duration::from_millis(wait)); wait = (wait * 2).min(1500); }
            other => return other,
        }
    }
    f()
}

// ---------- the list of a folder ----------

#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    Dir,
    File,
    /// a junction or a symbolic link, never followed; `dir` says whether it stands for a folder
    Link { dir: bool, target: PathBuf },
}

#[derive(Clone, Debug)]
pub struct Item {
    /// from the folder's root
    pub rel: PathBuf,
    pub kind: Kind,
    pub size: u64,
    pub attrs: u32,
    pub accessed: Option<SystemTime>,
    pub modified: Option<SystemTime>,
    pub created: Option<SystemTime>,
}

#[derive(Default, Debug)]
pub struct Scan {
    pub items: Vec<Item>,
    pub files: u64,
    pub folders: u64,
    pub links: u64,
    pub bytes: u64,
    /// what the files take on the disk (whole 4 KB pieces)
    pub on_disk: u64,
    /// files kept online only (OneDrive and the like): reading them downloads them
    pub online_only: u64,
}

/// Every item of a folder, parents before their children. Links are listed, not followed. A folder that cannot be read stops the scan: it could not be copied either.
pub fn scan(root: &Path, cancel: &AtomicBool) -> Result<Scan, String> {
    let mut sc = Scan::default();
    let mut stack: Vec<PathBuf> = vec![PathBuf::new()];
    while let Some(rel_dir) = stack.pop() {
        if cancel.load(Ordering::SeqCst) { return Err(STOPPED.into()); }
        let rd = fs::read_dir(verbatim(&root.join(&rel_dir))).map_err(|e| explain(&rel_dir, &e, "read the folder"))?;
        for e in rd {
            let e = e.map_err(|e| explain(&rel_dir, &e, "read the folder"))?;
            let rel = rel_dir.join(e.file_name());
            let meta = e.metadata().map_err(|e| explain(&rel, &e, "read"))?;
            let attrs = meta.file_attributes();
            let ft = meta.file_type();
            let kind = if ft.is_symlink() {
                let target = fs::read_link(verbatim(&root.join(&rel))).map(|t| plain(&t)).map_err(|e| explain(&rel, &e, "read the link"))?;
                sc.links += 1;
                Kind::Link { dir: attrs & ATTR_DIRECTORY != 0, target }
            } else if ft.is_dir() {
                sc.folders += 1;
                stack.push(rel.clone());
                Kind::Dir
            } else {
                sc.files += 1;
                sc.bytes += meta.len();
                sc.on_disk += meta.len().div_ceil(CLUSTER) * CLUSTER;
                if attrs & ATTR_ONLINE_ONLY != 0 { sc.online_only += 1; }
                Kind::File
            };
            let size = if kind == Kind::File { meta.len() } else { 0 };
            sc.items.push(Item { rel, kind, size, attrs, accessed: meta.accessed().ok(), modified: meta.modified().ok(), created: meta.created().ok() });
        }
    }
    Ok(sc)
}

// ---------- links ----------

/// Make a junction (a folder link that needs no privilege): an empty folder that Windows is told to treat as a link to `target`, an absolute path on this PC.
fn make_junction(link: &Path, target: &Path) -> io::Result<()> {
    use windows_sys::Win32::System::IO::DeviceIoControl;
    let link = verbatim(link);
    fs::create_dir(&link)?;
    let done = (|| -> io::Result<()> {
        let f = fs::OpenOptions::new().write(true).custom_flags(BACKUP_SEMANTICS | OPEN_REPARSE_POINT).open(&link)?;
        let shown: Vec<u16> = plain(target).as_os_str().encode_wide().collect();
        let mut sub: Vec<u16> = r"\??\".encode_utf16().collect();
        sub.extend(&shown);
        let (sub_bytes, print_bytes) = (sub.len() * 2, shown.len() * 2);
        let mut buf: Vec<u8> = Vec::new();
        buf.extend(0xA000_0003u32.to_le_bytes()); // IO_REPARSE_TAG_MOUNT_POINT
        buf.extend(((8 + sub_bytes + 2 + print_bytes + 2) as u16).to_le_bytes()); // the length of what follows the 8-byte header
        buf.extend(0u16.to_le_bytes());
        buf.extend(0u16.to_le_bytes()); // where the substitute name starts
        buf.extend((sub_bytes as u16).to_le_bytes());
        buf.extend(((sub_bytes + 2) as u16).to_le_bytes()); // where the printed name starts
        buf.extend((print_bytes as u16).to_le_bytes());
        for w in &sub { buf.extend(w.to_le_bytes()); }
        buf.extend(0u16.to_le_bytes());
        for w in &shown { buf.extend(w.to_le_bytes()); }
        buf.extend(0u16.to_le_bytes());
        let mut returned = 0u32;
        let ok = unsafe { DeviceIoControl(f.as_raw_handle(), 0x0009_00A4 /* FSCTL_SET_REPARSE_POINT */, buf.as_ptr().cast(), buf.len() as u32, std::ptr::null_mut(), 0, &mut returned, std::ptr::null_mut()) };
        if ok == 0 { Err(io::Error::last_os_error()) } else { Ok(()) }
    })();
    if done.is_err() { let _ = fs::remove_dir(&link); }
    done
}

/// Where a link must point in the copy: a target inside the old folder follows the folder to its final place, anything else stays as it was.
fn retarget(target: &Path, old: &Path, final_root: &Path) -> PathBuf {
    if !target.is_absolute() { return target.to_path_buf(); }
    crate::moveproject::remap(&target.to_string_lossy(), &old.to_string_lossy(), &final_root.to_string_lossy()).map(PathBuf::from).unwrap_or_else(|| target.to_path_buf())
}

fn make_link(dst: &Path, dir: bool, target: &Path) -> io::Result<()> {
    use std::os::windows::fs::{symlink_dir, symlink_file};
    let t = plain(target);
    if dir {
        // a folder link with an absolute local target is made as a junction; a relative one, or one on a network share, as a symbolic link
        let unc = t.to_string_lossy().starts_with(r"\\");
        if t.is_absolute() && !unc { make_junction(dst, &t) } else { symlink_dir(&t, verbatim(dst)) }
    } else {
        symlink_file(&t, verbatim(dst))
    }
}

// ---------- the copy ----------

/// How far a step is, for the window: files done and in all, bytes done and in all. Sent at most about twenty times a second.
struct Tally<'a> {
    step: &'a str,
    say: &'a dyn Fn(&str, &str),
    files: u64,
    bytes: u64,
    files_all: u64,
    bytes_all: u64,
    last: Instant,
}

impl<'a> Tally<'a> {
    fn new(step: &'a str, say: &'a dyn Fn(&str, &str), files_all: u64, bytes_all: u64) -> Self { Tally { step, say, files: 0, bytes: 0, files_all, bytes_all, last: Instant::now() - Duration::from_secs(1) } }
    fn tick(&mut self, force: bool) {
        if force || self.last.elapsed() >= Duration::from_millis(50) {
            self.last = Instant::now();
            (self.say)(self.step, &format!("progress:{}/{}/{}/{}", self.files, self.files_all, self.bytes, self.bytes_all));
        }
    }
}

pub struct Ctl<'a> {
    pub cancel: &'a AtomicBool,
    pub say: &'a dyn Fn(&str, &str),
    pub dev: Dev,
}

impl Ctl<'_> {
    fn stopped(&self) -> bool { self.cancel.load(Ordering::SeqCst) }
}

/// Make one item in the copy (a folder, a file or a link). `old` and `final_root` say where a link's target goes (see `retarget`).
fn make_item(old: &Path, dst_root: &Path, final_root: &Path, it: &Item, ctl: &Ctl, tally: &mut Tally) -> Result<(), String> {
    let (from, to) = (old.join(&it.rel), dst_root.join(&it.rel));
    match &it.kind {
        Kind::Dir => { if let Err(e) = fs::create_dir(verbatim(&to)) && e.kind() != io::ErrorKind::AlreadyExists { return Err(explain(&it.rel, &e, "create the folder")); } }
        Kind::File => {
            if let Some(n) = ctl.dev.fail_after && tally.files >= n { return Err(explain(&it.rel, &io::Error::from_raw_os_error(112), "copy")); }
            fs::copy(verbatim(&from), verbatim(&to)).map_err(|e| explain(&it.rel, &e, "copy"))?;
            if ctl.dev.slow_ms > 0 { std::thread::sleep(Duration::from_millis(ctl.dev.slow_ms)); }
            tally.files += 1;
            tally.bytes += it.size;
            tally.tick(false);
        }
        Kind::Link { dir, target } => make_link(&to, *dir, &retarget(target, old, final_root)).map_err(|e| explain(&it.rel, &e, "make the link"))?,
    }
    Ok(())
}

/// A folder's times and attributes, set after everything in it was written (writing changes its time). Best effort: a drive that cannot hold them is not a reason to stop.
fn finish_dir(dst_root: &Path, it: &Item) {
    let p = verbatim(&dst_root.join(&it.rel));
    if let Ok(f) = fs::OpenOptions::new().write(true).custom_flags(BACKUP_SEMANTICS).open(&p) {
        let mut t = fs::FileTimes::new();
        if let Some(a) = it.accessed { t = t.set_accessed(a); }
        if let Some(m) = it.modified { t = t.set_modified(m); }
        if let Some(c) = it.created { t = t.set_created(c); }
        let _ = f.set_times(t);
    }
    if it.attrs & ATTR_KEEP != 0 { let _ = set_attributes(&p, (it.attrs & ATTR_KEEP) | ATTR_DIRECTORY); }
}

/// How many files are copied or read at once. A new file is checked by Windows' virus scanner when it is made and again when it is read, which takes about ten milliseconds each and is
/// waiting, not work: several at once cut a folder of tens of thousands of files from many minutes to a few. A dev switch that slows or fails the copy asks for one at a time, so its
/// counts are exact.
fn threads(dev: &Dev) -> usize {
    if dev.slow_ms > 0 || dev.fail_after.is_some() { return 1; }
    (std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4) * 2).clamp(4, 8)
}

/// Run `work` on every item with `threads` threads. `work` says false to stop everyone (it keeps its own record of why). The calling thread tells `report` how many are done, about twenty
/// times a second. Stops early too when `cancel` is set.
fn run_parallel<T: Sync>(threads: usize, items: &[T], cancel: &AtomicBool, work: &(dyn Fn(&T) -> bool + Sync), mut report: impl FnMut(usize)) {
    let (next, done, stop, live) = (AtomicUsize::new(0), AtomicUsize::new(0), AtomicBool::new(false), AtomicUsize::new(threads));
    std::thread::scope(|sc| {
        for _ in 0..threads {
            sc.spawn(|| {
                loop {
                    if stop.load(Ordering::SeqCst) || cancel.load(Ordering::SeqCst) { break; }
                    let i = next.fetch_add(1, Ordering::SeqCst);
                    if i >= items.len() { break; }
                    if !work(&items[i]) { stop.store(true, Ordering::SeqCst); break; }
                    done.fetch_add(1, Ordering::SeqCst);
                }
                live.fetch_sub(1, Ordering::SeqCst);
            });
        }
        while live.load(Ordering::SeqCst) > 0 {
            std::thread::sleep(Duration::from_millis(40));
            report(done.load(Ordering::SeqCst));
        }
    });
    report(done.load(Ordering::SeqCst));
}

/// Copy the given files, several at a time. The first failure stops the rest and is the one told.
fn copy_files(old: &Path, dst_root: &Path, files: &[&Item], ctl: &Ctl, tally: &mut Tally) -> Result<(), String> {
    let failure: Mutex<Option<String>> = Mutex::new(None);
    let (copied, bytes) = (AtomicU64::new(tally.files), AtomicU64::new(tally.bytes));
    let dev = ctl.dev;
    let work = |it: &&Item| -> bool {
        if let Some(n) = dev.fail_after && copied.load(Ordering::SeqCst) >= n {
            failure.lock().unwrap().get_or_insert_with(|| explain(&it.rel, &io::Error::from_raw_os_error(112), "copy"));
            return false;
        }
        if let Err(e) = fs::copy(verbatim(&old.join(&it.rel)), verbatim(&dst_root.join(&it.rel))) {
            failure.lock().unwrap().get_or_insert_with(|| explain(&it.rel, &e, "copy"));
            return false;
        }
        if dev.slow_ms > 0 { std::thread::sleep(Duration::from_millis(dev.slow_ms)); }
        copied.fetch_add(1, Ordering::SeqCst);
        bytes.fetch_add(it.size, Ordering::SeqCst);
        true
    };
    run_parallel(threads(&dev), files, ctl.cancel, &work, |_| { tally.files = copied.load(Ordering::SeqCst); tally.bytes = bytes.load(Ordering::SeqCst); tally.tick(false); });
    if let Some(e) = failure.into_inner().unwrap() { return Err(e); }
    if ctl.stopped() { return Err(STOPPED.into()); }
    Ok(())
}

/// Make all the given items: folders first (they come parents first), then the files (several at a time), then the links, then the folders' own times and attributes.
fn make_all(old: &Path, dst_root: &Path, final_root: &Path, items: &[&Item], ctl: &Ctl, tally: &mut Tally) -> Result<(), String> {
    for it in items.iter().filter(|i| i.kind == Kind::Dir) {
        if ctl.stopped() { return Err(STOPPED.into()); }
        make_item(old, dst_root, final_root, it, ctl, tally)?;
    }
    let files: Vec<&Item> = items.iter().filter(|i| i.kind == Kind::File).copied().collect();
    copy_files(old, dst_root, &files, ctl, tally)?;
    for it in items.iter().filter(|i| matches!(i.kind, Kind::Link { .. })) {
        if ctl.stopped() { return Err(STOPPED.into()); }
        make_item(old, dst_root, final_root, it, ctl, tally)?;
    }
    for it in items.iter().rev().filter(|i| i.kind == Kind::Dir) { finish_dir(dst_root, it); }
    Ok(())
}

// ---------- looking at the copy ----------

#[derive(Debug, Clone)]
pub enum Diff {
    /// in the old folder, not in the copy
    Missing(Item),
    /// in the copy, not in the old folder (it was deleted there while copying)
    Extra(PathBuf),
    Different(Item, String),
}

impl Diff {
    fn describe(&self) -> String {
        match self {
            Diff::Missing(i) => format!("{} is missing from the copy", i.rel.to_string_lossy().replace('\\', "/")),
            Diff::Extra(r) => format!("{} should not be in the copy", r.to_string_lossy().replace('\\', "/")),
            Diff::Different(i, why) => format!("{} {}", i.rel.to_string_lossy().replace('\\', "/"), why),
        }
    }
}

fn near(a: Option<SystemTime>, b: Option<SystemTime>) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => a.duration_since(b).or_else(|e| Ok::<_, ()>(e.duration())).map(|d| d <= TIME_SLACK).unwrap_or(false),
        _ => true,
    }
}

/// The content of two files agrees: a small file is read whole, a big one at its start and its end.
fn same_content(a: &Path, b: &Path, size: u64) -> io::Result<bool> {
    let (mut fa, mut fb) = (fs::File::open(verbatim(a))?, fs::File::open(verbatim(b))?);
    const WHOLE: u64 = 1 << 20;
    const EDGE: u64 = 64 * 1024;
    let mut spans: Vec<(u64, u64)> = vec![];
    if size <= WHOLE { spans.push((0, size)); } else { spans.push((0, EDGE)); spans.push((size - EDGE, EDGE)); }
    for (start, len) in spans {
        let (mut x, mut y) = (vec![0u8; len as usize], vec![0u8; len as usize]);
        fa.seek(SeekFrom::Start(start))?;
        fb.seek(SeekFrom::Start(start))?;
        fa.read_exact(&mut x)?;
        fb.read_exact(&mut y)?;
        if x != y { return Ok(false); }
    }
    Ok(true)
}

/// The copy against the old folder as it is NOW (it is scanned again): names, kinds, sizes, times, attributes, where links point, and the content of the files.
fn compare(old: &Path, dst_root: &Path, final_root: &Path, ctl: &Ctl) -> Result<Vec<Diff>, String> {
    let src = scan(old, ctl.cancel)?;
    let dst = scan(dst_root, ctl.cancel)?;
    let have: HashMap<&Path, &Item> = dst.items.iter().filter(|i| i.rel != Path::new(MARKER)).map(|i| (i.rel.as_path(), i)).collect();
    let mut out = vec![];
    let mut to_read: Vec<&Item> = vec![]; // files whose name, size, time and attributes agree: their content is read next
    for it in &src.items {
        if ctl.stopped() { return Err(STOPPED.into()); }
        let Some(d) = have.get(it.rel.as_path()) else { out.push(Diff::Missing(it.clone())); continue };
        let bad = |why: &str| Diff::Different(it.clone(), why.to_string());
        match (&it.kind, &d.kind) {
            (Kind::Dir, Kind::Dir) => { if (it.attrs ^ d.attrs) & ATTR_SHOWN != 0 { out.push(bad("has other attributes in the copy")); } }
            (Kind::File, Kind::File) => {
                if it.size != d.size { out.push(bad("has another size in the copy")); }
                else if !near(it.modified, d.modified) { out.push(bad("has another time in the copy")); }
                else if (it.attrs ^ d.attrs) & ATTR_SHOWN != 0 { out.push(bad("has other attributes in the copy")); }
                else { to_read.push(it); }
            }
            (Kind::Link { dir: a, target: ta }, Kind::Link { dir: b, target: tb }) => {
                let want = retarget(ta, old, final_root);
                let norm = |p: &Path| p.to_string_lossy().replace('/', "\\").trim_end_matches('\\').to_lowercase();
                if a != b || norm(&want) != norm(tb) { out.push(bad("is a link that points somewhere else in the copy")); }
            }
            _ => out.push(bad("is another kind of item in the copy")),
        }
    }
    let known: HashSet<&Path> = src.items.iter().map(|i| i.rel.as_path()).collect();
    for d in &dst.items { if d.rel != Path::new(MARKER) && !known.contains(d.rel.as_path()) { out.push(Diff::Extra(d.rel.clone())); } }
    // the content, several files at a time
    let mut tally = Tally::new("verify", ctl.say, to_read.len() as u64, 0);
    tally.tick(true);
    let found: Mutex<Vec<Diff>> = Mutex::new(vec![]);
    let work = |it: &&Item| -> bool {
        match same_content(&old.join(&it.rel), &dst_root.join(&it.rel), it.size) {
            Ok(true) => {}
            Ok(false) => found.lock().unwrap().push(Diff::Different((*it).clone(), "has other content in the copy".to_string())),
            Err(e) => found.lock().unwrap().push(Diff::Different((*it).clone(), format!("could not be read to check it ({e})"))),
        }
        true
    };
    run_parallel(threads(&ctl.dev), &to_read, ctl.cancel, &work, |n| { tally.files = n as u64; tally.tick(false); });
    if ctl.stopped() { return Err(STOPPED.into()); }
    tally.files = to_read.len() as u64;
    tally.tick(true);
    out.extend(found.into_inner().unwrap());
    Ok(out)
}

/// Make the copy agree with the old folder again, for the items that differ (the old folder changed while it was copied).
fn mend(old: &Path, dst_root: &Path, final_root: &Path, diffs: &[Diff], ctl: &Ctl) -> Result<(), String> {
    let mut remake: Vec<&Item> = vec![];
    for d in diffs {
        match d {
            Diff::Extra(rel) => { let _ = remove_tree(&dst_root.join(rel)); }
            Diff::Missing(it) => remake.push(it),
            Diff::Different(it, _) => { let _ = remove_tree(&dst_root.join(&it.rel)); remake.push(it); }
        }
    }
    remake.sort_by_key(|i| i.rel.components().count());
    let mut tally = Tally::new("verify", ctl.say, remake.len() as u64, 0);
    make_all(old, dst_root, final_root, &remake, ctl, &mut tally)
}

// ---------- taking a folder away ----------

/// Remove one thing, a read-only file included, and a link without touching what it points to.
fn remove_one(p: &Path, is_dir: bool) -> io::Result<()> {
    let v = verbatim(p);
    if let Ok(m) = fs::symlink_metadata(&v) && m.file_attributes() & ATTR_READONLY != 0 {
        let rest = m.file_attributes() & ATTR_KEEP & !ATTR_READONLY;
        let _ = set_attributes(&v, if rest == 0 { 0x80 } else { rest });
    }
    retry(|| if is_dir { fs::remove_dir(&v) } else { fs::remove_file(&v) })
}

fn remove_rec(dir: &Path, root: &Path, failed: &mut Vec<String>) {
    let rd = match fs::read_dir(verbatim(dir)) {
        Ok(r) => r,
        Err(e) => { failed.push(explain(dir.strip_prefix(root).unwrap_or(dir), &e, "read the folder")); return; }
    };
    for e in rd.filter_map(Result::ok) {
        let p = e.path();
        let shown = plain(&p);
        let rel = shown.strip_prefix(root).unwrap_or(&shown).to_path_buf();
        let Ok(meta) = e.metadata() else { continue };
        let ft = meta.file_type();
        let result = if ft.is_symlink() {
            remove_one(&p, meta.file_attributes() & ATTR_DIRECTORY != 0) // the link itself, never what it points to
        } else if ft.is_dir() {
            let n = failed.len();
            remove_rec(&p, root, failed);
            // a folder with something inside that could not go stays too, and that is already told: it is not told twice
            if failed.len() > n { Ok(()) } else { remove_one(&p, true) }
        } else {
            remove_one(&p, false)
        };
        if let Err(e) = result { failed.push(explain(&rel, &e, "erase")); }
    }
}

/// Erase a folder and everything in it (nothing goes to the Recycle Bin). Links are removed, never followed; read-only files go too. It carries on after a failure and returns what
/// could not be erased, each as a sentence: an empty list means the folder is gone.
pub fn remove_tree(root: &Path) -> Vec<String> {
    let mut failed = vec![];
    match fs::symlink_metadata(verbatim(root)) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return failed,
        Err(e) => return vec![explain(Path::new(""), &e, "erase")],
        Ok(m) if m.file_type().is_symlink() => { if let Err(e) = remove_one(root, m.file_attributes() & ATTR_DIRECTORY != 0) { failed.push(explain(Path::new(""), &e, "erase")); } return failed; }
        Ok(m) if !m.is_dir() => { if let Err(e) = remove_one(root, false) { failed.push(explain(Path::new(""), &e, "erase")); } return failed; }
        Ok(_) => {}
    }
    remove_rec(root, root, &mut failed);
    if failed.is_empty() && let Err(e) = remove_one(root, true) { failed.push(explain(Path::new(""), &e, "erase")); }
    failed
}

// ---------- the whole copy ----------

/// What the owner is told before a move to another drive, and what the move checks again when it starts.
#[derive(Serialize, Clone, Debug, Default)]
pub struct Plan {
    pub files: u64,
    pub folders: u64,
    pub links: u64,
    pub bytes: u64,
    /// the room the copy needs on the other drive (whole pieces, and a margin)
    pub need: u64,
    pub free: u64,
    pub drive: String,
    pub online_only: u64,
}

fn temp_of(dest: &Path) -> PathBuf {
    let mut n = dest.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    n.push(".kona-moving");
    dest.with_file_name(n)
}

/// Count the old folder and check the other drive has room. Nothing is written. `parent` is the folder the project goes into.
pub fn prepare(old: &Path, dest: &Path, dev: &Dev, cancel: &AtomicBool) -> Result<(Plan, Scan), String> {
    let parent = dest.parent().ok_or("That folder does not exist.")?;
    let sc = scan(old, cancel)?;
    let drive = drive_name(parent);
    let free = match dev.free { Some(f) => f, None => free_bytes(parent).map_err(|e| format!("Kona could not ask {drive} how much room it has: {e}."))? };
    let need = sc.on_disk + (sc.on_disk / 50).max(64 * 1024 * 1024);
    if free < need {
        return Err(format!("There is not enough room on {drive}. The copy needs about {} and only {} is free. Free up some space or pick another drive. Nothing was changed.", human(need), human(free)));
    }
    let temp = temp_of(dest);
    if temp.exists() && !temp.join(MARKER).is_file() {
        return Err(format!("There is already something called {} in that folder, and Kona needs that name while it copies. Rename or remove it, or pick another folder. Nothing was changed.", temp.file_name().unwrap_or_default().to_string_lossy()));
    }
    let plan = Plan { files: sc.files, folders: sc.folders, links: sc.links, bytes: sc.bytes, need, free, drive, online_only: sc.online_only };
    Ok((plan, sc))
}

/// Copy the old folder to `dest` (which must not exist), look at the copy, and put it in place. On any failure the temporary folder is removed and the old folder is as it was.
pub fn copy_to(old: &Path, dest: &Path, sc: &Scan, ctl: &Ctl) -> Result<(), String> {
    let temp = temp_of(dest);
    // a leftover of an earlier move that was cut short (it carries Kona's marker): it is Kona's own, so it goes
    if temp.join(MARKER).is_file() {
        let left = remove_tree(&temp);
        if !left.is_empty() { return Err(format!("A leftover of an earlier move is in the way ({}). Nothing was changed.", left[0])); }
    }
    let go = || -> Result<(), String> {
        fs::create_dir(verbatim(&temp)).map_err(|e| format!("Kona cannot write in {}: {}.", dest.parent().map(|p| p.display().to_string()).unwrap_or_default(), why_of(&e)))?;
        fs::write(verbatim(&temp.join(MARKER)), "Kona is copying a project into this folder. If Kona is not running, it is safe to delete it.\n").map_err(|e| explain(Path::new(MARKER), &e, "write"))?;
        (ctl.say)("copy", "start");
        let all: Vec<&Item> = sc.items.iter().collect();
        let mut tally = Tally::new("copy", ctl.say, sc.files, sc.bytes);
        tally.tick(true);
        make_all(old, &temp, dest, &all, ctl, &mut tally)?;
        tally.tick(true);
        (ctl.say)("copy", "done");
        (ctl.say)("verify", "start");
        let mut diffs = compare(old, &temp, dest, ctl)?;
        if !diffs.is_empty() {
            // the old folder changed while it was copied (a program wrote to it): mend what differs, once, and look again
            mend(old, &temp, dest, &diffs, ctl)?;
            diffs = compare(old, &temp, dest, ctl)?;
        }
        if !diffs.is_empty() {
            let shown: Vec<String> = diffs.iter().take(4).map(Diff::describe).collect();
            return Err(format!("The copy does not match the old folder: {}{}. Close the programs that write in the old folder and try again. The old folder was not touched.", shown.join("; "), if diffs.len() > 4 { format!(" (and {} more)", diffs.len() - 4) } else { String::new() }));
        }
        (ctl.say)("verify", "done");
        if ctl.stopped() { return Err(STOPPED.into()); }
        (ctl.say)("switch", "start");
        fs::remove_file(verbatim(&temp.join(MARKER))).map_err(|e| explain(Path::new(MARKER), &e, "remove"))?;
        retry(|| fs::rename(verbatim(&temp), verbatim(dest))).map_err(|e| format!("Kona could not put the copy in its place ({e}). The old folder was not touched."))?;
        // the folder's own times are the old ones too
        (ctl.say)("switch", "done");
        Ok(())
    };
    match go() {
        Ok(()) => Ok(()),
        Err(e) => {
            let left = remove_tree(&temp);
            Err(if left.is_empty() { e } else { format!("{e} A partial copy is left at {}; it is safe to delete it.", temp.display()) })
        }
    }
}

/// The old folders Kona left behind after a move to another drive, by project: only these can be erased by `erase_old` (the window never says which path to erase).
static LEFT: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

pub fn remember_old(id: &str, old: &str) {
    let mut l = LEFT.lock().unwrap();
    l.retain(|(i, _)| i != id);
    l.push((id.to_string(), old.to_string()));
}

pub fn old_of(id: &str) -> Option<String> { LEFT.lock().unwrap().iter().find(|(i, _)| i == id).map(|(_, o)| o.clone()) }

pub fn forget_old(id: &str) { LEFT.lock().unwrap().retain(|(i, _)| i != id); }

/// For the tests: a new folder on another drive than the temp folder's, if this PC has a fixed drive that can be written to.
#[cfg(test)]
pub(crate) fn other_drive_dir(name: &str) -> Option<PathBuf> {
    let here = drive_name(&std::env::temp_dir());
    for letter in 'C'..='Z' {
        let root = PathBuf::from(format!("{letter}:\\"));
        let fixed = unsafe { windows_sys::Win32::Storage::FileSystem::GetDriveTypeW(wide(&root).as_ptr()) } == 3;
        if !fixed || drive_name(&root) == here || !root.is_dir() { continue; }
        let d = root.join(format!("kona-crossmove-{name}-{}", std::process::id()));
        let _ = remove_tree(&d);
        if fs::create_dir_all(&d).is_ok() { return Some(d); }
    }
    None
}

#[cfg(test)]
pub(crate) fn make_junction_for_tests(link: &Path, target: &Path) -> io::Result<()> { make_junction(link, target) }

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("kona-crossmove-{name}-{}", std::process::id()));
        let _ = remove_tree(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn far(name: &str) -> Option<PathBuf> { other_drive_dir(name) }

    fn put(base: &Path, rel: &str, text: &str) { let f = base.join(rel); fs::create_dir_all(f.parent().unwrap()).unwrap(); fs::write(f, text).unwrap(); }
    fn quiet() -> impl Fn(&str, &str) { |_: &str, _: &str| {} }
    fn ctl<'a>(cancel: &'a AtomicBool, say: &'a dyn Fn(&str, &str)) -> Ctl<'a> { Ctl { cancel, say, dev: Dev::default() } }
    fn no() -> AtomicBool { AtomicBool::new(false) }

    /// Run a whole copy and return the result.
    fn run(old: &Path, dest: &Path, c: &Ctl) -> Result<(), String> {
        let (_, sc) = prepare(old, dest, &c.dev, c.cancel)?;
        copy_to(old, dest, &sc, c)
    }

    #[test]
    fn paths_are_made_the_long_way_that_windows_does_not_shorten() {
        assert_eq!(verbatim(Path::new(r"C:\a\.\b\..\c")), PathBuf::from(r"\\?\C:\a\c"));
        assert_eq!(verbatim(Path::new("D:/Miralis Emptor/x")), PathBuf::from(r"\\?\D:\Miralis Emptor\x"));
        assert_eq!(verbatim(Path::new(r"\\server\share\dir")), PathBuf::from(r"\\?\UNC\server\share\dir"));
        assert_eq!(verbatim(Path::new(r"\\?\C:\already")), PathBuf::from(r"\\?\C:\already"));
        assert_eq!(verbatim(Path::new(r"C:\..\..\x")), PathBuf::from(r"\\?\C:\x"), "not above the root");
        assert_eq!(plain(Path::new(r"\\?\C:\a")), PathBuf::from(r"C:\a"));
        assert_eq!(plain(Path::new(r"\??\D:\a b")), PathBuf::from(r"D:\a b"));
        assert_eq!(plain(Path::new(r"\\?\UNC\srv\share\x")), PathBuf::from(r"\\srv\share\x"));
        assert_eq!(plain(Path::new(r"E:\plain")), PathBuf::from(r"E:\plain"));
        assert_eq!(human(0), "1 KB");
        assert_eq!(human(5 * 1024 * 1024), "5 MB");
        assert_eq!(human(3 * 1024 * 1024 * 1024 / 2), "1.5 GB");
    }

    #[test]
    fn a_whole_folder_is_copied_with_what_windows_keeps_about_it() {
        let root = temp("full");
        let other = far("full");
        let target_root = other.clone().unwrap_or_else(|| root.join("elsewhere"));
        fs::create_dir_all(&target_root).unwrap();
        let old = root.join("My Project (copy) ünï 日本");
        put(&old, "src/a.txt", "a");
        put(&old, "src/deep/er/est/file with spaces.md", "spaces");
        put(&old, "emoji-😀.txt", "e");
        put(&old, "empty-file", "");
        fs::create_dir_all(old.join("empty").join("nested")).unwrap();
        put(&old, ".hidden-dir/inside.txt", "h");
        put(&old, "ro.txt", "read only");
        put(&old, "with-stream.txt", "main");
        fs::write(verbatim(&old.join("trailing-dot.")), "named like a unix file").unwrap(); // Win32 would turn the name into "trailing-dot"
        fs::write(verbatim(&old.join("trailing-space ")), "and this one").unwrap();
        // a path of over 260 characters
        let mut long = old.clone();
        for i in 0..9 { long.push(format!("a-folder-with-a-fairly-long-name-{i:02}-xxxxxxxxxxxxxxxxxxxxxxxxxx")); }
        fs::create_dir_all(verbatim(&long)).unwrap();
        fs::write(verbatim(&long.join("deep-file.txt")), "deep").unwrap();
        assert!(long.join("deep-file.txt").to_string_lossy().len() > 300);
        // big enough to be more than one piece, and with a start and an end that differ
        let big: Vec<u8> = (0..3_000_000u32).map(|i| (i % 251) as u8).collect();
        fs::write(old.join("big.bin"), &big).unwrap();
        // attributes and times
        let m = old.join("ro.txt");
        let mut perm = fs::metadata(&m).unwrap().permissions(); perm.set_readonly(true); fs::set_permissions(&m, perm).unwrap();
        set_attributes(&old.join(".hidden-dir"), 0x2 | ATTR_DIRECTORY).unwrap();
        set_attributes(&old.join("empty-file"), 0x2 | 0x20).unwrap();
        let past = SystemTime::now() - Duration::from_secs(86_400 * 400);
        fs::File::options().write(true).open(old.join("src/a.txt")).unwrap().set_times(fs::FileTimes::new().set_modified(past)).unwrap();
        // an extra data stream (what Windows adds to a downloaded file)
        let stream_ok = fs::write(old.join("with-stream.txt:Zone.Identifier"), "[ZoneTransfer]\r\nZoneId=3\r\n").is_ok();

        let dest = target_root.join(old.file_name().unwrap());
        let events = std::cell::RefCell::new(Vec::<String>::new());
        let say = |s: &str, st: &str| { let e = format!("{s}:{}", if st.starts_with("progress") { "progress" } else { st }); let mut v = events.borrow_mut(); if v.last() != Some(&e) { v.push(e); } };
        let cancel = no();
        run(&old, &dest, &ctl(&cancel, &say)).unwrap();

        assert!(dest.join("src/a.txt").is_file() && dest.join("emoji-😀.txt").is_file() && dest.join("empty/nested").is_dir(), "names, emoji and empty folders");
        assert_eq!(fs::read_to_string(dest.join("src/deep/er/est/file with spaces.md")).unwrap(), "spaces");
        assert_eq!(fs::metadata(dest.join("empty-file")).unwrap().len(), 0);
        assert_eq!(fs::read(dest.join("big.bin")).unwrap(), big, "the big file, byte for byte");
        assert!(verbatim(&dest.join("trailing-dot.")).is_file() && verbatim(&dest.join("trailing-space ")).is_file(), "names Win32 would change");
        let mut longd = dest.clone();
        for i in 0..9 { longd.push(format!("a-folder-with-a-fairly-long-name-{i:02}-xxxxxxxxxxxxxxxxxxxxxxxxxx")); }
        assert_eq!(fs::read_to_string(verbatim(&longd.join("deep-file.txt"))).unwrap(), "deep", "a path of over 300 characters");
        assert!(fs::metadata(dest.join("ro.txt")).unwrap().permissions().readonly(), "read-only stays read-only");
        assert!(fs::metadata(dest.join(".hidden-dir")).unwrap().file_attributes() & 0x2 != 0, "a hidden folder stays hidden");
        assert!(fs::metadata(dest.join("empty-file")).unwrap().file_attributes() & 0x2 != 0, "a hidden file stays hidden");
        let (a, b) = (fs::metadata(old.join("src/a.txt")).unwrap().modified().unwrap(), fs::metadata(dest.join("src/a.txt")).unwrap().modified().unwrap());
        assert!(near(Some(a), Some(b)) && b < SystemTime::now() - Duration::from_secs(86_400 * 300), "a file keeps its time");
        let (da, db) = (fs::metadata(old.join("src")).unwrap().modified().unwrap(), fs::metadata(dest.join("src")).unwrap().modified().unwrap());
        assert!(near(Some(da), Some(db)), "a folder keeps its time");
        if stream_ok { assert_eq!(fs::read_to_string(dest.join("with-stream.txt:Zone.Identifier")).unwrap(), "[ZoneTransfer]\r\nZoneId=3\r\n", "the extra data stream"); } else { println!("NOTE this drive refused a data stream"); }
        assert!(!temp_of(&dest).exists(), "no temporary folder is left");
        assert!(!dest.join(MARKER).exists(), "and the marker is not in the copy");
        assert_eq!(events.borrow().as_slice(), ["copy:start", "copy:progress", "copy:done", "verify:start", "verify:progress", "verify:done", "switch:start", "switch:done"], "{:?}", events.borrow());
        // the old folder is as it was, and the two agree
        let sc_old = scan(&old, &cancel).unwrap();
        let sc_new = scan(&dest, &cancel).unwrap();
        assert_eq!((sc_old.files, sc_old.folders), (sc_new.files, sc_new.folders));
        assert!(compare(&old, &dest, &dest, &ctl(&cancel, &quiet())).unwrap().is_empty());
        println!("copy tested between {} and {}", drive_name(&old), drive_name(&dest));
        // and then both go, read-only file and long path included
        assert_eq!(remove_tree(&dest), Vec::<String>::new());
        assert!(!dest.exists());
        assert_eq!(remove_tree(&old), Vec::<String>::new());
        assert!(!old.exists());
        let _ = remove_tree(&root);
        if let Some(o) = other { let _ = remove_tree(&o); }
    }

    #[test]
    fn links_are_made_again_as_links_and_never_followed() {
        let root = temp("links");
        let old = root.join("proj");
        let outside = root.join("outside");
        put(&outside, "keep-me.txt", "outside the project");
        put(&old, "real/inside.txt", "inside");
        fs::create_dir_all(old.join("links")).unwrap();
        make_junction(&old.join("links/to-inside"), &old.join("real")).unwrap();
        make_junction(&old.join("links/to-outside"), &outside).unwrap();
        make_junction(&old.join("links/dangling"), &root.join("nothing-here")).unwrap();
        make_junction(&old.join("links/loop"), &old).unwrap(); // a link to its own parent: following it would never end
        let symlink_ok = std::os::windows::fs::symlink_file(old.join("real/inside.txt"), old.join("links/file-link")).is_ok();
        let dest = root.join("moved").join("proj");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        let cancel = no();
        let sc = scan(&old, &cancel).unwrap();
        assert_eq!(sc.links, if symlink_ok { 5 } else { 4 }, "links are counted, and not walked: {:?}", sc.items.iter().map(|i| i.rel.clone()).collect::<Vec<_>>());
        assert_eq!(sc.files, 1, "the loop was not followed");
        run(&old, &dest, &ctl(&cancel, &quiet())).unwrap();
        for l in ["to-inside", "to-outside", "dangling", "loop"] { assert!(fs::symlink_metadata(dest.join("links").join(l)).unwrap().file_type().is_symlink(), "{l} is still a link"); }
        let t = |l: &str| plain(&fs::read_link(dest.join("links").join(l)).unwrap()).to_string_lossy().to_lowercase();
        assert_eq!(t("to-inside"), dest.join("real").to_string_lossy().to_lowercase(), "a link into the folder follows the folder");
        assert_eq!(t("to-outside"), outside.to_string_lossy().to_lowercase(), "a link out of it stays");
        assert_eq!(t("loop"), dest.to_string_lossy().to_lowercase());
        assert_eq!(fs::read_to_string(dest.join("links/to-inside/inside.txt")).unwrap(), "inside", "and it works");
        assert_eq!(fs::read_to_string(dest.join("links/to-outside/keep-me.txt")).unwrap(), "outside the project");
        if symlink_ok { assert!(fs::symlink_metadata(dest.join("links/file-link")).unwrap().file_type().is_symlink()); } else { println!("NOTE this PC does not allow symbolic links without a privilege: the file link was not tried"); }
        // erasing the copy removes the links and leaves what they point to
        assert_eq!(remove_tree(&dest), Vec::<String>::new());
        assert!(!dest.exists());
        assert_eq!(fs::read_to_string(outside.join("keep-me.txt")).unwrap(), "outside the project", "the folder a link pointed at is untouched");
        assert_eq!(fs::read_to_string(old.join("real/inside.txt")).unwrap(), "inside");
        assert_eq!(remove_tree(&old), Vec::<String>::new());
        assert_eq!(fs::read_to_string(outside.join("keep-me.txt")).unwrap(), "outside the project", "and erasing the old folder did not follow its links either");
        let _ = remove_tree(&root);
    }

    #[test]
    fn a_file_link_needs_a_privilege_some_pcs_do_not_give_and_the_move_says_so() {
        let root = temp("linkfail");
        let old = root.join("proj");
        put(&old, "a.txt", "a");
        let made = std::os::windows::fs::symlink_file(old.join("a.txt"), old.join("link")).is_ok();
        let dest = root.join("out").join("proj");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        let r = run(&old, &dest, &ctl(&no(), &quiet()));
        if made { assert!(r.is_ok(), "{r:?}"); } else { println!("NOTE this PC gives no privilege for file links: the sentence is checked on its own"); }
        assert!(explain(Path::new("link"), &io::Error::from_raw_os_error(1314), "make the link").contains("Developer Mode"));
        let _ = remove_tree(&root);
    }

    #[test]
    fn a_failure_and_a_stop_leave_the_old_folder_whole_and_remove_the_partial_copy() {
        let root = temp("fail");
        let old = root.join("proj");
        for i in 0..40 { put(&old, &format!("d{}/f{i}.txt", i % 4), &format!("file {i}")); }
        let dest = root.join("out").join("proj");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        let before = scan(&old, &no()).unwrap();
        let cancel = no();
        // the disk fills up after 10 files
        let q = quiet(); let mut c = ctl(&cancel, &q);
        c.dev = Dev { fail_after: Some(10), ..Dev::default() };
        let e = run(&old, &dest, &c).err().expect("it must fail");
        assert!(e.contains("the disk is full") && e.contains(".txt"), "{e}");
        assert!(!dest.exists() && !temp_of(&dest).exists(), "nothing is left on the other drive");
        assert_eq!(scan(&old, &no()).unwrap().files, before.files, "the old folder is whole");
        // the owner presses Stop after 15 files
        let stop = no();
        let say = |s: &str, st: &str| { if s == "copy" && let Some(p) = st.strip_prefix("progress:") && p.split('/').next().and_then(|n| n.parse::<u64>().ok()).unwrap_or(0) >= 15 { stop.store(true, Ordering::SeqCst); } };
        let e = run(&old, &dest, &ctl(&stop, &say)).err().expect("it must stop");
        assert_eq!(e, STOPPED);
        assert!(!dest.exists() && !temp_of(&dest).exists(), "a stop removes the partial copy");
        assert_eq!(scan(&old, &no()).unwrap().files, before.files);
        // the owner presses Stop while the copy is being looked at
        let stop2 = no();
        let say2 = |s: &str, st: &str| { if s == "verify" && st.starts_with("progress") { stop2.store(true, Ordering::SeqCst); } };
        let e = run(&old, &dest, &ctl(&stop2, &say2)).err().expect("it must stop in the check too");
        assert_eq!(e, STOPPED);
        assert!(!dest.exists() && !temp_of(&dest).exists(), "a stop in the check removes the copy too");
        assert_eq!(scan(&old, &no()).unwrap().files, before.files);
        // not enough room is refused before anything is written
        let q = quiet(); let mut c = ctl(&cancel, &q);
        c.dev = Dev { free: Some(10 * 1024), ..Dev::default() };
        let e = run(&old, &dest, &c).err().expect("it must refuse");
        assert!(e.contains("not enough room") && e.contains("Nothing was changed"), "{e}");
        assert!(!temp_of(&dest).exists());
        // and it works after all of that
        run(&old, &dest, &ctl(&cancel, &quiet())).unwrap();
        assert_eq!(scan(&dest, &no()).unwrap().files, 40);
        let _ = remove_tree(&root);
    }

    #[test]
    fn the_room_needed_counts_whole_pieces_and_a_margin() {
        let root = temp("room");
        let old = root.join("proj");
        for i in 0..100 { put(&old, &format!("tiny-{i}.txt"), "x"); } // 100 bytes, but 100 pieces of 4 KB on the disk
        let dest = root.join("out").join("proj");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        let (plan, _) = prepare(&old, &dest, &Dev { free: Some(u64::MAX), ..Dev::default() }, &no()).unwrap();
        assert_eq!((plan.files, plan.bytes), (100, 100));
        assert!(plan.need >= 100 * 4096 + 64 * 1024 * 1024, "{}", plan.need);
        let just_short = Dev { free: Some(plan.need - 1), ..Dev::default() };
        assert!(prepare(&old, &dest, &just_short, &no()).is_err());
        assert!(prepare(&old, &dest, &Dev { free: Some(plan.need), ..Dev::default() }, &no()).is_ok());
        let real = prepare(&old, &dest, &Dev::default(), &no()).unwrap().0;
        assert!(real.free > 0 && real.drive.len() == 2, "{real:?}");
        let _ = remove_tree(&root);
    }

    #[test]
    fn a_leftover_of_an_earlier_move_is_cleaned_and_a_stranger_is_not_touched() {
        let root = temp("left");
        let old = root.join("proj");
        put(&old, "a.txt", "a");
        let out = root.join("out");
        fs::create_dir_all(&out).unwrap();
        let dest = out.join("proj");
        // Kona's own leftover (it has the marker): it goes, and the move works
        put(&temp_of(&dest), MARKER, "x");
        put(&temp_of(&dest), "half/copied.txt", "half");
        run(&old, &dest, &ctl(&no(), &quiet())).unwrap();
        assert!(dest.join("a.txt").is_file() && !temp_of(&dest).exists());
        let _ = remove_tree(&dest);
        // somebody else's folder with that name: refused, and left alone
        put(&temp_of(&dest), "theirs.txt", "not Kona's");
        let e = run(&old, &dest, &ctl(&no(), &quiet())).err().expect("refused");
        assert!(e.contains("already something called proj.kona-moving"), "{e}");
        assert_eq!(fs::read_to_string(temp_of(&dest).join("theirs.txt")).unwrap(), "not Kona's");
        assert!(!dest.exists());
        let _ = remove_tree(&root);
    }

    #[test]
    fn a_file_another_program_holds_open_stops_the_copy_with_its_name_and_changes_nothing() {
        let root = temp("locked");
        let old = root.join("proj");
        put(&old, "fine.txt", "fine");
        put(&old, "src/locked.db", "a program has this open");
        let dest = root.join("out").join("proj");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        let hold = fs::OpenOptions::new().read(true).write(true).share_mode(0).open(old.join("src/locked.db")).unwrap(); // nobody else may open it
        let e = run(&old, &dest, &ctl(&no(), &quiet())).err().expect("it must stop");
        assert!(e.contains("src/locked.db") && e.contains("another program has it open"), "{e}");
        assert!(!dest.exists() && !temp_of(&dest).exists());
        assert_eq!(fs::read_to_string(old.join("fine.txt")).unwrap(), "fine");
        drop(hold);
        run(&old, &dest, &ctl(&no(), &quiet())).unwrap();
        assert_eq!(fs::read_to_string(dest.join("src/locked.db")).unwrap(), "a program has this open", "after the program lets go, it works");
        let _ = remove_tree(&root);
    }

    #[test]
    fn a_folder_that_changes_while_it_is_copied_is_mended_once_and_checked_again() {
        let root = temp("changing");
        let old = root.join("proj");
        for i in 0..20 { put(&old, &format!("f{i}.txt"), &format!("v1 {i}")); }
        put(&old, "will-go.txt", "gone soon");
        let dest = root.join("out").join("proj");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        let changed = std::cell::Cell::new(false);
        // when the copy is done and the look at it starts, a program changes the old folder: one file grows, one is new, one is deleted
        let say = |s: &str, st: &str| {
            if s == "verify" && st == "start" && !changed.get() {
                changed.set(true);
                fs::write(old.join("f3.txt"), "v2 and longer").unwrap();
                fs::write(old.join("brand-new.txt"), "new").unwrap();
                fs::remove_file(old.join("will-go.txt")).unwrap();
            }
        };
        run(&old, &dest, &ctl(&no(), &say)).unwrap();
        assert!(changed.get());
        assert_eq!(fs::read_to_string(dest.join("f3.txt")).unwrap(), "v2 and longer", "a changed file is copied again");
        assert_eq!(fs::read_to_string(dest.join("brand-new.txt")).unwrap(), "new", "a new file is added");
        assert!(!dest.join("will-go.txt").exists(), "a deleted file is not kept");
        let _ = remove_tree(&root);
    }

    #[test]
    fn the_last_rename_and_the_erasing_wait_for_a_program_that_holds_a_file_for_a_moment() {
        let root = temp("retry");
        let a = root.join("a");
        put(&a, "inside/held.txt", "held");
        let hold = fs::OpenOptions::new().read(true).share_mode(0).open(a.join("inside/held.txt")).unwrap();
        let t = std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(900)); drop(hold); });
        let b = root.join("b");
        let started = Instant::now();
        retry(|| fs::rename(verbatim(&a), verbatim(&b))).expect("the rename works once the file is let go");
        assert!(started.elapsed() >= Duration::from_millis(500), "it waited");
        t.join().unwrap();
        assert!(b.join("inside/held.txt").is_file());
        // a file that stays held: erasing reports it, erases the rest, and works once it is let go
        let hold = fs::OpenOptions::new().read(true).share_mode(0).open(b.join("inside/held.txt")).unwrap();
        put(&b, "other/free.txt", "free");
        let left = remove_tree(&b);
        assert!(!left.is_empty() && left.iter().any(|l| l.contains("held.txt")), "{left:?}");
        assert!(!b.join("other").exists(), "the rest was erased");
        drop(hold);
        assert_eq!(remove_tree(&b), Vec::<String>::new());
        assert!(!b.exists());
        let _ = remove_tree(&root);
    }

    #[test]
    fn a_program_that_works_inside_the_old_folder_keeps_that_folder_and_everything_else_goes() {
        let root = temp("cwd");
        let d = root.join("old");
        put(&d, "src/a.txt", "a");
        put(&d, "terminal-here/deep/b.txt", "b");
        let mut child = Command::new("cmd").args(["/c", "ping -n 30 127.0.0.1 >nul"]).current_dir(d.join("terminal-here").join("deep")).stdout(std::process::Stdio::null()).spawn().unwrap();
        std::thread::sleep(Duration::from_millis(500));
        let left = remove_tree(&d);
        assert!(!left.is_empty(), "the folder a terminal stands in cannot go");
        assert!(left.iter().all(|l| !l.contains("//?/") && !l.contains(r"\\?\")), "no raw paths in the words: {left:?}");
        assert!(left.iter().any(|l| l.contains("terminal-here/deep")), "{left:?}");
        assert!(!d.join("src").exists(), "what nothing uses is erased");
        let _ = Command::new("taskkill").args(["/T", "/F", "/PID", &child.id().to_string()]).output(); // the program and the one it started
        let _ = child.wait();
        std::thread::sleep(Duration::from_millis(400));
        assert_eq!(remove_tree(&d), Vec::<String>::new());
        assert!(!d.exists());
        let _ = remove_tree(&root);
    }

    #[test]
    fn files_kept_online_only_are_counted_so_the_owner_is_told_before_they_are_downloaded() {
        let root = temp("online");
        let old = root.join("proj");
        put(&old, "local.txt", "here");
        put(&old, "cloud.txt", "in the cloud");
        set_attributes(&old.join("cloud.txt"), 0x1000).unwrap(); // offline, as OneDrive marks a file it keeps online only
        let dest = root.join("out").join("proj");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        let (plan, _) = prepare(&old, &dest, &Dev { free: Some(u64::MAX), ..Dev::default() }, &no()).unwrap();
        assert_eq!((plan.files, plan.online_only), (2, 1));
        let _ = remove_tree(&root);
    }

    #[test]
    fn erasing_reaches_read_only_files_and_stops_at_a_missing_folder() {
        let root = temp("erase");
        let d = root.join("git-like");
        put(&d, ".git/objects/pack/pack-1.pack", "read only like git's");
        let f = d.join(".git/objects/pack/pack-1.pack");
        let mut p = fs::metadata(&f).unwrap().permissions(); p.set_readonly(true); fs::set_permissions(&f, p).unwrap();
        set_attributes(&d.join(".git"), 0x2 | 0x1 | ATTR_DIRECTORY).unwrap(); // hidden, and read-only like Windows may leave it
        assert_eq!(remove_tree(&d), Vec::<String>::new());
        assert!(!d.exists());
        assert_eq!(remove_tree(&d), Vec::<String>::new(), "a folder that is not there is not an error");
        let file = root.join("single.txt");
        fs::write(&file, "x").unwrap();
        assert_eq!(remove_tree(&file), Vec::<String>::new());
        let _ = remove_tree(&root);
    }

    #[test]
    fn volumes_are_told_apart_by_what_they_are_and_not_by_their_letter() {
        let root = temp("vol");
        assert!(same_volume(&root, &root.join("..")));
        if let Some(o) = far("vol") {
            assert!(!same_volume(&root, &o), "C: and D:");
            // a folder on this drive that is a junction into the other drive IS on the other drive
            let junction = root.join("into-other");
            make_junction(&junction, &o).unwrap();
            assert!(!same_volume(&root, &junction), "a junction to another drive");
            assert!(same_volume(&junction, &o));
            assert_eq!(drive_name(&junction), drive_name(&o), "and it says so by name");
            // the other way: a letter made with subst is the same volume
            if let Some(letter) = ('P'..='Z').rev().find(|l| !Path::new(&format!("{l}:\\")).exists()) {
                let drive = format!("{letter}:");
                if Command::new("subst").args([&drive, &root.to_string_lossy().to_string()]).status().map(|s| s.success()).unwrap_or(false) {
                    assert!(same_volume(&root, Path::new(&format!("{drive}\\"))), "a subst letter is the same volume");
                    let _ = Command::new("subst").args([&drive, "/D"]).status();
                }
            }
            let _ = remove_tree(&o);
        } else { println!("NOTE only one drive on this PC"); }
        let _ = remove_tree(&root);
    }

    #[test]
    fn a_drive_that_will_not_let_kona_write_stops_the_move_before_the_old_folder_is_touched() {
        let root = temp("denied");
        let old = root.join("proj");
        put(&old, "a.txt", "a");
        let out = root.join("locked-out");
        fs::create_dir_all(&out).unwrap();
        // deny "create folders and files" in the target for everybody
        let deny = Command::new("icacls").arg(&out).args(["/deny", "*S-1-1-0:(WD,AD)"]).output().map(|o| o.status.success()).unwrap_or(false);
        if !deny { println!("NOTE could not change the permissions of a test folder; this case was not run"); let _ = remove_tree(&root); return; }
        let e = run(&old, &out.join("proj"), &ctl(&no(), &quiet()));
        let _ = Command::new("icacls").arg(&out).args(["/remove:d", "*S-1-1-0"]).output();
        let e = e.err().expect("it must stop");
        assert!(e.contains("access denied") || e.contains("Windows did not allow"), "{e}");
        assert_eq!(fs::read_to_string(old.join("a.txt")).unwrap(), "a");
        assert!(!out.join("proj").exists() && !temp_of(&out.join("proj")).exists());
        let _ = remove_tree(&root);
    }

    /// A measurement on a real folder, run by hand: KONA_BENCH_SRC is the folder, KONA_BENCH_DST the folder to copy it into (it is erased again). `cargo test bench_real_folder -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn bench_real_folder() {
        let (Ok(src), Ok(dst)) = (std::env::var("KONA_BENCH_SRC"), std::env::var("KONA_BENCH_DST")) else { return };
        let old = PathBuf::from(src);
        let dest = PathBuf::from(dst).join(format!("{}-bench", old.file_name().unwrap().to_string_lossy()));
        let started = Instant::now();
        let (plan, sc) = prepare(&old, &dest, &Dev::default(), &no()).unwrap();
        println!("BENCH counted {} files, {} folders, {} links, {} in {:.1?}; the copy needs {}", plan.files, plan.folders, plan.links, human(plan.bytes), started.elapsed(), human(plan.need));
        let kinds = sc.items.iter().fold((0, 0, 0), |a, i| match &i.kind { Kind::Link { dir: true, .. } => (a.0 + 1, a.1, a.2), Kind::Link { .. } => (a.0, a.1 + 1, a.2), _ => (a.0, a.1, a.2 + (i.rel.to_string_lossy().len() > 250) as u32) });
        println!("BENCH folder links {}, file links {}, paths over 250 characters {}, online only {}", kinds.0, kinds.1, kinds.2, plan.online_only);
        for i in sc.items.iter().filter(|i| matches!(i.kind, Kind::Link { .. })).take(10) { println!("BENCH link {} -> {:?}", i.rel.display(), i.kind); }
        if std::env::var("KONA_BENCH_SCAN_ONLY").is_ok() { return; }
        let marks = std::cell::RefCell::new(Vec::<(String, Instant)>::new());
        let say = |s: &str, st: &str| { if !st.starts_with("progress") { marks.borrow_mut().push((format!("{s}:{st}"), Instant::now())); } };
        let t = Instant::now();
        let r = copy_to(&old, &dest, &sc, &ctl(&no(), &say));
        println!("BENCH whole copy {:.1?}: {:?}", t.elapsed(), r.as_ref().err());
        let m = marks.borrow();
        for w in m.windows(2) { println!("BENCH   {} took {:.1?}", w[0].0, w[1].1 - w[0].1); }
        let t = Instant::now();
        let left = remove_tree(&dest);
        println!("BENCH erased in {:.1?}, {} left", t.elapsed(), left.len());
        r.unwrap();
    }

    #[test]
    fn thousands_of_files_are_copied_several_at_a_time_and_a_locked_one_among_them_stops_the_rest() {
        let root = temp("many");
        let old = root.join("proj");
        for i in 0..3000 { put(&old, &format!("d{}/e{}/f{i}.txt", i % 30, i % 7), &format!("content {i}")); }
        let dest = root.join("out").join("proj");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        let counts = std::cell::RefCell::new(Vec::<u64>::new());
        let say = |s: &str, st: &str| { if s == "copy" && let Some(p) = st.strip_prefix("progress:") { counts.borrow_mut().push(p.split('/').next().unwrap().parse().unwrap()); } };
        run(&old, &dest, &ctl(&no(), &say)).unwrap();
        assert_eq!(scan(&dest, &no()).unwrap().files, 3000);
        assert_eq!(fs::read_to_string(dest.join("d0/e2/f1500.txt")).unwrap(), "content 1500");
        assert!(compare(&old, &dest, &dest, &ctl(&no(), &quiet())).unwrap().is_empty());
        let c = counts.borrow();
        assert!(c.windows(2).all(|w| w[0] <= w[1]) && *c.last().unwrap() == 3000, "the count only goes up, to the end: {:?}", &c[c.len().saturating_sub(5)..]);
        assert!(threads(&Dev::default()) >= 4, "several at once");
        assert_eq!(threads(&Dev { slow_ms: 5, ..Dev::default() }), 1, "a test that slows the copy gets exact counts");
        assert_eq!(remove_tree(&dest), Vec::<String>::new());
        // a file somewhere in the middle is held open: the copy stops, names it, and leaves nothing
        let hold = fs::OpenOptions::new().read(true).write(true).share_mode(0).open(old.join("d0/e2/f1500.txt")).unwrap();
        let e = run(&old, &dest, &ctl(&no(), &quiet())).err().expect("it must stop");
        assert!(e.contains("d0/e2/f1500.txt") && e.contains("another program has it open"), "{e}");
        assert!(!dest.exists() && !temp_of(&dest).exists());
        drop(hold);
        let _ = remove_tree(&root);
    }

    #[test]
    fn plain_words_for_what_windows_says() {
        let say = |code: i32| explain(Path::new("src\\big file.bin"), &io::Error::from_raw_os_error(code), "copy");
        assert_eq!(say(5), "Could not copy src/big file.bin: Windows did not allow it (access denied).");
        assert!(say(32).contains("another program has it open"));
        assert!(say(112).contains("the disk is full"));
        assert!(say(223).contains("FAT32"));
        assert!(say(206).contains("too long"));
        assert!(say(123).contains("does not accept this name"));
        assert!(say(21).contains("plugged in"));
        assert!(say(1920).contains("online only"));
        assert!(explain(Path::new(""), &io::Error::from_raw_os_error(5), "erase").contains("the folder"));
    }
}
