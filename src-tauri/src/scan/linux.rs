//! Scanning with `scanimage`, the command of SANE.

use super::{Mode, Pages, Scanner, Settings, Stop};
use std::{io::{self, Read}, process::{Command, Stdio}, thread::sleep, time::Duration};

fn missing(error: io::Error) -> String {
    match error.kind() {
        io::ErrorKind::NotFound => "Scanning needs the program scanimage. Install sane-utils or sane-backends.".into(),
        _ => format!("The scanner could not be asked: {error}"),
    }
}

fn ask(args: &[&str]) -> Result<String, String> {
    let answer = Command::new("scanimage").args(args).env("LC_ALL", "C").output().map_err(missing)?;
    Ok(String::from_utf8_lossy(&answer.stdout).into_owned())
}

/// The values a scanner offers for an option, from a line such as `--source Flatbed|ADF [Flatbed]`.
fn values<'a>(options: &'a str, name: &str) -> Vec<&'a str> {
    let line = options.lines().find_map(|line| line.trim_start().strip_prefix(name)?.strip_prefix(' '));
    let line = line.map_or("", |line| line.rsplit_once(" [").map_or(line, |(values, _)| values));
    line.split('|').map(str::trim).filter(|value| !value.is_empty()).collect()
}

fn is_feeder(source: &str) -> bool {
    let source = source.to_lowercase();
    source.contains("adf") || source.contains("feeder") || source.contains("duplex")
}

fn describe(id: &str, name: &str, options: &str) -> Scanner {
    let sources = values(options, "--source");
    Scanner {
        id: id.into(),
        name: name.replace('_', " "),
        glass: sources.is_empty() || sources.iter().any(|source| !is_feeder(source)),
        feeder: sources.iter().any(|source| is_feeder(source)),
        both_sides: sources.iter().any(|source| source.to_lowercase().contains("duplex")),
    }
}

pub fn find() -> Result<Vec<Scanner>, String> {
    let found = ask(&["-f", "%d\t%v %m%n"])?;
    // Cameras are listed as v4l devices.
    let devices = found.lines().filter_map(|line| line.split_once('\t')).filter(|(id, _)| !id.starts_with("v4l:"));
    devices.map(|(id, name)| Ok(describe(id, name, &ask(&["-d", id, "-A"])?))).collect()
}

/// The resolution nearest to the wanted one, from `75|150|300dpi` or `50..1200dpi (in steps of 1)`.
fn nearest(offered: &[&str], wanted: u32) -> u32 {
    let number = |text: &str| text.chars().take_while(char::is_ascii_digit).collect::<String>().parse::<u32>().ok();
    if let [range] = offered && let Some((low, high)) = range.split_once("..") {
        return wanted.clamp(number(low).unwrap_or(wanted), number(high).unwrap_or(wanted).max(number(low).unwrap_or(wanted)));
    }
    offered.iter().filter_map(|value| number(value)).min_by_key(|value| value.abs_diff(wanted)).unwrap_or(wanted)
}

fn arguments(settings: &Settings, options: &str, first: usize) -> (Vec<String>, u32) {
    let mut args = vec!["-d".to_string(), settings.scanner.clone()];
    let mut choose = |name: &str, value: String| args.extend([name.to_string(), value]);
    let sources = values(options, "--source");
    let source = if settings.feeder {
        sources.iter().filter(|source| is_feeder(source)).min_by_key(|source| source.to_lowercase().contains("duplex") != settings.both_sides)
    } else {
        sources.iter().find(|source| !is_feeder(source))
    };
    if let Some(source) = source {
        choose("--source", source.to_string());
    }
    let wanted: &[&str] = match settings.colour {
        Mode::Colour => &["color"],
        Mode::Grey => &["gray", "grey"],
        Mode::Black => &["lineart", "black", "binary"],
    };
    if let Some(mode) = values(options, "--mode").iter().find(|mode| wanted.iter().any(|word| mode.to_lowercase().contains(word))) {
        choose("--mode", mode.to_string());
    }
    let resolutions = values(options, "--resolution");
    let dpi = nearest(&resolutions, settings.dpi);
    if !resolutions.is_empty() {
        choose("--resolution", dpi.to_string());
    }
    if let Some((width, height)) = settings.paper.size().filter(|_| !values(options, "-x").is_empty()) {
        // A feeder can pull small paper in at any side, so it looks at the whole width.
        if !settings.feeder {
            choose("-x", width.to_string());
        }
        choose("-y", height.to_string());
    }
    // JPEG has no black and white.
    let ending = if settings.colour == Mode::Black { "png" } else { "jpg" };
    choose("--format", if ending == "png" { "png" } else { "jpeg" }.into());
    args.push(format!("--batch=page-%04d.{ending}"));
    args.push(if settings.feeder { format!("--batch-start={first}") } else { "--batch-count=1".into() });
    (args, dpi)
}

