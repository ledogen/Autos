---
id: FEAT-357
type: feature
status: open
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
Not yet read: where the starting condition is rolled and what range each part gets today.

## Tracker
- [ ] Start roll found (file:line), today's ranges listed per part
- [ ] Suspension components start at about 70 %
- [ ] Proven on 20 fresh runs (random seeds): min / median / max per suspension part, other parts unchanged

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
