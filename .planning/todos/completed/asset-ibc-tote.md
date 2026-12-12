---
id: ASSET-75
type: asset
status: closed
severity: minor
opened: 2026-10-09
relates: FEAT-96 (freight — the job this rides in), ASSET-50 (water carboys — what this replaces), cargo.md (master cargo list)
---

# ASSET-75: IBC tote (caged bulk water tank)

## Next steps
Owner: look at the art board `.planning/dives/ASSET-75-ibc-tote.html` (ships as is / needs changes, the size, the tank). Close on "ships as is"; placement is FEAT-96's.

## Summary
**Cargo** — visible load, real mass, never a scoring axis (items.md §4). Freight: it rides
**strapped** to the bed (FEAT-96's weld). The water is the mass. A 1000 L caged IBC tote:
translucent white bottle in a galvanised square-tube cage on a black plastic pallet, `assets/models/ibc-tote.glb`.

## Description

### Provenance
Minted from the owner's review note on the 2026-10-09 overnight batch, scrapping the ASSET-50
carboys: *"I guess I don't know what a 'Carboy' is. I was referring to the large metal reinforced
plastic containers that hold 500 gallons."* That object is an **intermediate bulk container**
(IBC tote): a translucent white HDPE cube tank inside a galvanised steel tube cage on a pallet
base, with a screw cap on top and a valve at the bottom front. Standard sizes are 275 gal (1040 L)
and 330 gal (1250 L); nothing in the family is 500 gal, so model the 330.

### Request
One 330-gallon IBC tote, filled (a water line visible through the translucent tank a little
below the cap), strapped to the bed. The cage does the silhouette work: a lattice of horizontal
and vertical steel tubes around a bulging white cube, on a steel or plastic pallet base, with
the valve and cap as the only extra reads.

### Spec
| Field | Value |
|---|---|
| Tri budget | **~1500** (owner's floor from the 2026-10-09 review: ~1000 minimum for bed cargo; the cage lattice is where it goes) |
| Materials | flat colours per ART-STYLE.md, faceted; `ToteTank` translucent white, one clear material per rule 7 (alpha ~0.5, single-sided); `ToteCage` galvanised grey; `ToteBase` dark; `ToteCap` / `ToteValve` red or black |
| Real size | 1.2 × 1.0 m footprint, ~1.17 m tall (330 gal); tank bulges to the cage |
| Fits the bed | Ranger bed floor ≈ 1.8 m × 1.4 m; the footprint sits inside it with the valve facing −Z (tailgate) |
| Origin | base-seated, centred on the footprint |
| Forward | −Z (valve end) |
| Collision | box · `mass_kg: 1250 full` — **over the Ranger's payload**; the job is a *partly filled* tote, `mass_kg: 400–700`, and the water line should sit where that mass says it does |

### As built (2026-12-10)
| Field | Value |
|---|---|
| Tris | **1384** — ToteCage 776 · ToteTank 326 · ToteBase 210 · ToteCap 52 · Strap 20 |
| Size | 1.20 × 1.00 m pallet footprint, 1.16 m to the cage top, **1.17 m** over the cap; valve stands 4.5 cm proud of the −Z end; straps reach the bed walls (x ±0.70) |
| Materials | `ToteTank` (0.82, 0.83, 0.80) alpha **0.82** BLEND single-sided · `ToteCage` (0.20, 0.21, 0.22) · `ToteBase` near-black · `ToteCap` red (fill cap AND valve lever: the ticket's `ToteValve` merged into it, one draw call) · `Strap` (the freight kits'). Metalness 0, no textures. None recolourable |
| Origin / forward | base-seated, centred on the pallet; valve end = glTF −Z (Blender +Y), long axis along it |
| Collision | box 1.20 × 1.00 × 1.17 m; mass: ~60 kg tare, 400–700 kg as the job's partly filled tote (ticket) |
| Build | `blender -b --python-exit-code 1 --python assets/models/src/ibc-tote.py` (re-export byte-identical) |

Construction: 7 rings of 20 mm square tube swept round a chamfered rectangle, verticals half a tube proud
(5 per end face, 6 per side; the centre post on the valve end starts above the valve), 45° corner posts,
two top tubes either side of the cap, the galvanised ID plate on the valve face; a lofted bottle bulging
to the cage, its lowest band black (the pallet's moulded tray); 3 × 3 feet and three runners. Two straps
over the top ring to `BED_ANCHORS` (`freight.py` `hull_strap`).

### References (Wikimedia Commons; proportions, not detail)
1. [Intermediate bulk containers](https://commons.wikimedia.org/wiki/File:Intermediate_bulk_containers.jpg) — two totes on wood pallets, the cage and valve end
2. [Intermediate Bulk Container (fcm)](https://commons.wikimedia.org/wiki/File:Intermediate_Bulk_Container_(fcm).jpg) — valve face with the ID plate, red cap
3. [IBC on pallet](https://commons.wikimedia.org/wiki/File:IBC_on_pallet.jpg) — top tubes, cap
4. [Black IBC](https://commons.wikimedia.org/wiki/File:Black_IBC.jpg) — black plastic pallet, plate, valve
5. [Empty IBC](https://commons.wikimedia.org/wiki/File:Empty_IBC.jpg) — stacked rows, the black tray band
6. [8205 Plastic containers 03](https://commons.wikimedia.org/wiki/File:8205Plastic_containers_03.jpg) · 7. [04](https://commons.wikimedia.org/wiki/File:8205Plastic_containers_04.jpg) · 8. [05](https://commons.wikimedia.org/wiki/File:8205Plastic_containers_05.jpg) — yard stacks, cage grid count

Dimensions: Schütz MX 1000 spec sheet (1200 × 1000 × 1160 mm; cage welded galvanised tube) and Wikipedia
"Intermediate bulk container" (1000 L ≈ 1200 × 1000 × 1150 mm; 1250 L ≈ 1350 mm tall).

## Tracker
- [x] `assets/models/ibc-tote.glb` exported clean; sources in `assets/models/src/` (`ibc-tote.py` + `.blend`).
- [x] Cage lattice is geometry, tank reads translucent, valve and cap present. (Water line dropped: orchestrator brief 2026-12-10.)
- [x] Tri count ~1500 (1384); material names stable; straps double-sided and hugging the cage.
- [ ] Reads as what it is from the chase camera with the truck moving — owner's look (art board).

## Open questions
- Size: the ticket names the 330 gal tote but gives the 1000 L size (~1.17 m). A 330 gal is 1.35 m tall. Built at 1.17 m; recommend keeping it (it already stands above the cab roof).
- Tank opacity: the ticket's ~0.5 read as clear glass (art board pass 1); ships at 0.82. Recommend 0.82.

## Links
Art board: `.planning/dives/ASSET-75-ibc-tote.html`.

## Files
`assets/models/ibc-tote.glb` · `assets/models/src/ibc-tote.py` · `assets/models/src/ibc-tote.blend`

## Log
- 2026-12-10: built headless (Blender 5.2), 4 render passes (5 views + low view at 1200 px, beside barrel-plastic/drum-closed, in the Ranger bed); 1384 tris, ray normals 1/300 (a double-sided strap). Node GLTFLoader.parse load check PASS (seated, pallet centred, 1.0 × 1.2, valve on −Z, tank BLEND 0.82 front-side, strap double-sided, 0 textures). c4bef33d (model), 2a165ffb (board). Not placed in the game: FEAT-96.
- 2026-12-12 CLOSED: the .glb ships (owner art board 12-12: look "ships as is", "reads right in the bed", "keep 1000 L, 1.17 m tall", tank "0.82, no water line, is right"). Merged to main 23a1da1a. Placement is the cargo system's.
