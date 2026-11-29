---
id: BUG-274
type: bug
status: open
severity: minor
opened: 2026-11-28
source: BUG-258 red-gate triage, 2026-11-28 (class exists on main's terrain; rounded ridges moved an instance onto a pinned site)
relates: BUG-258, test/road-clearance.mjs
---
lane: engine & world

# BUG-274: Two legs of one node run closer than the clearance rule

## Next steps
Root fix on `land/bug-258b-ridge-round` (the gate is red there on a pinned site); evidence and scripts in that worktree's `wip/bug-258/c/`.

## Summary
Pairs of legs from one node miss the 1 m / 20 m near-miss rule: 1.9 m and 4.5 m short on the pinned site with rounded ridges; on main's terrain 2 such pairs in 10 random seeds.

## Tracker
- [ ] Root fix, the gate green on the branch
- [ ] Census on random seeds, before and after

## Log
- 2026-11-28 — minted by the orchestrator from the BUG-258 triage.
