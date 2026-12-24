---
id: DEC-902
status: standing
decided: 2026-12-24
area: roads
governs: BUG-343, BUG-64, BUG-130, BUG-171, DEC-069, PERF-43, src/road.js, src/terrain.js, carve, bank, bend, hairpin, inside bank, wheel patch, road-carve-walls
supersedes: DEC-900
---

# DEC-902: The ground inside a bend is one graded face that meets the road at the shoulder's edge

**Ruling.** Lane CW, under DEC-810 (the agent decides): round the center of every bend whose radius is under 36 m, the bank is one face graded evenly from the high arm of the road to the low one, out to 0.65 of the bend's radius. Where a road lies inside that circle the face starts at the road's shoulder edge, at the shoulder's own height, and eases in over the 1 m past it. No deck and no shoulder moves for it. The drawn ground and the ground the wheels touch both take it from the same function.

**Why.** DEC-900's reasons stand: at a bend's center every point of the road is equally near, so a bank that follows the nearest one is a wall there. Its face read the road's heights out on the deck, came to the low arm's shoulder 1.5 m too high at seed 11 (238, -283), and fell the rest at 47° where the two arms need about 25°. Over 120 bends of the road battery the median of the steepest meter is 5.43 m/m with no face, 1.26 with DEC-900's, 0.93 with this one.

**Replaces.** DEC-900 (the same face, read on the deck and eased in over 3 m).

**Source.** BUG-343, lane CW, 2026-12-24; gate `test/road-carve-walls.mjs`.