pub fn scan(settings: &Settings, stop: &Stop, pages: &mut Pages) -> Result<(), String> {
    let options = ask(&["-d", &settings.scanner, "-A"])?;
    if options.is_empty() {
        return Err("The scanner does not answer. Is it on?".into());
    }
    loop {
        let (args, dpi) = arguments(settings, &options, pages.seen.len() + 1);
        pages.dpi = dpi;
        // When a page was ended early, another one may be waiting in the feeder.
        if !run(args, stop, pages)? || stop.asked() {
            return Ok(());
        }
        pages.look(true);
    }
}

/// Returns whether it was stopped at the end of the paper.
fn run(args: Vec<String>, stop: &Stop, pages: &mut Pages) -> Result<bool, String> {
    let mut work = Command::new("scanimage")
        .args(args)
        .current_dir(pages.folder)
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(missing)?;
    let mut stopped = false;
    let end = loop {
        if let Some(end) = work.try_wait().map_err(missing)? {
            break end;
        }
        if !stopped && pages.should_stop(stop) {
            stopped = true;
            // An interrupt lets scanimage tell the scanner to let go of the paper.
            let _ = Command::new("kill").args(["-INT", &work.id().to_string()]).status();
        }
        pages.look(false);
        sleep(Duration::from_millis(200));
    };
    if stopped || end.success() {
        return Ok(stopped);
    }
    let mut said = String::new();
    let _ = work.stderr.take().map(|mut errors| errors.read_to_string(&mut said));
    let reason = said.lines().rfind(|line| line.starts_with("scanimage: ")).and_then(|line| line.rsplit(": ").next()).unwrap_or("no reason given");
    Err(match reason {
        "Document feeder out of documents" => "There is no paper in the feeder.".into(),
        "Document feeder jammed" => "The paper is stuck in the scanner.".into(),
        "Scanner cover is open" => "The scanner's cover is open.".into(),
        "Device busy" => "The scanner is busy. Try again in a moment.".into(),
        reason => format!("The scan failed: {reason}"),
    })
}

#[cfg(test)]
mod tests {
    use super::{super::Paper, *};

    const OPTIONS: &str = "  Scan Mode:\n    --mode Lineart|Gray|Color [Gray]\n    --source Flatbed|ADF|ADF Duplex [Flatbed]\n    --resolution 75|150|300|600dpi [75]\n  Geometry:\n    -x 0..215.9mm [215.9]\n";

    fn settings(feeder: bool, both_sides: bool, colour: Mode, dpi: u32, paper: Paper) -> Settings {
        Settings { scanner: "x:1".into(), feeder, both_sides, colour, dpi, paper }
    }

    #[test]
    fn a_scanner_is_read_from_its_options() {
        let all = describe("x:1", "HP Office_Jet", OPTIONS);
        assert_eq!(all, Scanner { id: "x:1".into(), name: "HP Office Jet".into(), glass: true, feeder: true, both_sides: true });
        let plain = describe("x:1", "Old", "    --mode Color [Color]\n");
        assert!(plain.glass && !plain.feeder && !plain.both_sides);
    }

    #[test]
    fn settings_become_the_words_of_the_scanner() {
        let (args, dpi) = arguments(&settings(true, false, Mode::Grey, 200, Paper::A4), OPTIONS, 3);
        assert_eq!(args.join(" "), "-d x:1 --source ADF --mode Gray --resolution 150 -y 297 --format jpeg --batch=page-%04d.jpg --batch-start=3");
        assert_eq!(dpi, 150);
        let (args, _) = arguments(&settings(false, false, Mode::Black, 300, Paper::Fit), OPTIONS, 1);
        assert_eq!(args.join(" "), "-d x:1 --source Flatbed --mode Lineart --resolution 300 --format png --batch=page-%04d.png --batch-count=1");
        assert!(arguments(&settings(true, true, Mode::Colour, 300, Paper::Fit), OPTIONS, 1).0.contains(&"ADF Duplex".to_string()));
    }

    #[test]
    fn a_range_of_resolutions_is_kept_to() {
        assert_eq!(nearest(&["50..1200dpi (in steps of 1)"], 300), 300);
        assert_eq!(nearest(&["50..200dpi"], 300), 200);
        assert_eq!(nearest(&[], 300), 300);
    }
}
