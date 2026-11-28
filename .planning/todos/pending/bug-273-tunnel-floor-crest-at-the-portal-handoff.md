---
id: BUG-273
type: bug
status: open
severity: minor
opened: 2026-11-28
source: BUG-258 red-gate triage, 2026-11-28 (class exists on main's terrain; rounded ridges moved an instance onto a pinned site)
relates: BUG-258, test/vertical-curvature.mjs
---
lane: engine & world

# BUG-273: Tunnel floor crest at the portal handoff exceeds the vertical-curvature limit

## Next steps
Root fix on `land/bug-258b-ridge-round` (the gate is red there on a pinned site); evidence and scripts in that worktree's `wip/bug-258/c/`.

## Summary
A tunnel floor kinks where the portal hands off to the bore: 0.041 /m against the 0.040 limit on seed 3 with rounded ridges (0.036 on main). Over 12 random seeds the sharpest is 0.035–0.036 either way: same class, one site got sharper.

## Tracker
- [ ] Root fix, the gate green on the branch
- [ ] Census on random seeds, before and after

## Log
- 2026-11-28 — minted by the orchestrator from the BUG-258 triage.
