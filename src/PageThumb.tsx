import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef } from "react";
import { drawPage } from "./pdf";

/** A page of a PDF, drawn small once it is near the screen. */
/** A page drawn once it is near the screen. */
export function PageThumb({ pdf, number, turn = 0 }: { pdf: PDFDocumentProxy; number: number; turn?: number }) {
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
