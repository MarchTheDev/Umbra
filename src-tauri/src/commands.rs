//! What the window can ask for. Every command answers with the library as it is afterwards.

use crate::{files::{self, APP_FOLDER}, history::History, library::{Change, Library, Snapshot}, marks::Dated, scan::{self, Page, Scanner, Settings, Stop}, trash};
use serde::{Deserialize, de::DeserializeOwned};
use std::{fs, path::{Path, PathBuf}, sync::{Mutex, MutexGuard, PoisonError}};
use tauri::{AppHandle, Manager, State, ipc::{Channel, InvokeBody, Request}};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

#[derive(Default)]
struct Open {
    root: Option<PathBuf>,
    history: History,
}

/// The open library. Held for as long as a command works, so two never change files at once.
#[derive(Default)]
pub struct Current(Mutex<Open>);

type Answer = Result<Snapshot, String>;

impl Current {
    fn lock(&self) -> MutexGuard<'_, Open> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn root(&self) -> Result<PathBuf, String> {
        self.lock().root.clone().ok_or("No library is open.".into())
    }

    /// Changes the library. The name is what the window calls it when it is taken back.
    fn change(&self, name: &'static str, act: impl FnOnce(&mut Library) -> Result<(), String>) -> Answer {
        let mut open = self.lock();
        let mut library = Library::open(open.root.as_deref().ok_or("No library is open.")?)?;
        let before = library.known.clone();
        let done = act(&mut library);
        open.history.turn += 1;
        let steps = std::mem::take(&mut library.steps);
        if !steps.is_empty() || library.known != before {
            open.history.remember(name, steps, before);
        }
        done?;
        let mut snapshot = library.snapshot()?;
        snapshot.turn = open.history.turn;
        Ok(snapshot)
    }

    fn locate(&self, place: &str) -> Result<PathBuf, String> {
        files::locate(&self.root()?, place)
    }
}

/// The file that remembers which folder is the library.
fn remembered(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map(|folder| folder.join("library.txt")).map_err(files::message)
}

fn open(app: &AppHandle, current: &Current, root: &Path) -> Answer {
    let mut snapshot = Library::open(root)?.snapshot()?;
    trash::clear_old(root);
    // Pages of a scan that was never saved.
    let _ = fs::remove_dir_all(root.join(APP_FOLDER).join("scan"));
    // The viewer reads files through the web view, which may only see the library.
    app.asset_protocol_scope().allow_directory(root, true).map_err(files::message)?;
    let note = remembered(app)?;
    fs::create_dir_all(note.parent().unwrap_or(&note)).map_err(files::message)?;
    files::write_whole(&note, &root.to_string_lossy()).map_err(files::message)?;
    let mut open = current.lock();
    open.root = Some(root.into());
    open.history.forget();
    open.history.turn += 1;
    snapshot.turn = open.history.turn;
    Ok(snapshot)
}

/// Opens the library of last time. Nothing when there is none yet.
#[tauri::command(async)]
pub fn reopen_library(app: AppHandle, current: State<Current>) -> Result<Option<Snapshot>, String> {
    let Ok(root) = fs::read_to_string(remembered(&app)?) else { return Ok(None) };
    open(&app, &current, Path::new(root.trim_end_matches(['\r', '\n']))).map(Some)
}

/// Nothing when the person closes the window without choosing.
#[tauri::command(async)]
pub fn choose_library(app: AppHandle, current: State<Current>) -> Result<Option<Snapshot>, String> {
    let Some(folder) = app.dialog().file().set_title("Choose the library folder").blocking_pick_folder() else { return Ok(None) };
    open(&app, &current, &folder.into_path().map_err(files::message)?).map(Some)
}

/// Makes a library called Umbra in Documents, or opens the one that is there.
#[tauri::command(async)]
pub fn create_library(app: AppHandle, current: State<Current>) -> Answer {
    let root = app.path().document_dir().or_else(|_| app.path().home_dir()).map_err(files::message)?.join("Umbra");
    fs::create_dir_all(&root).map_err(files::message)?;
    open(&app, &current, &root)
}

#[tauri::command(async)]
pub fn refresh(current: State<Current>) -> Answer {
    current.change("", |_| Ok(()))
}

#[tauri::command(async)]
pub fn choose_files(app: AppHandle, current: State<Current>, folder: String) -> Result<Option<Snapshot>, String> {
    let Some(chosen) = app.dialog().file().set_title("Add files").blocking_pick_files() else { return Ok(None) };
    let paths: Vec<PathBuf> = chosen.into_iter().filter_map(|file| file.into_path().ok()).collect();
    current.change("adding files", |library| library.add(&paths, &folder)).map(Some)
}

#[tauri::command(async)]
pub fn add_files(current: State<Current>, paths: Vec<PathBuf>, folder: String) -> Answer {
    current.change("adding files", |library| library.add(&paths, &folder))
}

#[tauri::command(async)]
pub fn create_folder(current: State<Current>, folder: String, name: String) -> Answer {
    current.change("new folder", |library| library.create_folder(&folder, &name))
}

#[tauri::command(async)]
pub fn rename(current: State<Current>, place: String, name: String) -> Answer {
    current.change("rename", |library| library.rename(&place, &name))
}

#[tauri::command(async)]
pub fn move_to(current: State<Current>, places: Vec<String>, folder: String) -> Answer {
    current.change("move", |library| library.move_to(&places, &folder))
}

#[tauri::command(async)]
pub fn arrange(current: State<Current>, folder: String, names: Vec<String>) -> Answer {
    current.change("new order", |library| library.arrange(&folder, names))
}

