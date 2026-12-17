---
id: BUG-335
type: bug
status: open
severity: minor
opened: 2026-12-17
source: owner, 2026-12-17 — "Seems like a bug"
relates: FEAT-400, FEAT-405
---
lane: Spare, Sonnet

# BUG-335: At job expiry the clock jumps an hour and nothing says why

## Next steps
Spare lane: reproduce the 6:36 pm at expiry vs 7:46 pm on the card (run 5c), find the extra hour, fix or explain on the card.

## Summary
The clock reads 6:36 pm at expiry and 7:46 pm on the result card: an hour (70 min) appears with no line.

## Description
Source: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets) [expiry-clock-jump]. Seen in 1 run (5c). Owner: "Seems like a bug." Possibly the sign-off/park time cost; check before assuming a bug in the clock.

## Tracker
- [ ] Found where the 70 min comes from
- [ ] Card time matches the clock, or says what was spent

## Links
.planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)

## Files
src/day.js · src/story*.js

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
