import { FolderPlus, LayoutGrid, List, Plus, ScanLine, Star, Upload } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import type { Entry, Marks, Snapshot } from "./api";
import { FileIcon } from "./FileIcon";
import { counted, dateText, daysUntil, expiryText, isExpiring, nameOf, parentOf, sizeText, type Sort, type View } from "./library";
import { pop, useGlide, useMark } from "./motion";
import { Select } from "./Select";
import { Thumbnail } from "./Thumbnail";
import { TITLES } from "./TopBar";

export type Layout = "list" | "grid";

interface Props {
  library: Snapshot;
  view: View;
  query: string;
  entries: Entry[];
  selected: string[];
  /** Places that were just added or moved here; they light up for a moment. */
  fresh: string[];
  layout: Layout;
  sort: Sort;
  onLayout: (layout: Layout) => void;
  onSort: (sort: Sort) => void;
  onAdd: () => void;
  onScan: () => void;
  onNewFolder: () => void;
  onSelect: (places: string[]) => void;
  onOpen: (entry: Entry) => void;
  onImportant: (entry: Entry) => void;
  onMenu: (event: MouseEvent, entry: Entry | null) => void;
  onRename: (entry: Entry) => void;
  onDelete: (places: string[]) => void;
  onDrag: (event: PointerEvent<HTMLElement>, entry: Entry) => void;
}

const SORTS: Record<Sort, string> = { mine: "My order", name: "Name", newest: "Newest", largest: "Largest" };

