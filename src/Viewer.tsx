import { ChevronLeft, ChevronRight, ExternalLink, Minus, Pencil, Plus, X } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import { fileUrl, type Entry } from "./api";
import { FileIcon } from "./FileIcon";
import { kindOf, nameOf, type Kind } from "./library";
import { drawPage, openPdf } from "./pdf";
import { LARGEST_TEXT, readText } from "./text";

const ZOOMS: Kind[] = ["pdf", "image"];

interface Props {
  root: string;
  entry: Entry;
  /** Goes to the file before or after this one; missing at the ends. */
  onPrevious?: () => void;
  onNext?: () => void;
  /** Missing when Umbra can't change this kind of file. */
  onEdit?: () => void;
  /** Missing where the file is only looked at. */
  onOpenOutside?: () => void;
  onClose: () => void;
}

export function Viewer({ root, entry, onPrevious, onNext, onEdit, onOpenOutside, onClose }: Props) {
  const [zoom, setZoom] = useState(1);
  const [problem, setProblem] = useState("");
  const kind = kindOf(entry);
  const url = fileUrl(root, entry);
  const change = (by: number) => setZoom((now) => Math.max(0.25, Math.min(4, Math.round((now + by) * 100) / 100)));

  useEffect(() => { setZoom(1); setProblem(""); }, [url]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest("input, select, .menu")) return;
      const act = { Escape: onClose, ArrowLeft: onPrevious, ArrowRight: onNext }[event.key];
      if (!act) return;
      event.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const show = { url, zoom, onZoom: change, onFail: setProblem };
  return (
    <section className="viewer" aria-label={nameOf(entry.path)}>
      <div className="viewer-bar">
        <button type="button" className="icon-button" title="Previous file" aria-label="Previous file" disabled={!onPrevious} onClick={onPrevious}><ChevronLeft size={18} /></button>
        <button type="button" className="icon-button" title="Next file" aria-label="Next file" disabled={!onNext} onClick={onNext}><ChevronRight size={18} /></button>
        <h1>{nameOf(entry.path)}</h1>
        {ZOOMS.includes(kind) && !problem && (
          <div className="zoom">
            <button type="button" className="icon-button" title="Smaller" aria-label="Smaller" onClick={() => change(-0.25)}><Minus size={17} /></button>
            <button type="button" className="zoom-value" title="Fit" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
            <button type="button" className="icon-button" title="Larger" aria-label="Larger" onClick={() => change(0.25)}><Plus size={17} /></button>
          </div>
        )}
        {onEdit && !problem && <button type="button" className="button" onClick={onEdit}><Pencil size={15} aria-hidden="true" />Edit</button>}
        <button type="button" className="icon-button" title="Close (Esc)" aria-label="Close" onClick={onClose}><X size={19} /></button>
      </div>
      {problem || kind === "sheet" || kind === "other" ? (
        <div className="empty">
          <FileIcon entry={entry} size={44} />
          <strong>{problem || "Umbra can't show this kind of file"}</strong>
          {onOpenOutside && <button type="button" className="button" onClick={onOpenOutside}><ExternalLink size={16} aria-hidden="true" />Open in its program</button>}
        </div>
      ) : kind === "image" ? (
        <Picture key={url} {...show} />
      ) : kind === "pdf" ? (
        <Pdf key={url} {...show} />
      ) : kind === "word" ? (
        <Word key={url} {...show} />
      ) : (
        <Text key={url} {...show} size={entry.size} />
      )}
    </section>
  );
}

interface ShowProps {
  url: string;
  zoom: number;
  onZoom: (by: number) => void;
  onFail: (problem: string) => void;
}

