---
id: BUG-275
type: bug
status: open
severity: minor
opened: 2026-11-28
source: BUG-258 red-gate triage, 2026-11-28 (class exists on main's terrain; rounded ridges moved an instance onto a pinned site)
relates: BUG-258, BUG-230, BUG-236, test/connector-bend-bumps.mjs
---
lane: engine & world

# BUG-275: A gentle connector bend keeps each leg's own bank (a 10 cm bump)

## Next steps
Root fix on `land/bug-258b-ridge-round` (the gate is red there on a pinned site); evidence and scripts in that worktree's `wip/bug-258/c/`.

## Summary
Where both legs end at a node the bank chain links neither, so each keeps its own bank (8.02° against 9.17°, bump 10.4 cm against a 6 cm bar). On main's terrain too: 792126976 (435.9, 109.4) 0° / 8.29°; 930855748 (−114, −569) 0° / 5.04°. Likely fix, untested: give gentle connector bends the bank mean bare joins already get (BUG-230).

## Tracker
- [ ] Root fix, the gate green on the branch
- [ ] Census on random seeds, before and after

## Log
- 2026-11-28 — minted by the orchestrator from the BUG-258 triage.
