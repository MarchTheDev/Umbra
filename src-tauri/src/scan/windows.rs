//! Scanning on Windows. A scanner on the network is asked directly, as that is fastest. Others go through WIA, and where
//! that does not work, the newer scanner service of Windows gives the pages.

#[path = "wia.rs"]
mod wia;

use super::{Mode, Pages, Paper, Scanner, Settings, Stop, escl, note};
use std::{thread::sleep, time::{Duration, Instant}};
use windows::{
    Devices::{
        Enumeration::DeviceInformation,
        Scanners::{IImageScannerFormatConfiguration, IImageScannerSourceConfiguration, ImageScanner, ImageScannerColorMode, ImageScannerFormat, ImageScannerResolution, ImageScannerScanSource as Source},
    },
    Foundation::{AsyncStatus, Rect},
    Graphics::Printing::{PrintMediaSize, PrintOrientation},
    Storage::StorageFolder,
    core::{Error, HRESULT, HSTRING, Interface, Result},
};

/// The service can hand over its work before it has begun, and then answers this to any question.
const NOT_STARTED: HRESULT = HRESULT(0x8000_0019_u32 as i32);

fn explain(error: Error) -> String {
    match error.code().0 as u32 {
        0x8021_0002 | 0x8021_0004 => "The paper is stuck in the scanner.".into(),
        0x8021_0003 => "There is no paper in the scanner.".into(),
        0x8021_0005 | 0x8021_000A => "The scanner does not answer. Is it on?".into(),
        0x8021_0006 | 0x8021_0007 | 0x8021_000D => "The scanner is busy. Try again in a moment.".into(),
        0x8021_0008 => "The scanner needs attention. Check its lights or screen.".into(),
        0x8021_0016 => "The scanner's cover is open.".into(),
        _ => format!("The scan failed: {error}"),
    }
}

pub fn find() -> std::result::Result<Vec<Scanner>, String> {
    let list = || -> Result<Vec<Scanner>> {
        let found = DeviceInformation::FindAllAsyncAqsFilter(&ImageScanner::GetDeviceSelector()?)?.join()?;
        Ok(found.into_iter().filter_map(|device| describe(&device).ok()).collect())
    };
    // Asking the network takes two seconds, about as long as Windows needs for its own list.
    let network = std::thread::spawn(escl::discover);
    let found = list();
    let _ = network.join();
    found.map_err(|error| format!("Scanners could not be looked for: {error}"))
}

/// Fails when the scanner is known to Windows but is off.
fn describe(device: &DeviceInformation) -> Result<Scanner> {
    let id = device.Id()?;
    let scanner = ImageScanner::FromIdAsync(&id)?.join()?;
    let feeder = scanner.IsScanSourceSupported(Source::Feeder)?;
    Ok(Scanner {
        id: id.to_string_lossy(),
        name: device.Name()?.to_string_lossy(),
        // One that only chooses by itself is offered as glass.
        glass: scanner.IsScanSourceSupported(Source::Flatbed)? || !feeder,
        feeder,
        both_sides: feeder && scanner.FeederConfiguration()?.CanScanDuplex()?,
    })
}

