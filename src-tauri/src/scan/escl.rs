//! Scanning over the network in the way phones do (eSCL, also called AirScan). The scanner sends a page while it scans
//! it, so the window can show it at once, and lets go of a page that is not needed any further.

use super::{COMING, Mode, Pages, Settings, Stop, note};
use std::{
    fs,
    io::{self, Read, Write},
    net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream, ToSocketAddrs, UdpSocket},
    sync::{Mutex, PoisonError},
    thread::sleep,
    time::{Duration, Instant},
};

/// A scanner that answered on the network.
#[derive(Clone, Debug, PartialEq)]
pub struct Device {
    pub address: SocketAddr,
    /// What the addresses of its pages begin with, mostly `/eSCL`.
    pub root: String,
    pub name: String,
}

#[derive(Debug)]
pub enum Failure {
    /// It can't be used this way, so another one may work.
    Unusable(String),
    /// The scanner says what is wrong.
    Told(String),
}

impl From<io::Error> for Failure {
    fn from(error: io::Error) -> Self { Self::Unusable(error.to_string()) }
}

/// The scanners found last.
static FOUND: Mutex<Vec<Device>> = Mutex::new(Vec::new());

/// Finds the one scanner on the network with the name Windows knows it by. Windows adds its own words to the name.
pub fn known(name: &str) -> Option<Device> {
    let plain = |name: &str| name.to_lowercase().chars().filter(|letter| letter.is_alphanumeric()).collect::<String>();
    let wanted = plain(name);
    let found = FOUND.lock().unwrap_or_else(PoisonError::into_inner);
    let mut same = found.iter().filter(|device| {
        let name = plain(&device.name);
        name.len() > 3 && (wanted.contains(&name) || name.contains(&wanted))
    });
    // Two of the same kind can't be told apart.
    same.next().filter(|_| same.next().is_none()).cloned()
}

const SERVICE: &str = "_uscan._tcp.local";
const MULTICAST: (Ipv4Addr, u16) = (Ipv4Addr::new(224, 0, 0, 251), 5353);
const PTR: u16 = 12;
const TXT: u16 = 16;
const SRV: u16 = 33;
const ANY: u16 = 255;

/// Asks the network for scanners and remembers those that answer.
pub fn discover() {
    let name = std::env::var("COMPUTERNAME").unwrap_or_default();
    // A computer with several networks asks in each of them.
    let mut sockets: Vec<UdpSocket> = (name.as_str(), 0)
        .to_socket_addrs()
        .into_iter()
        .flatten()
        .filter(|address| address.is_ipv4())
        .chain([SocketAddr::from((Ipv4Addr::UNSPECIFIED, 0))])
        .filter_map(|address| UdpSocket::bind(address).ok())
        .collect();
    sockets.retain(|socket| socket.set_nonblocking(true).is_ok());
    let mut found: Vec<Device> = Vec::new();
    let begun = Instant::now();
    let mut asked = 0;
    while begun.elapsed() < Duration::from_millis(2000) {
        // Asked twice, as such a question can get lost.
        if begun.elapsed() >= Duration::from_millis(700 * asked) && asked < 2 {
            asked += 1;
            for socket in &sockets {
                let _ = socket.send_to(&question(SERVICE, PTR), MULTICAST);
            }
        }
        let mut packet = [0; 9000];
        for socket in &sockets {
            while let Ok((size, from)) = socket.recv_from(&mut packet) {
                for answer in answers(&packet[..size]) {
                    match answer {
                        Answer::Device { port, root, name } => {
                            let device = Device { address: SocketAddr::new(from.ip(), port), root, name };
                            if !found.iter().any(|other| other.address == device.address) {
                                note(format!("network: {} at {}{}", device.name, device.address, device.root));
                                found.push(device);
                            }
                        }
                        Answer::Name(name) => {
                            let _ = socket.send_to(&question(&name, ANY), MULTICAST);
                        }
                    }
                }
            }
        }
        sleep(Duration::from_millis(20));
    }
    if found.is_empty() {
        note("network: no scanner answered");
    }
    *FOUND.lock().unwrap_or_else(PoisonError::into_inner) = found;
}

