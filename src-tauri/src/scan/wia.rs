//! Scanning through Windows Image Acquisition. It writes a page bit by bit, so the window can show it while it comes and
//! end it where the paper ends.

use super::super::{COMING, Mode, Pages, Settings, Stop, note};
use std::{
    fs,
    mem::ManuallyDrop,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, PoisonError, atomic::{AtomicBool, AtomicUsize, Ordering}},
    thread::{self, sleep},
    time::Duration,
};
use windows::{
    Devices::Enumeration::DeviceInformation,
    Win32::{
        Devices::ImageAcquisition::*,
        Foundation::{E_FAIL, E_INVALIDARG, S_FALSE},
        System::{
            Com::{CLSCTX_LOCAL_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoUninitialize, IStream, STGC_DEFAULT, STGM_CREATE, STGM_SHARE_DENY_NONE, STGM_WRITE, StructuredStorage::{PROPSPEC, PROPSPEC_0, PROPSPEC_KIND, PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0, PROPVARIANT_0_0_0}, TYMED_FILE},
            Variant::{VARENUM, VT_BSTR, VT_CLSID, VT_I4},
        },
        UI::Shell::SHCreateStreamOnFileEx,
    },
    core::{AgileReference, BSTR, Error, GUID, HSTRING, Interface, Result, implement},
};

/// The number of a property rather than its name.
const BY_NUMBER: PROPSPEC_KIND = PROPSPEC_KIND(1);
/// Where the names of an item end and its properties begin.
const FIRST_PROPERTY: u32 = 2;

fn property(id: u32) -> PROPSPEC {
    PROPSPEC { ulKind: BY_NUMBER, Anonymous: PROPSPEC_0 { propid: id } }
}

fn value(kind: VARENUM, content: PROPVARIANT_0_0_0) -> PROPVARIANT {
    PROPVARIANT { Anonymous: PROPVARIANT_0 { Anonymous: ManuallyDrop::new(PROPVARIANT_0_0 { vt: kind, Anonymous: content, ..Default::default() }) } }
}

struct Item(IWiaPropertyStorage);

impl Item {
    fn read(&self, id: u32) -> Result<PROPVARIANT> {
        let mut answer = PROPVARIANT::default();
        unsafe { self.0.ReadMultiple(1, &property(id), &mut answer)? };
        Ok(answer)
    }

    fn number(&self, id: u32) -> Result<i32> {
        let answer = self.read(id)?;
        unsafe {
            let inner = &answer.Anonymous.Anonymous;
            if inner.vt == VT_I4 { Ok(inner.Anonymous.lVal) } else { Err(E_INVALIDARG.into()) }
        }
    }

    fn text(&self, id: u32) -> Result<BSTR> {
        let answer = self.read(id)?;
        unsafe {
            let inner = &answer.Anonymous.Anonymous;
            if inner.vt == VT_BSTR { Ok((*inner.Anonymous.bstrVal).clone()) } else { Err(E_INVALIDARG.into()) }
        }
    }

    fn set(&self, id: u32, number: i32) -> Result<()> {
        unsafe { self.0.WriteMultiple(1, &property(id), &value(VT_I4, PROPVARIANT_0_0_0 { lVal: number }), FIRST_PROPERTY) }
    }

    fn set_format(&self, mut format: GUID) -> Result<()> {
        // The value only points at the format, and must not try to free it.
        let value = ManuallyDrop::new(value(VT_CLSID, PROPVARIANT_0_0_0 { puuid: &mut format }));
        unsafe { self.0.WriteMultiple(1, &property(WIA_IPA_FORMAT), &*value, FIRST_PROPERTY) }
    }
}

/// Gets the pages while they are scanned, each into a file of its own.
#[implement(IWiaTransferCallback)]
struct Receiver {
    folder: PathBuf,
    /// How many pages have begun, those of an earlier round included.
    count: Arc<AtomicUsize>,
    cancel: Arc<AtomicBool>,
    writing: Mutex<Option<(PathBuf, AgileReference<IStream>)>>,
}

impl Receiver_Impl {
    /// A page has come completely, and gets its own name.
    fn finish(&self) {
        let Some((part, stream)) = self.writing.lock().unwrap_or_else(PoisonError::into_inner).take() else { return };
        // The stream may still hold the last bytes back.
        let _ = stream.resolve().and_then(|stream| unsafe { stream.Commit(STGC_DEFAULT) });
        let page = part.with_extension("");
        let copy = part.with_extension("copy");
        if !page.exists() && fs::copy(&part, &copy).is_ok_and(|size| size > 0) {
            let _ = fs::rename(copy, page);
        }
    }
}