/// Tells the scanner what is wanted, as far as it can do it. Returns the source and the resolution.
fn prepare(scanner: &ImageScanner, settings: &Settings) -> Result<(Source, u32)> {
    let source = match settings.feeder {
        true => Source::Feeder,
        false if scanner.IsScanSourceSupported(Source::Flatbed)? => Source::Flatbed,
        false => Source::AutoConfigured,
    };
    let (chosen, format): (Option<IImageScannerSourceConfiguration>, IImageScannerFormatConfiguration) = match source {
        Source::Feeder => (Some(scanner.FeederConfiguration()?.cast()?), scanner.FeederConfiguration()?.cast()?),
        Source::Flatbed => (Some(scanner.FlatbedConfiguration()?.cast()?), scanner.FlatbedConfiguration()?.cast()?),
        _ => (None, scanner.AutoConfiguration()?.cast()?),
    };
    let mut dpi = settings.dpi;
    if let Some(chosen) = chosen {
        let mode = match settings.colour {
            Mode::Colour => ImageScannerColorMode::Color,
            Mode::Grey => ImageScannerColorMode::Grayscale,
            Mode::Black => ImageScannerColorMode::Monochrome,
        };
        if chosen.IsColorModeSupported(mode)? {
            chosen.SetColorMode(mode)?;
        }
        let (low, high) = (chosen.MinResolution()?.DpiX, chosen.MaxResolution()?.DpiX);
        let wanted = (settings.dpi as f32).min(high).max(low);
        chosen.SetDesiredResolution(ImageScannerResolution { DpiX: wanted, DpiY: wanted })?;
        dpi = chosen.ActualResolution()?.DpiX.round() as u32;
        if source == Source::Flatbed && let Some((width, height)) = settings.paper.size() {
            let most = chosen.MaxScanArea()?;
            chosen.SetSelectedScanRegion(Rect { X: 0.0, Y: 0.0, Width: most.Width.min(width / 25.4), Height: most.Height.min(height / 25.4) })?;
        }
    }
    if source == Source::Feeder {
        let feeder = scanner.FeederConfiguration()?;
        // Nought means until the feeder is empty.
        feeder.SetMaxNumberOfPages(0)?;
        if feeder.CanScanDuplex()? {
            feeder.SetDuplex(settings.both_sides)?;
        }
        let size = match settings.paper {
            Paper::Fit => None,
            Paper::A4 => Some(PrintMediaSize::IsoA4),
            Paper::A5 => Some(PrintMediaSize::IsoA5),
            Paper::A6 => Some(PrintMediaSize::IsoA6),
            Paper::Letter => Some(PrintMediaSize::NorthAmericaLetter),
        };
        if let Some(size) = size && feeder.IsPageSizeSupported(size, PrintOrientation::Portrait)? {
            feeder.SetPageSize(size)?;
        } else if feeder.CanAutoDetectPageSize()? {
            feeder.SetAutoDetectPageSize(true)?;
        }
    }
    for kind in [ImageScannerFormat::Jpeg, ImageScannerFormat::Png, ImageScannerFormat::DeviceIndependentBitmap] {
        if format.IsFormatSupported(kind)? {
            format.SetFormat(kind)?;
            break;
        }
    }
    Ok((source, dpi))
}

fn work(settings: &Settings, stop: &Stop, pages: &mut Pages) -> Result<()> {
    let scanner = ImageScanner::FromIdAsync(&HSTRING::from(&settings.scanner))?.join()?;
    let (source, dpi) = prepare(&scanner, settings)?;
    pages.dpi = dpi;
    let folder = StorageFolder::GetFolderFromPathAsync(&HSTRING::from(pages.folder.as_os_str()))?.join()?;
    let work = scanner.ScanFilesToFolderAsync(source, &folder)?;
    let asked = Instant::now();
    loop {
        if stop.asked() {
            let _ = work.Cancel();
        }
        if work.Status() != Ok(AsyncStatus::Started) {
            match work.GetResults() {
                Err(error) if error.code() == NOT_STARTED && asked.elapsed() < Duration::from_secs(30) => {}
                result => return result.map(|_| ()),
            }
        }
        pages.look(false);
        sleep(Duration::from_millis(200));
    }
}

pub fn scan(settings: &Settings, stop: &Stop, pages: &mut Pages) -> std::result::Result<(), String> {
    let name = DeviceInformation::CreateFromIdAsync(&HSTRING::from(&settings.scanner)).and_then(|device| device.join()?.Name());
    let name = name.map(|name| name.to_string_lossy()).unwrap_or_default();
    note(format!("scanner: {name}"));
    if let Some(device) = escl::known(&name) {
        match escl::scan(&device, settings, stop, pages) {
            Err(escl::Failure::Told(problem)) => return Err(problem),
            Err(escl::Failure::Unusable(problem)) => {
                note(format!("network: {problem}"));
                if !pages.seen.is_empty() || stop.asked() {
                    return Err(format!("The scan failed: {problem}"));
                }
            }
            Ok(()) => return Ok(()),
        }
    }
    note("asking Windows");
    match wia::scan(settings, stop, pages) {
        // The scanner itself says what is wrong, such as no paper. Asking in another way would not help.
        Err(error) if (error.code().0 as u32) >> 16 == 0x8021 => Err(explain(error)),
        Err(error) if pages.seen.is_empty() && !stop.asked() => {
            note(format!("WIA failed: {error}. Asking the newer service"));
            work(settings, stop, pages).map_err(explain)
        }
        done => done.map_err(explain),
    }
}
