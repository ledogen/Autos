---
id: FEAT-106
type: feature
status: open
severity: minor
opened: 2026-10-10
source: owner, 2026-10-10 — "scaffold a new feature which would be road damage … a pothole generator and … cosmetic cracks, some of which will be asphalt filled … I want potholes to be dangerous enough that a player considers avoiding them whenever they see them and tries to evaluate how bad they are in a split second decision. It's important that this feature does not add a lot of performance overhead."
relates: FEAT-423, FEAT-70, FEAT-93, src/road-carve.js, src/road-quality.js, src/road-mesh.js
---
lane: unplaced

# FEAT-106: Potholes with real geometry

## Next steps
Built as DEC-846 under FEAT-423 (sizes and the drive table there). Left: the open question below, a drive, and the rename.

## Summary
Old asphalt gets potholes you see, judge and steer round. DEC-838 (2026-12-23) asks for "the potholes with geometry", so a
hole is a dent in the drawn road, in the road's collider and in the formula the wheels read, all the same shape.

## Description
Rewritten 2026-12-23 for DEC-838. The first version of this ticket painted the deep holes on as decals (flat pictures laid on
the road) and let the body pass over them. DEC-838 replaces that. The first version also said par already slows down on bad
asphalt; it does not: nothing in `src/par.js` reads `roadQuality`.

### What exists today
- `roadQuality` (`src/road-quality.js`): one random value per 500 m of each road. Under 0.33 is old asphalt.
- `potholeNoise` (`src/road-carve.js`) is not potholes. It is a smooth waviness, up to ±4 cm on the worst asphalt.
- Cracks, tar lines, patches and the ragged edge: drawn in the ribbon shader (FEAT-423 slice 1). No physics.

### Placement
- A pure function of the world seed, the road's key and the distance along it, so the same hole is in the same spot whatever the
  streaming window. Never saved (SM-INV-12, cold generation).
- Old asphalt only, in the wheel paths (about 0.9 m either side of the lane's middle), up to 6 per 100 m.
- None on junction pads, in tunnels or on gravel and dirt roads.

### Shape
- 5 to 12 cm deep, 0.5 to 1.0 m across, a flat floor and steep walls made of flat facets whose edges fall on mesh rows. Then the
  formula, the drawn triangles and the collider agree exactly (DEC-069).
- That takes 4 to 6 extra rows at each hole and columns about 0.6 m apart there, roughly 200 triangles a hole.
- The finer columns must still weld to junction pads (DEC-068), so no hole within a few metres of one.

### What a hole does, measured (scoping report, 2026-12-23)
Up to 15 cm deep and 1.2 m long, at up to 110 km/h, neither the rim nor the bump stop is touched (peak tire load 12 to 17 kN). A
hole that size is felt and seen, not paid for. The danger the owner asked for in October needs 25 cm holes, a washed-out hole on a
dirt road, say. No pothole rule goes into `src/damage.js`: the lever is the hole's size.

## Tracker
- [x] Cracks, sealed or open per 500 m stretch, on aged and old asphalt; none on new (FEAT-423 slice 1).
- [x] Same seed, same holes, whatever the streaming window (gate).
- [x] Drawn, collider and felt heights agree within 3 mm inside a hole (gate).
- [x] New asphalt unchanged, aged asphalt gets a few (DEC-846); no gaps in the mesh.
- [x] The left-wheels-over-a-hole table above, as a gate.
- [x] Tile build time: worst case measured before and after.
- [ ] A hole reads as a hole at 30 m from the chase camera (screenshot).
- [ ] `potholeNoise` renamed to what it is.

## Decisions
- 2026-12-23, owner (DEC-838): "the potholes with geometry".

## Open questions
- Should any hole be deep enough to cost the player something? The October request says dangerous; the measurements say an ordinary
  hole is harmless to this truck.

## Files
`src/road-carve.js` · `src/road.js` · `src/road-mesh.js` · `src/terrain-physics.js`

## Log
- 2026-12-23: potholes built by lane PH to DEC-846, which replaces the Placement and Shape sections above where they differ.
- 2026-12-23: rewritten for DEC-838; cracks half delivered by FEAT-423 slice 1.
