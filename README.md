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
  App.tsx                    the window's contents
  WindowControls.tsx         minimize, maximize and close on Windows
  windowChrome.ts            what those buttons do
  globals.d.ts               types for values the build puts in
  index.css                  colours and layout
src-tauri/                   the Rust side
  Cargo.toml, Cargo.lock     Rust dependencies
  build.rs                   Tauri's build step
  tauri.conf.json            window, security and installer settings
  capabilities/default.json  what the window may do
  icons/                     icons made from assets/umbra.svg
  src/main.rs                opens the window
packaging/
  version.mjs                copies VERSION to the files that repeat it
tests/                       front end and version checks
.github/workflows/
  tests.yml                  runs the tests on every push
```

## License

GPL-3.0. See [LICENSE](LICENSE).
