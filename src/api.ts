import { convertFileSrc, invoke } from "@tauri-apps/api/core";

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
}

export interface Snapshot {
  root: string;
  entries: Entry[];
  tags: Record<string, string>;
  files: Record<string, Marks>;
  order: Record<string, string[]>;
  trash: Trashed[];
  places: string[];
  problems: string[];
}

export interface Change {
  important?: boolean;
  expires?: string;
  addTag?: string;
  removeTag?: string;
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
  openOutside: (place: string) => invoke<void>("open_outside", { place }),
  showInFolder: (place: string) => invoke<void>("show_in_folder", { place }),
};

/** The address a file is read from. The date makes a changed file load again. */
export function fileUrl(root: string, entry: Entry): string {
  const separator = root.includes("\\") ? "\\" : "/";
  const path = [root.replace(/[\\/]$/, ""), ...entry.path.split("/")].join(separator);
  return `${convertFileSrc(path)}?changed=${entry.modified}`;
}
