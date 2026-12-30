import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Dated, Entry } from "./api";
import { FolderShape } from "./FileIcon";
import { canMoveTo, INBOX, nameOf } from "./library";
import { useLeaving } from "./motion";

export const COLOURS = ["blue", "green", "orange", "purple", "red", "teal", "yellow", "slate"];

const DATED: { value: Dated | null; label: string; example: string }[] = [
  { value: "month", label: "Years and months", example: "2026 / 12 December" },
  { value: "year", label: "Years", example: "2026" },
  { value: null, label: "Off", example: "Folders already made stay" },
];

/** What a dialog does when confirmed. A text answer is shown as the problem, and the dialog stays. */
type Confirm<T extends unknown[] = []> = (...value: T) => Promise<string | void>;

export type OpenDialog =
  | { kind: "name"; title: string; button: string; value: string; onConfirm: Confirm<[string]> }
  | { kind: "tag"; title: string; name: string; colour: string; onConfirm: Confirm<[string, string]>; onDelete?: () => void }
  | { kind: "folder"; places: string[]; folders: Entry[]; onConfirm: Confirm<[string]> }
  | { kind: "dated"; title: string; by: Dated | null; onConfirm: Confirm<[Dated | null]> }
  | { kind: "confirm"; title: string; text: string; button: string; onConfirm: Confirm };

export function Dialog({ dialog, onClose }: { dialog: OpenDialog; onClose: () => void }) {
  const [name, setName] = useState(dialog.kind === "name" ? dialog.value : dialog.kind === "tag" ? dialog.name : "");
  const [colour, setColour] = useState(dialog.kind === "tag" ? dialog.colour : "");
  const [folder, setFolder] = useState<string | null>(null);
  const [by, setBy] = useState<Dated | null>(dialog.kind === "dated" ? (dialog.by ?? "month") : null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    const answer = await (dialog.kind === "name"
      ? dialog.onConfirm(name)
      : dialog.kind === "tag"
        ? dialog.onConfirm(name, colour)
        : dialog.kind === "folder"
          ? dialog.onConfirm(folder!)
          : dialog.kind === "dated"
            ? dialog.onConfirm(by)
            : dialog.onConfirm());
    setBusy(false);
    if (answer) setProblem(answer);
    else onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy) void confirm();
  };

  const title = dialog.kind === "folder" ? "Move to" : dialog.title;
  const button = dialog.kind === "folder" ? "Move" : dialog.kind === "tag" || dialog.kind === "dated" ? "Save" : dialog.button;
  const ready = dialog.kind === "confirm" || dialog.kind === "dated" || (dialog.kind === "folder" ? folder !== null : !!name.trim());

  return (
    <Frame title={title} onClose={onClose}>
      <form onSubmit={submit}>
        {(dialog.kind === "name" || dialog.kind === "tag") && <NameField value={name} problem={problem} onChange={(value) => { setName(value); setProblem(""); }} />}
        {dialog.kind === "tag" && (
          <fieldset className="colours">
            <legend>Colour</legend>
            {COLOURS.map((item) => (
              <label key={item} title={item} className={`tag-${item}`}>
                <input type="radio" name="colour" checked={item === colour} aria-label={item} onChange={() => setColour(item)} />
                <span />
              </label>
            ))}
          </fieldset>
        )}
        {dialog.kind === "folder" && <FolderPicker places={dialog.places} folders={dialog.folders} chosen={folder} onChoose={setFolder} />}
        {dialog.kind === "dated" && (
          <>
            <p>Files here go into a folder for the date they were last changed. Files you add later do too.</p>
            <div className="options" role="radiogroup" aria-label="Folders by date">
              {DATED.map(({ value, label, example }) => (
                <label key={label}>
                  <input type="radio" name="dated" checked={by === value} onChange={() => setBy(value)} />
                  <span>{label}</span>
                  <small>{example}</small>
                </label>
              ))}
            </div>
          </>
        )}
        {dialog.kind === "confirm" && <p>{dialog.text}</p>}
        {problem && dialog.kind !== "name" && dialog.kind !== "tag" && <p className="problem" role="alert">{problem}</p>}
        <footer>
          {dialog.kind === "tag" && dialog.onDelete && (
            <button type="button" className="button is-danger is-first" onClick={() => { onClose(); dialog.onDelete!(); }}>Delete tag</button>
          )}
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button type="submit" className={`button ${dialog.kind === "confirm" ? "is-danger-fill" : "is-main"}`} disabled={!ready || busy}>{button}</button>
        </footer>
      </form>
    </Frame>
  );
}

/** A dialog. A wide one is filled by what is in it, which shows the title itself. */
export function Frame({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => box.current?.showModal(), []);
  useLeaving(box);
  return (
    <dialog
      ref={box}
      className={wide ? "is-wide" : undefined}
      aria-labelledby={wide ? undefined : id}
      aria-label={wide ? title : undefined}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onKeyDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.target === box.current && onClose()}
    >
      {wide ? children : (
        <div className="dialog-body">
          <h2 id={id}>{title}</h2>
          {children}
        </div>
      )}
    </dialog>
  );
}

function NameField({ value, problem, onChange }: { value: string; problem: string; onChange: (value: string) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => {
    // The ending stays out of the selection, so typing a new name keeps it.
    const dot = value.lastIndexOf(".");
    // The dialog opens after this effect, and only a visible field keeps a selection.
    const frame = requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(0, dot > 0 ? dot : value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="field">
      <label htmlFor={id}>Name</label>
      <input ref={field} id={id} value={value} autoComplete="off" spellCheck={false} aria-invalid={!!problem} aria-describedby={`${id}-problem`} onChange={(event) => onChange(event.target.value)} />
      <p id={`${id}-problem`} className="problem" role="alert">{problem}</p>
    </div>
  );
}

function FolderPicker({ places, folders, chosen, onChoose }: { places: string[]; folders: Entry[]; chosen: string | null; onChoose: (folder: string) => void }) {
  const rows = [{ path: INBOX, name: INBOX, depth: 0 }, { path: "", name: "All folders", depth: 0 }].concat(
    folders.filter((folder) => folder.path !== INBOX).map(({ path }) => ({ path, name: nameOf(path), depth: path.split("/").length })),
  );
  return (
    <div className="folder-picker" role="radiogroup" aria-label="Folder">
      {rows.map(({ path, name, depth }) => (
        <label key={path} style={{ paddingLeft: 10 + depth * 18 }}>
          <input type="radio" name="folder" checked={chosen === path} disabled={!canMoveTo(places, path)} onChange={() => onChoose(path)} />
          <FolderShape size={18} />
          <span>{name}</span>
        </label>
      ))}
    </div>
  );
}
