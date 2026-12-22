# Which wrapper, and why (DEC-819)

Researched 2026-12-22. Versions, sizes and issue states are from that day. "Measured" means downloaded or built here.

**Pick: our own window around WebView2** (`host.cc`, one file). WebView2 is Microsoft's Chromium. It is part of Windows, so
nothing the size of a browser ships with the game.

## The options

The game itself is 41.1 MB (`dist/` less two diagnostic folders).

| Option | Wrapper adds | Engine on Windows | Needs on the build machine | Verdict |
|---|---|---|---|---|
| **Own WebView2 host** | 0.4 MB, plus Microsoft's 2.0 MB runtime installer (measured) | WebView2 (Chromium) | nothing installed: Zig unpacks into `wip/` | **picked** |
| Neutralinojs 6.11.0 | 2.5 MB exe (measured) | WebView2 | npm only | works, but serves the game from a local web server: a random port per launch loses the saves, a fixed port can be taken. I found no switch for the browser's shortcut keys in its 6.11 window code [1] |
| Tauri 2 | "less than 600KB" minimum [2] | WebView2 | Rust + Microsoft C++ Build Tools [3]; from a Mac: Rust, LLVM, NSIS and cargo-xwin, "last resort" [4] | the same engine and the same limits as ours, with a toolchain to install |
| Wails 3.1.0 | not measured | WebView2 | Go | as Tauri |
| Electrobun 2.0.8 | about 14 MB, about 100 MB with its own Chromium [5] | WebView2 or bundled Chromium | Bun, and a Windows machine: no cross-build [5] | no gain over ours |
| Electron 45.8.2 | 158.6 MB zipped (measured) | bundled Chromium | npm only | **the fallback**, see "If WebView2 fails" |
| NW.js 0.123.0 | 226.5 MB zipped (measured) | bundled Chromium | npm only | as Electron, larger |

If a framework is ever wanted, Tauri 2 is the one: it adds an updater, signing and installers. It needs `rustup` plus Visual
Studio Build Tools on the PC. Steam already does updates and installing, so today it would add nothing.

## What the research settled

**Pads (this decided the hosting mode).** WebView2 can be hosted in three ways, and two of them break the game:
- Turning on `AllowHostInputProcessing` stops the Gamepad API for Xbox pads. Construct (a game engine shipping WebView2 games)
  turns it on to get the Steam overlay, and its games lose the pad. Open since 2025, last asked about 2026-10-20 [6][7].
- "Visual hosting" is reported to break both the Gamepad and the Pointer Lock API [8].
- Plain windowed hosting with the default settings is what is left, and is what `host.cc` uses.

**The Steam overlay will not appear.** Steam draws it inside the program's own graphics calls, and WebView2 draws in another
process. Construct's author tried the usual tricks and they failed [9][10]. Shift+Tab does nothing in the game. Steam itself
(launching, play time, updates, cloud toggle) does not need the overlay.

**Steam Input.** On Windows, Steam reads the pad and hands the game a fake Xbox pad by hooking the pad calls of the process
[11]. Whether that reaches WebView2's processes is not documented. Pad types left unticked under Steam Input's opt-in page
are not touched by it [11], and then Chromium reads the pad directly, as it does in Chrome. Start with every type unticked.

**Achievements** need the Steamworks SDK (a DLL called from `host.cc`), not the overlay. Not built. Integration "is never
required to ship your product on Steam" [12].

**Steam Deck / Proton.** WebView2 runs under Proton with windowed hosting and fails with visual hosting. A developer posted a
minimal host with both modes on 2026-12-21: windowed works on Proton 10.0-4b, 11.0-3, Experimental and GE-Proton11-19 [13].
Older reports of the runtime refusing to install are from Proton 9 and 10 [14]. So a Windows-only build is the right first
depot. A native Linux build would mean WebKitGTK, an engine the game has never run on. Not tested by us on a Deck.

**The runtime is there.** Windows 11 includes it. "The vast majority" of Windows 10 PCs have it and "a small number" do not
[15]. For those the exe offers Microsoft's installer, which ships beside it and needs the internet.

