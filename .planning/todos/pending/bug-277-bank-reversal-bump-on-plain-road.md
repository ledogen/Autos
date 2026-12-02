---
id: BUG-277
type: bug
status: open
severity: minor
opened: 2026-11-29
source: owner, 2026-11-28 (card bug258-three-limits item 4) — "all else approved": "point the test at a different junction of the same kind, and open a ticket for bank reversals on plain road"
relates: BUG-275, BUG-258, DEC-461, DEC-541, test/connector-bend-bumps.mjs, test/bank-reversal-census.mjs, src/road.js
---
lane: engine & world

# BUG-277: A road's bank reversing through an S-bend leaves a bump on plain road

## Next steps
Owner picked C (DEC-590, 2026-12-02): round the corners of the bank profile over 16 m, rate stays 1.5 degrees per metre. Build it in `_computeCamberArrays` (the cross-run seed stays the same routine, BUG-19), re-measure on the real 4 m profile (the census script used a 0.5 m grid), and add a gate pinning one site.
**Built (owner picked C, DEC-590): the bank's slew corners are rounded over 16 m at the root, `_computeCamberArrays`.**
Branch `land/bug-277-bank-rounding` (worktree `CarGame-bug277c`), awaiting the orchestrator's smoke + landing.
- Last box: an owner drive through an S-bend in the outer lane (the in-lane wheel is where the old 8.4 % slope step was).
- Then close. The whole-track worst (29 cm) is not bank: it is the off-centre vertex step in the Description's last
  section, its own ticket (not yet opened).

## Summary
Where a leg is an S-bend, its bank swings from one side to the other at the camber slew limit (roadCamberRate 1.5 °/m).
The bump is at the two ends of each swing, where the bank's rate jumps from held to 1.5 °/m: a grade break of l·r on a
wheel track l metres off the centre line. Measured census: 2.4 such corners per km of plain road; in-lane outer wheel
median 7.0 cm per corner. Split out of BUG-275, whose two-bank node fault is fixed.

## Description
Found 2026-11-28 by lane c (BUG-275 Description). Site: seed 3872516096, connector node (915.0, 157.7), leg
g:904243,566472,-1:1,0,1: bank −15° → +13° between 40 m and 8 m from the node, through the connector mouth. The field
crease there (2.0 cm) is where the slewing bank meets the connector core's linear bank (C0 = the slopes do not match);
a C1 (slope-matched) core bank was tried (field 0.4 cm, bump 10.4 → 9.1 cm) and reverted, because DEC-461 says the core
bank "runs evenly" from mouth to mouth. connector-bend-bumps no longer watches this node (its class-1 row moved to
792126976, DEC-541).

### Census, 2026-12-01 (`node test/bank-reversal-census.mjs`, ~2.5 min; `--site` for the site above)
**Definition.** The deck the struts ride (analyticHeight, potholes off), every 0.5 m along every run in the alpha region
(2500 m round the spawn probe base), plain road only: ≥ 30 m from a run's ends, the run's own slew-march bank (no
junction / crossing / story-cut ease), no tunnel, centre line on its own deck. Two wheel-track pairs: truck centred
(±0.715 m, half the 1.43 m track) and truck in its lane (outer wheel 2.5 + 0.715 = 3.215 m). **Bump** = a track's height
minus the mean of the heights 4 m either side (an 8 m straightedge's mid-ordinate: the bars' straightedge in DEC-461 and
connector-bend-bumps, ≈ 3 wheelbases, half a heave period at 20 m/s). Implied vertical acceleration at 20 m/s:
v²·κ with κ = 8·bump/L², i.e. 1 cm ≈ 0.051 g; 0.3 g = 5.9 cm. **Bank part** = the bump of l·sin θ (the deck off the
connectors is gradeY + crown + l·sin θ; the measured antisymmetric half matches it at every slew corner: median ratio
1.000, p10–p90 0.93–1.07, n 1161). **Rest** = the measured deck minus l·sin θ.

