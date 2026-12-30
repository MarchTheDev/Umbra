import type { PointerEvent as ReactPointerEvent } from "react";
import { cancelLift, clearArrangement, dropZone, liftForDrag, nearestRestingRow, restingRow, restRect, settleArrangement, showArrangement, type DropZone } from "./arrange";
import { canMoveTo, counted, nameOf } from "./library";
import { motionAllowed, settled } from "./motion";

/** Rows and cards carry `data-place`, and everything that takes a drop `data-drop-folder`. */
const ROW = "[data-place]";
const FOLDER = "[data-drop-folder]";

interface Drag {
  /** What moves: the pressed item, or the whole selection it is part of. */
  places: string[];
  /** Whether the items around it can be put in another order. */
  arrangeable: boolean;
  /** Missing when they can't go to a folder. */
  onMove?: (places: string[], folder: string) => Promise<unknown>;
  onArrange: (places: string[], target: string, after: boolean) => void;
}

let lit: HTMLElement | null = null;
/** Lights the folder that would take the drop, and only that one. */
export function lightFolder(element: HTMLElement | null) {
  if (element === lit) return;
  lit?.removeAttribute("data-drop-here");
  element?.setAttribute("data-drop-here", "");
  document.body.classList.toggle("is-over-folder", !!element);
  lit = element;
}

/** The small label under the pointer that says what a drop will do. */
function makeLabel() {
  const label = document.createElement("div");
  label.className = "drag-label";
  document.body.append(label);
  return {
    show(text: string, x: number, y: number) {
      label.textContent = text;
      label.classList.toggle("is-shown", !!text);
      label.style.transform = `translate(${Math.min(x + 14, window.innerWidth - label.offsetWidth - 8)}px, ${y + 16}px)`;
    },
    remove: () => label.remove(),
  };
}

/** Keeps the click that ends a drag from also opening or selecting. */
function swallowClick() {
  const swallow = (event: MouseEvent) => event.stopPropagation();
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", swallow, true), 0);
}

/** Starts watching a press on an item; it becomes a drag once the pointer has moved a little. */
export function beginDrag(event: ReactPointerEvent<HTMLElement>, drag: Drag) {
  if (event.button !== 0 || event.pointerType === "touch") return;
  const source = event.currentTarget;
  const { pointerId, clientX: startX, clientY: startY } = event;
  const group = source.parentElement!;
  let label: ReturnType<typeof makeLabel> | null = null;
  let folder: string | null = null;
  let beside: { place: string; after: boolean } | null = null;
  let held: { row: HTMLElement; zone: DropZone } | null = null;

  const start = () => {
    label = makeLabel();
    document.body.classList.add("is-dragging");
    for (const row of document.querySelectorAll<HTMLElement>(ROW)) {
      row.toggleAttribute("data-moving", row !== source && drag.places.includes(row.dataset.place!));
    }
    liftForDrag(source, startX, startY);
  };

  const aim = (x: number, y: number) => {
    folder = null;
    beside = null;
    const hit = document.elementFromPoint(x, y);
    const seen = hit?.closest<HTMLElement>(ROW);
    // Between two items, or in the room made for this one, the nearest item counts.
    const row = seen ? (seen.parentElement === group ? restingRow(seen, ROW, x, y) : null) : group.contains(hit) ? nearestRestingRow<HTMLElement>(ROW, x, y) : null;
    if (row && row !== source && row.parentElement === group) {
      const rect = restRect(row);
      const card = row.offsetWidth < group.offsetWidth * 0.7;
      const ratio = card ? (x - rect.left) / rect.width : (y - rect.top) / rect.height;
      const takes = !!drag.onMove && row.dataset.dropFolder !== undefined && canMoveTo(drag.places, row.dataset.dropFolder);
      const zone = drag.arrangeable ? dropZone(ratio, card ? rect.width : rect.height, takes, held?.row === row ? held.zone : null) : "into";
      held = { row, zone };
      if (zone !== "into") {
        beside = { place: row.dataset.place!, after: zone === "after" };
        showArrangement(source, row, beside.after, (element) => element.matches(ROW));
        lightFolder(null);
        return "";
      }
    } else if (row === source) {
      lightFolder(null);
      return "";
    }
    clearArrangement();
    const target = (row?.dataset.dropFolder !== undefined ? row : hit?.closest<HTMLElement>(FOLDER)) ?? null;
    const place = target?.dataset.dropFolder;
    const takes = !!drag.onMove && place !== undefined && canMoveTo(drag.places, place);
    lightFolder(takes ? target : null);
    if (!takes) return drag.places.length > 1 ? counted(drag.places.length, "item") : "";
    folder = place;
    return `Move ${drag.places.length > 1 ? counted(drag.places.length, "item") : ""} to ${place ? nameOf(place) : "All folders"}`.replace("  ", " ");
  };

  const move = (next: PointerEvent) => {
    if (next.pointerId !== pointerId) return;
    if (!label) {
      if (Math.hypot(next.clientX - startX, next.clientY - startY) < 5) return;
      start();
    }
    next.preventDefault();
    label?.show(aim(next.clientX, next.clientY), next.clientX, next.clientY);
  };

  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", drop);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("blur", cancel);
    window.removeEventListener("keydown", escape, true);
    if (!label) return;
    label.remove();
    lightFolder(null);
    document.body.classList.remove("is-dragging");
    for (const row of document.querySelectorAll("[data-moving]")) row.removeAttribute("data-moving");
  };

  const drop = (next: PointerEvent) => {
    if (next.pointerId !== pointerId) return;
    const moved = !!label;
    stop();
    if (!moved) return;
    swallowClick();
    if (beside) {
      settleArrangement();
      settled();
      drag.onArrange(drag.places, beside.place, beside.after);
    } else if (folder !== null && drag.onMove) {
      // It sinks into the folder, and is gone from here once the library says so.
      const sink = motionAllowed() ? source.animate([{}, { opacity: 0, scale: "0.85" }], { duration: 150, easing: "ease-in", fill: "forwards" }) : null;
      void drag.onMove(drag.places, folder).finally(() => sink?.cancel());
    }
  };

  const cancel = () => {
    stop();
    clearArrangement();
    cancelLift();
  };
  const escape = (key: KeyboardEvent) => {
    if (key.key !== "Escape" || !label) return;
    key.preventDefault();
    key.stopPropagation();
    cancel();
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", drop);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("blur", cancel);
  window.addEventListener("keydown", escape, true);
}
