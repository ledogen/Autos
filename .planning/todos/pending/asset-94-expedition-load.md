---
id: ASSET-94
type: asset
status: open
severity: minor
opened: 2026-11-28
source: owner, chat 2026-11-28 evening (boss prototype drive)
relates: FEAT-326, DEC-532, ART-STYLE.md, ASSETS.md
---
lane: unplaced

Role: cargo (visible load, real mass).

# ASSET-94: Expedition load: a cluttered bed, tarp over the front half, crates at the tailgate

## Next steps
Owner look: the renders under Links, then on :3889 (take the boss run, or debug panel → Load Cargo → "Expedition load").
The `.glb` is committed on the PROTOTYPE branch `proto/feat-326-boss` only; it reaches main when the boss lands. Close on the owner's yes.

## Summary
Owner: "There's no load for the mission yet, I think we should build an asset which is a cluttered truck bed with a tarp stretched over the front half and various expedition supplies in crates near the tailgate." 300 kg real mass (DEC-532).

## Description
`assets/models/expedition-load.glb`, generator `assets/models/src/expedition-load.py` (headless: `Blender -b --python-exit-code 1
--python <it>`; a re-export is byte-identical). 3138 tris, 10 flat materials, no textures, faceted; 1.40 × 0.69 × 1.79 m (W × H × L).
- Built to the Ranger bed's own numbers (`data/vehicle-models.js` bed): wall to wall, AROUND the wheelhouses (`floorSeated`), the tarp
  lying on their tops; 2 cm behind the front wall, the rear 1.8 cm short of the tailgate.
- Front half: a blue tarp solved as a weighted membrane over a hidden pile (a crate with a case stacked on it, a lower crate with a duffel,
  a crate, a bucket and a bedroll between the wheelhouses), so each lump shows through and it sags between them; grommets on the rear hem;
  two orange ratchet straps over it to floor tie-downs at the bed walls. The pile under it is not modelled (no hidden triangles).
- Tailgate half: a long crate with a small crate on it, two olive jerry cans, a crate carrying a spool of orange det cord, and the crew's
  day box (galvanised, red lid, an orange 1.1 explosives diamond on the lid, back and side); two straps over the tailgate pair.
- Materials, all fixed (no recolour hook): Tarp, CrateWood, CrateBatten, MagRed, MagSteel, Steel, JerryGreen, CordOrange, Rope, Strap.
  Tarp and Strap are double-sided. Normals: 0 inverted (the generator's ray check). Facing proven from the glb: tarp at glTF z 0.03–0.96,
  crates 0.99–1.76 (forward = −Z).
- Mass: `data/freight.js` `expeditionLoad`, 300 kg (DEC-532's number, not counted off the model).

## Tracker
- [x] `assets/models/expedition-load.glb`
- [x] In the game: the boss run straps it at the take (FEAT-326)
- [ ] Owner look

## Decisions
- DEC-532: 300 kg, a tarp and crates.

## Links
- Renders (local, not committed): `wip/expedition-load/render-rear34.png`, `render-chase.png`, `render-side.png`; re-render with `wip/expedition-load/render.py`.

## Log
- 2026-11-28 — minted by the orchestrator from the owner's boss drive notes.
- 2026-11-29 — built (65b31041), wired into the boss take (94ab8164). Unverified: in game.