**Counts.** 12 random seeds, 1008 runs, 477 km of plain road. Reversals (bank ≤ −5° → ≥ +5° within a run): 1244 =
2.6 per km; swing median 19°, p90 26°, worst 30°; only 99 slew at the rate limit the whole way. Slew corners (the limit
starts or stops binding): 1161 = 2.4 per km.

| at… (8 m straightedge, worst wheel) | median | p90 | p99 | worst | > 0.3 g |
|---|---|---|---|---|---|
| reversal, centred, bank part | 1.7 cm | 3.1 | 3.6 | 5.6 | 0 % |
| reversal, in lane, bank part | 7.7 cm | 13.8 | 16.2 | 25.3 | 67 % |
| reversal, in lane, whole track | 9.2 cm | 15.2 | 19.0 | 29.3 | 81 % |
| slew corner, in lane, bank part | 7.0 cm | 13.5 | 16.5 | 23.9 | 58 % |
| all plain road, in lane, whole track | 1.0 cm | 3.7 | 9.0 | 36.1 | 3.4 % |

**Closed form.** A held bank meeting a full-rate slew is a grade break of l·r on the track (r = 1.5 °/m = 0.0262 rad/m),
so its mid-ordinate is l·r·L/4·cos θ: 3.74 cm centred, 16.8 cm in lane (independent of the swing once ≥ 4 m of slew).
At the 47 corners that are exactly that case, the measured bump is 0.94 × it (p10–p90 0.91–0.99; the held side still
drifts up to 0.15 °/m). Corners between two opposite slews (Δrate up to 2r) reach 2× it: the 25 cm worst.

**Diagnosis: a defect of construction, sized by a game-steep rate.** The slew is a rate clamp in a forward march, so the
bank's slope jumps at each end. At the site's corner (23.7 m from the node) θ' goes −0.555 → −1.499 °/m and θ'' measures
−0.94 / −3.76 / −18.4 °/m² at steps of 1 / 0.25 / 0.05 m: it grows as 1/step, a spike, so the bank is C0 there and each
wheel track has a kink. (Between centre-line points, 4 m apart, the stored bank is linear too, so every point is a small
corner; the rate-limit corners are the large ones.) Real superelevation runoff is also linear, but over far longer
lengths (the edge-vs-centre relative gradient here is 5 m × 0.0262 = 13 %; road standards allow under 1 %) and with the
edge-profile breaks rounded. Rounding removes the defect; lowering the rate only shrinks it.