fn question(name: &str, kind: u16) -> Vec<u8> {
    let mut packet = vec![0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
    // The name of a device can have dots in it, but it stands before the name of the service.
    let (first, rest) = match name.strip_suffix(SERVICE) {
        Some(first) => (first.strip_suffix('.').unwrap_or(first), SERVICE),
        None => ("", name),
    };
    for part in Some(first).filter(|first| !first.is_empty()).into_iter().chain(rest.split('.')) {
        packet.push(part.len().min(63) as u8);
        packet.extend(part.bytes().take(63));
    }
    packet.push(0);
    packet.extend(kind.to_be_bytes());
    // The answer may come straight to this computer.
    packet.extend(0x8001_u16.to_be_bytes());
    packet
}

#[derive(Debug, PartialEq)]
enum Answer {
    Device { port: u16, root: String, name: String },
    /// Only the name of a device, which has to be asked for the rest.
    Name(String),
}

/// Reads what a scanner tells about itself. Anything that can't be read is left out.
fn answers(packet: &[u8]) -> Vec<Answer> {
    let (mut names, mut ports, mut texts) = (Vec::new(), Vec::new(), Vec::new());
    let mut read = || -> Option<()> {
        let count = |at: usize| Some(u16::from_be_bytes([*packet.get(at)?, *packet.get(at + 1)?]));
        let mut at = 12;
        for _ in 0..count(4)? {
            at = name_at(packet, at)?.1 + 4;
        }
        let records = usize::from(count(6)?) + usize::from(count(8)?) + usize::from(count(10)?);
        for _ in 0..records {
            let (name, next) = name_at(packet, at)?;
            let (kind, size) = (count(next)?, usize::from(count(next + 8)?));
            let data = next + 10;
            match kind {
                PTR if name.eq_ignore_ascii_case(SERVICE) => names.push(name_at(packet, data)?.0),
                SRV => ports.push((name, count(data + 4)?)),
                TXT => texts.push((name, packet.get(data..data + size)?)),
                _ => {}
            }
            at = data + size;
        }
        Some(())
    };
    let _ = read();
    names.extend(ports.iter().map(|(name, _)| name.clone()).filter(|name| name.ends_with(SERVICE)));
    names.sort();
    names.dedup();
    names.into_iter().map(|name| {
        let port = ports.iter().find(|(other, _)| *other == name).map(|(_, port)| *port);
        let text = texts.iter().find(|(other, _)| *other == name).map(|(_, text)| *text);
        let (Some(port), Some(text)) = (port, text) else { return Answer::Name(name) };
        let said = |key: &str| words(text).into_iter().find_map(|word| Some(word.split_once('=').filter(|(name, _)| name.eq_ignore_ascii_case(key))?.1.to_string()));
        let first = name.strip_suffix(SERVICE).unwrap_or(&name).trim_end_matches('.').to_string();
        let root = said("rs").unwrap_or_else(|| "eSCL".into());
        Answer::Device { port, root: format!("/{}", root.trim_matches('/')), name: said("ty").filter(|name| !name.is_empty()).unwrap_or(first) }
    }).collect()
}

/// The words of a TXT record, each with its length in front.
fn words(mut text: &[u8]) -> Vec<String> {
    let mut words = Vec::new();
    while let Some((&size, rest)) = text.split_first() {
        let (word, next) = rest.split_at(rest.len().min(size.into()));
        words.push(String::from_utf8_lossy(word).into_owned());
        text = next;
    }
    words
}

/// Reads a name, which can go on at an earlier place of the packet. Returns where the next thing begins.
fn name_at(packet: &[u8], mut at: usize) -> Option<(String, usize)> {
    let (mut parts, mut end) = (Vec::new(), None);
    // Names that point at each other would never end.
    for _ in 0..64 {
        let size = usize::from(*packet.get(at)?);
        if size == 0 {
            return Some((parts.join("."), end.unwrap_or(at + 1)));
        }
        if size >= 0xc0 {
            end = end.or(Some(at + 2));
            at = (size & 0x3f) << 8 | usize::from(*packet.get(at + 1)?);
        } else {
            parts.push(String::from_utf8_lossy(packet.get(at + 1..at + 1 + size)?).into_owned());
            at += 1 + size;
        }
    }
    None
}

/// What is in the first of these elements, whatever its prefix.
fn element<'a>(xml: &'a str, name: &str) -> Option<&'a str> {
    let mut rest = xml;
    loop {
        let (_, after) = rest.split_once('<')?;
        rest = after;
        let (tag, inside) = after.split_once('>')?;
        let full = tag.split_whitespace().next().unwrap_or("");
        if full.starts_with('/') || full.rsplit(':').next() != Some(name) {
            continue;
        }
        return Some(inside.split_once(&format!("</{full}>"))?.0);
    }
}

