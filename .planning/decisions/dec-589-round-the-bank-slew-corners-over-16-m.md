---
id: DEC-589
status: standing
decided: 2026-12-02
area: roads
governs: BUG-277, src/road.js, data/ranger.js, _computeCamberArrays, camberRoundM, roadCamberRate, bank, camber, bank reversal, slew corner
supersedes: 
---

# DEC-589: Round the corners of the road's bank profile over 16 m; the 1.5 °/m rate stays

**Ruling.** "C: round the corners of the bank profile over 16 m (recommended)" (card bug277-bank-slew-rounding).
The option text: keep the 1.5 °/m bank rate limit and round each corner of the bank-versus-distance profile over 16 m,
so the bank's slope is continuous.

**Why.** The bank ramps at a hard rate limit, so its profile has sharp corners where the ramp starts and stops: a
wheel 3.2 m off the centre line sees an 8.4 % slope step there (16.8 cm under an 8 m straightedge). Census on 12
random seeds (477 km of plain road): the bank part of the in-lane bump at a reversal goes 7.8 / 13.9 / 25.3 cm
(median / p90 / worst) to 3.0 / 4.1 / 7.4; the bank falls short of its target by more than 0.02 g on 1.4 % of road
(0.3 % before).

**Replaces.** Nothing. The cross-slope's along-road profile only: DEC-065 (no longitudinal grade smoother) stands.

**Source.** Owner, card bug277-bank-slew-rounding, answered 2026-12-02. Owner's choice of the option text above.
