# QUAL-41 — slice `lifecycle`

Covered: one story run's whole life across modules: boot → menu (`_showMainMenu`, `_syncContinue`, continue) → new run
(`_startFromSetup`, `_startStory`, `_resolveSeed`, BUG-100 re-roll, `onSeedRejected`) → `story.js` entry state machine
(enter / settle / warm / `_checkSeed` / `_goLive` / handoff / exit) → go-live (`onRegionLive`: every per-run reset) →
tutorial (`_playOpening`, `_playTutorial`'s hop to the tutorial seed, `_skipOpening`, `_checkOpeningEnd`,
`_returnToRunWorld`) → play (rolling autosave, `_saveBlock`, DEC-289 park spend) → save & exit → resume (`_runSnapshot` →
`putRun` → `loadRun` → `_restoreRun`, `logBoard` replay, `_resumeJob`) → run end (`_endRun` win / crash / broke / towel,
the crash beat, the card's buttons, `putTruck`) → `onRegionExit` / `_backToMenu` → second run → free roam. Read whole:
`save.js`, `story.js`, `run-log.js`, `settings.js`, `seed.js`; the run-state parts of `day.js` (start / snapshot / restore /
stop), `inventory.js` (start / restore / snapshot), `economy.js` (runEconomy, start, paycheck), `camp.js` (build / clear /
makeCampAt), `rockslide.js` (update / cleanup / clear), `boss-slide.js` (campOffer, BossSlide.clear), `mission.js`
(snapshot / resume / dueH guards). Storage keys audited: `autos-run/1`, `autos-trucks/1` (+ the old `autos-truck/1`),
`autos-settings/1`, `autos-runlog/1`, `autos-best/<seed>`, IndexedDB `autos-runlog`, the in-memory session route cache.
Evidence: three pure-node repros (scratch `qual41-lifecycle/alias.mjs`, `prune.mjs`, `slides.mjs`), the rest exact traces.
No Chrome, no gates.

### LIFE-01: the tutorial's load back to the run's world loses the wallet, the inventory and the wheel alignment
- severity: wrong result a player sees
- where: src/main.js:5733-5739 (`_returnToRunWorld`), 10734 and 10737 (`_runSnapshot` hands out LIVE objects:
  `economy: runEconomy`, `inventory: runInventory`, `damage.toe/camber: damageModel.toeOffsetDeg/camberOffsetDeg`),
  9886-9893 (`onRegionLive` resets those same objects), 10762-10769 (`_restoreRun` copies them back)
- what happens: a new run on any seed but the tutorial's, the player presses "play" on the tutorial card. `_playTutorial`
  (5705-5711) hops to the tutorial seed with `returnSeed` set; at the paycheck `_checkOpeningEnd` (5824-5825) calls
  `_returnToRunWorld`, which builds `s = { ..._runSnapshot(), … }` and starts a resume with it. `_runSnapshot`'s own comment
  says "putRun stringifies it at once, so live objects are read, never held" — this caller holds it across the whole async
  entry. By the time `_restoreRun(s)` runs, `onRegionLive` has already run `economySystem.start()`,
  `inventorySystem.start()` and `damageModel.setAll(1)` on those very objects, so `s.economy === runEconomy` (already reset
  to startCash, 0 spent, 0 deeds, pocket 0), `s.inventory === runInventory` (already the bare starting pack) and
  `s.damage.toe` is the already-zeroed array. `Object.assign(runEconomy, runEconomy)` and friends copy the fresh state onto
  itself. The run arrives in its world with exactly `startCash` (the tutorial's leftover pocket money gone), every item
  the tutorial left in the bag gone (the three lunches reappear only because `_topUpLunches` then grants three fresh ones,
  which is why the smoke's `money > cash0` check and lunch count stay green), and any bent wheel straightened. Fuel, parts,
  the day and the dialogue survive, because those fields are fresh copies.
- evidence: `node alias.mjs` (scratch; replays the snapshot → onRegionLive → `_restoreRun` sequence on the real
  `economy.js` / `inventory.js`):
  ```
  tutorial end  : money 13 spent 1.25 deeds 1 inv packx1,packedLunchx3,chiliDogx1 toe [ 0.4, 0, 0, 0 ]
  after the hop : money 10 spent 0 deeds 0 inv packx1 toe [ 0, 0, 0, 0 ]
  same object?   true true
  ```
- fix sketch: in `_returnToRunWorld`, freeze the snapshot as data: `const s = { ...structuredClone(_runSnapshot()), … }`
  (or `JSON.parse(JSON.stringify(...))`, which is what a real resume reads). No feel change; the tutorial's state carries
  as DEC-158 says.
- decisions: DEC-157, DEC-158 (the tutorial's end loads the run's world, "the run carried over as a resume is"), DEC-150.

### LIFE-02: a boss win can be won again after a reload — a second win card and a second "winning truck"
- severity: wrong result a player sees
- where: src/main.js:3230-3239 (`_bossComplete` → `_endRun('win')`, no `_endlessWon` guard), 10592-10603 (`_endRun`:
  `if (_runEnded) return` does not stop a second win, since a win never sets `_runEnded`; `putTruck` at 10597), 3161-3162
  (`_buildBossWorld` rebuilds `_boss` with `done: false` on every go-live), 10727-10754 (`_runSnapshot`: no boss state),
  src/boss-slide.js:573 (`campOffer`: `done` → 'done', else ≥ 6 deeds → 'offer')
- what happens: the player reaches the cut-off party: `_boss.done = true`, the win card, `putTruck` appends winning truck
  N. They press "keep playing" (DEC-536): the save is kept with `endlessWon: true`. Any reload (save & exit + continue, a
  closed tab, a crash) rebuilds the boss world from the seed with `done: false`; the deeds are still ≥ 6, so the camp offers
  the run again. Taking and finishing it calls `_endRun('win')` again: `_runEnded` is false, so it appends a SECOND winning
  truck (free roam's truck list grows by one per repeat) and shows the win card again. The code's own contract is that the
  card shows once (comment at 10600-10601; `_endlessWon` at 10174: "saved: it never shows again"); the requisition
  caller of the same ending checks `!_endlessWon` (8886), this caller does not — the guard only one of two callers got.
- evidence: trace above.
- fix sketch: `if (kind === 'win' && _endlessWon) return` at the top of `_endRun` (covers both callers), and seed
  `_boss.done` from `_endlessWon` on a resume (or carry `done` in the save — player state, not world). No feel change.
- decisions: DEC-536 (keep playing; the card's choice), DEC-575 (one truck per win), DEC-507 (the boss run is the final
  mission). FEAT-326 line 205 says taking the mission is not saved; nothing says winning it is repeatable.

### LIFE-03: the boss world outlives its run: the ROCK SLIDE signs, the end marker and built rubble stay in free roam and the menu world
- severity: wrong result a player sees
- where: src/main.js:3128-3130 (`_boss`, `_legSlides`, `_legSigns` added to the scene once), 3140-3141 (their ONLY clear,
  at the next `_buildBossWorld`), 3150 (signs at the leg ends), 3159 (the orange end marker), 9975-10017 (`onRegionExit`:
  clears POIs, camps, signs `_roadSigns`, barricades, ground items, thrown rolls — none of the boss world)
- what happens: a story run goes live, `_buildBossWorld` places the ROCK SLIDE sign models at both ends of the camp leg
  (and, on a seed whose party has no pad, a 6 m orange disc on the boss road's end). The run is left: save & exit, the
  towel, the menu, "free roam". `onRegionExit` drops everything else of the region (its comment: "free roam has no signs")
  but not `_legSigns`, `_boss.marker` or `bossSlide`. In free roam on the same seed the signs stand; on any other seed
  (free roam from the setup page, the pinned menu world) they stand at the old seed's coordinates and old ground height,
  floating or buried in the new terrain. Left mid-attempt (taken, slides built), `bossSlide.rocks` — dynamic debris bodies
  with colliders — stay on too: on the same seed they block the boss road in free roam; after a reseed they sit at the
  old coordinates over the new terrain (BUG-322's class: stale rocks from the previous seed). The rubble is cleared only
  by `_bossFail` (nightfall, R, a lost life, the bypass guard), `_bossComplete` or the next story go-live.
- evidence: trace above; `grep -n "_legSigns\.clear\|_boss\.marker\|bossSlide\.clear" src/main.js` → 3140, 3141 (build),
  3213 (take), 3232 (complete), 3249 (fail); nothing in `onRegionExit`, `_backToMenu` or `applyWorldSeed`.
- fix sketch: in `onRegionExit`, do what `_buildBossWorld`'s first two lines do (remove the marker, `_boss = null`,
  `_legSlides = null`, `_legSigns.clear()`, `bossSlide.clear()`); best as one shared `_clearBossWorld()` both call. No feel
  change.
- decisions: DEC-507, DEC-511 (a fail costs only the attempt), SM-INV-12 (story content stays in the story region).

### LIFE-04: the run log keeps only the three newest series, and a SAVED run's series is not exempt
- severity: wrong result only tests/tools see
- where: src/run-log.js:345-354 (`_prune`), 186-197 (`_newSeries` prunes on every new series); src/main.js:9972 (each
  scenario's go-live is `runLog.start('scenario')`, a new series)
- what happens: a run is saved and exited: its log stays in IndexedDB under series A and the save names A (FEAT-376). The
  player then plays four paper scenarios from the menu (or toggles logging off/on four times, or any mix: the tutorial hop
  of LIFE-05 counts too). The fourth new series prunes A: `_prune` exempts only the series being recorded right now, never
  the one the save names. On "continue", `start('resume', A)` finds no parts of A and numbers on from 0, so the run's end
  file holds only what was played after the resume. DEC-659: "The run's end downloads ONE file holding the whole run."
- evidence: `node prune.mjs` (scratch; the real `run-log.js` on its in-memory store):
  ```
  stored series: [ '…|S1', '…|S2', '…|S3', '…|S4' ]
  saved run A still stored? false
  A parts at resume end: [ '2026-12-11T05-21-11-888Z|A|00001' ] [ 'resume' ]
  ```
  (the end file starts at the resume's header; the run's start, jalopy roll and first sessions are gone)
- fix sketch: `_prune` also keeps the series `loadRun()?.runLog` names (main.js can pass it, e.g. `runLog.keep = …` set
  from the save at boot and at each `putRun`). Tools only; no gameplay change.
- decisions: DEC-659, DEC-481 (on by default), DEC-358.

### LIFE-05: the tutorial hop splits one run's log into two series; the end file lacks the run's opening
- severity: wrong result only tests/tools see
- where: src/main.js:5705-5711 (`_playTutorial`: `storySystem.exit()` then `_startStory(TUTORIAL.seed, …, returnSeed)`),
  9968 + 9972 (`_logSeries = _pendingResume?.runLog ?? null` → null on the hop → `runLog.start('new', null)`),
  src/run-log.js:160-172 (`start` without an id opens a new series)
- what happens: a new run on a non-tutorial seed logs its `runStart` (the jalopy as rolled, the wallet, the settings) and
  the firing into series A. "play" on the tutorial card exits the region (`stop()` stores A) and enters the tutorial seed
  as a NEW entry, not a resume, so `start('new')` opens series B with a second `runStart` and a second, different jalopy
  roll. Everything after — the tutorial, `_returnToRunWorld` (its snapshot names B), the whole run — lands in B, and the
  run's end downloads B only. A is never downloaded or cleared; it waits in IndexedDB until LIFE-04's prune drops it. The
  summary tool then reads a "new" run whose start is the tutorial seed.
- evidence: trace above.
- fix sketch: carry the series across the hop like a resume does: `_playTutorial` passes `runLog.series()` and
  `onRegionLive` uses it when `_returnSeed` is set (`start('tutorial', series)`). Tools only.
- decisions: DEC-659, DEC-157 (the card's second load), BUG-257 (a header per world: the hop can still write a `header`
  line for the new seed inside the same series).

### LIFE-06: leaving for the menu during the crash's 1.5 s beat ends the run with no log download
- severity: wrong result only tests/tools see
- where: src/main.js:10592-10621 (`_endRun`: the save is discarded at once, the card waits `CRASH_CARD_DELAY_S`; 10610 returns
  when story is no longer active), 10700-10702 (`_downloadRunLog`, called only from the card's buttons), 10355-10366
  (`_backToMenu` / `pm-menu`: no download)
- what happens: a fatal crash with death on. The pause menu is reachable during the black-and-white beat by design
  (`_showPauseMenu`'s FEAT-146 note, 9486; the timeout's "left for the menu during the crash's beat"). Clicking "main menu"
  or "free roam" there stops the logger (the `runEnd` line is stored) but nothing downloads, and the save that would name
  the series is already gone. The one-file-at-the-end of DEC-659 never comes; the series sits unnamed until the prune.
  The click that left is a user gesture, so the download would not be blocked (BUG-199).
- evidence: trace above.
- fix sketch: in `pm-menu` / `pm-story`'s handlers, `if (_runEnded) _downloadRunLog()` after leaving (as `re-menu` does).
  Tools only.
- decisions: DEC-659, BUG-199.

### LIFE-07: DEC-289's unflushed park spend survives the run; a same-tab continue spends the abandoned stop on the board
- severity: latent
- where: src/main.js:2366-2372 (`_parkSpend` Map, flushed only by `_flushParkSpend`), 11333 (flush on unpark), 10729 (flush
  in `_runSnapshot`), 10402-10408 (`_saveBlock`: the pump with unpaid fuel, an unpaid cart), 5649-5656 (`_resetRunLocals`,
  called at every exit and entry, does not clear it)
- what happens: parked with a board job in hand at a pump with fuel in the tank unpaid (or a shop cart pending): every
  parked step adds the job's spent hours to `_parkSpend` and the autosave is blocked, so nothing flushes. The player leaves
  by the pause menu's "main menu". The disk save is from before the stop, but `_parkSpend` still holds `{offerId: hours}`.
  "continue" in the same tab resumes that save (the job's own deadline as saved), and the first autosave's
  `_runSnapshot` flushes the stale hours into `offerBoard.spend` for the same offer id. The board's copy of the deadline is
  now earlier than the job's and the next save's board log carries the extra spend. A new run on another seed is safe
  (`spend` only lands on a taken slot, and none is taken at the first flush).
- evidence: trace above.
- fix sketch: `_parkSpend.clear()` in `_resetRunLocals`. No feel change.
- decisions: DEC-289, DEC-497.

## Checked and fine
- `save.js`: `loadRun` discards corrupt / other-version records; `hasRun` vs `loadRun` (continue hides itself after a bad
  record); `RETIRED` regex is non-empty; `loadTrucks` migration of the old single-truck key.
- `logBoard` replay: replayed ops re-log through the wrappers, and BUG-305's `advance` is re-derived (`n0 > at`) on replay;
  dropped ops leave the new log.
- `story.js`: the entry token invalidates stale settles / warms on re-enter and exit; every per-entry field is reset in
  `enter`; `acceptRejectedSeed` refuses a failed settle; a refused resume never re-rolls (main.js `onSeedRejected`).
- `onRegionLive` per-run resets: clock, wallet, inventory, ground items, damage + flats + alignment, parts + jalopy roll,
  shelves, fuel, dialogue, run locals, paper route, board, slide lines / fired, camps (`campSystem.clear()` on exit nulls
  `_built`, so the next `build` empties `_camps`).
- New game clears the save at `_startStory` except resume / scenario / tutorial hop; scenarios never autosave.
- Run save JSON: `dueH: Infinity` (requisition lines) saves as null and every reader guards `!= null` / `isFinite`
  (mission.js:807, 885; paper-route.js:1305, 1315).
- `_restoring` holds the autosave until the resume's seat lands; `_autosave` is off while entering.
- Free-roam seats wipe damage and refill the tank; `_strandedSince` resets every frame outside a live run; the spawn
  override is dropped on every story entry.
- `day.js` snapshot / restore round-trips every field `start` sets (blink envelopes are transient by design).
- `settings.js`: type-filtered load, uiScale / orbitHold clamps; no last seed stored (owner, 2026-09-06).
- `run-log.js` resume numbering: the async part count resolves long before the first flush (≥ 1 s of sim).
- Cold generation: no world-gen data in the run save (`_runSnapshot` carries player state only; the boss world, POIs,
  camps zones, board offers are rebuilt from the seed). The session route cache is memory only.

## Known (already ticketed)
- MAIN-01 (QUAL-41 `main` slice): rock-slide rocks outlive the run and the reseed (`RockslideDirector.clear()` has no
  caller). Confirmed headless here too: `node slides.mjs` → a seed-A slide at h0 = 40 survives run 2's start with
  `clockH − h0 = −57` and is woken (`freeze(false)`) the moment seed B's chunk loads under it.
- BUG-308: missed shift on the first frame after a resume.
- FEAT-326 (line 205, [DEFAULT]): taking the boss mission is not saved; a reload closes the barrier row and drops the
  attempt. By design; LIFE-02 is about the WIN, which is not covered by that default.
