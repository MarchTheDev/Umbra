<div align="center">

<img src="assets/umbra.svg" alt="Umbra" width="128" height="128" />

# Umbra

**A quiet place for the files you need to keep.**

Contracts, identity papers, warranties, invoices: Umbra keeps them in one
ordinary folder on your computer. No account, no cloud, nothing to export.

[Download the latest release](https://github.com/MarchTheDev/Umbra/releases/latest)

<img src="assets/screenshot.png" alt="Umbra showing the files of a library" width="1000" />

</div>

## What it does

**Keep:** Add files or whole folders by dropping them on the window. New things
wait in the Inbox until you file them. Folders can hold folders, and everything
can be moved by dragging, with the files around it making room.

**Mark:** Star what is important and Umbra asks before deleting it. Give a file
coloured tags, and an expiry date to be reminded 60 days ahead.

**Find:** Search names, folders and tags across the whole library (`Ctrl + K`),
or pick several tags to see the files that have them all.

**Sort by date:** A folder can sort its files into year, or year and month,
folders by the date they were last changed. Files added later follow.

**View:** PDFs, pictures, Word documents and text open inside Umbra. Anything
else opens in its own program.

**Edit:** Change text. Pull the borders of a picture or a PDF page to the paper,
also when it lies askew, rotate and tilt it until it is level, and make it
white, grey, lighter or darker.

**Tools:** Merge, split, number, watermark and shrink PDFs, put their pages in
order, turn them into pictures or text, and convert or shrink pictures.

**Scan:** Scan from the glass or the feeder. Pages show up while they are
scanned, are cropped to the paper and saved as one PDF, or as pictures.

**Undo:** `Ctrl + Z` takes back what you did last, again and again. Deleted files,
and the version before an edit, wait in the trash for 30 days.

**Settings:** Light, dark or the theme of your system, and how large everything is.

**Update:** Umbra asks GitHub for a new version when it starts and installs it
when you say so. You can turn that off in the settings. It is the only thing
Umbra uses the internet for.

## Install

| System | File |
| --- | --- |
| Windows 10/11 | `Umbra-<version>-setup.exe` |
| Windows, nothing installed | `Umbra.exe`, or `Umbra-<version>-portable.zip` |
| Linux (any distribution) | `Umbra-<version>.AppImage` |
| Debian, Ubuntu, Mint | `Umbra-<version>.deb` |
| Fedora, openSUSE | `Umbra-<version>.rpm` |
| Arch | `Umbra-<version>.pkg.tar.zst`, with `pacman -U` |
| Any Linux, nothing installed | `Umbra-<version>-portable.tar.gz` |

Windows 10 and 11 already have the WebView2 runtime Umbra draws its interface
with. On Linux, install WebKitGTK 4.1, and SANE's `scanimage` if you want to scan
(`sane-utils`, `sane-backends` or `sane`). The packages bring both.

Umbra updates itself when it was installed with the setup file, or runs as
`Umbra.exe` or as an AppImage. It hands `.deb` and `.rpm` packages to the
installer of your system. For the others it opens the download page.

## Where your files live

Your files stay in the library folder you choose, under their own names. You can
open, copy or back up that folder without Umbra.

Tags, stars, expiry dates and the order you put files in are kept in one readable
file inside it, `.umbra/library.json`, next to the trash in `.umbra/trash`. They
travel with the folder. A marked file that was moved or renamed outside Umbra is
recognised by its contents and keeps its marks.

## Run it

You need [Node.js](https://nodejs.org) 22, [Rust](https://rustup.rs) and [what Tauri asks for](https://tauri.app/start/prerequisites/) on your system.

```sh
npm install
npm run tauri dev                              # run the app
npm test                                       # test the interface
cargo test --manifest-path src-tauri/Cargo.toml  # test the file handling
npm run tauri build                            # build the installers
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
  screenshot.png             the picture above
src/                         the interface
  main.tsx                   starts it
  App.tsx                    what is open and selected, and every action
  Welcome.tsx                choosing the library folder
  TopBar.tsx                 back, place, search and the window buttons
  Sidebar.tsx                Inbox, Important, folders and tags
  Files.tsx                  the files as a list or a grid
  Details.tsx                tags, dates and facts of what is selected
  Neighbours.tsx             the list beside an open file
  Viewer.tsx                 PDFs, pictures, Word documents and text
  Editor.tsx                 editing text, pictures and PDF pages
  Adjust.tsx                 borders and filters of a picture or page
  Cropper.tsx                the frame around what is kept, and its lens
  PageThumb.tsx              a small page of a PDF
  Tools.tsx                  the tools page
  Choose.tsx                 choosing files for a tool by their preview
  Pages.tsx                  the pages a tool works on
  Organise.tsx               the tool for the order of pages
  Sheets.tsx                 pages to turn, take out and put in order
  Scan.tsx                   scanning pages and saving them
  Trash.tsx                  what was deleted
  Settings.tsx               theme, size, library folder and updates
  UpdateNotice.tsx           the message about a new version
  Dialogs.tsx                names, tags, moving and confirming
  Menu.tsx                   menus
  Select.tsx                 a choice that opens as a menu
  Thumbnail.tsx              small pictures of files
  FileIcon.tsx               icons of folders and files
  Fold.tsx                   folders rolling open and closed
  WindowControls.tsx         minimize, maximize and close on Windows
  windowChrome.ts            what those buttons do
  drag.ts                    dragging files and folders
  arrange.ts                 neighbours making room during a drag
  look.ts                    the chosen theme and size
  motion.ts                  how things come, move, turn and leave
  library.ts                 sorting, filtering, names and dates
  pdf.ts                     reading and drawing PDFs
  pdfPages.ts                writing PDFs
  pictures.ts                drawing changed pictures and finding the paper
  shape.ts                   four corners, and making them straight
  filters.ts                 white paper, grey, brightness and contrast
  ranges.ts                  pages written as 1-3, 5
  toolbox.ts                 what each tool asks and does
  text.ts                    reading and writing text files
  updates.ts                 looking for a new version
  undo.ts                    Ctrl+Z and what is not saved yet
  api.ts                     the commands of the Rust side
  globals.d.ts               types for values the build puts in
  index.css                  colours, side bar and top bar
  files.css                  lists, grids, tags and dragging
  viewer.css                 details and viewer
  overlays.css               menus, dialogs and messages
  settings.css               settings
src-tauri/                   the Rust side
  Cargo.toml, Cargo.lock     Rust dependencies
  build.rs                   Tauri's build step
  tauri.conf.json            window, security and installer settings
  capabilities/default.json  what the window may do
  icons/                     icons made from assets/umbra.svg
  src/main.rs                opens the window
  src/commands.rs            what the window can ask for
  src/library.rs             a library and its changes, with their tests
  src/history.rs             what Ctrl+Z takes back
  src/files.rs               listing, copying and naming files
  src/marks.rs               tags, stars, dates and order
  src/trash.rs               deleting and putting back
  src/update.rs              finding and installing a new version
  src/scan/mod.rs            scan settings and handing on pages
  src/scan/windows.rs        scanning through Windows
  src/scan/wia.rs            the same, page by page as it comes
  src/scan/escl.rs           asking a scanner on the network directly
  src/scan/linux.rs          scanning through SANE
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
