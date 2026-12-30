import { ArrowDown, ArrowUp, Check, FilePlus, Search, X } from "lucide-react";
import { useRef, useState } from "react";
import type { Entry, Snapshot } from "./api";
import { Frame } from "./Dialogs";
import { FileIcon } from "./FileIcon";
import { counted, nameOf, parentOf, sizeText, type View } from "./library";
import { Organise } from "./Organise";
import { Select } from "./Select";
import { canTake, sourceOf, TOOLS, type Made, type Tool } from "./toolbox";

interface Props {
  library: Snapshot;
  view: View & { kind: "tools" };
  onView: (view: View) => void;
  /** Saves new files beside the one they were made from. Gives the problem back when it failed. */
  onMade: (made: Made, from: Entry) => Promise<string | void>;
  /** Saves over a file. */
  onSave: (opened: Entry, bytes: Uint8Array) => Promise<string | void>;
  onChanged: (changed: boolean) => void;
}

export function Tools({ library, view, onView, ...actions }: Props) {
  const files = view.files.flatMap((place) => library.entries.find((entry) => entry.path === place) ?? []);
  const tool = TOOLS.find(({ id }) => id === view.tool);
  if (tool) return <ToolPage library={library} tool={tool} files={files} {...actions} />;
  const fits = (one: Tool) => files.every((file) => canTake(one, file)) && (files.length < 2 || !!one.many);
  return (
    <section className="files tools">
      <div className="toolbar">
        <div className="toolbar-title">
          <h1>Tools</h1>
          {files.length > 0 && <p>For {files.length === 1 ? nameOf(files[0].path) : counted(files.length, "file")}</p>}
        </div>
        {files.length > 0 && <button type="button" className="button" onClick={() => onView({ kind: "tools", tool: null, files: [] })}>Show all tools</button>}
      </div>
      <div className="files-scroll">
        {(["pdf", "image"] as const).map((takes) => {
          const group = TOOLS.filter((one) => one.takes === takes && fits(one));
          if (!group.length) return null;
          return (
            <section key={takes}>
              <h2>{takes === "pdf" ? "PDF" : "Pictures"}</h2>
              <div className="tool-grid">
                {group.map(({ id, title, text, icon: Icon }) => (
                  <button key={id} type="button" className={`tool kind-${takes}`} onClick={() => onView({ kind: "tools", tool: id, files: view.files })}>
                    <Icon size={22} strokeWidth={1.7} aria-hidden="true" />
                    <strong>{title}</strong>
                    <span>{text}</span>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}

function ToolPage({ library, tool, files, onMade, onSave, onChanged }: Omit<Props, "view" | "onView"> & { tool: Tool; files: Entry[] }) {
  const [places, setPlaces] = useState(() => files.filter((file) => canTake(tool, file)).slice(0, tool.many ? undefined : 1).map((file) => file.path));
  const [options, setOptions] = useState<Record<string, string>>(() => Object.fromEntries(tool.options.map(({ id, usual }) => [id, usual])));
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  /** What the pages were put in order as, for the tool that has its own screen. */
  const make = useRef<(() => Promise<Uint8Array>) | null>(null);
  const [changed, setChanged] = useState(false);

  // A file that was moved or deleted since is left out.
  const chosen = places.flatMap((place) => library.entries.find((entry) => entry.path === place) ?? []);
  const ready = tool.run ? chosen.length >= (tool.many ?? 1) : changed;
  const choose = (next: string[]) => {
    setPlaces(next);
    setProblem("");
  };
  const run = async () => {
    setBusy(true);
    setProblem("");
    try {
      const text = tool.run ? await onMade(await tool.run(chosen.map((entry) => sourceOf(library.root, entry)), options), chosen[0]) : await onSave(chosen[0], await make.current!());
      if (text) setProblem(text);
      else setChanged(false);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
    setBusy(false);
  };
  const move = (index: number, by: number) => {
    const next = [...places];
    next.splice(index + by, 0, ...next.splice(index, 1));
    choose(next);
  };
  const pick = <button type="button" className="button" disabled={busy} onClick={() => setPicking(true)}><FilePlus size={16} aria-hidden="true" />{!chosen.length ? (tool.many ? "Choose files" : "Choose a file") : tool.many ? "Add files" : "Another file"}</button>;

  return (
    <section className="tool-page" aria-label={tool.title}>
      <div className="scan-main">
        <div className="viewer-bar">
          <h1>{tool.title}</h1>
          {chosen.length > 0 && pick}
        </div>
        {!chosen.length ? (
          <div className="empty">
            <tool.icon size={42} strokeWidth={1.4} aria-hidden="true" />
            <strong>{tool.takes === "pdf" ? (tool.many ? "Which PDFs?" : "Which PDF?") : "Which pictures?"}</strong>
            <span>{tool.text}</span>
            {pick}
          </div>
        ) : !tool.run ? (
          <Organise
            key={`${chosen[0].path} ${chosen[0].modified}`}
            root={library.root}
            entry={chosen[0]}
            onChange={(next) => {
              make.current = next;
              setChanged(!!next);
              onChanged(!!next);
            }}
            onFail={setProblem}
          />
        ) : (
          <ol className="tool-files">
            {chosen.map((entry, index) => (
              <li key={entry.path}>
                <FileIcon entry={entry} size={22} />
                <div>
                  <strong>{nameOf(entry.path)}</strong>
                  <span>{parentOf(entry.path) || "Folders"}, {sizeText(entry.size)}</span>
                </div>
                {chosen.length > 1 && (
                  <>
                    <button type="button" className="icon-button" title="Move up" aria-label={`Move ${nameOf(entry.path)} up`} disabled={!index || busy} onClick={() => move(index, -1)}><ArrowUp size={16} /></button>
                    <button type="button" className="icon-button" title="Move down" aria-label={`Move ${nameOf(entry.path)} down`} disabled={index === chosen.length - 1 || busy} onClick={() => move(index, 1)}><ArrowDown size={16} /></button>
                  </>
                )}
                <button type="button" className="icon-button" title="Leave out" aria-label={`Leave out ${nameOf(entry.path)}`} disabled={busy} onClick={() => choose(places.filter((place) => place !== entry.path))}><X size={16} /></button>
              </li>
            ))}
          </ol>
        )}
      </div>
      <form className="details scan-side" onSubmit={(event) => { event.preventDefault(); if (ready && !busy) void run(); }}>
        <p className="tool-text">{tool.text}</p>
        {tool.options.filter(({ shown }) => !shown || shown(options)).map((option) => {
          const set = (value: string) => {
            setOptions({ ...options, [option.id]: value });
            setProblem("");
          };
          return (
            <div key={option.id} className="scan-field">
              <label htmlFor={`tool-${option.id}`}>{option.label}</label>
              {option.kind === "choice" ? (
                <Select label={option.label} value={options[option.id]} options={Object.entries(option.choices).map(([value, label]) => ({ value, label }))} disabled={busy} onChange={set} />
              ) : (
                <input id={`tool-${option.id}`} type={option.kind} min={0} value={options[option.id]} autoComplete="off" disabled={busy} onChange={(event) => set(event.target.value)} />
              )}
              {option.kind !== "choice" && option.hint && <p className="adjust-note">{option.hint}</p>}
            </div>
          );
        })}
        <button type="submit" className="button is-main" disabled={!ready || busy}>{busy ? "Working..." : tool.button}</button>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <p className="adjust-note">{tool.run ? "Your files stay as they are. What is made is saved beside them." : "Saved over the file. The version before goes to the trash."}</p>
      </form>
      {picking && <Picker library={library} tool={tool} chosen={tool.many ? places : []} onClose={() => setPicking(false)} onPick={(picked) => { choose(tool.many ? [...places, ...picked] : picked); setPicking(false); }} />}
    </section>
  );
}

/** Files of the library that a tool can work on. */
function Picker({ library, tool, chosen, onPick, onClose }: { library: Snapshot; tool: Tool; chosen: string[]; onPick: (places: string[]) => void; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const all = library.entries.filter((entry) => canTake(tool, entry) && !chosen.includes(entry.path)).sort((a, b) => b.modified - a.modified);
  const shown = all.filter((entry) => entry.path.toLowerCase().includes(typed.trim().toLowerCase()));
  const pick = (place: string) => setPicked(!tool.many ? [place] : picked.includes(place) ? picked.filter((other) => other !== place) : [...picked, place]);
  return (
    <Frame title={tool.many ? "Choose files" : "Choose a file"} onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); if (picked.length) onPick(picked); }}>
        <div className="search picker-search">
          <Search size={16} aria-hidden="true" />
          <input autoFocus value={typed} placeholder="Search" aria-label="Search files" onChange={(event) => setTyped(event.target.value)} />
        </div>
        <div className="folder-picker file-picker" role="group" aria-label="Files">
          {shown.map((entry) => (
            <label key={entry.path} onDoubleClick={() => onPick(picked.includes(entry.path) ? picked : [...(tool.many ? picked : []), entry.path])}>
              <input type={tool.many ? "checkbox" : "radio"} name="file" checked={picked.includes(entry.path)} onChange={() => pick(entry.path)} />
              <FileIcon entry={entry} size={19} />
              <span>{nameOf(entry.path)}</span>
              <small>{parentOf(entry.path)}</small>
              <Check size={16} aria-hidden="true" />
            </label>
          ))}
          {!shown.length && <p>{all.length ? "Nothing found." : `There are no other ${tool.takes === "pdf" ? "PDFs" : "pictures"} in your library.`}</p>}
        </div>
        <footer>
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="button is-main" disabled={!picked.length}>{picked.length > 1 ? `Choose ${picked.length}` : "Choose"}</button>
        </footer>
      </form>
    </Frame>
  );
}
