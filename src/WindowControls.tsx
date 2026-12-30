import { useEffect, useState } from "react";
import { closeWindow, hasCustomTitleBar, minimizeWindow, toggleMaximizeWindow, watchMaximized } from "./windowChrome";

const GLYPHS = {
  minimize: "M0 5.5h10",
  maximize: "M0.5 0.5h9v9h-9z",
  restore: "M2.5 2.5V0.5h7v7h-2M0.5 2.5h7v7h-7z",
  close: "M0.5 0.5l9 9M9.5 0.5l-9 9",
};

/** Minimize, maximize or restore, and close, shown only where the window has no frame of its own. */
export function WindowControls() {
  const show = hasCustomTitleBar();
  const [maximized, setMaximized] = useState(false);
  useEffect(() => (show ? watchMaximized(setMaximized) : undefined), [show]);
  if (!show) return null;
  return (
    <div className="window-controls">
      <ControlButton label="Minimize" glyph="minimize" onClick={minimizeWindow} />
      <ControlButton
        label={maximized ? "Restore" : "Maximize"}
        glyph={maximized ? "restore" : "maximize"}
        onClick={toggleMaximizeWindow}
      />
      <ControlButton label="Close" glyph="close" onClick={closeWindow} />
    </div>
  );
}

interface ControlButtonProps {
  label: string;
  glyph: keyof typeof GLYPHS;
  onClick: () => Promise<void>;
}

function ControlButton({ label, glyph, onClick }: ControlButtonProps) {
  return (
    <button type="button" className={`window-${glyph}`} title={label} aria-label={label} onClick={() => void onClick()}>
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={GLYPHS[glyph]} />
      </svg>
    </button>
  );
}
