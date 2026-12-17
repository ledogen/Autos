---
id: DEC-732
status: superseded
decided: 2026-12-16
area: perf
governs: PERF-59, src/terrain-far.js, src/terrain.js, src/props/prop-impostor.js, src/props/prop-system.js, src/props/prop-scatter.js, sky.js, far terrain, far forest, billboards, impostors, view distance, fog
supersedes: DEC-726
---

# DEC-732: Trees reach as far as the terrain is drawn; build the far forest next, performant on Normal

**Ruling.** Owner, chat 2026-12-16, looking at option A on :3774: "the issue is we used to have trees out to the edge of the fog.
now trees just end spontaneously ~200m out but we can see terrain much further. we need a low lod tree that goes out approximately
as far as the terrain is rendered to sell the effect. the goal is to get this and make it performant on normal. to be clear: the
terrain looks great. the lack of trees is killing the effect"

So: the far forest (the LOD dive's option F) is built next, on top of A, with Normal as the tier it must hold. What still stands from
DEC-726: A as built (the far ring out to the haze), and C → B → D after this. What changes: trees no longer end at the built edge.

**Why.** A works as land, but bare land past 184 m reads wrong: trees ending at the built edge kills the effect A was built for.

**Replaces.** DEC-726 ("with trees, POIs and roads faded in at the built edge"; the order A → C → B → D). POIs and roads still end at
the built edge. The dive's other questions (multiview, fog shape, reach, the Air budget, the order of B/C/D) stay open on its card.

**Source.** Owner chat, 2026-12-16. The ruling quotes the owner; the "So:" paragraph is the orchestrator's reading of it.
