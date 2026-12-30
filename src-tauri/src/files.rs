//! Reading and changing files on disk. Places inside the library are written with `/` and without a leading one;
//! the library itself is the empty place.

use serde::Serialize;
use std::{
    collections::HashSet,
    fs,
    io::{self, Read, Seek, SeekFrom},
    path::{Component, Path, PathBuf},
    time::UNIX_EPOCH,
};

/// The hidden folder in the library that holds tags and the trash.
pub const APP_FOLDER: &str = ".umbra";

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Entry {
    pub path: String,
    pub folder: bool,
    pub size: u64,
    /// Milliseconds since 1970.
    pub modified: u64,
}

pub fn parent(place: &str) -> &str {
    place.rsplit_once('/').map_or("", |(parent, _)| parent)
}

pub fn name(place: &str) -> &str {
    place.rsplit_once('/').map_or(place, |(_, name)| name)
}

pub fn join(folder: &str, name: &str) -> String {
    if folder.is_empty() { name.to_string() } else { format!("{folder}/{name}") }
}

/// The place of `place` once `from` has become `to`, when it is `from` or inside it.
pub fn moved(place: &str, from: &str, to: &str) -> Option<String> {
    let rest = place.strip_prefix(from)?;
    (rest.is_empty() || rest.starts_with('/')).then(|| format!("{to}{rest}"))
}

/// Everything in the library, folders before what they hold. Hidden files and links are left out.
pub fn list(root: &Path) -> io::Result<Vec<Entry>> {
    let mut entries = Vec::new();
    let mut waiting = vec![String::new()];
    while let Some(folder) = waiting.pop() {
        let read = match fs::read_dir(root.join(&folder)) {
            Ok(read) => read,
            Err(error) if folder.is_empty() => return Err(error),
            Err(_) => continue,
        };
        for item in read.flatten() {
            let Ok(name) = item.file_name().into_string() else { continue };
            let Ok(details) = item.metadata() else { continue };
            if is_hidden(&name) || details.is_symlink() {
                continue;
            }
            let path = join(&folder, &name);
            if details.is_dir() {
                waiting.push(path.clone());
            }
            entries.push(Entry {
                path,
                folder: details.is_dir(),
                size: if details.is_dir() { 0 } else { details.len() },
                modified: modified(&details),
            });
        }
    }
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(entries)
}

fn is_hidden(name: &str) -> bool {
    name.starts_with('.') || ["desktop.ini", "thumbs.db"].contains(&name.to_lowercase().as_str())
}

/// Turns a place into a path on disk, refusing anything outside the library or in Umbra's own folder.
pub fn locate(root: &Path, place: &str) -> Result<PathBuf, String> {
    let relative = Path::new(place);
    let plain = relative.components().all(|part| matches!(part, Component::Normal(_)));
    if !plain || place.contains('\\') || place.split('/').any(|part| part.eq_ignore_ascii_case(APP_FOLDER)) {
        return Err("That is not a place in the library.".into());
    }
    let path = root.join(relative);
    let real = path.canonicalize().map_err(|_| format!("\"{}\" is no longer there.", name(place)))?;
    let home = root.canonicalize().map_err(message)?;
    if !real.starts_with(home) {
        return Err("That is not a place in the library.".into());
    }
    Ok(path)
}

pub fn locate_folder(root: &Path, place: &str) -> Result<PathBuf, String> {
    let path = locate(root, place)?;
    if path.is_dir() { Ok(path) } else { Err("That is not a folder.".into()) }
}

/// Whether two paths lead to the same thing, as names in other capitals do on Windows.
pub fn is_same(one: &Path, other: &Path) -> bool {
    matches!((one.canonicalize(), other.canonicalize()), (Ok(one), Ok(other)) if one == other)
}

/// Whether two files hold the same bytes.
pub fn is_copy(one: &Path, other: &Path) -> bool {
    let size = |path: &Path| fs::metadata(path).map(|details| details.len());
    matches!((size(one), size(other)), (Ok(one), Ok(other)) if one == other)
        && matches!((fs::read(one), fs::read(other)), (Ok(one), Ok(other)) if one == other)
}

/// The folder at a place, made again when it is gone.
pub fn make_folders(root: &Path, place: &str) -> Result<PathBuf, String> {
    let mut path = root.to_path_buf();
    for part in place.split('/').filter(|part| !part.is_empty()) {
        path.push(check_name(part)?);
        if !path.exists() {
            fs::create_dir(&path).map_err(message)?;
        }
    }
    locate_folder(root, place)
}

