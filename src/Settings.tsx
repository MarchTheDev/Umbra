import { FileText, FolderInput, FolderOpen, RefreshCw } from "lucide-react";
import { useState } from "react";
import { saveLook, savedLook, SIZES, type Look } from "./look";
import { morph } from "./motion";
import { Select } from "./Select";
import { UpdateButtons } from "./UpdateNotice";
import { looksByItself, setLooksByItself, type Updates } from "./updates";

const THEMES: { value: Look["theme"]; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

interface Props {
  updates: Updates;
  onInstallUpdate: () => void;
  onShowRelease: () => void;
  /** Where the library lies on the disk. */
  root: string;
  onShowLibrary: () => void;
  onChangeLibrary: () => void;
  onShowReport: () => void;
}

export function Settings({ updates, onInstallUpdate, onShowRelease, root, onShowLibrary, onChangeLibrary, onShowReport }: Props) {
  const [look, setLook] = useState(savedLook);
  const [byItself, setByItself] = useState(looksByItself);
  const change = (part: Partial<Look>) => {
    const next = { ...look, ...part };
    morph("look", () => {
      setLook(next);
      saveLook(next);
    });
  };
  return (
    <section className="files settings">
      <div className="toolbar">
        <div className="toolbar-title"><h1>Settings</h1></div>
      </div>
      <div className="files-scroll">
        <fieldset className="themes">
          <legend>Theme</legend>
          {THEMES.map(({ value, label }) => (
            <label key={value}>
              <input type="radio" name="theme" checked={look.theme === value} onChange={() => change({ theme: value })} />
              <Sample theme={value} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <div className="setting">
          <div>
            <h2>Size</h2>
            <p>Makes everything in the window smaller or larger.</p>
          </div>
          <Select label="Size" value={String(look.size)} options={SIZES.map((size) => ({ value: String(size), label: `${size}%` }))} onChange={(size) => change({ size: Number(size) })} />
        </div>
        <div className="setting">
          <div>
            <h2>Library folder</h2>
            <p className="setting-path">{root}</p>
          </div>
          <button type="button" className="button" onClick={onShowLibrary}><FolderOpen size={16} aria-hidden="true" />Show on disk</button>
          <button type="button" className="button" onClick={onChangeLibrary}><FolderInput size={16} aria-hidden="true" />Change</button>
        </div>
        <div className="setting">
          <div>
            <h2>Scan report</h2>
            <p>What the scanner answered during the last scan. Useful when scanning is slow or fails.</p>
          </div>
          <button type="button" className="button" onClick={onShowReport}><FileText size={16} aria-hidden="true" />Show</button>
        </div>
        <div className="setting">
          <div>
            <h2>Updates</h2>
            <p>{updates.found ? `Umbra ${updates.found.version} is out. You have ${__APP_VERSION__}.` : updates.state === "newest" ? `Umbra ${__APP_VERSION__} is the newest version.` : `You have Umbra ${__APP_VERSION__}.`}</p>
            {updates.problem && !updates.found && <p className="problem" role="alert">{updates.problem}</p>}
            <label className="scan-check">
              <input type="checkbox" checked={byItself} onChange={(event) => { setByItself(event.target.checked); setLooksByItself(event.target.checked); }} />
              Look for a new version when Umbra starts
            </label>
          </div>
          {updates.found ? (
            <div className="update-buttons"><UpdateButtons updates={updates} onInstall={onInstallUpdate} onShowRelease={onShowRelease} /></div>
          ) : (
            <button type="button" className="button" disabled={updates.state === "looking"} onClick={() => void updates.look()}><RefreshCw size={16} aria-hidden="true" />{updates.state === "looking" ? "Looking..." : "Look now"}</button>
          )}
        </div>
      </div>
    </section>
  );
}

/** A small drawing of the window in a theme. The system one is half of each. */
function Sample({ theme }: { theme: Look["theme"] }) {
  return (
    <div className="theme-sample" aria-hidden="true">
      {(theme === "system" ? ["light", "dark"] : [theme]).map((part) => (
        <div key={part} className={`is-${part}`}>
          <i />
          <div><b /><span /><span /><span /></div>
        </div>
      ))}
    </div>
  );
}
