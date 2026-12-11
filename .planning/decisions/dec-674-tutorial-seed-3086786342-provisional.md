---
id: DEC-674
status: superseded
decided: 2026-12-09
area: story
governs: FEAT-184, FEAT-229, BUG-315, DEC-344, data/tutorial.js, test/tutorial-seed.mjs, tutorial seed
supersedes: DEC-526
---

# DEC-674: The tutorial seed is 3086786342 (provisional)

**Ruling.** Provisional, not yet the owner's: the tutorial seed is 3086786342, replacing DEC-526's 2557780911 because BUG-315's
re-pick (DEC-673) moved its POIs. The owner confirms or swaps it after driving it. He said 2026-12-09: "We can always find another
tutorial seed … finding a new tutorial seed that looks nice and satisfies basic distance checks is already a solved problem and I
don't mind doing that work again". Until he confirms, DEC-526 stays standing and `supersedes` stays empty. On confirmation this
record turns standing with `supersedes: DEC-526`, and DEC-526 turns superseded.

**Why.** Under DEC-673 2557780911 no longer plays: its gas station moved 0.9 km, and mom's pad is set back, so her pack lands
18.2 m off the road. Of 120 random seeds walked by test/tutorial-seed.mjs `--free`, 73 play. 3086786342 has a 7.06 km day
(2557780911 had 7.04), a longest leg of 2.53 km, 870 m over 15 %, and a steepest climb of 23.6 %. Greenness and the sunrise view
(DEC-344) were not measured.

**Replaces.** Nothing yet (DEC-526 until the owner confirms).

**Source.** Orchestrator, 2026-12-09, landing BUG-315 with the lane's recommended candidate; the owner's quote above, from chat.
