---
id: FEAT-399
type: feature
status: closed
severity: minor
opened: 2026-12-13
source: owner, 2026-12-13 — "We should start working on an in-game free camera system we can use to start recording clips for the trailer. I think building a robust camera harness is a good idea up front because it will improve the variety of shots we can collect for the trailer and associated social media promotional shorts and videos."
relates: FEAT-391, FEAT-75, src/main.js (freecam, Shift+C)
---

# FEAT-399: a camera harness for trailer and social clips

## Next steps
- Step 1 on main; the owner tried it (card feat399-try-rigs: works, "a little bit too hard"). Step 2 BUILT on
  land/feat-391-replay (FEAT-391, DEC-786): replay + placed cameras. Orchestrator: browser run `node test/film-take-cdp.mjs`.

## Summary
An in-game camera system for recording trailer and promo footage: varied, repeatable shots of the truck driving.

## Description
### What exists (surveyed 2026-12-13)
- `src/camera.js:14` `cameraMode` = `'chase' | 'hood' | 'freecam'`. Chase is the orbit camera (FEAT-353, `camera-orbit.js`, DEC-583/600: always faces the truck, lags at speed, recentre 1 s at 90 deg/s) with a terrain boom probe (`:110`). `C` toggles chase/hood (`:287`); hood is FEAT-75's fixed-offset cockpit view.
- Freecam: `Shift+C` (`camera.js:319`), pointer-lock mouse look, WASD + Space/Ctrl, 20 m/s, Shift boost 100 m/s (`:83-90`). Dev tool: no pad, no smoothing, no FOV, no roll, no tracking. `placeFreecam` (`:565`, `window.__view`) is the headless hook. `T` teleports the truck to the freecam (`main.js:10918`).
- Focus views (`setCameraFocus` `camera.js:496`, `setCameraViews`) for camp, service and firing scenes: scripted shots already exist in the engine.
- Menu rig: `MENU_CAM` (`data/menu-places.js:40`, fov 38 + lens shift) and the show loop at `main.js:11174-11184` (a staged shot with its own fov and hour).
- HUD off: `F2` toggles `body.ui-hidden` (`main.js:4815`, CSS `index.html:1695`), FEAT-389. Already a screenshot view; covers all 2D UI.
- Camera is one `THREE.PerspectiveCamera(60)` (`main.js:2136`), fov never changed outside the menu show. No time scale or slow motion exists. No `MediaRecorder` / `captureStream` / `toBlob` anywhere in `src/`. `test/screenshot.mjs` drives stills through `__view`.

### Governing records (no conflict found)
DEC-062 (fewest pad buttons, no hidden gestures), DEC-583/600 (chase orbit stays as is; the harness adds rigs, never touches chase tuning), DEC-641/640 (menu camera rig is separate). The D-pad is spent (memory, owner 11-03). So: no new default-play binding; filming mode is entered from the debug panel (backtick) or a menu row and owns its own keys only while on.

### Shot kit (S = under a day, M = ~1-2 days, L = 3+)
| Rig | What | Cost |
|---|---|---|
| Free fly, upgraded | existing freecam plus pad sticks, smoothing (critically damped velocity and look), FOV slider, roll, speed dial | S |
| Chase with offsets | existing chase with height / distance / side / FOV sliders, a lock so recentre cannot fight the shot | S |
| Tripod (track) | camera frozen at a placed point, aims at the truck with damped yaw/pitch, zoom by FOV; "place here" from the free fly | S |
| Orbit | circle the truck at radius, height, deg/s | S |
| Drone follow | trails the truck on a lagged spring, leads its velocity, looks at it; sliders for lag and altitude | M |
| Wheel / bumper / low-ground cams | fixed offsets in the truck frame (hood rig generalised: pick a mount, offset, fov) | S |
| Dolly / crane on a spline | keyframes placed from the free fly (position, aim, fov, time), Catmull-Rom path, ease in/out, scrub and play, saved as JSON | L |
| Depth of field | Three post pass (bokeh) focused on the truck; costs a pass and needs the post chain to be touched | M, later, only if the owner wants it |

All rigs sit behind one small interface: `pose(vehicleState, dt) -> {pos, quat, fov}`, so the same rigs film live driving and (later) replays. Nothing here touches physics.

### Controls
- Entry: debug panel (backtick) -> *Filming* folder -> *Filming mode* checkbox. No hidden gesture. Off by default, not in story saves, and shipped only if the owner wants it in the release (default: dev-only).
- Keyboard while filming: `1..6` pick a rig, `WASD/Space/Ctrl` fly, `Q/E` roll, wheel = FOV, `[ ]` time scale, `P` pause (physics frozen, camera still flies: the classic "bullet time" shot), `K` drop a keyframe, `R` record start/stop, `F2` HUD (already exists; filming mode turns it on by itself).
- Pad (only while filming mode is on, so the spent D-pad and default-play layouts are untouched): left stick fly, right stick look, LT/RT down/up, LB/RB roll or FOV (RB held), A = record, B = exit. Fewest buttons: rigs are picked in the panel, not on the pad.
- Smoothing: one "camera weight" slider (critically damped, 0 = raw). Time scale needs a hook in the fixed-timestep loop: scale the accumulator input only (`dt * scale`), physics step stays fixed; 0.1-1.0 slow-mo plus pause. Audio pitch is left alone (flag: slow-mo with normal-pitch engine reads odd; trailers get their audio from edit anyway).

