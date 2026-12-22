# The desktop wrapper (Windows x64)

`TheRoamer.exe` is a 0.2 MB program: one window holding WebView2, the Chromium that is part of Windows. It shows the
ordinary `npm run build` output. Why this one: `NOTES.md`. Testing it on a PC: `TEST-WINDOWS.md`.

## Build

```
npm ci                    # once, for Vite
node desktop/build.mjs    # from the repo root, on an Apple-silicon Mac, x64 Windows or x64 Linux
```

It runs the Vite build, compiles the wrapper and writes to the git-ignored `wip/desktop/`:

- `TheRoamer/`: the folder a Steam depot takes (43.5 MB).
- `TheRoamer-win64.zip`: the same folder for sending to a tester (30.1 MB; not made on Linux).
- `cache/`: the compiler (Zig 0.17.1) and Microsoft's WebView2 SDK, downloaded on the first run and checked by hash.
  Nothing is installed on the machine. Only the Mac build has been run so far.

## What is in the folder

| File | What |
|---|---|
| `TheRoamer.exe` | the wrapper, from `host.cc`, `host.rc`, `host.manifest`, `icon.ico` |
| `WebView2Loader.dll` | Microsoft's loader that finds the runtime |
| `MicrosoftEdgeWebview2Setup.exe` | Microsoft's runtime installer, offered only on a PC without the runtime |
| `game/` | `dist/`, less the diagnostic `test/` and `vendor/` folders |

## How it behaves

- Starts borderless fullscreen. F11 or Alt+Enter switches, and the choice is remembered. `--windowed` and `--fullscreen` override it.
- Adds one thing to the page: a **quit** item on the main menu. Alt+F4 and the window's X do the same.
  All three leave the page first, so the game's autosave runs.
- Saves live in `%LOCALAPPDATA%\The Roamer`. Steam Cloud cannot sync that folder sensibly (it is a browser profile).
- `--debug` turns on DevTools (right click, Inspect) and debugging port 9333. With it, the variable `ROAMER_ENGINE_FLAGS`
  adds Chromium flags, for example `--use-angle=gl` on a PC that shows black.

**Never change** the address `https://roamer.example` in `host.cc`: every player's saves are filed under it.
`icon.ico` was made once from `assets/favicon.svg`; redo it by hand if the icon changes.
