import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { isWindows } from "./windowChrome.ts";

/** How Umbra looks on this computer. */
export interface Look {
  theme: "system" | "light" | "dark";
  /** Size of everything in the window, in percent. */
  size: number;
}

export const SIZES = [80, 90, 100, 110, 125, 150];
const USUAL: Look = { theme: "system", size: 100 };

/** Anything that is not a known choice counts as the usual one. */
export function readLook(text: string | null): Look {
  try {
    const { theme, size } = JSON.parse(text ?? "{}");
    return { theme: ["light", "dark"].includes(theme) ? theme : "system", size: SIZES.includes(size) ? size : 100 };
  } catch {
    return USUAL;
  }
}

export const savedLook = () => readLook(localStorage.getItem("look"));

export function saveLook(look: Look) {
  localStorage.setItem("look", JSON.stringify(look));
  showLook();
}

/** The system can turn dark or light while Umbra is open. */
export function followSystem() {
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", showLook);
}

export function showLook() {
  const { theme, size } = savedLook();
  const dark = theme === "system" ? window.matchMedia("(prefers-color-scheme: dark)").matches : theme === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  if (isTauri()) void getCurrentWebview().setZoom(size / 100);
}

/** Pixels of the screen in one CSS pixel. Only the web view of Windows counts the chosen size in by itself. */
export function pixelsPerUnit(): number {
  return window.devicePixelRatio * (isWindows(navigator.userAgent) ? 1 : savedLook().size / 100);
}
