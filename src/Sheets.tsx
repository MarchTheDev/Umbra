import { ChevronLeft, ChevronRight, RotateCw, Trash2 } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { beginDrag } from "./drag";
import { rearranged } from "./library";
import { useGlide } from "./motion";

interface Props<T extends { id: string }> {
  pages: T[];
  /** Draws a page small. */
  show: (page: T) => ReactNode;
  onChange: (pages: T[]) => void;
  onTurn: (page: T) => void;
  onOpen?: (page: T) => void;
  /** Whether the last page can be taken out too. */
  canBeEmpty?: boolean;
  /** Shown after the last page. */
  children?: ReactNode;
}

/** Pages side by side, to put in order, turn and take out. */
export function Sheets<T extends { id: string }>({ pages, show, onChange, onTurn, onOpen, canBeEmpty, children }: Props<T>) {
  const arrange = (id: string, target: string, after: boolean) =>
    onChange(rearranged(pages.map((page) => page.id), [id], target, after).map((name) => pages.find((page) => page.id === name)!));
  const list = useRef<HTMLOListElement>(null);
  useGlide(list, pages);
  return (
    <ol ref={list} className="sheets">
      {pages.map((page, index) => {
        const number = index + 1;
        const [before, next] = [pages[index - 1] as T | undefined, pages[index + 1] as T | undefined];
        return (
          <li
            key={page.id}
            className="sheet"
            data-place={page.id}
            onPointerDown={(event) => {
              if (!(event.target as HTMLElement).closest(".sheet-buttons")) beginDrag(event, { places: [page.id], arrangeable: true, onArrange: (_, target, after) => arrange(page.id, target, after) });
            }}
          >
            {onOpen ? <button type="button" className="sheet-picture" aria-label={`Change page ${number}`} title="Change" onClick={() => onOpen(page)}>{show(page)}</button> : <div className="sheet-picture">{show(page)}</div>}
            <div className="sheet-buttons">
              <button type="button" className="icon-button" title="Move back" aria-label={`Move page ${number} back`} disabled={!before} onClick={() => arrange(page.id, before!.id, false)}><ChevronLeft size={16} /></button>
              <span>{number}</span>
              <button type="button" className="icon-button" title="Move on" aria-label={`Move page ${number} on`} disabled={!next} onClick={() => arrange(page.id, next!.id, true)}><ChevronRight size={16} /></button>
              <button type="button" className="icon-button is-apart" title="Turn" aria-label={`Turn page ${number}`} onClick={() => onTurn(page)}><RotateCw size={15} /></button>
              <button type="button" className="icon-button" title="Take out" aria-label={`Take out page ${number}`} disabled={pages.length === 1 && !canBeEmpty} onClick={() => onChange(pages.filter((other) => other !== page))}><Trash2 size={15} /></button>
            </div>
          </li>
        );
      })}
      {children}
    </ol>
  );
}
