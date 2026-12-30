import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CalendarDays, ExternalLink, Folder, FolderInput, FolderOpen, FolderPlus, Pencil, Plus, Star, Trash2, Wrench, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { api, type Change, type Entry, type Snapshot, type Trashed } from "./api";
import { Details } from "./Details";
import { COLOURS, Dialog, type OpenDialog } from "./Dialogs";
import { beginDrag, lightFolder } from "./drag";
import { canEdit, Editor } from "./Editor";
import { Files, titleOf, type Layout } from "./Files";
import { counted, INBOX, isInside, movedPlace, movesByDate, parentOf, nameOf, rearranged, shownIn, type Sort, type View } from "./library";
import { pixelsPerUnit } from "./look";
import { Menu, type MenuItem, type OpenMenu } from "./Menu";
import { Scan } from "./Scan";
import { morph, useLeaving } from "./motion";
import { Neighbours } from "./Neighbours";
import { Settings } from "./Settings";
import { Sidebar } from "./Sidebar";
import { canTake, TOOLS, type Made, type NewFile } from "./toolbox";
import { Tools } from "./Tools";
import { TopBar } from "./TopBar";
import { Trash } from "./Trash";
import { UpdateNotice } from "./UpdateNotice";
import { useUpdates } from "./updates";
import { useUndoKey } from "./undo";
import { Viewer } from "./Viewer";
import { Welcome } from "./Welcome";

/** Where the person is: a view, and the file open in it. */
interface Place {
  view: View;
  open: string | null;
}

interface Toast {
  text: string;
  problem?: boolean;
  /** A button in the message. */
  button?: { label: string; act: () => void };
}

const remembered = <T extends string>(key: string, otherwise: T) => (localStorage.getItem(key) as T | null) ?? otherwise;

