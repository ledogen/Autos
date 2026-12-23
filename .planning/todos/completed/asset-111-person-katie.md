---
id: ASSET-111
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

# ASSET-111: Katie, the figure

## Next steps
Closed: the model shipped. Standing it in the world is the DEC-836 placement lane's job.

## Summary
Ginger ponytail, freckles, olive jacket, jeans. Sits on the ground with her arms over her knees, or stands with a hand on her hip.

## Description
Meant for the picnic fire.
- `person-katie-sit`: 0.67 × 0.92 × 0.84 m (w × h × d), 968 tris, 11 materials, 58 kB
- `person-katie-stand`: 0.71 × 1.68 × 0.36 m (w × h × d), 952 tris, 11 materials, 57 kB
Same recipe as the portrait: `people.py` reads `portraits.py` FACES, and `figureFor` picks by the same hash as `portraitUrl`. Solid and immovable for the alpha (a box in the row, no `knockable`). Origin at the feet, forward −Z, flat colours, no textures, no skeleton.
Rebuild: `blender -b --python-exit-code 1 --python assets/models/src/people.py`, with `-- <face>-<pose>` for one.

## Tracker
- [x] The person on the card, at real height, in the house style
- [x] Headless generator that writes into its own checkout; ray check for flipped faces
- [x] Row in `data/people.js` with collision
- [x] `test/dist-assets.mjs`: figure and portrait agree, 600 to 1500 triangles, feet on the ground, no texture

## Files
`assets/models/person-katie-sit.glb` · `assets/models/person-katie-stand.glb` · `assets/models/src/people.py` · `data/people.js`

## Log
- 2026-12-23: built and compared with the portraits on a rendered sheet. Unverified: the owner's eye, and in game (nothing places it yet).