#[tauri::command(async)]
pub fn mark_files(current: State<Current>, places: Vec<String>, change: Change) -> Answer {
    current.change("mark", |library| library.mark(&places, &change))
}

#[tauri::command(async)]
pub fn save_tag(current: State<Current>, old: Option<String>, name: String, colour: String) -> Answer {
    current.change("tag", |library| library.save_tag(old.as_deref(), &name, &colour))
}

#[tauri::command(async)]
pub fn delete_tag(current: State<Current>, name: String) -> Answer {
    current.change("deleting a tag", |library| library.delete_tag(&name))
}

#[tauri::command(async)]
pub fn delete(current: State<Current>, places: Vec<String>) -> Answer {
    current.change("delete", |library| library.delete(&places))
}

#[tauri::command(async)]
pub fn restore(current: State<Current>, ids: Vec<String>) -> Answer {
    current.change("putting back", |library| library.restore(&ids))
}

#[tauri::command(async)]
pub fn delete_forever(current: State<Current>, ids: Vec<String>) -> Answer {
    current.change("", |library| library.delete_forever(&ids))
}

#[tauri::command(async)]
pub fn file_away(current: State<Current>, moves: Vec<(String, String)>) -> Answer {
    current.change("sorting by date", |library| library.file_away(&moves))
}

#[tauri::command(async)]
pub fn set_dated(current: State<Current>, folder: String, by: Option<Dated>) -> Answer {
    current.change("sorting by date", |library| library.set_dated(&folder, by))
}

#[tauri::command(async)]
pub fn undo(current: State<Current>) -> Answer {
    let mut open = current.lock();
    let mut library = Library::open(open.root.as_deref().ok_or("No library is open.")?)?;
    let past = open.history.last();
    let undone = past.as_ref().map(|past| past.name);
    if let Some(past) = past {
        library.undo(past)?;
    }
    open.history.turn += 1;
    let mut snapshot = library.snapshot()?;
    (snapshot.turn, snapshot.undone) = (open.history.turn, undone);
    Ok(snapshot)
}

/// Makes one action, for taking back, of everything done from a turn on.
#[tauri::command]
pub fn join_actions(current: State<Current>, since: u64) {
    current.lock().history.join(since);
}

/// The bytes of a file come as the body of the message, and where it goes in a header.
fn unpack<T: DeserializeOwned>(request: &Request) -> Result<(T, Vec<u8>), String> {
    let target = request.headers().get("target").ok_or("Nothing says where the file goes.")?;
    let target = serde_json::from_slice(target.as_bytes()).map_err(files::message)?;
    let bytes = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        // Older versions of WebKitGTK send a list of numbers.
        InvokeBody::Json(list) => serde_json::from_value(list.clone()).map_err(files::message)?,
    };
    Ok((target, bytes))
}

#[derive(Deserialize)]
struct NewFile {
    folder: String,
    name: String,
}

#[tauri::command(async)]
pub fn create_file(current: State<Current>, request: Request) -> Answer {
    let (NewFile { folder, name }, bytes) = unpack(&request)?;
    current.change("new file", |library| library.create(&folder, &name, &bytes))
}

#[derive(Deserialize)]
struct OpenedFile {
    place: String,
    modified: u64,
}

#[tauri::command(async)]
pub fn replace_file(current: State<Current>, request: Request) -> Answer {
    let (OpenedFile { place, modified }, bytes) = unpack(&request)?;
    current.change("edit", |library| library.replace(&place, modified, &bytes))
}

#[tauri::command(async)]
pub fn find_scanners() -> Result<Vec<Scanner>, String> {
    scan::find()
}

/// Where scanned pages wait until they are saved.
fn scans(current: &Current) -> Result<PathBuf, String> {
    Ok(current.root()?.join(APP_FOLDER).join("scan"))
}

#[tauri::command(async)]
pub fn scan(current: State<Current>, stop: State<Stop>, settings: Settings, on_page: Channel<Page>) -> Result<(), String> {
    stop.set(false);
    let home = scans(&current)?;
    let folder = (1..).map(|count| home.join(count.to_string())).find(|folder| !folder.exists()).unwrap_or(home);
    fs::create_dir_all(&folder).map_err(files::message)?;
    let done = scan::scan(&settings, &folder, &stop, &mut |page| {
        let _ = on_page.send(page);
    });
    let _ = fs::write(current.root()?.join(APP_FOLDER).join(SCAN_REPORT), scan::report());
    done
}

const SCAN_REPORT: &str = "scan-report.txt";

/// Shows what happened during the last scan as a file on the disk.
#[tauri::command(async)]
pub fn show_scan_report(current: State<Current>) -> Result<(), String> {
    let path = current.root()?.join(APP_FOLDER).join(SCAN_REPORT);
    if !path.exists() {
        return Err("Nothing was scanned yet.".into());
    }
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(files::message)
}

#[tauri::command]
pub fn stop_scan(stop: State<Stop>) {
    stop.set(true);
}

/// The window saw the end of the paper on this page, so its rest need not be scanned.
#[tauri::command]
pub fn end_page(stop: State<Stop>, page: PathBuf) {
    stop.end(Some(page));
}

#[tauri::command(async)]
pub fn clear_scans(current: State<Current>) -> Result<(), String> {
    match fs::remove_dir_all(scans(&current)?) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(files::message(error)),
        _ => Ok(()),
    }
}

/// Opens a file in the program the system uses for it.
#[tauri::command(async)]
pub fn open_outside(app: AppHandle, current: State<Current>, place: String) -> Result<(), String> {
    let path = current.locate(&place)?;
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(files::message)
}

#[tauri::command(async)]
pub fn show_in_folder(current: State<Current>, place: String) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(current.locate(&place)?).map_err(files::message)
}
