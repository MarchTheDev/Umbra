import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Adjust } from "./Adjust";
import { fileUrl, type Entry } from "./api";
import { isPlain } from "./filters";
import { endingOf, kindOf, nameOf } from "./library";
import { PageThumb } from "./PageThumb";
import { drawPage, openPdf } from "./pdf";
import { draw, encode, isUnchanged, loadPicture, UNCHANGED, type PictureEdit } from "./pictures";
import type { PageEdit } from "./pdfPages";
import { isUpright } from "./shape";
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
    onChange(isUnchanged(next) ? null : () => encode(draw(picture!, next), png ? "image/png" : "image/jpeg"));
  };
  const change = (next: PictureEdit, group?: string) => {
    past.current.keep(edit, group);
    show(next);
  };
  return picture ? <Adjust picture={picture} edit={edit} onChange={change} /> : <div className="viewer-stage" />;
}

/** A changed page becomes a picture this sharp, which is what a good scan has. */
const PAGE_DPI = 300;

function PdfPart({ url, onChange, onFail }: PartProps) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState<{ page: number; picture: HTMLCanvasElement } | null>(null);
  const [edits, setEdits] = useState<Record<number, PictureEdit>>({});
  const past = useRef(new Past<Record<number, PictureEdit>>());
  useUndoKey(() => {
    const before = past.current.back();
    if (before) show(before);
  });
  useEffect(() => {
    let active = true;
    const { document: opening, close } = openPdf(url);
    opening.then((opened) => active && setPdf(opened), () => active && onFail("This PDF can't be opened, so it can't be changed"));
    return () => {
      active = false;
      close();
    };
  }, []);
  useEffect(() => {
    if (!pdf) return;
    const canvas = document.createElement("canvas");
    const drawing = drawPage(pdf, at + 1, canvas, 1400 / (window.devicePixelRatio || 1));
    let active = true;
    drawing.done.then(() => active && setShown({ page: at, picture: canvas }), () => active && onFail("This page could not be shown"));
    return () => {
      active = false;
      drawing.stop();
    };
  }, [pdf, at]);

  const show = (next: Record<number, PictureEdit>) => {
    setEdits(next);
    const changed = Object.entries(next).filter(([, edit]) => !isUnchanged(edit));
    onChange(!changed.length ? null : async () => {
      const [{ withEdits }, bytes] = await Promise.all([import("./pdfPages"), fetch(url).then((answer) => answer.arrayBuffer())]);
      const pages: PageEdit[] = [];
      for (const [page, edit] of changed) {
        const index = Number(page);
        if (isPlain(edit.filters) && isUpright(edit.corners)) pages.push({ index, turn: edit.turn, corners: edit.corners });
        else {
          const { canvas, dpi } = await wholePage(pdf!, index + 1);
          // Black and white takes far less room as PNG.
          const type = edit.filters.filter === "black" ? "image/png" : "image/jpeg";
          pages.push({ index, picture: { bytes: await encode(draw(canvas, edit), type), type, dpi } });
        }
      }
      return withEdits(new Uint8Array(bytes), pages);
    });
  };
  const change = (next: PictureEdit, group?: string) => {
    past.current.keep(edits, group && `${group} ${at}`);
    show({ ...edits, [at]: next });
  };
  if (!pdf) return <div className="viewer-stage" />;
  const edit = edits[at] ?? UNCHANGED;
  const pages = Array.from({ length: pdf.numPages }, (_, index) => index);
  const toAll = () => {
    past.current.keep(edits);
    show(Object.fromEntries(pages.map((page) => [page, { ...(edits[page] ?? UNCHANGED), filters: edit.filters }])));
  };
  const asPicture = pages.some((page) => edits[page] && !(isPlain(edits[page].filters) && isUpright(edits[page].corners)));
  return (
    <div className={`edit-pages${pages.length > 1 ? "" : " is-single"}`}>
      {pages.length > 1 && (
        <nav className="page-strip" aria-label="Pages">
          {pages.map((page) => (
            <button key={page} type="button" aria-label={`Page ${page + 1}`} aria-current={page === at ? "page" : undefined} onClick={() => setAt(page)}>
              <PageThumb pdf={pdf} number={page + 1} />
              <span>{page + 1}{edits[page] && !isUnchanged(edits[page]) ? ", changed" : ""}</span>
            </button>
          ))}
        </nav>
      )}
      {shown?.page !== at ? <div className="viewer-stage" /> : <Adjust key={at} picture={shown.picture} edit={edit} onChange={change} onFilterAll={pages.length > 1 ? toAll : undefined}>
        {asPicture && <p className="adjust-note">Pages with a filter or leaning borders are saved as pictures. Text on them can no longer be selected.</p>}
      </Adjust>}
    </div>
  );
}

async function wholePage(pdf: PDFDocumentProxy, number: number) {
  const inches = (await pdf.getPage(number)).getViewport({ scale: 1 }).width / 72;
  const canvas = document.createElement("canvas");
  await drawPage(pdf, number, canvas, (inches * PAGE_DPI) / (window.devicePixelRatio || 1)).done;
  // A very large page comes out less sharp than asked for.
  return { canvas, dpi: canvas.width / inches };
}
