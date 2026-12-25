---
id: ASSET-102
type: asset
status: closed
severity: minor
opened: 2026-12-23
closed: 2026-12-23
source: owner, DEC-837 — "physics objects to add more flavor to the world more lawn ornaments maybe some random cones and signs and barriers occasionally."
relates: DEC-837, DEC-405, DEC-114, DEC-115, data/prop-models.js, test/lawn-knock.mjs
---
lane: A1

Role: road furniture / yard clutter.

# ASSET-102: Old tire

## Next steps
Closed: the model shipped. Placing it is the DEC-837 placement lane's job; suggested tag: yardClutter, and the road-furniture pool.

## Summary
One worn 235/75R15 without a wheel, lying flat, open bead and tread blocks; the row's `stack` makes a pile of three loose bodies.

## Description
Row `oldTire` in `data/prop-models.js`, untagged. 0.72 × 0.23 × 0.72 m, 1344 tris, 2 materials. Mass 11 kg each. Hull from the mesh, base-seated, forward −Z, flat colours, no textures.
Rebuild: `blender -b --python-exit-code 1 --python assets/models/src/knockables.py -- old-tire`.

## Tracker
- [x] Model in the house style, real size, no inverted faces (1500-ray check)
- [x] Headless generator that writes into its own checkout
- [x] Registry row with mass, friction, bounce and collision
- [x] `test/lawn-knock.mjs` §9: hull builds, mass in range, stands still 2 s, struck and driven over

## Files
`assets/models/old-tire.glb` · `assets/models/src/knockables.py` · `data/prop-models.js` · `test/lawn-knock.mjs`

## Log
- 2026-12-23: built with the DEC-837 kit (ASSET-97..108). Unverified: the owner's eye, and in game (nothing places it yet).
