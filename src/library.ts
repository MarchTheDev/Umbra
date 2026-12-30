import type { Dated, Entry, Marks, Snapshot } from "./api";

export const INBOX = "Inbox";
/** Files show under Expiring this many days ahead. */
const WARN_DAYS = 60;

export type View =
  | { kind: "folder"; path: string }
  | { kind: "tags"; tags: string[] }
  | { kind: "tools"; tool: string | null; files: string[] }
  | { kind: "all" | "important" | "expiring" | "trash" | "settings" };
export type Sort = "mine" | "name" | "newest" | "largest";
export type Kind = "folder" | "image" | "pdf" | "word" | "sheet" | "text" | "other";

const ENDINGS: Record<Exclude<Kind, "folder" | "other">, string> = {
  image: "png jpg jpeg gif webp bmp svg avif ico",
  pdf: "pdf",
  word: "docx",
  sheet: "xlsx xls ods",
  text: "txt md csv json xml log ini yml yaml html css js ts py toml",
};

export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
export const isInside = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

export function endingOf(path: string): string {
  const name = nameOf(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function kindOf(entry: Pick<Entry, "path" | "folder">): Kind {
  if (entry.folder) return "folder";
  const ending = endingOf(entry.path);
  const found = Object.entries(ENDINGS).find(([, endings]) => endings.split(" ").includes(ending));
  return (found?.[0] as Kind | undefined) ?? "other";
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;
const foldersFirst = (a: Entry, b: Entry) => Number(b.folder) - Number(a.folder) || byName(nameOf(a.path), nameOf(b.path));

/** `order` holds the names of a folder arranged by hand; what is not in it comes after, by name. */
export function sorted(entries: Entry[], sort: Sort, order: string[] = []): Entry[] {
  const place = new Map(order.map((name, index) => [name, index]));
  const at = (entry: Entry) => place.get(nameOf(entry.path)) ?? order.length;
  return [...entries].sort((a, b) => {
    if (sort === "newest") return b.modified - a.modified || foldersFirst(a, b);
    if (sort === "largest") return b.size - a.size || foldersFirst(a, b);
    return (sort === "mine" ? at(a) - at(b) : 0) || foldersFirst(a, b);
  });
}

/** Whole days from today to a date; negative once it has passed. */
export function daysUntil(date: string, today = new Date()): number {
  const [year, month, day] = date.split("-").map(Number);
  return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000);
}

export function expiryText(days: number): string {
  if (days < 0) return days === -1 ? "Expired yesterday" : `Expired ${-days} days ago`;
  if (days === 0) return "Expires today";
  return days === 1 ? "Expires tomorrow" : `Expires in ${days} days`;
}

export function isExpiring(marks: Marks | undefined, today = new Date()): boolean {
  return !!marks?.expires && daysUntil(marks.expires, today) <= WARN_DAYS;
}

/** What a view shows. With something typed in the search field, everything in the library that matches it. */
export function shownIn({ entries, files, order }: Pick<Snapshot, "entries" | "files" | "order">, view: View, query: string, sort: Sort): Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) {
    const text = (entry: Entry) => [entry.path, ...(files[entry.path]?.tags ?? [])].join(" ").toLowerCase();
    return sorted(entries.filter((entry) => words.every((word) => text(entry).includes(word))), sort);
  }
  const only = (keep: (marks: Marks, entry: Entry) => boolean) => entries.filter((entry) => !entry.folder && keep(files[entry.path] ?? {}, entry));
  switch (view.kind) {
    case "folder":
      return sorted(entries.filter((entry) => parentOf(entry.path) === view.path && entry.path !== INBOX), sort, order[view.path]);
    case "tags":
      return sorted(only((marks) => view.tags.every((tag) => marks.tags?.includes(tag))), sort);
    case "important":
      return sorted(only((marks) => !!marks.important), sort);
    case "expiring":
      return only((marks) => isExpiring(marks)).sort((a, b) => files[a.path].expires!.localeCompare(files[b.path].expires!));
    case "all":
      return sorted(only(() => true), sort);
    case "trash":
    case "settings":
    case "tools":
      return [];
  }
}

/** The names of a folder with the moved ones put before or after another. */
export function rearranged(names: string[], moving: string[], target: string, after: boolean): string[] {
  const kept = names.filter((name) => !moving.includes(name));
  const at = kept.indexOf(target);
  if (at < 0) return names;
  kept.splice(at + Number(after), 0, ...names.filter((name) => moving.includes(name)));
  return kept;
}

/** Where a place is after some were moved or renamed, each to the one in the same position. */
export function movedPlace(place: string, before: string[], after: string[]): string {
  const at = before.findIndex((moved) => place === moved || place.startsWith(`${moved}/`));
  return at < 0 || before.length !== after.length ? place : after[at] + place.slice(before[at].length);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The folder for a date: `2026`, or `2026/12 December`, which sorts by month. */
export function datedFolder(time: number, by: Dated): string {
  const date = new Date(time);
  const month = date.getMonth();
  return by === "year" ? `${date.getFullYear()}` : `${date.getFullYear()}/${String(month + 1).padStart(2, "0")} ${MONTHS[month]}`;
}

/** Which of these files lie in a folder that puts its files into folders for their dates, and where they go. */
export function movesByDate({ entries, dated }: Pick<Snapshot, "entries" | "dated">, places: string[]): [place: string, inside: string][] {
  const wanted = new Set(places);
  return entries.flatMap((entry) => {
    const by = dated[parentOf(entry.path)];
    return by && !entry.folder && wanted.has(entry.path) ? [[entry.path, datedFolder(entry.modified, by)] as [string, string]] : [];
  });
}

/** Whether these can be moved into the folder: not where they are, and no folder into itself. */
export function canMoveTo(places: string[], folder: string): boolean {
  return places.every((place) => place !== INBOX && !isInside(folder, place)) && places.some((place) => parentOf(place) !== folder);
}

export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const power = Math.min(3, Math.floor(Math.log2(bytes) / 10));
  const value = bytes / 1024 ** power;
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${["B", "KB", "MB", "GB"][power]}`;
}

const dates = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
export const dateText = (time: number) => dates.format(time);

export const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;
