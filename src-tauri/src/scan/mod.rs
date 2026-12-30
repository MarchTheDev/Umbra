//! Finds scanners and scans pages as pictures into a folder. Windows has its own scanner service; Linux has SANE.

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
use linux as system;
#[cfg(windows)]
mod windows;
#[cfg(windows)]
use windows as system;

use serde::{Deserialize, Serialize};
use std::{fs, path::{Path, PathBuf}, sync::atomic::{AtomicBool, Ordering}, time::{Duration, SystemTime}};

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
pub enum Paper { Fit, A4, A5, Letter }

impl Paper {
    /// Width and height in millimetres. With `Fit` the scanner takes all it can see.
    fn size(self) -> Option<(f32, f32)> {
        match self {
            Self::Fit => None,
            Self::A4 => Some((210.0, 297.0)),
            Self::A5 => Some((148.0, 210.0)),
            Self::Letter => Some((215.9, 279.4)),
        }
    }
}

#[derive(Deserialize)]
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
}

/// Whether the person asked to stop.
#[derive(Default)]
pub struct Stop(AtomicBool);

impl Stop {
    pub fn set(&self, stop: bool) { self.0.store(stop, Ordering::Relaxed) }
    fn asked(&self) -> bool { self.0.load(Ordering::Relaxed) }
}

/// Hands on each picture in a folder once, as soon as it is whole.
struct Pages<'a> {
    folder: &'a Path,
    dpi: u32,
    seen: Vec<PathBuf>,
    give: &'a mut dyn FnMut(Page),
}

impl Pages<'_> {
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
                (self.give)(Page { path, dpi: self.dpi });
            }
        }
    }
}

/// Scans until the feeder is empty, or one page from the glass. Pages already scanned are kept when a later one fails.
pub fn scan(settings: &Settings, folder: &Path, stop: &Stop, give: &mut dyn FnMut(Page)) -> Result<(), String> {
    let mut pages = Pages { folder, dpi: settings.dpi, seen: Vec::new(), give };
    let done = system::scan(settings, stop, &mut pages);
    pages.look(true);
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
        let mut give = |page: Page| names.push(page.path.file_name().unwrap().to_string_lossy().into_owned());
        let mut pages = Pages { folder: &folder, dpi: 300, seen: Vec::new(), give: &mut give };
        pages.look(false);
        assert_eq!(pages.seen.len(), 1);
        pages.look(true);
        pages.look(true);
        let _ = fs::remove_dir_all(&folder);
        assert_eq!(names, ["page-1.jpg", "page-2.jpg"]);
    }
}
