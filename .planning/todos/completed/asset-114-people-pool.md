---
id: ASSET-114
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

# ASSET-114: The pool of twenty people

## Next steps
Closed: the model shipped. Standing it in the world is the DEC-836 placement lane's job.

## Summary
The twenty generated portrait faces as whole figures, each standing and waving: job givers, shopkeepers, the stranded driver, and the camp foreman (face `m7`, bald, grey beard, overalls, as on his card).

## Description
40 files, `person-m0-stand` to `person-f9-wave`: 871 to 1208 tris, 8 to 13 materials, 2.42 MB together. Heights 1.58 to 1.85 m.
Same recipe as the portrait: `people.py` reads `portraits.py` FACES, and `figureFor` picks by the same hash as `portraitUrl`. Solid and immovable for the alpha (a box in the row, no `knockable`). Origin at the feet, forward −Z, flat colours, no textures, no skeleton.
Rebuild: `blender -b --python-exit-code 1 --python assets/models/src/people.py`, with `-- <face>-<pose>` for one.

## Tracker
- [x] The person on the card, at real height, in the house style
- [x] Headless generator that writes into its own checkout; ray check for flipped faces
- [x] Row in `data/people.js` with collision
- [x] `test/dist-assets.mjs`: figure and portrait agree, 600 to 1500 triangles, feet on the ground, no texture

## Files
`assets/models/person-m*.glb` · `assets/models/person-f*.glb` · `assets/models/src/people.py` · `data/people.js`

## Log
- 2026-12-23: built and compared with the portraits on a rendered sheet. Unverified: the owner's eye, and in game (nothing places it yet).
