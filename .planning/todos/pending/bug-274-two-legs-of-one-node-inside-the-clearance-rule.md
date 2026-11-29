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
Owner ruled 2026-11-28 (DEC-543): its own task, with a count of how many roads move. Until it lands, road-clearance's pair is a known red on BUG-258's landing (DEC-544).

## Summary
Pairs of legs from one node miss the 1 m / 20 m near-miss rule: 1.9 m and 4.5 m short on the pinned site with rounded ridges; on main's terrain 2 such pairs in 10 random seeds.

## Tracker
- [ ] Root fix, the gate green on the branch (stopped: diagnosis below)
- [x] Census: 10 random seeds, gated shared-node pairs rr0 2 (1.0 m / 4 m, 1.8 m / 20 m) vs rr4 0 (wip/bug-258/c/rc-rr*.log)

## Description
Where legs are separated: `_v2ClearPartners` (road.js ~3794), pass 2. A shared-node pair is judged past the FIXED 30 m
throat; any sample inside mergeProxM (18 m) there sets `merges` and DEFERS the pair to the T machinery, which takes it
back only if it GRAZES (centres under the 22 m floor) past the GEOMETRIC throat (where centres first reach 22 m).
1. seed3 origin (630, −721), g:0,-2,2:… × g:1,-2,2:…: the legs hug 17.2–18 m apart from 28 m to 108 m out (one climbs,
   one falls: 16 m of height). `merges` is true, the geometric throat ends at 108 m, and past it they sit 23–28 m apart
   (banks-only, need 28.5). No graze, so the BUG-105 ownership check is never asked, no T takes the pair: nobody owns it.
2. seed6 gate window (6325, −1003), g:8,-2,1:9,-2,1 × g:9,-3,2:9,-2,1: no hug (22.6 m at 28 m out). Shipped 26.5 m apart
   with 7.0 m of height at 36 m, need 28.5. Candidate: the planner prices the SOLVED heights, and the junction hold and
   recovery (DEC-409) change the deck heights within ~40 m of the node, raising the height-aware need. Not proven.

## Decisions
- 2026-11-28, owner (card bug258-three-limits item 6): "all else approved": its own task, with a count of how many roads move (DEC-543).

## Open questions
- (1) is the 2026-11-06 tier split: banks-only contact "reported, not chased" in the planner, while DEC-071 forbids
  earthwork contact and the battery leg gates it. [DEFAULT] chase banks-only for a deferred shared-node pair no T owns;
  it re-routes legs, so the orchestrator should run it as its own task with a fingerprint count.
- (2) [DEFAULT] measure the planner's solved-height need vs the shipped one at that pair before any change.

## Log
- 2026-11-28 — minted by the orchestrator from the BUG-258 triage.
- 2026-11-28 (lane c): diagnosis above (probe wip/bug-258/d/rc-where.mjs "<window>" <ka> <kb>); no src change.
