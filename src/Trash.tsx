import { RotateCcw, Trash2 } from "lucide-react";
import { useRef } from "react";
import type { Trashed } from "./api";
import { FileIcon } from "./FileIcon";
import { Blank } from "./Files";
import { counted, dateText, nameOf, parentOf } from "./library";
import { useGlide } from "./motion";

interface Props {
  items: Trashed[];
  onRestore: (item: Trashed) => void;
  onDelete: (items: Trashed[]) => void;
}

export function Trash({ items, onRestore, onDelete }: Props) {
  const list = useRef<HTMLUListElement>(null);
  useGlide(list, items);
  return (
    <section className="files">
      <div className="toolbar">
        <div className="toolbar-title">
          <h1>Trash</h1>
          <p>Deleted files wait here for 30 days, then they are gone.</p>
        </div>
        {items.length > 0 && <button type="button" className="button is-danger" onClick={() => onDelete(items)}>Empty trash</button>}
      </div>
      {items.length ? (
        <ul ref={list} className="files-scroll trash-list">
          {items.map((item) => {
            const left = Math.max(0, 30 - Math.floor((Date.now() - item.deleted) / 86_400_000));
            return (
              <li key={item.id} data-place={item.id}>
                <FileIcon entry={{ path: item.place, folder: item.folder }} size={22} />
                <div>
                  <span className="file-label">{nameOf(item.place)}</span>
                  <span className="file-detail">{item.older ? "Version before an edit, from" : "From"} {parentOf(item.place) || "Folders"}, {item.older ? "changed" : "deleted"} {dateText(item.deleted)}, {counted(left, "day")} left</span>
                </div>
                <button type="button" className="button" onClick={() => onRestore(item)}><RotateCcw size={15} aria-hidden="true" />Put back</button>
                <button type="button" className="icon-button" title="Delete for good" aria-label={`Delete ${nameOf(item.place)} for good`} onClick={() => onDelete([item])}><Trash2 size={17} /></button>
              </li>
            );
          })}
        </ul>
      ) : (
        <Blank title="The trash is empty" text="What you delete can be put back from here." />
      )}
    </section>
  );
}
