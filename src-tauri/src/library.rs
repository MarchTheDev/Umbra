//! One library: a folder of ordinary files, and what can be done with it.

use crate::{
    files::{self, APP_FOLDER, Entry},
    marks::{Marks, Organization},
    trash::{self, Trashed},
};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, path::{Path, PathBuf}};

/// The folder where new files wait until they are filed.
pub const INBOX: &str = "Inbox";
const COLOURS: [&str; 8] = ["slate", "red", "orange", "yellow", "green", "teal", "blue", "purple"];

/// Everything the window shows, sent after every change.
#[derive(Serialize)]
pub struct Snapshot {
    root: String,
    entries: Vec<Entry>,
    tags: BTreeMap<String, String>,
    files: BTreeMap<String, Marks>,
    order: BTreeMap<String, Vec<String>>,
    trash: Vec<Trashed>,
    /// Where the things just added, moved, renamed or put back are now.
    places: Vec<String>,
    /// What could not be done, when the rest was.
    problems: Vec<String>,
}

/// A change to the marks of some files. What is left out stays as it is.
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Change {
    important: Option<bool>,
    /// An empty text takes the date away.
    expires: Option<String>,
    add_tag: Option<String>,
    remove_tag: Option<String>,
}

pub struct Library {
    root: PathBuf,
    known: Organization,
    places: Vec<String>,
    problems: Vec<String>,
}

impl Library {
    pub fn open(root: &Path) -> Result<Self, String> {
        if !root.is_dir() {
            return Err("The library folder is not there.".into());
        }
        fs::create_dir_all(root.join(APP_FOLDER)).map_err(|error| format!("Umbra can't write in this folder: {error}"))?;
        if !root.join(INBOX).exists() {
            fs::create_dir(root.join(INBOX)).map_err(files::message)?;
        }
        Ok(Self { root: root.into(), known: Organization::load(root)?, places: Vec::new(), problems: Vec::new() })
    }

    pub fn snapshot(mut self) -> Result<Snapshot, String> {
        let entries = files::list(&self.root).map_err(|error| format!("The library could not be read: {error}"))?;
        if self.known.find_lost(&self.root, &entries) {
            self.known.save(&self.root)?;
        }
        Ok(Snapshot {
            root: self.root.to_string_lossy().into_owned(),
            entries,
            trash: trash::list(&self.root),
            tags: self.known.tags,
            files: self.known.files,
            order: self.known.order,
            places: self.places,
            problems: self.problems,
        })
    }

    /// Does one thing to each place and saves, keeping going when one of them fails.
    fn each<T>(&mut self, items: &[T], mut act: impl FnMut(&mut Self, &T) -> Result<Option<String>, String>) -> Result<(), String> {
        for item in items {
            match act(self, item) {
                Ok(place) => self.places.extend(place),
                Err(problem) => self.problems.push(problem),
            }
        }
        self.known.save(&self.root)
    }

    pub fn add(&mut self, sources: &[PathBuf], folder: &str) -> Result<(), String> {
        let target = files::locate_folder(&self.root, folder)?;
        self.each(sources, |_, source| files::copy_in(source, &target).map(|name| Some(files::join(folder, &name))))
    }

    pub fn create_folder(&mut self, folder: &str, name: &str) -> Result<(), String> {
        let path = files::locate_folder(&self.root, folder)?.join(files::check_name(name)?);
        fs::create_dir(path).map_err(|error| match error.kind() {
            std::io::ErrorKind::AlreadyExists => format!("There already is a \"{}\" here.", name.trim()),
            _ => files::message(error),
        })?;
        self.places.push(files::join(folder, name.trim()));
        Ok(())
    }

    pub fn rename(&mut self, place: &str, name: &str) -> Result<(), String> {
        let from = self.movable(place)?;
        let name = files::check_name(name)?;
        let to = from.with_file_name(name);
        // Changing only capitals leads to the same file on Windows, and is allowed.
        let same = matches!((from.canonicalize(), to.canonicalize()), (Ok(one), Ok(other)) if one == other);
        if to != from && to.exists() && !same {
            return Err(format!("There already is a \"{name}\" here."));
        }
        fs::rename(from, to).map_err(files::message)?;
        let now = files::join(files::parent(place), name);
        self.known.follow(place, &now);
        self.places.push(now);
        self.known.save(&self.root)
    }

