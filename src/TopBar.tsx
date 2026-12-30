import { ArrowLeft, ArrowRight, PanelRight, Search, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { nameOf, type View } from "./library";
import { TOOLS } from "./toolbox";
import { WindowControls } from "./WindowControls";
import { toggleFullScreen } from "./windowChrome";

export const TITLES = { all: "All files", important: "Important", expiring: "Expiring", trash: "Trash", settings: "Settings", tools: "Tools" };

interface Props {
  view: View;
  /** The file that is open in the viewer. */
  open: string | null;
  query: string;
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
  onView: (view: View) => void;
  onQuery: (query: string) => void;
  /** Whether the bar on the right is shown. Missing where there is none. */
  details?: boolean;
  onDetails: () => void;
}

/** The top of the window. On Windows it is the title bar too: it drags the window and holds its buttons. */
export function TopBar({ view, open, query, canGoBack, canGoForward, onBack, onForward, onView, onQuery, details, onDetails }: Props) {
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "F11") {
        event.preventDefault();
        void toggleFullScreen();
      } else if ((event.ctrlKey || event.metaKey) && ["f", "k"].includes(event.key.toLowerCase())) {
        event.preventDefault();
        search.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="topbar" data-tauri-drag-region>
      <div className="topbar-group">
        <button type="button" className="icon-button" title="Back" aria-label="Back" disabled={!canGoBack} onClick={onBack}><ArrowLeft size={18} /></button>
        <button type="button" className="icon-button" title="Forward" aria-label="Forward" disabled={!canGoForward} onClick={onForward}><ArrowRight size={18} /></button>
      </div>
      <Crumbs view={view} open={open} onView={onView} />
      <div className="search" role="search">
        <Search size={16} aria-hidden="true" />
        <input
          ref={search}
          value={query}
          placeholder="Search names and tags"
          aria-label="Search names and tags"
          spellCheck={false}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key !== "Escape") return;
            onQuery("");
            event.currentTarget.blur();
          }}
        />
        {query ? <button type="button" aria-label="Clear search" onClick={() => onQuery("")}><X size={15} /></button> : <kbd>Ctrl K</kbd>}
      </div>
      {details !== undefined && <button type="button" className="icon-button details-toggle" title={details ? "Hide details" : "Show details"} aria-label="Details" aria-pressed={details} onClick={onDetails}><PanelRight size={18} /></button>}
      <WindowControls />
    </header>
  );
}

function Crumbs({ view, open, onView }: Pick<Props, "view" | "open" | "onView">) {
  const steps: { label: string; view: View }[] = [];
  if (view.kind === "folder") {
    const parts = view.path.split("/").filter(Boolean);
    if (parts[0] !== "Inbox") steps.push({ label: "Folders", view: { kind: "folder", path: "" } });
    parts.forEach((label, index) => steps.push({ label, view: { kind: "folder", path: parts.slice(0, index + 1).join("/") } }));
  } else if (view.kind === "tools") {
    steps.push({ label: TITLES.tools, view: { kind: "tools", tool: null, files: view.files } });
    const tool = TOOLS.find(({ id }) => id === view.tool);
    if (tool) steps.push({ label: tool.title, view });
  } else {
    steps.push({ label: view.kind === "tags" ? view.tags.join(" + ") : TITLES[view.kind], view });
  }
  return (
    <nav className="crumbs" aria-label="Place" data-tauri-drag-region>
      {steps.map(({ label, view: target }, index) => {
        const last = index === steps.length - 1 && !open;
        return (
          <span key={index} className="crumb">
            <button type="button" aria-current={last ? "page" : undefined} data-drop-folder={target.kind === "folder" ? target.path : undefined} onClick={() => onView(target)}>{label}</button>
          </span>
        );
      })}
      {open && <span className="crumb is-file" aria-current="page">{nameOf(open)}</span>}
    </nav>
  );
}