export function App() {
  const [library, setLibrary] = useState<Snapshot | null>(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState("");
  const [trail, setTrail] = useState<{ places: Place[]; at: number }>({ places: [{ view: { kind: "folder", path: INBOX }, open: null }], at: 0 });
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [fresh, setFresh] = useState<string[]>([]);
  const [layout, setLayout] = useState(() => remembered<Layout>("layout", "list"));
  const [sort, setSort] = useState(() => remembered<Sort>("sort", "mine"));
  const [details, setDetails] = useState(() => remembered("details", "shown") === "shown");
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [task, setTask] = useState<"edit" | "scan" | null>(null);
  /** Whether leaving the task would lose something. */
  const unsaved = useRef(false);
  const [toast, setToast] = useState<Toast | null>(null);
  /** What was added last from the computer, for the tool that is open. */
  const [added, setAdded] = useState<string[]>([]);

  const updates = useUpdates();

  const { view, open } = trail.places[trail.at];
  const entries = useMemo(() => (library ? shownIn(library, view, query, sort) : []), [library, view, query, sort]);
  const folder = view.kind === "folder" && !query ? view.path : INBOX;

  useEffect(() => localStorage.setItem("layout", layout), [layout]);
  useEffect(() => localStorage.setItem("sort", sort), [sort]);
  useEffect(() => localStorage.setItem("details", details ? "shown" : "hidden"), [details]);

  /** Answers can come in another order than they were asked for. An old one must not hide what was done since. */
  const latest = useRef(0);
  const show = useCallback((after: Snapshot) => {
    if (after.turn < latest.current) return;
    latest.current = after.turn;
    setLibrary(after);
  }, []);
  /** Runs a command and shows the library it answers with. Gives the problem back when it failed. */
  const run = useCallback(async (command: Promise<Snapshot | null>, done?: (after: Snapshot) => void): Promise<string | void> => {
    try {
      let after = await command;
      if (!after) return;
      const moves = after.undone ? [] : movesByDate(after, after.places);
      if (moves.length) {
        show(after);
        const { turn } = after;
        const { places, problems } = after;
        after = await api.fileAway(moves);
        await api.joinActions(turn);
        // When all of them moved, each new place belongs to the old one in the same position.
        const now = after.places;
        const before = moves.map(([place]) => place);
        after = { ...after, places: places.map((place) => movedPlace(place, before, now)), problems: [...problems, ...after.problems] };
      }
      show(after);
      if (after.problems.length) setToast({ text: after.problems.join(" "), problem: true });
      else done?.(after);
      setFresh(after.places);
    } catch (error) {
      return String(error);
    }
  }, []);
  /** The same, for what has no place of its own to show a problem. */
  const act = useCallback(async (command: Promise<Snapshot | null>, done?: (after: Snapshot) => void) => {
    const text = await run(command, done);
    if (text) setToast({ text, problem: true });
  }, [run]);
  /** What was moved or renamed stays selected, and stays open. */
  const follow = (before: string[], after: string[]) => {
    const now = (place: string) => movedPlace(place, before, after);
    setSelected((places) => places.map(now));
    setTrail((trail) => ({
      ...trail,
      places: trail.places.map(({ view, open }) => ({ view: view.kind === "folder" ? { ...view, path: now(view.path) } : view, open: open && now(open) })),
    }));
  };
  const undo = () =>
    void act(api.undo(), ({ undone, moved }) => {
      follow(moved.map(([from]) => from), moved.map(([, to]) => to));
      setToast({ text: undone ? `Undone: ${undone}` : "There is nothing to undo" });
    });
  // While something is being changed, the keys belong to what is on that screen.
  useUndoKey(() => { if (library && !task && !unsaved.current) undo(); });
  const outside = (command: Promise<void>) => void command.catch((error: unknown) => setToast({ text: String(error), problem: true }));

  useEffect(() => {
    void run(api.reopenLibrary()).then((text) => {
      if (text) setProblem(text);
      setReady(true);
    });
  }, [run]);

  // Files can change outside the app, so the library is read again when the window comes back.
  const isOpen = !!library;
  useEffect(() => {
    if (!isOpen) return;
    const read = () => void act(api.refresh());
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [isOpen, act]);

  // Something else than files is dropped or right-clicked: the web view's own answers stay away.
  useEffect(() => {
    const stop = (event: Event) => {
      if (!(event.target as HTMLElement).closest("input")) event.preventDefault();
    };
    window.addEventListener("contextmenu", stop);
    return () => window.removeEventListener("contextmenu", stop);
  }, []);

  useEffect(() => {
    if (!toast || toast.problem) return;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // A closed dialog and a renamed row take the focus with them. It goes back to what is selected, so the keys keep working.
  useEffect(() => {
    if (!dialog && document.activeElement === document.body) document.querySelector<HTMLElement>('.file[aria-selected="true"]')?.focus();
  }, [dialog, library]);

  // What was deleted or moved outside the app is no longer selected, and can't stay open.
  useEffect(() => {
    if (!library) return;
    const there = new Set(library.entries.map((entry) => entry.path));
    setSelected((places) => (places.every((place) => there.has(place)) ? places : places.filter((place) => there.has(place))));
    setTrail((now) => {
      const { view, open } = now.places[now.at];
      const lost = view.kind === "folder" && !!view.path && !there.has(view.path);
      const tags = view.kind === "tags" ? view.tags.filter((tag) => tag in library.tags) : [];
      const fewer = view.kind === "tags" && tags.length < view.tags.length;
      if (!lost && !fewer && (!open || there.has(open))) return now;
      const next: View = lost ? { kind: "folder", path: "" } : !fewer ? view : tags.length ? { kind: "tags", tags } : { kind: "all" };
      return { ...now, places: now.places.map((place, index) => (index === now.at ? { view: next, open: null } : place)) };
    });
  }, [library]);

  const endTask = () => {
    unsaved.current = false;
    setTask(null);
  };
  /** Leaves what is being edited or scanned, and asks first when something would be lost. */
  const leave = (act: () => void) => {
    const end = () => {
      endTask();
      act();
    };
    if (!unsaved.current) return end();
    setDialog({
      kind: "confirm",
      title: task === "scan" ? "Throw these pages away?" : "Throw your changes away?",
      text: task === "scan" ? "The scanned pages have not been saved." : "What you changed has not been saved.",
      button: "Throw away",
      onConfirm: async () => end(),
    });
  };
  const leaving = useRef(leave);
  leaving.current = leave;
  useEffect(() => {
    const listening = getCurrentWindow().onCloseRequested((event) => {
      if (!unsaved.current) return;
      event.preventDefault();
      leaving.current(() => void getCurrentWindow().destroy());
    });
    return () => void listening.then((stop) => stop());
  }, []);

  const go = (view: View, open: string | null = null) => leave(() => {
    if (!open) setSelected([]);
    if (!open || view !== trail.places[trail.at].view) setQuery("");
    setTrail((now) => {
      const { places, at } = now;
      if (JSON.stringify(places[at]) === JSON.stringify({ view, open })) return now;
      return { places: [...places.slice(0, at + 1), { view, open }].slice(-50), at: Math.min(at + 1, 49) };
    });
  });
  const step = (by: number) => leave(() => {
    setQuery("");
    setSelected([]);
    setTrail(({ places, at }) => ({ places, at: Math.max(0, Math.min(places.length - 1, at + by)) }));
  });
  const canGoBack = !!task || trail.at > 0;
  const canGoForward = trail.at < trail.places.length - 1;
  /** From something being edited or scanned, back goes to where it was started. */
  const back = () => (task ? leave(() => undefined) : step(-1));
  const forward = () => step(1);
  // The two buttons on the side of a mouse.
  const sideButton = useRef((_button: number) => {});
  sideButton.current = (button) => {
    if (!library || dialog) return;
    setMenu(null);
    if (button === 3 && canGoBack) back();
    if (button === 4 && canGoForward) forward();
  };
  useEffect(() => {
    const press = (event: globalThis.MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      // The web view would go back in its own history, which leaves the app.
      event.preventDefault();
      if (event.type === "mouseup") sideButton.current(event.button);
    };
    window.addEventListener("mousedown", press);
    window.addEventListener("mouseup", press);
    return () => {
      window.removeEventListener("mousedown", press);
      window.removeEventListener("mouseup", press);
    };
  }, []);

  const showEntry = (entry: Entry) => {
    if (entry.folder) return go({ kind: "folder", path: entry.path });
    setSelected([entry.path]);
    go(view, entry.path);
  };
  /** Another file in the viewer takes the place of this one, so Back leaves the viewer. */
  const showInstead = (entry: Entry) => {
    setSelected([entry.path]);
    setTrail((now) => ({ ...now, places: now.places.map((place, index) => (index === now.at ? { ...place, open: entry.path } : place)) }));
  };

  // Files dragged in from outside go to the folder under the pointer, or to the one on screen.
  const dropFolder = useRef(folder);
  dropFolder.current = folder;
  useEffect(() => {
    if (!isOpen) return;
    const listening = getCurrentWebview().onDragDropEvent(({ payload }) => {
      const element = "position" in payload
        ? document.elementFromPoint(payload.position.x / pixelsPerUnit(), payload.position.y / pixelsPerUnit())?.closest<HTMLElement>("[data-drop-folder]") ?? document.querySelector<HTMLElement>(".files")
        : null;
      if (payload.type === "over" || payload.type === "enter") return lightFolder(element);
      lightFolder(null);
      if (payload.type !== "drop" || !payload.paths.length) return;
      const target = element?.dataset.dropFolder ?? dropFolder.current;
      void act(api.addFiles(payload.paths, target), (after) => {
        setAdded(after.places);
        setToast({ text: `Added ${counted(after.places.length, "item")} to ${target ? nameOf(target) : "Folders"}` });
      });
    });
    return () => void listening.then((stop) => stop());
  }, [isOpen, act]);

  if (!ready) return null;
  if (!library) {
    const start = (command: Promise<Snapshot | null>) => void run(command).then((text) => setProblem(text ?? ""));
    return <Welcome problem={problem} onCreate={() => start(api.createLibrary())} onChoose={() => start(api.chooseLibrary())} />;
  }

  const find = (place: string) => library.entries.find((entry) => entry.path === place);
  const openEntry = open ? find(open) : undefined;
  const chosen = openEntry ? [openEntry] : selected.flatMap((place) => find(place) ?? []);

  // Umbra closes for it, so what is not saved comes first.
  const installUpdate = () => leave(() => void updates.install());
  const showRelease = () => outside(api.showRelease());
  const showLibrary = () => outside(api.showInFolder(""));
  const changeLibrary = () => void act(api.chooseLibrary(), () => go({ kind: "folder", path: INBOX }));
  const add = () => void act(api.chooseFiles(folder), (after) => {
    setAdded(after.places);
    setToast({ text: `Added ${counted(after.places.length, "file")} to ${folder ? nameOf(folder) : "Folders"}` });
  });
  const mark = (places: string[], change: Change) => void act(api.markFiles(places, change));
  const makeTag = async (places: string[], name: string) => {
    const colour = COLOURS[Object.keys(library.tags).length % COLOURS.length];
    await act(api.saveTag(null, name, colour), ({ turn }) => void act(api.markFiles(places, { addTag: name }).then((after) => api.joinActions(turn).then(() => after))));
  };
  const move = (places: string[], target: string) =>
    run(api.moveTo(places, target), (after) => {
      follow(places, after.places);
      setToast({ text: `Moved ${places.length > 1 ? counted(places.length, "item") : nameOf(places[0])} to ${target ? nameOf(target) : "Folders"}` });
    });

  const askName = (title: string, button: string, value: string, command: (name: string) => Promise<Snapshot>, done?: (after: Snapshot) => void) =>
    setDialog({ kind: "name", title, button, value, onConfirm: (name) => run(command(name), done) });
  const askNewFolder = (inside: string) => askName(inside ? `New folder in ${nameOf(inside)}` : "New folder", "Create", "", (name) => api.createFolder(inside, name));
  const askRename = (entry: Entry) => askName(`Rename ${entry.folder ? "folder" : "file"}`, "Rename", nameOf(entry.path), (name) => api.rename(entry.path, name), (after) => follow([entry.path], after.places));
  const askMove = (places: string[]) =>
    setDialog({ kind: "folder", places, folders: library.entries.filter((entry) => entry.folder), onConfirm: (target) => move(places, target) });
  const askDated = (path: string) =>
    setDialog({
      kind: "dated",
      title: `Year and month folders in ${path ? nameOf(path) : "Folders"}`,
      by: library.dated[path] ?? null,
      onConfirm: async (by) => {
        const direct = library.entries.filter((entry) => !entry.folder && parentOf(entry.path) === path).map((entry) => entry.path);
        // Naming the files here lets them be put away along with the change.
        return run(api.setDated(path, by).then((after) => ({ ...after, places: by ? direct : [] })), () => setToast({ text: by ? `${nameOf(path) || "Folders"} is now sorted by date` : "Files stay where you put them" }));
      },
    });
  const askTag = (tag?: string) =>
    setDialog({
      kind: "tag",
      title: tag ? "Edit tag" : "New tag",
      name: tag ?? "",
      colour: tag ? library.tags[tag] : COLOURS[Object.keys(library.tags).length % COLOURS.length],
      onConfirm: (name, colour) => run(api.saveTag(tag ?? null, name, colour)),
      onDelete: tag ? () => askDeleteTag(tag) : undefined,
    });
  const askDeleteTag = (tag: string) =>
    setDialog({ kind: "confirm", title: `Delete the tag "${tag}"?`, text: "It is taken off every file that has it. The files themselves stay.", button: "Delete tag", onConfirm: () => run(api.deleteTag(tag)) });
  const askDeleteForever = (items: Trashed[]) =>
    setDialog({
      kind: "confirm",
      title: items.length === 1 ? `Delete "${nameOf(items[0].place)}" for good?` : `Delete ${counted(items.length, "item")} for good?`,
      text: "This can't be undone.",
      button: "Delete for good",
      onConfirm: () => run(api.deleteForever(items.map((item) => item.id))),
    });

  const saveEdit = (opened: Entry, bytes: Uint8Array) =>
    run(api.replaceFile(opened, bytes), (after) => {
      follow([opened.path], after.places);
      endTask();
      setToast({ text: "Saved. The version before is in the trash" });
    });
  const saveScan = async (made: NewFile[], target: string, tags: string[]) => {
    const places: string[] = [];
    const since = latest.current + 1;
    for (const { name, bytes } of made) {
      const text = await run(api.createFile(target, name, bytes), (after) => places.push(...after.places));
      if (text) return text;
    }
    for (const tag of tags) await act(api.markFiles(places, { addTag: tag }));
    await api.joinActions(since);
    endTask();
    go({ kind: "folder", path: parentOf(places[0] ?? target) });
    setFresh(places);
    setToast({ text: `Saved ${places.length === 1 ? nameOf(places[0]) : counted(places.length, "picture")}` });
  };
  /** Several files that belong together go in a folder of their own. */
  const saveMade = async ({ files, folder: name }: Made, from: Entry) => {
    const since = latest.current + 1;
    let target = parentOf(from.path);
    if (name) {
      const taken = new Set(library.entries.map((entry) => entry.path.toLowerCase()));
      const free = [name, ...Array.from({ length: 99 }, (_, at) => `${name} ${at + 2}`)].find((one) => !taken.has((target ? `${target}/${one}` : one).toLowerCase()));
      const text = await run(api.createFolder(target, free ?? name), ({ places: [made] }) => { target = made; });
      if (text) return text;
    }
    const places: string[] = [];
    for (const { name, bytes } of files) {
      const text = await run(api.createFile(target, name, bytes), (after) => places.push(...after.places));
      if (text) return text;
    }
    await api.joinActions(since);
    const show = () => {
      go({ kind: "folder", path: parentOf(places[0] ?? target) });
      setSelected(places);
    };
    return { text: `Made ${places.length === 1 ? nameOf(places[0]) : counted(places.length, "file")}`, show };
  };

  const remove = (places: string[]) => {
    const known = new Set(library.trash.map((item) => item.id));
    const label = places.length === 1 ? nameOf(places[0]) : counted(places.length, "item");
    return run(api.delete(places), (after) => {
      const gone = after.trash.filter((item) => !known.has(item.id)).map((item) => item.id);
      setToast({ text: `Moved ${label} to the trash`, button: { label: "Undo", act: () => void act(api.restore(gone)) } });
    });
  };
  const askDelete = (places: string[]) => {
    const important = Object.entries(library.files).filter(([file, marks]) => marks.important && places.some((place) => isInside(file, place))).length;
    if (!important) return void remove(places).then((text) => text && setToast({ text, problem: true }));
    setDialog({
      kind: "confirm",
      title: important === 1 ? "Delete an important file?" : `Delete ${important} important files?`,
      text: "It moves to the trash, where it can be put back for 30 days.",
      button: "Move to trash",
      onConfirm: () => remove(places),
    });
  };

  const arrange = (places: string[], target: string, after: boolean) => {
    const names = entries.map((entry) => nameOf(entry.path));
    const next = rearranged(names, places.map(nameOf), nameOf(target), after);
    // Shown at once: waiting for the disk would let the rows slide back first.
    setLibrary((now) => now && { ...now, order: { ...now.order, [folder]: next } });
    void act(api.arrange(folder, next));
  };
  const drag = (event: PointerEvent<HTMLElement>, entry: Entry, inList: boolean) => {
    if (entry.path === INBOX) return;
    beginDrag(event, {
      places: inList && selected.includes(entry.path) ? selected : [entry.path],
      arrangeable: inList && view.kind === "folder" && !query && sort === "mine",
      onMove: (moved, target) => move(moved, target).then((text) => text && setToast({ text, problem: true })),
      onArrange: arrange,
    });
  };

  const openMenu = (event: MouseEvent, items: MenuItem[]) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ x: event.clientX, y: event.clientY, items });
  };
  const entryMenu = (entry: Entry, places: string[]): MenuItem[] => {
    const files = places.filter((place) => !find(place)?.folder);
    const important = files.length > 0 && files.every((place) => library.files[place]?.important);
    const chosen = entries.filter((item) => places.includes(item.path));
    const fits = chosen.length > 0 && TOOLS.some((tool) => (chosen.length === 1 || tool.many) && chosen.every((item) => canTake(tool, item)));
    const one: MenuItem[] = [
      { label: "Open", icon: FolderOpen, keys: "Enter", act: () => showEntry(entry) },
      ...(entry.folder ? [{ label: "New folder inside", icon: FolderPlus, act: () => askNewFolder(entry.path) }, ...(entry.path === INBOX ? [] : [{ label: "Year and month folders...", icon: CalendarDays, act: () => askDated(entry.path) }])] : [{ label: "Open in its program", icon: ExternalLink, act: () => outside(api.openOutside(entry.path)) }]),
      { label: "Show on disk", icon: Folder, act: () => outside(api.showInFolder(entry.path)) },
      { label: "Rename", icon: Pencil, keys: "F2", apart: true, act: () => askRename(entry) },
    ];
    return [
      ...(places.length === 1 ? one : []),
      ...(fits ? [{ label: "Tools...", icon: Wrench, act: () => go({ kind: "tools", tool: null, files: chosen.map((item) => item.path) }) }] : []),
      { label: "Move to...", icon: FolderInput, act: () => askMove(places) },
      ...(files.length ? [{ label: important ? "Remove from Important" : "Mark as Important", icon: Star, act: () => mark(files, { important: !important }) }] : []),
      { label: "Delete", icon: Trash2, keys: "Del", danger: true, apart: true, act: () => askDelete(places) },
    ];
  };
  const onFileMenu = (event: MouseEvent, entry: Entry | null) => {
    if (!entry) return openMenu(event, [{ label: "Add files", icon: Plus, act: add }, { label: "New folder", icon: FolderPlus, act: () => askNewFolder(view.kind === "folder" ? view.path : "") }, ...(view.kind === "folder" && view.path !== INBOX ? [{ label: "Year and month folders...", icon: CalendarDays, act: () => askDated(view.path) }] : [])]);
    const places = selected.includes(entry.path) ? selected : [entry.path];
    setSelected(places);
    openMenu(event, entryMenu(entry, places));
  };

  const putBack = (item: Trashed) =>
    void act(api.restore([item.id]), ({ places: [place] }) => {
      const showIt = () => {
        go({ kind: "folder", path: parentOf(place) });
        setSelected([place]);
      };
      setToast({ text: `Put ${nameOf(place)} back in ${nameOf(parentOf(place)) || "Folders"}`, button: { label: "Show", act: showIt } });
    });

  const files = entries.filter((entry) => !entry.folder);
  const at = files.findIndex((entry) => entry.path === open);
  const previous = files[at - 1] as Entry | undefined;
  const next = at >= 0 ? (files[at + 1] as Entry | undefined) : undefined;

  const hasDetails = !task && (!["trash", "settings", "tools"].includes(view.kind) || !!query);

  return (
    <div className="app">
      <Sidebar
        library={library}
        hasUpdate={!!updates.found}
        view={view}
        onView={go}
        onNewFolder={askNewFolder}
        onNewTag={() => askTag()}
        onFolderMenu={(event, entry) => openMenu(event, entryMenu(entry, [entry.path]))}
        onTagMenu={(event, tag) => openMenu(event, [{ label: "Edit tag", icon: Pencil, act: () => askTag(tag) }, { label: "Delete tag", icon: Trash2, danger: true, act: () => askDeleteTag(tag) }])}
        onLibraryMenu={(event) => openMenu(event, [{ label: "Show on disk", icon: Folder, act: showLibrary }, { label: "Use another folder", icon: FolderInput, act: changeLibrary }])}
        onDrag={(event, entry) => drag(event, entry, false)}
      />
      <div className="main">
        <TopBar
          view={view}
          open={open}
          query={query}
          canGoBack={canGoBack}
          canGoForward={canGoForward}
          onBack={back}
          onForward={forward}
          onView={go}
          onQuery={(text) => {
            // Searching shows a list, so an open file is left first.
            const search = () => {
              setSelected([]);
              setQuery(text);
            };
            leave(() => {
              if (open && text) go(view);
              search();
            });
          }}
          details={hasDetails ? details : undefined}
          onDetails={() => morph("details", () => setDetails(!details))}
        />
        <div className="content">
          {task === "scan" ? (
            <Scan
              library={library}
              folder={folder}
              onChanged={(changed) => { unsaved.current = changed; }}
              onSave={saveScan}
              onClose={() => leave(() => undefined)}
            />
          ) : openEntry && task === "edit" ? (
            <Editor
              root={library.root}
              entry={openEntry}
              onChanged={(changed) => { unsaved.current = changed; }}
              onSave={saveEdit}
              onClose={() => leave(() => undefined)}
            />
          ) : openEntry ? (
            <div className="reading">
              <Neighbours title={titleOf(view, query)} files={files} open={openEntry.path} onOpen={showInstead} onClose={() => go(view)} />
              <Viewer
                root={library.root}
                entry={openEntry}
                onPrevious={previous && (() => showInstead(previous))}
                onNext={next && (() => showInstead(next))}
                onEdit={canEdit(openEntry) ? () => setTask("edit") : undefined}
                onOpenOutside={() => outside(api.openOutside(openEntry.path))}
                onClose={() => go(view)}
              />
            </div>
          ) : view.kind === "trash" && !query ? (
            <Trash items={library.trash} onRestore={putBack} onDelete={askDeleteForever} />
          ) : view.kind === "tools" && !query ? (
            <Tools
              key={JSON.stringify(view)}
              library={library}
              view={view}
              onView={go}
              added={added}
              onAdd={add}
              onMade={saveMade}
              onSave={saveEdit}
              onChanged={(changed) => { unsaved.current = changed; }}
            />
          ) : view.kind === "settings" && !query ? (
            <Settings updates={updates} onInstallUpdate={installUpdate} onShowRelease={showRelease} root={library.root} onShowLibrary={showLibrary} onChangeLibrary={changeLibrary} onShowReport={() => outside(api.showScanReport())} />
          ) : (
            <Files
              key={JSON.stringify(view)}
              library={library}
              view={view}
              query={query}
              entries={entries}
              selected={selected}
              fresh={fresh}
              layout={layout}
              sort={sort}
              onLayout={setLayout}
              onSort={setSort}
              onAdd={add}
              onScan={() => setTask("scan")}
              onNewFolder={() => askNewFolder(folder)}
              onSelect={setSelected}
              onOpen={showEntry}
              onImportant={(entry) => mark([entry.path], { important: !library.files[entry.path]?.important })}
              onMenu={onFileMenu}
              onRename={askRename}
              onDelete={askDelete}
              onDrag={(event, entry) => drag(event, entry, true)}
            />
          )}
          {hasDetails && details && (
            <Details
              library={library}
              entries={chosen}
              viewing={!!openEntry}
              onMark={mark}
              onNewTag={(places, name) => void makeTag(places, name)}
              onOpen={showEntry}
              onOpenOutside={(entry) => outside(api.openOutside(entry.path))}
              onDated={(entry) => askDated(entry.path)}
              onShow={(entry) => outside(api.showInFolder(entry.path))}
            />
          )}
        </div>
      </div>
      {menu && <Menu menu={menu} onClose={() => setMenu(null)} />}
      {dialog && <Dialog key={dialog.kind + ("title" in dialog ? dialog.title : "")} dialog={dialog} onClose={() => setDialog((now) => (now === dialog ? null : now))} />}
      {updates.found && updates.told && <UpdateNotice updates={updates} onInstall={installUpdate} onShowRelease={showRelease} />}
      <div className="toast-place" role={toast?.problem ? "alert" : "status"}>
        {toast && <Message key={toast.text} toast={toast} onClose={() => setToast(null)} />}
      </div>
    </div>
  );
}

function Message({ toast: { text, problem, button }, onClose }: { toast: Toast; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useLeaving(box, { transform: "translateY(10px) scale(.98)" });
  return (
    <div ref={box} className={`toast${problem ? " is-problem" : ""}`}>
      <span>{text}</span>
      {button && <button type="button" onClick={() => { onClose(); button.act(); }}>{button.label}</button>}
      <button type="button" aria-label="Close" onClick={onClose}><X size={15} /></button>
    </div>
  );
}
