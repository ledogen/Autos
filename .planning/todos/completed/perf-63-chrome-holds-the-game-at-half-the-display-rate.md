---
id: PERF-63
type: perf
status: closed
severity: critical
opened: 2026-12-25
source: owner, 2026-12-24 — "mega choppy" on the Windows PC (165 Hz, F11, gamepad)
relates: PERF-48, DEC-185, DEC-224, PERF-62, BUG-169, src/main.js, src/frame-cap.js, src/camera.js
---
lane: RR

# PERF-63: Chrome holds the game at half the display's rate until the mouse is dragged

## Next steps
None. Closed 2026-12-25 with no change to the game: the fix was built, failed the owner's hand test and was reverted (3f9ca26b0).
For the Steam wrapper later: launch its engine with `--disable-features=ThrottleMainFrameTo60Hz`. The bot measures with `--windowed`.

## Summary
Two separate things were found on the owner's PC (165 Hz main display, a 60 Hz portrait display, and the main display mirrored to a 60 Hz TV).
1. **Chrome's cap, when it is on, is an even 82.5 on 165 Hz** (every second refresh). The owner saw it as "82 FPS and it's smooth". It is not the chop. The page's own fullscreen did not lift it (the counter stayed at 82).
2. **Full screen drops to 59.94 a second after about four seconds**, uneven and choppy, in the owner's everyday Chrome and in the bot's, with G-SYNC on or off, with the browser's own F11 and with the page's. A window runs clean at 165. 59.94 is a TV's exact rate; the mirrored TV is the suspected clock, unproven (the owner could not switch it off in Windows' projection menu and called it his setup: "I think we can track this up to me having a weird setup").
No page can change either. Everything in Description and Tracker below is the record of the retired approach; the Log holds the corrections in order.

## Description
"Main frame" = the browser's once-per-refresh call into the page's thread; `requestAnimationFrame` (rAF) rides on it. Read at tag 160.0.8195.45 (Windows stable) and main.

