---
id: DEC-895
status: draft
decided: 2026-12-24
area: perf
governs: BUG-344, BUG-175, BUG-186, FEAT-227, FEAT-75, src/vehicle-model.js, src/main.js, headlights, taillights, station light, light states, shaders
supersedes:
---

# DEC-895: Light states are a closed set, compiled behind the loading screen

**Ruling.** Agent's wording (lane HX), not yet the owner's. Every number of lights a drive can put in the scene is one of a short fixed list (6 lamp states × 0, 1 or 2 point lights), and a load compiles all of them before its screen lifts, a few at a time. It gives up only after 15 s with nothing new ready, or 120 s in all. A new kind of model material joins its list the same way. The two lamps of a pair go in and out together. A new light, or a new way to switch one, joins the list first (gate `light-states`).

**Why.** A count that is not on the list recompiles every material in view in one frame: 3.5 to 3.8 s on the owner's Windows PC. One fixed count was the alternative; it would keep the station light in the scene everywhere, 3.1 to 4.1 % GPU, which DEC-300 rules out.

**Replaces.** Nothing.

**Source.** The PC's `--lows` pre-flight of 2026-12-24 and BUG-344.
