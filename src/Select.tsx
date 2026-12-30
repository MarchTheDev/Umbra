import { ChevronDown } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Menu, type OpenMenu } from "./Menu";

interface Option<T extends string> {
  value: T;
  label: string;
  /** How far it lies inside others. */
  depth?: number;
}

interface Props<T extends string> {
  /** Says what is chosen, for screen readers. */
  label: string;
  value: T;
  options: Option<T>[];
  /** Shown while there is nothing to choose. */
  empty?: string;
  disabled?: boolean;
  onChange: (value: T) => void;
}

/** A button that shows what is chosen and opens the rest as a menu. */
export function Select<T extends string>({ label, value, options, empty = "", disabled, onChange }: Props<T>) {
  const button = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const chosen = options.find((option) => option.value === value);

  const open = () => {
    const { left, bottom, top, width } = button.current!.getBoundingClientRect();
    setMenu({
      x: left,
      y: bottom + 4,
      above: top - 4,
      width,
      items: options.map((option) => ({ label: option.label, depth: option.depth, checked: option.value === value, act: () => onChange(option.value) })),
    });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    open();
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="select"
        aria-label={`${label}: ${chosen?.label ?? empty}`}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        disabled={disabled || !options.length}
        onClick={() => (menu ? setMenu(null) : open())}
        onKeyDown={onKeyDown}
      >
        <span>{chosen?.label ?? empty}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {menu && createPortal(<Menu menu={menu} anchor={button} onClose={() => setMenu(null)} />, document.body)}
    </>
  );
}
