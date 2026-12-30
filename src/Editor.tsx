import { RotateCw } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fileUrl, type Entry } from "./api";
import { Cropper } from "./Cropper";
import { endingOf, kindOf, nameOf } from "./library";
import { drawPage, openPdf } from "./pdf";
import { draw, encode, loadPicture, turned, UNCHANGED, type PictureEdit } from "./pictures";
import { Sheets } from "./Sheets";
import { Past, useUndoKey } from "./undo";
import { LARGEST_TEXT, readText, writeText, type FileText } from "./text";

/** Whether Umbra can change this file and save it as the same kind. */
export function canEdit(entry: Entry): boolean {
  const kind = kindOf(entry);
  return kind === "pdf" || (kind === "text" && entry.size <= LARGEST_TEXT) || ["png", "jpg", "jpeg"].includes(endingOf(entry.path));
}

interface Props {
  root: string;
  entry: Entry;
  /** Says whether there is something that would be lost. */
  onChanged: (changed: boolean) => void;
  /** Saves over the file as it was when it was opened. Gives the problem back when it failed. */
  onSave: (opened: Entry, bytes: Uint8Array) => Promise<string | void>;
  onClose: () => void;
}

export function Editor({ root, entry, onChanged, onSave, onClose }: Props) {
  // The file is read once: a change from outside must not throw away what is being edited.
  const [opened] = useState(entry);
  const [make, setMake] = useState<(() => Promise<Uint8Array>) | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const url = fileUrl(root, opened);

  /** An editor hands over a way to make the changed file, or nothing while it is as it was. */
  const change = (next: (() => Promise<Uint8Array>) | null) => {
    setMake(() => next);
    setProblem("");
    onChanged(!!next);
  };
  const save = async () => {
    if (!make || busy) return;
    setBusy(true);
    try {
      const text = await onSave({ ...opened, path: entry.path }, await make());
      if (text) setProblem(text);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
    setBusy(false);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const kind = kindOf(opened);
  const shared: PartProps = { url, onChange: change, onFail: setProblem };
  return (
    <section className="viewer" aria-label={`Edit ${nameOf(entry.path)}`}>
      <div className="viewer-bar">
        <h1>{nameOf(entry.path)}</h1>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <button type="button" className="button" onClick={onClose}>Cancel</button>
        <button type="button" className="button is-main" title="Save (Ctrl+S)" disabled={!make || busy} onClick={() => void save()}>{busy ? "Saving..." : "Save"}</button>
      </div>
      {kind === "pdf" ? <PdfPart {...shared} /> : kind === "image" ? <PicturePart {...shared} png={endingOf(opened.path) === "png"} /> : <TextPart {...shared} />}
    </section>
  );
}

interface PartProps {
  url: string;
  onChange: (make: (() => Promise<Uint8Array>) | null) => void;
  onFail: (problem: string) => void;
}

function TextPart({ url, onChange, onFail }: PartProps) {
  const [file, setFile] = useState<FileText | null>(null);
  const [text, setText] = useState("");
  useEffect(() => {
    let active = true;
    readText(url).then(
      (read) => {
        if (!active) return;
        setFile(read);
        setText(read.text);
      },
      () => active && onFail("This file could not be read"),
    );
    return () => { active = false; };
  }, []);
  if (!file) return <div className="viewer-stage" />;
  return (
    <div className="viewer-stage">
      <textarea
        className="text"
        autoFocus
        aria-label="Text"
        value={text}
        spellCheck={false}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          onChange(next === file.text ? null : async () => writeText({ ...file, text: next }));
        }}
      />
    </div>
  );
}

