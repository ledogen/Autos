---
id: ASSET-67
type: asset
status: closed
severity: minor
opened: 2026-10-06
relates: FEAT-96 (the farm POI — source of produce freight), ASSET-15 (the produce stall, the farm's
  placeholder until this set ships), ASSET-65 farmhouse · ASSET-66 barn · ASSET-67 tractor (the farm set)
---

# ASSET-67: Tractor

**Yard clutter** — parked at the farm, part of the farm-yard composite (FEAT-96). Static, not drivable.

## Next steps
Owner: look at the art board `.planning/dives/ASSET-67-tractor.html` (model, scale, the tri budget). The ticket closes
when the owner says the `.glb` ships; placing it in the farm yard is FEAT-71/FEAT-96's job, not this ticket's.

## Summary
A small, old utility tractor with no cab: red paint, big rear wheels with chevron lugs, small ribbed fronts, an
exhaust stack, a pan seat on a sprung post. Built to McCormick International B-250/B-275 numbers.
`assets/models/tractor.glb`, 2656 tris (trimmed from 3560 on 12-12), 4 flat materials, no textures.

## Description

### Request
A small, old utility tractor without a cab: saturated paint (red or green), big rear wheels, small front wheels, an
exhaust stack, a seat on a sprung post. It should read as a working farm machine, not a toy.

### Spec

| Field | Value |
|---|---|
| Tri budget | ticket ≤600; **built 2656** (was 3560) (owner's 2026-10-09 ~1000 floor and ART-STYLE's vehicle row 1200–4000 are newer; see Decisions) |
| Materials | flat colours per ART-STYLE.md, faceted; desaturated nature, saturated man-made |
| Real size | ~3.2 × 1.6 m footprint, ~2.0 m tall (no cab) — **built 3.08 × 1.63 m, 2.00 m to the stack top** |
| Origin | base-seated, centred on the footprint |
| Forward | −Z (the side that faces the road) — the grille and stack end; checked numerically by the load check |
| Collision | one box for the body; the wheels are part of it — `{ shape: 'box', size: [1.63, 2.00, 3.08] }` |

### As built
- **Dimensions** (B-250-class): wheelbase 1.85 m; rears 11-28 (1.26 m dia, 0.29 m wide) on a 1.30 m track; fronts
  6.00-16 (0.72 m) on 1.25 m; hood top 1.25 m; seat 1.15 m; steering wheel 1.45 m; stack top 2.00 m.
- **Materials** (names are the API; none recolourable, no palette): `TractorPaint` IH red 0.55/0.030/0.020 linear ·
  `TractorRim` light grey (rim bands, lamp lenses) · `TractorTyre` near-black · `TractorIron` dark (seat, steering
  wheel, stack, starter, oil filter, footplates, drawbar, grille backing, hood underside). 4 draw calls.
- **Per-piece tint** (ART-STYLE rule 1): the engine castings carry a COLOR_0 tint of 0.5 and the gearbox/axle
  castings 0.8 on `TractorPaint`, so the exposed engine reads darker under the hood without a fifth material.
- **Tris by material**: Tyre 1408 (rear lugs are geometry: 14 per half-tread, chevron) · Paint 1284 · Iron 516 · Rim 352.
- **Winding**: every face wound outward at build time; 0 inverted with the `fix_normals` probe disabled (3000 rays).

### References (proportion and silhouette, Wikimedia Commons)
1. https://commons.wikimedia.org/wiki/File:McCormick_B-275.jpg — the layout: box grille, stack, lamps, red rims
2. https://commons.wikimedia.org/wiki/File:McCormick_International_B-250_tractor_at_Catton_Hall.jpg — front 3/4, stack with muffler
3. https://commons.wikimedia.org/wiki/File:Ford_801_tractor_PA1.jpg — nose on, ribbed fronts, track
4. https://commons.wikimedia.org/wiki/File:Ford_801_tractor_PA2.jpg
5. https://commons.wikimedia.org/wiki/File:Ford_801_tractor_PA3.jpg — exposed engine under the hood
6. https://commons.wikimedia.org/wiki/File:Ford_8N_tractor,_side_view.jpg — side profile, wheel sizes, lug read
7. https://commons.wikimedia.org/wiki/File:Ford_8N_tractor_PA1.jpg
8. https://commons.wikimedia.org/wiki/File:IH_Farmall_Cub_rear.jpg — pan seat on a coil spring, hitch from behind

## Tracker
- [x] `assets/models/tractor.glb` exported clean; sources in `assets/models/src/` (`tractor.py`, `tractor.blend`).
- [x] Tri count within budget (3560 / 3600, the budget raised per the quality floor); material names stable.
- [x] Load-checked with a node GLTFLoader.parse: seated, centred, front on −Z, 0 textures, tints survive.
- [ ] Owner look: the art board `.planning/dives/ASSET-67-tractor.html`.
- [ ] Composites cleanly into the farm-yard model with the other two and the produce stall (FEAT-96 "The farm"),
      the way `splitting-yard.glb` composites the awning. (Placement: FEAT-71 / FEAT-96, not this ticket.)

## Decisions
- 2026-10-09, owner (the quality floor, memory `feedback_model_quality_floor`): "Pretty much everything should be like
  a thousand triangles minimum unless you can really justifiably sell the idea with much fewer." Newer than this
  ticket's ≤600, so the build follows it; the budget question is on the art board.

## Open questions
- ANSWERED 12-12 (trim toward 2500): trimmed to 2656, on the art board for look sign-off.

## Links
Art board: `.planning/dives/ASSET-67-tractor.html` (images `ASSET-67-tractor-*.jpg` beside it).

## Files
`assets/models/tractor.glb` · `assets/models/src/tractor.py` · `assets/models/src/tractor.blend`

## Log
- 2026-12-10: built headless (`blender -b --python-exit-code 1 --python assets/models/src/tractor.py`), 5 render
  passes vs the references, the Ranger and the barn. 3560 tris, 0 inverted rays, 3.08 × 1.63 × 2.00 m. Load check
  (node GLTFLoader.parse) PASS. Not placed in the world (FEAT-71/96). Art board committed for the owner's look.
- 2026-12-12: owner art board (12-12): look and scale "ships as is"; budget "trim toward 2500": "the lugs should be 14 per side, so 28 rectangular prisms per tire, so approximately 50 rectangular prisms total. 50* 12 (tris per rect prism) should only be about 600 tris for lugs. should be able to get this to 2500 easy". Queued for a trim pass.
- 2026-12-12 (lane a67, branch land/asset-67-trim): trim pass per the owner's note. 3560 to 2656 tris: lugs kept at 14 per side, hidden lug/rim/disc faces dropped, fronts one-groove ribbed 10 sides, rears 14 sides, fenders/louvres/hubs/seat/wheel cheaper. Size, origin, forward, material names unchanged; load check (node GLTFLoader.parse) OK, Blender normals probe 0 inverted, second export byte-identical. Board has before/after (section 0); owed card asset67-look-v2.
- 2026-12-13: CLOSED: the owner's board answered "ships as is" (look, scale, budget 2656 accepted); the .glb landed on main (a2996cbb). Placement stays with its role's placement ticket.
