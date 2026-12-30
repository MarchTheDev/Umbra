import type { LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  keys?: string;
  danger?: boolean;
  /** Draws a line above it. */
  apart?: boolean;
  checked?: boolean;
  act: () => void;
}

export interface OpenMenu {
  x: number;
  y: number;
  items: MenuItem[];
}

/** A menu at a point of the window. The arrow keys move through it. */
export function Menu({ menu, onClose }: { menu: OpenMenu; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: menu.x, top: menu.y });
  const before = useRef(document.activeElement as HTMLElement | null);

  useLayoutEffect(() => {
    const { offsetWidth, offsetHeight } = box.current!;
    setPlace({
      left: Math.max(8, Math.min(menu.x, window.innerWidth - offsetWidth - 8)),
      top: Math.max(8, Math.min(menu.y, window.innerHeight - offsetHeight - 8)),
    });
    box.current!.querySelector("button")?.focus();
  }, [menu]);

  useEffect(() => {
    const away = (event: Event) => {
      if (!box.current?.contains(event.target as Node)) onClose();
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
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const buttons = [...box.current!.querySelectorAll("button")];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(at + step + buttons.length) % buttons.length]?.focus();
  };

  return (
    <div ref={box} className="menu" role="menu" style={place} onKeyDown={onKeyDown} onContextMenu={(event) => event.preventDefault()}>
      {menu.items.map(({ label, icon: Icon, keys, danger, apart, checked, act }) => (
        <button
          key={label}
          type="button"
          role={checked === undefined ? "menuitem" : "menuitemradio"}
          aria-checked={checked}
          className={`${danger ? "is-danger" : ""}${apart ? " is-apart" : ""}`}
          onClick={() => {
            close();
            act();
          }}
        >
          {Icon ? <Icon size={16} aria-hidden="true" /> : <span className="menu-mark" />}
          <span>{label}</span>
          {keys && <kbd>{keys}</kbd>}
        </button>
      ))}
    </div>
  );
}
