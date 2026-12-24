---
id: DEC-882
status: standing
decided: 2026-12-24
area: roads
governs: FEAT-423, src/road-mesh.js, src/terrain.js, src/main.js, gravel, road shader, ground texture
supersedes:
---

# DEC-882: Gravel roads wear the driveways' and cuts' gravel, with the ruts kept

**Ruling.** Owner, note of 2026-12-24:

"Also, I think we need to work on that texture a little bit for the gravel roads. Reusing something similar to the bump mapped gravel like driveway or fill cut texture would probably look better than what we have now. I don't mind the tire ruts though"

As built: a gravel road is drawn with the terrain's own broken-rock maps, at the terrain's scale and in the cut banks' colour, no new colour. The two wheel paths stay, paler and half as rough. At its edge it breaks raggedly into what the verge is there: dirt on a fill, the same gravel in a cut. Dirt roads keep their look. On the Low quality tier, which has no maps, it is a flat colour.

**Why.** The owner's words. One gravel everywhere also means a road, its driveways and the banks beside it match.

**Replaces.** The chips and flat tones of a gravel road (FEAT-423 slice 2, the agent's). Not the art style's rule on models: this is ground.

**Source.** Owner's note v9yy, 2026-12-24.
