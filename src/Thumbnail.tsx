import { useEffect, useRef, useState } from "react";
import { fileUrl, type Entry } from "./api";
import { FileIcon } from "./FileIcon";
import { endingOf, kindOf } from "./library";
import { motionAllowed } from "./motion";
import { drawPage, openPdf } from "./pdf";

/** Larger PDFs keep their icon in the grid: reading many of them at once would be slow. */
const LARGEST_PDF = 40 * 1024 * 1024;

/** A small picture of a file: the image itself, the first page of a PDF, or its icon. */
export function Thumbnail({ root, entry, iconSize = 40 }: { root: string; entry: Entry; iconSize?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [failed, setFailed] = useState(false);
  const kind = kindOf(entry);
  const url = fileUrl(root, entry);
  const drawn = !failed && (kind === "image" || (kind === "pdf" && entry.size <= LARGEST_PDF));

  useEffect(() => setFailed(false), [url]);
  useEffect(() => {
    if (!box.current) return;
    const watch = new IntersectionObserver(([seen]) => setNear(seen.isIntersecting), { rootMargin: "200px" });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  return (
    <div ref={box} className={`thumbnail kind-back-${kind}${drawn ? " is-picture" : ""}`}>
      {drawn && kind === "image" && near && <img src={url} alt="" draggable={false} decoding="async" onError={() => setFailed(true)} />}
      {drawn && kind === "pdf" && near && <FirstPage url={url} onFail={() => setFailed(true)} />}
      {!drawn && (
        <>
          <FileIcon entry={entry} size={iconSize} />
          {!entry.folder && <span className="thumbnail-ending">{endingOf(entry.path) || "file"}</span>}
        </>
      )}
    </div>
  );
}

function FirstPage({ url, onFail }: { url: string; onFail: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const fail = useRef(onFail);
  fail.current = onFail;
  useEffect(() => {
    let active = true;
    let stop = () => {};
    const { document: pdf, close } = openPdf(url);
    pdf
      .then((opened) => {
        if (!active || !canvas.current) return;
        const drawing = drawPage(opened, 1, canvas.current, 320);
        stop = drawing.stop;
        return drawing.done.then(() => { if (motionAllowed()) canvas.current?.animate([{ opacity: 0 }, {}], 180); });
      })
      // Only the picture is needed, so the document is let go at once.
      .then(close, () => active && fail.current());
    return () => {
      active = false;
      stop();
      close();
    };
  }, [url]);
  return <canvas ref={canvas} />;
}
