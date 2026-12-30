//! Finds scanners and scans pages as pictures into a folder. Windows has its own scanner service; Linux has SANE.

// SANE does this by itself on Linux.
#[cfg(any(windows, test))]
#[cfg_attr(not(windows), allow(dead_code))]
mod escl;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
use linux as system;
#[cfg(windows)]
mod windows;
#[cfg(windows)]
use windows as system;

use serde::{Deserialize, Serialize};
use std::{fs, io::Write, path::{Path, PathBuf}, sync::{Mutex, PoisonError, atomic::{AtomicBool, Ordering}}, time::{Duration, Instant, SystemTime}};

pub use system::find;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scanner {
    pub id: String,
    pub name: String,
    pub glass: bool,
    pub feeder: bool,
    pub both_sides: bool,
}

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Mode { Colour, Grey, Black }

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Paper { Fit, A4, A5, A6, Letter }

impl Paper {
    /// Width and height in millimetres. With `Fit` the scanner takes all it can see.
    fn size(self) -> Option<(f32, f32)> {
        match self {
            Self::Fit => None,
            Self::A4 => Some((210.0, 297.0)),
            Self::A5 => Some((148.0, 210.0)),
            Self::A6 => Some((105.0, 148.0)),
            Self::Letter => Some((215.9, 279.4)),
        }
    }
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    scanner: String,
    feeder: bool,
    both_sides: bool,
    colour: Mode,
    dpi: u32,
    paper: Paper,
}

#[derive(Clone, Serialize)]
pub struct Page {
    pub path: PathBuf,
    pub dpi: u32,
    /// Bytes of a page that is still coming, and nothing for a whole one.
    pub coming: Option<u64>,
}

/// What the window asks of a scan that is running.
#[derive(Default)]
pub struct Stop {
    asked: AtomicBool,
    ended: Mutex<Option<PathBuf>>,
}

impl Stop {
    pub fn set(&self, stop: bool) {
        self.asked.store(stop, Ordering::Relaxed);
        self.end(None);
    }
    fn asked(&self) -> bool { self.asked.load(Ordering::Relaxed) }

    /// The window sees the end of the paper on a page that is still coming, so the rest of it is not needed.
    pub fn end(&self, page: Option<PathBuf>) {
        *self.ended.lock().unwrap_or_else(PoisonError::into_inner) = page;
    }
    fn ended(&self) -> Option<PathBuf> {
        self.ended.lock().unwrap_or_else(PoisonError::into_inner).take()
    }
}

/// What happened during the last scan, to find out why one was slow or failed.
static REPORT: Mutex<Option<(Instant, String)>> = Mutex::new(None);

/// Adds a line to the report, with the seconds since the scan began.
fn note(text: impl std::fmt::Display) {
    let mut report = REPORT.lock().unwrap_or_else(PoisonError::into_inner);
    let (since, lines) = report.get_or_insert_with(|| (Instant::now(), String::new()));
    lines.push_str(&format!("{:7.1}  {text}\n", since.elapsed().as_secs_f32()));
}

/// Takes the report, so the next scan begins a new one.
pub fn report() -> String {
    REPORT.lock().unwrap_or_else(PoisonError::into_inner).take().map(|(_, lines)| lines).unwrap_or_default()
}

/// The name a page has while it is coming: `page-0001.jpg.part`.
const COMING: &str = "part";
const JPEG_END: [u8; 2] = [0xff, 0xd9];

/// Hands on each picture in a folder once, as soon as it is whole, and tells how far the one that is coming has got.
struct Pages<'a> {
    folder: &'a Path,
    dpi: u32,
    seen: Vec<PathBuf>,
    told: u64,
    give: &'a mut dyn FnMut(Page),
}

