---
id: FEAT-439
type: feature
status: open
severity: minor
opened: 2026-12-25
source: owner, 2026-12-25 (note 20261225175054-peuj) — "It'd also be nice to add a drag component to this. We don't have to be like super accurate but have it lay over due to the wind of driving through air. So when you're going faster it should just progressively bend backwards."
relates: FEAT-236, BUG-356, src/vehicle-model.js
---
lane: AN

# FEAT-439: The antenna lays back with road speed

## Next steps
Built, waiting to land with BUG-356. No new force was needed: the drag from FEAT-236 was there, hidden by BUG-356's oscillation.

## Summary
The whip antenna bends back as the truck goes faster. The drag force for this has been in the game since FEAT-236.
The oscillation of BUG-356 swung the tip further than the wind moved it, so the lean could not be seen.
With the oscillation gone the lean shows, at the strength FEAT-236 set.

## Description
The wind is one steady force in the antenna's own spring. It goes with speed squared, against the truck's motion.
It is worked out in the truck's frame, so reversing bends the whip forward and a sideways slide bends it sideways.

Tip lay-back on the gate's gently rolling road. The mast is 81 cm long:

| km/h | tip moves back | angle |
|---|---|---|
| 30 | 2.4 cm | 1.7° |
| 60 | 8.6 cm | 6° |
| 100 | 23.6 cm | 16° |
| 130 | 39.6 cm | 26° |
| −30 (reverse) | 1.8 cm forward | 1.3° |

The one knob is `ANTENNA_TUNE.dragK` (0.025 per metre). The lay-back is proportional to it.

## Tracker
- [x] Barely visible at 30 km/h, clear at 100, not folded at 130
- [x] Bends forward in reverse
- [x] A gate holds the table

## Files
`src/vehicle-model.js` · `test/antenna-teleport.mjs`

## Log
- 2026-12-25: `dragK` left at 0.025 [DEFAULT]. The gate `antenna-teleport` now checks the lay-back.
