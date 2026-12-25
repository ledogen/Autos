---
id: BUG-357
type: bug
status: open
severity: minor
opened: 2026-12-25
source: owner, 2026-12-25 — "you can see through the seam of the inner sidewall and tire tread during the loading seam. There's just a very faint light colored strip where they meet, where light is leaking through the two surfaces."
relates: FEAT-330, FEAT-41, src/vehicle-model.js
---
lane: TS

# BUG-357: Light leaks through the tire where the inner sidewall meets the tread

## Next steps
The orchestrator lands the branch. The owner sees it in his next play copy.

## Summary
A thin light line showed on every tire where the inner sidewall (the side facing the truck) meets the tread. The two were
separate surfaces 1 mm apart, and the background showed through the slot. They are now one surface.

## Description
### Cause
The tread and its rounded shoulders were one surface, and the inner sidewall was a flat disc of its own. Both edges had the same
radius (323 mm on the stock tire) and the same 24 corners. The disc sat 1.0 mm further toward the truck than the shoulder's edge.
The graphics card draws only the outer face of the tire, so a line of sight through that slot met nothing until the background.

### Where it showed
- The loading stage: its cream background is the brightest, and the line showed on the far front wheel in the resting view.
- Free play: the same line, seen from low behind or in front of the truck. It is fainter against the road.
- All four wheels, every tire size, round or bent. The slot was the same 1.0 mm on all of them.

### Fix
The inner sidewall is now part of the same turned profile as the tread, so they share one ring of corners and no slot can open.
The outer sidewall was already built that way, and its inner edge sits on the steel rim exactly.
A taller tire and a bent wheel move the shared corners together.

## Tracker
- [x] Reproduced in pictures: the loading stage and free play
- [x] The two surfaces share one edge
- [x] Every tire size and a bent wheel checked
- [x] A gate fails if the tire opens again
- [ ] Landed

## Files
`src/vehicle-model.js` · `test/wheel-runout-mesh.mjs`

## Log
- 2026-12-25: `wheel-runout-mesh` now builds the real wheels (2 vehicles, 2 tire radii, round and 50 mm out of round, 4 corners:
  32 tires) and requires each to be closed. It fails on the old build and passes on the new one.
