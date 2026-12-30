# Umbra

A desktop app for Windows and Linux that keeps the files you need to hold on to, as ordinary files in a folder on your computer.

Umbra is at the start: this version opens an empty window.

## Run it

You need [Node.js](https://nodejs.org) 22, [Rust](https://rustup.rs) and [what Tauri asks for](https://tauri.app/start/prerequisites/) on your system.

```sh
npm install
npm run tauri dev      # run the app
npm test               # run the tests
npm run tauri build    # build the installers
```

To change the version, edit `VERSION` and run `node packaging/version.mjs`.

## Layout

```
VERSION                      the version, written once
index.html                   the page the window loads
package.json                 front end dependencies and commands
package-lock.json            their exact versions
tsconfig.json                TypeScript settings
vite.config.ts               front end build
assets/
  umbra.svg                  the icon's source
src/                         the interface
  main.tsx                   starts it
  App.tsx                    what is open and selected, and every action
  Welcome.tsx                choosing the library folder
  TopBar.tsx                 back, place, search and the window buttons
  Sidebar.tsx                Inbox, Important, folders and tags
  Files.tsx                  the files as a list or a grid
  Details.tsx                tags, dates and facts of what is selected
  Viewer.tsx                 PDFs, pictures, Word documents and text
  Trash.tsx                  what was deleted
  Dialogs.tsx                names, tags, moving and confirming
  Menu.tsx                   right-click menus
  Thumbnail.tsx              small pictures of files
  FileIcon.tsx               icons of folders and files
  Fold.tsx                   folders rolling open and closed
  WindowControls.tsx         minimize, maximize and close on Windows
  windowChrome.ts            what those buttons do
  drag.ts                    dragging files and folders
  arrange.ts                 neighbours making room during a drag
  motion.ts                  whether movement is wanted
  library.ts                 sorting, filtering, names and dates
  pdf.ts                     reading and drawing PDFs
  api.ts                     the commands of the Rust side
  globals.d.ts               types for values the build puts in
  index.css                  colours, side bar and top bar
  files.css                  lists, grids, tags and dragging
  viewer.css                 details and viewer
  overlays.css               menus, dialogs and messages
src-tauri/                   the Rust side
  Cargo.toml, Cargo.lock     Rust dependencies
  build.rs                   Tauri's build step
  tauri.conf.json            window, security and installer settings
  capabilities/default.json  what the window may do
  icons/                     icons made from assets/umbra.svg
  src/main.rs                opens the window
  src/commands.rs            what the window can ask for
  src/library.rs             a library and its changes, with their tests
  src/files.rs               listing, copying and naming files
  src/marks.rs               tags, stars, dates and order
  src/trash.rs               deleting and putting back
packaging/
  version.mjs                copies VERSION to the files that repeat it
  release-notes.md           the text on a new draft release
  portable-readme-windows.txt  goes in the portable zip
  arch/PKGBUILD              Arch package
  linux/collect.sh           gathers the Linux release files
  linux/AppRun               starts the AppImage
  linux/umbra.desktop        menu entry
  linux/portable-readme.txt  goes in the portable tar.gz
tests/                       front end and version checks
.github/workflows/
  tests.yml                  runs the tests on every push
  release.yml                builds the app and updates the draft release
```

## License

GPL-3.0. See [LICENSE](LICENSE).
