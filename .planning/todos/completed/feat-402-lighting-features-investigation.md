---
id: FEAT-402
type: feature
status: closed
severity: minor
opened: 2026-12-17
source: owner, 2026-12-17 — "Is it worth trying to build each of these features brick by brick? Or is there an easy/elegant solution?" … "yep fire up a lighting improvement investigation alongside the draw distance and lod one"
relates: FEAT-180, PERF-59, BUG-333, DEC-736, DEC-729, DEC-733
---
lane: unplaced

# FEAT-402: Lighting features investigation: many lights, reflections, AO, and whether WebGPURenderer is the elegant route

## Next steps
Orchestrator: run the look frames (BROWSER JOB in the sk1218 handoff: `test/feat402-shots.mjs` once with `--app` = main, once on
`land/feat-402-sky-probe`) and put the before/after + contact-shadow off/on pairs on the owner's page. Then brick 2 (sky
reflections on the Standard materials, every tier; metal allowed for chrome and bare steel), DEC-770's order.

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
- [x] Today's lighting stack mapped (lights, shadow cascades, hemisphere, fog cube, tone mapping, the baked prop shadows)
- [x] Each feature priced per tier (estimates; browser probe written, not run) on the Air: IBL, baked AO (models + terrain), screen-space AO, SSR, a light pool / tiled lights, bloom
- [x] The WebGPURenderer route priced: the migration surface, browser coverage, its WebGL2 fallback, frame cost
- [x] A recommended order the owner can pick from (deep dive)
- [ ] Browser probe run, estimates replaced by measurements
- [x] Owner has answered the dive (DEC-770, 2026-12-18)
- [x] Brick 1: sky fill as a light probe, BUG-333's billboards on the same probe (gate `sky-probe`)
- [ ] Brick 1 look frames shown to the owner (before/after at 07:30, 12, 17, 19)
- [x] Contact shadow under the truck behind a toggle (gate `contact-shadow`)
- [ ] Contact shadow off/on frames shown to the owner
- [ ] Brick 2: sky reflections on the Standard materials, every tier; metal for chrome and bare steel
- [ ] Brick 4: own light pool (live count, range test) when a feature needs more lights (DEC-760's porch lights)

## Decisions
- 2026-12-17, owner: DEC-736 (investigate, alongside PERF-59). Bounded by DEC-729 and DEC-733.
- 2026-12-18, owner: DEC-770 (the dive's answers: bricks 1 → 2 → 3, then 4; no SSAO, no post, stay on WebGL).
- Standing and in tension with the ask: DEC-516 (AO dropped, SSAO measured), DEC-227 (no realtime light shadows). The dive asks; it changes neither.

## Log
- 2026-12-17: minted by the orchestrator.
- 2026-12-17, l402: dive `.planning/dives/FEAT-402-lighting.html` (brick by brick, stay on WebGLRenderer: SH sky fill + BUG-333,
  sky reflections on Standard materials, contact shadow, own light pool). Pure-node probes measured: sky fill sun-side/away 1.16–1.53,
  SH fit ≤ 3.2 %, 4.7 ms CPU; 807 GLB materials, 75 glossy/glass. Browser probe `test/feat402-light-probe.mjs` written, not run (DEC-630).
- 2026-12-18, sk1218: DEC-770 (2fc8bc50). Brick 1 74c1b5bb: LightProbe = the old hemisphere + the sky's compass variation (roof,
  floor, compass-mean wall unchanged; toward/away 1.12 noon, 1.50 at 19:00, the real sky's). Contact shadow 06c56c7e (default on,
  Vehicle Lights › Contact shadow). Gates sky-probe, contact-shadow. Unverified in a browser: the look frames are a BROWSER JOB.
- 2026-12-17 owner (DEC-760): after the light pool lands, porch lights on trailer homes as real point lights (FEAT-419 follow-on).
- 2026-12-18 owner (chat): the sky probe's full shape (+37 % average wall fill at noon) — "Leave it out for now. I'm curious what taking it would gain - if we decided to adjust the levels to make sense after". Owed: frames of the full shape renormalized so overall exposure matches, to show what the wall:roof ratio change buys.
- 2026-12-21 — closed under ship mode (DEC-810): the contact shadow landed today, 44f158e8 (DEC-811, the sky probe dropped); bricks 2-4 are post-alpha.
