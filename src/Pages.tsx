import { Check } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useState, type CSSProperties } from "react";
import { fileUrl, type Entry } from "./api";
import { PageThumb } from "./PageThumb";
import { openPdf } from "./pdf";
import { pagesIn, rangesOf } from "./ranges";
import type { Stamped } from "./toolbox";

interface Props {
  root: string;
  entry: Entry;
  /** What the tool will write on a page. */
  stamp?: (index: number) => Stamped;
  /** The pages that are chosen, when some can be. */
  typed?: string;
  onType: (typed: string) => void;
  onFail: (problem: string) => void;
}

/** The pages of the PDF a tool works on, with what it will do to them. */
export function Pages({ root, entry, stamp, typed, onType, onFail }: Props) {
  const url = fileUrl(root, entry);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  useEffect(() => {
    let active = true;
    const { document: opening, close } = openPdf(url);
    opening.then((opened) => active && setPdf(opened), () => active && onFail("This PDF can't be opened"));
    return () => {
      active = false;
      close();
    };
  }, [url]);
  const picked = typed !== undefined && pdf ? pagesIn(typed, pdf.numPages) : [];
  return (
    <div className="sheets-scroll">
      <ol className="sheets">
        {pdf && Array.from({ length: pdf.numPages }, (_, index) => {
          const number = index + 1;
          const on = picked.includes(number);
          const page = <span className="stamped"><PageThumb pdf={pdf} number={number} />{stamp && <Stamp {...stamp(index)} />}</span>;
          return (
            <li key={number} className="sheet">
              {typed === undefined ? <div className="sheet-picture">{page}</div> : (
                <button type="button" className="sheet-picture is-choice" aria-pressed={on} aria-label={`Page ${number}`} onClick={() => onType(rangesOf(on ? picked.filter((other) => other !== number) : [...picked, number]))}>
                  {page}
                  <Check className="sheet-check" size={17} strokeWidth={2.6} aria-hidden="true" />
                </button>
              )}
              <p className="sheet-number">{number}</p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Stamp({ text, place, strength = 1 }: Stamped) {
  // About how wide the text is, in the height of its letters.
  const wide = { "--wide": Math.max(1, text.trim().length * 0.64), opacity: strength } as CSSProperties;
  return <span className={`stamp is-${place}`} aria-hidden="true"><b style={wide}>{text}</b></span>;
}
