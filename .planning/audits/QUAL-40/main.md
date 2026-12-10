# QUAL-40 audit: slice `main`

Files: `src/main.js` (12,208 lines), `debug.js`, `lab.js`, `stage.js`, `physics-debug.js`, `perf.js`, `frame-cap.js`,
`capture.js`, `logger.js`, `settings.js`, `version.js`, `menu-nav.js`, `hud-menu.js`, `gamepad.js`, `units.js`, `save.js`.
Read-only, at main `dd6f0865`. Nothing was run in a browser or benchmarked: **every speed claim below is by reading
and is unmeasured.**

**Shape.** The slice is dense, but it is not over-engineered in the usual sense. A mechanical sweep found no dead
top-level function or variable in any of the 16 files, no debug slider bound to a parameter nothing reads (343 bound
keys checked), and only 2 of 68 `window.__*` handles with no reader in `test/` or `tools/`. main.js's size is the
standing owner call DEC-601 (split steps 1 to 7, then stop), so it is not a finding here. What is left is small and
mostly about work done more often than its result changes. The three biggest wins:

1. **MAIN-01**: the controller-rumble signal is computed on every physics step for players with no controller, and
   it pays one uncached road lookup per step to do so.
2. **MAIN-02**: the gamepad poll runs on every display refresh with no controller plugged in (about 20 DOM lookups
   and 4 allocations each time), outside the frame cap.
3. **MAIN-03**: FEAT-365 copied the menu stage's drag / parallax camera and its truck show into main.js; both
   copies are live. One shared function removes about 45 lines and 5 window listeners.

Method notes. "Unused" was checked against `src data test tools index.html vite.config.js` (the workers are in
`src/`). `wip/` is git-invisible scratch and was looked at only to explain a hit. A prior audit
(`wip/audit/src-audit.md`, 2026-11-30) was used as a list of leads; every item kept below was re-verified on today's
code, and its items that have since been fixed are named under "Not worth it".

---

### MAIN-01: Pad rumble is computed every physics step with no pad, and costs a road lookup each time
- kind: perf
- where: src/main.js:11381 (call), src/main.js:545-557 (`_looseSurfaceFactorAt`), src/pad-rumble.js:170-175
- what: Inside the fixed step the loop calls `stepPadRumble(vehicleState, RANGER_PARAMS, damageModel.flat,
  _looseSurfaceFactorAt(p.x, p.z), PHYSICS_DT)`. JavaScript evaluates arguments before the call (eager evaluation), so
  `_looseSurfaceFactorAt` runs on every step whether or not a controller exists. It calls `roadSystem.carveHint` at the
  truck's centre. `carveHint` memoises on 0.05 m cells (road.js:9368), so a truck moving faster than 3 m/s misses the
  memo on every step and pays a full `_resolveRoadSurface`. `stepPadRumble` then builds a 5-field result object per
  step. The result is only ever used by `flushPadRumble(pad.active && …)` (main.js:11988). Replace with: skip the call
  unless a pad is connected (gamepad.js already knows: its `any` flag; expose it as `pad.present`). Gate on
  "connected", not `pad.active`, so the strut high-pass filter state stays warm when the player touches the keyboard.
- saves: 0 lines (one condition added). Per physics step for a keyboard player: one road-surface resolve, one object,
  a few dozen float ops. The resolve is the cost that matters; it is the same query class PERF-32 measured at up to
  8.5 ms in a bad spot, though typically far less. Unmeasured.
- risk: low. With no pad nothing reads the signal. Plugging a pad in mid-drive starts from a cold filter for one step.
- gameplay/feel: no
- decisions: DEC-420, DEC-545, DEC-651 (rumble strengths and the hit shake): no conflict, none speaks about when the
  signal is computed.
- evidence: `sed -n 11381p src/main.js`; `grep -n "pad.active" src/pad-rumble.js src/main.js` (only the flush is
  gated); `sed -n 9368,9392p src/road.js` (memo cell 0.05 m: `Math.round(wx * 20)`).

