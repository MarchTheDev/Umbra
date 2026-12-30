//! What Ctrl+Z takes back. It is kept in memory, for as long as the library is open.

use crate::{files, marks::Organization, trash::{self, Trashed}};
use std::{fs, path::Path};

const LONGEST: usize = 100;

/// One thing that happened on the disk.
#[derive(Clone, Debug)]
pub enum Step {
    Moved { from: String, to: String },
    /// A file or folder that was not there before.
    Made(String),
    /// Under this id in the trash.
    Trashed(String),
    PutBack { item: Trashed, place: String },
}

/// Everything one action of the person did, and what was known about the files before it.
pub struct Past {
    turn: u64,
    pub name: &'static str,
    pub steps: Vec<Step>,
    pub before: Organization,
}

/// Counts the answers to the window, and keeps what can be taken back.
#[derive(Default)]
pub struct History {
    pub turn: u64,
    past: Vec<Past>,
}

impl History {
    pub fn remember(&mut self, name: &'static str, steps: Vec<Step>, before: Organization) {
        self.past.push(Past { turn: self.turn, name, steps, before });
        if self.past.len() > LONGEST {
            self.past.remove(0);
        }
    }

    /// Makes one action of all that was done from a turn on.
    pub fn join(&mut self, since: u64) {
        let from = self.past.partition_point(|past| past.turn < since);
        let later: Vec<Past> = self.past.drain((from + 1).min(self.past.len())..).collect();
        if let Some(first) = self.past.get_mut(from) {
            first.steps.extend(later.into_iter().flat_map(|past| past.steps));
        }
    }

    pub fn last(&mut self) -> Option<Past> {
        self.past.pop()
    }

    pub fn forget(&mut self) {
        self.past.clear();
    }
}

/// Takes one step back. Returns the old and the new place of what moved.
pub fn take_back(root: &Path, known: &mut Organization, step: Step) -> Result<Option<(String, String)>, String> {
    match step {
        Step::Moved { from, to } => {
            let path = files::locate(root, &to)?;
            let home = files::make_folders(root, files::parent(&from))?;
            let target = home.join(files::name(&from));
            if target.exists() && !files::is_same(&path, &target) {
                return Err(format!("There already is a \"{}\" where it was.", files::name(&from)));
            }
            fs::rename(path, target).map_err(files::message)?;
            Ok(Some((to, from)))
        }
        Step::Made(place) => {
            let path = files::locate(root, &place)?;
            // An empty folder is just gone. Anything else goes to the trash, as it may have been changed since.
            if !path.is_dir() || fs::remove_dir(&path).is_err() {
                trash::put(root, known, &place, false)?;
            }
            Ok(None)
        }
        Step::Trashed(id) => trash::take_back(root, known, &id).map(|(place, _)| Some((place.clone(), place))),
        Step::PutBack { item, place } => trash::store(root, &files::locate(root, &place)?, &item).map(|()| None),
    }
}
