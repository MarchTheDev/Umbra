import { getDocument, PDFWorker, type PDFDocumentProxy } from "pdfjs-dist";
import PdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?worker&inline";

/** One worker for all PDFs. Handed over by hand, so closing one PDF does not end it for the next. */
let worker: PDFWorker | null = null;

/** PDFs that are open, so a preview and the viewer read one only once. */
const open = new Map<string, { document: Promise<PDFDocumentProxy>; uses: number; end: () => void }>();

/** Opens a PDF, or joins the one that is open already. `close` lets go of it. */
export function openPdf(url: string): { document: Promise<PDFDocumentProxy>; close: () => void } {
  let pdf = open.get(url);
  if (!pdf) {
    const shared = (worker ??= PDFWorker.create({ port: new PdfWorker() }));
    const stop = new AbortController();
    const resources = new URL("./pdfjs/", window.location.href).href;
    const document = fetch(url, { signal: stop.signal }).then(async (answer) => {
      if (!answer.ok) throw new Error("The file could not be read.");
      const data = new Uint8Array(await answer.arrayBuffer());
      stop.signal.throwIfAborted();
      const task = getDocument({
        data,
        worker: shared,
        cMapUrl: `${resources}cmaps/`,
        cMapPacked: true,
        standardFontDataUrl: `${resources}standard_fonts/`,
        wasmUrl: `${resources}wasm/`,
        iccUrl: `${resources}iccs/`,
        maxImageSize: 64_000_000,
      });
      stop.signal.addEventListener("abort", () => void task.destroy());
      return task.promise;
    });
    pdf = { document, uses: 0, end: () => stop.abort() };
    open.set(url, pdf);
  }
  const joined = pdf;
  joined.uses += 1;
  let closed = false;
  return {
    document: joined.document,
    close: () => {
      if (closed) return;
      closed = true;
      joined.uses -= 1;
      if (joined.uses > 0) return;
      open.delete(url);
      joined.end();
    },
  };
}

/** Draws a page as wide as `width` on a canvas. Returns a way to stop. */
export function drawPage(pdf: PDFDocumentProxy, number: number, canvas: HTMLCanvasElement, width: number, turn = 0): { done: Promise<void>; stop: () => void } {
  let stopped = false;
  let stopDrawing = () => {};
  const done = (async () => {
    const page = await pdf.getPage(number);
    if (stopped) return;
    const natural = page.getViewport({ scale: 1, rotation: page.rotate + turn });
    const pixels = Math.min(width * (window.devicePixelRatio || 1), 4096);
    const viewport = page.getViewport({ scale: pixels / natural.width, rotation: page.rotate + turn });
    // Drawn aside and copied over when it is ready, so a page being drawn again does not flash white.
    const draft = document.createElement("canvas");
    draft.width = Math.ceil(viewport.width);
    draft.height = Math.ceil(viewport.height);
    const task = page.render({ canvas: draft, viewport });
    stopDrawing = () => task.cancel();
    await task.promise;
    if (stopped) return;
    canvas.width = draft.width;
    canvas.height = draft.height;
    canvas.getContext("2d")?.drawImage(draft, 0, 0);
  })();
  return {
    done,
    stop: () => {
      stopped = true;
      stopDrawing();
    },
  };
}