**Cures, patched inside the script** (the measured deck ± l·(sin θcure − sin θ), worst over each reversal ±16 m; cost =
the bank's support g·tan θ short of its own target, over all plain road, speed-independent):

| option | bank part centred, med / p90 / worst | bank part in lane | whole track in lane | reversals > 0.3 g in lane | road short > 0.02 g | shortfall p99 / worst |
|---|---|---|---|---|---|---|
| today, 1.5 °/m | 1.7 / 3.1 / 5.6 cm | 7.8 / 13.9 / 25.3 | 9.3 / 15.3 / 29.3 | 82 % | 0.3 % | 0.000 / 0.24 g |
| rate 1.0 °/m | 1.5 / 2.3 / 4.7 | 6.9 / 10.2 / 21.1 | 8.3 / 11.9 / 36.5 | 81 % | 1.1 % | 0.024 / 0.31 |
| rate 0.75 °/m | 1.3 / 1.8 / 3.3 | 6.1 / 7.9 / 14.8 | 7.4 / 10.4 / 29.9 | 76 % | 2.1 % | 0.066 / 0.35 |
| round 8 m (C1) | 1.1 / 1.6 / 2.9 | 5.0 / 7.3 / 13.0 | 6.6 / 10.8 / 29.1 | 60 % | 0.4 % | 0.008 / 0.24 |
| **round 16 m (C1)** | 0.7 / 0.9 / 1.6 | 3.0 / 4.1 / 7.4 | 5.3 / 9.5 / 29.1 | 42 % | 1.4 % | 0.023 / 0.24 |
| smoothstep, same length (C1) | 1.8 / 3.3 / 5.6 | 8.0 / 15.0 / 25.3 | 9.5 / 16.5 / 29.3 | 82 % | 0.3 % | 0.000 / 0.25 |

"Round Lb" = a centred moving average of today's bank over Lb: same 1.5 °/m peak rate, each corner becomes a parabola
Lb long (the bank's θ'' capped at r/Lb). A smoothstep over the same slew length gains nothing: its peak rate is 1.5 r.
The whole-track worst (29 cm) does not move with any option: it is the rest, below.

**The rest is not bank (seen, not censused).** Per reversal the rest is median 3.6 cm in lane. Part of it is a step in
the off-centre deck at each centre-line vertex: a lateral point resolves onto the nearer of two segments, so its arc
position jumps by 2·l·tan(φ/2) for a vertex deflection φ, times the grade. Measured at the site (vertex 52 m from the
node, φ 15.5°, grade 15.4 %): 13 cm across 0.5 m at the inner lane wheel, the closed form gives 13.5 cm. Its own ticket.

## Tracker
- [x] Census: bank-reversal bumps on plain road over random seeds (one terrain now: the rounded ridges landed, BUG-258)
- [x] Root fix proposed (a reversal rate or a bank that eases through zero), MESH == PHYSICS holds — options A–D priced, awaiting the owner's pick
- [ ] A gate that pins one reversal site
- [x] Root fix: option C (owner, DEC-590), built in `_computeCamberArrays`; MESH == PHYSICS by construction (one routine)
- [x] A gate: `test/bank-slew-rounding.mjs` pins the rounding on a synthetic S-bend (fast; pure maths, no world build)
- [ ] Owner drive: an S-bend in the outer lane

## Decisions
- 2026-12-02, owner (card bug277-bank-slew-rounding, DEC-590): "C: round the corners of the bank profile over 16 m (recommended)".

## Open questions
- (answered, DEC-590) Option C.
- A C1 core bank at connectors needs DEC-461's "runs evenly" re-ruled: owner's.
- A C1 core bank at connectors needs DEC-461's "runs evenly" re-ruled: owner's (not part of DEC-590).

## Files
`src/road.js` (`_computeCamberArrays`) · `data/ranger.js` (`camberRoundM`) · `test/bank-slew-rounding.mjs` · `test/gates.mjs` ·
`test/bank-reversal-census.mjs` · `test/connector-bend-bumps.mjs` · `.planning/decisions/dec-589-round-the-bank-slew-corners-over-16-m.md`

## Log
- 2026-11-29: opened from BUG-275 per the owner's 2026-11-28 approval (DEC-541).
- 2026-12-01: census + diagnosis, `test/bank-reversal-census.mjs` (rainy-day, not a gate), branch land/bug-277-bank-reversal.
  12 random seeds, 477 km: 2.4 slew corners and 2.6 reversals per km; in-lane bank bump median 7.8 cm at reversals.
  Closed form l·r·L/4 holds (0.94×); θ'' ∝ 1/step at a corner (C0). Unverified: cures are script patches on the 0.5 m
  grid; the game stores bank per 4 m point, so a built rounding must be checked on the real profile. No src change.
- 2026-12-02: owner picked C on the owed card (DEC-590). Not built on main; the census branch is land/bug-277-bank-reversal and a rounding branch land/bug-277-bank-rounding exists.
- 2026-12-02: built C (DEC-590): every stored bank = the exact mean of the marched bank over a centred 16 m window
  (`camberRoundM`, window shrinks symmetrically at run ends so start/end and the BUG-19 seed chain are unchanged).
  Census, 12 seeds, in lane: bank part at reversals 7.8/13.9/25.3 → 2.9/4.2/7.5 cm (med/p90/worst); slope step at slew
  corners 6.1/8.2/13.2 → 1.9/2.1/3.8 % (residual = l·r·4/16 from the 4 m point spacing). Steady-corner bank ≤ 0.03°.
  Fingerprint-world: network + junctions identical; surface/carve/tiles + profiles/poi/water/props move. Physics fp identical.
