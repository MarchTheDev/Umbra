import icon from "../assets/umbra.svg";
import { WindowControls } from "./WindowControls";

interface Props {
  problem: string;
  onCreate: () => void;
  onChoose: () => void;
}

export function Welcome({ problem, onCreate, onChoose }: Props) {
  return (
    <div className="welcome">
      <header className="topbar" data-tauri-drag-region>
        <span className="topbar-space" data-tauri-drag-region />
        <WindowControls />
      </header>
      <main>
        <img src={icon} alt="" width="104" height="104" />
        <h1>Where should your files live?</h1>
        <p>Umbra keeps everything in one ordinary folder on this computer. You can open it without Umbra at any time.</p>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="welcome-buttons">
          <button type="button" className="button is-main" onClick={onCreate}>Use Documents/Umbra</button>
          <button type="button" className="button" onClick={onChoose}>Choose a folder</button>
        </div>
      </main>
    </div>
  );
}
