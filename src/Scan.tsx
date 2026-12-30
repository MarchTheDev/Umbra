import { Check, RefreshCw, ScanLine, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Adjust } from "./Adjust";
import { api, diskUrl, type ScannedPage, type Scanner, type ScanSettings, type Snapshot } from "./api";
import { NO_FILTERS } from "./filters";
import { counted, INBOX, nameOf } from "./library";
import { spin, turnBetween, useMark } from "./motion";
import { comingPage, draw, encode, isUnchanged, loadPicture, paperIn, turned, UNCHANGED, type PictureEdit } from "./pictures";
import type { PagePicture } from "./pdfPages";
import { Select } from "./Select";
import { Sheets } from "./Sheets";
import type { NewFile } from "./toolbox";
import { Past, useUndoKey } from "./undo";

interface Props {
  library: Snapshot;
  /** Where the scan goes when no other folder is chosen. */
  folder: string;
  onChanged: (changed: boolean) => void;
  onSave: (files: NewFile[], folder: string, tags: string[]) => Promise<string | void>;
  onClose: () => void;
}

interface Sheet {
  id: string;
  url: string;
  dpi: number;
  /** A small copy to look at. The full picture is read again when it is saved. */
  small: HTMLCanvasElement;
  edit: PictureEdit;
}

type Kept = Omit<ScanSettings, "scanner"> & { scanner?: string; photo: boolean };
const USUAL: Kept = { photo: false, feeder: true, bothSides: false, colour: "colour", dpi: 300, paper: "fit" };

function rememberedSettings(): Kept {
  try {
    return { ...USUAL, ...JSON.parse(localStorage.getItem("scan") ?? "{}") };
  } catch {
    return USUAL;
  }
}

