---
id: ASSET-93
type: asset
status: open
severity: minor
opened: 2026-11-28
source: owner, 2026-11-28 — "cut off party is a model. two heavy duty 2wd work trucks and some tents. truck is beat up"
relates: FEAT-326, DEC-507
---
lane: unplaced

# ASSET-93: The cut-off party (boss road's end)

Role: **POI model** — anchors the end pad of the boss road (FEAT-326).

## Next steps
Owner look at the renders (`wip/cut-off-party/renders/` in `CarGame-rockcost`: `front`, `side`, `three_quarter`,
`low_rear`, `scale`, `compare-pickup`, `compare-util`), then answer the [DEFAULT]s below. Placing it in the world is
the next slice (FEAT-326), not this ticket.

## Summary
The stranded party the boss run reaches: two heavy-duty 2WD work trucks, beat up, and some tents, as one `.glb`.

## Description
One merged mesh, 20 × 12 m pad, origin at the pad centre on the ground, Blender +Y = glTF −Z = the road side.
Built headless by `wip/cut-off-party/cut-off-party.py` (worktree `CarGame-rockcost`), which loads
`assets/models/src/expedition-camp.py` as its kit (Part, primitives, bake, the canvas wall tent, crates, jerry cans)
and composites `tent.glb` ×2, `campfire.glb`, `camp-chair.glb` ×2 and `drum-closed.glb`.

| Piece | Tris | Notes |
|---|---|---|
| Pickup ('89 GMC Sierra C2500, reg cab, 8 ft bed) | 2644 | faded red, primer-grey left door, tailgate missing, dented left bed side, flat front-left tyre, rusty rockers + arch lips |
| Utility ('98 Chevrolet C3500HD, enclosed utility body, duals) | 2832 | white, primer hood, red right front fender, crumpled left-rear box corner, right front compartment door hanging open, ladder on the roof |
| Camp kit | 3054 | wall tent 642 · tents 400 · fire + 2 chairs 792 · tailgate table on 2 crates 308 · jerry cans + crate 584 · drum 328 |
| **Total** | **8530** | 26 materials (= draw calls), 0 images, metalness 0 |

26 materials: a one-off POI (one per run), and 10 of them come from the composited shipped kit (tent, campfire,
chair). Glass is opaque dark (`TruckGlass`), no interiors: no sort cost, reads as glass at distance.
The normals ray check passes 0 inverted on both trucks; the composited tents/fire are open shells by design.
Tent stakes go 4 cm into the ground (the shipped tents' own geometry); nothing else is below z = 0.

## Tracker
- [x] Reference board (8 photos per truck type) and a primitive block-out
- [x] `assets/models/cut-off-party.glb` with its generator, headless export
- [ ] Owner look

## Decisions
- DEC-082 (vehicles from an 8-photo reference board) — followed with side-by-side compares at the board's angles;
  the ASSET-32 solved-camera overlay was not run (background POI trucks, not a driven vehicle).

## Open questions
- [DEFAULT] Both trucks GM GMT400 (1988–98) "C" (2WD) heavy-duty regular cabs: an '89 GMC C2500 pickup and a '98
  Chevrolet C3500HD with an enclosed utility body. Owner may want a second make (a Ford F-250) for variety.
- [DEFAULT] Colours: pickup faded red, utility white. The utility reference is black.
- [DEFAULT] Beat-up read: mismatched panels, rust strips, dents, the missing tailgate (it is the camp table), a flat
  tyre, an open compartment door. No smashed glass and no body tilt (the broken-car precedent: a static prop cannot
  absorb a sag).
- [DEFAULT] 3 tents: the expedition camp's canvas wall tent (same model as ASSET-71's) + two `tent.glb`. A different
  big tent would be new modelling.
- [DEFAULT] Live campfire with two chairs, no people.

## Links
FEAT-326 (the boss road), DEC-507 (the end of the boss road is this model), ASSET-71 (the kit it borrows).

## Files
`assets/models/cut-off-party.glb` (on `proto/feat-326-boss`). The generator, `render.py`, `compare.sh`, the
reference photos (third-party, never committed) and the renders live in `wip/cut-off-party/` of `CarGame-rockcost`.
Promotion (generator to `assets/models/src/`) is the owner's call.

## Log
- 2026-11-28 — minted from FEAT-326 "The end".
- 2026-11-28 — built: `db81c244` on `proto/feat-326-boss` (8530 tris, 26 mats, 0 images). Headless export, a node
  `GLTFLoader.parse` loads it (26 meshes, 0 textures). Unverified: in-game look, placement.
