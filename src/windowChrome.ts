import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

export function isWindows(userAgent: string): boolean {
  return /windows/i.test(userAgent);
}

/** On Windows the frame is taken off at startup (src-tauri/src/main.rs), so the top bar carries the buttons. */
export function hasCustomTitleBar(): boolean {
  return isTauri() && isWindows(navigator.userAgent);
}

export const minimizeWindow = () => getCurrentWindow().minimize();
export const toggleMaximizeWindow = () => getCurrentWindow().toggleMaximize();
export const closeWindow = () => getCurrentWindow().close();

/** Reports whether the window is maximized, now and after every resize. Returns a function that stops it. */
export function watchMaximized(onChange: (maximized: boolean) => void): () => void {
  const current = getCurrentWindow();
  let stopped = false;
  const read = async () => {
    const maximized = await current.isMaximized();
    if (!stopped) onChange(maximized);
  };
  void read();
  const listening = current.onResized(() => void read());
  return () => {
    stopped = true;
    void listening.then((stop) => stop());
  };
}

export async function toggleFullScreen(): Promise<void> {
  if (!isTauri()) return;
  const current = getCurrentWindow();
  await current.setFullscreen(!(await current.isFullscreen()));
}
