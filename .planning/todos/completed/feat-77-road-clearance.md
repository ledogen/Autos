---
id: FEAT-77
type: feature
status: closed
severity: major
---

# FEAT-77 — two roads may not share each other's earthwork

**Owner rulings 2026-09-07/08** (three passes; the last two correct the first):

1. Adjacent roads keep **12 m of daylight between their pavement edges**, and **neither road's
   earthwork may reach the other**. The taper is the carve's own (`roadFillSlope` 3:1,
   `roadCutSlope` 1:1, capped at `carveHalfWidth + roadMaxEmbankmentToe` = 18 m from the centre).
2. "Reach the other" is the PHYSICAL case, not any apron overlap (2026-09-08): the upper road's
   fill still above the lower road's deck at the lower's shoulder, or the lower road's cut face
   still below the upper's deck under the upper's shoulder. Two fills merging, two cuts meeting
   and aprons that end short are benign. So `req = max(22, min(2·edge + slope·Δy, cap + edge))`,
   at most 28.5 m. Deck-to-deck height alone was rejected (65 m at the photo site).
3. Switchbacks may come close when that holds. Mechanism: **height-aware CONFLICT** — a pair
   inside the rule is a conflict and resolves through the merge planner into a T; where the rule
   makes main's T impossible, the pair re-plans under the old 18 m proximity (`promote-legacy`) so
   no T is lost; pairs "too distant to combine" (inside the rule, never inside `mergeProxM`) get a
   **second routing pass**: the loser re-routes with the winner's pass-1 line priced as occupied
   (`wClear`) — the owner's "make the secondary edge aware of the primary and give it a berth".

## What is built (feature/junction-stitch)

- `corridor-router.clearReq` — the rule, pure, ONE copy; `RoadSystem._v2ClearReq` delegates.
- Conflict predicate `_v2Near`/`_v2NearVs` in `_conflictIntervalsXZ` and its callers, with the
  `clearThroatM` (30 m) throat where `mergeProxM` still decides; R6's floor = the rule; shove floor;
  fork `clears` + parting point by the rule; a band-lateral test (a departure band may not overshoot
  across the trunk); sibling-fork stagger (MINREG) in the probe; `_v2ForkAbreastMax`.
- Legacy fallback: `_v2NodeMerges(g, drop, nk, legacy)` + `_v2MergeFor` retry, counted.
- Second pass: `_v2EdgeDirsBase` (pure graph) + `_v2ClearanceFor` (pass-1 samples, node-sharing
  + chord partners, loser = longer route) → `dirs.occupied` → `corridorSearch` occupancy cost
  (`wClear`), content-keyed cache namespace `#o`, flip-safe. Build cost ≈ +5 %.
