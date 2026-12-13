---
id: ASSET-16
type: asset
status: closed
severity: minor
opened: 2026-08-03
updated: 2026-12-10
blocked-by: FEAT-59
relates: FEAT-46, FEAT-21, FEAT-74, SM-1
---

# ASSET-16: Log cabin

**POI model** — a destination, not dressing. It anchors a zone (FEAT-46 lay-by pads / FEAT-21 POI
scatter) and gives lawn furniture (ASSET-01..08) something to belong to. A POI carries provenance:
whatever is scattered around it should read as *its* stuff.

## Next steps
Owner: look at the art board `.planning/dives/ASSET-16-log-cabin.html` (ships as is / needs changes).
On "ships as is" the ticket closes; placing it is FEAT-74 (POI pools), with the registry entry below.

## Summary
A one-room round-log cabin, built and exported: `assets/models/log-cabin.glb`, 2664 tris (budget 3500; reworked 12-12),
7 flat-colour materials, no images. Saddle-notched corners with proud log ends, chinking, logs up both
gables, a shake roof, an exterior stone chimney, a shed-roofed porch with log posts and a step on the
road side, a plank door, four-pane windows with the curtains drawn.

## Description

### Request (2026-08-03)
A single-room log cabin — notched log walls, shingled pitched roof, stone chimney, small covered
porch with a step. The archetypal destination of this whole set, and the strongest anchor for lawn
furniture: a cabin with a fire pit, a grill and a potted plant on the porch is a home.

