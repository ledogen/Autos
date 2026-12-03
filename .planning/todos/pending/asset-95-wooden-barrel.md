---
id: ASSET-95
type: asset
status: open
severity: minor
opened: 2026-12-03
source: owner, inbox 2026-12-03 — "We should add a wooden barrel model to the prop clutter in game. Same idea as the metal barrel or plastic drum i.e. rigid body upon hit. Should be one card to review the model and go straight into main"
relates: ASSET-29, ASSET-30, FEAT-71, FEAT-268, DEC-405, DEC-114, DEC-115, data/prop-models.js, test/lawn-knock.mjs
---
lane: unplaced

Role: lawn furniture / yard clutter (the farm's `yardClutter` pool, knockable like the steel drum and the plastic barrel).

# ASSET-95: Wooden barrel (coopered oak, knockable yard clutter)

## Next steps
Owner look: the three pictures under Links, and in game on the lane's Vite (story, seed 11: the farm south-west of the start, by the barn).
On the owner's yes the orchestrator lands `land/asset-95-wooden-barrel` on main and this ticket closes.

## Summary
A coopered oak barrel (a ~225 L barrique) for the farm's yard clutter, in the same pool as the steel drum and the plastic barrel and knocked
the same way: a sleeping rigid body near the truck that a hit wakes and throws, at a load drawn per placement (DEC-405).

## Description
### The model
`assets/models/barrel-wood.glb`, generator `assets/models/src/barrel-wood.py` (headless: `Blender -b --python-exit-code 1 --python <it>`;
paths from `__file__`, DEC-115; a re-export is byte-identical). **1400 tris** (steel drum 328, plastic barrel 348), 2 materials, 0 images,
every face flat. Measured 0.70 × 0.95 × 0.71 m (X × height × Z; the extra cm in Z is the bung), base-seated, centred on the axis, the bung
faces −Z (forward). Bilge 0.70 m, heads 0.56 m.

- 16 staves, each a separate faceted board on the bilge curve (6 facets up its length), a 6 mm V seam between neighbours, alternate staves
  2.5 mm proud/shy, a per-stave `COLOR_0` tint (crate.py's set).
- 6 steel hoops (head, quarter, bilge pairs), 7 mm proud of the proudest stave, their inner edge starting in the seam.
- Recessed heads (3.2 cm chime): stave end grain and the chime's inside are modelled; each head is four boards with their own tints.
- A wooden bung on the forward bilge stave.
- Colours, ART-STYLE palette only (linear): `BarrelWood` = the palette's door timber (0.45, 0.33, 0.24) as the lightest stave, tints only
  darken/grey it; `BarrelHoop` = the palette's metal (0.14, 0.15, 0.16). Wood roughness 0.90, steel 0.45, metalness 0.
  `BarrelWood` is slot 0, the only tinted one (the Blender 5.2 exporter writes `COLOR_0` for the first slot only). No recolour hook.
- The 400-ray outward facing check passes (0 inverted).

### Wiring (data only)
`data/prop-models.js` `barrelWood`: `tags: ['yardClutter']`, `yardGroup: [1, 2]`, `collision: hull-from-mesh [0.70, 0.95, 0.71]`,
`knockable: { emptyKg: 50, fullKg: 264, shell: 'cylinder' }`. Mass: ~50 kg empty oak; full = 95 % of 225 L of water (214 kg), the drums'
convention. Nothing else changes: poi.js dressYard draws it from the pool, main.js `_updateOrnaments` makes it a sleeping body, debris.js hulls it.

### Proof
- `test/lawn-knock.mjs` (extended, its extraDeps carry the GLB): barrelWood is yard clutter, knockable over 50–264 kg, no fixed collider;
  load median 14 % full; the engine collider (thinned to 40 hull points, the GLB is past Box3D's 255-edge hull cap) spans the mesh bounds
  within 5 mm and the registry size within 2.2 mm; the hit table (20/40/60 km/h × empty/median/full) holds BUG-108's one-step rule.
- `test/fingerprint-world.mjs` before/after: only `seed11 origin story · poi` differs, and only in one farm's satellites (stripped of
  satellites, the poi output is identical). Every network/profiles/junctions/surface/carve/tiles/water/props hash is unchanged.

## Tracker
- [x] Model in the house style, ≥ ~1000 tris, real size, base-seated, forward −Z, faceted, no textures
- [x] Generator headless, writes into its own checkout, re-export byte-identical
- [x] In the `yardClutter` pool, knockable at a drawn load (data only)
- [x] lawn-knock covers it: body from its GLB, collider = mesh bounds, hit table
- [x] Render sheet + two in-game shots for the owner
- [ ] Owner's look: yes → land on main

## Decisions
- 2026-12-03, owner: "Same idea as the metal barrel or plastic drum i.e. rigid body upon hit. Should be one card to review the model and go straight into main."

## Links
- Render sheet (front, three-quarter, top, beside the steel drum and the plastic barrel): `wip/asset-95/render-sheet.png` (main checkout)
- In game, standing / knocked over: `wip/asset-95/ingame-standing.png`, `wip/asset-95/ingame-knocked.png` (main checkout)

## Files
`assets/models/barrel-wood.glb` · `assets/models/src/barrel-wood.py` · `assets/models/src/barrel-wood.blend` · `data/prop-models.js` ·
`test/lawn-knock.mjs` · `test/gates.mjs`

## Log
- 2026-12-03: built and wired on `land/asset-95-wooden-barrel`. lawn-knock green; fingerprint: only seed 11's farm yard changed (2 oak
  barrels in it). In game (seed 11 story): stands in the farm yard; a ~22 km/h hit sent it 10.9 m and left it on its side. First sheet showed
  sky through the seams (stepped seam bottoms left a slit); fixed by sharing the seam bottom. Unverified: the owner's eye.