function today(): string {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

export function Scan({ library, folder, onChanged, onSave, onClose }: Props) {
  const kinds = useRef<HTMLDivElement>(null);
  useMark(kinds, '[aria-pressed="true"]');
  const [scanners, setScanners] = useState<Scanner[] | null>(null);
  const [settings, setSettings] = useState(rememberedSettings);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [coming, setComing] = useState<{ canvas: HTMLCanvasElement; share: number } | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [name, setName] = useState(() => `Scan ${today()}`);
  const [target, setTarget] = useState(folder);
  const [tags, setTags] = useState<string[]>([]);
  const here = useRef(true);
  const count = useRef(0);

  const past = useRef(new Past<Sheet[]>());
  const changeSheets = (next: Sheet[], group?: string) => {
    past.current.keep(sheets, group);
    setSheets(next);
  };
  useUndoKey(() => {
    const before = past.current.back();
    if (before) setSheets(before);
  });

  const set = (change: Partial<Kept>) => setSettings((now) => ({ ...now, ...change }));
  useEffect(() => localStorage.setItem("scan", JSON.stringify(settings)), [settings]);
  useEffect(() => onChanged(sheets.length > 0 || scanning), [sheets.length, scanning]);

  const look = () => {
    setScanners(null);
    setProblem("");
    api.findScanners().then(
      (found) => here.current && setScanners(found),
      (error: unknown) => {
        if (!here.current) return;
        setScanners([]);
        setProblem(String(error));
      },
    );
  };
  useEffect(() => {
    here.current = true;
    look();
    return () => {
      here.current = false;
      void api.stopScan().then(api.clearScans);
    };
  }, []);

  const scanner = scanners?.find((one) => one.id === settings.scanner) ?? scanners?.[0];
  const feeder = !!scanner?.feeder && (settings.feeder || !scanner.glass);

  /** Shows a page while it comes, and ends it once the paper has gone by. */
  const watch = async ({ path, dpi, coming: size }: ScannedPage, end: boolean) => {
    const page = await comingPage(`${diskUrl(path)}?size=${size}`, dpi);
    if (!page || !here.current) return;
    setComing(page);
    if (end && page.ended) await api.endPage(path);
  };
  const add = async ({ path, dpi }: ScannedPage, fit: boolean) => {
    const url = diskUrl(path);
    const { picture } = await loadPicture(url);
    const small = draw(picture, UNCHANGED, 1600);
    picture.close();
    const corners = paperIn(small, fit);
    count.current += 1;
    const sheet = { id: `sheet-${count.current}`, url, dpi, small, edit: { ...UNCHANGED, corners, filters: settings.colour === "black" ? { ...NO_FILTERS, filter: "black" as const } : NO_FILTERS } };
    if (!here.current) return;
    setComing(null);
    setSheets((now) => [...now, sheet]);
    // A page that was scanned stays, whatever is taken back.
    past.current.each((before) => [...before, sheet]);
  };
  const scan = async () => {
    if (!scanner) return;
    setScanning(true);
    setProblem("");
    // Pages are read one after the other, so they stay in the order they came.
    let reading = Promise.resolve();
    let watching = false;
    const fit = settings.paper === "fit";
    try {
      await api.scan({ scanner: scanner.id, feeder, bothSides: feeder && scanner.bothSides && settings.bothSides, colour: settings.colour, dpi: settings.dpi, paper: settings.paper }, (page) => {
        if (page.coming !== null) {
          // Looking takes a moment, and what came meanwhile is seen the next time.
          if (watching) return;
          watching = true;
          reading = reading.then(() => watch(page, feeder && fit && !settings.photo)).catch(() => undefined).finally(() => { watching = false; });
          return;
        }
        // A feeder looks at its whole width, however small the paper is.
        reading = reading.then(() => add(page, fit || feeder)).catch(() => setProblem("A page could not be read"));
      });
      await reading;
    } catch (error) {
      await reading;
      setProblem(String(error));
    }
    setComing(null);
    setScanning(false);
  };

  const finished = async ({ url, dpi, edit }: Sheet): Promise<PagePicture> => {
    const { picture, file } = await loadPicture(url);
    try {
      // Black and white takes far less room as PNG.
      const type = file.type === "image/jpeg" && edit.filters.filter !== "black" ? "image/jpeg" : "image/png";
      const same = isUnchanged(edit) && file.type === type;
      return { type, dpi, bytes: same ? new Uint8Array(await file.arrayBuffer()) : await encode(draw(picture, edit), type) };
    } finally {
      picture.close();
    }
  };
  const save = async () => {
    setSaving(true);
    setProblem("");
    try {
      const pages: PagePicture[] = [];
      for (const sheet of sheets) pages.push(await finished(sheet));
      const files = settings.photo
        ? pages.map(({ bytes, type }, index) => ({ bytes, name: `${name.trim()}${pages.length > 1 ? ` ${index + 1}` : ""}.${type === "image/png" ? "png" : "jpg"}` }))
        : [{ name: `${name.trim()}.pdf`, bytes: await (await import("./pdfPages")).fromPictures(pages) }];
      const text = await onSave(files, target, tags);
      if (text) setProblem(text);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
    if (here.current) setSaving(false);
  };

  const change = (id: string, edit: PictureEdit, group?: string) => changeSheets(sheets.map((sheet) => (sheet.id === id ? { ...sheet, edit } : sheet)), group);
  const cutting = sheets.find((sheet) => sheet.id === opened);
  const folders = library.entries.filter((entry) => entry.folder && entry.path !== INBOX);
  const status = scanning ? "Scanning..." : sheets.length ? counted(sheets.length, "page") : scanners === null ? "Looking for scanners..." : "";

  return (
    <section className={`scan${cutting ? " is-changing" : ""}`} aria-label="Scan">
      <div className="scan-main">
        <div className="viewer-bar">
          <h1>{cutting ? `Page ${sheets.indexOf(cutting) + 1}` : "Scan"}</h1>
          {!cutting && <p className="scan-status" role="status">{status}</p>}
          {cutting && <button type="button" className="button is-main" onClick={() => setOpened(null)}><Check size={16} aria-hidden="true" />Done</button>}
          {!cutting && <button type="button" className="icon-button" title="Close" aria-label="Close" onClick={onClose}><X size={19} /></button>}
        </div>
        {cutting ? (
          <Adjust
            picture={cutting.small}
            edit={cutting.edit}
            onChange={(edit, group) => change(cutting.id, edit, group && `${group} ${cutting.id}`)}
            onFilterAll={sheets.length > 1 ? () => changeSheets(sheets.map((sheet) => ({ ...sheet, edit: { ...sheet.edit, filters: cutting.edit.filters } }))) : undefined}
          />
        ) : sheets.length ? (
          <>
            <p className="sheets-hint">Click a page to change its borders, angle or filter. Drag pages to put them in order.</p>
            <div className="sheets-scroll">
              <Sheets pages={sheets} show={(sheet) => <Small sheet={sheet} />} onChange={changeSheets} onTurn={(sheet) => change(sheet.id, turned(sheet.edit))} onOpen={(sheet) => setOpened(sheet.id)} canBeEmpty>
                {coming && <li className="sheet"><div className="sheet-picture"><Coming {...coming} /></div></li>}
              </Sheets>
            </div>
          </>
        ) : coming ? (
          <div className="scan-stage"><Coming {...coming} /></div>
        ) : (
          <div className="empty">
            <ScanLine size={44} strokeWidth={1.4} aria-hidden="true" />
            <strong>{scanning ? "The first page is on its way" : scanners?.length === 0 ? "No scanner found" : "Put your pages in the scanner"}</strong>
            <span>{scanning ? "This can take half a minute." : scanners?.length === 0 ? "Turn it on, check its cable or network, then look again." : "They appear here, ready to crop, turn and put in order."}</span>
          </div>
        )}
      </div>

      {!cutting && <form className="details scan-side" onSubmit={(event) => { event.preventDefault(); if (sheets.length && !saving && !scanning && name.trim()) void save(); }}>
        <div ref={kinds} className="choice" role="group" aria-label="What you scan">
          <button type="button" aria-pressed={!settings.photo} onClick={() => set({ photo: false, dpi: 300 })}>Document</button>
          <button type="button" aria-pressed={settings.photo} onClick={() => set({ photo: true, colour: "colour", dpi: 600 })}>Photo</button>
        </div>
        <div className="scan-field">
          <h3>Scanner</h3>
          <div className="scan-row">
            <Select label="Scanner" value={scanner?.id ?? ""} options={(scanners ?? []).map(({ id, name }) => ({ value: id, label: name }))} empty={scanners ? "None found" : "Looking..."} disabled={scanning} onChange={(id) => set({ scanner: id })} />
            <button type="button" className="icon-button has-edge" title="Look again" aria-label="Look for scanners again" disabled={!scanners || scanning} onClick={look}><RefreshCw size={16} /></button>
          </div>
        </div>
        {scanner?.glass && scanner.feeder && <Choice label="Pages from" value={feeder ? "feeder" : "glass"} options={{ glass: "Glass", feeder: "Feeder" }} onChange={(value) => set({ feeder: value === "feeder" })} />}
        {feeder && scanner?.bothSides && <label className="scan-check"><input type="checkbox" checked={settings.bothSides} onChange={(event) => set({ bothSides: event.target.checked })} />Scan both sides</label>}
        <div>
          <Choice label="Page size" value={settings.paper} options={{ fit: "Crop to the paper", a4: "A4", letter: "Letter", a5: "A5 (half of A4)", a6: "A6 (postcard)" }} onChange={(paper) => set({ paper })} />
          {feeder && settings.paper === "fit" && <p className="adjust-note">Choose A5 or A6 for small paper when your scanner always scans a full page.</p>}
        </div>
        <details className="scan-more">
          <summary>More options</summary>
          <Choice label="Colour" value={settings.colour} options={{ colour: "Colour", grey: "Grey", black: "Black and white" }} onChange={(colour) => set({ colour })} />
          <Choice label="Sharpness" value={String(settings.dpi)} options={{ 150: "Small file (150 dpi)", 200: "Fair (200 dpi)", 300: "Good (300 dpi)", 600: "Finest (600 dpi)" }} onChange={(dpi) => set({ dpi: Number(dpi) })} />
        </details>
        {scanning ? (
          <button type="button" className="button" onClick={() => void api.stopScan()}><Square size={14} aria-hidden="true" />Stop</button>
        ) : (
          <button type="button" className={`button${sheets.length ? "" : " is-main"}`} disabled={!scanner || saving} onClick={() => void scan()}><ScanLine size={16} aria-hidden="true" />{sheets.length ? "Scan more pages" : "Scan"}</button>
        )}
        {problem && <p className="problem" role="alert">{problem}</p>}
        {sheets.length > 0 && (
          <div className="scan-save">
            <div className="scan-field">
              <label htmlFor="scan-name">Name</label>
              <input id="scan-name" value={name} autoComplete="off" spellCheck={false} onChange={(event) => setName(event.target.value)} />
            </div>
            <div className="scan-field">
              <h3>Folder</h3>
              <Select
                label="Folder"
                value={target}
                options={[{ value: INBOX, label: INBOX }, { value: "", label: "Folders" }, ...folders.map(({ path }) => ({ value: path, label: nameOf(path), depth: path.split("/").length }))]}
                onChange={setTarget}
              />
            </div>
            {Object.keys(library.tags).length > 0 && (
              <div className="scan-field">
                <h3>Tags</h3>
                <div className="tag-list">
                  {Object.entries(library.tags).map(([tag, colour]) => {
                    const on = tags.includes(tag);
                    return <button key={tag} type="button" className={`tag tag-${colour}${on ? "" : " is-off"}`} aria-pressed={on} onClick={() => setTags(on ? tags.filter((other) => other !== tag) : [...tags, tag])}>{on && <Check size={12} aria-hidden="true" />}{tag}</button>;
                  })}
                </div>
              </div>
            )}
            <button type="submit" className="button is-main" disabled={saving || scanning || !name.trim()}>{saving ? "Saving..." : settings.photo ? (sheets.length > 1 ? "Save pictures" : "Save picture") : "Save as PDF"}</button>
          </div>
        )}
      </form>}
    </section>
  );
}

function Small({ sheet: { small, edit } }: { sheet: Sheet }) {
  const place = useRef<HTMLDivElement>(null);
  const shown = useRef(edit.turn);
  useEffect(() => {
    const before = (place.current!.firstElementChild as HTMLElement | null)?.offsetHeight;
    const page = draw(small, edit, 360);
    place.current!.replaceChildren(page);
    const by = turnBetween(shown.current, edit.turn);
    shown.current = edit.turn;
    if (before) spin(page, by, by % 180 ? page.offsetWidth / before : 1);
  }, [small, edit]);
  return <div ref={place} className="sheet-canvas" />;
}

/** A page as far as it has come, with a line where the scanner is. */
function Coming({ canvas, share }: { canvas: HTMLCanvasElement; share: number }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => place.current!.replaceChildren(canvas), [canvas]);
  return (
    <div className="coming" role="img" aria-label="The page being scanned" style={{ aspectRatio: `${canvas.width} / ${canvas.height}` }}>
      <div ref={place} />
      <span style={{ top: `${share * 100}%` }} />
    </div>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string>; onChange: (value: T) => void }) {
  return (
    <div className="scan-field">
      <h3>{label}</h3>
      <Select label={label} value={value} options={(Object.entries(options) as [T, string][]).map(([key, text]) => ({ value: key, label: text }))} onChange={onChange} />
    </div>
  );
}