export function Files(props: Props) {
  const { view, query, entries, selected, fresh, layout, onSelect, onOpen } = props;
  const list = useRef<HTMLDivElement>(null);
  const anchor = useRef<string | null>(null);
  const inFolder = view.kind === "folder" && !query;
  useGlide(list, entries);

  useEffect(() => {
    if (fresh.length) list.current?.querySelector(`[data-place="${CSS.escape(fresh[0])}"]`)?.scrollIntoView({ block: "nearest" });
  }, [fresh]);

  const select = (event: MouseEvent, entry: Entry) => {
    if (event.shiftKey && anchor.current) {
      const places = entries.map((item) => item.path);
      const [from, to] = [places.indexOf(anchor.current), places.indexOf(entry.path)].sort((a, b) => a - b);
      if (from >= 0) return onSelect(places.slice(from, to + 1));
    }
    anchor.current = entry.path;
    if (!event.ctrlKey && !event.metaKey) return onSelect([entry.path]);
    onSelect(selected.includes(entry.path) ? selected.filter((place) => place !== entry.path) : [...selected, entry.path]);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.target as HTMLElement).closest(".file-star")) return;
    const at = entries.findIndex((entry) => entry.path === selected[selected.length - 1]);
    const current = entries[at] as Entry | undefined;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>("[data-place]") ?? [])];
    const across = layout === "list" ? 1 : Math.max(1, rows.filter((row) => row.offsetTop === rows[0].offsetTop).length);
    const steps: Record<string, number> = { ArrowDown: across, ArrowUp: -across, ...(layout === "grid" && { ArrowRight: 1, ArrowLeft: -1 }), Home: -entries.length, End: entries.length };
    if (event.key in steps && entries.length) {
      event.preventDefault();
      const next = Math.max(0, Math.min(entries.length - 1, at < 0 ? 0 : at + steps[event.key]));
      anchor.current = entries[next].path;
      onSelect([entries[next].path]);
      rows[next]?.focus();
    } else if (event.key === "a" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      onSelect(entries.map((entry) => entry.path));
    } else if (event.key === "Enter" && current) {
      event.preventDefault();
      onOpen(current);
    } else if (event.key === "F2" && selected.length === 1 && current) {
      event.preventDefault();
      props.onRename(current);
    } else if (event.key === "Delete" && selected.length) {
      event.preventDefault();
      props.onDelete(selected);
    } else if (event.key === "Escape") {
      onSelect([]);
    }
  };

  return (
    <section className="files" data-drop-folder={inFolder ? view.path : undefined} onContextMenu={(event) => props.onMenu(event, null)} onClick={(event) => event.target === event.currentTarget && onSelect([])}>
      <Toolbar {...props} inFolder={inFolder} />
      {entries.length ? (
        <div className="files-scroll" onClick={(event) => !(event.target as HTMLElement).closest("[data-place]") && onSelect([])}>
          {layout === "list" && (
            <div className={`file-head${inFolder ? "" : " has-place"}`} aria-hidden="true">
              <span>Name</span>
              {!inFolder && <span>Folder</span>}
              <span>Changed</span>
              <span>Size</span>
            </div>
          )}
          <div key={layout} ref={list} className={`file-${layout}${inFolder ? "" : " has-place"}`} role="listbox" aria-label="Files" aria-multiselectable="true" onKeyDown={onKeyDown}>
            {entries.map((entry, index) => (
              <div
                key={entry.path}
                role="option"
                aria-selected={selected.includes(entry.path)}
                tabIndex={selected.includes(entry.path) || (!selected.length && index === 0) ? 0 : -1}
                className={`file${fresh.includes(entry.path) ? " is-fresh" : ""}`}
                data-place={entry.path}
                data-drop-folder={entry.folder ? entry.path : undefined}
                onClick={(event) => select(event, entry)}
                onDoubleClick={() => onOpen(entry)}
                onContextMenu={(event) => { event.stopPropagation(); props.onMenu(event, entry); }}
                onPointerDown={(event) => props.onDrag(event, entry)}
              >
                {layout === "list" ? <Row {...props} entry={entry} inFolder={inFolder} /> : <Card {...props} entry={entry} />}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <Empty view={view} query={query} onAdd={props.onAdd} />
      )}
    </section>
  );
}

export function titleOf(view: View, query: string): string {
  if (query) return "Search results";
  if (view.kind === "folder") return view.path ? nameOf(view.path) : "Folders";
  return view.kind === "tags" ? view.tags.join(" + ") : TITLES[view.kind];
}

function Toolbar({ library, view, query, entries, layout, sort, inFolder, onLayout, onSort, onAdd, onScan, onNewFolder }: Props & { inFolder: boolean }) {
  const layouts = useRef<HTMLDivElement>(null);
  useMark(layouts, '[aria-pressed="true"]');
  const folders = entries.filter((entry) => entry.folder).length;
  const counts = [folders && counted(folders, "folder"), counted(entries.length - folders, "file")].filter(Boolean).join(", ");
  const sorts = (Object.keys(SORTS) as Sort[]).filter((item) => inFolder || item !== "mine");
  return (
    <div className="toolbar">
      <div className="toolbar-title">
        <h1>{titleOf(view, query)}</h1>
        <p>{entries.length || !library.entries.length ? counts : "Empty"}</p>
      </div>
      {view.kind !== "expiring" && (
        <Select label="Sort by" value={inFolder || sort !== "mine" ? sort : "name"} options={sorts.map((item) => ({ value: item, label: SORTS[item] }))} onChange={onSort} />
      )}
      <div ref={layouts} className="segments" role="group" aria-label="Layout">
        <button type="button" title="List" aria-label="List" aria-pressed={layout === "list"} onClick={() => onLayout("list")}><List size={17} /></button>
        <button type="button" title="Grid" aria-label="Grid" aria-pressed={layout === "grid"} onClick={() => onLayout("grid")}><LayoutGrid size={16} /></button>
      </div>
      {inFolder && <button type="button" className="icon-button has-edge" title="New folder" aria-label="New folder" onClick={onNewFolder}><FolderPlus size={18} /></button>}
      <button type="button" className="button" onClick={onScan}><ScanLine size={16} aria-hidden="true" />Scan</button>
      <button type="button" className="button is-main" onClick={onAdd}><Plus size={17} aria-hidden="true" />Add files</button>
    </div>
  );
}

function Row({ library, entry, inFolder, onImportant }: Props & { entry: Entry; inFolder: boolean }) {
  const marks = library.files[entry.path];
  return (
    <>
      <span className="file-name">
        <FileIcon entry={entry} size={22} />
        <span className="file-label" title={nameOf(entry.path)}>{nameOf(entry.path)}</span>
        {!entry.folder && <StarButton entry={entry} marks={marks} onImportant={onImportant} />}
        <Expiry marks={marks} />
        <TagChips library={library} marks={marks} />
      </span>
      {!inFolder && <span className="file-detail">{parentOf(entry.path) || "Folders"}</span>}
      <span className="file-detail">{dateText(entry.modified)}</span>
      <span className="file-detail is-number">{entry.folder ? "" : sizeText(entry.size)}</span>
    </>
  );
}

function Card({ library, entry, onImportant }: Props & { entry: Entry }) {
  const marks = library.files[entry.path];
  return (
    <>
      <Thumbnail root={library.root} entry={entry} iconSize={entry.folder ? 64 : 38} />
      {!entry.folder && <StarButton entry={entry} marks={marks} onImportant={onImportant} />}
      <span className="file-label" title={nameOf(entry.path)}>{nameOf(entry.path)}</span>
      <span className="card-foot">
        <span className="file-detail">{entry.folder ? "Folder" : sizeText(entry.size)}</span>
        <Expiry marks={marks} />
        <TagChips library={library} marks={marks} dots />
      </span>
    </>
  );
}

function StarButton({ entry, marks, onImportant }: { entry: Entry; marks?: Marks; onImportant: (entry: Entry) => void }) {
  const label = marks?.important ? "Remove from Important" : "Mark as Important";
  return (
    <button
      type="button"
      className="file-star"
      tabIndex={-1}
      aria-pressed={!!marks?.important}
      aria-label={label}
      title={label}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        if (!marks?.important) pop(event.currentTarget.firstElementChild);
        onImportant(entry);
      }}
    >
      <Star size={15} />
    </button>
  );
}

