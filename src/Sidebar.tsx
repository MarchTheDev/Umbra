import { CalendarClock, ChevronRight, ChevronsUpDown, Files, Inbox, Plus, Settings, Star, Trash2, Wrench, type LucideIcon } from "lucide-react";
import { useRef, useState, type MouseEvent, type PointerEvent } from "react";
import type { Entry, Snapshot } from "./api";
import icon from "../assets/umbra.svg";
import { FolderShape } from "./FileIcon";
import { Fold } from "./Fold";
import { INBOX, isExpiring, isInside, nameOf, parentOf, sorted, type View } from "./library";
import { useMark } from "./motion";

interface Props {
  library: Snapshot;
  view: View;
  hasUpdate: boolean;
  onView: (view: View) => void;
  onNewFolder: (folder: string) => void;
  onNewTag: () => void;
  onFolderMenu: (event: MouseEvent, folder: Entry) => void;
  onTagMenu: (event: MouseEvent, tag: string) => void;
  onLibraryMenu: (event: MouseEvent) => void;
  onDrag: (event: PointerEvent<HTMLElement>, folder: Entry) => void;
}

export function Sidebar(props: Props) {
  const { library, view, hasUpdate, onView, onNewFolder, onNewTag, onTagMenu, onLibraryMenu } = props;
  const bar = useRef<HTMLElement>(null);
  useMark(bar, ":is(.nav-item, .folder-row)[aria-current]");
  const folders = library.entries.filter((entry) => entry.folder);
  const top = sorted(folders.filter((folder) => !parentOf(folder.path) && folder.path !== INBOX), "mine", library.order[""]);
  const marks = Object.values(library.files);
  const waiting = library.entries.filter((entry) => !entry.folder && isInside(entry.path, INBOX)).length;
  const expiring = marks.filter((mark) => isExpiring(mark)).length;
  const inInbox = view.kind === "folder" && view.path === INBOX;

  const pickTag = (tag: string) => {
    const picked = view.kind === "tags" ? view.tags : [];
    const next = picked.includes(tag) ? picked.filter((item) => item !== tag) : [...picked, tag];
    onView(next.length ? { kind: "tags", tags: next } : { kind: "all" });
  };

  return (
    <aside ref={bar} className="sidebar">
      <div className="brand" title={`Umbra ${__APP_VERSION__}`} data-tauri-drag-region>
        <img src={icon} alt="" width="28" height="28" data-tauri-drag-region />
        <span data-tauri-drag-region>Umbra</span>
      </div>
      <nav aria-label="Library">
        <NavItem icon={Inbox} label={INBOX} count={waiting} active={inInbox} drop={INBOX} onClick={() => onView({ kind: "folder", path: INBOX })} />
        <NavItem icon={Star} label="Important" active={view.kind === "important"} onClick={() => onView({ kind: "important" })} />
        <NavItem icon={CalendarClock} label="Expiring" count={expiring} warn active={view.kind === "expiring"} onClick={() => onView({ kind: "expiring" })} />
        <NavItem icon={Files} label="All files" active={view.kind === "all"} onClick={() => onView({ kind: "all" })} />
        <NavItem icon={Wrench} label="Tools" active={view.kind === "tools"} onClick={() => onView({ kind: "tools", tool: null, files: [] })} />
        <NavItem icon={Trash2} label="Trash" active={view.kind === "trash"} onClick={() => onView({ kind: "trash" })} />
      </nav>
      <div className="sidebar-scroll">
        <Heading label="Folders" button="New folder" onAdd={() => onNewFolder("")} drop="" onClick={() => onView({ kind: "folder", path: "" })} active={view.kind === "folder" && !view.path} />
        {top.map((folder) => <FolderRow key={folder.path} {...props} folder={folder} folders={folders} depth={0} />)}
        {!top.length && <p className="sidebar-hint">No folders yet.</p>}
        <Heading label="Tags" button="New tag" onAdd={onNewTag} />
        {Object.entries(library.tags).map(([tag, colour]) => (
          <button key={tag} type="button" className="nav-item" aria-pressed={view.kind === "tags" && view.tags.includes(tag)} onClick={() => pickTag(tag)} onContextMenu={(event) => onTagMenu(event, tag)}>
            <span className={`tag-dot tag-${colour}`} />
            <span className="nav-label">{tag}</span>
            <small>{marks.filter((mark) => mark.tags?.includes(tag)).length || ""}</small>
          </button>
        ))}
        {!Object.keys(library.tags).length && <p className="sidebar-hint">No tags yet.</p>}
      </div>
      <div className="sidebar-foot">
        <button type="button" className="library-button" title={library.root} onClick={onLibraryMenu}>
          <span>{library.root.split(/[\\/]/).filter(Boolean).pop()}</span>
          <ChevronsUpDown size={15} aria-hidden="true" />
        </button>
        <button type="button" className={`settings-button${hasUpdate ? " has-update" : ""}`} title={hasUpdate ? "Settings, a new version is out" : "Settings"} aria-label="Settings" aria-current={view.kind === "settings" ? "page" : undefined} onClick={() => onView({ kind: "settings" })}><Settings size={17} strokeWidth={1.8} /></button>
      </div>
    </aside>
  );
}

