import icon from "../assets/umbra.svg";
import { WindowControls } from "./WindowControls";

export function App() {
  return (
    <div className="app">
      <header className="topbar" data-tauri-drag-region>
        <span className="topbar-title" data-tauri-drag-region>Umbra</span>
        <WindowControls />
      </header>
      <main className="start">
        <img src={icon} alt="" width="72" height="72" />
        <h1>Umbra</h1>
        <p>Version {__APP_VERSION__}</p>
      </main>
    </div>
  );
}