- Gate `test/road-clearance.mjs` (GATING zero pairs; BUG-64 class-B ruler as report).
- Mission planner: free-roam rolls fenced to the streamed band (frontier Ts are not the planner's).
- POI: houses and lay-bys keep out of OTHER roads (`_otherRoadNear`).

## Measured (nine battery windows, refined rule, main → branch)

See the review artifact and the resolution note at close. Owner review 2026-09-08 of the plates:
branch preferred at every now-passing site; the nine regressions of the first cut were Ts the
wider rule declined, and are gone under the refined rule.

## Known red on main (cleared 2026-11-01 by ruling (a) below)

2026-10-01, main `f163e6c`: `road-clearance.mjs` fails on a clean HEAD checkout — `lone-pine spawn`
(29 runs, 1 violating pair, 2 carve walls reported) and `seed3 origin` (58 runs, 1 violating pair,
6 carve walls). This is the open residue below, not a new regression. Any session that sees this
red can skip re-running the gate on main to prove it.

## Open

- The second pass moves few losers (1–5 of 15 on the seed-6 window at wClear 12–120): the
  32 m corridor grid and the terrain price dominate. The residue is a handful of pairs.
- `story-poi`'s 50 m-drift check: mom's pad now sits 980 m from spawn, 20 m inside a 1000 m
  nearSpawn ring the drift crosses — a fragile threshold in the roster, exposed by a new pad.
- BUG-63 (mid-span key collision), BUG-64 class B (carve composition walls).

## Residue triage — 2026-11-01 (Spare, main c0d8c43d)

The two pairs left (road-clearance's only red after BUG-77) are both **two legs of one node**, just
past the geometric throat and marginally inside the cap:

- lone-pine spawn (-68, 320): 28.3 m apart, rule wants 28.5 (15.3 m of height), over 4 m —
  `g:-1,-1,1:-127077,334872,-1` × `g:-127077,334872,-1:0,0,2` (a promoted node).
- seed3 origin (1976, -889): 27.8 m apart, rule wants 28.5 (8.1 m of height), over 16 m —
  `g:2,-2,1:2,-1,2` × `g:3,-2,2:2,-1,2`.

**Not a measurement gap the planner can close.** Experiment: `_v2ClearReq` + 1 m. It is the ONE shared
copy, so the gate tightened too (four marginal near-misses surfaced elsewhere — not usable as a fix),
but the telling part: **both residue pairs did not move at all** (still 28.3 m and 27.8 m). The
planner never acts on them — neither the conflict/T path nor the second (occupancy) pass re-routes a
leg pinned to its node's departure here. Closing them means routing work in the node-departure
machinery, not a knob. Options for the owner: (a) accept a near-miss of under ~1 m over under ~20 m
between two legs of one node (a gate tolerance), (b) leave the red standing as known residue, or
(c) schedule the node-departure re-route work.

## RULED — owner, 2026-11-01: (a)

A gate tolerance for under ~1 m over under ~20 m between legs of one node. Owner: "a seems fine
unless i complain about the symptoms this test measures. i dont think its really bothering me (same
with bug-64 vertical walls)." Keep the tolerance honest and small. Lane: Spare.

**Built (Spare, 2026-11-01).** Built in `test/road-clearance.mjs`: a pair that is
two legs of ONE node, short of the rule by under 1 m (`NEAR_MISS_M`) over under 20 m of road
(`NEAR_MISS_LEN`), is printed as a near-miss and does not fail. Two separate roads get no tolerance.
Result (feature/spare, on top of BUG-64 class B): **PASS**, 0 violating pairs, 2 near-misses
reported — lone-pine spawn (-68, 320) 28.3 m vs 28.5 m over 4 m, and seed3 origin (1976, -889)
27.8 m vs 28.5 m over 16 m. The known red is gone. Still open, and not this gate's: class A (the
rule's foot capped at 18 m while the carve's deep-bank toe reaches 36 m), which would move routes.


## Open, handed over from BUG-104 (Spare, 2026-11-02): does a `~p` parallel owe its sibling the rule?

A `~p` run (BUG-63) is the second half of a mid-span T whose node pair is already taken — a second
road between the SAME two nodes. The clearance rule judges it like any pair, and the rule has no view
on whether two parallel roads between one node pair should keep 12 m of daylight. Census example:
seed 4 (1239, −1118), 1400 m window — a `~p` half 22.8 m from its sibling for 148 m, 5.7 m short of
the rule (`CarGame-spare/wip/bug-69/census.mjs`). Over seeds 1–100 no `~p` pair OVERLAPS (centrelines
under one road width), so this is a clearance question, not BUG-104's defect. Owner's call: hold
parallels to the rule (and the planner to re-route one), exempt them like hairpin arms, or drop the
second road. The other walk gap BUG-104 found — registered at-grade crossings were not excluded — is
fixed in `test/lib/close-pairs.mjs` (±(blend + 10) m of a crossing on either run; road-clearance and
road-carve-walls unchanged on the battery).

## Log
- 2026-12-21 — closed under ship mode (DEC-810): the alpha slice is met (the red gate cleared 2026-11-01, ruling (a)); the `~p` parallels call is post-alpha.
