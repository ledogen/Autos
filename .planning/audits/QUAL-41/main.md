# QUAL-41 — slice `main`

Covered: `src/main.js` by section, deepest on the frame loop (11190–12156: the fixed-step block, the render-pose
substitution window, the 10 Hz HUD block, the audio and render tail), the seat / teleport path (`_reseatTruckAtSpawn*`,
`teleportTo*`, every `_spawnOverride` writer), the mode switches (menu ↔ free roam ↔ story ↔ lab ↔ scenario: `_startFreeRoam`,
`_startStory`, `_backToMenu`, `_showMainMenu`, `enterLab` / `exitLab`, `_exitScenario`, `storySystem.exit`), the reseed
(`applyWorldSeed` → `_rebuildFullNow`), the run end (`_endRun`, `_loseLife`, `_discardRunSave`), and today's four commits
(18421028, 32109f84, 5ec5f2d1, bbec7fd6). `src/gamepad.js`, `menu-nav.js`, `hud-menu.js`, `frame-cap.js`, `settings.js`,
`units.js`, `capture.js`, `logger.js`, `physics-debug.js` read whole; `lab.js` and `stage.js` read whole but for the
drawing helpers; `debug.js` and `perf.js` spot-checked (seed field, backtick, wheel guard; perf is tools-only). Evidence is
exact traces; no repro script was needed (each finding is a missing call or a value carried across a transition, shown
by grep and line refs). IDs here are QUAL-41's MAIN-NN, not PERF-56's MAIN-01..06.

### MAIN-01: rock-slide rocks outlive the run and the world — `RockslideDirector.clear()` has no caller
- severity: wrong result a player sees
- where: src/rockslide.js:475 (`clear`, documented "world rebuild, run end"); src/main.js:9925-9926 (go-live resets only
  `lines` / `fired`); src/main.js:968-979 (`applyWorldSeed`), 868-959 (`_rebuildFullNow`), 10592 (`_endRun`), 10355 (`_backToMenu`)
- what happens: a story run releases a slide (DEC-425, a flagged requisition line). Its rocks are pinned debris bodies in
  `rockslides.slides`. The run ends (death, towel, save & exit) and the player starts a new run on another seed. Nothing
  removes the slide: `grep -n "rockslides.clear" src/main.js` is empty, and no other module calls it (the only `.clear()`
  on slides is `bossSlide.clear()`, the boss's own). Every story region sits round its seed's spawn, which is within
  ~±100 m of the origin plus a road probe (`_spawnProbeBase`, main.js:631-636), and a region is a 2.5 km disc, so the old
  slide's coordinates are inside the next world. `_cleanup` (rockslide.js:457-468) then decides its fate:
  - ground loaded at that spot in the new world → `ground === sl.frozen` flips it live: the old rocks stand (or fall, or are
    ejected from inside the new heightfield) in the new world, as `hazard: true` debris that can damage the truck;
  - ground not loaded → dropped only once `clockH() − h0 ≥ keepH (1.5 h)`. `clockH` is `(day − 1)·24 + hour` (day.js:179) and
    a new run restarts at day 1, so a slide from day 3 of the old run (h0 ≈ 50) has `clockH − h0 < 0` for the first two
    days of the new run: it is frozen, its mesh still drawn at the old pose, and it comes alive the moment the player
    drives near enough for that chunk to load.
  The same holds for a free-roam slide across a seed change (debug seed field, a new free roam from the menu). The
  director's `pick` (a candidate on the old network) and `armed` also carry over; `pick` drops itself on the next frame
  when the run key differs, so only the rocks matter.
- evidence: trace above. `grep -rn "rockslides\.clear\|\.clear()" src/main.js | grep -i slide` → only bossSlide lines
  3141, 3213, 3232, 3249.
- fix sketch: call `rockslides.clear()` in `applyWorldSeed` (every world rebuild) and in `onRegionExit` (main.js:9975, every
  run end and exit). No gameplay or feel change; slides within one run are untouched.
- decisions: DEC-400, DEC-425 (slides per run, from the seed; nothing says a slide outlives its run or world).

### MAIN-02: the menu world's seat override leaks out through the lab; `_menuWorld` then sticks on in free roam
- severity: wrong result a player sees
- where: src/main.js:9354 (`enterLab`: `_labSavedSpawn = _spawnOverride`), 9383-9385 (`exitLab` restores it and reseats),
  1324 (`_menuWorld = !!ov?.menu && ov === _spawnOverride`), 10103 (`_showMainMenu` rebuilds only when `!_menuWorld`)
- what happens: with the menu up on the pinned seed, `_spawnOverride` is the menu seat `{ menu: true, … }` (main.js:885 and
  9247 set it; nothing clears it on leaving the menu). The player clicks the testing lab on the main menu
  (`_enterLabFromMenu` → `enterLab`), which saves that menu seat as `_labSavedSpawn`. Pause → "exit testing lab" (pm-lab,
  10837) → `exitLab` puts the menu seat back and reseats: the free-roam drive starts at the menu place (a hillside 6–14 m off
  the road, data/menu-places.js) instead of the seed's free-roam seat (BUG-141), and line 1324 sets `_menuWorld = true`
  because `ov.menu` is set and is still the override. The player drives off. Pause → main menu (`_backToMenu` →
  `_showMainMenu`): `!_menuWorld` is false, so the menu-world rebuild and the menu seat are skipped; `_menuWorldShown()` is
  true, and `_menuShow` (11148-11159) builds the show round the truck WHERE IT IS — the menu's fixed camera, the drop, the
  bed rocks and MENU_PLACE's hour, on whatever road the player left the truck on, not the curated place. R in that free
  roam also returns to the menu place every time (the override persists).
  A second, narrower route to the same state: free roam started with the menu seed typed in (`_startFreeRoam`, 10157-10158:
  the world is loaded, so it only reseats, on the menu override).
- evidence: trace above (enterLab 9354 → exitLab 9383 → `_reseatTruckAtSpawnInner` 1233 `ov = _spawnOverride` (the menu
  seat) → 1324 `_menuWorld = true` → `_showMainMenu` 10103 skips `applyWorldSeed`).
- fix sketch: drop a `menu` override when the menu closes (in `_hideMainMenu`: `if (_spawnOverride?.menu) _spawnOverride =
  null`), so no mode inherits it. No feel change.
- decisions: DEC-637 (FEAT-365 menu world), BUG-318's notes in `_reseatTruckAtSpawnInner` (checked: it guards a different
  race, a seat that started before the menu override was set).

