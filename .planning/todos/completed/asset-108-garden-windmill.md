---
id: ASSET-108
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

# ASSET-108: Garden windmill

## Next steps
Closed: the model shipped. Placing it is the DEC-837 placement lane's job; suggested tag: lawnFurniture.

## Summary
Knee-high lawn ornament: lapped octagonal tower, blue gallery, door and windows, red cap, four lattice sails. The sails do not turn.

## Description
Row `gardenWindmill` in `data/prop-models.js`, untagged. 0.56 × 0.93 × 0.40 m, 1384 tris, 5 materials. Mass 6 kg. Hull from the mesh, base-seated, forward −Z, flat colours, no textures.
Rebuild: `blender -b --python-exit-code 1 --python assets/models/src/knockables.py -- garden-windmill`.

## Tracker
- [x] Model in the house style, real size, no inverted faces (1500-ray check)
- [x] Headless generator that writes into its own checkout
- [x] Registry row with mass, friction, bounce and collision
- [x] `test/lawn-knock.mjs` §9: hull builds, mass in range, stands still 2 s, struck and driven over

## Files
`assets/models/garden-windmill.glb` · `assets/models/src/knockables.py` · `data/prop-models.js` · `test/lawn-knock.mjs`

## Log
- 2026-12-23: built with the DEC-837 kit (ASSET-97..108). Unverified: the owner's eye, and in game (nothing places it yet).
