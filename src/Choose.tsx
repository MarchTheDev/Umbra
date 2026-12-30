import { ChevronLeft, ChevronRight, Eye, Plus, Search, X } from "lucide-react";
import { useRef, useState } from "react";
import type { Entry, Snapshot } from "./api";
import { Frame } from "./Dialogs";
import { beginDrag } from "./drag";
import { nameOf, parentOf, rearranged, sizeText } from "./library";
import { useGlide } from "./motion";
import { Thumbnail } from "./Thumbnail";
import { canTake, type Tool } from "./toolbox";
import { Viewer } from "./Viewer";

interface Props {
  library: Snapshot;
  tool: Tool;
  chosen: Entry[];
  busy: boolean;
  onChoose: (places: string[]) => void;
  /** Adds files from the computer to the library. */
  onAdd: () => void;
}

/** The files a tool can work on, chosen by how they look. */
export function Choose({ library, tool, chosen, busy, onChoose, onAdd }: Props) {
  const [typed, setTyped] = useState("");
  /** The files that can be looked at, and which one is. */
  const [look, setLook] = useState<{ files: Entry[]; at: number } | null>(null);
  const picked = useRef<HTMLOListElement>(null);
  const rest = useRef<HTMLUListElement>(null);
  const places = chosen.map((entry) => entry.path);
  const order = places.join("|");
  const all = library.entries.filter((entry) => canTake(tool, entry) && !places.includes(entry.path)).sort((a, b) => b.modified - a.modified);
  const wanted = typed.trim().toLowerCase();
  const shown = all.filter((entry) => entry.path.toLowerCase().includes(wanted) || library.files[entry.path]?.tags?.some((tag) => tag.toLowerCase().includes(wanted)));
  useGlide(picked, order);
  useGlide(rest, `${order}|${typed}`);
  const arrange = (place: string, target: string, after: boolean) => onChoose(rearranged(places, [place], target, after));
  const kind = tool.takes === "pdf" ? "PDFs" : "pictures";
  const open = look?.files[look.at];

  const face = (entry: Entry, files: Entry[], label: string, act?: () => void) => (
    <>
      <div className="pick-picture">
        <Thumbnail root={library.root} entry={entry} />
        {act && <button type="button" className="pick-button" aria-label={label} title={label} disabled={busy} onClick={act} />}
        <button type="button" className="pick-look" title="Look closer" aria-label={`Look closer at ${nameOf(entry.path)}`} onClick={() => setLook({ files, at: files.indexOf(entry) })}><Eye size={16} /></button>
      </div>
      <strong title={nameOf(entry.path)}>{nameOf(entry.path)}</strong>
    </>
  );

  return (
    <div className="choose">
      {chosen.length > 0 && (
        <>
          <h2>Chosen{chosen.length > 1 && <small>Drag them to change the order</small>}</h2>
          <ol ref={picked} className="picks">
            {chosen.map((entry, index) => (
              <li
                key={entry.path}
                className="pick is-chosen"
                data-place={entry.path}
                onPointerDown={(event) => {
                  if (!busy && !(event.target as HTMLElement).closest("button")) beginDrag(event, { places: [entry.path], arrangeable: true, onArrange: (_, target, after) => arrange(entry.path, target, after) });
                }}
              >
                {face(entry, chosen, "")}
                <div className="pick-order">
                  <button type="button" className="icon-button" title="Move back" aria-label={`Move ${nameOf(entry.path)} back`} disabled={!index || busy} onClick={() => arrange(entry.path, places[index - 1], false)}><ChevronLeft size={16} /></button>
                  <span>{index + 1}</span>
                  <button type="button" className="icon-button" title="Move on" aria-label={`Move ${nameOf(entry.path)} on`} disabled={index === chosen.length - 1 || busy} onClick={() => arrange(entry.path, places[index + 1], true)}><ChevronRight size={16} /></button>
                  <button type="button" className="icon-button is-apart" title="Leave out" aria-label={`Leave out ${nameOf(entry.path)}`} disabled={busy} onClick={() => onChoose(places.filter((place) => place !== entry.path))}><X size={16} /></button>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
      <div className="choose-head">
        <h2>{chosen.length ? "Add more" : tool.many ? `Click the ${kind} you want` : `Click the ${kind.slice(0, -1)} you want`}</h2>
        <div className="search">
          <Search size={16} aria-hidden="true" />
          <input value={typed} placeholder={`Search ${kind}`} aria-label={`Search ${kind}`} spellCheck={false} onChange={(event) => setTyped(event.target.value)} />
        </div>
        <button type="button" className="button" disabled={busy} onClick={onAdd}><Plus size={16} aria-hidden="true" />Add files</button>
      </div>
      <ul ref={rest} className="picks">
        {shown.map((entry) => (
          <li key={entry.path} className="pick" data-place={entry.path}>
            {face(entry, shown, `Choose ${nameOf(entry.path)}`, () => onChoose(tool.many ? [...places, entry.path] : [entry.path]))}
            <span>{parentOf(entry.path) || "Folders"}, {sizeText(entry.size)}</span>
          </li>
        ))}
      </ul>
      {!shown.length && <p className="choose-none">{wanted ? "Nothing found." : `There are no ${chosen.length ? "other " : ""}${kind} in your library. You can also drop files here.`}</p>}
      {look && open && (
        <Frame title={nameOf(open.path)} wide onClose={() => setLook(null)}>
          <Viewer
            root={library.root}
            entry={open}
            onPrevious={look.at > 0 ? () => setLook({ ...look, at: look.at - 1 }) : undefined}
            onNext={look.at < look.files.length - 1 ? () => setLook({ ...look, at: look.at + 1 }) : undefined}
            onClose={() => setLook(null)}
          />
        </Frame>
      )}
    </div>
  );
}