### MAIN-03: a reseed inside the lab keeps the old world's spawn point for the lab's exit
- severity: wrong result a player sees (debug path: lab + debug panel seed)
- where: src/main.js:525, 9354, 9383-9384; `applyWorldSeed` 968-979 and `_rebuildFullNow` 885
- what happens: the player has a spawn point (Shift+R: `align: false`, an absolute pose; or a map teleport) and enters the
  lab, which saves it in `_labSavedSpawn`. In the lab they change the seed in the debug panel (the lab does not hold the
  debug lockout; only scenarios and story do). `applyWorldSeed` clears `_spawnOverride` and `_rebuildFullNow` sets it to
  `_menuSeat()` (null), but `_labSavedSpawn` is untouched. Leaving the lab restores it: the truck is seated at the OLD
  world's pose in the NEW world. A Shift+R pose is applied verbatim (1264-1267: exact pose, `land.moved` false), at the old
  absolute height, so it is buried in or floating over the new terrain. `_rebuildFullNow`'s own comment (881-884) names
  exactly this stale point as forbidden. (The lab seat during the reseed itself, at the new seed's spawn x/z on the lab
  slab, is harmless.)
- evidence: trace above; `grep -n _labSavedSpawn src/main.js` → only 525, 9354, 9383, 9384 (no reset on reseed).
- fix sketch: `_labSavedSpawn = null` in `applyWorldSeed` beside `_spawnOverride = null`. No feel change.
- decisions: none govern the lab's spawn save (grep `-e lab -e _spawnOverride` in .planning/decisions: nothing on point).

### MAIN-04: the debug panel's World Seed field shows the boot seed forever
- severity: wrong result only tests/tools see
- where: src/debug.js:676-684
- what happens: the field is filled once from `options.initialSeed` "so the field never misreports the loaded world
  (CR-01)", and nothing writes it again: `grep -n _seedState src/debug.js src/main.js` → only 682-683. Every reseed that does
  not come from the field (a story run's seed, a BUG-100 re-roll, a new free roam, the menu world's rebuild on
  `_showMainMenu`, a scenario's seed) leaves it naming the boot seed. A tester reading it to note the world (or to
  re-enter "the same" seed) gets the wrong one. It contradicts its own comment.
- evidence: trace above.
- fix sketch: hand main.js a setter (or have `applyWorldSeed` call `controller.setValue` without firing onFinishChange /
  `updateDisplay()` after writing `_seedState.seed`). Tools only.
- decisions: none.

### MAIN-05: a seat reads `_spawnOverride` after its awaits, and the save-and-restore callers assume they run alone
- severity: latent
- where: src/main.js:1231-1325 (`_reseatTruckAtSpawnInner`), 1067-1076 (`_reseatChain`); the prev/restore callers 5173-5175
  (`_seatAt`), 6750-6756 (`_towTo`), 7776-7780 (`_edgeReturn`), 10791-10795 (`_restoreRun`)