### A. The half rate (owner's 85 to 87 fps)
- **What**: `ThrottleMainFrameTo60Hz` skips a main frame that comes sooner than 0.9 × 2 refresh intervals after the last. So it is HALF the rate, whatever its name says: 165 → 82.5, 144 → 72. [scheduler_state_machine.cc, GetMainFrameThrottledInterval](https://github.com/chromium/chromium/blob/160.0.8195.45/cc/scheduler/scheduler_state_machine.cc)
- **When**: refresh interval under 1/120 s / 0.9 = 9.26 ms, i.e. faster than 108 Hz. 90 Hz is left alone on purpose. Same file.
- **Where it is on**: Android by default, off by default elsewhere in 159 and in 160 alike. [features.cc](https://github.com/chromium/chromium/blob/160.0.8195.45/cc/base/features.cc). But it is evidently ON in the owner's stock Chrome 159.0.8154.113 on Windows: relaunching it with `--disable-features=ThrottleMainFrameTo60Hz` made the game smooth at once (2026-12-25). Strong, not isolated: the relaunch also restarted a two-day-old browser and applied a driver power setting changed minutes before.
- **How many players**: a feature that is off in the code and on in a stock install means a server-side field trial (Google turns it on for a share of installs; nothing on the page shows it). The share is not public. 159's public test config does list a Mac trial of it ("ThrottleMainFrameTo60HzMacV3"), gone from 160's; none for Windows. Plan as if EVERY Chrome player on a display of 120 Hz or more has it or may get it any day, 120 Hz Macs and other Chromium browsers included. Updating to 160 is no cure.
- Its `chrome://flags` entry is hidden in current versions (it [expired at 155](https://github.com/chromium/chromium/blob/159.0.8154.113/chrome/browser/flag-metadata.json)), so its absence there proves nothing. The switch on the command line still works.
- **What lifts it, for as long as it is held** (`RequestHighFramerate`, on by default in 159 and 160): a pointer lock; a WebXR overlay; a fullscreen ELEMENT that is, or contains, a displayed canvas at the moment it goes fullscreen. [commit 61bf1646](https://github.com/chromium/chromium/commit/61bf16461b2491fe857ac412addd59a9d94132fc), [fullscreen_controller.cc](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/frame/fullscreen_controller.cc), [pointer_lock_controller.cc](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/page/pointer_lock_controller.cc)
- **Why the drag lifted it**: `src/camera.js` `_capturePointer()` takes a pointer lock on mouse-down and gives it back on mouse-up. It was never the input itself.
- **Input**: an event can pull ONE frame forward (`UrgentMainFrameForInput`), which is off by default outside Android. The version that unthrottled for 1.5 s after input was [removed unused](https://github.com/chromium/chromium/commit/8917374951ab47cd9ae01275d16a7a07d5d2ec71). [main_thread_event_queue.cc](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/platform/widget/input/main_thread_event_queue.cc)
- **Gamepad**: does not count. It is polled, never enters that input queue, and is not in the heuristics' list. But a pad button or trigger press DOES count as a "user activation" (the fresh press an API like fullscreen demands), so a pad press may ask for fullscreen. [navigator_gamepad.cc](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/modules/gamepad/navigator_gamepad.cc)
- **F11**: does not count. `DidEnterFullscreen` does nothing when there is no fullscreen element.
- **Not our problem: `throttle-repeated-no-damage-frames`** is a separate feature, with a public Windows trial. It halves the rate after 360 main frames in a row that change nothing on the page, quarters it after 420, and one changed frame or any input resets it. [proxy_common.cc](https://github.com/chromium/chromium/blob/159.0.8154.113/cc/trees/proxy_common.cc) A WebGL draw is a change. Measured, headless 159 with the feature forced on and its limit cut to 60: 721 of 721 frames on the title and every frame of a drive were committed as changed, none empty (control: an empty page in the same setup fell from 60 to 15 a second). The frame cap's skipped callbacks (one or two in a row) never come near 360. The same pointer lock and fullscreen element exempt a page from it.

### B. The ragged 59.94 (the unattended runs)
Not A: A gives 82.5, evenly, on this display, and a fresh profile has normally not received any trial yet. The likely cause (INFERRED, fits every number): Chrome's Windows frame source waits on the PRIMARY monitor's vblank, but since a recent version (in 160, not in 159.0.8154.113) it also reads the refresh rate Windows REPORTS for the window's monitor. When that is slower than the ticks, it skips ticks to keep the reported rate on average. Ticks at 165 with 59.94 reported gives 3596 frames a minute on a grid of 6.06 ms: gaps of mixed length. It re-reads the rate when the display changes, e.g. a monitor waking when somebody sits down. [external_begin_frame_source_win.cc](https://github.com/chromium/chromium/blob/160.0.8195.45/components/viz/service/frame_sinks/external_begin_frame_source_win.cc), [vsync_thread_win_dxgi.cc](https://github.com/chromium/chromium/blob/main/ui/gl/vsync_thread_win_dxgi.cc)
To check on the PC while a run shows 59.94: the Chrome version, how many displays, which is primary, and each one's rate (Settings > Display > Advanced). A second 60 Hz display, a sleeping panel or Windows' "Dynamic refresh rate" are the candidates.

### Options, ranked
1. **The page takes the fullscreen itself on F11 (BUILT).** Chromium's own named exception for games, and it looks the same.
2. Hold a pointer lock while the pad is the live device. Same lift, works windowed, but hides the cursor, sends every mouse event to the canvas (menus stop working), shows a banner each time.
3. `desynchronized: true` canvas: no help. Drawing still starts from the main thread's rAF.
4. A video or a CSS animation: no help. Nothing in the rule looks at them.
5. `OffscreenCanvas` in a worker: its rAF is outside the rule today, but a switch to throttle it too [landed 2026-10-15](https://github.com/chromium/chromium/commit/239146a5270f1f7d59859a1042868fc09aa34903), off by default. A renderer rewrite against CLAUDE.md, for a door that is closing. Not recommended.
6. For a plain window, after the settings row: a one-line hint when the rate is seen to double under a pointer lock or in fullscreen (a comparison, so it needs no guess about the display). Not built: it needs a measuring state for a line most players never see.
7. Fallback, not built: pace evenly at what the browser gives. `src/frame-cap.js` would take the median rAF gap over ~2 s as the refresh R and draw every n-th callback, n = round(R's rate / cap): cap 60 on 165 Hz gives a steady 55, on 82.5 a steady 82.5. That needs no knowledge of the display. It must NOT guess "half rate" from the number alone: 82.5 (or 60) can be a real display, and variable refresh moves. Today cap 60 on 165 Hz draws uneven gaps of 2 and 3 refreshes.

Unity, PlayCanvas, Babylon, pixi, three.js: two searches found no report of this symptom, with or without a gamepad.

### What was built
`_pageFullscreen` in `src/main.js`. F11 in the game calls `requestFullscreen()` on `<html>`. A window already in the browser's F11 does it on the first click, key or pad button. Esc is kept as the pause key by the Keyboard Lock API; HOLDING Esc leaves. Chrome [decided not to launch](https://developer.chrome.com/blog/keyboard-lock-pointer-lock-permission) a permission prompt for that.
Safari and Firefox are untouched (no `navigator.keyboard`). On a 60 Hz Chrome the frame rate is unchanged; F11 there shows Chrome's "hold Esc" banner instead of its F11 one.
Settings > display has a `full screen` row (off / on) that calls the same path, for a player who does not know F11; a pad can work it. It shows the browser's state and is not saved. Chromium only, like the F11 handler. Off inside the browser's own F11 only lasts until the next press: F11 is the way out there.
Limit: a game left in a plain window stays at half rate. A page reload drops the element; the next press takes it again.

### The A/B on the PC
Same build, same seed. The loop still runs on rAF, so the recorder counts drawn frames as before.
```
node test/autoplay.mjs --lows --roam-only --roam=2 --seed=6 --enable-features=ThrottleMainFrameTo60Hz
node test/autoplay.mjs --lows --roam-only --roam=2 --seed=6 --enable-features=ThrottleMainFrameTo60Hz --f11
```
`--f11` sends one real F11 press; `lows.json` then says `pageFullscreen: true` (and must say `false` for A). Share of gaps by refreshes, from each run's `lows/` folder:
```
node -e 'const h={};let n=0;for(const l of require("fs").readFileSync("frames.jsonl","utf8").trim().split("\n"))for(const f of JSON.parse(l).f)if(!f[2]){const k=Math.round(f[0]/6.06);h[k]=(h[k]??0)+1;n++}for(const k in h)console.log(k,(100*h[k]/n).toFixed(1)+"%")'
```
- A must show the fault: about 4950 frames a minute, nearly all gaps at 2.
- B proves the fix: about 9000 to 9900 a minute, nearly all gaps at 1.
- 3596 a minute in either is cause B: the run says nothing about the fix. Wake or fix the display and run again.

## Tracker
- [x] Mechanism read from Chromium's source
- [x] A settings row for a player who does not know F11
- [x] F11 makes the page the fullscreen element; Esc still pauses (headless Chrome 159)
- [x] The game's own frame-rate setting paces evenly on 144 and 165 Hz (option 7; gate `frame-cap`)
- [ ] Owner's word on the even-rate reading of the setting (DEC-185, amended 2026-12-25)
- [ ] PC A/B: A near 4950 a minute, B near 9900
- [ ] Owner on the pad after F11: full rate, no chop
- [ ] The 59.94 runs: display rates and Chrome version read on the PC

## Files
`src/main.js` · `src/frame-cap.js` · `src/stage.js` · `index.html` · `test/frame-cap.mjs` · `test/autoplay.mjs`

## Log
- 2026-12-25: built and checked in headless Chrome 159: a real F11 and a click inside the browser's fullscreen both make `<html>` the fullscreen element; a pad's synthetic key right after a user activation does too; a windowed click and a synthetic key with no activation do not; a tap of Esc reaches the page and does not leave. Smoke boot step and privacy-scrub. NOT checked: a physical pad, the frame rate itself (no fast display here), Esc in a real Windows window.
- 2026-12-25: the owner's relaunch with the feature off fixed it, which confirms cause A. The settings row added and checked in headless Chrome (on, off, and the label follows the browser). No-damage throttle ruled out by a forced-on run.
- 2026-12-25 00:57: **the line above is withdrawn: the switch was not isolated, and a plain restart is also smooth.** The owner closed
  Chrome and reopened it from the taskbar. Read from outside on the PC: a new browser process (started 00:51:23), command line with no
  `--disable-features`, the same variations seed version as the two-day-old browser it replaced (`20261218-114224.623000-production`),
  nothing left over from the old process. The game is smooth in it: the renderer's main thread at 63 % of a core and the compositor at
  51 % (choppy session: 44 to 51 % and about 19 %), the GPU process's unnamed thread quiet (was 68 to 75 %), the card at 960 to 1575 MHz
  (was about 420 to 650). So what cleared it was the restart. Not known: why the old process ran at half rate. The symptom still matches
  cause A exactly (half rate, full rate at once under a pointer lock), but the same seed in a fresh process does not show it. Other
  candidates: state in a browser up since 12-22 (the display changed 143 to 165 Hz during that uptime), or the driver's power setting,
  changed minutes before the first relaunch and applied at process start. The PC's forced-on A / B proves the fix against the feature,
  not what the owner had. If it returns: do NOT restart; sample the bad state first.
- 2026-12-25 01:13: **PC runs 12 to 14 (bundle 08f582087): the throttle is on in a fresh-profile Chrome 159 with NO switch, and it is a 60 Hz
  cap, not a halving.** Run 14 (no feature switch) and run 10 (earlier, no switch) show the same pattern as run 12 (feature forced on):
  the smallest gap between frames is 12.1 ms (two 6.06 ms refreshes, read by the harness as "display 82.64 Hz"), and no frame comes one
  refresh after the last. Run 12, first full minute: 3597 frames; gaps of 2 refreshes 36.0 %, 3 refreshes 55.5 %, 4 refreshes 7.7 %. That
  is one main frame per 1/60 s on a 165 Hz panel (2.75 refreshes a frame): 60 fps delivered as an uneven 2-3-3 beat. So the "separate
  display-rate problem" (cause 4 in this ticket) was the same throttle all along, and "about 4950 frames a minute" was the wrong
  expectation. Runs 7, 8 and 9 (no switch, earlier builds) ran about 157 fps, so a fresh profile gets it on some launches and not others;
  the owner's own Chrome had it for two days and lost it on a restart. That fits an experiment rolled per launch (inferred, not read from
  source). `--f11` failed in runs 13 and 14 (the F11 key sent over CDP never made the page the fullscreen element in a real window);
  it now asks for fullscreen directly (11d9b92f2). The fix itself is still unproven on a real 165 Hz screen.
- 2026-12-25: web search for the same symptom elsewhere. Found: a 120 Hz desktop browser on Chromium 156 whose test page ran "around 60
  FPS, rising to ~120 while moving the mouse" and a steady 120 with `--disable-features=ThrottleMainFrameTo60Hz` (the browser's makers
  called it intentional); an app shell that turned the same feature on for 120 Hz displays and took it out again a day later; an
  Android fork where the same flag gave 48 Hz on a 120 Hz phone and "lag". The change that added it is from December 2024
  (Gerrit 6054335). NOT found: any game engine forum or game developer naming it, and any report of it on Windows. Older, different
  reports of Chrome below the display rate with a second 60 Hz monitor exist (one cured by a browser restart) but do not show the
  input-lifts-it behaviour.
- 2026-12-25 01:45: PC runs 15 to 20: with the feature forced OFF the harness's Chrome still runs 59.9 fps (gaps spread over 1 to 5
  refreshes, 14 % at 1 refresh), and three plain launches match that, not the forced-on pattern (no 1-refresh gaps, clean 2 / 3
  alternation). So "on by default in a fresh profile" (the line above) is withdrawn: the harness has a SECOND 60-a-second clock, cause
  unknown, suspected to be Chrome on Windows 10 with a 60 Hz second display. It is a fault of the test rig's Chrome as far as is known;
  the owner's own Chrome on the same displays is smooth.
- 2026-12-25, owner: "We literally fixed it with the chrome flag. It was an immediate and apparent fix to me." The cap stands as the
  cause of what he had. Owner: "when we go and make our own custom wrapper for the browser for the Steam demo game standalone, we can
  probably mostly fix this too." For that wrapper: launch its engine with `--disable-features=ThrottleMainFrameTo60Hz` and own the
  fullscreen window; then the cap cannot reach a Steam player.
- 2026-12-25 09:30, PC runs 21 to 23 (bundle 31235ebe3f, Chrome's cap forced OFF in all): a maximised WINDOW runs clean (9765 frames
  in the first full minute, 98.4 % of gaps at one refresh, "display 166.67 Hz"); `--start-fullscreen` with the real pointer nudged
  stays on the 60 clock (3596 frames/min, 14.1 % at one refresh). So the test rig's second clock belongs to the full-screen window,
  not to input. `--f11` was refused ("TypeError: not granted") with `document.hasFocus()` false: the test Chrome was never the
  foreground window in any full-screen run. e0dd8305c brings the tab to the front first.
- 2026-12-25, owner: "My screen has gsync" and "g sync is on only for full screen". The G32QC's range is 48 to 165 Hz. Two suspects
  for the full-screen 60 clock, neither proven: G-SYNC engaging on a window that covers the screen, and the window having no focus.
  Runs J (full screen with focus), K (cap forced on + page fullscreen), L (window, cap forced on) are asked of the PC. **Until they
  are in, the F11 handler and the "full screen" row are unproven and may land a G-SYNC player on the 60 clock.**
- 2026-12-25, owner: "it was running smooth last night in full screen". So G-SYNC (full screen only) and a full-screen Chrome run
  smooth together in his own browser; the full-screen 60 clock is the test rig's. Focus is the remaining suspect (run J).
- 2026-12-25 09:30, PC runs 24 and 25 (31235ebe3f, full-screen window, cap forced off): with two of the owner's windows IN FRONT of
  the test Chrome, clean (9741 frames/min, 97.9 % at one refresh); with the test Chrome in front of everything, the 60 clock (3597
  frames/min, 21.2 % at one refresh), card clock 2490 MHz in both. Across runs 17 to 25: a screen-covering window that is topmost on
  the 165 Hz display = 60 clock; a maximised window, or a covered one = 165. The owner watched the topmost run: "it looks choppy".
  That is the state in which Windows hands the screen to the window directly and G-SYNC (full screen only) can engage. Focus was not
  read; run J separates focus from topmost. The PC is paused while the owner tests by hand (bundle e0dd8305c6 held, unfetched).
- 2026-12-25 09:45, the owner's hand test on his own Chrome (build 06228a42f, Chrome relaunched with
  `--enable-features=ThrottleMainFrameTo60Hz`, G-SYNC on for full screen, fps counter on): **in a window 82 fps and smooth; F11
  (the game's page fullscreen) "stays smooth for approximately four seconds and then it drops to 60 FPS and looks choppy"; F11 back
  to the window "immediately locks it to 82 and it's smooth again".** What this changes:
  - The forced cap on 165 Hz is an EVEN 82.5 (every second refresh), as lane RR first read it. The "uneven 60" I put in its place
    came from PC run A, which was full screen and so carried the second clock too. Withdrawn.
  - The 60 clock is a property of the full-screen window on this PC, in the owner's Chrome with focus as well as in the bot's.
    Focus is cleared as the cause.
  - The page-fullscreen fix made his picture worse, not better. It does not land on main as it stands.
  - Unproven lead for the four seconds: Chrome's "hold Esc to exit full screen" notice shows for about that long; while it is up
    the window is composed by Windows, and when it fades Windows can hand the screen to the window directly and G-SYNC can engage.
- 2026-12-25 10:00, the owner's three checks: (1) the first four seconds in the page's fullscreen read 82, so the fullscreen
  element did NOT lift the forced cap; (2) with G-SYNC off it still drops after four seconds, so G-SYNC is cleared; (3) an everyday
  Chrome, no switch: window 165 and smooth, fullscreen 60 and choppy. The handler and the settings row are reverted (3f9ca26b0).
  Open: is the browser's own F11 the same, and is the 60 Hz second display the clock (3596 frames/min is 59.94 Hz)? Asked of the
  owner: F11 on the reverted build, then again with the second display off (Win+P, "PC screen only").
- 2026-12-25 10:20, owner: on the reverted build the browser's own F11 "still drops after 4 seconds". The main display is "display
  2/3": "It's also mirrored to my TV, which is 60 Hertz as well. So I think we can track this up to me having a weird setup."
  Closed: no game change. Resolution in Summary.
- 2026-12-25: option 7 built. `src/frame-cap.js` draws every Nth refresh, N = round(display rate / setting), the display rate read from the
  rAF gaps; 60 on 165 Hz is a steady 55 (18.2 ms), on 144 Hz 72. The settings row shows the real rate and drops duplicates. The menu
  stage's own loop, uncapped until now, uses the same cap. Under Chrome's 60 Hz hold every callback still draws at "60", as uneven as
  Chrome sends them. Gate `frame-cap`: synthetic timestamps only; NOT seen on a real fast display.
