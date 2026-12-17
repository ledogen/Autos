---
id: FEAT-402
type: feature
status: open
severity: minor
opened: 2026-12-17
source: owner, 2026-12-17 — "Is it worth trying to build each of these features brick by brick? Or is there an easy/elegant solution?" … "yep fire up a lighting improvement investigation alongside the draw distance and lod one"
relates: FEAT-180, PERF-59, BUG-333, DEC-736, DEC-729, DEC-733
---
lane: unplaced

# FEAT-402: Lighting features investigation: many lights, reflections, AO, and whether WebGPURenderer is the elegant route

## Next steps
Lane l402 (paper study, no build): write the deep dive `.planning/dives/FEAT-402-lighting.html` with measured costs where a probe can
measure them, and hand back the browser jobs it needs.

## Summary
The owner feels the look is limited by the lighting: a fixed handful of point lights, no reflections (not even sky-driven), no ambient
occlusion, no modern post effects. The question is brick by brick inside today's WebGL renderer, or one move to three's WebGPURenderer
(node materials, built-in AO/SSR/GI, tiled lights). The answer is a priced, ordered plan the owner can pick from.

## Description
Today (2026-12-17, main 966719cc): `THREE.WebGLRenderer`; 5 dynamic lights in all (headlights, tail, reverse, campfire, one POI light);
no `scene.environment`, no PMREM, no post chain; materials 12 Lambert, 12 Standard, 4 Phong, 12 Basic; 29 shader-patch sites in 11
files (`onBeforeCompile` / `ShaderChunk`) + 10 ShaderMaterials (the WebGPU migration surface). The sky renders a fog cube each look
change (sky.js), the obvious IBL source.

## Tracker
- [ ] Today's lighting stack mapped (lights, shadow cascades, hemisphere, fog cube, tone mapping, the baked prop shadows)
- [ ] Each feature priced per tier on the Air: IBL, baked AO (models + terrain), screen-space AO, SSR, a light pool / tiled lights, bloom
- [ ] The WebGPURenderer route priced: the migration surface, browser coverage, its WebGL2 fallback, frame cost
- [ ] A recommended order the owner can pick from (deep dive)

## Decisions
- 2026-12-17, owner: DEC-736 (investigate, alongside PERF-59). Bounded by DEC-729 and DEC-733.

## Log
- 2026-12-17: minted by the orchestrator.
