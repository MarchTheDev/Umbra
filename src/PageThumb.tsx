import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef } from "react";
import { spin, turnBetween } from "./motion";
import { drawPage } from "./pdf";

/** A page drawn once it is near the screen. */
export function PageThumb({ pdf, number, turn = 0 }: { pdf: PDFDocumentProxy; number: number; turn?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef(turn);
  useEffect(() => {
    let stop = () => {};
    const watch = new IntersectionObserver(([seen]) => {
      if (!seen.isIntersecting) return;
      watch.disconnect();
      const page = canvas.current!;
      const drawing = drawPage(pdf, number, page, 200, turn);
      const before = page.offsetHeight;
      drawing.done.then(() => {
        if (canvas.current !== page || shown.current === turn) return;
        const by = turnBetween(shown.current, turn);
        shown.current = turn;
        if (by % 180) spin(page, by, page.offsetWidth / before);
        else spin(page, by);
      }, () => undefined);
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
