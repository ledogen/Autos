---
id: ASSET-115
type: asset
status: completed
severity: minor
opened: 2026-12-24
source: owner, 2026-12-24 — "Let's get an actual apple model going. It still looks like a potato."
relates: FEAT-122, FEAT-143, FEAT-250
---
lane: AM

# ASSET-115: The apple

## Next steps
None: the picture and the `.glb` ship.

## Summary
The apple borrowed the potato's thumbnail, and lay on the ground as a lunch bag when dropped. It now has its own
model: one thumbnail for the inventory and every shop shelf, one `.glb` for the ground.

## Description
Built and rendered by `assets/models/src/items.py` (`build_apple`), the same rig as every other item thumbnail.
600 tris, 4 materials, no texture, 81 x 80 x 91 mm with the stem and leaf. Under the ~1000 floor for cargo on purpose:
the silhouette (shoulders, two wells, five feet, stem, leaf) is complete at 20 sides, and more sides only smooth the facets.

## Tracker
- [x] Reads as an apple beside the potato at 64 px
- [x] `assets/items/apple.png`, 256 px, transparent, the shared rig
- [x] `assets/models/item-apple.glb` and its `PROP_MODELS` row, so a dropped apple is an apple
- [x] `ITEMS.apple` borrows no thumbnail

## Files
`assets/models/src/items.py` · `data/items.js` · `data/prop-models.js`

## Log
- 2026-12-25: built headless. Ray check from outside: 1 of 9,662 rays met a back face. Not seen in the running game (no browser run).
