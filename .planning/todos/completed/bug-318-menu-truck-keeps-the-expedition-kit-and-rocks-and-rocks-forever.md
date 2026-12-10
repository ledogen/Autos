---
id: BUG-318
type: bug
status: closed
severity: minor
opened: 2026-12-09
source: owner, 2026-12-09 inbox — "I beat the game and returned to the main menu and now the main menu truck has expedition supplies in the trunk which is honestly pretty sick. I do actually like that as an easter egg but the rocks are colliding strangely with the truck bed and it seems insanely heavily weighed down and is slowly rolling forward and then backward and then forward and then backward forever. Just a lot of bugginess there. We don't need the rocks if you got the expedition kit already but I would like to keep the kit in the truck at least for the screen after you beat the game. Even if there were rocks interacting with the expedition supplies in the bed it seems like it's producing a weird glitchy physics effect so look into that."
relates: FEAT-365, DEC-637, FEAT-326, src/main.js, src/stage.js
---
lane: unplaced

# BUG-318: After a win, the menu truck keeps the expedition kit and rocks, and rocks back and forth forever

## Next steps
Take 2 on `land/bug-318-take2` (991b106c). BROWSER JOB: `SMOKE_STEPS=menuWin node test/cdp-smoke.mjs` from the worktree; green → land.

## Summary
After beating the game, the menu truck (FEAT-365's menu world) still carries the run's bed cargo: the expedition kit plus rocks.
The owner likes the kit as an easter egg, at least on the screen after the win. But the rocks collide oddly with the bed, the
truck sits very heavy, and it rolls forward and back forever.

## Tracker
- [x] Rocks never ride into the menu world (owner: "We don't need the rocks"): the menu show drops none onto a strapped load
- [x] The kit stays in the bed on the post-win menu; it leaves when the menu does, so no game starts with it
- [x] The rolling explained (take 2): back from a story run, story.exit()'s seat (no override, resolveSpawn on the menu seed)
      was still routing when the menu rebuild set the menu override; `_menuWorld` read that override at the seat's END, so
      the show started at the seed's spawn, ~1 km off. The menu seat then moved the truck out from under the fixed camera and
      handed it back fresh: engine running, handbrake off (the held show never runs updateVehicle) → it crept, 10.3 m in 10 s
      in the smoke, the camera left on empty ground (the blank fail screenshot). Fix: the flag comes from the override the
      seat STARTED with. (Take 1's rocks-on-kit creep was real but mm: not this.)
- [ ] Smoke step `menuWin`: the truck stands where the show began (< 0.25 m) and within 30 m of the menu place, still
      (< 2 mm) from 10 to 20 s, no rocks, kit gone at the next start (written, not yet run)

## Files
`src/main.js` · `src/stage.js` · `src/bed-cargo.js`

## Log
- 2026-12-09: minted from the tracker inbox (20261209085234-ffzw).
- 2026-12-09: b909c25b fix (main.js `_menuShow` skips bed rocks when `_freight`; `_hideMainMenu` drops the boss load) + gate
  `menu-truck-still`; fdbb82a0 smoke step `menuWin` + dev handle `__bossLoad`. Unverified: the smoke (Chrome). Open: why a pile on a
  welded load creeps at all (the boss run can still put slide rocks on the kit) is not investigated.
- 2026-12-09: REVERTED from main (f258e4bd..9fcc24ad). In the real browser (smoke step menuWin on main, seed 3536081374) the menu truck MOVED 10.3 m in 10 s with the kit aboard and no rocks, where the headless sim measured mm. So the rocks on the kit were not the owner's rocking; the cause is still open. First read whether the menu show drives or reseats the truck on purpose (then the step's measure is wrong), else find the roll. Also carry the TDZ fix: `let _freight` must be declared above main.js's first top-level await (the physics engine), because the menu's buttons can call _hideMainMenu during the load (smoke step menuRace hit 'Cannot access _freight before initialization'). Patch: wip/bug318-tdz.diff in main's wip/. Failure snapshot: wip/smoke/fail-menuWin-2026-12-09T10-44-15-192Z/.
- 2026-12-09: take 2, 991b106c on land/bug-318-take2: root is a seat race (Tracker), not the rocks. Carries take 1's rock skip,
  kit removal, __bossLoad and the TDZ fix. Unverified: the smoke (Chrome).
- 2026-12-09: LANDED on main (8002 rebuilt at eb0752f4). Main-check: gates green, pad-e2e ALL OK, smoke all steps but skipMenus after menuWin (BUG-319, separate).