**Refresh rate.** Chromium runs animation frames at the monitor's rate. I found no report of a 60 fps cap in WebView2, and no
document promising there is none. `check.mjs` measures it.

**SmartScreen and signing.** An unsigned exe downloaded by a browser gets "Windows protected your PC". Signing alone no longer
removes the warning, and paid EV certificates give no head start [16]. SmartScreen acts on downloaded files, and files Steam
installs are not marked as browser downloads, so this matters for a zip sent to a tester, not for Steam players. The
exception is Windows 11's Smart App Control, which can block unsigned programs wherever they came from [16]. Microsoft's
signing service starts at $9.99 a month [16]. The owner's call, and not needed for the first upload.

**Privacy.** The wrapper sends nothing, has no updater and refuses to leave the game's own address. WebView2 crash reports to
Microsoft are off. Microsoft's runtime still updates itself, and may send its own diagnostics under the user's Windows
privacy settings: that is part of Windows and not ours to switch off.

## What ran here

The real `TheRoamer.exe` ran on this Mac under Wine 11.23 with the real WebView2 Runtime (159.0.4402.78), all of it inside
`wip/`. Wine is the same layer Proton is built on. It needed one setting, Windows 8 mode for `msedgewebview2.exe` [17].

Proven that way: the window opens and serves the game; the page is a secure origin; physics WASM compiles; all three workers
load, and a worker inside a worker; models, sounds and data are served; sound starts without a click; the page cannot
navigate away or open windows; quit from the menu ends the program in 0.2 s with exit code 0 and the game's save-on-close
event fires first; localStorage and IndexedDB survive a restart; a second copy exits.

**Not proven anywhere yet:** any picture. WebGL does not start in WebView2 under Wine on a Mac, so the game's 3D view, frame
rate, a real run and its save have never been seen in the wrapper. Nor have a pad, rumble, real shortcut keys, fullscreen, a
launch through Steam, or a Steam Deck. `TEST-WINDOWS.md` covers these.

A macOS WebKit build was skipped: it would have tested a different engine through different code.

## If WebView2 fails

Electron is the fallback: the same `dist/`, about 159 MB more to download, and it brings back the Steam overlay (Steam can hook
it with the `--in-process-gpu` flag [9]) and Steam Input. Everything specific to WebView2 is in `host.cc`; nothing in `src/` changes.

## Sources

1. Release files 2026-11-30, https://github.com/neutralinojs/neutralinojs/releases/tag/v6.11.0; `port` 0 = random, https://neutralino.js.org/docs/configuration/neutralino.config.json
2. https://v2.tauri.app/start/
3. Updated 2026-08-20, https://v2.tauri.app/start/prerequisites/
4. https://v2.tauri.app/distribute/windows-installer/
5. https://framework.blackboard.sh/electrobun/guides/compatability/ and https://github.com/blackboardsh/electrobun (search extracts, page not opened)
6. https://github.com/MicrosoftEdge/WebView2Feedback/issues/5406 (last comment 2026-10-20)
7. https://github.com/MicrosoftEdge/WebView2Feedback/issues/5507 (2026-02-02; its first reply calls it a duplicate of 5406)
8. https://github.com/MicrosoftEdge/WebView2Feedback/issues/4968 (title only read; updated 2026-10-20)
9. https://github.com/MicrosoftEdge/WebView2Feedback/discussions/4019 (2023; a 2026-07-24 reply names an unverified workaround, `tauri-steam-overlay-surface`)
10. https://www.construct.net/en/blogs/ashleys-blog-2/trying-show-steam-overlay-1861 (2023, search extract)
11. https://partner.steamgames.com/doc/features/steam_controller/steam_input_gamepad_emulation_bestpractices
12. https://partner.steamgames.com/doc/sdk/api
13. https://github.com/ValveSoftware/Proton/issues/10505 (2026-12-21)
14. https://itch.io/post/13480541 (search extract)
15. Updated 2026-10-02, https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution
16. Updated 2026-08-17, https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation
17. Wine bug 58921, 2025-11-04, https://list.winehq.org/hyperkitty/list/wine-bugs@list.winehq.org/thread/6KGGMKX5IAC64ZWI457PWA6UIZW7H3RY/
