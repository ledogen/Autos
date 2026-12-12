---
id: ASSET-10
type: asset
status: closed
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
Owner: round 2 is on the art board (`.planning/dives/ASSET-10-airstream.html`). Look, and answer budget (2378 tris) and tank size.
Placing it in the world is FEAT-74's job, not this ticket's (DEC-083). The in-game metal check goes with that placement.

## Summary
A polished riveted-aluminium bullet trailer: domed ends, wrap-around front window, curb-side door,
rolled awning, A-frame tongue with jack and two propane tanks, tandem axles in a skirted well. The
upmarket counterpart to the Winnebago: the same "someone is camped here" read, but it catches light.

## Description

### Spec (as built)

| Field | Value |
|---|---|
| File | `assets/models/airstream-trailer.glb` · generator `assets/models/src/airstream-trailer.py` + `.blend` |
| Tris | **2378** (ticket budget 1800; the two tank models are 660 of it, owner call open): Dark 892 · Skin 694 · White 544 · Glass 132 · Brass 64 · Awning 28 · Lamp 24 |
| Materials | 7, **0 images**: `AirstreamSkin` `AirstreamGlass` `AirstreamDark` `AirstreamWhite` `AirstreamAwning` `AirstreamLamp` `AirstreamBrass`. The tank model's TankPaint/TankDark fold into White/Dark; its ValveBrass becomes `AirstreamBrass`. Recolourable: `AirstreamAwning` only; the rest fixed |
| Real size | **7.61 m long** (coupler to bumper) × **2.53 m wide** (2.44 m body + awning roll) × **2.92 m tall** (over the A/C) |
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
  (linear 0.40/0.42/0.44 since round 2), per ART-STYLE rule 5 (no shipped asset above metalness 0.2). The shine
  is the facets catching the sun, not an env map (environment map: a sky image the material
  reflects). Option (1), the baked sky as `envMap`, is left for the owner.
- **Size and path.** 7.6 × 2.5 × 2.9 m (the old spec said 7.0 × 2.4 × 2.7) and
  `airstream-trailer.glb` in place of `airstream.glb`, both per the lane brief. Sources live in `assets/models/src/` (repo convention); renders and scratch stay in `wip/`.

## Tracker
- [x] `.glb` exported under ASSETS.md settings (GLB, no Draco/KTX2, 0 images); node `GLTFLoader.parse` loads it
- [x] Tri count within budget; material names stable
- [x] Facing ray check clean; dome glass ray check clean; nothing floats (rails, bumper, step, tanks, A/C all seated)
- [x] Owner look, round 1 (art board 12-10): split ends, flatter, real tanks, darker metal
- [x] Round 2 built (9 passes total), art board refreshed
- [ ] Owner look, round 2; budget and tank-size calls
- [ ] The metal reads as metal in-game (FEAT-74 placement; needs a browser)
- [x] Sources in `assets/models/src/` (generator re-run headless: .glb byte-identical)
- [ ] `data/prop-models.js` entry (with FEAT-74 placement)

## Decisions
- 2026-12-10, lane: rivets and seams dropped, not textured (DEC-081 over the ticket's old spec).
- 2026-12-10, lane: metalness 0 + roughness, the ticket's fallback (2) (ART-STYLE rule 5).

- 2026-12-10, owner (art board): "the ends need split windows. its too pill shaped. the ends and roof should be a bit
  flatter. use the propane tank model instead of the bottles you drew" · metal: "make it a tiny bit darker" · keep the
  red awning · door: leave it.

## Open questions
- Budget: accept 2378 tris (tanks are 660), or trim back to 1800?
- Tanks: keep the 20 lb model at its true 0.46 m, or a 30 lb variant (0.6 m, what Airstreams carry)?

## Links
Art board: `.planning/dives/ASSET-10-airstream.html` (six views, before/after, pass strip). Render/sheet/load-check scripts and renders live uncommitted in `wip/airstream/`.
Split-glass source: vintage three-piece Airstream front (1966–80), wandrlymagazine.com/replacing-1970s-airstream-window and airforums.com wraparound threads.

## Files
`assets/models/airstream-trailer.glb` · `assets/models/src/airstream-trailer.py` (generator + checks) · `.blend` ·
(scratch, uncommitted: `wip/airstream/render.py`, `sheet.py`, `load-check.mjs`)

## Log
- 2026-12-10: built headless in 6 render passes. P1: base loft. Wheels sat under a flat belly, the front window read as a visor, the rear window as a frown.
  P2: real wheel well (skirt rows cut, dark box), boxy chine, rear window narrowed. P3: longer domes (1.70/1.55 m), skin darkened 0.62 → 0.46 so it parts from the white A/C, vents off the domes.
  P4: rails seated into the belly, which had a 3 cm float. P4–5: a front window built from dome faces is a horseshoe around the low nose tip, so it was rebuilt as a ray-cast proud band (horizontal, wraps the corners).
  P6: hull ridges poked through that glass, fixed with a 4 cm stand-off and a ray check (0/294 rays hit the hull, 65/294 at a 1 cm stand-off).
  Unverified: in-game look and metal read (no browser on lanes, DEC-630).
- 2026-12-10, round 2 (owner notes): P7: split end glass (centre + two corner panes, skin mullions), drawn bottles swapped for two propane-tank.glb at true size, skin 0.46 → 0.40, roof exponent 2.5 → 3.2, ends 2.2 → 2.8.
  P8: flatter again (roof 3.6, ends 3.2), compared against P7 side by side. P9: tank tray sized to the tanks with a back lip.
  Checks: facing 0/5552 inverted; pane rays 0/270 miss the glass and mullion rays 0/20 miss the skin; node GLTFLoader.parse PASS (2378 tris, 0 textures).
- 2026-12-12 CLOSED: the .glb ships (owner art board 12-11: budget "accept 2378", look "ships as is", "keep the 20 lb tanks"). Merged to main c18b7426. Placement is FEAT-74's (POI pools).