    pub fn move_to(&mut self, places: &[String], folder: &str) -> Result<(), String> {
        let target = files::locate_folder(&self.root, folder)?;
        self.each(places, |library, place| {
            if files::parent(place) == folder {
                return Ok(Some(place.clone()));
            }
            let from = library.movable(place)?;
            if files::moved(folder, place, place).is_some() {
                return Err(format!("\"{}\" can't go inside itself.", files::name(place)));
            }
            let name = files::free_name(&target, files::name(place), from.is_dir());
            fs::rename(from, target.join(&name)).map_err(files::message)?;
            let now = files::join(folder, &name);
            library.known.follow(place, &now);
            Ok(Some(now))
        })
    }

    /// Remembers the order of a folder. An empty one goes back to sorting by name.
    pub fn arrange(&mut self, folder: &str, names: Vec<String>) -> Result<(), String> {
        files::locate_folder(&self.root, folder)?;
        if names.is_empty() { self.known.order.remove(folder) } else { self.known.order.insert(folder.into(), names) };
        self.known.save(&self.root)
    }

    pub fn mark(&mut self, places: &[String], change: &Change) -> Result<(), String> {
        if let Some(tag) = &change.add_tag
            && !self.known.tags.contains_key(tag) {
                return Err("That tag is gone.".into());
            }
        if let Some(date) = change.expires.as_deref().filter(|date| !date.is_empty()) {
            let digits = date.split('-').map(|part| part.len() * usize::from(part.bytes().all(|byte| byte.is_ascii_digit())));
            if !digits.eq([4, 2, 2]) {
                return Err("That is not a date.".into());
            }
        }
        self.each(places, |library, place| {
            let path = files::locate(&library.root, place)?;
            if !path.is_file() {
                return Err("Only files can be marked.".into());
            }
            let mut marks = library.known.files.remove(place).unwrap_or_default();
            if let Some(important) = change.important {
                marks.important = important;
            }
            if let Some(date) = &change.expires {
                marks.expires = (!date.is_empty()).then(|| date.clone());
            }
            if let Some(tag) = &change.add_tag
                && !marks.tags.contains(tag) {
                    marks.tags.push(tag.clone());
                    marks.tags.sort();
                }
            if let Some(tag) = &change.remove_tag {
                marks.tags.retain(|kept| kept != tag);
            }
            if !marks.is_empty() {
                marks.fingerprint = files::fingerprint(&path).unwrap_or_default();
                library.known.files.insert(place.clone(), marks);
            }
            Ok(None)
        })
    }