impl IWiaTransferCallback_Impl for Receiver_Impl {
    fn TransferCallback(&self, _flags: i32, params: *const WiaTransferParams) -> Result<()> {
        if self.cancel.load(Ordering::Relaxed) {
            return Err(Error::from_hresult(S_FALSE));
        }
        if unsafe { params.as_ref() }.is_some_and(|params| params.lMessage as u32 == WIA_TRANSFER_MSG_END_OF_STREAM) {
            self.finish();
        }
        Ok(())
    }

    fn GetNextStream(&self, _flags: i32, _name: &BSTR, _full_name: &BSTR) -> Result<IStream> {
        self.finish();
        let number = self.count.fetch_add(1, Ordering::Relaxed) + 1;
        let path = self.folder.join(format!("page-{number:04}.jpg.{COMING}"));
        let mode = STGM_CREATE | STGM_WRITE | STGM_SHARE_DENY_NONE;
        let stream = unsafe { SHCreateStreamOnFileEx(&HSTRING::from(path.as_os_str()), mode.0, 0, true, None)? };
        *self.writing.lock().unwrap_or_else(PoisonError::into_inner) = Some((path, AgileReference::new(&stream)?));
        Ok(stream)
    }
}

/// The device itself and the part of it that scans.
struct Device {
    root: Item,
    source: IWiaItem2,
}

fn open(name: &HSTRING, feeder: bool) -> Result<Device> {
    unsafe {
        let manager: IWiaDevMgr2 = CoCreateInstance(&WiaDevMgr2, None, CLSCTX_LOCAL_SERVER)?;
        let devices = manager.EnumDeviceInfo(WIA_DEVINFO_ENUM_LOCAL as i32)?;
        let (mut all, mut same) = (Vec::new(), Vec::new());
        loop {
            let (mut found, mut count) = (None, 0);
            devices.Next(1, &mut found, &mut count)?;
            let Some(device) = found.filter(|_| count > 0).map(Item) else { break };
            let id = device.text(WIA_DIP_DEV_ID)?;
            if device.text(WIA_DIP_DEV_NAME).is_ok_and(|other| other[..] == name[..]) {
                same.push(id.clone());
            }
            all.push(id);
        }
        // Two scanners with one name can't be told apart here. The only one there is needs no name, which can differ
        // between the two services.
        let (([id], _) | (_, [id])) = (same.as_slice(), all.as_slice()) else { return Err(E_FAIL.into()) };
        let root = manager.CreateDevice(0, id)?;
        let wanted = if feeder { WIA_CATEGORY_FEEDER } else { WIA_CATEGORY_FLATBED };
        let parts = root.EnumChildItems(None)?;
        loop {
            let (mut found, mut count) = (None, 0);
            parts.Next(1, &mut found, &mut count)?;
            let source = found.filter(|_| count > 0).ok_or_else(|| Error::from_hresult(E_FAIL))?;
            if source.GetItemCategory()? == wanted {
                return Ok(Device { root: Item(root.cast()?), source });
            }
        }
    }
}

