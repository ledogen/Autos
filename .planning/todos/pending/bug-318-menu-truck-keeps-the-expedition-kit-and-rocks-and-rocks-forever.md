---
id: BUG-318
type: bug
status: open
severity: minor
opened: 2026-12-09
source: owner, 2026-12-09 inbox — "I beat the game and returned to the main menu and now the main menu truck has expedition supplies in the trunk which is honestly pretty sick. I do actually like that as an easter egg but the rocks are colliding strangely with the truck bed and it seems insanely heavily weighed down and is slowly rolling forward and then backward and then forward and then backward forever. Just a lot of bugginess there. We don't need the rocks if you got the expedition kit already but I would like to keep the kit in the truck at least for the screen after you beat the game. Even if there were rocks interacting with the expedition supplies in the bed it seems like it's producing a weird glitchy physics effect so look into that."
relates: FEAT-365, DEC-637, FEAT-326, src/main.js, src/stage.js
---
lane: unplaced

# BUG-318: After a win, the menu truck keeps the expedition kit and rocks, and rocks back and forth forever

## Next steps
Fixed on `land/bug-318-menu-truck-after-win`; the orchestrator runs the smoke step `menuWin`
(`SMOKE_STEPS=menuWin node test/cdp-smoke.mjs`), then lands it.

## Summary
After beating the game, the menu truck (FEAT-365's menu world) still carries the run's bed cargo: the expedition kit plus rocks.
The owner likes the kit as an easter egg, at least on the screen after the win. But the rocks collide oddly with the bed, the
truck sits very heavy, and it rolls forward and back forever.

## Tracker
- [x] Rocks never ride into the menu world (owner: "We don't need the rocks"): the menu show drops none onto a strapped load
- [x] The kit stays in the bed on the post-win menu (owner: keep it "at least for the screen after you beat the game"); it
      leaves when the menu does, so no game starts with it (before, it rode into every later game: nothing cleared it)
- [x] The rocking explained and fixed: the show's 20 rocks (1 t) landed on the kit's bounding box, and a pile resting on a body
      welded to the parked truck never settles. Headless (test/menu-truck-still.mjs, 30–60 s): kit + rocks crept 3.5–6.6 mm and
      0.13–0.26° pitch, |v| up to 6.8 mm/s; kit alone and rocks alone 0.0 mm, 0.000°
- [ ] Smoke step `menuWin`: menu after a win, kit aboard, no rocks, truck moves < 2 mm in 10 s, kit gone at the next start (written, not yet run)

## Files
`src/main.js` · `src/stage.js` · `src/bed-cargo.js`

## Log
- 2026-12-09: minted from the tracker inbox (20261209085234-ffzw).
- 2026-12-09: b909c25b fix (main.js `_menuShow` skips bed rocks when `_freight`; `_hideMainMenu` drops the boss load) + gate
  `menu-truck-still`; fdbb82a0 smoke step `menuWin` + dev handle `__bossLoad`. Unverified: the smoke (Chrome). Open: why a pile on a
  welded load creeps at all (the boss run can still put slide rocks on the kit) is not investigated.
- 2026-12-09: REVERTED from main (f258e4bd..9fcc24ad). In the real browser (smoke step menuWin on main, seed 3536081374) the menu truck MOVED 10.3 m in 10 s with the kit aboard and no rocks, where the headless sim measured mm. So the rocks on the kit were not the owner's rocking; the cause is still open. First read whether the menu show drives or reseats the truck on purpose (then the step's measure is wrong), else find the roll. Also carry the TDZ fix: `let _freight` must be declared above main.js's first top-level await (the physics engine), because the menu's buttons can call _hideMainMenu during the load (smoke step menuRace hit 'Cannot access _freight before initialization'). Patch: wip/bug318-tdz.diff in main's wip/. Failure snapshot: wip/smoke/fail-menuWin-2026-12-09T10-44-15-192Z/.
