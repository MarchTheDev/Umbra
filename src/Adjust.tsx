import { Maximize, RotateCw, ScanSearch } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Cropper } from "./Cropper";
import { NO_FILTERS, type Filter, type Filters } from "./filters";
import { draw, paperIn, turned, UNCHANGED, type Drawable, type PictureEdit } from "./pictures";
import { isWhole, WHOLE } from "./shape";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "none", label: "Original" },
  { value: "document", label: "Document" },
  { value: "grey", label: "Grey" },
  { value: "black", label: "Black and white" },
];

interface Props {
  picture: Drawable;
  edit: PictureEdit;
  /** `group` names changes that belong together, such as those of one drag. */
  onChange: (edit: PictureEdit, group?: string) => void;
  /** Gives the filter to the other pages too. Missing when there are none. */
  onFilterAll?: () => void;
  /** Shown under the choices. */
  children?: ReactNode;
}

/** A picture with its borders to pull, and its filters beside it. */
export function Adjust({ picture, edit, onChange, onFilterAll, children }: Props) {
  const [found, setFound] = useState(true);
  const filter = (change: Partial<Filters>, group?: string) => onChange({ ...edit, filters: { ...edit.filters, ...change } }, group);
  const findPaper = () => {
    const corners = paperIn(draw(picture, { ...UNCHANGED, turn: edit.turn }, 1200), true);
    setFound(!isWhole(corners));
    if (!isWhole(corners)) onChange({ ...edit, corners });
  };
  return (
    <div className="adjust">
      <Cropper picture={picture} edit={edit} onChange={(corners) => onChange({ ...edit, corners }, "borders")} />
      <aside className="details" aria-label="Changes">
        <section>
          <h3>Borders</h3>
          <div className="adjust-buttons">
            <button type="button" className="button" onClick={findPaper}><ScanSearch size={16} aria-hidden="true" />Find paper</button>
            <button type="button" className="button" disabled={isWhole(edit.corners)} onClick={() => onChange({ ...edit, corners: WHOLE })}><Maximize size={15} aria-hidden="true" />Whole</button>
            <button type="button" className="button" onClick={() => onChange(turned(edit))}><RotateCw size={15} aria-hidden="true" />Turn</button>
          </div>
          {!found && <p className="adjust-note" role="status">No edge of paper found. Drag the corners instead.</p>}
        </section>
        <section>
          <h3>Filter</h3>
          <div className="filters" role="group" aria-label="Filter">
            {FILTERS.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={edit.filters.filter === value} onClick={() => filter({ filter: value })}>
                <Sample picture={picture} edit={edit} filter={value} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </section>
        <Slider label="Brightness" value={edit.filters.brightness} onChange={(brightness) => filter({ brightness }, "brightness")} />
        <Slider label="Contrast" value={edit.filters.contrast} onChange={(contrast) => filter({ contrast }, "contrast")} />
        {onFilterAll && <button type="button" className="button" onClick={onFilterAll}>Use this filter on all pages</button>}
        {children}
      </aside>
    </div>
  );
}

function Sample({ picture, edit: { turn, corners }, filter }: { picture: Drawable; edit: PictureEdit; filter: Filter }) {
  const place = useRef<HTMLDivElement>(null);
  const small = useMemo(() => draw(picture, UNCHANGED, 480), [picture]);
  // A moment later, so that it does not hold up what is happening in the large picture.
  useEffect(() => {
    const timer = window.setTimeout(() => place.current!.replaceChildren(draw(small, { turn, corners, filters: { ...NO_FILTERS, filter } })), 80);
    return () => window.clearTimeout(timer);
  }, [small, turn, corners, filter]);
  return <div ref={place} className="filter-sample" />;
}

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="slider">
      <span>{label}</span>
      <output>{value > 0 ? `+${value}` : value}</output>
      <input type="range" min={-100} max={100} value={value} onChange={(event) => onChange(Number(event.target.value))} onDoubleClick={() => onChange(0)} />
    </label>
  );
}
