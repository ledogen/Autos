---
id: FEAT-357
type: feature
status: done
severity: minor
opened: 2026-12-03
source: owner inbox note 2026-12-03
relates: DEC-624, src/damage.js
---
lane: unplaced

# FEAT-357: A new run's suspension components start at about 70 %

## Next steps
A Sonnet lane finds the start roll, moves the suspension components to about 70 %, and proves it on fresh runs.

## Summary
Owner, 2026-12-03: "i started a new game and my springs are at 34% as the starting build. we should raise that to like 70% for
all suspension components" (DEC-624).

## Description
`src/jalopy.js` JALOPY_COND (line 17-22): `rollJalopy` draws each spring/damper track evenly in [0.3, 0.5] (FEAT-325, arc trial). 34 % was a plain roll, not a bug. Now [0.6, 0.8]. Suspension = classes spring + damper (4 tracks); alignment is wheel geometry and anti-roll bars have no condition track, so neither counted.

## Tracker
- [x] Start roll found (file:line), today's ranges listed per part
- [x] Suspension components start at about 70 %
- [x] Proven on 20 fresh runs (random seeds): min / median / max per suspension part, other parts unchanged

## Decisions
DEC-624.

## Open questions
- Fixed 70 % or a rolled range around it (default: keep today's spread, centred near 70).

## Links
- DEC-624

## Files
- `src/damage.js`

## Log
- 2026-12-03 — minted from the owner's inbox note.
- 2026-12-03 — land/feat-357-suspension-start: spring and damper range 0.3-0.5 -> 0.6-0.8; gate check 1b in test/jalopy.mjs. 20 random seeds before median ~0.38-0.42, after ~0.67-0.72.