struct Reply {
    status: u16,
    headers: String,
    stream: TcpStream,
    /// What was read beyond the headers.
    ahead: Vec<u8>,
}

/// How long a scanner may be silent. A page can take a while to begin.
const PATIENCE: Duration = Duration::from_secs(90);

impl Reply {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.lines().find_map(|line| Some(line.split_once(':').filter(|(key, _)| key.eq_ignore_ascii_case(name))?.1.trim()))
    }

    /// Reads on. Calls `wait` again and again, which can end it by returning false. Returns nought at the end.
    fn read(&mut self, buffer: &mut [u8], wait: &mut dyn FnMut() -> bool) -> io::Result<usize> {
        if !self.ahead.is_empty() {
            let size = buffer.len().min(self.ahead.len());
            buffer[..size].copy_from_slice(&self.ahead[..size]);
            self.ahead.drain(..size);
            return Ok(size);
        }
        let since = Instant::now();
        loop {
            match self.stream.read(buffer) {
                Err(error) if matches!(error.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut) => {
                    if !wait() || since.elapsed() > PATIENCE {
                        return Err(io::ErrorKind::TimedOut.into());
                    }
                }
                Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
                done => return done,
            }
        }
    }

    /// Hands on the body bit by bit as it comes. Stops when `take` returns false.
    fn body(&mut self, take: &mut dyn FnMut(&[u8]) -> io::Result<bool>, wait: &mut dyn FnMut() -> bool) -> io::Result<()> {
        let chunked = self.header("Transfer-Encoding").is_some_and(|value| value.to_lowercase().contains("chunked"));
        let mut left = self.header("Content-Length").and_then(|value| value.parse::<usize>().ok());
        let mut buffer = [0; 16 * 1024];
        loop {
            if chunked && left.unwrap_or(0) == 0 {
                // Each piece has its size in front, on a line of its own.
                let mut line = self.line(wait)?;
                if left.is_some() {
                    line = self.line(wait)?;
                }
                let size = usize::from_str_radix(line.split(';').next().unwrap_or("").trim(), 16).map_err(|_| io::Error::from(io::ErrorKind::InvalidData))?;
                left = Some(size);
            }
            if left == Some(0) {
                return Ok(());
            }
            let most = left.unwrap_or(buffer.len()).min(buffer.len());
            let size = self.read(&mut buffer[..most], wait)?;
            if size == 0 {
                return if left.is_some() { Err(io::ErrorKind::UnexpectedEof.into()) } else { Ok(()) };
            }
            left = left.map(|left| left - size);
            if !take(&buffer[..size])? {
                return Ok(());
            }
        }
    }

    fn line(&mut self, wait: &mut dyn FnMut() -> bool) -> io::Result<String> {
        let mut line = Vec::new();
        let mut byte = [0];
        while line.len() < 1024 && self.read(&mut byte, wait)? > 0 && byte[0] != b'\n' {
            line.push(byte[0]);
        }
        Ok(String::from_utf8_lossy(&line).trim().to_string())
    }

    fn text(mut self) -> io::Result<String> {
        let mut text = Vec::new();
        self.body(&mut |bytes| { text.extend(bytes); Ok(text.len() < 1 << 20) }, &mut || true)?;
        Ok(String::from_utf8_lossy(&text).into_owned())
    }
}

fn ask(address: SocketAddr, method: &str, path: &str, body: &str, wait: &mut dyn FnMut() -> bool) -> io::Result<Reply> {
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(4))?;
    stream.set_read_timeout(Some(Duration::from_millis(200)))?;
    stream.set_write_timeout(Some(Duration::from_secs(10)))?;
    let host = match address.ip() {
        IpAddr::V4(ip) => ip.to_string(),
        IpAddr::V6(ip) => format!("[{ip}]"),
    };
    let about = if body.is_empty() { String::new() } else { format!("Content-Type: text/xml\r\nContent-Length: {}\r\n", body.len()) };
    stream.write_all(format!("{method} {path} HTTP/1.1\r\nHost: {host}:{}\r\nConnection: close\r\n{about}\r\n{body}", address.port()).as_bytes())?;
    let mut reply = Reply { status: 0, headers: String::new(), stream, ahead: Vec::new() };
    let (mut got, mut buffer) = (Vec::new(), [0; 4096]);
    let end = loop {
        if let Some(end) = got.windows(4).position(|bytes| bytes == b"\r\n\r\n") {
            break end;
        }
        let size = reply.read(&mut buffer, wait)?;
        if size == 0 || got.len() > 64 * 1024 {
            return Err(io::ErrorKind::InvalidData.into());
        }
        got.extend(&buffer[..size]);
    };
    reply.headers = String::from_utf8_lossy(&got[..end]).into_owned();
    reply.ahead = got.split_off(end + 4);
    reply.status = reply.headers.split_whitespace().nth(1).and_then(|status| status.parse().ok()).unwrap_or(0);
    Ok(reply)
}

