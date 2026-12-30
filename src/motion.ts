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
