---
id: FEAT-415
type: feature
status: open
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "we def need to show the player where to park ... zone marking is a necessary evil for casual players ... we have a cyan or green version of this that looks much better already"
relates: FEAT-414, FEAT-404, FEAT-400
---
lane: Opus (world render) + Sonnet, UI/text

# FEAT-415: Where to park: painted spot / zone marking for mission circles and pump spaces

## Next steps
Do after FEAT-414 picks a look (zones may reuse it). Use the existing cyan/green marker if it is better than the orange box.

## Summary
Show the player where to stop: the orange translucent box in the trailer yard is the wrong marker; parking for Mom's, "leave the circle to start the mission" and gas pump spaces all need one consistent visible mark.

## Description
Sources: the art-pass artifact [link removed] and owed card artpass-5k (fix 5, direction A); .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets) [where-to-park].

Owner: "we could just do a painted spot but consider that we have 'leave the circle to start the mission' and gas pump spaces too. ... maybe we can reuse the aforementioned 'wind effect' for this or just make it slightly better. i feel like we have a cyan or green version of this that looks much better already."
Finding: Mom's card fires 440 ft out and no marked spot can be seen; a parked truck still reads "70 ft Drive to Mom's"; at Larry's the job pays before arrival and the objective stays with no word to park. Two quit on this in run 5b.
Also the objective should say "park" when the truck has arrived and not stopped.

## Tracker
- [ ] One zone mark (painted spot, or wind effect) for park / leave-the-circle / pump spaces — wind curtain built behind the FEAT-414 switch; owner picks
- [ ] Orange box in the trailer yard removed or made a real marker
- [ ] Objective changes (or nudges) when the truck is in the spot but not parked

## Links
the art-pass artifact [link removed] and owed card artpass-5k

## Files
src/zones*.js · src/poi*.js · src/mission*.js

## Log
- 2026-12-22 lane P5 (audit frames 03/24/31/54/58/88/90; DEC-810 rule 3, the look of DEC-753 unchanged): the curtains' strands fade out between 6.5 and 3.5 m from the camera (was 3 to 1.5) and, in front of the truck, wherever the sight line to them passes within 1.7 to 1.1 m of its long axis, so they frame the zone and never slice the truck or the lens.
- 2026-12-17 lane f414 (shared with FEAT-414): the zone curtains (orange park spot, blue pump, green start circle, green paper halo) take the same switch: flat = today's curtain, wind = strands rising round the wall in the zone's own colour (`wind-trail.js` patchCurtain). The marker choice, the orange-box question and the "park" objective text are still open.
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-21 — cut to Later under ship mode (DEC-810 rule 5): post-alpha polish.
