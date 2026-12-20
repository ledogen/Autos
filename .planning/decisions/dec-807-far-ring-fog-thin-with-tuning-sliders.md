---
id: DEC-807
status: standing
decided: 2026-12-20
area: perf
governs: PERF-59, src/sky.js, src/main.js, fog, fog curve, FOG_PARAMS, far ring, skyFog
supersedes:
---
# DEC-807: Thin the fog over the far ring too, and give the fog simple tuning sliders
**Ruling.** Owner, card perf59-fog-look: "thin out the far ring fog too. the whole point of the far ring is we can see something
out far away and we're covering it all up with fog. Also just give me some basic tuning sliders for the fog. It could be fog
linearity, which is how thin it is near the player versus really far away. It could be nearing and faring densities. It'd be nice
to be able to control the color. It'd be nice to control its terminal opacity or ultimate opacity, which is just how much of the
faring I can see through all the fog. Give me some simple controls. Keep in mind that we do want to see the faring. The fog is all
one bland color and the game is a lot prettier when you're looking at terrain and it fills the entire field of vision. We want to
use the simplified terrain to help sell the vastness of it all."
So: the fog is one curve (sky.js FOG_PARAMS, debug panel "Fog" folder): near density, far density, linearity, max opacity (capped
below 1), and a tint over the sky-derived fog colour. Only the ring's last 10 % still closes to 100 %, to hide its cut-off edge.
**Why.** The far ring exists to show far land; the fog's edge term closed it to 100 % by the far trees' end and hid most of it.
**Replaces.** DEC-759's far half ("the edge term ramps from the far ring's inner edge to full where the far trees end, so the
canopy shell and the billboard → shell hand-off stay fogged about as before"). DEC-759's near half (thin near the player) stands.
**Source.** Card perf59-fog-look, 2026-12-20, owner's note. The ruling quotes the owner; the "So:" paragraph is the lane's reading.
