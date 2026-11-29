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
Owner ruled 2026-11-28 (DEC-542): the tunnel's 0.04 /m limit binds across the portal; this is its own task. Until it lands, vertical-curvature's seed-3 portal (0.041) is a known red on BUG-258's landing (DEC-544).

## Summary
A tunnel floor kinks where the portal hands off to the bore: 0.041 /m against the 0.040 limit on seed 3 with rounded ridges (0.036 on main). Over 12 random seeds the sharpest is 0.035–0.036 either way: same class, one site got sharper.

## Tracker
- [ ] Root fix, the gate green on the branch (stopped: diagnosis below, one fix tried and reverted)
- [x] Census: 12 random seeds, sharpest bore kink rr0 0.035 vs rr4 0.036 /m (wip/bug-258/c/vc-rr*.log); unchanged (no fix kept)

## Description
Seed 3 (−992, −464), run g:-2,-1,1:-1,-1,2: node at s = 0, deck hold 8 m, portal at s = 29.98, profile samples 4 m.
The recovery's smoothstep START (`_applyJunctionBlend`, weight to hold + reach0 = 38 m) runs on into the tube. BUG-216 ×
BUG-200 pins bore samples in `_recoverFromHold`, but it pins them at that smoothstep start, unprojected: at the portal the
floor sits 0.74 m under the solver's deck and climbs back by s = 38. The centreline goes 25.8 % → 32 % → 18 % there: a
sag then the 0.041 /m crest (κcl 0.035, the bank adds the rest on track +2.5). Not a sample-spacing artefact.
Tried: pin those bore samples at the solver's deck (`own`) instead. Seed 3: sharpest |κ| s 3–40 0.038 → 0.031 (the crest
gone, the recovery climbs at up to 33 %, DEC-409's partial rung). But the vertical-curvature gate then read a NEW bore sag
0.057 /m at seed 6 (910, 920): a portal 30 m from a node, where the open part is too short and the handoff lands on the
portal at the junction's slow-speed curvature rule, which is looser than the bore line 0.04. Reverted.

## Decisions
- 2026-11-28, owner (card bug258-three-limits item 5): "all else approved": the tunnel's 0.04 per metre limit binds across the portal, its own task (DEC-542).

## Open questions
- The recovery needs the bore's own curvature line across a portal (bore samples inside the reach free, held to the bore
  rule), and src has no bore κ constant (0.04 lives only in the gate). [DEFAULT] the orchestrator mints that as its own
  task with a number the owner rules; until then the seed-3 0.041 stays red.

## Log
- 2026-11-28 — minted by the orchestrator from the BUG-258 triage.
- 2026-11-28 (lane c): diagnosis above; 58d9fb31 tried the re-deck, ff9f39fb reverted it (gate: seed 3 cleared, seed 6
  bore sag 0.057 /m new). Probe wip/bug-258/d/vc-where.mjs (WN=<window> … x z off).