function Expiry({ marks }: { marks?: Marks }) {
  if (!marks?.expires || !isExpiring(marks)) return null;
  const days = daysUntil(marks.expires);
  return <span className={`expiry${days < 0 ? " is-past" : ""}`} title={expiryText(days)}>{days < 0 ? "Expired" : days ? `${counted(days, "day")} left` : "Today"}</span>;
}

function TagChips({ library, marks, dots }: { library: Snapshot; marks?: Marks; dots?: boolean }) {
  if (!marks?.tags?.length) return null;
  return (
    <span className="file-tags">
      {marks.tags.map((tag) => dots
        ? <span key={tag} className={`tag-dot tag-${library.tags[tag]}`} role="img" aria-label={tag} title={tag} />
        : <span key={tag} className={`tag tag-${library.tags[tag]}`}>{tag}</span>)}
    </span>
  );
}

function Empty({ view, query, onAdd }: { view: View; query: string; onAdd: () => void }) {
  if (query) return <Blank title="Nothing found" text={`No file, folder or tag matches "${query}".`} />;
  if (view.kind === "important") return <Blank title="No important files yet" text="Press the star on a file, such as a passport or a contract, to keep it here." />;
  if (view.kind === "expiring") return <Blank title="Nothing is about to expire" text="Give a file an expiry date and it shows up here 60 days ahead." />;
  if (view.kind === "tags") return <Blank title="No files with these tags" text="Click a tag again to stop filtering by it." />;
  return (
    <button type="button" className="empty is-dropzone" onClick={onAdd}>
      <Upload size={28} strokeWidth={1.5} aria-hidden="true" />
      <strong>Drop files or folders here</strong>
      <span>or click to choose them</span>
    </button>
  );
}

export function Blank({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      <span>{text}</span>
    </div>
  );
}
