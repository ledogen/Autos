---
id: ASSET-106
type: asset
status: closed
severity: minor
opened: 2026-12-23
closed: 2026-12-23
source: owner, DEC-837 — "physics objects to add more flavor to the world more lawn ornaments maybe some random cones and signs and barriers occasionally."
relates: DEC-837, DEC-405, DEC-114, DEC-115, data/prop-models.js, test/lawn-knock.mjs
---
lane: A1

Role: lawn furniture.

# ASSET-106: Trash can with a loose lid

## Next steps
Closed: the model shipped. Placing it is the DEC-837 placement lane's job; suggested tag: lawnFurniture.

## Summary
31 gal galvanized can, two bodies: fluted wall, hoops, bail handles, a full black bag that shows when the lid comes off.

## Description
Row `trashCan, trashCanLid` in `data/prop-models.js`, untagged. can 0.62 × 0.68 × 0.53 m, 1704 tris; lid 0.57 × 0.13 × 0.57 m, 760 tris. Mass 5 kg empty to 25 kg full; lid 1.2 kg. Hull from the mesh, base-seated, forward −Z, flat colours, no textures.
Rebuild: `blender -b --python-exit-code 1 --python assets/models/src/knockables.py -- trash-can trash-can-lid`.

## Tracker
- [x] Model in the house style, real size, no inverted faces (1500-ray check)
- [x] Headless generator that writes into its own checkout
- [x] Registry row with mass, friction, bounce and collision
- [x] `test/lawn-knock.mjs` §9: hull builds, mass in range, stands still 2 s, struck and driven over

## Files
`assets/models/trash-can.glb` · `assets/models/trash-can-lid.glb` · `assets/models/src/knockables.py` · `data/prop-models.js` · `test/lawn-knock.mjs`

## Log
- 2026-12-23: built with the DEC-837 kit (ASSET-97..108). Unverified: the owner's eye, and in game (nothing places it yet).
