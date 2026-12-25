---
id: DEC-895
status: draft
decided: 2026-12-24
area: perf
governs: BUG-344, BUG-175, BUG-186, FEAT-227, FEAT-75, src/light-set.js, src/vehicle-model.js, src/campfire.js, src/main.js, headlights, taillights, station light, light states, shaders
supersedes:
---

# DEC-895: The world's lamps and point lights come and go together: two light states, both compiled at load

**Ruling.** Agent's wording (lane HX, rewritten by lane LX), not yet the owner's. The six truck lamps, the station light and the camp fire's light are one set. With none of them lit, none is in the scene. As soon as any one is lit, all eight are, and the shader steps over the dark ones. A load compiles both states before its screen lifts. A new lamp or point light joins the same list (`LIGHTS` in main.js), and nothing but `src/light-set.js` puts a light in or takes it out (gate `light-states`).

**Why.** three.js writes the number of lights into every lit material's shader, so a count nobody compiled rebuilds every material in view in one frame: 3.5 to 3.8 s on the owner's Windows PC. The first fix compiled all 18 counts a drive can reach. That was 1,238 programs, 25.7 s of shader work in a 65.9 s load on that PC. Two states are 150 programs, 5.2 s of shader work, 44.9 s from page to play (cold).
GPU cost of the new design against the old one:
- Mac, by the GPU's cycle counter: 0 by day with nothing lit, about +1 % at night.
- PC at night (RTX 4070 SUPER, Direct3D 11, 2560x1440, 35 rounds): no measurable difference. 2.766 ms a pass against 2.857 ms; paired, +0.2 % with an interval of -20 to +74 %. That card cannot resolve the cost of a light loop, so this does not show that Direct3D skips a dark light. No weak Windows GPU has been measured.

**The fallback.** `LIGHT_SET` in `src/light-set.js` names the kinds of light in the set. With `['isSpotLight']` the lamps go together and the point lights are in the scene only while lit: four states. It is there for a GPU that turns out to shade the dark lights all the same.

**Replaces.** Nothing. DEC-300 stands: beyond 200 m the station light is dark, so it is out of the scene by day and skipped at night; in the fallback it leaves the scene, as DEC-300 was built.

**Source.** The PC's `--lows` pre-flight of 2026-12-24 and BUG-344; the owner asked for something better than 18 states the same day; lane LS's measurements.
