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
- Browser check of step 2 (the held menu frame): `tools/chrome-slot.sh node test/menu-load-probe.mjs --n=3 --story --out=~/CodeShit/CarGame/wip/perf-58/menu-load-held.json`
  (expect "cream showed after the click in 0/3 runs") and `node test/cdp-smoke.mjs`.
- Step 3 browser measure (the baked network): `tools/chrome-slot.sh node test/menu-load-probe.mjs --n=5 --out=~/CodeShit/CarGame/wip/perf-58/menu-load-bake.json`
  vs wip/perf-58/menu-load.json; expect the mark `reseat: menu bake adopted` (not `override band build`) and the menu ~2 s sooner.
- If the terrain ring (1.35 s) still matters after that, it is the next bake candidate (chunk heights; bigger file).

## Summary
The menu world is a pinned seed nobody plays (DEC-637), so it may be stored rather than built (DEC-638). Today the player
looks at the cream backdrop while it builds.

## Tracker
- [ ] cold menu load measured and split by stage
- [x] the cache built, with its download size stated (road network only: data/menu-network.json 111 KB, 68 KB gzipped; browser measure owed)
- [ ] starting a game keeps the menu world on screen (built 2026-12-14, held frame; browser check owed) as the backdrop while the new world loads, instead of cutting to the
  cream background (owner inbox 2026-12-13: "When you start a game from the main menu, it reverts back to the cream background
  while loading instead of holding the menu world as the back road")
- [ ] menu shows within the target (to set from the measurement) on a cold load; played worlds still generated cold (DEC-057)

## Decisions
- Step 2 is a held FRAME, not a live menu world: every world system is a module singleton in one scene and the reseed
  disposes it in place, so two worlds cannot coexist without duplicating them all. The frame is a canvas-sized 2D bitmap
  (about 8 MB at 1920x1080, 21 MB at 2880x1800), freed at the hand-over. Loads with no menu world on screen keep the stage.
- Step 3 bakes the menu seat's ROAD NETWORK (the 2.2 s band build), not a still image: an image depends on the window's size,
  lens shift and quality, and needs Chrome to make and check. The bake is the network Worker's reply for that exact request,
  adopted through RoadNetworkClient.adopt; its key is the seat, the radius and the values of the 36 params the build reads, so
  any mismatch (another row, a world preset after a game, a quality radius) builds cold. test/menu-bake.mjs (gate) fails when a
  fresh build differs from the file; `node test/menu-bake.mjs --write` regenerates it.
- 2026-12-21 (DEC-810, agent's call on the owner's "no void, no drop"): the menu world's show no longer raises the truck
  SHOW.dropH; the truck is settled behind the stage instead, and the menu world shows only once its scene is built
  (_menuSceneBuilt in main.js). The terrain-ring bake (step 4) is not needed: the reveal is bound by the shader prewarm
  (worldInit), and the ring is already full ~0.1 s before it.
- DEC-711, DEC-638 (the menu world may be baked), DEC-637, DEC-057 (played worlds stay cold)

## Links
- BUG-326 (the menu place)

## Log
- 2026-12-13: minted from the owner's card.
- 2026-12-13: owner inbox: hold the menu world on screen while a started game loads (tracker row added).
- 2026-12-13: step 1 (lane p58): test/menu-load-probe.mjs + two perfMarks round the menu seat's band build (main.js). Not yet run (lanes run no Chrome).
- 2026-12-13: probe (5 cold runs, built app, wip/perf-58/menu-load.json): the menu shows at 4.24 s median (p90 4.48): cream at 0.65 s, then the network band build 2.20 s and the terrain ring 1.35 s. Story start: the menu world leaves the screen at 0.01 s after the click; cream until 16.9 s (run HUD 15.1 s). So the long stare is the story build (cold by DEC-057); holding the menu world on screen through it is the bigger win, the menu cache saves at most about 3.5 s.
- 2026-12-14: step 2 (lane p58b): a load entered from the menu world holds its last frame (`_holdMenuFrame` in main.js,
  `#menu-held` in index.html) until `_exitStageLoad`/`_showMainMenu`; the loop draws nothing meanwhile. Probe counts `held`
  as not cream. Pure-node gates below; browser check owed.
- 2026-12-17 orchestrator: step 2 browser check (wip/perf-58/menu-load-held.json, 3 runs): cream after the start click in 0/3 runs, the held frame stays up until the run HUD (13.1 s median to the HUD, held frame off at 14.7 s). Step 3 (the bake) dispatched to lane p58c on land/perf-58-bake.
- 2026-12-17: step 3 (lane p58c): data/menu-network.json (111 KB, 10 runs) + src/menu-bake.js, adopted in main.js's menu seat;
  gate test/menu-bake.mjs (fresh-build equality + exact decode). Browser measure owed (Next steps).
- 2026-12-17 orchestrator: step 3 measured on main (wip/perf-58/menu-load-bake.json, 5 cold runs, built app): menu shown 2.60 s median (was 4.24 s; range 2.56–2.67). 'reseat: menu bake adopted' at 0.69 s, first frame 0.86 s.
- 2026-12-21 (lane, owner: "It's jank the way it loads into the void and then drops the truck again in a scene. It needs to
  load straight into nature"): the menu world shows only when the terrain ring is settled, the far ring is up, the road
  tiles and prop scatter have drained, and the truck has been stepped to rest behind the stage (_menuSettle, after the
  frame's render, 109 steps ≈ 1.8 s of sim; the show's lens, clock and shot are set in that frame too). Cause of the void: the
  first world frame was drawn before the show placed the camera (a view from under the ground). Cause of the drop: the
  show's 0.46 m raise, plus the seat standing the truck on the road top over a shoulder ~0.18 m lower. Same gate on every
  menu seat (a return from a run reseats, which clears the latch). test/menu-load-probe.mjs --frames=DIR saves the reveal's
  frames and the truck's motion. Built app, 3 cold runs each, machine at load ~14-25: before shown 3.56 s median (first frame
  the void, truck dropping at up to 3.1 m/s); after (merged with main e8984ae5) 3.31 s median (2.76-3.33; an earlier
  run had one 35.5 s outlier, the shader prewarm under load), first frame the finished scene, truck still (0.001 m/s for the first second; the bed rocks later move it 2 cm, by design).
  Frames: wip/menu-load/{before,after}/. Gates 19/19 green, cdp-smoke PASS (50 steps) on the merged tree.
