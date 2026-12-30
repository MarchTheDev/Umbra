import { ArrowLeft, Check, Files } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Entry, Snapshot } from "./api";
import { Choose } from "./Choose";
import { counted, nameOf, type View } from "./library";
import { Organise } from "./Organise";
import { Pages } from "./Pages";
import { Select } from "./Select";
import { canTake, sourceOf, TOOLS, type Made, type Tool } from "./toolbox";

/** What was saved, and how to get there. */
export interface Saved {
  text: string;
  show: () => void;
}

interface Props {
  library: Snapshot;
  view: View & { kind: "tools" };
  onView: (view: View) => void;
  /** Files that were just added from the computer. */
  added: string[];
  onAdd: () => void;
  /** Saves new files beside the one they were made from. Gives the problem back when it failed. */
  onMade: (made: Made, from: Entry) => Promise<string | Saved>;
  /** Saves over a file. */
  onSave: (opened: Entry, bytes: Uint8Array) => Promise<string | void>;
  onChanged: (changed: boolean) => void;
}

export function Tools({ library, view, onView, ...actions }: Props) {
  const files = view.files.flatMap((place) => library.entries.find((entry) => entry.path === place) ?? []);
  const tool = TOOLS.find(({ id }) => id === view.tool);
  if (tool) return <ToolPage library={library} tool={tool} files={files} onAll={() => onView({ kind: "tools", tool: null, files: view.files })} {...actions} />;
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

function ToolPage({ library, tool, files, added, onAdd, onAll, onMade, onSave, onChanged }: Omit<Props, "view" | "onView"> & { tool: Tool; files: Entry[]; onAll: () => void }) {
  const fitting = (places: string[]) => library.entries.filter((entry) => places.includes(entry.path) && canTake(tool, entry)).map((entry) => entry.path);
  const [places, setPlaces] = useState(() => fitting(files.map((file) => file.path)).slice(0, tool.many ? undefined : 1));
  const [options, setOptions] = useState<Record<string, string>>(() => Object.fromEntries(tool.options.map(({ id, usual }) => [id, usual])));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState<Saved | null>(null);
  /** What the pages were put in order as, for the tool that has its own screen. */
  const make = useRef<(() => Promise<Uint8Array>) | null>(null);
  const [changed, setChanged] = useState(false);

  // A file that was moved or deleted since is left out.
  const chosen = places.flatMap((place) => library.entries.find((entry) => entry.path === place) ?? []);
  const least = tool.many ?? 1;
  const ready = tool.run ? chosen.length >= least : changed;
  const choose = (next: string[]) => {
    setPlaces(next);
    setProblem("");
    setDone(null);
  };
  const set = (id: string, value: string) => {
    setOptions({ ...options, [id]: value });
    setProblem("");
    setDone(null);
  };
  // Files that were just added from the computer are what the person wants to use.
  const before = useRef(added);
  useEffect(() => {
    if (before.current === added) return;
    before.current = added;
    const fits = fitting(added).filter((place) => !places.includes(place));
    if (fits.length && !busy && !changed) choose(tool.many ? [...places, ...fits] : [fits[0]]);
  }, [added]);

  const run = async () => {
    setBusy(true);
    setProblem("");
    setDone(null);
    try {
      const answer = tool.run ? await onMade(await tool.run(chosen.map((entry) => sourceOf(library.root, entry)), options), chosen[0]) : await onSave(chosen[0], await make.current!());
      if (typeof answer === "string") setProblem(answer);
      else {
        setChanged(false);
        if (answer) setDone(answer);
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
    setBusy(false);
  };
  const missing = least - chosen.length;

  return (
    <section className="tool-page" aria-label={tool.title}>
      <div className="scan-main">
        <div className="viewer-bar">
          <button type="button" className="icon-button" title="All tools" aria-label="All tools" onClick={onAll}><ArrowLeft size={18} /></button>
          <h1>{tool.title}</h1>
          {!tool.many && chosen.length > 0 && <button type="button" className="button" disabled={busy || changed} onClick={() => choose([])}><Files size={16} aria-hidden="true" />Another file</button>}
        </div>
        {tool.many || !chosen.length ? (
          <Choose library={library} tool={tool} chosen={chosen} busy={busy} onChoose={choose} onAdd={onAdd} />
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
          <Pages
            key={chosen[0].path}
            root={library.root}
            entry={chosen[0]}
            stamp={tool.stamp && ((index) => tool.stamp!(options, index))}
            typed={options.how === "ranges" ? options.ranges : undefined}
            onType={(typed) => { if (!busy) set("ranges", typed); }}
            onFail={setProblem}
          />
        )}
      </div>
      <form className="details scan-side" onSubmit={(event) => { event.preventDefault(); if (ready && !busy) void run(); }}>
        {!tool.many && chosen.length > 0 && <h2>{nameOf(chosen[0].path)}</h2>}
        <p className="tool-text">{tool.text}</p>
        {tool.options.filter(({ shown }) => !shown || shown(options)).map((option) => {
          return (
            <div key={option.id} className="scan-field">
              <label htmlFor={`tool-${option.id}`}>{option.label}</label>
              {option.kind === "choice" ? (
                <Select label={option.label} value={options[option.id]} options={Object.entries(option.choices).map(([value, label]) => ({ value, label }))} disabled={busy} onChange={(value) => set(option.id, value)} />
              ) : (
                <input id={`tool-${option.id}`} type={option.kind} min={0} value={options[option.id]} autoComplete="off" disabled={busy} onChange={(event) => set(option.id, event.target.value)} />
              )}
              {option.kind !== "choice" && option.hint && <p className="adjust-note">{option.hint}</p>}
            </div>
          );
        })}
        <button type="submit" className="button is-main" disabled={!ready || busy}>{busy ? "Working..." : tool.button}</button>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {done && (
          <div className="tool-done" role="status">
            <Check size={18} strokeWidth={2.4} aria-hidden="true" />
            <strong>{done.text}</strong>
            <button type="button" className="button" onClick={done.show}>Show</button>
          </div>
        )}
        <p className="adjust-note">{tool.run && missing > 0 ? `Choose ${missing === least && least > 1 ? `at least ${least}` : missing === 1 && chosen.length ? "one more" : "a"} ${tool.takes === "pdf" ? "PDF" : "picture"}${missing === least && least > 1 ? "s" : ""} first.` : tool.run ? "Your files stay as they are. What is made is saved beside them." : "Saved over the file. The version before goes to the trash."}</p>
      </form>
    </section>
  );
}