/// Tells the scanner what is wanted. Returns the resolution.
fn prepare(source: &Item, settings: &Settings) -> Result<i32> {
    source.set(WIA_IPA_DATATYPE, match settings.colour {
        Mode::Colour => WIA_DATA_COLOR,
        Mode::Grey => WIA_DATA_GRAYSCALE,
        Mode::Black => WIA_DATA_THRESHOLD,
    } as i32)?;
    // Some scanners only change the second one along with the first.
    source.set(WIA_IPS_XRES, settings.dpi as i32)?;
    let _ = source.set(WIA_IPS_YRES, settings.dpi as i32);
    let dpi = source.number(WIA_IPS_XRES)?;
    source.set_format(WiaImgFmt_JPEG)?;
    source.set(WIA_IPA_TYMED, TYMED_FILE.0)?;
    if settings.feeder {
        source.set(WIA_IPS_PAGES, 0)?;
        let _ = source.set(WIA_IPS_DOCUMENT_HANDLING_SELECT, if settings.both_sides { DUPLEX } else { FRONT_ONLY } as i32);
    }
    let size = settings.paper.size();
    // A scanner that finds the end of the paper by itself needs no more help.
    if size.is_none() && settings.feeder && source.set(WIA_IPS_PAGE_SIZE, WIA_PAGE_AUTO as i32).is_ok() {
        note("WIA: the scanner says it finds the end of the paper");
        return Ok(dpi);
    }
    // In thousandths of an inch.
    let most = |id| source.number(id).map(|most| most * dpi / 1000);
    let length = |millimetres: f32| (millimetres / 25.4 * dpi as f32) as i32;
    if let (Ok(width), Ok(height)) = (most(WIA_IPS_MAX_HORIZONTAL_SIZE), most(WIA_IPS_MAX_VERTICAL_SIZE)) {
        // A feeder can pull small paper in at any side, so it looks at the whole width.
        let across = size.filter(|_| !settings.feeder).map_or(width, |(across, _)| length(across).min(width));
        let down = size.map_or(height, |(_, down)| length(down).min(height));
        note(format!("WIA: asked for {across} x {down} of {width} x {height}"));
        for (id, number) in [(WIA_IPS_XPOS, 0), (WIA_IPS_YPOS, 0), (WIA_IPS_XEXTENT, across), (WIA_IPS_YEXTENT, down)] {
            let _ = source.set(id, number);
        }
        note(format!("WIA: got {} x {}", source.number(WIA_IPS_XEXTENT).unwrap_or(0), source.number(WIA_IPS_YEXTENT).unwrap_or(0)));
    }
    Ok(dpi)
}

/// What the thread that scans needs to know.
struct Work {
    name: HSTRING,
    settings: Settings,
    folder: PathBuf,
    count: Arc<AtomicUsize>,
    cancel: Arc<AtomicBool>,
    dpi: Arc<AtomicUsize>,
}

/// Scans until the feeder is empty or it is stopped. Returns whether there is more paper in the feeder.
fn receive(work: Work) -> Result<bool> {
    let device = open(&work.name, work.settings.feeder)?;
    let dpi = prepare(&Item(device.source.cast()?), &work.settings)?;
    work.dpi.store(dpi as usize, Ordering::Relaxed);
    let receiver: IWiaTransferCallback = Receiver { folder: work.folder, count: work.count, cancel: work.cancel, writing: Mutex::default() }.into();
    unsafe { device.source.cast::<IWiaTransfer>()?.Download(0, &receiver)? };
    Ok(work.settings.feeder && device.root.number(WIA_DPS_DOCUMENT_HANDLING_STATUS).is_ok_and(|status| status as u32 & FEED_READY != 0))
}

pub fn scan(settings: &Settings, stop: &Stop, pages: &mut Pages) -> Result<()> {
    let name = DeviceInformation::CreateFromIdAsync(&HSTRING::from(&settings.scanner))?.join()?.Name()?;
    let count = Arc::new(AtomicUsize::new(0));
    loop {
        let (cancel, dpi) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicUsize::new(0)));
        let work = Work { name: name.clone(), settings: settings.clone(), folder: Path::to_path_buf(pages.folder), count: count.clone(), cancel: cancel.clone(), dpi: dpi.clone() };
        let working = thread::spawn(move || {
            let begun = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            let done = receive(work);
            if begun.is_ok() {
                unsafe { CoUninitialize() };
            }
            done
        });
        while !working.is_finished() {
            pages.dpi = match dpi.load(Ordering::Relaxed) {
                0 => settings.dpi,
                dpi => dpi as u32,
            };
            if !cancel.load(Ordering::Relaxed) && pages.should_stop(stop) {
                cancel.store(true, Ordering::Relaxed);
            }
            pages.look(false);
            sleep(Duration::from_millis(200));
        }
        let done = working.join().unwrap_or_else(|_| Err(E_FAIL.into()));
        let stopped = cancel.load(Ordering::Relaxed);
        pages.look(true);
        match done {
            _ if stop.asked() => return Ok(()),
            // Ended at the end of the paper, and another page may be waiting.
            Ok(true) if stopped => {}
            Err(_) if stopped => return Ok(()),
            // After the last page a feeder can say that it is empty.
            Err(error) if error.code() == WIA_ERROR_PAPER_EMPTY && !pages.seen.is_empty() => return Ok(()),
            done => return done.map(|_| ()),
        }
    }
}
