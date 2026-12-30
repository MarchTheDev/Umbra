import { ArrowLeft } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Entry } from "./api";
import { FileIcon } from "./FileIcon";
import { nameOf } from "./library";

interface Props {
  /** Where the files are. */
  title: string;
  files: Entry[];
  open: string;
  onOpen: (entry: Entry) => void;
  onClose: () => void;
}

/** The other files of the list, beside the one that is open. */
export function Neighbours({ title, files, open, onOpen, onClose }: Props) {
  const current = useRef<HTMLButtonElement>(null);
  // In braces: Chromium answers with a promise here, and React would take that for the way to clean up.
  useEffect(() => { current.current?.scrollIntoView({ block: "nearest" }); }, [open]);
  return (
    <nav className="neighbours" aria-label={title}>
      <button type="button" className="neighbours-back" title="Back to the list" onClick={onClose}><ArrowLeft size={17} aria-hidden="true" /><span>{title}</span></button>
      <div>
        {files.map((entry) => (
          <button key={entry.path} ref={entry.path === open ? current : undefined} type="button" title={nameOf(entry.path)} aria-current={entry.path === open ? "true" : undefined} onClick={() => onOpen(entry)}>
            <FileIcon entry={entry} size={18} />
            <span>{nameOf(entry.path)}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
