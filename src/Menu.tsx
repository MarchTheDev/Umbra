import { Check, type LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useLeaving } from "./motion";

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  keys?: string;
  danger?: boolean;
  /** Draws a line above it. */
  apart?: boolean;
  /** For a choice: whether it is the one now. */
  checked?: boolean;
  /** How far it is moved in. */
  depth?: number;
  act: () => void;
}

export interface OpenMenu {
  x: number;
  y: number;
  /** Where the menu ends when there is no room below. */
  above?: number;
  /** The least width. */
  width?: number;
  items: MenuItem[];
}

/** A menu at a point of the window. The arrow keys move through it. */
export function Menu({ menu, anchor, onClose }: { menu: OpenMenu; anchor?: RefObject<HTMLElement | null>; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: menu.x, top: menu.y });
  useLeaving(box, { transform: "translateY(3px) scale(.98)" });
  const before = useRef(document.activeElement as HTMLElement | null);

  useLayoutEffect(() => {
    const { offsetWidth, offsetHeight } = box.current!;
    setPlace({
      left: Math.max(8, Math.min(menu.x, window.innerWidth - offsetWidth - 8)),
      top: menu.above !== undefined && menu.y + offsetHeight > window.innerHeight - 8 && menu.above - offsetHeight > 8
        ? menu.above - offsetHeight
        : Math.max(8, Math.min(menu.y, window.innerHeight - offsetHeight - 8)),
    });
    (box.current!.querySelector<HTMLElement>('[aria-checked="true"]') ?? box.current!.querySelector("button"))?.focus();
  }, [menu]);

  useEffect(() => {
    const away = (event: Event) => {
      const target = event.target as Node;
      if (!box.current?.contains(target) && !anchor?.current?.contains(target)) onClose();
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  const close = () => {
    onClose();
    before.current?.focus();
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      close();
    }
    const buttons = [...box.current!.querySelectorAll("button")];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    // A letter goes to the next choice that begins with it.
    if (event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey) {
      const letter = event.key.toLowerCase();
      [...buttons.slice(at + 1), ...buttons.slice(0, at + 1)].find((button) => button.textContent!.trim().toLowerCase().startsWith(letter))?.focus();
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    buttons[(at + step + buttons.length) % buttons.length]?.focus();
  };

  return (
    <div ref={box} className="menu" role="menu" style={{ ...place, minWidth: menu.width }} onKeyDown={onKeyDown} onContextMenu={(event) => event.preventDefault()}>
      {menu.items.map(({ label, icon: Icon, keys, danger, apart, checked, depth = 0, act }, index) => (
        <button
          key={index}
          type="button"
          role={checked === undefined ? "menuitem" : "menuitemradio"}
          aria-checked={checked}
          className={`${danger ? "is-danger" : ""}${apart ? " is-apart" : ""}`}
          onClick={() => {
            close();
            act();
          }}
        >
          {Icon && <Icon size={16} aria-hidden="true" />}
          <span style={{ paddingLeft: depth * 14 }}>{label}</span>
          {checked && <Check size={16} strokeWidth={2.4} aria-hidden="true" />}
          {keys && <kbd>{keys}</kbd>}
        </button>
      ))}
    </div>
  );
}
