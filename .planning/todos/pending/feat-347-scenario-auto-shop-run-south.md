---
id: FEAT-347
type: feature
status: open
severity: minor
opened: 2026-12-01
source: owner, chat, 2026-12-01, with capture autos-capture-1796118172100.json
relates: FEAT-62, data/scenarios.js, src/scenario.js, test/scenario-route.mjs
---
lane: unplaced

# FEAT-347: Scenario: from the auto shop south to the owner's capture mark

## Next steps
Owner answered 2026-12-02 (DEC-599): extend the route to start at the farm, end at the tackle shop, driven clockwise as in the proposal. Find the farm and the tackle shop on seed 3536081374 headless, re-extract the route, redo the gates, then land `land/feat-347-scenario`. Name and blurb to follow the new route.
Built on `land/feat-347-scenario` (worktree `CarGame-feat347`): entry `auto-shop-run` in `data/scenarios.js`, gate green.
Waiting on the owner: confirm id / name / blurb / gate count from the map picture (`wip/feat-347/route.png` in main's
checkout), then a drive. Re-extract with `node wip/feat-347/route.mjs <S,S,…>` (prints poses at those route metres).

## Summary
The owner drove a road he liked on a random seed and captured the place. He wants it as a scenario (main menu →
scenarios): start at the auto shop to the north, drive south, end at the capture.

## Description
- Seed: `3536081374` (story mode at capture).
- Capture mark (the finish): x 457.63, z 50.77. Truck there at 4 m/s on the road.
- Start: the auto shop POI "just to the north" of the mark, truck headed south. Find it from the world's POIs
  (smaller z is north only if the map says so: confirm the axis from the map code, do not assume).
- Capture copy: `wip/captures/autos-capture-1796118172100.json` (git-invisible); original in the owner's Downloads.

## Tracker
- [x] Auto shop found and named; route start → mark extracted headless, length and drop reported
- [x] `data/scenarios.js` entry (id never renamed after it ships) — proposed `auto-shop-run`, owner to confirm
- [x] `test/scenario-route.mjs` green with the new poses (it already iterates every scenario; no test change)
- [ ] Owner drive

## Decisions
- Owner 2026-12-01: "build a scenarios mission that goes from the auto shop to this capture. Should be headed south
  from the auto shop just to the north."
- 2026-12-02, owner (card feat347-scenario-pick, DEC-599): "Close let's extend it a bit started at the farm ended at the tackles shop and drive it clockwise as you did".

## Open questions
- Which farm and which tackle shop on seed 3536081374 (name them to the owner once found); the new name, blurb and gate count follow the route.

## Links
- FEAT-62 (the scenario frame).

## Files
- data/scenarios.js, test/scenario-route.mjs

## Log
- 2026-12-01: minted by the orchestrator from the owner's chat request. Build waits for the quiet hold to lift.
- 2026-12-02: owner asked for the route to be extended (DEC-599). Not built.
- 2026-12-01 (f347): north = −Z (src/sky.js, map2d). Story region centre (−21.6, 64.2); two auto shops, only one north of
  the mark: (78.5, −639.1), 690 m north, 787 m straight-line. Free roam (where a trial runs) has no POIs, so the start is
  the road at the shop's frontage. Route 916 m, one edge + a T junction at 325 m; y 193.6 → 119.5, 80 m drop / 6 m climb,
  mean −8.1 %, max −19.9 % (10 m) at 239 m, tightest R 16 m at 898 m. 5 gates. scenario-route + paper-scenario green.
- 2026-12-02: owner (route card, note box): "extend it a bit started at the farm ended at the tackles shop and drive it clockwise". Extended on `land/answers-1202` (the two 347 commits cherry-picked): west farm (-180.5, -252.7) -> auto shop -> capture mark -> tackle shop (224.1, 130.9); 916 m -> 1722 m (544 farm to shop + 916 + 262 to the tackle shop), 8 gates, entry renamed `farm-to-tackle-run` (not shipped, so the rename is free). Seed 3536081374 has TWO farms (the other, (1065.7, -582.5), is east of the shop and runs counter-clockwise), ONE tackle shop; clockwise on the map picked the west farm. Verified by `test/scenario-route.mjs` (every pose on the road, centred, aligned); no U-turn along the route (heading never jumps). Owner to confirm the farm, name, blurb.