### Spec as built
| Field | Value |
|---|---|
| Tris | **2284** (budget 2500): logs 852 · log ends + porch boards 412 · stone 412 · trim 372 · roof 176 · red 44 · chink 16 |
| Texture | **none** (see Decisions) |
| Size | crib 7.0 × 4.6 m on the wall centrelines (log ends 7.76 × 5.36); eave 3.12 m, ridge 5.0 m, roof 33°; overall 8.59 (X) × 5.65 (Y, chimney cap) × 7.35 (Z) m |
| Origin | base-seated (y = 0 at the foundation's foot), centred on the crib, like `cottage-porch`; the porch, step and chimney reach past it |
| Forward | −Z: the porch and door face −Z (load check: the door sits at z −2.43) |
| Ridge | along X, so the 8 m length lies along the road on a 14 × 8 lay-by |

### Materials (one mesh; none recolourable, no `palette`)
`CabinLog` honey-brown logs and porch posts · `CabinLogEnd` sawn end grain, porch deck and step ·
`CabinChink` lime chinking (the wall core between the courses) · `CabinRoof` weathered shakes ·
`CabinStone` chimney and foundation · `CabinTrim` window and door casings, muntins ·
`CabinRed` the door and the drawn curtains (the one warm accent). Metalness 0 throughout.

### How it is built
`assets/models/src/log-cabin.py` (headless: `blender -b --python-exit-code 1 --python
assets/models/src/log-cabin.py -- export`; paths from `__file__`). Logs are hexagonal prisms, flats up,
so flat shading lights each course's upper face and darkens its lower one; the 3 cm gap between the
flats shows the chink core. Eave walls sit on whole courses and gable walls half a course up, so at
each corner the logs cross and interpenetrate: that IS the saddle notch. Each log end's overhang
varies ±6 cm by a fixed hash. Openings cut the courses and casings cover the cut ends; the door does
not open and the windows show closed curtains (ART-STYLE rule 7), so there is no interior.

### Collision (registry entry for whoever places it, FEAT-74)
Model-local three.js axes (forward −Z). The stone step and the stack above the firebox are left out.
```js
  // ASSET-16 — the LOG CABIN, 2284 tris, 7 materials, no images. Built by assets/models/src/log-cabin.py.
  // NO ENTERABLE DOOR and no interior: never plan a mission around going inside.
  //   seat 0.71: the back eave 0.30 m inside the pad's back edge, the step 0.35 m inside its road edge.
  logCabin: {
    url: 'assets/models/log-cabin.glb',
    collision: {
      shape: 'box', size: [8.59, 5.65, 7.35],
      boxes: [
        { c: [0, 1.56, 0], s: [7.76, 3.12, 5.36] },        // log crib, to the eave
        { c: [0, 0.25, -3.225], s: [6.6, 0.5, 1.55] },     // porch deck
        { c: [4.0, 0.95, 0], s: [0.9, 1.9, 1.6] },         // chimney firebox
      ],
    },
    seat: 0.71,
  },
```

### References (Wikimedia Commons; third-party, kept only in `wip/log-cabin/ref/`, never committed)
1. John Oliver Cabin, Cades Cove — https://commons.wikimedia.org/wiki/File:John_Oliver_Cabin,_Cades_Cove.jpg (stone gable chimney, shake roof, porch)
2. Carter Shields Log Cabin, front and side — https://commons.wikimedia.org/wiki/File:Carter_Shields_Log_Cabin_Front_%26_Side_-_Cades_Cove,_Great_Smoky_Mountains_National_Park_-_July_8,_2014.jpg (eave porch on posts, chinking)
3. Carter Shields Log Cabin, rear and side — https://commons.wikimedia.org/wiki/File:Carter_Shields_Log_Cabin_Rear_%26_Side_-_Cades_Cove,_Great_Smoky_Mountains_National_Park_-_July_8,_2014.jpg (exterior fieldstone chimney)
4. Lockhart Ranch Homestead Cabin, MT — https://commons.wikimedia.org/wiki/File:Lockhart_Ranch_Homestead_Cabin_MT_NPS.jpg (round logs, proud corner ends)
5. Log cabin with shake roof, Snohomish County, ca 1911 — https://commons.wikimedia.org/wiki/File:Log_cabin_with_shake_roof_and_woman_on_porch,_Snohomish_County,_ca_1911_(PICKETT_56).jpeg
6. Ephraim and Minerva Bales Log Cabin, GSMNP — https://commons.wikimedia.org/wiki/File:The_Ephraim_and_Minerva_Bales_Log_Cabin_-_GSMNP_-_April_18,_2014.jpg
7. HABS, Bowe Ranch one-room cabin, corner notch detail — https://commons.wikimedia.org/wiki/File:One-room_log_cabin._Detail_of_wall_corner_showing_V-notching_on_round_logs._-_William_and_Lucina_Bowe_Ranch,_One-Room_Log_Cabin,_100_feet_southwest_of_House,_Melrose,_Silver_HABS_MONT,47-MEL.V,1L-4.tif
8. HABS, Holzwarth Homestead Cabin, CO — https://commons.wikimedia.org/wiki/File:Holzwarth_Homestead_Cabin,_viewing_southwest._-_Holzwarth_Trout_Lodge,_The_Holzwarth_Homestead_Cabin,_Trail_Ridge_Road,_Grand_Lake,_Grand_County,_CO_HABS_COLO,25-GRLK.V,1E-1.tif (round logs, white-cased windows, porch)

## Tracker
- [x] `assets/models/log-cabin.glb` exists, export-clean under `ASSETS.md` settings (no Draco/KTX2, +Y up)
- [x] Sources committed: `assets/models/src/log-cabin.blend` + `log-cabin.py`; re-export byte-identical
- [x] No texture (ART-STYLE rule 1); tri count 2284 ≤ 2500; material names stable
- [x] 0 / 6963 inverted ray-cast first hits; node `GLTFLoader.parse` load check PASS (seat, forward, budget)
- [x] Quality loop: 4 passes, 6–8 views each, against the references, trailer-home-a and cottage-porch
- [x] Reads from 60 m and from the porch (art board section 2)
- [ ] Owner look: the art board
- [ ] Loads and places in-world through FEAT-59 — FEAT-74's job (registry entry above)

## Decisions
- 2026-12-10, lane: built with flat colours and **no texture**, against this ticket's original
  "one albedo 2048×1024" line. ART-STYLE.md rule 1 (after this ticket was written) says detail is geometry,
  never a map; the logs, notches, shakes, stone courses and windows are all geometry inside the budget.
- 2026-12-10, lane: centred on the crib, not on the bounding box (the `cottage-porch` convention), and the
  ridge runs along X so the 8 m length lies along the road. The old `dims: [6.0, 5.0, 8.0]` collision line
  is replaced by the three-box entry above.

## Open questions
- The art board (`.planning/dives/ASSET-16-log-cabin.html`): ships as is, or what to change.

## Links
Art board: `.planning/dives/ASSET-16-log-cabin.html`.

## Files
`assets/models/log-cabin.glb` · `assets/models/src/log-cabin.py` · `assets/models/src/log-cabin.blend`

## Log
- 2026-12-12: rework on land/asset-16-rework for the 12-11 art-board notes. Per-log roll (+-12 deg), twist (8 deg),
  yaw/sag drift (jit-seeded); deck = 21 gapped boards, step = 8, 3 tones (2 new materials, 9 total). 2664 tris, 0 images,
  same size/origin/forward, facing 0/6961, load check PASS, byte-identical re-export. Board v2 section 0. Awaiting owner look.
- 2026-12-10: built 141ef916, ad6894a2 (land/asset-cabin). 2284 tris, 7 materials, 0 images; facing 0/6963;
  load check PASS; byte-identical re-export. Art board 2bb38e12. Not verified: in-game look (no browser run,
  DEC-630) and placement (FEAT-74). No registry entry added (placement is not this ticket).
- 2026-12-12: owner art board (12-11): look "needs changes": "each log needs random rotation. the deck is too monotone, needs planks or something to break it up. same with the step". Queued for a rework pass.
- 2026-12-13: CLOSED: the owner's board answered "ships as is" (look, scale, passes); the .glb landed on main (a2996cbb). Placement stays with its role's placement ticket.