fn get(device: &Device, page: &str) -> Result<String, Failure> {
    let reply = ask(device.address, "GET", &format!("{}/{page}", device.root), "", &mut || true)?;
    if reply.status != 200 {
        return Err(Failure::Unusable(format!("{page} answered {}", reply.status)));
    }
    Ok(reply.text()?)
}

/// What the scanner is told to do, and the resolution it will use.
fn order(settings: &Settings, capabilities: &str) -> (String, u32) {
    let feeder = element(capabilities, "Adf").filter(|_| settings.feeder);
    let both = feeder.and_then(|feeder| element(feeder, "AdfDuplexInputCaps")).filter(|_| settings.both_sides);
    let source = both.or(feeder).or_else(|| element(capabilities, "Platen")).unwrap_or(capabilities);
    let number = |name: &str| element(source, name).and_then(|value| value.trim().parse::<u32>().ok());
    // In three hundredths of an inch.
    let length = |millimetres: f32| (millimetres / 25.4 * 300.0) as u32;
    let (width, height) = (number("MaxWidth").unwrap_or(2550), number("MaxHeight").unwrap_or(3508));
    let size = settings.paper.size();
    // A feeder can pull small paper in at any side, so it looks at the whole width.
    let across = size.filter(|_| !settings.feeder).map_or(width, |(across, _)| length(across).min(width));
    let down = size.map_or(height, |(_, down)| length(down).min(height));
    let offered = source.split('<').filter_map(|part| part.split_once('>')).filter(|(tag, _)| tag.ends_with(":XResolution")).filter_map(|(_, value)| value.trim().parse::<u32>().ok());
    let dpi = offered.min_by_key(|dpi| dpi.abs_diff(settings.dpi)).unwrap_or(settings.dpi);
    // Black and white can't be sent as JPEG. The window can do that much better afterwards.
    let colour = if settings.colour == Mode::Colour { "RGB24" } else { "Grayscale8" };
    let duplex = if feeder.is_some() { format!("<scan:Duplex>{}</scan:Duplex>", both.is_some()) } else { String::new() };
    let source = if feeder.is_some() { "Feeder" } else { "Platen" };
    let order = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<scan:ScanSettings xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03" xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm"><pwg:Version>2.0</pwg:Version><scan:Intent>Document</scan:Intent><pwg:ScanRegions><pwg:ScanRegion><pwg:Height>{down}</pwg:Height><pwg:ContentRegionUnits>escl:ThreeHundredthsOfInches</pwg:ContentRegionUnits><pwg:Width>{across}</pwg:Width><pwg:XOffset>0</pwg:XOffset><pwg:YOffset>0</pwg:YOffset></pwg:ScanRegion></pwg:ScanRegions><pwg:InputSource>{source}</pwg:InputSource>{duplex}<scan:ColorMode>{colour}</scan:ColorMode><scan:XResolution>{dpi}</scan:XResolution><scan:YResolution>{dpi}</scan:YResolution><pwg:DocumentFormat>image/jpeg</pwg:DocumentFormat></scan:ScanSettings>"#
    );
    (order, dpi)
}

/// Fails when the scanner says that it can't scan now.
fn check(status: &str, feeder: bool) -> Result<(), Failure> {
    let told = |text: &str| Err(Failure::Told(text.into()));
    match element(status, "AdfState").filter(|_| feeder) {
        Some("ScannerAdfEmpty") => return told("There is no paper in the feeder."),
        Some("ScannerAdfJam" | "ScannerAdfMispick" | "ScannerAdfMultipickDetected") => return told("The paper is stuck in the scanner."),
        Some("ScannerAdfHatchOpen") => return told("The scanner's cover is open."),
        _ => {}
    }
    match element(status, "State") {
        Some("Processing" | "Testing") => told("The scanner is busy. Try again in a moment."),
        _ => Ok(()),
    }
}

