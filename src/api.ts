import { Channel, convertFileSrc, invoke } from "@tauri-apps/api/core";

/** A newer version of Umbra, and whether it can install that itself. */
export interface Update {
  version: string;
  installs: boolean;
}

/** Places in the library are written with `/`; the library itself is the empty place. */
export interface Entry {
  path: string;
  folder: boolean;
  size: number;
  modified: number;
}

export interface Marks {
  tags?: string[];
  important?: boolean;
  /** `2027-03-01` */
  expires?: string;
}

export interface Trashed {
  id: string;
  place: string;
  folder: boolean;
  deleted: number;
  /** The version from before an edit. */
  older: boolean;
}

/** How files are put into folders for their date. */
export type Dated = "year" | "month";

export interface Snapshot {
  /** Grows with every answer. */
  turn: number;
  root: string;
  entries: Entry[];
  tags: Record<string, string>;
  files: Record<string, Marks>;
  order: Record<string, string[]>;
  dated: Record<string, Dated>;
  trash: Trashed[];
  places: string[];
  /** The old and new places of what Ctrl+Z moved. */
  moved: [from: string, to: string][];
  /** What Ctrl+Z took back. */
  undone: string | null;
  problems: string[];
}

export interface Change {
  important?: boolean;
  expires?: string;
  addTag?: string;
  removeTag?: string;
}

export interface Scanner {
  id: string;
  name: string;
  glass: boolean;
  feeder: boolean;
  bothSides: boolean;
}

export interface ScanSettings {
  scanner: string;
  feeder: boolean;
  bothSides: boolean;
  colour: "colour" | "grey" | "black";
  dpi: number;
  paper: "fit" | "a4" | "a5" | "a6" | "letter";
}

export interface ScannedPage {
  path: string;
  dpi: number;
  /** Bytes of a page that is still coming, and nothing for a whole one. */
  coming: number | null;
}

/** Sends the bytes of a file as they are, and where it goes in a header, which only takes plain letters. */
function send(command: string, target: object, bytes: Uint8Array): Promise<Snapshot> {
  const plain = JSON.stringify(target).replace(/[^ -~]/g, (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`);
  return invoke<Snapshot>(command, bytes, { headers: { target: plain } });
}

/** The commands in src-tauri/src/commands.rs. */
export const api = {
  reopenLibrary: () => invoke<Snapshot | null>("reopen_library"),
  chooseLibrary: () => invoke<Snapshot | null>("choose_library"),
  createLibrary: () => invoke<Snapshot>("create_library"),
  refresh: () => invoke<Snapshot>("refresh"),
  chooseFiles: (folder: string) => invoke<Snapshot | null>("choose_files", { folder }),
  addFiles: (paths: string[], folder: string) => invoke<Snapshot>("add_files", { paths, folder }),
  createFolder: (folder: string, name: string) => invoke<Snapshot>("create_folder", { folder, name }),
  rename: (place: string, name: string) => invoke<Snapshot>("rename", { place, name }),
  moveTo: (places: string[], folder: string) => invoke<Snapshot>("move_to", { places, folder }),
  arrange: (folder: string, names: string[]) => invoke<Snapshot>("arrange", { folder, names }),
  markFiles: (places: string[], change: Change) => invoke<Snapshot>("mark_files", { places, change }),
  saveTag: (old: string | null, name: string, colour: string) => invoke<Snapshot>("save_tag", { old, name, colour }),
  deleteTag: (name: string) => invoke<Snapshot>("delete_tag", { name }),
  delete: (places: string[]) => invoke<Snapshot>("delete", { places }),
  restore: (ids: string[]) => invoke<Snapshot>("restore", { ids }),
  deleteForever: (ids: string[]) => invoke<Snapshot>("delete_forever", { ids }),
  fileAway: (moves: [place: string, inside: string][]) => invoke<Snapshot>("file_away", { moves }),
  setDated: (folder: string, by: Dated | null) => invoke<Snapshot>("set_dated", { folder, by }),
  undo: () => invoke<Snapshot>("undo"),
  joinActions: (since: number) => invoke<void>("join_actions", { since }),
  createFile: (folder: string, name: string, bytes: Uint8Array) => send("create_file", { folder, name }, bytes),
  replaceFile: ({ path, modified }: Entry, bytes: Uint8Array) => send("replace_file", { place: path, modified }, bytes),
  findScanners: () => invoke<Scanner[]>("find_scanners"),
  scan: (settings: ScanSettings, onPage: (page: ScannedPage) => void) => invoke<void>("scan", { settings, onPage: new Channel(onPage) }),
  stopScan: () => invoke<void>("stop_scan"),
  endPage: (page: string) => invoke<void>("end_page", { page }),
  showScanReport: () => invoke<void>("show_scan_report"),
  findUpdate: () => invoke<Update | null>("find_update"),
  installUpdate: (onProgress: (share: number) => void) => invoke<void>("install_update", { onProgress: new Channel(onProgress) }),
  showRelease: () => invoke<void>("show_release"),
  clearScans: () => invoke<void>("clear_scans"),
  openOutside: (place: string) => invoke<void>("open_outside", { place }),
  showInFolder: (place: string) => invoke<void>("show_in_folder", { place }),
};

/** The address of a scanned page. */
export const diskUrl = (path: string) => convertFileSrc(path);

/** The address a file is read from. The date makes a changed file load again. */
export function fileUrl(root: string, entry: Entry): string {
  const separator = root.includes("\\") ? "\\" : "/";
  const path = [root.replace(/[\\/]$/, ""), ...entry.path.split("/")].join(separator);
  return `${convertFileSrc(path)}?changed=${entry.modified}`;
}
