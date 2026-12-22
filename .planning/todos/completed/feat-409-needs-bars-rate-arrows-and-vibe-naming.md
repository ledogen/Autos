---
id: FEAT-409
type: feature
status: closed
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "using a triple arrow next to the bars when their rate is accelerated ... Maybe renaming it to "Camp Quality" or "Camp Vibe" ... I like the word vibe"
relates: FEAT-395, FEAT-362, FEAT-173, FEAT-400, DEC-744, DEC-737, DEC-738
---
lane: Spare, Sonnet, UI/text

# FEAT-409: Needs HUD: rate arrows on hunger/energy, "Camp Vibe" naming, rest numbers

## Next steps
Sonnet lane builds the arrows and the rename; the hint/handbook entries ride FEAT-395.

## Summary
Make hunger/energy teeth and the "vibe" word readable without a manual.

## Description
Source: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets).

1. [hunger-energy] Past empty nothing shows a cost. Owner: arrows next to the bars when a rate is accelerated (one/two/three arrows, as in sims), e.g. the energy meter drops faster while hungry, coupled with a tutorial card about the UI and a handbook entry ("the handbook is a collection of all the tips you've seen"). "So the triple arrow should be enough."
2. [vibe] "vibe 14% - hilly - open outlook - 0 trees" has no scale and no card says it sets rest speed. Owner: keep the word (DEC-744); "Maybe renaming it to 'Camp Quality' or 'Camp Vibe' in conjunction with a first-time hint and handbook entry would be sufficient." Rest speed range per DEC-738 (4/3 to 8/3 h/h).
3. [truck-rest-number] "campsites provide more rest than your truck" gives no number (truck 1 h/h; camp up to 1.77, DEC-738 range 1.33-2.67). Owner: make it work (no note). Print the numbers.

## Tracker
- [x] Rate arrows (1-3) beside hunger/energy bars when a rate is accelerated
- [x] Label reads "Camp Vibe" (built as Camp Vibe; owner may still pick Camp Quality), with a first-time hint ('vibe' in data/hints.js, which is the handbook)
- [x] Camp/truck rest statement shows numbers

## Decisions
- 2026-12-17, owner: Keep the word "vibe" (DEC-744).

## Open questions
- "Camp Vibe" or "Camp Quality" as the label?

## Links
.planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)

## Files
src/hud.js · src/camp*.js · data/hints.js (FEAT-395)

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-17: lane un1217 built it: DaySystem.drainArrows (1-3 red ▼ on Energy: hungry 1st half of ramp, 2nd half, starving), 'Camp Vibe' label, hints 'vibe' + 'rate', truck/camp rest numbers from recoveryRate. Hint wording is System voice [DEFAULT]. Not looked at in a browser.
- 2026-12-21 — closed under ship mode (DEC-810): needs-bar arrows and the Camp Vibe label merged (6311edf7).