### MAIN-02: The gamepad poll runs every display refresh with no gamepad, and menu-nav adds a third rAF loop
- kind: perf
- where: src/gamepad.js:289-451 (`poll`), :460; src/menu-nav.js:31-60, :261, :284-290
- what: `poll` re-arms itself with `requestAnimationFrame` (rAF: the browser's once-per-display-refresh callback), so
  it runs at the display rate (120 a second on a ProMotion screen) and is not held by the 60 fps frame cap. On every
  call, before it knows whether any pad exists, it runs `pad.menuActive()` and `pad.cardActive()` (menu-nav.js
  `menuContainer` + `cardContainer`: up to 6 + 9 `getElementById` lookups with style reads), `pad.mapActive()`,
  allocates two `Set`s and one array literal, calls `roleBtn` three times (each a `for…in` over the layout map), and
  calls `navigator.getGamepads()` (a fresh array each call). menu-nav.js also runs its own rAF loop (`scrollFrame`,
  :285-290) forever, and a 100 ms `setInterval` (:261) that runs the same two container lookups again. Replace with:
  (a) in `poll`, call `navigator.getGamepads()` first and return (after `requestAnimationFrame(poll)`) when no
  standard-mapping pad is present; (b) hoist the two `Set`s to module scope and `.clear()` them; (c) fold
  `scrollFrame` into `poll` (it only acts when `pad.scrollY` is non-zero, which `poll` sets).
- saves: ~8 lines (the `scrollFrame` loop). With no pad: about 20 DOM lookups + 4 allocations per refresh go to zero.
  Estimated 5-15 µs per refresh, 1-2 ms of main-thread time per second at 120 Hz, plus about 500 small objects a second
  of garbage. Unmeasured.
- risk: low. The early return must still run the "unplugged" tail (`pad.active = false`, release held keys), which
  today runs when `any` is false; keep that block ahead of the return.
- gameplay/feel: no
- decisions: all 25 records that name `gamepad.js` and the 22 that name `menu-nav` / `hud-menu` are about bindings,
  layouts and menu behaviour (titles listed by `grep -l -e "gamepad\.js" .planning/decisions/*.md | xargs grep -h "^# "`);
  none governs polling. No conflict. DEC-185 (frame cap) caps rendering only, so it does not cover this loop either way.
- evidence: `grep -n "requestAnimationFrame\|setInterval" src/gamepad.js src/menu-nav.js`; gamepad.js:293 (the three
  predicates run first), :312 (`new Set(), nav = new Set()`), :311 (`[roleBtn(4), roleBtn(5)]`), :319.

### MAIN-03: The menu camera and the truck show exist twice (stage.js and main.js `_menuShow`)
- kind: dedupe
- where: src/stage.js:215-254 and :550-576 (drag state, 5 window listeners, `_updateCamera`), :417-429, :514-525,
  :537-541; src/main.js:11100-11127 and :11153-11178
- what: FEAT-365 put the real truck on the menu world and re-typed the stage's show in main.js: the same pointer
  drag / double-click handlers (both sets are registered on `window` and both fire on every pointer event; each is
  guarded by its own "am I showing" flag), the same parallax + clamp + pivot-slide camera maths, the same
  "at most 4 steps, drop the rest" loop with the same rock-drop schedule, and the same "world contacts plus the lift
  rock" wrapper. stage.js already exports the constants for it (`MENU_ORBIT`, `SHOW`, `buildLiftRock`,
  `dropBedRock`), so the two copies share numbers but not code. Replace with one exported
  `menuOrbit(camera, eye, target, truckPos, truckQuat, dt)` in stage.js that owns the drag state and the listeners, and
  one `showStep(acc, dt, stepFn, dropFn)` for the catch-up loop; `MenuStage._updateCamera` and `_menuShow` both call
  them. `MENU_ORBIT` then stops being exported.