impl Pages<'_> {
    fn coming(&self) -> Option<PathBuf> {
        let parts = fs::read_dir(self.folder).into_iter().flatten().flatten().map(|item| item.path());
        parts.filter(|path| path.extension().is_some_and(|ending| ending == COMING) && !path.with_extension("").exists()).max()
    }

    /// Looks at what the window asks. Returns whether the scanner has to stop, keeping what came of the page.
    fn should_stop(&self, stop: &Stop) -> bool {
        let coming = self.coming();
        let ended = stop.ended().is_some_and(|page| Some(page) == coming);
        if !ended && !stop.asked() {
            return false;
        }
        // Without its end a JPEG is not read by every program.
        if let Some(part) = coming.filter(|part| part.with_extension("").extension().is_some_and(|ending| ending == "jpg"))
            && let Ok(mut bytes) = fs::read(&part)
            && !bytes.is_empty()
            && let Ok(mut page) = fs::File::create(part.with_extension("")) {
                bytes.extend(JPEG_END);
                let _ = page.write_all(&bytes);
            }
        note(if ended { "the window saw the end of the paper" } else { "stopped by the person" });
        true
    }

    fn look(&mut self, finished: bool) {
        let mut found: Vec<(SystemTime, PathBuf)> = fs::read_dir(self.folder)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|item| item.path().extension().is_some_and(|ending| ["jpg", "jpeg", "png", "bmp"].iter().any(|known| ending.eq_ignore_ascii_case(known))))
            .filter(|item| !self.seen.contains(&item.path()))
            .filter_map(|item| Some((item.metadata().ok()?.modified().ok()?, item.path())))
            .collect();
        found.sort();
        let last = found.len().saturating_sub(1);
        for (index, (written, path)) in found.into_iter().enumerate() {
            // The newest one may still be growing.
            if finished || index < last || written.elapsed().is_ok_and(|age| age > Duration::from_secs(3)) {
                self.seen.push(path.clone());
                self.told = 0;
                note(format!("page {} is whole", self.seen.len()));
                (self.give)(Page { path, dpi: self.dpi, coming: None });
            }
        }
        if !finished
            && let Some(path) = self.coming()
            && let Ok(size) = fs::metadata(&path).map(|details| details.len())
            && size != self.told {
                self.told = size;
                note(format!("page {}: {} KB", self.seen.len() + 1, size / 1024));
                (self.give)(Page { path, dpi: self.dpi, coming: Some(size) });
            }
    }
}

/// Scans until the feeder is empty, or one page from the glass. Pages already scanned are kept when a later one fails.
pub fn scan(settings: &Settings, folder: &Path, stop: &Stop, give: &mut dyn FnMut(Page)) -> Result<(), String> {
    let mut pages = Pages { folder, dpi: settings.dpi, seen: Vec::new(), told: 0, give };
    note(format!("feeder {}, {} dpi, size {:?} mm", settings.feeder, settings.dpi, settings.paper.size()));
    let done = system::scan(settings, stop, &mut pages);
    pages.look(true);
    note(match &done {
        Ok(()) => "done",
        Err(problem) => problem,
    });
    match done {
        Err(_) if stop.asked() || !pages.seen.is_empty() => Ok(()),
        Ok(()) if pages.seen.is_empty() && !stop.asked() => Err("The scanner sent no page. Is there paper in it?".into()),
        done => done,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_come_once_and_in_order() {
        let folder = std::env::temp_dir().join(format!("umbra-pages-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        for name in ["page-1.jpg", "page-2.jpg", "page-3.jpg.part"] {
            fs::write(folder.join(name), "x").unwrap();
        }
        let mut names = Vec::new();
        let mut give = |page: Page| names.push((page.path.file_name().unwrap().to_string_lossy().into_owned(), page.coming));
        let mut pages = Pages { folder: &folder, dpi: 300, seen: Vec::new(), told: 0, give: &mut give };
        pages.look(false);
        assert_eq!(pages.seen.len(), 1);
        pages.look(false);
        pages.look(true);
        let stop = Stop::default();
        stop.end(Some(folder.join("page-2.jpg.part")));
        assert!(!pages.should_stop(&stop));
        stop.end(Some(folder.join("page-3.jpg.part")));
        assert!(pages.should_stop(&stop));
        pages.look(true);
        let kept = fs::read(folder.join("page-3.jpg")).unwrap();
        let _ = fs::remove_dir_all(&folder);
        assert_eq!(kept, [b'x', 0xff, 0xd9]);
        let whole = |name: &str| (name.to_string(), None);
        assert_eq!(names, [whole("page-1.jpg"), ("page-3.jpg.part".into(), Some(1)), whole("page-2.jpg"), whole("page-3.jpg")]);
    }
}
