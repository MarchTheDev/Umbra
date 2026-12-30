import { useEffect, useRef } from "react";

/** Calls `act` on Ctrl+Z, except where something is being typed: there the field takes its own letters back. */
export function useUndoKey(act: () => void) {
  const latest = useRef(act);
  latest.current = act;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "z") return;
      const target = event.target as HTMLElement;
      if (target.closest("dialog, textarea, input:not([type=date]):not([type=checkbox]):not([type=radio]):not([type=range])")) return;
      event.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** The states something had before, for what is not saved yet. */
export class Past<T> {
  private states: { value: T; group?: string; at: number }[] = [];

  /** Keeps a state before it changes. Quick changes of one group, such as a drag, are taken back together. */
  keep(value: T, group?: string, at = Date.now()) {
    const last = this.states.at(-1);
    if (group && last?.group === group && at - last.at < 700) last.at = at;
    else this.states.push({ value, group, at });
  }

  back(): T | undefined {
    return this.states.pop()?.value;
  }

  /** Changes every state that is kept, for what must stay whatever is taken back. */
  each(change: (value: T) => T) {
    this.states = this.states.map((state) => ({ ...state, value: change(state.value) }));
  }
}