- saves: ~45 lines, 5 window event listeners, and the chance of the two cameras drifting apart on the next tweak.
- risk: low to medium. main.js is covered only by the browser smoke (`node test/cdp-smoke.mjs`); the drag has no
  gate. The two copies must reset together (`setActive(true)` and `_menuShow(false)` both zero yaw and pitch).
- gameplay/feel: no (identical maths; DEC-641 asks for exactly "as the old menu did")
- decisions: DEC-637, DEC-640, DEC-641 read: they rule the behaviour (fixed framing, drag, bed slide, parallax). No
  conflict; sharing the code is what keeps the two alike.
- evidence: compare `sed -n 550,576p src/stage.js` with `sed -n 11164,11178p src/main.js`, and
  `sed -n 229,254p src/stage.js` with `sed -n 11113,11126p src/main.js` (same selector string, same handlers).

### MAIN-04: `_updateJobPromise` runs every frame for a line that changes once a second
- kind: perf
- where: src/main.js:11475 (call); src/run-hud.js:147-172 (body, outside this slice)
- what: The frame loop calls `_updateJobPromise()` every frame. On a job it builds a fresh rows array and row
  object, a `mm:ss` string with two `padStart`s, a `rows.map(...).join('|')` key string, and does a
  `querySelector('.jp-text')` per row. The text is "S rank - 02:56" or a bundle count: it changes at most once a second.
  Replace with: move the call into the existing 10 Hz HUD block (main.js:11890), beside `_renderRunHud()`.
- saves: 0 lines. On a job: about 8 small allocations and 1-2 DOM queries per frame become per 100 ms. Unmeasured;
  small, but it is every frame of every timed job.
- risk: none to low. The seconds digit can land up to 100 ms late, as every other text readout does.
- gameplay/feel: no
- decisions: DEC-567 (the one-line "S rank - 02:56" readout) and BUG-245's note (rows built only on change): no
  conflict. The neighbouring comment at :11471-11473 keeps the rank *timer strip* per frame for its pulse; that is
  `_updateRankTimer`, not this.
- evidence: `sed -n 11470,11476p src/main.js`; `sed -n 147,172p src/run-hud.js`.

