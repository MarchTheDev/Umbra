import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import { fileUrl, type Entry } from "./api";
import { PageThumb } from "./PageThumb";
import { openPdf } from "./pdf";
import { Sheets } from "./Sheets";
import { Past, useUndoKey } from "./undo";

interface PdfSheet {
  id: string;
  from: number;
  turn: number;
}

interface Props {
  root: string;
  entry: Entry;
  /** Hands over a way to make the changed file, or nothing while it is as it was. */
  onChange: (make: (() => Promise<Uint8Array>) | null) => void;
  onFail: (problem: string) => void;
}

/** The pages of a PDF, to put in order, turn and take out. */
export function Organise({ root, entry, onChange, onFail }: Props) {
  const url = fileUrl(root, entry);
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
  const turn = (page: PdfSheet) => change(pages.map((other) => (other === page ? { ...page, turn: (page.turn + 90) % 360 } : other)));
  return (
    <>
      <p className="sheets-hint">Drag pages to put them in another order.</p>
      <div className="sheets-scroll">
        {pdf && <Sheets pages={pages} show={(page) => <PageThumb pdf={pdf} number={page.from + 1} turn={page.turn} />} onChange={change} onTurn={turn} />}
      </div>
    </>
  );
}