/// How a page came.
enum Came {
    Whole,
    /// It was ended where the paper ends, or by the person.
    Ended,
    /// There is no further page.
    None,
}

pub fn scan(device: &Device, settings: &Settings, stop: &Stop, pages: &mut Pages) -> Result<(), Failure> {
    let capabilities = get(device, "ScannerCapabilities")?;
    let (order, dpi) = order(settings, &capabilities);
    pages.dpi = dpi;
    check(&get(device, "ScannerStatus")?, settings.feeder)?;
    let mut count = 0;
    loop {
        let reply = ask(device.address, "POST", &format!("{}/ScanJobs", device.root), &order, &mut || !stop.asked())?;
        note(format!("network: job answered {}", reply.status));
        let job = reply.header("Location").filter(|_| reply.status == 201).map(path_of);
        let job = job.ok_or_else(|| Failure::Unusable(format!("the job answered {}", reply.status)))?;
        let ended = loop {
            let came = page(device, &job, &format!("page-{:04}.jpg", count + 1), stop, pages);
            match came {
                Ok(Came::Whole) => count += 1,
                Ok(Came::None) => break false,
                Ok(Came::Ended) => {
                    count += 1;
                    break true;
                }
                Err(error) => {
                    let _ = ask(device.address, "DELETE", &job, "", &mut || true);
                    return Err(error);
                }
            }
        };
        if ended {
            let done = ask(device.address, "DELETE", &job, "", &mut || true);
            note(format!("network: page ended early, answered {}", done.map_or(0, |reply| reply.status)));
        }
        pages.look(true);
        if !ended || stop.asked() || !settings.feeder || !is_loaded(device) {
            return Ok(());
        }
    }
}

/// Whether more paper waits in the feeder, once the scanner has let go of the last page.
fn is_loaded(device: &Device) -> bool {
    let since = Instant::now();
    while since.elapsed() < Duration::from_secs(20) {
        sleep(Duration::from_millis(500));
        let Ok(status) = get(device, "ScannerStatus") else { return false };
        if element(&status, "State") == Some("Idle") {
            return element(&status, "AdfState") == Some("ScannerAdfLoaded");
        }
    }
    false
}

/// The path of an address that can be whole or only a path.
fn path_of(location: &str) -> String {
    let path = location.split_once("://").map_or(location, |(_, rest)| rest.find('/').map_or("/", |at| &rest[at..]));
    path.trim_end_matches('/').to_string()
}

/// Gets one page into a file that grows while it comes.
fn page(device: &Device, job: &str, name: &str, stop: &Stop, pages: &mut Pages) -> Result<Came, Failure> {
    let since = Instant::now();
    let mut reply = loop {
        let reply = ask(device.address, "GET", &format!("{job}/NextDocument"), "", &mut || !stop.asked());
        if stop.asked() {
            return Ok(Came::Ended);
        }
        let reply = reply?;
        match reply.status {
            200 => break reply,
            404 | 410 => return Ok(Came::None),
            // The page is not ready yet.
            503 if since.elapsed() < PATIENCE => sleep(Duration::from_secs(1)),
            status => return Err(Failure::Unusable(format!("the page answered {status}"))),
        }
    };
    let part = pages.folder.join(format!("{name}.{COMING}"));
    let mut file = fs::File::create(&part)?;
    let mut ended = false;
    let mut looked = Instant::now();
    let pages = std::cell::RefCell::new(pages);
    let done = reply.body(
        &mut |bytes| {
            file.write_all(bytes)?;
            if looked.elapsed() >= Duration::from_millis(150) {
                looked = Instant::now();
                let mut pages = pages.borrow_mut();
                pages.look(false);
                ended = pages.should_stop(stop);
            }
            Ok(!ended)
        },
        &mut || !stop.asked(),
    );
    if ended {
        return Ok(Came::Ended);
    }
    if stop.asked() {
        pages.borrow_mut().should_stop(stop);
        return Ok(Came::Ended);
    }
    done?;
    drop(file);
    fs::rename(&part, pages.borrow().folder.join(name))?;
    Ok(Came::Whole)
}

