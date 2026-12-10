# QUAL-40 audit — slice `game` (48 files, 21,776 lines)

**Shape.** This slice is already lean. Three mechanical sweeps came back empty: (1) every exported name was grepped across
`src data index.html vite.config.js` — only ONE export has no production reader (`facingFromHeading`); (2) every method,
top-level function and constant was counted — only one has a single production mention (`missionCount`); (3) all 209 keys of
the eight `*_PARAMS` tables (the tuning tables behind the debug sliders) are read somewhere. There is no dead subsystem, no
unused dependency and no one-implementation abstraction worth cutting. What is left is small: about 60–70 lines of real
duplication and three places that redo work on a timer or every frame. The three biggest wins: **GAME-01** (the route
polyline sampler is written five times across `mission.js` / `paper-route.js`), **GAME-02** (the run logger re-reads the
whole stored log from the browser database about once a minute just to print a debug string), **GAME-03** (the open map
re-slices every tunnel from the road network every frame, twice in a story region, where the camp casing next to it was
already cached under PERF-38). No finding changes what a player sees or the economy.

Method notes: read-only; no gates, Chrome or Vite run. Line numbers are main at `dd6f0865`. "Unmeasured" means derived by
reading, not profiled.

---

### GAME-01: one polyline sampler instead of five
- kind: dedupe
- where: src/mission.js:1305-1309, 1369-1374, 1393-1397, 1419-1423 · src/paper-route.js:794-800
- what: "Sample a centerline every 25 m between arc `s0` and `s1` and push `{x, z}` points" is written out as the same
  4-line loop four times in `mission.js` (the same-edge route, the routed hops, the start POI's partial stretch, the
  destination POI's partial stretch). `paper-route.js` has it a fifth time, already as a local helper (`pushPoly`).
  Replace all five with one exported function next to `polyCumOf` (mission.js:1438), e.g.
  `samplePoly(centerline, s0, s1, out, j0 = 0)` (`j0 = 1` is the destination case, which skips the shared first point).
  The "which end of this edge is nearer that node" test is likewise written twice (mission.js:1387-1388 and 1416-1417)
  and a third time in paper-route.js:815-818; one `nearerEndArc(ed, off, L, node)` covers the two in mission.js.
- saves: ~20 lines, and one place to change the 25 m step (today a literal `25` in five spots).
- risk: low. It is route geometry, so the output must be bit-identical; `test/par-oracle.mjs`, `test/gps-route.mjs`,
  `test/paper-route.mjs` and `test/offer-board.mjs` cover it. The destination loop starts at `j = 1`, the others at 0 —
  the one detail to keep.
- gameplay/feel: no
- decisions: grepped `mission.js`, `paper-route.js`, `route` in .planning/decisions (12 records name the files; none
  governs how the polyline is sampled). No conflict.
- evidence: identical-line scan over the slice: `const n = Math.max(2, Math.ceil(Math.abs(s1 - s0) / 25))` at
  mission.js:1369, 1394, 1420 and paper-route.js:794; `const p = ed.centerline.pointAt(s0 + (s1 - s0) * (j / n))` at
  mission.js:1307, 1396, 1422; `const pEnd = ed.centerline.pointAt(off + L), pStart = …` at mission.js:1387, 1416.

### GAME-02: the run logger re-reads the whole stored log after every flush
- kind: perf
- where: src/run-log.js:300 (`flush` chains `_refresh`), 325-329 (`_refresh`), 97-103 (`all`)
- what: `flush()` runs at least once a minute of driving (run-log.js:277), at every new game day, and on run end. Each
  flush then calls `_refresh()`, which calls `store.all()`: that reads EVERY stored part of EVERY kept series out of
  IndexedDB (the browser's built-in database) into memory, in two separate transactions (`getAllKeys` then `getAll`),
  and sorts them. The only use of the result is the string `"N parts, X MB"`, shown on one disabled line of the debug
  panel (src/debug.js:1175-1179). Since DEC-659 the log stays stored for the whole run, so the read grows with the run.
  Replace: keep two running numbers (`parts`, `bytes`) that `flush` adds to, and do the full recount only where the
  store really changes shape — at `bind`, after `saveNow`, after `_prune`.
- saves: ~0 lines; removes a full-log read per minute. Estimate, unmeasured: a route sample is one JSON line a second,
  roughly 300–400 bytes, so about 1–1.5 MB per hour of play; a 5-hour run copies ~5–7 MB of text from disk into memory
  once a minute, on the main thread's promise queue, to update a label nobody is looking at. Up to three series are kept
  (run-log.js:334), so the ceiling is higher.
- risk: low. The logger's behaviour and file format do not change; only the debug label's bookkeeping does.
  `test/cdp-smoke.mjs` drives the logger through `window.__runLog`.
- gameplay/feel: no (possibly one fewer hitch a minute late in a long run; unmeasured)
- decisions: DEC-358, DEC-392, DEC-481, DEC-484, DEC-563, DEC-659 read. They fix that the logger ships, is on by
  default, stores in IndexedDB and downloads one file at the end. None covers the debug label. No conflict.
- evidence: `grep -rn "runLog\.stored\|\.stored\b" src` → only run-log.js:328 (write) and debug.js:1175/1179 (read).

### GAME-03: the open map rebuilds its tunnel and exit-road geometry every frame
- kind: perf
- where: src/map2d.js:2620-2658 (`_drawTunnels`), 2678-2702 (`_drawFog`), 2588-2605 (`_surfaceSlices`), called from
  `render()` 1685 and 1687
- what: every frame the map is open, `_drawTunnels` walks the whole road network and, for each bore, calls `_arcSlice`
  (which builds a new array of points) and re-projects it point by point. In a story region `_drawFog` then does it
  again for the exit road (`_drawTunnels(ctx, e => e.mapOpen)`, line 2701) and also calls `_surfaceSlices` per exit
  edge, which copies and sorts the tunnel spans each time (line 2597). None of this geometry changes between frames; only
  the pan/zoom transform does. The layer right beside it already solved the same problem: `_drawCampZones`
  (2826-2847) builds ONE world-space `Path2D` (a stored outline the canvas can re-stroke), memoised on the zones array,
  and strokes it through the view transform. Its comment records the measured gain: "~3 ms a frame with the map open"
  (PERF-38). Do the same for the bores and the exit road, keyed on the network (`road._networkRev` exists,
  src/road.js:1748). The portal bars are a fixed pixel length, so they stay per-frame, but they need only the two
  endpoint lookups, not the slices.
- saves: ~0 lines net; removes per-frame array allocation and re-projection. Unmeasured. Smaller than PERF-38's 3 ms
  (a region has far fewer bore points than camp-zone road points), likely well under 1 ms — worth doing only when the
  perf lane is next in this file (PERF-46, map pan jitter, is routed there).
- risk: low. Same pattern as the PERF-38 memo; line widths divide by zoom exactly as lines 2844-2845 do.
- gameplay/feel: no
- decisions: grepped `map2d` (11 records) — they govern what the map shows (fog DEC-507, barrier bars DEC-509), not how
  a layer is cached. No conflict.
- evidence: read of the lines above; `render()` (1633-1705) calls both layers unconditionally each frame, and
  src/main.js:12056 calls `map2d.render()` every frame while the map is open.

### GAME-04: small in-file copy-paste (three spots)
- kind: simplify
- where: src/damage-hud.js:194-200 vs 210-216 · src/scenario-view.js:112-115,120 vs 145-148,151 ·
  src/offer-board.js:1149-1151 vs 1210-1212
- what: (a) the debug damage readout builds the same four-span row twice; the two copies differ only in the last cell
  ("FLAT" or the rate), so compute that cell first and push one row. (b) The scenario result card and the paper-scenario
  result card each build the same top-five leaderboard table; one `boardRows(key, yourRank)` serves both. (c) The offer
  card and the requisition line each build the same `{ level, text: "Overload: …" | "Warning: …" }` object from a load
  verdict; one `verdictLine(verdict)` serves both.
- saves: ~14 lines
- risk: none for (a) (debug panel only); low for (b) and (c) (pure string builders; `test/offer-board.mjs` covers c).
- gameplay/feel: no (identical markup)
- decisions: DEC-644 (one scenario board, times tagged by gearbox) read for (b): unchanged. No conflict.
- evidence: identical-line scan: damage-hud.js:196/212, 197/213, 198/214; scenario-view.js:114/147, 120/151;
  offer-board.js:1150/1211.

### GAME-05: two HTML escapers; one is rebuilt four times a second
- kind: dedupe
- where: src/job-card.js:18 (`_esc`) · src/map2d.js:1097 (`esc`, defined inside `_refreshList`)
- what: two functions that make text safe to put into `innerHTML` (the property that sets an element's content from an
  HTML string). `_esc` replaces `&` and `<`; the map's `esc` replaces `& < > "` and is re-created on every list refresh
  (every 250 ms while the map list is up). Keep the stricter one (it is also used inside a `data-key="…"` attribute,
  where the quote matters), export it from `job-card.js`, and import it in `map2d.js`.
- saves: 1 line; one escaper to trust instead of two.
- risk: none (the stricter one is a superset; `&#38;` and `&amp;` render the same).
- gameplay/feel: no
- decisions: none govern it (grep `esc`, `innerHTML` in .planning/decisions: no hits on the helper).
- evidence: `grep -rn "replace(/&/g\|replace(/\[&<" src` → exactly these two.

### GAME-06: three names that exist only for a test
- kind: delete
- where: src/mission.js:146-147 (`facingFromHeading`) · src/economy.js:612 (`missionCount()`) ·
  src/leaderboard.js:62,65 (the `size` option)
- what: `facingFromHeading` is imported only by `test/par-oracle.mjs` (lines 214, 221); move the one-liner into that
  test. `missionCount()` is called only by `test/economy.mjs:340`, in an assertion that already reads `runEconomy`
  directly on the same line — read `runEconomy.missions` there. `Leaderboard`'s `size` is passed only by
  `test/scenario-route.mjs:98`; the game always uses 10.
- saves: ~5 lines
- risk: none (three test edits)
- gameplay/feel: no
- decisions: DEC-561 keeps test-only instruments in the ROAD build (`src/road.js`, `corridor-router.js`); it does not
  name these files. No conflict, but the same owner preference may apply — cheap to skip.
- evidence: `grep -rnw facingFromHeading src data test tools index.html vite.config.js` → mission.js:147 +
  test/par-oracle.mjs only. `grep -rnw missionCount src data test tools index.html` → economy.js:612 +
  test/economy.mjs:340 only. `grep -rn "new Leaderboard" src test` → main.js:2029 passes `store` and `gearbox` only.

### GAME-07: `regionMult` — a six-region pay table wired to a constant 1
- kind: delete (owner's call)
- where: src/economy.js:176-190 (table + comment), 223 (`regionTier`), 440-442, 484 · src/main.js:4328-4331
- what: `ECONOMY_PARAMS.regionMult` is the per-region pay multiplier, 1.0 → 12.0 over six regions. The economy reads the
  region index through `getRegion`, which main.js pins to `() => 1`, so the multiplier is always ×1.0. The file says so
  itself ("NOT YET FED A REAL INDEX … this table is inert until SM-4 lands"), and `test/economy.mjs:255-256` says the
  table must be re-cut when regions arrive ("Regions are post-alpha … re-cut regionMult there"). So the code is both
  inert and known to need new numbers. Deleting the table, `regionTier`, the `getRegion` adapter and their test block
  leaves pay unchanged today; SM-4 would add them back with the re-cut values.
- saves: ~30 lines in src plus ~25 in test/economy.mjs
- risk: medium — not technical: the numbers are the owner's stated targets (a day-20 region-6 job ≈ $1000) and the
  comment is where that derivation lives. Git keeps it, but it leaves the file the owner reads.
- gameplay/feel: no today (×1.0 either way)
- decisions: `grep -l -i -e regionMult -e "region multiplier" -e "payout step" .planning/decisions/*.md` → none.
  DEC-053 (regions are a north–south ladder) confirms regions are planned, not built. No conflict; no record asks for the
  table to exist early either.
- evidence: `grep -rn regionMult src data test tools` → economy.js:183,190,223 and test/economy.mjs only;
  main.js:4331 `getRegion: () => 1`.

### GAME-08: the shop screen asks the browser "what is under the pointer" every frame
- kind: perf
- where: src/service-screen.js:337
- what: while the Shop tab is open and the mouse is in use, `update()` runs
  `[...this.card.querySelectorAll(':hover')].at(-1)` every frame: a search of the whole card for every hovered element,
  copied into an array, to keep the last one. A single `mouseover` listener on the card (an event the browser fires only
  when the pointer enters a new element) that stores `e.target` gives the same answer with no per-frame work.
- saves: ~0 lines; one DOM query per frame while a shop is open. Unmeasured and small: the truck is parked and the
  screen covers the world, so this is not a frame-rate risk. Lowest priority here.
- risk: low — the pad path (`.nav-focus`) stays as it is; the hunger preview (FEAT-362) must still clear on
  `mouseleave`.
- gameplay/feel: no
- decisions: DEC-438 (eat-hover preview rule) read: the preview's behaviour is unchanged. No conflict.
- evidence: read of service-screen.js:333-345; `update()` is the per-frame entry point (returns early when closed).

---

## Conflicts (dropped for a standing decision)

- **Delete `src/damage-hud.js` (260 lines) and its per-frame `damageHUD.update()` call (main.js:11236).** It is a
  development readout behind the debug panel, and its peak-hold loop runs every frame even while hidden
  (damage-hud.js:136-148; the main.js comment "returns on the first line while hidden" is not accurate). That reads as a
  DEC-112 violation ("no diagnostic plumbing in the running game"), but **DEC-563** (owner, 2026-11-30) rules that dev
  tooling "can continue to ship but we can cut it before beta release", and DEC-561 makes the same exception for
  instruments the owner uses. Dropped; it belongs on the beta-cut list. (Cost while hidden: 4 compares a frame —
  nothing.)
- **Anything that would make the run logger lighter by turning it off or sampling less.** DEC-481 / DEC-659 / DEC-484:
  on by default, records free roam, kept with the save. GAME-02 touches only the debug label's bookkeeping.

## Not worth it (looked bloated, earns its keep)

- The ~60 exports that only tests import (e.g. `kneeResponse`, `wordAction`, `crossedLine`, `rollSlot`, `JALOPY_*`):
  each is USED inside its own file; `export` costs nothing and is what lets the pure-node gates test them.
- `leaderboard.js` store hook (`localStore` / `memoryStore`): two real implementations, the second is what the gates run on.
- `ui-colors.js` (24 lines), `day-params.js`, `requisition.js` (34 lines): small on purpose (INFRA-19) — they exist so
  `npm test` selects fewer gates for a colour or number edit, and so `poi.js` does not import the whole offer board.
- `difficulty.js` dotted-key `read` / `write` helpers: 3 lines serving 4 nested keys; flattening the keys costs more.
- `tut-gate.js` 100 ms `setInterval` repaint: already marked `ponytail:` with its ceiling.
- One-line math helpers defined locally (`clamp01` hit-feedback.js:20, `clamp` par.js:263, `lerp` fuel.js:106, the
  cents rounders economy.js:415 / service.js:39 / damage.js:816): sharing them means new cross-module imports between
  modules that are otherwise independent (and `tire.js`-style purity rules); 1 line each.
- `map2d.js` `boxBlur` (370-400): works on number arrays (cover counts), not canvas pixels, so the canvas `filter`
  property is not a replacement.
- `map2d.js` redrawing all overlay layers each frame while open: the truck marker, hover card and list move, and the
  heavy background is already cached and sliced (PERF-46). Only the tunnel layer (GAME-03) redoes fixed geometry.
- `run-log.js` in-memory store fallback (74-80): it is what keeps the logger from throwing in node gates and in
  blocked-storage browsers.
- `damage.js` five `kneeResponse` accessors (1036-1080): one line each, each read by a different physics consumer.
- `btn()` in service-screen.js:197 and inventory-screen.js:99: 2 lines each, different CSS class families (UI-STYLE).
- `mission.js` start-seat block at 1013-1016 vs 1276-1283: 3 lines, different local names; not worth a helper.
- The eight `*_PARAMS` tables: 209 keys checked, none unread.

net: about −70 lines in src (−95 with GAME-07's test block), 0 deps. Three perf items, all unmeasured, all small.
