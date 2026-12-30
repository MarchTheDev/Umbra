//! Looks for a newer release on GitHub, and puts it in place of this one when asked to.
//! Everything is read from Umbra's own releases, and nothing runs whose checksum differs.

use crate::files::message;
use reqwest::{Client, Response, redirect::Policy};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{fs::{self, File}, io::Write, path::{Path, PathBuf}, time::Duration};
use tauri::{AppHandle, Manager, ipc::Channel};
use tauri_plugin_opener::OpenerExt;

const LATEST: &str = "https://api.github.com/repos/MarchTheDev/Umbra/releases/latest";
const PAGE: &str = "https://github.com/MarchTheDev/Umbra/releases/latest";
const DOWNLOADS: &str = "https://github.com/MarchTheDev/Umbra/releases/download";
const HOSTS: [&str; 4] = ["api.github.com", "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"];
const LARGEST: usize = 300 * 1024 * 1024;

/// A release that is newer than this one.
#[derive(Serialize, PartialEq, Debug)]
pub struct Update {
    version: String,
    /// Whether Umbra can install it itself. Otherwise the person downloads it.
    installs: bool,
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    digest: Option<String>,
}

/// How this Umbra got on the computer, which decides what replaces it.
#[derive(Clone, PartialEq, Debug)]
enum Kind {
    Setup,
    Package(&'static str),
    /// One file that runs by itself, and where it lies.
    Single(PathBuf, &'static str),
    Unknown,
}

impl Kind {
    fn here() -> Self {
        let Ok(program) = std::env::current_exe() else { return Self::Unknown };
        if cfg!(windows) {
            // The setup puts its uninstaller beside the program.
            let installed = program.with_file_name("uninstall.exe").exists();
            return if installed { Self::Setup } else { Self::Single(program, ".exe") };
        }
        if let Some(image) = std::env::var_os("APPIMAGE").map(PathBuf::from).filter(|path| path.is_file()) {
            return Self::Single(image, ".AppImage");
        }
        let owned = |tool: &str, ask: &str| std::process::Command::new(tool).arg(ask).arg(&program).output().is_ok_and(|answer| answer.status.success());
        if owned("dpkg", "-S") {
            Self::Package(".deb")
        } else if owned("rpm", "-qf") {
            Self::Package(".rpm")
        } else {
            Self::Unknown
        }
    }

    /// The name of its file in a release.
    fn file(&self, version: &str) -> Option<String> {
        match self {
            Self::Setup => Some(format!("Umbra-{version}-setup.exe")),
            Self::Single(_, ".exe") => Some("Umbra.exe".into()),
            Self::Single(_, ending) | Self::Package(ending) => Some(format!("Umbra-{version}{ending}")),
            Self::Unknown => None,
        }
    }
}

/// Reads a version such as 1.2 or 1.2.3, and nothing else.
fn numbers(version: &str) -> Option<[u32; 3]> {
    let parts: Vec<&str> = version.split('.').collect();
    let mut read = [0; 3];
    if !(2..=3).contains(&parts.len()) {
        return None;
    }
    for (at, part) in parts.iter().enumerate() {
        if part.is_empty() || !part.bytes().all(|letter| letter.is_ascii_digit()) {
            return None;
        }
        read[at] = part.parse().ok()?;
    }
    Some(read)
}

/// The version of a release, when it is newer than `now`.
fn newer(release: &Release, now: &str) -> Option<String> {
    let version = release.tag_name.strip_prefix('v')?;
    (numbers(version)? > numbers(now)?).then(|| version.to_string())
}

/// The file of a release for this computer, and its checksum.
fn file_for(release: &Release, version: &str, kind: &Kind) -> Option<(String, String)> {
    let name = kind.file(version)?;
    let digest = release.assets.iter().find(|asset| asset.name == name)?.digest.as_deref()?.strip_prefix("sha256:")?;
    (digest.len() == 64).then(|| (name, digest.to_ascii_lowercase()))
}

async fn get(url: &str) -> Result<Response, String> {
    let policy = Policy::custom(|attempt| {
        let known = attempt.url().scheme() == "https" && attempt.url().host_str().is_some_and(|host| HOSTS.contains(&host));
        if known && attempt.previous().len() < 8 { attempt.follow() } else { attempt.error("Not a place of GitHub") }
    });
    let client = Client::builder()
        .user_agent(concat!("Umbra/", env!("CARGO_PKG_VERSION")))
        .redirect(policy)
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(30))
        .build()
        .map_err(message)?;
    client.get(url).send().await.map_err(|_| "GitHub could not be reached. Are you online?".to_string())
}

async fn latest() -> Result<Release, String> {
    let answer = get(LATEST).await?;
    if answer.status() == 404 {
        return Err("No release was found on GitHub.".into());
    }
    if !answer.status().is_success() {
        return Err("GitHub did not answer as expected. Try again later.".into());
    }
    answer.json().await.map_err(|_| "GitHub did not answer as expected. Try again later.".into())
}

#[tauri::command]
pub async fn find_update() -> Result<Option<Update>, String> {
    let release = latest().await?;
    Ok(newer(&release, env!("CARGO_PKG_VERSION")).map(|version| {
        let installs = file_for(&release, &version, &Kind::here()).is_some();
        Update { version, installs }
    }))
}

#[tauri::command]
pub fn show_release(app: AppHandle) -> Result<(), String> {
    app.opener().open_url(PAGE, None::<&str>).map_err(message)
}

/// Downloads the newest release and starts it. Says how far it is, in percent.
#[tauri::command]
pub async fn install_update(app: AppHandle, on_progress: Channel<u8>) -> Result<(), String> {
    let release = latest().await?;
    let kind = Kind::here();
    let version = newer(&release, env!("CARGO_PKG_VERSION")).ok_or("This is the newest version.")?;
    let (name, digest) = file_for(&release, &version, &kind).ok_or("This release has no file for your computer.")?;

    let target = if let Kind::Single(program, _) = &kind {
        beside(program, "new")
    } else {
        let folder = app.path().app_cache_dir().map_err(message)?.join("update");
        // What an earlier update left.
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir_all(&folder).map_err(message)?;
        folder.join(&name)
    };
    let url = format!("{DOWNLOADS}/{}/{name}", release.tag_name);
    if let Err(problem) = download(&url, &target, &digest, &on_progress).await {
        let _ = fs::remove_file(&target);
        return Err(problem);
    }
    match kind {
        Kind::Single(program, _) => {
            replace(&program, &target)?;
            app.restart();
        }
        Kind::Setup => {
            // Quietly over this version, and started again afterwards.
            std::process::Command::new(&target).args(["/P", "/R", "/UPDATE"]).spawn().map_err(message)?;
            app.exit(0);
        }
        // The system's own installer asks for the password and does the rest.
        _ => app.opener().open_path(target.to_string_lossy(), None::<&str>).map_err(message)?,
    }
    Ok(())
}

async fn download(url: &str, target: &Path, digest: &str, on_progress: &Channel<u8>) -> Result<(), String> {
    let mut answer = get(url).await?;
    if !answer.status().is_success() {
        return Err("The update could not be downloaded.".into());
    }
    let whole = answer.content_length().unwrap_or(0) as usize;
    let mut file = File::create(target).map_err(|_| "Umbra can't write to its own folder. Download the new version by hand.")?;
    let (mut hash, mut size, mut told) = (Sha256::new(), 0, 0);
    while let Some(part) = answer.chunk().await.map_err(|_| "The download was interrupted.")? {
        size += part.len();
        if size > LARGEST {
            return Err("The update is larger than expected.".into());
        }
        hash.update(&part);
        file.write_all(&part).map_err(message)?;
        let share = (size * 100).checked_div(whole).unwrap_or(0).min(100) as u8;
        if share > told {
            told = share;
            let _ = on_progress.send(share);
        }
    }
    file.sync_all().map_err(message)?;
    let found: String = hash.finalize().iter().map(|byte| format!("{byte:02x}")).collect();
    if found != digest { Err("The download was damaged, so nothing was changed. Try again.".into()) } else { Ok(()) }
}

fn beside(program: &Path, ending: &str) -> PathBuf {
    let mut name = program.file_name().unwrap_or_default().to_os_string();
    name.push(format!(".{ending}"));
    program.with_file_name(name)
}

/// Puts the new program where the old one is. Windows can't delete a program that runs, but can move it.
fn replace(program: &Path, new: &Path) -> Result<(), String> {
    let old = beside(program, "old");
    fs::set_permissions(new, fs::metadata(program).map_err(message)?.permissions()).map_err(message)?;
    let _ = fs::remove_file(&old);
    fs::rename(program, &old).map_err(message)?;
    if let Err(error) = fs::rename(new, program) {
        let _ = fs::rename(&old, program);
        return Err(message(error));
    }
    let _ = fs::remove_file(&old);
    Ok(())
}

/// Removes the version before, once it no longer runs.
pub fn clear_old() {
    if let Kind::Single(program, _) = Kind::here() {
        let _ = fs::remove_file(beside(&program, "old"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, files: &[(&str, &str)]) -> Release {
        Release { tag_name: tag.into(), assets: files.iter().map(|(name, digest)| Asset { name: (*name).into(), digest: Some((*digest).into()) }).collect() }
    }

    #[test]
    fn only_a_higher_version_is_an_update() {
        let is_newer = |tag: &str, now: &str| newer(&release(tag, &[]), now).is_some();
        assert!(is_newer("v1.1", "1.0.0"));
        assert!(is_newer("v1.10", "1.9.0"));
        assert!(is_newer("v1.0.1", "1.0.0"));
        assert!(!is_newer("v1.0", "1.0.0"));
        assert!(!is_newer("v0.9", "1.0.0"));
        for odd in ["1.1", "v2", "v1.1-beta", "v1.1/../x", "v1..2", "v+1.2", "v1.2.3.4"] {
            assert!(!is_newer(odd, "1.0.0"), "{odd}");
        }
    }

    #[test]
    fn each_kind_gets_its_own_file_and_only_with_a_checksum() {
        let digest = format!("sha256:{}", "a".repeat(64));
        let made = release("v1.1", &[("Umbra-1.1-setup.exe", &digest), ("Umbra.exe", &digest), ("Umbra-1.1.AppImage", &digest), ("Umbra-1.1.deb", "sha256:short")]);
        let name = |kind: Kind| file_for(&made, "1.1", &kind).map(|(name, _)| name);
        assert_eq!(name(Kind::Setup).unwrap(), "Umbra-1.1-setup.exe");
        assert_eq!(name(Kind::Single("Umbra.exe".into(), ".exe")).unwrap(), "Umbra.exe");
        assert_eq!(name(Kind::Single("x".into(), ".AppImage")).unwrap(), "Umbra-1.1.AppImage");
        assert_eq!(name(Kind::Package(".deb")), None);
        assert_eq!(name(Kind::Package(".rpm")), None);
        assert_eq!(name(Kind::Unknown), None);
    }

    #[test]
    fn the_new_program_takes_the_place_of_the_old_one() {
        let folder = std::env::temp_dir().join(format!("umbra-update-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let program = folder.join("Umbra.exe");
        let new = beside(&program, "new");
        fs::write(&program, "old").unwrap();
        fs::write(&new, "new").unwrap();
        replace(&program, &new).unwrap();
        assert_eq!(fs::read_to_string(&program).unwrap(), "new");
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
        fs::remove_dir_all(folder).unwrap();
    }
}
