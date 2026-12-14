---
id: PERF-58
type: perf
status: open
severity: major
opened: 2026-12-13
source: owner, 2026-12-13 (card bug326-menu-pick-3) — "We should also cache this world since it takes quite some time to load. Please stare at the cream backdrop for a while."
relates: BUG-326, DEC-711, DEC-638, DEC-637, DEC-057
---

# PERF-58: cache the menu world so the title scene shows at once

## Next steps
- Run the probe (a Chrome job): `tools/chrome-slot.sh node test/menu-load-probe.mjs --n=5 --story --out=<wip>/perf-58/menu-load.json`
  (fresh profile per run = cold cache; stage split from the existing ?prof=1 perfMarks + per-frame screen-state stamps).
- From its table, pick the cheapest form DEC-638 allows: a stored network/terrain for the pinned seed, or baked title meshes.
- The cut to cream on a game start: `_startStory` → `_enterStageLoad` (src/main.js) → `_hideMainMenu` sets `_menuOpen = false`,
  so `_menuWorldShown()` is false and loop() draws the stage instead of the world; the reseed then disposes the shared scene's
  props and chunks (applyWorldSeed / _rebuildFullNow), so holding the menu world needs a frozen frame or a scene that survives.

## Summary
The menu world is a pinned seed nobody plays (DEC-637), so it may be stored rather than built (DEC-638). Today the player
looks at the cream backdrop while it builds.

## Tracker
- [ ] cold menu load measured and split by stage
- [ ] the cache built, with its download size stated
- [ ] starting a game keeps the menu world on screen as the backdrop while the new world loads, instead of cutting to the
  cream background (owner inbox 2026-12-13: "When you start a game from the main menu, it reverts back to the cream background
  while loading instead of holding the menu world as the back road")
- [ ] menu shows within the target (to set from the measurement) on a cold load; played worlds still generated cold (DEC-057)

## Decisions
- DEC-711, DEC-638 (the menu world may be baked), DEC-637, DEC-057 (played worlds stay cold)

## Links
- BUG-326 (the menu place)

## Log
- 2026-12-13: minted from the owner's card.
- 2026-12-13: owner inbox: hold the menu world on screen while a started game loads (tracker row added).
- 2026-12-13: step 1 (lane p58): test/menu-load-probe.mjs + two perfMarks round the menu seat's band build (main.js). Not yet run (lanes run no Chrome).
- 2026-12-13: probe (5 cold runs, built app, wip/perf-58/menu-load.json): the menu shows at 4.24 s median (p90 4.48): cream at 0.65 s, then the network band build 2.20 s and the terrain ring 1.35 s. Story start: the menu world leaves the screen at 0.01 s after the click; cream until 16.9 s (run HUD 15.1 s). So the long stare is the story build (cold by DEC-057); holding the menu world on screen through it is the bigger win, the menu cache saves at most about 3.5 s.
