---
id: DEC-847
status: draft
decided: 2026-12-23
area: physics
governs: src/damage.js, rimPinchRoadMult, wheel damage, tire pop, unsprung mass, FEAT-423
supersedes:
---

# DEC-847: The rim pinch multiplier goes from 24 to 36 with the real wheel mass

**Ruling.** (Draft: the orchestrator's wording under DEC-810, awaiting the owner. Not yet the owner's.) With the unsprung
mass at a real figure (DEC-845: 45 kg front, 65 kg rear a corner, was 18), `rimPinchRoadMult` is 36, not 24. The owner's
"24 and 4 are fine" (DEC-169) approved how often a tire pops on an 18 kg wheel; 36 holds that outcome on the real one.
`wheelBumpEnergyMult` 1.5 and `hazardPinchEnergyJ` 2000 stand.

**Why.** A heavier wheel pinches the tire harder. On the lane's severe synthetic strikes (ratios, not in-game rates) tire
pops went, 18 kg → real mass at 24 → real mass at 36: rocks 119 → 204 → 126, kerbs 89 → 135 → 95, steps 144 → 204 → 156,
holes 96 → 102 → 95, landings 48 → 36 → 36. Tires and damage were already 43 % of a run's income in the playtests, so the
damage rate is held and the threshold moves. Known side effect: wheel loss from a rock strike rises about 35 % (a tire
that survives passes the hit to the rim), about 0.1 % of a wheel per strike; wheel loss fell in the other four samples.

**Replaces.** When approved, the "pinch pop (rimPinchRoadMult 24)" line of DEC-169. The rest of DEC-169 stands. Until
then DEC-169 is the standing record and this number lives only on `loop/playtest-fixes`.

**Source.** Lane WM's measurements, 2026-12-23 (FEAT-423); orchestrator's call under DEC-810. The owner approved the wheel
mass itself the same day (DEC-845).
