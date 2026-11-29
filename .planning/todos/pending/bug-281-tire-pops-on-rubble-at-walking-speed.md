---
id: BUG-281
type: bug
status: open
severity: major
opened: 2026-11-28
source: owner, chat 2026-11-28 evening (boss prototype drive)
relates: FEAT-326, FEAT-340, src/suspension.js, src/physics.js, src/damage.js, DEC-531
---
lane: unplaced

# BUG-281: Tires pop on blast rubble at walking speed (strut closing at 17 m/s on a truck doing 2.3 m/s)

## Next steps
Reproduce headless from the log: seed 563656175, boss road, the rubble at (-3381, -4316) and (-6802, -7184). Find where the strut velocity comes from. Suspect: one ground probe per wheel reads a rock face as an instant height step, so the strut "closes" at a speed the truck never had. Report the complete model option (a tire that envelops an edge) beside any smaller fix; flag approximations.

## Summary
Owner: "I popped a second AT tire and I felt like I wasn't moving very quickly or it was a weird collision so look into that one if you have the physics resolution." Log `~/Downloads/autos-run-563656175-2026-11-29T02-23-10-702Z.jsonl`: corner 1, 3.0 m/s, rim strike (road) 124 kN vs 80 kN, strut 7.9 m/s, load 20 kN; corner 0, 2.3 m/s, 245 kN vs 80 kN, strut 17.2 m/s, load -415 N. Both all-terrain tires at 98-99 %. The other log (seed 1872706826) has an old tire at 37 % popping at 0.6 m/s on 5.4 kJ of pinch energy vs 2 kJ.

## Tracker
- [ ] Reproduced headless
- [ ] Where the strut speed comes from, named
- [ ] Fix or options for the owner

## Log
- 2026-11-28 — minted by the orchestrator from the owner's boss drive notes.
