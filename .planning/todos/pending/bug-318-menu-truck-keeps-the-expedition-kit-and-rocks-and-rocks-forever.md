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
Queued in the main.js lane. Headless first: the menu world after a won run, the truck's pitch and x over 60 s.

## Summary
After beating the game, the menu truck (FEAT-365's menu world) still carries the run's bed cargo: the expedition kit plus rocks.
The owner likes the kit as an easter egg, at least on the screen after the win. But the rocks collide oddly with the bed, the
truck sits very heavy, and it rolls forward and back forever.

## Tracker
- [ ] Rocks never ride into the menu world (owner: "We don't need the rocks")
- [ ] The kit stays in the bed on the post-win menu (owner: keep it "at least for the screen after you beat the game")
- [ ] The rocking explained: bed-cargo bodies vs the menu truck (parking brake / sleeping / mass), and fixed; the truck holds
      still over 60 s with the kit aboard
- [ ] Smoke step: menu after a win, truck still

## Files
`src/main.js` · `src/stage.js` · `src/bed-cargo.js`

## Log
- 2026-12-09: minted from the tracker inbox (20261209085234-ffzw).