#[cfg(test)]
mod tests {
    use super::{super::{Page, Paper}, *};
    use std::{net::TcpListener, path::PathBuf, sync::{Arc, atomic::{AtomicUsize, Ordering}}, thread};

    const CAPABILITIES: &str = "<scan:ScannerCapabilities><scan:Adf><scan:AdfSimplexInputCaps><scan:MaxWidth>2550</scan:MaxWidth><scan:MaxHeight>4200</scan:MaxHeight><scan:DiscreteResolution><scan:XResolution>200</scan:XResolution></scan:DiscreteResolution><scan:DiscreteResolution><scan:XResolution>300</scan:XResolution></scan:DiscreteResolution></scan:AdfSimplexInputCaps></scan:Adf></scan:ScannerCapabilities>";

    fn settings(paper: Paper) -> Settings {
        Settings { scanner: String::new(), feeder: true, both_sides: false, colour: Mode::Colour, dpi: 250, paper }
    }

    #[test]
    fn the_order_fits_the_scanner() {
        let (text, dpi) = order(&settings(Paper::A6), CAPABILITIES);
        assert_eq!((element(&text, "Height"), element(&text, "Width"), dpi), (Some("1748"), Some("2550"), 200));
        assert_eq!((element(&text, "InputSource"), element(&text, "Duplex"), element(&text, "ColorMode")), (Some("Feeder"), Some("false"), Some("RGB24")));
        assert_eq!(element(&order(&settings(Paper::Fit), CAPABILITIES).0, "Height"), Some("4200"));
        // One without a feeder scans from what it has.
        assert_eq!(element(&order(&settings(Paper::Fit), "<Platen><MaxWidth>9</MaxWidth></Platen>").0, "InputSource"), Some("Platen"));
    }

    #[test]
    fn an_answer_from_the_network_is_read() {
        let mut packet = vec![0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 2];
        let service = |packet: &mut Vec<u8>| {
            for part in SERVICE.split('.') {
                packet.push(part.len() as u8);
                packet.extend(part.bytes());
            }
            packet.push(0);
        };
        service(&mut packet);
        packet.extend([0, 12, 0, 1, 0, 0, 0, 9, 0, 11]);
        // "HP v1.2 b", then on at the name of the service.
        let name = packet.len() as u8;
        packet.extend([8]);
        packet.extend(b"HP v1.2b");
        packet.extend([0xc0, 12]);
        assert_eq!(answers(&packet), [Answer::Name(format!("HP v1.2b.{SERVICE}"))]);
        packet.extend([0xc0, name, 0, 33, 0, 1, 0, 0, 0, 9, 0, 8, 0, 0, 0, 0, 0x1f, 0x90, 0xc0, 12]);
        packet.extend([0xc0, name, 0, 16, 0, 1, 0, 0, 0, 9, 0, 23, 7]);
        packet.extend(b"rs=eSCL");
        packet.extend([14]);
        packet.extend(b"ty=HP DeskJet ");
        assert_eq!(answers(&packet), [Answer::Device { port: 8080, root: "/eSCL".into(), name: "HP DeskJet ".into() }]);
        for size in 0..packet.len() {
            answers(&packet[..size]);
        }
        let asked = question(&format!("HP v1.2b.{SERVICE}"), ANY);
        assert_eq!(name_at(&asked, 12).unwrap().0, format!("HP v1.2b.{SERVICE}"));
    }