### MAIN-05: version.js fetches its own HTTP headers at runtime to learn the build date
- kind: stdlib/native
- where: src/version.js:1-53; src/debug.js:99-101; vite.config.js
- what: 53 lines that send a HEAD request (then a ranged GET fallback) for `import.meta.url` and parse
  `Last-Modified` / `ETag`, plus a hand-written UTC date formatter. The project has built with Vite since PERF-04, and
  Vite's `define` option replaces a named constant with a literal at build time. Replace with one line in
  vite.config.js, `define: { __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC') }`,
  and in debug.js `typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'` (the `typeof` guard keeps the pure-node gates
  working, where nothing defines it). A stale cached bundle still reads its own stale stamp, which is the signal the
  file's header asks for. The formatter alone is `date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC'`.
- saves: ~50 lines, one file, one network request per page load.
- risk: low. `npm run dev` would show "dev" (or the server's start time) instead of a file's save time; in dev the
  code is never stale anyway.
- gameplay/feel: no (debug panel only)
- decisions: `grep -l -e "version\.js" -e "QUAL-04" -e "build marker" .planning/decisions/*.md` → no record. No conflict.
- evidence: `cat src/version.js`; `grep -n "define" vite.config.js` (only `defineConfig`, no `define:` yet);
  `grep -rn "resolveBuild" src test tools` (one caller, debug.js).

### MAIN-06: Hour-scale state is recomputed on every 1/60 s physics step
- kind: perf
- where: src/main.js:11323 (`inventorySystem.tick`), :11371 (`tireCondCap(… + _carriedKg())`), :4371
- what: Two per-step calls walk the whole inventory. `inventorySystem.tick(clockH, held)` ages food whose fresh
  time is measured in game hours: per step it runs `_chill()`, allocates a `rotted` array and loops every entry
  (inventory.js:463-475). `_carriedKg()` runs `runInventory.entries.reduce(...)` (inventory.js:114) to feed
  `tireCondCap`, though the carried mass changes only when the inventory does, and the inventory already has an
  `_onMassChange` hook (inventory.js:546). Replace with: call `tick` from the 10 Hz block (it takes the absolute clock
  and computes its own delta, so the result is the same), and set `damageModel.tireCondCap` from the mass-change hook
  and from the freight load / unload sites instead of per step.
- saves: 0 lines. Two inventory walks and one array per physics step. A few µs per step at 20-30 entries. Unmeasured
  and small; listed because both fixes are one-line moves.
- risk: low for `tick` (delta-based). Low to medium for the cap: every place `_freight` is set or cleared must
  refresh it; a missed one leaves a stale cap.
- gameplay/feel: no
- decisions: DEC-338, DEC-339, DEC-449 (fresh clock rules; it holds in the tutorial): the `held` argument still
  passes through unchanged. No conflict.
- evidence: `sed -n 11323p src/main.js`; `sed -n 11371p src/main.js`; `sed -n 114,116p src/inventory.js`;
  `sed -n 463,475p src/inventory.js`.

### MAIN-07: Eight imported names in main.js are never used
- kind: delete
- where: src/main.js:105 (`FAMILY_COLOR`, `EMPTY_DIAMOND_COLOR`), :115 (`jalopyStart`), :131 (`RR_PARAMS`),
  :134 (`_familyDiamond`, `_expand`), :149 (`playStinger`, `playClack`)
- what: Each name appears only on its import line (`RR_PARAMS` also in two comments). Six are leftovers of QUAL-38
  step 2, which moved the card builders that used them into `job-card.js`. Drop the names from the import lists.
- saves: 0 lines, 8 names (import noise in a file with 144 import statements). The bundler already drops them.
- risk: none
- gameplay/feel: no
- decisions: none govern import lists.
- evidence: `for n in FAMILY_COLOR EMPTY_DIAMOND_COLOR jalopyStart RR_PARAMS _familyDiamond _expand playStinger playClack; do grep -nw -- "$n" src/main.js; done`
  → lines 105, 105, 115, 131 (+ comments 5332, 7708), 134, 134, 149, 149 only.

### MAIN-08: logger.js carries an unreachable fallback, a "future" stub and a constant column
- kind: delete
- where: src/logger.js:107-125 (`_downloadLog`), :76 and the `9999` row entry, the `ic.inputs` block in
  `openInitialCondition`
- what: (a) `_downloadLog` has a "legacy raw-log fallback" for when no capture context is registered; main.js:10944
  registers one unconditionally at load, before the `\` key listener at :11046, so the `else` branch cannot run.
  (b) `if (ic.inputs) console.warn('… not yet supported')` is a stub for a feature that was never built. (c) Column
  `rd_minr` is the constant 9999, "kept for field order", but every reader builds a name → index map from the file's
  own `fields` header (`test/lib-log.mjs:10`, `src/capture.js` `buildEventCapture`, `test/lib/physics-replay.mjs:57`)
  and nothing reads `rd_minr` by name. Delete all three.
- saves: ~15 lines
- risk: none for (a) and (b). Low for (c): the capture's column count changes; old captures carry their own header
  and still load.
- gameplay/feel: no
- decisions: `grep -l -e "logger\.js" -e "capture\.js" -e "rd_minr" -e "recorder" .planning/decisions/*.md` → no
  record. The BUG-12 comment goes only because the column it describes goes (CLAUDE.md: strip a tag when its code is
  gone).
- evidence: `grep -n "setCaptureContext" src/*.js`; `grep -rn "rd_minr" src test tools` (logger.js only);
  `grep -rn "fields\.map\|\.fields" test/lib-log.mjs test/lib/physics-replay.mjs`.

### MAIN-09: Two dev handles have no reader
- kind: delete
- where: src/main.js:3138 (`window.__legSlides`), :10531 (`window.__roadSigns`)
- what: Neither name appears anywhere in `test/` or `tools/`. `__legSlides` is read only by two scripts under
  `wip/_retired/`; `__roadSigns` only by old build output under `wip/play-build*/`. Delete both lines (the `_legSlides`
  and `_roadSigns` variables themselves are used and stay). The other 66 handles each have a reader in `test/` or
  `tools/` and stay.
- saves: 2 lines
- risk: none
- gameplay/feel: no
- decisions: DEC-044 governs `__setGameMode` only. No conflict.
- evidence: `grep -rn -e "__roadSigns" -e "__legSlides" src test tools index.html` → the two definition lines only;
  the full table came from `grep -oE "window\.__[A-Za-z0-9_]+" src/main.js | sort -u` with a per-name `grep -rl` over
  `test tools`.

### MAIN-10: Small per-frame leftovers in `loop()`
- kind: perf
- where: src/main.js:11129-11131, :11993-11994, :12144, :4602-4604, :7064-7075
- what: Five tiny ones, each a one-line fix. (a) `_menuShow(false, …)` runs every gameplay frame and calls
  `_dragEnd()` before its `if (!_show) return`, so `document.body.classList.remove('stage-dragging')` runs every
  frame; move the early return first. (b) `rockslides.update(frameTime, { x, y, z, vx, vz }, …)` builds an object every
  frame; reuse one scratch object. (c) `const tourBudget = () => …` creates a closure (a function object that captures
  local variables) every frame, used only when a tour is pending; make it a module-level function of `newTime`.
  (d) `_paintBossReadout()` does `getElementById('mission-hud')` every frame before checking whether a boss is live;
  test `_bossLive()` first. (e) `_parkLocked()` runs per physics step and builds two array literals for `.includes`
  whenever the truck is parked; compare the two states directly.
- saves: ~0 lines; 3 allocations and 2 DOM calls per frame. Well under 1 µs each. Unmeasured; listed for completeness.
- risk: none
- gameplay/feel: no
- decisions: none govern these lines.
- evidence: the line ranges above, read in full.

### MAIN-11: Small dedupes and one dead export
- kind: dedupe
- where: src/units.js:6; src/main.js:2616 and :8184; src/hud-menu.js:47; src/gamepad.js:209; src/save.js:28 and :59;
  src/debug.js (19 sites)
- what: (a) `MPS_TO_MPH` in units.js is exported and never imported; delete it. (b) main.js has two "write
  `innerHTML` only when it changed" helpers, `_hudHtml` (8 uses) and `_setHtml` (9 uses); keep `_hudHtml` (it also
  survives another writer touching the element) and point the 9 `_setHtml` calls at it. (c) hud-menu.js
  `const items = usable` and gamepad.js `const CARD_TAB_KEYS = CARD_MAP_KEYS` are second names for one thing; use the
  first name. (d) save.js `loadRun` repeats the retired-id `JSON.parse(raw.replace(RETIRED, …))` that `_parse` (:59)
  already wraps. (e) debug.js writes `if (typeof callbacks.x === 'function') callbacks.x(v)` 19 times and
  `callbacks.x?.(v)` (optional call: does nothing when `x` is missing) 15 times; use the short form throughout.
- saves: ~8 lines; mostly reading time.
- risk: none
- gameplay/feel: no
- decisions: none govern these.
- evidence: `grep -rnw "MPS_TO_MPH" src data test tools index.html` (units.js:6 only);
  `grep -c "_hudHtml(" src/main.js` → 8, `grep -c "_setHtml(" src/main.js` → 9;
  `grep -c "typeof callbacks\.[A-Za-z]* === 'function'" src/debug.js` → 19.

net: about −170 lines, −1 file, 0 dependencies. The value in this slice is the per-step and per-refresh work in
MAIN-01, MAIN-02, MAIN-04 and MAIN-06, not the line count.

---

## Conflicts (dropped for a standing decision)

- **Split main.js further** (the story-run code, about 4,500 lines; the `?prof` / `?hitch` dev-handle block). DEC-601:
  "Steps 1 to 7, then stop and look." Steps 1 to 7 are on main; the rest is not done on purpose.
- **Make `window.__setGameMode` a local function** (main.js calls it on itself at :9317, :9355, :9589, :9675, :10145).
  DEC-044: game modes fork through the `window.__setGameMode` seam; "extend it, never invent a second mode mechanism".
- **Load the dev tooling lazily or cut it from the player build** (`debug.js` 1,626 lines, `lab.js` 808,
  `logger.js` 310, `perf.js` 219, `capture.js` 205, `physics-debug.js` 197, plus the lab scene and barrel cube in
  main.js). DEC-563: "dev tooling can continue to ship but we can cut it before beta release".
- **Remove the `perfAdd` / `performance.now()` instrumentation from `loop()`** (about 25 clock reads a frame feeding
  buckets that are a no-op unless `?hitch` / `?prof`). It reads against CLAUDE.md's "no diagnostic plumbing in the
  frame loop", but the PERF-40 playtest bench (CLAUDE.md § Diagnostic tools) reads exactly these buckets, and DEC-601
  left the block where it is. Cost when off is tens of nanoseconds per read. Owner call; not proposed.
- **Run logger calls in the step loop** (`runLog.on && runLog.tick(...)`, main.js:11404). DEC-659 / FEAT-242: ON by
  default, ships in `src/`.

## Not worth it (looks bloated, earns its keep)

- `frame-cap.js` (19 lines, one export): split out so a node gate can feed it synthetic timestamps (DEC-185, BUG-169).
- `perf.js`: 13 exports, all used; one boolean test per call when off.
- `capture.js` `serializableParams` recursion: its header names three bugs it fixed. Four exports are used only
  inside the file (`CAPTURE_VERSION`, `PLACE_REGION_HALF`, `serializableParams`, `regionAround`); harmless.
- `save.js` `TRUCK_KEY` migration and `settings.js` `'small'` / `'big'` uiScale migration: about 8 lines guarding real
  saved data in testers' browsers (DEC-575, DEC-622).
- `save.js` `logBoard` (wrapping the board's mutators to log calls): replaces a hand-written save of board state; the
  BUG-152 / BUG-305 notes show it is load-bearing.
- `menu-nav.js` spatial navigation (`nearest`, `hasRow`): the browser has no native D-pad focus movement; needed for
  the pad.
- `physics-debug.js`: nothing per frame while disabled (`update` returns on its first line).
- `stage.js` as a whole (second physics world, second truck): still the boot and loading screen (main.js:12105).
  Only its camera / show duplication is a finding (MAIN-03).
- `debug.js` sliders: 343 bound keys, each read by code outside debug.js except `roadViz`, which is UI-only state by
  design (its own comment, D-05).
- The roughly 22 audio setters called every frame (main.js:11796-11877): each is a compare-and-assign.
- Three debounce timers in main.js (:850, :988, :1022): a shared helper would save about 6 lines.
- 282 `document.getElementById` calls in main.js with no `$` helper: characters, not lines; the hot ones are cached.
- debug.js reaching main.js through `window.__vs`, `__damage`, `__terrain`, `__physWireframes`, `__debris`: the
  handles exist for the test harnesses anyway; rewiring them as callbacks saves nothing.
- `_updatePoiNightLights` / `_updatePoiPresence` calling `offerBoard.slotStates()` per POI: 10 Hz over a handful of
  POIs.
- Prior audit U-3 (offer card `innerHTML` rebuilt at 10 Hz): fixed since by `_setHtml` (FEAT-342).
- Prior audit S-3 (`basePay`, `wordAction`, `deedLine` unused): already gone.
- `openInitialCondition` + `startTimedRecording` in logger.js: used by the `scenarios/m4-*.json` rainy-day physics
  scripts (CLAUDE.md § Diagnostic tools).
