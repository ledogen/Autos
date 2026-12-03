---
id: BUG-298
type: bug
status: closed
severity: minor
opened: 2026-12-02
source: BUG-292 census (lane agent, 2026-12-02)
relates: BUG-292, src/road.js, test/vertex-step-census.mjs
---
lane: unplaced

# BUG-298: The wheel deck reads 15 cm low for about 1 m near a junction apron

## Next steps
**Measured 2026-12-02: no hole in the road. The census put its wheel past the drawn edge.** Owner's pick (orchestrator relays):
1. Close BUG-298 as a second census-frame artifact; land `land/bug-298-deck-drop` (test only: the census frame fix + a self-check). Recommended.
2. Or keep it open: there is nothing in `src/` to cure.

## Summary
The corrected census (`node test/vertex-step-census.mjs`) found 28 points in 492.6 km over 12 random seeds where the
wheel deck drops by 14.9 to 15.1 cm, which equals `roadClearanceMargin`. One site checked: seed 3167574237, run
`g:-698084,-2036553,-1:-1,-3,2` at 40.6 m, lateral offset -3.215 m, near a junction apron. There the deck reads the
road top minus 0.15 m for about 1 m.

**Cause: the census frame, not the deck.** All 28 sites lie in BUG-53 departure bands (`offCurveSpans`), where the run's
points have left its analytic centre line. There the ribbon is drawn on, and physics projects onto, the band's own
continuous frame (`_bandFrameAt` / `_bandRefine`, `src/road.js:9097-9131`; `runFrameAt` → `_ribbonTangentAt`,
`src/road.js:13944`). The census placed its wheel on the centre line (`test/vertex-step-census.mjs:58`, before this branch),
which there runs 1.6 m to over 7 m off the band course. So its "3.215 m" wheel sat at 4.75–5.5 m band lateral, and the
step it saw was that point crossing the drawn edge (lateral 5.0 m). Past the edge the deck correctly reads the dirt
trough: the on-ribbon overlay `onRun = latDist < halfWidth` (`src/road.js:9578`) is false, so `gradeY` is the carved dirt,
road top − `roadClearanceMargin` (the BUG-15 asphalt→dirt drop). At the checked site the resolver reads lateral 5.04 m
at c 40.6 m and 4.98 m at 40.8 m.

## Description
**Felt / seen: neither.** A truck holding its lane rides inside the drawn edge, where the deck is the ribbon top. The
census points were 0–0.5 m outside the edge, on the dirt shoulder, which is drawn 15 cm below the asphalt (terrain mesh,
same carve) and collides there too (terrain heightfield = the carved mesh, road trimesh = the ribbon). In bands the drawn
ribbon and the wheel deck agree within 2.5 cm (`test/ribbon-frame.mjs`, BUG-154 class, green on main). No src change,
so no Chrome look.

**Census after the fix** (`node test/vertex-step-census.mjs`, same 12 seeds, 492.6 km): analytic-frame steps ≥ 5 cm
28 → 0; worst step at 3.215 m 15.1 → 1.9 cm; per km > 2 cm 0.07 → 0.00. Chord frame unchanged. Side effect on BUG-292's
second find: the worst in-lane 8 m bump 42.6 → 36.6 cm (seed 2464351733 @394.5 m was in a band; the new worst is seed
2567370235 run g:-2721714,-229278,-1:-4,-1,0 @853 m, also the chord frame's worst), bumps ≥ 15 cm 703 → 485 samples.
The census now self-checks its frame: every analytic-frame point must resolve at its own lateral ±10 cm, or it exits 1.

## Tracker
- [x] Cause found: the census frame ignored departure bands (`test/vertex-step-census.mjs:58`); the deck is right (`src/road.js:9578`)
- [x] Mesh, collider and height query compared at the site: all three show the ordinary edge drop, 0–0.5 m outside the drawn edge
- [x] Fix upstream (in the census: band-aware frame + frame self-check), census reads 0 such points
- [ ] Owner: close as a census artifact (recommended)

## Decisions
- DEC-065 (no grade smoother), DEC-068 (pads weld to ribbons): untouched, no src change.

## Open questions
None yet.

## Links
- BUG-292 (closed: its step was a measurement fault; this find came from its census)

## Files
- `src/road.js` (read only) · `test/vertex-step-census.mjs`

## Log
- 2026-12-02 — minted by the orchestrator from the BUG-292 lane report.
- 2026-12-02 — lane agent, branch `land/bug-298-deck-drop`: census artifact (band frame), 28/28 sites in bands. Census
  frame fix + self-check (test only). Census 28 → 0; fingerprint-world and fingerprint-physics ALL IDENTICAL to main;
  no gate covers the census. Unverified: the 4 self-check points at 2–4.7 cm (band ends, not chased).