    /// Makes a tag, or changes the name or colour of the one called `old`.
    pub fn save_tag(&mut self, old: Option<&str>, name: &str, colour: &str) -> Result<(), String> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 40 || name.chars().any(char::is_control) {
            return Err("Type a name of up to 40 letters.".into());
        }
        if !COLOURS.contains(&colour) {
            return Err("That is not one of the colours.".into());
        }
        let clash = self.known.tags.keys().any(|tag| Some(tag.as_str()) != old && tag.to_lowercase() == name.to_lowercase());
        if clash {
            return Err(format!("There already is a tag \"{name}\"."));
        }
        if let Some(old) = old {
            self.known.tags.remove(old);
            for marks in self.known.files.values_mut() {
                marks.tags.iter_mut().filter(|tag| *tag == old).for_each(|tag| *tag = name.into());
                marks.tags.sort();
            }
        }
        self.known.tags.insert(name.into(), colour.into());
        self.known.save(&self.root)
    }

    pub fn delete_tag(&mut self, name: &str) -> Result<(), String> {
        self.known.tags.remove(name);
        self.known.files.retain(|_, marks| {
            marks.tags.retain(|tag| tag != name);
            !marks.is_empty()
        });
        self.known.save(&self.root)
    }

    pub fn delete(&mut self, places: &[String]) -> Result<(), String> {
        self.each(places, |library, place| {
            library.movable(place)?;
            trash::put(&library.root, &mut library.known, place).map(|()| None)
        })
    }

    pub fn restore(&mut self, ids: &[String]) -> Result<(), String> {
        self.each(ids, |library, id| trash::take_back(&library.root, &mut library.known, id).map(Some))
    }

    pub fn delete_forever(&mut self, ids: &[String]) -> Result<(), String> {
        self.each(ids, |library, id| trash::delete_forever(&library.root, id).map(|()| None))
    }

    /// Anything but the library itself and the Inbox can be moved, renamed or deleted.
    fn movable(&self, place: &str) -> Result<PathBuf, String> {
        if place.is_empty() || place == INBOX {
            return Err("The Inbox stays where it is.".into());
        }
        files::locate(&self.root, place)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    /// A library in a temporary folder of its own, gone when the test ends.
    struct Temporary(PathBuf);

    impl Temporary {
        fn new() -> Self {
            static COUNT: AtomicU32 = AtomicU32::new(0);
            let name = format!("umbra-test-{}-{}", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed));
            let root = std::env::temp_dir().join(name);
            fs::create_dir_all(root.join("library/House")).unwrap();
            Self(root)
        }
        fn root(&self) -> PathBuf { self.0.join("library") }
        fn open(&self) -> Library { Library::open(&self.root()).unwrap() }
        fn write(&self, place: &str, text: &str) { fs::write(self.root().join(place), text).unwrap() }
        fn has(&self, place: &str) -> bool { self.root().join(place).exists() }
        fn marks(&self, place: &str) -> Option<Marks> { self.open().snapshot().unwrap().files.remove(place) }
    }

    impl Drop for Temporary {
        fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
    }

    fn list(places: &[&str]) -> Vec<String> { places.iter().map(|place| place.to_string()).collect() }

    fn tagged(space: &Temporary, place: &str) {
        let mut library = space.open();
        library.save_tag(None, "contract", "blue").unwrap();
        let change = Change { add_tag: Some("contract".into()), important: Some(true), expires: Some("2027-03-01".into()), ..Change::default() };
        library.mark(&list(&[place]), &change).unwrap();
        assert!(library.problems.is_empty(), "{:?}", library.problems);
    }

    #[test]
    fn adding_never_writes_over_a_file() {
        let space = Temporary::new();
        let source = space.0.join("Bill.pdf");
        fs::write(&source, "new").unwrap();
        space.write("House/Bill.pdf", "old");
        let mut library = space.open();
        library.add(&[source.clone(), space.0.join("missing.pdf")], "House").unwrap();
        assert_eq!(library.places, ["House/Bill 2.pdf"]);
        assert_eq!(library.problems.len(), 1);
        assert_eq!(fs::read_to_string(space.root().join("House/Bill.pdf")).unwrap(), "old");
        assert_eq!(fs::read_to_string(space.root().join("House/Bill 2.pdf")).unwrap(), "new");
        assert!(source.exists());
    }

    #[test]
    fn a_whole_folder_is_added_but_not_to_itself() {
        let space = Temporary::new();
        fs::create_dir_all(space.0.join("Taxes/2025")).unwrap();
        fs::write(space.0.join("Taxes/2025/form.txt"), "x").unwrap();
        let mut library = space.open();
        library.add(&[space.0.join("Taxes"), space.root()], "House").unwrap();
        assert!(space.has("House/Taxes/2025/form.txt"));
        assert_eq!(library.problems, ["A folder can't be added to itself."]);
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn a_name_in_other_capitals_does_not_replace_another_file() {
        let space = Temporary::new();
        fs::write(space.root().join("note.txt"), "one").unwrap();
        fs::write(space.root().join("Note.txt"), "two").unwrap();
        assert!(space.open().rename("note.txt", "Note.txt").is_err());
        assert_eq!(fs::read_to_string(space.root().join("Note.txt")).unwrap(), "two");
    }

    #[test]
    fn marks_follow_moves_and_renames() {
        let space = Temporary::new();
        space.write("House/Rental.pdf", "rental");
        tagged(&space, "House/Rental.pdf");
        space.open().rename("House", "Home").unwrap();
        space.open().rename("Home/Rental.pdf", "Lease.pdf").unwrap();
        space.open().move_to(&list(&["Home/Lease.pdf"]), "Inbox").unwrap();
        let marks = space.marks("Inbox/Lease.pdf").unwrap();
        assert_eq!(marks.tags, ["contract"]);
        assert!(marks.important);
        assert_eq!(marks.expires.as_deref(), Some("2027-03-01"));
    }

    #[test]
    fn marks_are_found_again_after_a_move_outside_the_app() {
        let space = Temporary::new();
        space.write("House/Rental.pdf", "rental");
        space.write("House/Other.pdf", "others");
        tagged(&space, "House/Rental.pdf");
        fs::rename(space.root().join("House/Rental.pdf"), space.root().join("Inbox/Moved.pdf")).unwrap();
        assert!(space.marks("Inbox/Moved.pdf").unwrap().important);
        assert!(space.marks("House/Rental.pdf").is_none());
        assert!(space.marks("House/Other.pdf").is_none());
    }

    #[test]
    fn a_folder_cannot_go_inside_itself_and_the_inbox_stays() {
        let space = Temporary::new();
        fs::create_dir(space.root().join("House/Old")).unwrap();
        let mut library = space.open();
        library.move_to(&list(&["House", "Inbox"]), "House/Old").unwrap();
        assert_eq!(library.problems.len(), 2);
        assert!(library.rename("Inbox", "Outbox").is_err());
        assert!(space.has("House/Old") && space.has("Inbox"));
    }

    #[test]
    fn deleted_things_come_back_with_their_marks() {
        let space = Temporary::new();
        space.write("House/Rental.pdf", "rental");
        tagged(&space, "House/Rental.pdf");
        space.open().delete(&list(&["House"])).unwrap();
        assert!(!space.has("House"));
        let trash = trash::list(&space.root());
        assert_eq!((trash.len(), trash[0].place.as_str(), trash[0].folder), (1, "House", true));
        let mut library = space.open();
        library.restore(&[trash[0].id.clone()]).unwrap();
        assert_eq!(library.places, ["House"]);
        assert!(space.marks("House/Rental.pdf").unwrap().important);
        assert!(trash::list(&space.root()).is_empty());
    }

    #[test]
    fn restoring_makes_the_folder_again_and_keeps_both_files() {
        let space = Temporary::new();
        space.write("House/a.txt", "first");
        space.open().delete(&list(&["House/a.txt"])).unwrap();
        space.open().delete(&list(&["House"])).unwrap();
        let first = trash::list(&space.root()).into_iter().find(|item| !item.folder).unwrap();
        space.open().restore(&[first.id]).unwrap();
        assert_eq!(fs::read_to_string(space.root().join("House/a.txt")).unwrap(), "first");
        space.open().delete(&list(&["House/a.txt"])).unwrap();
        space.write("House/a.txt", "second");
        let again = trash::list(&space.root()).into_iter().find(|item| !item.folder).unwrap();
        let mut library = space.open();
        library.restore(&[again.id]).unwrap();
        assert_eq!(library.places, ["House/a 2.txt"]);
    }

    #[test]
    fn the_trash_empties_only_what_is_old() {
        let space = Temporary::new();
        space.write("a.txt", "a");
        space.write("b.txt", "b");
        space.open().delete(&list(&["a.txt", "b.txt"])).unwrap();
        let old = trash::list(&space.root()).into_iter().find(|item| item.place == "a.txt").unwrap();
        let note = space.root().join(".umbra/trash").join(&old.id).join("origin.json");
        fs::write(&note, serde_json::to_string(&Trashed { deleted: 1, ..old }).unwrap()).unwrap();
        trash::clear_old(&space.root());
        let left: Vec<_> = trash::list(&space.root()).into_iter().map(|item| item.place).collect();
        assert_eq!(left, ["b.txt"]);
    }

    #[test]
    fn nothing_outside_the_library_can_be_reached() {
        let space = Temporary::new();
        fs::write(space.0.join("secret.txt"), "x").unwrap();
        for place in ["../secret.txt", "/etc/passwd", "House/../../secret.txt", ".umbra/library.json", "C:\\Windows"] {
            assert!(files::locate(&space.root(), place).is_err(), "{place}");
        }
        assert!(space.open().delete_forever(&list(&["../../House"])).is_ok());
        assert!(space.has("House"));
        assert!(space.open().rename("House", "../out").is_err());
    }

    #[test]
    fn renaming_a_tag_changes_it_everywhere() {
        let space = Temporary::new();
        space.write("a.txt", "a");
        tagged(&space, "a.txt");
        space.open().save_tag(Some("contract"), "Agreement", "red").unwrap();
        assert_eq!(space.marks("a.txt").unwrap().tags, ["Agreement"]);
        assert!(space.open().save_tag(None, "agreement", "red").is_err());
        space.open().delete_tag("Agreement").unwrap();
        assert!(space.marks("a.txt").unwrap().tags.is_empty());
    }

    #[test]
    fn damaged_tags_are_kept_aside() {
        let space = Temporary::new();
        drop(space.open());
        space.write(".umbra/library.json", "{ half");
        drop(space.open());
        assert_eq!(fs::read_to_string(space.root().join(".umbra/library-damaged.json")).unwrap(), "{ half");
    }

    #[test]
    fn names_work_on_both_systems() {
        for name in ["", "a/b", "a:b", ".hidden", "dot.", "CON", "com1.txt", "nul.pdf"] {
            assert!(files::check_name(name).is_err(), "{name}");
        }
        for name in ["Invoice 12.pdf", "Côte d'Azur", "console.txt", "comet"] {
            assert!(files::check_name(name).is_ok(), "{name}");
        }
    }
}
