---
id: ASSET-10
type: asset
status: open
severity: minor
opened: 2026-08-03
updated: 2026-12-10
blocked-by: FEAT-59
relates: FEAT-46, FEAT-21, FEAT-74, ASSET-09, DEC-081, DEC-083, DEC-114
---

# ASSET-10: Airstream trailer

**POI model** — a destination, not dressing. It anchors a zone (FEAT-46 lay-by pads / FEAT-21 POI
scatter) and gives lawn furniture (ASSET-01..08) something to belong to. A POI carries provenance:
whatever is scattered around it should read as *its* stuff.

## Next steps
Owner: look at the sheet (`wip/airstream/sheet.png`, committed) and decide the metal finish and the awning colour.
Placing it in the world is FEAT-74's job, not this ticket's (DEC-083). The in-game metal check goes with that placement.

## Summary
A polished riveted-aluminium bullet trailer: domed ends, wrap-around front window, curb-side door,
rolled awning, A-frame tongue with jack and two propane tanks, tandem axles in a skirted well. The
upmarket counterpart to the Winnebago: the same "someone is camped here" read, but it catches light.

## Description

### Spec (as built)

| Field | Value |
|---|---|
| File | `assets/models/airstream-trailer.glb` (95 kB) · generator `wip/airstream/build.py` + `airstream.blend` |
| Tris | **1786** (budget ≤1800): Dark 768 · Skin 700 · White 152 · Glass 114 · Awning 28 · Lamp 24 |
| Materials | 6, **0 images**: `AirstreamSkin` `AirstreamGlass` `AirstreamDark` `AirstreamWhite` `AirstreamAwning` `AirstreamLamp`. Recolourable: `AirstreamAwning` only (a palette candidate); the rest fixed |
| Real size | **7.60 m long** (coupler to bumper) × **2.53 m wide** (2.44 m body + awning roll) × **2.92 m tall** (over the A/C) |
| Origin | base-seated (tyre flats and the jack wheel at y = 0), bbox centred on the footprint |
| Forward | −Z: the tongue/coupler points −Z (checked in node: tongue tip at z = −3.80). Door, step and awning on the curb side, +X |
| Collision | `{ shape: 'box', dims: [2.5, 2.9, 7.6] }` |

**Proportion source:** Airstream Flying Cloud 25FB, 2026 brochure
(airstream.com/wp-content/uploads/2025/08/Flying-Cloud-Brochure-2026.pdf): 26'2" long, 8'5.5" wide
with awning hardware, 9'7" tall with A/C. The lane brief asked for ~7.6 × 2.4 × 2.9 m, so the model is
a slightly short 25-footer.

### What was changed from the 2026-08-03 spec (owner may overrule)

- **No texture.** The old spec asked for a 1024×512 albedo with rivet lines and seams. DEC-081
  (flat colour, no textures) postdates it and wins: rivets and seams are dropped; the faceting
  does the work.
- **Metal finish: fallback (2), deliberately.** Metalness 0, roughness 0.25, light cool grey
  (linear 0.46/0.48/0.50), per ART-STYLE rule 5 (no shipped asset above metalness 0.2). The shine
  is the facets catching the sun, not an env map (environment map: a sky image the material
  reflects). Option (1), the baked sky as `envMap`, is left for the owner.
- **Size and path.** 7.6 × 2.5 × 2.9 m (the old spec said 7.0 × 2.4 × 2.7) and
  `airstream-trailer.glb` in place of `airstream.glb`, both per the lane brief. Sources stay in
  `wip/airstream/` until promotion (the owner's call, ASSETS.md); promotion moves them to
  `assets/models/src/`.

## Tracker
- [x] `.glb` exported under ASSETS.md settings (GLB, no Draco/KTX2, 0 images); node `GLTFLoader.parse` loads it
- [x] Tri count within budget; material names stable
- [x] Facing ray check clean; dome glass ray check clean; nothing floats (rails, bumper, step, tanks, A/C all seated)
- [ ] Owner look at the sheet
- [ ] The metal reads as metal in-game (FEAT-74 placement; needs a browser)
- [ ] Promotion: sources to `assets/models/src/`, `data/prop-models.js` entry (owner's call)

## Decisions
- 2026-12-10, lane: rivets and seams dropped, not textured (DEC-081 over the ticket's old spec).
- 2026-12-10, lane: metalness 0 + roughness, the ticket's fallback (2) (ART-STYLE rule 5).

## Open questions
- Metal: is flat light grey with facet glints enough, or try the baked sky as `envMap` (needs a runtime change)?
- Awning roll colour: a rust-red warm accent now. Keep, or make it a recolour palette?
- Door position: forward of the wheels (as on many Airstreams). On the 25FB it sits aft. Keep?

## Links
Sheet: `wip/airstream/sheet.png` (front-3/4, rear-3/4, side / top, front, beside `trailer-home-a`).

## Files
`assets/models/airstream-trailer.glb` · `wip/airstream/build.py` (generator + checks) ·
`wip/airstream/render.py` (headless 4-angle renders) · `wip/airstream/sheet.py` · `wip/airstream/load-check.mjs`

## Log
- 2026-12-10: built headless in 6 render passes. P1: base loft. Wheels sat under a flat belly, the front window read as a visor, the rear window as a frown.
  P2: real wheel well (skirt rows cut, dark box), boxy chine, rear window narrowed. P3: longer domes (1.70/1.55 m), skin darkened 0.62 → 0.46 so it parts from the white A/C, vents off the domes.
  P4: rails seated into the belly, which had a 3 cm float. P4–5: a front window built from dome faces is a horseshoe around the low nose tip, so it was rebuilt as a ray-cast proud band (horizontal, wraps the corners).
  P6: hull ridges poked through that glass, fixed with a 4 cm stand-off and a ray check (0/294 rays hit the hull, 65/294 at a 1 cm stand-off).
  Unverified: in-game look and metal read (no browser on lanes, DEC-630).