function NavItem({ icon: Icon, label, count = 0, warn, active, drop, onClick }: { icon: LucideIcon; label: string; count?: number; warn?: boolean; active: boolean; drop?: string; onClick: () => void }) {
  return (
    <button type="button" className="nav-item" aria-current={active ? "page" : undefined} data-drop-folder={drop} onClick={onClick}>
      <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
      <span className="nav-label">{label}</span>
      {count > 0 && <small className={warn ? "is-warning" : ""}>{count}</small>}
    </button>
  );
}

function Heading({ label, button, drop, active, onClick, onAdd }: { label: string; button: string; drop?: string; active?: boolean; onClick?: () => void; onAdd: () => void }) {
  return (
    <div className="sidebar-heading" data-drop-folder={drop}>
      {onClick ? <button type="button" className="sidebar-heading-name" aria-current={active ? "page" : undefined} onClick={onClick}>{label}</button> : <h2 className="sidebar-heading-name">{label}</h2>}
      <button type="button" className="sidebar-add" title={button} aria-label={button} onClick={onAdd}><Plus size={16} /></button>
    </div>
  );
}

function FolderRow(props: Props & { folder: Entry; folders: Entry[]; depth: number }) {
  const { library, view, onView, onFolderMenu, onDrag, folder, folders, depth } = props;
  const inner = sorted(folders.filter((item) => parentOf(item.path) === folder.path), "mine", library.order[folder.path]);
  const shown = view.kind === "folder" ? view.path : "";
  const [open, setOpen] = useState(shown !== folder.path && isInside(shown, folder.path));
  return (
    <div className="folder-branch">
      <div
        className="folder-row"
        style={{ paddingLeft: 6 + depth * 14 }}
        data-place={folder.path}
        data-drop-folder={folder.path}
        aria-current={shown === folder.path ? "page" : undefined}
        onPointerDown={(event) => onDrag(event, folder)}
        onContextMenu={(event) => onFolderMenu(event, folder)}
      >
        <button type="button" className="folder-toggle" aria-expanded={open} aria-label={`${open ? "Close" : "Open"} ${nameOf(folder.path)}`} disabled={!inner.length} onClick={() => setOpen(!open)}>
          <ChevronRight size={14} />
        </button>
        <button type="button" className="folder-name" onClick={() => onView({ kind: "folder", path: folder.path })} onDoubleClick={() => setOpen(!open)}>
          <FolderShape size={18} />
          <span className="nav-label">{nameOf(folder.path)}</span>
        </button>
      </div>
      <Fold open={open && inner.length > 0}>
        {inner.map((item) => <FolderRow key={item.path} {...props} folder={item} depth={depth + 1} />)}
      </Fold>
    </div>
  );
}
