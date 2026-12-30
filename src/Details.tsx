import { CalendarDays, ExternalLink, Eye, FolderOpen, Plus, Star, X } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import type { Change, Entry, Snapshot } from "./api";
import { counted, dateText, daysUntil, endingOf, expiryText, INBOX, isInside, nameOf, parentOf, sizeText } from "./library";
import { pop } from "./motion";
import { Thumbnail } from "./Thumbnail";

interface Props {
  library: Snapshot;
  /** What is selected, or open in the viewer. */
  entries: Entry[];
  /** In the viewer the file is already on screen, so its picture is left out. */
  viewing: boolean;
  onMark: (places: string[], change: Change) => void;
  onNewTag: (places: string[], name: string) => void;
  onOpen: (entry: Entry) => void;
  onOpenOutside: (entry: Entry) => void;
  onShow: (entry: Entry) => void;
  onDated: (entry: Entry) => void;
}

export function Details({ library, entries, viewing, onMark, onNewTag, onOpen, onOpenOutside, onShow, onDated }: Props) {
  const files = entries.filter((entry) => !entry.folder);
  const places = files.map((entry) => entry.path);
  const only = entries.length === 1 ? entries[0] : null;
  if (!entries.length) return <aside className="details is-empty"><p>Select a file to see its tags and dates.</p></aside>;

  const all = files.length > 0 && files.every((file) => library.files[file.path]?.important);
  return (
    <aside className="details" aria-label="Details">
      {only && !viewing && (
        <button type="button" className="details-picture" aria-label={`Open ${nameOf(only.path)}`} onClick={() => onOpen(only)}>
          <Thumbnail key={only.path} root={library.root} entry={only} iconSize={only.folder ? 88 : 52} />
        </button>
      )}
      <h2 key={places.join("|")}>{only ? nameOf(only.path) : counted(entries.length, "item")}</h2>
      {only?.folder && <p className="details-facts">{counted(library.entries.filter((entry) => !entry.folder && isInside(entry.path, only.path)).length, "file")}</p>}
      {only && !only.folder && (
        <dl className="details-facts">
          <dt>Folder</dt><dd>{parentOf(only.path) || "Folders"}</dd>
          <dt>Type</dt><dd>{endingOf(only.path).toUpperCase() || "Unknown"}, {sizeText(only.size)}</dd>
          <dt>Changed</dt><dd>{dateText(only.modified)}</dd>
        </dl>
      )}
      {files.length > 0 && (
        <>
          <button type="button" className="important-button" aria-pressed={all} onClick={(event) => { if (!all) pop(event.currentTarget.firstElementChild); onMark(places, { important: !all }); }}>
            <Star size={17} aria-hidden="true" />
            {all ? "Important" : "Mark as Important"}
          </button>
          <Tags key={`tags ${places.join("|")}`} library={library} places={places} onMark={onMark} onNewTag={onNewTag} />
          <ExpiryField key={`expiry ${places.join("|")}`} places={places} library={library} onMark={onMark} />
        </>
      )}
      {only && (
        <div className="details-buttons">
          {only.folder && only.path !== INBOX && <button type="button" className="button" onClick={() => onDated(only)}><CalendarDays size={16} aria-hidden="true" />Year and month folders</button>}
          {!viewing && <button type="button" className="button is-main" onClick={() => onOpen(only)}><Eye size={16} aria-hidden="true" />Open</button>}
          {!only.folder && <button type="button" className="button" onClick={() => onOpenOutside(only)}><ExternalLink size={16} aria-hidden="true" />Open in its program</button>}
          <button type="button" className="button" onClick={() => onShow(only)}><FolderOpen size={16} aria-hidden="true" />Show on disk</button>
        </div>
      )}
    </aside>
  );
}

function Tags({ library, places, onMark, onNewTag }: Pick<Props, "library" | "onMark" | "onNewTag"> & { places: string[] }) {
  const [adding, setAdding] = useState(false);
  const [typed, setTyped] = useState("");
  // With several files, the tags all of them have.
  const has = (tag: string) => places.every((place) => library.files[place]?.tags?.includes(tag));
  const tags = Object.keys(library.tags);
  const wanted = typed.trim().toLowerCase();
  const offered = tags.filter((tag) => !has(tag) && tag.toLowerCase().includes(wanted));
  const exact = tags.find((tag) => tag.toLowerCase() === wanted);
  const add = (tag: string) => {
    onMark(places, { addTag: tag });
    setTyped("");
    setAdding(false);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (exact) return add(exact);
    if (!wanted) return;
    onNewTag(places, typed.trim());
    setTyped("");
    setAdding(false);
  };
  return (
    <section>
      <h3>Tags</h3>
      <div className="tag-list">
        {tags.filter(has).map((tag) => (
          <span key={tag} className={`tag tag-${library.tags[tag]}`}>
            {tag}
            <button type="button" aria-label={`Remove ${tag}`} onClick={() => onMark(places, { removeTag: tag })}><X size={12} /></button>
          </span>
        ))}
        <button type="button" className="tag is-add" aria-expanded={adding} onClick={() => setAdding(!adding)}><Plus size={13} aria-hidden="true" />Add</button>
      </div>
      {adding && (
        <form className="tag-picker" onSubmit={submit} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") setAdding(false); }}>
          <input autoFocus value={typed} placeholder="Find or make a tag" aria-label="Find or make a tag" maxLength={40} onChange={(event) => setTyped(event.target.value)} />
          <div>
            {offered.map((tag) => <button key={tag} type="button" onClick={() => add(tag)}><span className={`tag-dot tag-${library.tags[tag]}`} />{tag}</button>)}
            {wanted && !exact && <button type="submit"><Plus size={14} aria-hidden="true" />Make "{typed.trim()}"</button>}
            {!offered.length && !wanted && <p>Type a name to make a tag.</p>}
          </div>
        </form>
      )}
    </section>
  );
}

function ExpiryField({ library, places, onMark }: Pick<Props, "library" | "onMark"> & { places: string[] }) {
  const id = useId();
  const dates = new Set(places.map((place) => library.files[place]?.expires ?? ""));
  const saved = dates.size === 1 ? [...dates][0] : "";
  const [date, setDate] = useState(saved);
  useEffect(() => setDate(saved), [saved]);
  const save = () => {
    // A date still being typed has a year such as 0002.
    if (date !== saved && (!date || Number(date.slice(0, 4)) >= 1900)) onMark(places, { expires: date });
  };
  return (
    <section>
      <h3><label htmlFor={id}>Expiry date</label></h3>
      <div className="expiry-field">
        <input id={id} type="date" value={date} max="9999-12-31" onChange={(event) => setDate(event.target.value)} onBlur={save} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") save(); }} />
        {saved && <button type="button" className="icon-button" title="Remove the date" aria-label="Remove the date" onClick={() => onMark(places, { expires: "" })}><X size={16} /></button>}
      </div>
      {saved && <p className={daysUntil(saved) < 0 ? "problem" : ""}>{expiryText(daysUntil(saved))}</p>}
    </section>
  );
}
