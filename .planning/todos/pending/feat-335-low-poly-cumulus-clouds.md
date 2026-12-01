---
id: FEAT-335
type: feature
status: open
severity: minor
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: src/sky.js, ART-STYLE.md
---
lane: unplaced

# FEAT-335: Low-poly cumulus clouds

## Next steps
A lane agent builds it on `land/feat-335-clouds` for the owner's look.

## Summary
Owner: "id like to add clouds. they should be cumulus style, opaque, low poly almost cartoonish. The look I desire has them as an actual model in the world and is repeated forever until the horizon, but there should be a trick we can use to get them in the game with very little performance overhead. Ideally, there is no obvious pattern. They should occur in a relatively narrow altitude band"

## Tracker
- [ ] Clouds as real geometry out to the horizon, in a narrow altitude band, no visible repeat
- [ ] Cost measured (draw calls, triangles, frame time) on the bench
- [ ] Owner look

## Open questions
- Altitude band, cover, size range, drift with the wind, shadows on the ground: agent [DEFAULT]s, the owner tunes from sliders.

## Log
- 2026-11-28 — minted from the inbox note.
- 2026-11-30 — owner (second look): 'good enough to land. the bottoms of the clouds are flat though, probably a modeling artifact... you could possibly flip the models if theyre vertically symmetrical otherwise just finish modeling the bottoms'. Land, then fix the bottoms.
