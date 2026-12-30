import { useLayoutEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";

export const EASE = "cubic-bezier(.2, 0, 0, 1)";

/** Whether the person's system asks for movement to be shown. */
export function motionAllowed(): boolean {
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Shows something that was just turned coming from how it lay before. `grown` is how much larger it is now. */
export function spin(element: Element, degrees: number, grown = 1) {
  if (degrees && motionAllowed()) element.animate([{ transform: `rotate(${-degrees}deg) scale(${1 / grown})` }, { transform: "none" }], { duration: 340, easing: EASE });
}

/** The shortest way from one turn to another. */
export const turnBetween = (from: number, to: number) => ((to - from + 540) % 360) - 180;

/** Changes the page, and lets the browser move from how it looked to how it looks after. `kind` tells the style sheet what moves as one piece. */
export function morph(kind: string, update: () => void) {
  const root = document.documentElement;
  if (!document.startViewTransition || !motionAllowed() || root.dataset.morph) return update();
  root.dataset.morph = kind;
  const done = () => { delete root.dataset.morph; };
  document.startViewTransition(() => flushSync(update)).finished.then(done, done);
}

/** Leaves a copy of something that goes away in its place, which fades and is gone. */
export function leaveBehind(element: HTMLElement, frames: Keyframe, duration = 160) {
  if (!motionAllowed()) return;
  const { left, top, width, height } = element.getBoundingClientRect();
  const copy = element.cloneNode(true) as HTMLElement;
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  copy.removeAttribute("id");
  Object.assign(copy.style, { position: "fixed", left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, margin: "0", animation: "none", pointerEvents: "none", zIndex: "70" });
  document.body.append(copy);
  copy.scrollTop = element.scrollTop;
  // A copied canvas is blank until it is drawn on.
  const drawn = element.querySelectorAll("canvas");
  copy.querySelectorAll("canvas").forEach((canvas, at) => { if (drawn[at].width && drawn[at].height) canvas.getContext("2d")?.drawImage(drawn[at], 0, 0); });
  copy.animate([{}, { opacity: 0, ...frames }], { duration, easing: "ease-in", fill: "forwards" }).onfinish = () => copy.remove();
  return copy;
}

/** Lets something fade when it is no longer shown. */
export function useLeaving(box: RefObject<HTMLElement | null>, frames: Keyframe = {}) {
  useLayoutEffect(() => {
    const element = box.current;
    return () => {
      const copy = element?.getClientRects().length ? leaveBehind(element, frames) : null;
      // React also calls this only to try it out. Then the element is still there a moment later.
      queueMicrotask(() => { if (element?.isConnected) copy?.remove(); });
    };
  }, []);
}

let held = 0;
/** A drag has put the things of a list in their places itself. */
export const settled = () => { held = performance.now(); };

/** The things of a list go to their new places when it changes, new ones come in and others leave. Each has its name in `data-place`. */
export function useGlide(list: RefObject<HTMLElement | null>, when: unknown) {
  const before = useRef<{ places: Map<string, { left: number; top: number }>; layout: string } | null>(null);
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) {
      before.current = null;
      return;
    }
    const places = new Map<string, { left: number; top: number }>();
    const was = before.current?.layout === box.className && performance.now() - held > 500 && motionAllowed() ? before.current.places : null;
    const { top: low, bottom: high } = (box.closest(".files-scroll, .sheets-scroll") ?? box).getBoundingClientRect();
    const items = [...box.children].filter((item): item is HTMLElement => item instanceof HTMLElement && !!item.dataset.place);
    for (const item of items) places.set(item.dataset.place!, { left: item.offsetLeft, top: item.offsetTop });
    before.current = { places, layout: box.className };
    if (!was?.size) return;
    const shift = box.getBoundingClientRect().top;
    for (const item of items) {
      const at = places.get(item.dataset.place!)!;
      const from = was.get(item.dataset.place!);
      // Only what is seen is worth moving.
      if (Math.min(at.top, from?.top ?? at.top) + shift > high || Math.max(at.top, from?.top ?? at.top) + shift + item.offsetHeight < low) continue;
      if (!from) item.animate([{ opacity: 0, transform: "scale(.94)" }, {}], { duration: 220, easing: EASE });
      else if (from.left !== at.left || from.top !== at.top) item.animate([{ transform: `translate(${from.left - at.left}px, ${from.top - at.top}px)` }, { transform: "none" }], { duration: 260, easing: EASE });
    }
  }, [when]);
}

/** Lets the mark behind the chosen one of some buttons glide there from the one before. The style sheet draws it as `::before`. */
export function useMark(box: RefObject<HTMLElement | null>, chosen: string) {
  const before = useRef<{ item: Element; left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const item = box.current?.querySelector<HTMLElement>(chosen);
    const was = before.current;
    if (!item) {
      before.current = null;
      return;
    }
    const { left, top } = item.getBoundingClientRect();
    before.current = { item, left, top };
    if (!was || was.item === item || !motionAllowed()) return;
    item.animate([{ transform: `translate(${was.left - left}px, ${was.top - top}px)` }, { transform: "none" }], { duration: 240, easing: EASE, pseudoElement: "::before" });
  });
}

/** A small jump, for a star that was just given. */
export function pop(element: Element | null) {
  if (element && motionAllowed()) element.animate([{ transform: "scale(.6)" }, { transform: "scale(1.35)", offset: 0.45 }, { transform: "none" }], { duration: 320, easing: "ease-out" });
}