/// Names that work on both Windows and Linux, so a library can be copied between them.
pub fn check_name(name: &str) -> Result<&str, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Type a name.".into());
    }
    if name.chars().any(|letter| letter.is_control() || "\\/:*?\"<>|".contains(letter)) {
        return Err("A name can't contain \\ / : * ? \" < > |".into());
    }
    if is_hidden(name) || name.ends_with('.') {
        return Err("A name can't start or end with a dot.".into());
    }
    let stem = name.split('.').next().unwrap_or_default().trim_end().to_uppercase();
    let numbered = stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && !stem.ends_with('0') && stem.ends_with(|c: char| c.is_ascii_digit());
    if ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str()) || numbered {
        return Err("Windows keeps that name for itself. Choose another.".into());
    }
    Ok(name)
}

/// "Plan.pdf" becomes "Plan 2.pdf" when the folder already has one.
pub fn free_name(folder: &Path, wanted: &str, is_folder: bool) -> String {
    // Names that differ only in capitals are one name on Windows.
    let taken: HashSet<String> = fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .map(|item| item.file_name().to_string_lossy().to_lowercase())
        .collect();
    let (stem, ending) = match wanted.rfind('.') {
        Some(dot) if dot > 0 && !is_folder => wanted.split_at(dot),
        _ => (wanted, ""),
    };
    let mut name = wanted.to_string();
    let mut count = 2;
    while taken.contains(&name.to_lowercase()) {
        name = format!("{stem} {count}{ending}");
        count += 1;
    }
    name
}

/// Copies a file or a whole folder into the library. Returns its new name.
pub fn copy_in(source: &Path, folder: &Path) -> Result<String, String> {
    let shown = source.display();
    let details = fs::metadata(source).map_err(|_| format!("{shown} could not be read."))?;
    let wanted = source.file_name().ok_or("That can't be added.")?.to_string_lossy().into_owned();
    if details.is_dir() {
        let real = source.canonicalize().map_err(message)?;
        if folder.canonicalize().map_err(message)?.starts_with(&real) {
            return Err("A folder can't be added to itself.".into());
        }
    }
    let name = free_name(folder, &wanted, details.is_dir());
    let target = folder.join(&name);
    let copied = if details.is_dir() { copy_folder(source, &target) } else { copy_file(source, &target) };
    copied.map_err(|error| {
        // Only what this copy made is taken away again: the name was free.
        let _ = if details.is_dir() { fs::remove_dir_all(&target) } else { fs::remove_file(&target) };
        format!("\"{wanted}\" could not be added: {error}")
    })?;
    Ok(name)
}

fn copy_file(source: &Path, target: &Path) -> io::Result<()> {
    let modified = fs::metadata(source)?.modified();
    fs::copy(source, target)?;
    // The date is a help for sorting, not worth failing for.
    if let (Ok(time), Ok(file)) = (modified, fs::File::options().write(true).open(target)) {
        let _ = file.set_modified(time);
    }
    Ok(())
}

fn copy_folder(source: &Path, target: &Path) -> io::Result<()> {
    fs::create_dir(target)?;
    for item in fs::read_dir(source)? {
        let item = item?;
        let kind = item.file_type()?;
        let inner = target.join(item.file_name());
        if kind.is_dir() {
            copy_folder(&item.path(), &inner)?;
        } else if kind.is_file() {
            copy_file(&item.path(), &inner)?;
        }
    }
    Ok(())
}

/// Recognises a file that was moved or renamed outside the app: its size and its first and last 64 KB (FNV-1a).
pub fn fingerprint(path: &Path) -> io::Result<String> {
    const PIECE: u64 = 64 * 1024;
    let mut file = fs::File::open(path)?;
    let size = file.metadata()?.len();
    let mut bytes = Vec::new();
    file.by_ref().take(PIECE).read_to_end(&mut bytes)?;
    if size > PIECE {
        file.seek(SeekFrom::Start(size.saturating_sub(PIECE).max(PIECE)))?;
        file.take(PIECE).read_to_end(&mut bytes)?;
    }
    let hash = bytes.iter().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| (hash ^ u64::from(*byte)).wrapping_mul(0x0100_0000_01b3));
    Ok(format!("{size:x}-{hash:016x}"))
}

/// Replaces a file in one step, so a crash can't leave half of it.
pub fn write_whole(path: &Path, text: &str) -> io::Result<()> {
    let draft = path.with_extension("new");
    write_safely(&draft, text.as_bytes())?;
    fs::rename(draft, path)
}

/// Writes a file and waits until it is really on the disk.
pub fn write_safely(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut file = fs::File::create(path)?;
    io::Write::write_all(&mut file, bytes)?;
    file.sync_all()
}

/// Milliseconds since 1970.
pub fn modified(details: &fs::Metadata) -> u64 {
    details.modified().ok().and_then(|time| time.duration_since(UNIX_EPOCH).ok()).map_or(0, |time| time.as_millis() as u64)
}

pub fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}
