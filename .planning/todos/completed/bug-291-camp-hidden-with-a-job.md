---
id: BUG-291
type: bug
status: closed
severity: minor
opened: 2026-12-01
source: orchestrator static trace, 2026-12-01 (not yet reproduced in a browser)
relates: FEAT-326, DEC-051, DEC-511, src/main.js
---
lane: unplaced

# BUG-291: With a job in hand the expedition camp shows no prompt and no card

## Next steps
Landing: run `node test/cdp-smoke.mjs` (new step `campJob`). Owner: decide whether "take the run" should be possible with a job held (see Open questions).

## Summary
`_poiInReach` returned null for any mission state but idle, and the camp is only found through it, so parking at the expedition camp with a job showed neither the prompt nor the card (bed, shelf, cook fire). DEC-051: a job is player state; never gate camp on a mission.

## Description
Trace: `_poiInReach` (idle guard) -> `_updateParkTriggers` gets no poi -> the camp-card opener and `_campGateText` never run; `_serviceInReach` excludes `expeditionCamp`. Only caller of `_poiInReach` is `_updateParkTriggers`.
Fix: with a job held (`_jobHeld`: mission countdown/loading/staging/running, or paper route carrying) `_poiInReach` answers only the expedition camp, and only with a boss road (`_campOffer()`). The prompt skips the live-offers path (no second job) and the card hides "take the run" while a job is held.

## Tracker
- [x] Camp prompt and card reachable with a job held
- [x] No second job offered at the camp while one is held
- [x] Smoke step `campJob`
- [x] `node test/cdp-smoke.mjs` green at landing

## Decisions
- 2026-12-02, owner (card bug291-boss-run-with-a-job, DEC-593): "Hide 'take the run' while a job is held, as built (Recommended)".

## Open questions
- Should "take the run past the slides" be offered with a job held? The records do not say (DEC-532 only says freight already aboard stays). Built: hidden while a job is held, since the boss HUD rows replace the job's promise rows and a boss fail teleports to camp mid-job.

## Files
`src/main.js` (`_poiInReach`, `_jobHeld`, `_campGateText`, prompt branch, card `offer`) · `test/cdp-smoke.mjs`

## Log
- 2026-12-01: built on fix/bug-291-camp-with-a-job; smoke not run.
- 2026-12-01 — orchestrator: RESOLVED. Landed on main 707b2d4e. Branch smoke 44 steps (campJob included), then on main: affected gates 49/49, cdp-smoke PASS 44 steps, pad-e2e ALL OK. The boss run stays hidden while a job is held until the owner answers card `bug291-boss-run-with-a-job`.
- 2026-12-02: owner ruled the boss-run question: hidden while a job is held, as built (DEC-593). Ticket stays closed.
