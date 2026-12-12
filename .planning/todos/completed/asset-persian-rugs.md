---
id: ASSET-58
type: asset
status: closed
severity: minor
opened: 2026-10-06
relates: FEAT-96 (freight — the job this rides in), cargo.md (master cargo list), DEC-114
---

# ASSET-58: Persian rugs, rolled

**Cargo** — visible load, real mass, never a scoring axis (items.md §4). It rides **strapped** to
the bed (FEAT-96's weld), so it never moves relative to the truck. Freight is durable: its job is
the mass, which loads the rear springs, raises the centre of gravity and lengthens braking. The
player sees it in the mirror for the whole job, so the silhouette has to say what it is from the
chase camera.

## Next steps
Owner: look at the art board (`.planning/dives/ASSET-58-persian-rugs.html`) and answer the look and the mass. The
ticket closes when the owner passes the look; placement (a `data/prop-models.js` entry, FEAT-96) is not this ticket.

## Summary
Three Persian rugs rolled and tied with twine, two on the floor and one nested on top, riding out over the lowered
tailgate. Built: `assets/models/persian-rugs.glb`, 2244 tris, 2 materials, no textures. Waiting on the owner's look.

## Description

### Request
One or two large rugs rolled up and tied, the ends showing a coloured border pattern as **flat-coloured geometry rings**,
not a texture (ART-STYLE). Light, but valuable. (The lane brief asked for a bundle of 2–3; built as 3.)

### Spec

| Field | Value |
|---|---|
| Tri budget | ~~≤200~~ → **≤ 2300** (DEC-114: ~1000 is the floor for anything in the bed; the ≤200 predates it) |
| Materials | flat colours per ART-STYLE.md, faceted |
| Real size | rolls ~2.7 m long, ~0.35 m diameter |
| Fits the bed | longer than the 1.8 m bed floor: it rides on the **lowered tailgate**, ≤ 1.4 m wide |
| Origin | base-seated, centred on the footprint |
| Forward | −Z |
| Collision | box (per roll) · `mass_kg: 30–60 per roll` (see Open questions) |

### As built (2026-12-10)
- **Size** 0.663 × 0.547 × 2.902 m (x, y, z in glTF, fringe included). Rolls 2.70 / 2.62 / 2.76 m long,
  0.34 / 0.33 / 0.30 m across, sagged to 0.93 of that in height under their own weight.
- **Tris** 2244: RugWool 2028, RugFringe 216. Evaluated through the depsgraph; 0 inverted faces of 378 rays.
- **Materials** `RugWool` (every rug colour and the twine as `COLOR_0` vertex tint, authored at the lightest colour,
  antique ivory: one draw call) · `RugFringe` (doubleSided, an open sheet). Nothing recolourable.
- **Construction.** Each roll is an Archimedean spiral in section (4 turns round a hollow core), so the outer flap ends
  in a real step and the end face is the spiral of layers, drawn in the field colour with a dark gap line. Rolled from a
  long edge, so the fringe stands off both roll ends (a drooping zigzag collar), the end borders wrap the roll near each
  end, and the side border runs beside the flap. Two rolls telescope a few cm at one end. Field motifs are low-contrast
  staggered quads. Rugs: red Heriz (navy border), navy Kashan (red border, gold guard), camel Hamadan (navy border).
- **Collision boxes, one per roll** (glTF metres, centre then size x × y × z):
  roll 0 (−0.157, 0.157, −0.024) 0.340 × 0.316 × 2.700 ·
  roll 1 (+0.178, 0.153, −0.074) 0.330 × 0.307 × 2.620 ·
  roll 2 (+0.019, 0.406, +0.006) 0.300 × 0.279 × 2.760. The generator prints these every run.
- **Honest mass.** About 4 turns at this diameter means each rug is about 2.7 × 2.5 m (≈ 6.5 m²); hand-knotted wool is
  about 3 kg/m², so about 20 kg a roll and 60 kg the bundle.

### References (2026-12-10)
Viewed (Wikimedia Commons): [Isfahan carpet bazaar, stacked and rolled](https://commons.wikimedia.org/wiki/File:Carpet_bazzar.JPG) ·
[Tolkuchka Bazaar, a rolled rug showing its back](https://commons.wikimedia.org/wiki/File:Tolkuchka_Bazaar_in_Ashgabat.jpg) ·
[a carpet trader's wall, the palette](https://commons.wikimedia.org/wiki/File:Carpet-Trader.jpg) ·
[carpets on display, Isfahan: borders and fringe](https://commons.wikimedia.org/wiki/File:Carpets_on_Display_-_Isfahan_-_Iran_(7432952844)_(2).jpg) ·
[Tabriz carpet bazaar, a rug bundle carried](https://commons.wikimedia.org/wiki/File:Carpet_Bazaar_of_Tabriz.JPG).
Cited from search, not downloaded (licensed stock):
[a truck carrying rolls of Persian rugs, Isfahan](https://www.dreamstime.com/isfahan-iran-november-truck-carries-rolls-traditional-persian-rugs-truck-carries-rolls-traditional-persian-rugs-image186362482) ·
[rolls of Persian carpets, Iran](https://www.alamy.com/stock-photo/persian-rug.html) ·
[Persian carpet rolls](https://www.shutterstock.com/search/persian-carpet-roll).
Read from them: rugs are rolled pile-in (the skin is the back: same pattern, flatter), the palette is madder red, indigo,
ivory, saffron, and the flap edge and the spiral are what say "rolled".

## Tracker
- [x] `assets/models/persian-rugs.glb` exported clean; sources in `assets/models/src/` (`persian-rugs.py` + `.blend`)
- [x] Tri count within budget (2244 ≤ 2300, DEC-114); material names stable (`RugWool`, `RugFringe`)
- [x] Load check: node `GLTFLoader.parse` PASS (seated, centred, rolls along Z, 0 textures, COLOR_0 kept)
- [ ] Reads as what it is from the chase camera with the truck moving (owner's look; a still chase render is on the board)
- [ ] Owner passes the look

## Decisions
- 2026-12-10, agent under DEC-114: tri budget raised from ≤200 to ≤2300; DEC-114 (2026-10-09) is newer than the ticket and wins.

## Open questions
- Mass per roll: the ticket's 30–60 kg, or the honest wool number, about 20 kg? Recommendation: 20 kg.

## Links
Art board: `.planning/dives/ASSET-58-persian-rugs.html` (renders `ASSET-58-persian-rugs-*.jpg` beside it).

## Files
`assets/models/persian-rugs.glb` · `assets/models/src/persian-rugs.py` · `assets/models/src/persian-rugs.blend`

## Log
- 2026-12-10: built headless (Blender 5.2), 4 render passes at 1200 px against the references, lumber-bundle.glb and
  large-crate.glb, and in ranger.glb's bed (gate cut out, stand-in wheels). 2244 tris, 0 inverted, load check PASS.
  Not verified: in-game look (no Chrome per DEC-630); placement is FEAT-96's.
- 2026-12-12 CLOSED: the .glb ships (owner art board 12-11: look "ships as is"; mass: keep 30–60, "30kg" — the cargo's mass is 30 kg). Merged to main 045180c6. Placement is the cargo system's.