/** Ctrl and the mouse wheel zoom. */
function useWheelZoom(onZoom: (by: number) => void) {
  const box = useRef<HTMLDivElement>(null);
  const zoom = useRef(onZoom);
  zoom.current = onZoom;
  useEffect(() => {
    const element = box.current!;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoom.current(event.deltaY < 0 ? 0.1 : -0.1);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);
  return box;
}

function Picture({ url, zoom, onZoom, onFail }: ShowProps) {
  const box = useWheelZoom(onZoom);
  return (
    <div ref={box} className="viewer-stage is-picture">
      <img src={url} alt="" draggable={false} style={{ maxWidth: `${zoom * 100}%`, maxHeight: `${zoom * 100}%`, ...(zoom > 1 && { minWidth: `${zoom * 60}%` }) }} onError={() => onFail("This picture could not be shown")} />
    </div>
  );
}

function Pdf({ url, zoom, onZoom, onFail }: ShowProps) {
  const box = useWheelZoom(onZoom);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [shape, setShape] = useState(1.414);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    let active = true;
    const { document: opening, close } = openPdf(url);
    opening
      .then(async (opened) => {
        const { width, height } = (await opened.getPage(1)).getViewport({ scale: 1 });
        if (!active) return;
        setShape(height / width);
        setPdf(opened);
      })
      .catch((error: unknown) => {
        if (active) onFail(error instanceof Error && error.name === "PasswordException" ? "This PDF is locked with a password" : "This PDF could not be shown");
      });
    const watch = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width));
    watch.observe(box.current!);
    return () => {
      active = false;
      watch.disconnect();
      close();
    };
  }, [url]);
  const width = Math.round(Math.min(room, 900) * zoom);
  return (
    <div ref={box} className="viewer-stage">
      {pdf && width > 0 && Array.from({ length: pdf.numPages }, (_, index) => <Page key={index} pdf={pdf} number={index + 1} width={width} shape={shape} />)}
    </div>
  );
}

/** One page, drawn when it comes near the screen and let go when it leaves. */
function Page({ pdf, number, width, shape }: { pdf: PDFDocumentProxy; number: number; width: number; shape: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [height, setHeight] = useState(shape);
  useEffect(() => {
    const watch = new IntersectionObserver(([seen]) => setNear(seen.isIntersecting), { rootMargin: "800px" });
    watch.observe(canvas.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    const element = canvas.current!;
    if (!near) {
      element.width = element.height = 0;
      return;
    }
    const drawing = drawPage(pdf, number, element, width);
    drawing.done.then(() => element.width && setHeight(element.height / element.width), () => undefined);
    return drawing.stop;
  }, [pdf, number, width, near]);
  return <canvas ref={canvas} className="page" role="img" aria-label={`Page ${number}`} style={{ width, height: width * height }} />;
}

function Text({ url, size, onFail }: ShowProps & { size: number }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const stop = new AbortController();
    if (size > LARGEST_TEXT) return onFail("This text is too long to show here");
    readText(url, stop.signal)
      .then((file) => setText(file.text))
      .catch(() => !stop.signal.aborted && onFail("This file could not be read"));
    return () => stop.abort();
  }, [url, size]);
  return <div className="viewer-stage"><pre className="text">{text}</pre></div>;
}

function Word({ url, onFail }: ShowProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    // A place of its own, so the styles of the document and those of the app stay apart.
    const page = box.current!.shadowRoot ?? box.current!.attachShadow({ mode: "open" });
    Promise.all([import("docx-preview"), fetch(url).then((answer) => (answer.ok ? answer.blob() : Promise.reject(new Error())))])
      .then(async ([{ renderAsync }, file]) => {
        const styles = document.createElement("div");
        const body = document.createElement("div");
        await renderAsync(file, body, styles, { renderAltChunks: false, ignoreLastRenderedPageBreak: false });
        if (!active) return;
        const frame = document.createElement("style");
        frame.textContent = ".docx-wrapper { padding: 0 !important; background: none !important; }";
        page.replaceChildren(styles, frame, body);
        // Pages have the width of paper; in a small window they shrink to fit.
        const sheet = body.querySelector("section")?.offsetWidth ?? 0;
        const room = box.current!.parentElement!.clientWidth - 48;
        if (sheet > room) box.current!.style.zoom = String(room / sheet);
      })
      .catch(() => active && onFail("This document could not be shown"));
    return () => { active = false; };
  }, [url]);
  return (
    <div className="viewer-stage">
      {/* Links stay closed: following one would replace the app. */}
      <div ref={box} className="word" onClick={(event) => event.preventDefault()} onAuxClick={(event) => event.preventDefault()} />
    </div>
  );
}