### Capture: MediaRecorder vs OS screen recording
- **MediaRecorder on `canvas.captureStream(60)`** (the browser writes a WebM straight from the canvas). Pros: no OS permission, no HUD or cursor possible, a button in the panel, runs inside the game so it is tied to the rig and replay. Cons: it records what the canvas shows at the window's pixel size (set the window or canvas to 1920x1080 or 3840x2160 with devicePixelRatio 1), encoder is real-time so a frame hitch becomes a hitch in the clip, WebM/VP9 or H.264 depending on the browser, bitrate must be set high (about 40 Mbit/s for 1080p60) or it smears on foliage. Audio can ride along (`AudioContext` destination track) if wanted.
- **OS screen recording** (QuickTime, OBS): no code, hardware encoder and audio, but captures the window with chrome, scales with the display, and cannot do 4K on a laptop screen.
- **Recommendation:** MediaRecorder in-game for 1080p60 social clips and rig tests; OBS for hero trailer footage at higher quality until replay exists. The big win comes only with replay: once a drive replays from poses, a clip can be rendered **offline** (step frame by frame, `toBlob` or WebCodecs per frame, no real-time hitching at any resolution). That is the route for the 4K trailer and is a later step (L).

### Tie to FEAT-391 and build order
Replay is the multiplier: a recorded drive can be re-filmed from every rig, at any slow-mo, with no live-driving luck. But FEAT-391's own first step (pose recording, design 1, ~60 B per frame, props/debris need tracks) is a medium build with open scope, and the rigs are useful on a live drive straight away (a tripod at a road bend, a drone follow on a real run).
**Recommended order:** (1) harness core: filming mode, HUD off, upgraded free fly, tripod, orbit, chase offsets, FOV, smoothing, time scale/pause, MediaRecorder button (M total); (2) pose-recording replay (FEAT-391 design 1, truck + wheels only; debris later); (3) drone follow, wheel/bumper cams, dolly spline with keyframes; (4) offline frame-by-frame render and depth of field. Rigs are written against `pose(state, dt)`, so step 2 plugs in with no rig changes.

## Tracker
- [x] plan card answered by the owner (rigs first, then replay, DEC-724; the four questions left blank, defaults in Decisions)
- [x] step 1: filming mode, HUD off, free fly + tripod + orbit + chase offsets, FOV, smoothing, time scale/pause (browser run pending)
- [x] step 1: MediaRecorder record button (1920x1080, 60 fps, 40 Mbit/s) (browser run pending)
- [x] step 2: pose-recording replay (FEAT-391) feeding the same rigs, plus placed cameras + shoot-all (browser run pending)
- [ ] step 3: drone follow, wheel/bumper cams, spline dolly with keyframes saved as JSON
- [ ] step 4: offline frame render; depth of field (if wanted)
- [ ] a test clip of each rig

## Decisions
Defaults for the four card questions the owner left blank. Each is "default, owner may change":
- (a) dev-only: behind the debug panel (Filming folder), not in player menus. Default, owner may change.
- (b) pad: sticks fly and look (fly rig), triggers up/down, A records, B exits; no other pad button is bound while filming, rigs are picked in the panel. Default, owner may change.
- (c) slow-mo keeps the engine sound at normal pitch (audio follows the drivetrain's rpm, which is not scaled). Default, owner may change.
- (d) first shots: tripod and chase (all four rigs ship: chase, tripod, orbit, fly). Default, owner may change.
- Built as: `src/film-rigs.js` (pure maths) + `src/film-cam.js` (applies it) + hooks in main.js (accumulator input x `film.timeScale()`, `film.update` after `updateCamera`), gamepad.js (`pad.filming`), debug.js (folder). The fly rig drives the existing freecam so terrain streams around it. "Camera weight" is a first-order time constant (s), 0 = raw.

## Open questions
- Answered: card `feat399-plan` (DEC-724). Left to the owner: the Decisions defaults above.

## Links
- FEAT-391 (replay: film a recorded drive from any camera), FEAT-75 (cockpit camera)

## Log
- 2026-12-13: plan written (lane f399); owner card drafted, no build.
- 2026-12-13: minted from the owner's inbox note.
- 2026-12-14: step 1 built (lane f399a): film-rigs.js + film-cam.js, gate film-rigs.mjs, browser check film-record-cdp.mjs; physics fingerprint identical. Unverified: the browser run, a pad drive.
- 2026-12-19: step 2 built (lane r391, FEAT-391 Log): replay + placed cameras; headless re-film script.
- 2026-12-21 — closed under ship mode (DEC-810): rigs step 1 merged (123768d0); step 2 merged with FEAT-391 (land/feat-391-replay).
