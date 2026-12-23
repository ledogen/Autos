---
id: ASSET-109
type: asset
status: closed
severity: minor
opened: 2026-12-23
closed: 2026-12-23
source: owner, DEC-836 — "low poly people sure"
relates: DEC-836, DEC-832, DEC-115, FEAT-400, data/people.js, src/portraits.js
---
lane: PE1

Role: people (static figures; none of the five existing asset roles).

# ASSET-109: Mom, the figure

## Next steps
Closed: the model shipped. Standing it in the world is the DEC-836 placement lane's job.

## Summary
Brown bob, red reading glasses, mustard cardigan over cream, a white apron with a red band, denim skirt. Stands with a hand on her hip, or waves.

## Description
Meant for her door.
- `person-mom-stand`: 0.71 × 1.64 × 0.44 m (w × h × d), 1130 tris, 12 materials, 67 kB
- `person-mom-wave`: 0.73 × 1.84 × 0.44 m (w × h × d), 1154 tris, 12 materials, 69 kB
Same recipe as the portrait: `people.py` reads `portraits.py` FACES, and `figureFor` picks by the same hash as `portraitUrl`. Solid and immovable for the alpha (a box in the row, no `knockable`). Origin at the feet, forward −Z, flat colours, no textures, no skeleton.
Rebuild: `blender -b --python-exit-code 1 --python assets/models/src/people.py`, with `-- <face>-<pose>` for one.

## Tracker
- [x] The person on the card, at real height, in the house style
- [x] Headless generator that writes into its own checkout; ray check for flipped faces
- [x] Row in `data/people.js` with collision
- [x] `test/dist-assets.mjs`: figure and portrait agree, 600 to 1500 triangles, feet on the ground, no texture

## Files
`assets/models/person-mom-stand.glb` · `assets/models/person-mom-wave.glb` · `assets/models/src/people.py` · `data/people.js`

## Log
- 2026-12-23: built and compared with the portraits on a rendered sheet. Unverified: the owner's eye, and in game (nothing places it yet).
