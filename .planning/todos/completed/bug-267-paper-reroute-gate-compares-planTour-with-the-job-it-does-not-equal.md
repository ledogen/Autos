---
id: BUG-267
type: bug
status: closed
severity: minor
opened: 2026-11-26
source: lane a, 2026-11-26 — found while preparing BUG-258 (ridgeRoundM 4); not caused by it
relates: BUG-258, BUG-134, FEAT-63, FEAT-291, src/paper-route.js, test/paper-reroute.mjs, test/multi-drop-tour.mjs
---
lane: free lane

# BUG-267: planTour and a drained planTourJob return different tours when the full tour is over the length cap

## Next steps
On main since 2026-12-02 (6baf6e5b). `multi-drop-tour` and `story-poi` both pass on main and on land/bug-258b-ridge-round (ridgeRoundM 4); the NaN does not reproduce. Close the ticket unless it returns; the one unchecked box is the 258b landing gates (that lane's).

## Summary
On the BUG-258 rounded terrain, `paper-reroute` seed 6 gave a drained `planTourJob` tour of 16.06 km and a `planTour` tour of 12.96 km for the same input. The gate states "one algorithm, two drivers, same route". It is one algorithm, but `planTour` is not a bare drain of it.

## Description
### Reproduced on main (2026-11-26, pure node)
Over 40 seeds (6 and 6 + k * 7919, k = 1..39), region built the way `test/paper-reroute.mjs` builds it (centre 4500, 600, radius 2500, top rung, `poi.customers(3)`), `planTour` against a drained `planTourJob` with the same arguments: 2 of 40 differ. Seed 7925: planTour 11.82 km / 10 stops, job 15.72 km / 11 stops (gap 3.90 km). Seed 197981: planTour 10.20 km / 10 stops, job 15.70 km / 11 stops (gap 5.50 km). The other 38 agree to the stop order and the metre. Seed 6 itself agrees on main (13.08 km both).

### First step where they differ
Not a lost search state. `planTour` drains `planRoundJob` (BUG-134), which plans n stops and, when the tour is longer than `PAPER_PARAMS.maxRouteM` (15 500 m), plans again with n - 1 until it fits, so Held-Karp leaves one house off. The bare `planTourJob(…, want, …)` has no cap. Both diverging seeds are exactly the ones whose full tour is over 15 500 m (15.72 and 15.70 km); every other seed is under it. Seed 6 on the rounded terrain is the same case: 16.06 km is over the cap, 12.96 km is the 10-stop round. The first differing step is the `for (let n = want; ; n--)` loop in `planRoundJob`: pass one returns the same tour as the job, fails `r.distance <= maxRouteM`, and pass two plans with one house fewer. Nothing in the sliced job (yields, the leased Held-Karp tables, the `fresh` flag) changes the answer; the census shows no case under the cap that differs.

So the gate's claim 1 ("a fully-drained job matches planTour exactly") is only true under the cap. The re-plan from the truck (FEAT-63) runs `planTourJob` directly and never drops a house, by design (the round was promised at the offer); the offer preview runs `planTour`. A world whose full round is over the cap shows them different.

### The multi-drop NaN
`multi-drop-tour` on the same branch fails with a stop that has no point, so the brute-force length is NaN (`stops.every(Boolean) ? bruteM(...) : NaN`). Not reproduced and not investigated: this lane did not run `multi-drop-tour` on main. It may be the same seed-6 world, or a stop dropped by the BUG-134 loop, or a separate defect. Check it before assuming it is the same family. `story-poi` (a missing fetch offer) was also named as possibly related; unchecked.

## Tracker
- [x] Owner: which is the contract (DEC-592: the re-plan keeps every house; the cap is the offer preview's only) for a round over the cap (offer preview drops a house; GPS re-plan does not)
- [ ] `paper-reroute` claim 1 and 2 compare like with like (same cap on both sides)
- [x] Owner: which is the contract for a round over the cap (offer preview drops a house; GPS re-plan does not)
- [x] `paper-reroute` claim 1 and 2 compare like with like (same cap on both sides)
- [x] `multi-drop-tour` NaN stop: does not reproduce (see Log 2026-12-02 lane); not explained, no fault found
- [x] `story-poi` missing offer checked: passes
- [ ] Gates green on land/bug-258b-ridge-round

## Decisions
- 2026-12-02, owner (card bug267-paper-round-cap, DEC-592): "Keep today's behaviour: a promised round never loses a house. Only the test is corrected (recommended)". The 15.5 km cap stays on the offer preview only.

## Links
BUG-258 (ticket Log 2026-11-26) · BUG-134 (the cap and the n - 1 loop) · FEAT-63 (the gate's intent) · gates `paper-reroute`, `multi-drop-tour`

## Files
`src/paper-route.js` (`planTour`, `planRoundJob`, `planTourJob`, `PAPER_PARAMS.maxRouteM`) · `test/paper-reroute.mjs` (checks 1 and 2) · `test/multi-drop-tour.mjs` (`bruteM`)

## Log
- 2026-11-26: minted from lane a's findings. Lane u census on main: 2 of 40 seeds differ, both over the 15 500 m cap, gaps 3.90 and 5.50 km; cause is `planRoundJob`'s n - 1 loop, not the sliced job. The census drained the job twice (not one `next()` at a time), so it does not re-test the gate's slicing claim 2. Not fixed.
- 2026-12-02: owner ruled on the owed card (DEC-592). No game code changes; the test is corrected.
- 2026-12-02: owner: keep today's behaviour, a promised round never loses a house; only the test is corrected. `test/paper-reroute.mjs` now plans the job at the stop count planTour settled on. No src/ change. multi-drop-tour NaN and story-poi still unchecked.
- 2026-12-02: on main: `paper-reroute` fix landed on main (6baf6e5b).
- 2026-12-02 — lane: ran `multi-drop-tour` (seeds 3200351065, 6) and `story-poi` on main (418b0c44) and on land/bug-258b-ridge-round (d7ceb7dc): both `all passed` / `ALL POI CHECKS PASSED`; plus an 8-random-seed census on 258b, 247 multi-drop offers, none without a point. The NaN needs a leg with no `pt` (`test/multi-drop-tour.mjs:97`); no leg lacks one now. Likely an earlier state of the 258b branch (its later fix 0336d160, edge fade returning the truck on the row's own road, touched the sibling-leg path) but that is unproven. No code change.
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (6baf6e5b); the NaN does not reproduce.
