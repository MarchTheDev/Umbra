import { useRef } from "react";
import { useLeaving } from "./motion";
import type { Updates } from "./updates";

interface Props {
  updates: Updates;
  onInstall: () => void;
  onShowRelease: () => void;
}

/** Tells about a new version, until it is installed or put off. */
export function UpdateNotice({ updates, onInstall, onShowRelease }: Props) {
  const box = useRef<HTMLDivElement>(null);
  useLeaving(box, { transform: "translateY(10px) scale(.98)" });
  return (
    <div ref={box} className="update-notice" role="status">
      <strong>Umbra {updates.found!.version} is out</strong>
      <p>You have {__APP_VERSION__}. Your files stay as they are.</p>
      <UpdateButtons updates={updates} onInstall={onInstall} onShowRelease={onShowRelease} />
      {updates.state !== "installing" && <button type="button" className="button" onClick={updates.later}>{updates.state === "handed over" ? "Close" : "Later"}</button>}
    </div>
  );
}

/** Installing the new version, or getting it by hand where Umbra can't. */
export function UpdateButtons({ updates, onInstall, onShowRelease }: Props) {
  const { found, state, share, problem } = updates;
  if (state === "installing") return <div className="update-progress" role="progressbar" aria-label="Downloading" aria-valuenow={share}><span style={{ transform: `scaleX(${share / 100})` }} /><small>{share < 100 ? `Downloading, ${share}%` : "Installing"}</small></div>;
  if (state === "handed over") return <p>Your system's installer is open. Start Umbra again when it is done.</p>;
  return (
    <>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {found!.installs && <button type="button" className="button is-main" onClick={onInstall}>Update now</button>}
      <button type="button" className={`button${found!.installs ? "" : " is-main"}`} onClick={onShowRelease}>{found!.installs ? "What is new" : "Download"}</button>
    </>
  );
}
