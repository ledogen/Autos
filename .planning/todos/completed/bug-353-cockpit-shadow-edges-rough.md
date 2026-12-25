---
id: BUG-353
type: bug
status: completed
severity: minor
opened: 2026-12-24
source: owner, 2026-12-24 — "In cockpit camera, the shadows right around the edges of the A-pillar and dashboard can have some rough edges. since theyre so close to the camera"
relates: FEAT-223, FEAT-425, BUG-344, DEC-895, src/vehicle-model.js
---
lane: CS

# BUG-353: Rough shadow edges on the A-pillar and dash in the cockpit view

## Next steps
None. The owner sees it in his next play copy; the GPU cost was not measured (see Description).

## Summary
In the cockpit view the sun leaked past the window edges as a sawtooth down the A-pillar, along the dash and over the visors, and
it crawled as the truck turned. The inside of the cab now takes no sun in that view, so there is no edge to be rough.

## Description
### Cause
- The near shadow map's texel is 2.6 cm on Normal and 2.0 cm on High. Half a meter from the eye that is about 40 screen pixels.
- The truck's glass casts into the map like the roof does. So the cab was meant to be all shade. The same poses drawn with a
  0.7 mm texel (map 8192 over 6 m) show it: no sun on the pillar's face or the dash, except hairlines through the few mm between a
  pane and its frame.
- What he saw was the coarse map missing that: lit teeth wherever the filter, or a hairline gap, reached past a pane.

### Fix
Inside the planes of the cab's four panes (read off the .glb's glass, moved 15 mm out to cover the pillars' trim) the truck's
shader drops both sun lights. Cockpit view only: in the other views the planes are switched off by their numbers. It replaces the
cabin's own zero shadow offset. A bias change cannot fix a texel's size, and a second near map was not needed.

Under a hill's shadow the cab no longer keeps the 40 % sun share the open ground keeps there (BUG-217): it is the same shade
everywhere. The Low tier has no sun shadows and is unchanged.

### Measure
2560x1440, scale 1, seed 6, sun at 9:00 and 17:00 (12:00 for some), headings 0 to 315 by 45 degrees. Pixels of the pillar and dash
(824 k in the mask) more than 12 levels off the same pose drawn with the 0.7 mm texel:

| Pose | Before | After |
|---|---|---|
| Normal 9:00, heading 0 | 33950 | 5667 |
| Normal 9:00, heading 45 | 96251 | 24809 |
| Normal 17:00, heading 225 | 104594 | 24779 |
| High 9:00, heading 0 | 26383 | 5643 |
| High 17:00, heading 225 | 77447 | 24703 |

What is left after is the hairlines and the lit sliver of the pillar's outer trim, which the fix shades on purpose, with straight edges.
Crawl, pixels that change on a 0.5 degree turn: Normal 9780 to 13 (9:00), 6648 to 11 (17:00); High 5327 to 226, 10844 to 233.

### Cost
No new light, shadow pass or program: 141 programs before and after the same run. The truck's shader gains four dot products and one
derivative. GPU time was not measured: the machine was too loaded for it to mean anything.

## Tracker
- [x] Reproduced at 2560x1440 on Normal and High
- [x] No stair-steps on the pillar or dash at any of the eight headings
- [x] Program count unchanged
- [ ] GPU cost measured on a quiet machine (not blocking)

## Open questions
- Real sun through the windows (a crisp lit patch that slides over the dash as the truck turns) is possible from the pane shapes,
  without a map. It is a new look, much brighter inside, so it was not taken here.

## Files
`src/vehicle-model.js`

## Log
- 2026-12-25: built and pictured on headless Chrome on a Mac. Gates light-states, vehicle-lamps, headlamp-near-field, dist-assets,
  antenna-teleport, privacy-scrub green. No smoke, no full suite (DEC-930). Not seen on the owner's card.
