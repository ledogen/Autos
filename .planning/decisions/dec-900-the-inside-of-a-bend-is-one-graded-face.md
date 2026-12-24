---
id: DEC-900
status: superseded
decided: 2026-12-24
area: roads
governs: BUG-343, BUG-130, BUG-171, DEC-069, PERF-43, src/road.js, src/terrain.js, carve, bank, bend, hairpin, inside bank, wheel patch
supersedes:
---

# DEC-900: The ground inside a bend is one graded face, never a wall

**Ruling.** Lane CW, under DEC-810 (the agent decides): round the center of every bend whose radius is under 36 m, the bank is one face graded evenly from the high arm of the road to the low one, out to 0.65 of the bend's radius. It eases in over the 3 m past any road's shoulder, so no deck and no shoulder moves for it. The drawn ground and the ground the wheels touch both take it from the same function.

**Why.** Each point of bank used to follow the nearest point of the road. At a bend's center every point of the road is equally near, so the bank jumped from one arm's height to the other's within centimeters. On 5 random story regions 242 of 284 bends under 20 m radius held such a wall, up to 11 m high in 0.1 m of ground. No weighting of the two arms can cure it: at that one point they must weigh the same and one of them must weigh nothing.

**Replaces.** Nothing. DEC-069 (MESH == PHYSICS) stands; this makes it true inside bends, where a 1 m mesh cannot draw a wall.

**Source.** BUG-343, lane CW, 2026-12-24. Census: `test/bug343-wall-census.mjs`.