    /// A scanner with this much paper in it. It sends a page in ten pieces, the last eight only slowly.
    fn pretend(paper: usize) -> (Device, Arc<AtomicUsize>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let device = Device { address: listener.local_addr().unwrap(), root: "/eSCL".into(), name: "Pretend".into() };
        let sent = Arc::new(AtomicUsize::new(0));
        let pieces = sent.clone();
        thread::spawn(move || {
            let (mut left, mut busy) = (paper, true);
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut asked = [0; 4096];
                let size = stream.read(&mut asked).unwrap();
                let asked = String::from_utf8_lossy(&asked[..size]).into_owned();
                let mut say = |status: &str, body: &str| drop(stream.write_all(format!("HTTP/1.1 {status}\r\nLocation: http://pretend.local/eSCL/ScanJobs/7\r\nContent-Length: {}\r\n\r\n{body}", body.len()).as_bytes()));
                let state = if left > 0 { "ScannerAdfLoaded" } else { "ScannerAdfEmpty" };
                match asked.split_whitespace().nth(1).unwrap() {
                    "/eSCL/ScannerCapabilities" => say("200 OK", CAPABILITIES),
                    "/eSCL/ScannerStatus" => say("200 OK", &format!("<pwg:State>Idle</pwg:State><scan:AdfState>{state}</scan:AdfState>")),
                    "/eSCL/ScanJobs" => say("201 Created", ""),
                    "/eSCL/ScanJobs/7" => say("200 OK", ""),
                    _ if busy => {
                        busy = false;
                        say("503 Service Unavailable", "");
                    }
                    _ if left == 0 => say("404 Not Found", ""),
                    _ => {
                        left -= 1;
                        let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n");
                        for piece in 0..10 {
                            if stream.write_all(b"5\r\nabcde\r\n").is_err() {
                                break;
                            }
                            pieces.fetch_add(1, Ordering::Relaxed);
                            thread::sleep(Duration::from_millis(if piece < 2 { 1 } else { 200 }));
                        }
                        let _ = stream.write_all(b"0\r\n\r\n");
                    }
                }
            }
        });
        (device, sent)
    }

    fn folder(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("umbra-escl-{name}-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn pages_come_bit_by_bit_until_the_feeder_is_empty() {
        let (device, _) = pretend(2);
        let folder = folder("whole");
        let mut given = Vec::new();
        let mut give = |page: Page| given.push((page.path.file_name().unwrap().to_string_lossy().into_owned(), page.coming));
        let mut pages = Pages { folder: &folder, dpi: 0, seen: Vec::new(), told: 0, give: &mut give };
        scan(&device, &settings(Paper::Fit), &Stop::default(), &mut pages).unwrap();
        assert_eq!(pages.dpi, 200);
        assert_eq!(fs::read(folder.join("page-0002.jpg")).unwrap().len(), 50);
        let _ = fs::remove_dir_all(&folder);
        assert!(given.iter().filter(|(name, coming)| name == "page-0001.jpg.part" && coming.is_some()).count() > 3);
        assert_eq!(given.iter().filter(|(_, coming)| coming.is_none()).map(|(name, _)| name.as_str()).collect::<Vec<_>>(), ["page-0001.jpg", "page-0002.jpg"]);
    }

    #[test]
    fn a_page_ends_where_the_paper_ends_and_the_next_one_follows() {
        let (device, sent) = pretend(2);
        let folder = folder("ended");
        let stop = Stop::default();
        let mut whole = 0;
        let mut give = |page: Page| match page.coming {
            Some(size) if size >= 20 => stop.end(Some(page.path)),
            Some(_) => {}
            None => whole += 1,
        };
        let mut pages = Pages { folder: &folder, dpi: 0, seen: Vec::new(), told: 0, give: &mut give };
        scan(&device, &settings(Paper::Fit), &stop, &mut pages).unwrap();
        let first = fs::read(folder.join("page-0001.jpg")).unwrap();
        let _ = fs::remove_dir_all(&folder);
        assert!(first.len() < 50 && first.ends_with(&[0xff, 0xd9]));
        assert_eq!(whole, 2);
        assert!(sent.load(Ordering::Relaxed) < 20);
    }

    #[test]
    fn an_empty_feeder_is_told() {
        let (device, _) = pretend(0);
        let folder = folder("empty");
        let mut give = |_: Page| {};
        let mut pages = Pages { folder: &folder, dpi: 0, seen: Vec::new(), told: 0, give: &mut give };
        let done = scan(&device, &settings(Paper::Fit), &Stop::default(), &mut pages);
        let _ = fs::remove_dir_all(&folder);
        assert!(matches!(done, Err(Failure::Told(text)) if text.contains("no paper")));
    }

    #[test]
    fn a_scanner_is_known_by_its_name_when_there_is_only_one() {
        let device = |name: &str, port| Device { address: SocketAddr::from((Ipv4Addr::LOCALHOST, port)), root: "/eSCL".into(), name: name.into() };
        *FOUND.lock().unwrap() = vec![device("HP DeskJet 3700 series", 1), device("Canon TS", 2), device("Canon TS", 3)];
        assert_eq!(known("HP DeskJet 3700 series [12AB34] (NET)").unwrap().address.port(), 1);
        assert!(known("Canon TS").is_none());
        assert!(known("Epson").is_none());
    }
}
