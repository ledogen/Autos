---
id: ASSET-104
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

# ASSET-104: Bird bath

## Next steps
Closed: the model shipped. Placing it is the DEC-837 placement lane's job; suggested tag: lawnFurniture.

## Summary
Cast concrete, two bodies: a fluted column and a loose scalloped bowl with water and a cast bird on the rim. The bowl stands on the column by its weight.

## Description
Row `birdBath, birdBathBowl` in `data/prop-models.js`, untagged. column 0.34 × 0.64 × 0.34 m, 656 tris; bowl 0.60 × 0.29 × 0.70 m, 636 tris. Mass 26 kg + 14 kg. Hull from the mesh, base-seated, forward −Z, flat colours, no textures.
Rebuild: `blender -b --python-exit-code 1 --python assets/models/src/knockables.py -- bird-bath-pedestal bird-bath-bowl`.

## Tracker
- [x] Model in the house style, real size, no inverted faces (1500-ray check)
- [x] Headless generator that writes into its own checkout
- [x] Registry row with mass, friction, bounce and collision
- [x] `test/lawn-knock.mjs` §9: hull builds, mass in range, stands still 2 s, struck and driven over

## Files
`assets/models/bird-bath-pedestal.glb` · `assets/models/bird-bath-bowl.glb` · `assets/models/src/knockables.py` · `data/prop-models.js` · `test/lawn-knock.mjs`

## Log
- 2026-12-23: built with the DEC-837 kit (ASSET-97..108). Unverified: the owner's eye, and in game (nothing places it yet).
