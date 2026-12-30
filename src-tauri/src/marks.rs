//! What Umbra knows about files beyond the files themselves: tags, Important, expiry dates and the order in a folder.
//! It is one readable file in the library, so copying the library copies it too.

use crate::files::{self, APP_FOLDER, Entry};
use serde::{Deserialize, Serialize};
use std::{collections::{BTreeMap, HashSet}, fs, path::Path};

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct Marks {
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub important: bool,
    /// `2027-03-01`
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires: Option<String>,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub fingerprint: String,
}

impl Marks {
    pub fn is_empty(&self) -> bool {
        self.tags.is_empty() && !self.important && self.expires.is_none()
    }
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct Organization {
    /// Each tag with the name of its colour.
    pub tags: BTreeMap<String, String>,
    pub files: BTreeMap<String, Marks>,
    /// Names in the order they were put in, for the folders that were arranged by hand.
    pub order: BTreeMap<String, Vec<String>>,
    /// Folders whose files go into a folder for their year, or for their year and month.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub dated: BTreeMap<String, Dated>,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Dated { Year, Month }

impl Organization {
    pub fn load(root: &Path) -> Result<Self, String> {
        let path = root.join(APP_FOLDER).join("library.json");
        let text = match fs::read_to_string(&path) {
            Ok(text) => text,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Self::default()),
            Err(error) => return Err(format!("The tags could not be read: {error}")),
        };
        serde_json::from_str(&text).or_else(|_| {
            // Kept aside instead of written over, so nothing in it is lost.
            fs::rename(&path, path.with_file_name("library-damaged.json")).map_err(files::message)?;
            Ok(Self::default())
        })
    }

    pub fn save(&self, root: &Path) -> Result<(), String> {
        let text = serde_json::to_string_pretty(self).map_err(files::message)?;
        files::write_whole(&root.join(APP_FOLDER).join("library.json"), &text)
            .map_err(|error| format!("The tags could not be saved: {error}"))
    }

    /// Follows a file or folder to its new place.
    pub fn follow(&mut self, from: &str, to: &str) {
        self.files = std::mem::take(&mut self.files)
            .into_iter()
            .map(|(place, marks)| (files::moved(&place, from, to).unwrap_or(place), marks))
            .collect();
        self.order = std::mem::take(&mut self.order)
            .into_iter()
            .map(|(folder, names)| (files::moved(&folder, from, to).unwrap_or(folder), names))
            .collect();
        self.dated = std::mem::take(&mut self.dated)
            .into_iter()
            .map(|(folder, by)| (files::moved(&folder, from, to).unwrap_or(folder), by))
            .collect();
        let stayed = files::parent(from) == files::parent(to);
        if let Some(names) = self.order.get_mut(files::parent(from)) {
            if stayed {
                names.iter_mut().filter(|name| *name == files::name(from)).for_each(|name| *name = files::name(to).into());
            } else {
                names.retain(|name| name != files::name(from));
            }
        }
    }

    /// Takes out the marks of a file or of everything in a folder.
    pub fn take(&mut self, place: &str) -> BTreeMap<String, Marks> {
        let (taken, kept) = std::mem::take(&mut self.files)
            .into_iter()
            .partition(|(path, _)| files::moved(path, place, place).is_some());
        self.files = kept;
        self.dated.retain(|folder, _| files::moved(folder, place, place).is_none());
        taken
    }

    /// Gives marks back to files that were moved or renamed outside the app. Returns whether anything changed.
    pub fn find_lost(&mut self, root: &Path, entries: &[Entry]) -> bool {
        let present: HashSet<&str> = entries.iter().filter(|entry| !entry.folder).map(|entry| entry.path.as_str()).collect();
        let lost: Vec<String> = self
            .files
            .iter()
            .filter(|(place, marks)| !present.contains(place.as_str()) && !marks.fingerprint.is_empty())
            .map(|(place, _)| place.clone())
            .collect();
        let sizes: HashSet<String> =
            lost.iter().filter_map(|place| self.files[place].fingerprint.split('-').next().map(String::from)).collect();
        let mut candidates: BTreeMap<String, Vec<&str>> = BTreeMap::new();
        for entry in entries.iter().filter(|entry| !entry.folder && !self.files.contains_key(&entry.path)) {
            // Only files of the right size are read.
            if sizes.contains(&format!("{:x}", entry.size))
                && let Ok(print) = files::fingerprint(&root.join(&entry.path)) {
                    candidates.entry(print).or_default().push(&entry.path);
                }
        }
        let mut changed = false;
        for place in lost {
            // Two identical files could each be the one, so neither is guessed.
            if let Some([found]) = candidates.remove(&self.files[&place].fingerprint).as_deref()
                && let Some(marks) = self.files.remove(&place) {
                    self.files.insert(found.to_string(), marks);
                    changed = true;
                }
        }
        changed
    }
}
