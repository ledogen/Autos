---
id: FEAT-392
type: feature
status: closed
severity: minor
opened: 2026-12-12
source: owner card ap-w3-stub-turnaround 2026-12-11 (DEC-686)
relates: src/road.js, src/poi.js, road furniture (roadblock signs), FEAT-390, DEC-396
---

# FEAT-392: a stub that ends steep gets a level turnaround and roadblock signs at its end

## Next steps
- Orchestrator: a browser look at the turnarounds (seeds + spots in the Log), then land `land/feat-392-stub-turnaround`.
- Owner: the two reported sites are NOT world dead ends (see Description); the AI's fence route-end is a FEAT-390 item.

## Summary
DEC-686: when a stub (a dead-end spur) ends steeper than ~8 %, flatten its last 15 m into a level turnaround; the dead end
stays. The owner adds: "also place the roadblock signs at the end."

## Description
Autoplay baseline-1 found stubs ending on 24 % (1342018089 at (−2335, −43); 1505065682 at (−1442, −1028)) where neither the AI
nor a player can turn round. MESH == PHYSICS: the turnaround is road geometry, carved like the deck.

### Built (2026-12-12)
- `road.js _applyStubTurnaround`: a post-pass in `_buildRunProfile`, after the junction blends, at every graph-LEAF run end
  (QUAL-24's leaf test, window-invariant). If any 1 m of the last 15 m is steeper than 8 %, those 15 m are held level and the
  15 m before them ease in: each segment keeps its own slope × f(d), f linear 0→1 from 15 to 30 m out (a vertical curve, never
  steeper than the road, DEC-409's rule). Camber goes to 0 by the same weight. runProfile is what the ribbon, the carve and
  physics all read, so mesh == physics by construction. Ends within 30 m of a tunnel are left alone. The solver is untouched.
- Width: the 10 m deck + 2 × 2.5 m shoulders are not widened. The Ranger (wheelbase 2.85 m, 0.52 rad lock) turns its rear axle
  on R ≈ 5.0 m and sweeps ≈ 7 m with its outer front corner, so a three-point turn fits the 10 m deck.
- `poi.js _stubRows`: a row of three Type III barricades (ASSET-71 `roadBarrier`, FEAT-154's row code) 1.5 m from every stub's
  tip inside the planners' wall, facing back up the road. Story mode only (free roam has no rows and no signs).

### The two reported sites are not stubs
Both are route ends made by the AI's fence (`auto-drive.js` `keep` = region r − 150 m), not world dead ends. At
1505065682 (−1447, −1030) the road continues through a two-leg bend node (`-3,-2,1`) west to a node at 2350 m from the
centre, past `keep`. At 1342018089 (−2327, −51) it is a promoted three-way T at 2288 m. Neither changes here, with or without
the boss world built. Turning round there is the autopilot's job (FEAT-390 REPORT § 2.2).

### Census (24 seeds: the two above + 22 random, `test/stub-turnaround-census.mjs`)
36 stub ends; 21 were steeper than 8 % over their last 15 m (9.0–23.4 %). After: all 21 at ≤ 0.5 %; no ease steeper than
the road was; every stub end inside the wall has its row (2 ends lie past the wall, no row there). Level-end cut/fill at the
tip: 1.5–5.0 m (worst 3945196714 (1431, −1333), 23.0 %). Logs: main `wip/feat-392/census-{a,b}.log`.

### Fingerprint (main f442d3eb vs branch)
Only `seed3 origin play / profiles` changes: two runs, each at its leaf end (`g:-1,-1,2:0,-1,1` +2.60 m at the tip,
`g:1,0,0:1,1,2` −2.38 m), every changed sample within 32 m of the end (30 m pass + one sample's tangent). Network, junctions,
surface, carve, tiles, water, props, poi identical (the windows' lattices and tiles miss those two tips; the POI hash does not
cover barricades).

## Tracker
- [x] steep stub ends (> ~8 % over the last 15 m) get a level turnaround wide enough for a three-point turn
- [x] roadblock signs at every stub's end (the existing road-furniture roadblock model, placed from road geometry)
- [x] census of ≥ 20 random seeds: stub ends by grade before/after; the two seeds above shown before/after
- [x] world fingerprint changes only at stub ends (explain any other diff)
- [x] gate: `test/stub-turnaround.mjs` (in story-region-gates)
- [ ] browser look at a few turnarounds (orchestrator)

## Decisions
- DEC-686, DEC-396 (dead ends stay). DEC-065: not a smoother (a leaf's last 30 m only, like the junction blend). DEC-409:
  the ease is never steeper than the road. DEC-047: no cap moves.

## Links
- FEAT-390 baseline-1 REPORT (W3, § 2.2)

## Files
- src/road.js, src/poi.js, test/stub-turnaround.mjs, test/lib/stub-ends.mjs, test/stub-turnaround-census.mjs

## Log
- 2026-12-12: minted from the owner's card answer.
- 2026-12-12 (lane f392): built on `land/feat-392-stub-turnaround`. Affected gates (`run-all --serial`, 108 selected): 105/106
  green, expedition-camp red on its row count (the stub rows); the gate now splits them off and checks they face up their
  road: green. Unverified: the look in the browser. Spots for screenshots: 3945196714 (1431, −1333) 23.0 %; 2260120179
  (32, 1451) 23.4 %; 2098665750 (603, 1507) 14.7 %; 1342018089 (−2152, −703) 14.9 %.
- 2026-12-12 night: LANDED on main (merge d8fd43b7): affected gates 106/106 (pool 8, after BUG-330's poi.js), cdp-smoke PASS 49 steps, pad-e2e ALL OK; 8002 rebuilt. Browser look, story mode, seed 3945196714 tip (1431, −1333) (was 23 - 2026-12-12 night: LANDED on main (merge d8fd43b7): affected gates 106/106 (pool 8, after BUG-330's poi.js), cdp-smoke PASS
  49 steps, pad-e2e ALL OK; 8002 rebuilt. Browser look, story mode, seed 3945196714 tip (1431, −1333) (was 23 %): the climb
  levels at the tip, 3 barricades of the row within 12 m (wip/feat-392/story-3945196714.png). The two autoplay sites are not
  stubs (roads run on past the AI fence): BUG-327 (landed 12-12) already turns the AI round there. Closed.
