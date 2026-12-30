//! Deleted things wait 30 days in `.umbra/trash/<id>/`: the thing itself in `content`, and `origin.json` beside it.

use crate::{files::{self, APP_FOLDER}, marks::{Marks, Organization}};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, path::{Path, PathBuf}, time::{Duration, SystemTime, UNIX_EPOCH}};

const KEPT_FOR: Duration = Duration::from_secs(30 * 24 * 60 * 60);

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Trashed {
    #[serde(default)]
    pub id: String,
    pub place: String,
    pub folder: bool,
    /// Milliseconds since 1970.
    pub deleted: u64,
    pub marks: BTreeMap<String, Marks>,
    /// The version from before an edit. The file itself was never deleted.
    #[serde(default)]
    pub older: bool,
}

fn home(root: &Path) -> PathBuf {
    root.join(APP_FOLDER).join("trash")
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_millis() as u64)
}

fn slot(root: &Path, id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || !id.chars().all(|letter| letter.is_ascii_digit() || letter == '-') {
        return Err("That is not in the trash.".into());
    }
    Ok(home(root).join(id))
}

/// Returns the id it has in the trash.
pub fn put(root: &Path, known: &mut Organization, place: &str, older: bool) -> Result<String, String> {
    let path = files::locate(root, place)?;
    let deleted = now();
    let id = (0..).map(|count| format!("{deleted}-{count}")).find(|id| !home(root).join(id).exists()).unwrap_or_default();
    let marks = known.files.iter().filter(|(path, _)| files::moved(path, place, place).is_some());
    let origin = Trashed {
        id: id.clone(),
        place: place.into(),
        folder: path.is_dir(),
        deleted,
        marks: marks.map(|(path, marks)| (path.clone(), marks.clone())).collect(),
        older,
    };
    store(root, &path, &origin)?;
    known.take(place);
    Ok(id)
}

/// Moves something into the trash under the id it says.
pub fn store(root: &Path, path: &Path, item: &Trashed) -> Result<(), String> {
    let slot = slot(root, &item.id)?;
    let content = slot.join("content");
    let name = files::name(&item.place);
    fs::create_dir_all(&content).map_err(files::message)?;
    // The note is written first, so what is in the trash always knows where it goes back to.
    let text = serde_json::to_string_pretty(item).map_err(files::message)?;
    let done = files::write_whole(&slot.join("origin.json"), &text).and_then(|()| fs::rename(path, content.join(name)));
    if let Err(error) = done {
        let _ = fs::remove_file(slot.join("origin.json"));
        let _ = fs::remove_dir(&content);
        let _ = fs::remove_dir(&slot);
        return Err(format!("\"{}\" could not be deleted: {error}", name));
    }
    Ok(())
}

pub fn list(root: &Path) -> Vec<Trashed> {
    let mut items: Vec<Trashed> = fs::read_dir(home(root))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|item| {
            let text = fs::read_to_string(item.path().join("origin.json")).ok()?;
            let origin: Trashed = serde_json::from_str(&text).ok()?;
            // What was put back is gone from here, also when its note could not be cleared away.
            item.path().join("content").join(files::name(&origin.place)).exists().then_some(())?;
            Some(Trashed { id: item.file_name().into_string().ok()?, ..origin })
        })
        .collect();
    items.sort_by(|a, b| b.deleted.cmp(&a.deleted).then_with(|| b.id.cmp(&a.id)));
    items
}

pub fn find(root: &Path, id: &str) -> Result<Trashed, String> {
    list(root).into_iter().find(|item| item.id == id).ok_or("That is not in the trash any more.".into())
}

pub fn content(root: &Path, item: &Trashed) -> Result<PathBuf, String> {
    Ok(slot(root, &item.id)?.join("content").join(files::name(&item.place)))
}

/// Puts a thing back where it was, making its folder again if that is gone. Returns its place now, and what the trash knew.
pub fn take_back(root: &Path, known: &mut Organization, id: &str) -> Result<(String, Trashed), String> {
    let item = find(root, id)?;
    let folder = files::parent(&item.place);
    let target = files::make_folders(root, folder)?;
    let old_name = files::name(&item.place);
    let name = files::free_name(&target, old_name, item.folder);
    fs::rename(content(root, &item)?, target.join(&name)).map_err(files::message)?;
    let place = files::join(folder, &name);
    for (old, mut marks) in item.marks.clone() {
        // A tag deleted in the meantime stays deleted.
        marks.tags.retain(|tag| known.tags.contains_key(tag));
        if !marks.is_empty() {
            known.files.insert(files::moved(&old, &item.place, &place).unwrap_or(old), marks);
        }
    }
    let _ = fs::remove_dir_all(slot(root, id)?);
    Ok((place, item))
}

pub fn delete_forever(root: &Path, id: &str) -> Result<(), String> {
    fs::remove_dir_all(slot(root, id)?).map_err(|error| format!("It could not be deleted: {error}"))
}

pub fn clear_old(root: &Path) {
    let limit = now().saturating_sub(KEPT_FOR.as_millis() as u64);
    for item in list(root).into_iter().filter(|item| item.deleted < limit) {
        let _ = delete_forever(root, &item.id);
    }
}