- what happens: only `ov` (1233) is captured for BUG-318's menu flag. Everything else reads the live `_spawnOverride` after
  an await: `exact` after `netClient.buildNow` (1250-1253; seconds in free roam), and `_clearLanding(_spawnOverride.x, …)` /
  `vehicleState.position.set(_spawnOverride.x, …)` after `await _loadLandingModels` (1260-1267; a GLB fetch on a cold
  boot). Two exact traces:
  1. an exact-pose seat (free-cam T, 1570) is waiting on `_loadLandingModels`; `applyWorldSeed` runs (968-979 sets null) →
     1262 throws `TypeError: Cannot read properties of null (reading 'x')`; the seat never lands and `void` drops the
     rejection.
  2. caller A sets override A (prev P) and queues; caller B sets override B (prev A) before A's run starts → A's run seats at
     B, A's `.then` restores P, B's run then seats at P (null → the seed's spawn), B's `.then` restores A, a stale lay-by,
     as the R spawn.
  Not reached in normal play that I could find: a seat holds the sim (`_heldPause`: `_seatsPending > 0`), so R, the edge
  fade and the tows cannot start a second seat mid-seat, and story seats resolve within microtasks once models are cached.
- evidence: trace above.
- fix sketch: capture the override once at the top of the inner seat (`const ov = _spawnOverride`) and read `ov` throughout;
  the restore callers then restore only `if (_spawnOverride === mine)`. No feel change.
- decisions: DEC-473 (resume exact pose), BUG-286 / BUG-318 notes in the function.

## Checked and fine
- 18421028 + 32109f84 (pad gating): a pad plugged in mid-run works at once. `hasStdPad()` sees it on the first poll after
  Chrome exposes it (a button press), the full poll runs that frame and sets `pad.present`; the next physics step runs
  `stepPadRumble`. An unplug runs exactly one full poll with `any = false` (releases held keys, LT's F, RB, the B menu,
  View, `pad.active`), then idles. The rumble's high-pass memory is stale (or zero) at a re-plug, but its first-step jolt
  is (Δ strut velocity × 0.61) / speed, below JOLT_SLOPE_FLOOR on any measured road; same as the old cold boot.
- 18421028: skipping `_looseSurfaceFactorAt` without a pad only leaves a per-frame memo colder; ambient audio recomputes.
- 5ec5f2d1: `_updateJobPromise` at 10 Hz. Its rows are mm:ss of a mission clock in real seconds, plus labels that switch
  with `_rtShown` (set per frame by `_updateRankTimer`): at most 100 ms of overlap or gap when the rank timer swaps. The
  10 Hz block is not gated on mode or hold, so the line still clears on run end / menu.
- bbec7fd6: the `_bootWarm` meshes (scale 0, frustumCulled false, no shadow casting) leave the scene in the prewarm's
  `finally`; nothing raycasts them in that window; the shared bore materials are never disposed by a tile (`road-mesh.js`
  disposes geometries only, 639) or by `RoadMeshSystem.dispose`; gate boot-warm-keys covers the program key.
- Render-pose window (11501-12011): nothing between the swap and the restore writes `vehicleState.position` synchronously.
  Every seat writes after an await (microtasks run after the rAF callback), `_edgeReturn` seats from a setTimeout, and
  `_menuShow` runs after the restore.
- `_endRun` inside the step loop: a crash sets `_runEnded` via `_discardRunSave`, a lost life (death off) clears
  `fatalImpact`, a scenario's clears it too, so no catch-up step re-enters.
- `_endRun`'s delayed card checks `_runEnded` / story active, so a menu exit (and a new run started) during the 1.5 s
  beat gets no stale card.
- story → lab (pm-lab): `storySystem.exit()`'s reseat is queued and reads the override after `enterLab` set the lab pose.
- `_startFreeRoam` / `_backToMenu` from the lab: `exitLab`'s restored override is cleared by the `applyWorldSeed` that
  follows in the same task, before the queued seat reads it.
- `frame-cap.js`: reversed or non-multiple rates, the first frame (`last = 0`) and stalls all resolve as its comment says.
- `lab.js` `smoothstep` with reversed edges, rumble gradients, lap sweep wrap; staging/false-start logic.
- `menu-nav.js` / `hud-menu.js`: highlight restore after re-render, ends-stop, abandon never pre-selected.
- `settings.js`: junk / wrong-typed / old uiScale values fall back; orbitHold notch rounding.
- Typing a seed: the setup / seed inputs stop propagation; lil-gui stops propagation once focused, so `p` / `t` / `\`
  never fire while typing.

## Known (already ticketed)
- none of the above is ticketed (`grep` of .planning/todos/pending for rockslide clear, `_labSavedSpawn`, the menu seat and
  the seed field found nothing on point). PERF-56's MAIN-06 (food ageing at 10 Hz) is already reverted (480eec94).
