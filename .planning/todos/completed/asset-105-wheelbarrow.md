---
id: ASSET-105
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

# ASSET-105: Wheelbarrow

## Next steps
Closed: the model shipped. Placing it is the DEC-837 placement lane's job; suggested tag: lawnFurniture, and yardClutter.

## Summary
Contractor's barrow on its wheel and legs: folded tray with a rolled rim, ash handles, tube legs. Tray recolours green, barn red or blue.

## Description
Row `wheelbarrow` in `data/prop-models.js`, untagged. 0.70 × 0.74 × 1.61 m, 1040 tris, 5 materials. Mass 17 kg. Hull from the mesh, base-seated, forward −Z, flat colours, no textures.
Rebuild: `blender -b --python-exit-code 1 --python assets/models/src/knockables.py -- wheelbarrow`.

## Tracker
- [x] Model in the house style, real size, no inverted faces (1500-ray check)
- [x] Headless generator that writes into its own checkout
- [x] Registry row with mass, friction, bounce and collision
- [x] `test/lawn-knock.mjs` §9: hull builds, mass in range, stands still 2 s, struck and driven over

## Files
`assets/models/wheelbarrow.glb` · `assets/models/src/knockables.py` · `data/prop-models.js` · `test/lawn-knock.mjs`

## Log
- 2026-12-23: built with the DEC-837 kit (ASSET-97..108). Unverified: the owner's eye, and in game (nothing places it yet).