function PicturePart({ url, png, onChange, onFail }: PartProps & { png: boolean }) {
  const [picture, setPicture] = useState<ImageBitmap | null>(null);
  const [edit, setEdit] = useState(UNCHANGED);
  const past = useRef(new Past<PictureEdit>());
  useUndoKey(() => {
    const before = past.current.back();
    if (before) show(before);
  });
  useEffect(() => {
    let active = true;
    let loaded: ImageBitmap | null = null;
    loadPicture(url).then(
      (read) => {
        loaded = read.picture;
        if (active) setPicture(loaded);
        else loaded.close();
      },
      () => active && onFail("This picture could not be read"),
    );
    return () => {
      active = false;
      loaded?.close();
    };
  }, []);
  const show = (next: PictureEdit) => {
    setEdit(next);
    onChange(JSON.stringify(next) === JSON.stringify(UNCHANGED) ? null : () => encode(draw(picture!, next), png ? "image/png" : "image/jpeg"));
  };
  const change = (next: PictureEdit, group?: string) => {
    past.current.keep(edit, group);
    show(next);
  };
  if (!picture) return <div className="viewer-stage" />;
  return (
    <>
      <EditTools hint="Drag the edges to crop the picture.">
        <button type="button" className="button" onClick={() => change(turned(edit))}><RotateCw size={16} aria-hidden="true" />Turn</button>
      </EditTools>
      <Cropper picture={picture} edit={edit} onChange={(cut) => change({ ...edit, cut }, "cut")} />
    </>
  );
}

interface PdfSheet {
  id: string;
  from: number;
  turn: number;
}

function PdfPart({ url, onChange, onFail }: PartProps) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pages, setPages] = useState<PdfSheet[]>([]);
  const past = useRef(new Past<PdfSheet[]>());
  useUndoKey(() => {
    const before = past.current.back();
    if (before) show(before);
  });
  useEffect(() => {
    let active = true;
    const { document: opening, close } = openPdf(url);
    opening.then(
      (opened) => {
        if (!active) return;
        setPages(Array.from({ length: opened.numPages }, (_, from) => ({ id: `page-${from}`, from, turn: 0 })));
        setPdf(opened);
      },
      () => active && onFail("This PDF can't be opened, so its pages can't be changed"),
    );
    return () => {
      active = false;
      close();
    };
  }, []);
  const change = (next: PdfSheet[]) => {
    past.current.keep(pages);
    show(next);
  };
  const show = (next: PdfSheet[]) => {
    setPages(next);
    const same = next.length === pdf!.numPages && next.every((page, index) => page.from === index && !page.turn);
    onChange(same ? null : async () => {
      const [{ withPages }, bytes] = await Promise.all([import("./pdfPages"), fetch(url).then((answer) => answer.arrayBuffer())]);
      return withPages(new Uint8Array(bytes), next);
    });
  };
  return (
    <>
      <EditTools hint="Drag pages to put them in another order." />
      <div className="sheets-scroll">
        {pdf && <Sheets pages={pages} show={(page) => <PdfPicture pdf={pdf} number={page.from + 1} turn={page.turn} />} onChange={change} onTurn={(page) => change(pages.map((other) => (other === page ? { ...page, turn: (page.turn + 90) % 360 } : other)))} />}
      </div>
    </>
  );
}

/** A page drawn once it is near the screen. */
function PdfPicture({ pdf, number, turn }: { pdf: PDFDocumentProxy; number: number; turn: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stop = () => {};
    const watch = new IntersectionObserver(([seen]) => {
      if (!seen.isIntersecting) return;
      watch.disconnect();
      const drawing = drawPage(pdf, number, canvas.current!, 200, turn);
      drawing.done.catch(() => undefined);
      stop = drawing.stop;
    }, { rootMargin: "400px" });
    watch.observe(canvas.current!);
    return () => {
      watch.disconnect();
      stop();
    };
  }, [pdf, number, turn]);
  return <canvas ref={canvas} role="img" aria-label={`Page ${number}`} />;
}

export function EditTools({ hint, children }: { hint: string; children?: ReactNode }) {
  return (
    <div className="edit-tools">
      <p>{hint}</p>
      {children}
    </div>
  );
}
