---
id: FEAT-388
type: feature
status: open
severity: minor
opened: 2026-12-10
source: owner chat 2026-12-10 (DEC-681)
relates: FEAT-386, BUG-324, DEC-681, src/autopilot.js
---

# FEAT-388: AI drivers as two sliders, skill × pace, with four named presets

## Next steps
- Touge S (≤ 0.652 × par) not reached: manual 0.664 (A), auto 0.681 (A), 0 trouble.
- The automatic's WOT gap (0.52 of the plan-limit model) is the box's, not the driver's (f388j, Log 2026-12-14): an owner call on
  the 4R44E model (kickdown projection, load read from a traction-capped pedal, no converter lockup) before more auto driver work.
- The 24 % hairpin crawl was autoplay's job route (2D 25 m map line), fixed in test/autoplay.mjs; re-read in the next FEAT-400 run.
- Drunk off-deck around 30 s is its character (DEC-708).

## Summary
DEC-681: skill (precise ↔ sloppy, 0–1) × pace (slow ↔ fast, 0–1) replace FEAT-386's 3×3 steps. Presets: grandma (low skill,
low pace), drunk (low skill, high pace), touge opponent (high skill, high pace), law-abiding (high skill, moderate pace).

## Description
Owner rulings (DEC-681):
- Lane violations emerge, in about this order of how much: drunk > touge > grandma. Law-abiding keeps its lane.
- Every driver tries to keep the proper lane on straights.
- Touge should countersteer, but only as it falls out of pace optimization (driving at the grip limit); do not script it.
- good/careful (86 km/h, 0.42 μg) is not fast enough to race the owner: touge must be. Calibrate the top end against the
  truck's real limit (cornering near the friction circle, braking near full pedal), not against today's reckless numbers.
- bad/careful accelerates too fast and brakes too hard for a grandma: grandma's pace sets gentle throttle rise, low braking
  and cornering budgets, and a low cruise.
- The default (no profile: the bench, the gates) stays the DEC-678 driver, expressed as a point on the sliders.
- Debug → Driving AI: two sliders plus the four preset buttons.

## Tracker
- [x] skill and pace continuous; FEAT-386's named levels map onto them (driverOf in src/autopilot.js)
- [ ] four presets; the owner watches each
- [x] drive-ai soak table per preset (speed, lane error on straights and bends, off-pavement, spins), lane violations in the
      ruled order
- [x] touge measured against the truck's limit (lateral g used, braking g used, lap time on a fixed stretch)
- [x] DEC-690: grandma pace 0.05; throttle cap 0.4 + 0.6·pace (touge 1.0); portals and junctions smooth; lawful keeps its lane
- [ ] DEC-685: touge time ≤ 0.652 × par (0.696 auto / 0.694 manual A on nine worlds at latMax 1.85, 2026-12-13)
- [x] engine braking counted against the rear friction circle (latMax 1.85 clean on both boxes; seed 909892992 bend no spin)
- [x] DEC-699: right-hander apex on the right (0/10 tight right apexes in the left lane, was 1/10); tank slapper damped
      (101 → 11 steer-oscillation episodes in 18 km); power band on a manual (braking rpm p50 1945 → 3522)

## Decisions
- DEC-681 (supersedes DEC-678), DEC-685 (touge S pace), DEC-690 (grandma 0.05, throttle by pace, portals, junctions, lanes).
- DEC-698 (supersedes DEC-690: the climb allowance stays), DEC-699 (touge aims for S, holds the power band; the watch notes).

## Open questions

## Links
- FEAT-386, BUG-324

## Files
- src/autopilot.js, src/debug.js, test/drive-ai-soak.mjs

## Log
- 2026-12-10: minted.
- 2026-12-11: built on land/feat-388-skill-pace: driverOf(skill, pace), K = 0.7 + 0.75·pace (cruise ×K, kLat/kBrake/foot ×K²,
  cut 24→78 m above K 1), PRESETS, debug sliders + 4 buttons, soak columns (straight lane, brake g, countersteer s).
  drive-ai gate PASS unchanged (p99 2.48, worst 2.5: default = skill 1, pace 0.4 = DEC-678). Preset soak was mid-run at stop.
- 2026-12-11: soak round 1: touge 25.5 s off-deck, on its side, 1.05 g p99 (kLat 0.88 μ). Fixes: corner budget capped by skill
  (latMax 1.3 precise … 1.69 sloppy), cut stops at 60 m, throttle travel ≤ K², brake pedal ≤ 1.5·K² × budget. Round 2: touge
  2.9 s off, grandma brake g p99 0.26. Affected gates 5/5 green (cdp-smoke, pad-e2e need --browser).
- 2026-12-12 (branch land/feat-388-steer, main merged in): steering through the bicycle model with slip; a racing LINE
  (8 m station grid, min-Σκ⁴ offset relaxed in a corridor set by pace: line 0 below pace 0.5 = own lane, 1 from 0.8 = whole
  deck); friction circle in the braking pass; throttle cap 0.4 + 0.6·pace; braking × K^2.3; brake ceiling plus g·sinθ on
  descents; gentle junction turns (10–45°) on pad arcs up to R 120. Soak 3 random worlds × 3 km (909892992, 1385724447,
  220671609); over-centreline s = straight + sweeper + hairpin + junction + portal (the after rows split context by the
  road's radius, the before rows by the line's, so per-context times are not one-to-one):

  | preset | km/h before → after | time/par before → after | full-throttle s | over centreline s (before → after) | junction steer-rate p99 | off-deck s | interventions |
  |---|---|---|---|---|---|---|---|
  | today | 51.1 → 49.4 | 0.957 C → 0.990 C | 78.9 → 7.1 | 30.3 → 6.4 | 4.24 → 1.29 | 0.9 → 1.6 | 0 → 0 |
  | grandma | 38.5 → 34.9 | 1.269 D → 1.405 D | 0 → 4.8 (climbs) | 34.0 → 16.1 | 3.14 → 1.06 | 0.8 → 1.1 | 0 → 0 |
  | drunk | 56.2 → 57.8 | 0.872 C → 0.844 C | 125.8 → 7.0 | 66.3 → 142.9 | 7.69 → 1.29 | 5.3 → 3.3 | 1 → 0 |
  | touge | 63.0 → 67.3 | 0.775 B → 0.723 B | 136.9 → 167.5 | 57.1 → 110.3 | 7.21 → 1.44 | 0.0 → 3.1 | 1 → 0 |
  | lawful | 52.8 → 51.3 | 0.926 C → 0.954 C | 85.0 → 6.9 | 36.3 → 9.1 | 3.84 → 1.06 | 0.5 → 1.4 | 0 → 0 |

  Lawful by context after: straight 0, sweeper 4.2 s/1, hairpin 0.2 s/2, junction 4.7 s/1, portal 0. Order drunk > touge >
  grandma > lawful (DEC-681). Portals: 0–1.2 s over, brake g p99 ≤ 0.17 (was 0.49 today). Touge lat g p99 0.73.
  S gap: touge corners at 0.57 g (latMax 1.7) of a ~0.65 g skidpad and brakes at 7.0 m/s². Junction pads keep the lane
  (a touge on the line spun off a −95° pad). Par assumes μ 0.72 on the centreline. Wider budgets spun or rolled it; best
  seen 0.683 with a looser line that left the deck more. today/lawful rows ran at 3676f9f3 (before the descent brake
  ceiling, 785df106); grandma and drunk at the head. Gates at 63ecfee5: affected 4/4 green (drive-ai, drive-ai-manual,
  drive-ai-manual-2, rumble-cruise; cdp-smoke and pad-e2e need --browser). `node src/autopilot.js` PASS.
  Commits: 78e3f8ad 99b15a9d afdc6967 a8096b05 742cd8ab 090fd761 b9730c41 40197ed9 783ed831 3e47568f cb8c6353 23d1a5ab
  b138f916 55ca02a7 3676f9f3 785df106 63ecfee5.
- 2026-12-12 04:35: LANDED on main (merge of 43082c92): gates 4/4, cdp-smoke PASS 49 steps, pad-e2e ALL OK; 8002 rebuilt. Stays open for the three owner cards.
- 2026-12-12 night: owner cards: climb allowance KEPT (DEC-698, supersedes DEC-690); touge keeps aiming for S via the loop, holds the power band on decel with a manual (DEC-699); watch: "phenomenal … like 85% there" — tight right-handers go into the LEFT lane though the racing line puts the apex on the right; full pace + full skill can oscillate into a tank slapper; does not always follow the line (right turns); could push harder without crashing. Follow-up lane queued.
- 2026-12-13 (f388b, land/feat-388-line-2, 4afe8f03): DEC-699 watch notes. Bend set-up zone leaves the lane spring + a line
  time term (hairpins apex inside): tight right apexes in the left lane 1/10 → 0/10. Front-slip 0.15 s lag + look cap 40 m:
  oscillation 101 → 11 episodes / 18 km. Manual power band: braking rpm p50 1945 → 3522, 0.716 → 0.719. latMax 1.85 ran
  the automatic clean (0.695) but spun the manual on a −24 % bend (engine drag): kept 1.7. Gates 5/5 green (affected).
- 2026-12-13: DEC-699 follow-up landed on main (land/feat-388-line-2 4b7f68a9): right apex in-lane 1/10 → 0/10, slapper 40.8 → 4.5 s per 18 km, manual braking rpm in band 2 → 82 %; time/par flat 0.705 (latMax stays 1.7: the manual spun at 1.85 on a −24 % bend). 5 gates, smoke, pad green; 8002 rebuilt. Owed: touge watch, drunk off-deck 3.3 → 16.9 s/9 km. Next: engine braking in the brake plan.
- 2026-12-13 (f388c, land/feat-388-engine-brake, 2a9f7a48): rear-axle friction circle in the brake plan (brake share β + engine drag
  + flywheel through the gearing vs μ·gripLoad of the rear load after grade/decel transfer); bend speed, decel cap, gear floor, ff
  credits the engine. latMax 1.85: seed 909892992 bend 1 int/55 s off → 0/0.7 s; 9 worlds × 3 km auto 0.696, manual 0.694, 0 int
  0 spins. Manual braking rpm in band 82 → 30 % (DEC-699 conflict, owner). Unverified: presets (c3), band-first (c4), gates.
- 2026-12-13 (f388c, 8242f3c2): band-first variant (always the band gear, softer braking) on the manual: 0.718 B, 0 spins, 2 rejoins,
  40.8 s off deck, braking rpm in band 86 % (honest 0.694, 9.8 s, 30 %). The rear ellipse at the pace budgets crawled grandma on
  descents (seed 1385724447: 1.8 km of 3, 7.07 × par): the circle is now the believed grip, whole. Re-soak running: wip/feat-388c/c5-*.log.
- 2026-12-13: engine-braking step on land/feat-388-engine-brake (CarGame-p50pad, 5230f43f; gates 5/5 green): rear friction circle with engine drag, latMax 1.85; touge 0.689 manual / 0.693 auto (A), 0 spins; presets today/grandma/lawful unchanged (grandma crawl fixed 8242f3c2); drunk 27 s off deck (pinning its latMax did not help, reverted). HELD: it lowers braking rpm in band 82 → 44 %, against DEC-699 → card feat388-band-vs-grip (band-first B measured 0.718). Card feat388-drunk updated.
- 2026-12-13: owner chose A, honest physics (DEC-707 supersedes DEC-699), and kept the drunk (DEC-708). Merged to main.
- 2026-12-13: engine braking landed on main (15d1e04e; 5 gates, smoke, pad green; 8002 rebuilt). Next lane f388d (land/feat-388-min-time, CarGame-p50pad): DIAG_PAR split of the gap to S (0.652): braking phases +44 s, accelerating +27 s, holding +11 s; a min-time line energy (d5a54f4a) being soaked.
- 2026-12-13: owner watch (card feat388-watch-2, 8002 = DEC-699 follow-up build): "touge (and others) is hesistant to upshift esp driving uphill. I suspect it's worried that the next gear will bog but it's too conservative about that. otherwise very good" → next for lane f388d after the brake feed-forward fix.
- 2026-12-13: landed on main (merge of land/feat-388-min-time b6ac7a67; 5 gates, smoke, pad green; 8002 rebuilt): brake feed-forward reads only the next 1 s of the plan (skill-scaled: drunk 4.2 s, grandma 7.5 s), full-lock ease-off lifts to the envelope speed, manual upshifts when the next gear gives the asked wheel torque +15 % (> 2000 rpm). Touge 0.677 auto / 0.673 manual (A), 0 trouble; today/grandma/lawful faster and clean; drunk 28 s off deck auto (3 spins, 2 stuck), 53 s manual. Plan-limit with the truck's real accel 0.630, so S (0.652) needs tighter tracking still. Next: the remaining feed-forward loss (20 s) and part-throttle (36 s).
- 2026-12-14 (f388e, land/feat-388-track baf28afd, not landed): main d09b5b46 re-measured after road.js changed: auto 0.682 (1 lost-the-road) /
  manual 0.682 (1 rejoin). Branch: throttle cap = the rear axle's friction circle, from the gear's pull at the operating point (torque ×
  ratio, × the converter on the automatic), not 1.3(1−x²) of the pace budget; the oversteer lift only once the rear is past 0.3 αopt
  (it fired at 55 % of peak); the brake capped by the circle of the bend it steers for; ff lead 0.25 s. Manual 0.671 (A), 0 trouble;
  automatic 0.697 (seed 1057705805 0.852, seed 909892992 cannot turn round). Logs wip/feat-388e/b7-*.log, a0-* (baseline).
- 2026-12-14 (f388f, land/feat-388-track f3025cc8): seed 1057705805 had three causes: (1) a phantom bend: the 3-point radius on the
  8 m grid read 0.1 m of line drift as R 314 → 138 at 35 m, full brake on a crest; the line is now held 1 s past the look-ahead
  (HOLD_T); (2) the oversteer lift fired on 0.009 rad of balance at 31 m/s (fixed 0.1 rad/s margin), now 0.03 rad of slip above 9.5 m/s;
  (3) the steering's slip off the tire curve's inverse asked 0.19 rad light over a crest; corrections now go through the small-slip
  slope. Seed 909892992: the plan stopped AT the end, the speed loop 8 m short, so it overshot to 3.8 m; the plan now stops 8 m short.
- 2026-12-14 (f388h, 0b5f62c8): dropped the bend friction-circle brake cap and the 0.25 s + reaction brake lead (back to main's
  0.5 s). Together (neither alone) they ran the drunk off the road: its steering limit cycle (~1.3 s, ±0.2 rad at 25 m/s) grows into
  a fishtail, the circle read the pursuit's correction curvature (huge while sliding) and cut the brake 0.59 → 0 mid-slide, after a
  later lead. Drunk 6 seeds: 1 int / 31.8 s (main 3 / 54.9). The bend circle is a dead end unless it reads the LINE's bend and is
  re-proved on drunk over 6+ seeds (kLineNow alone, tried: 4 int / 108 s). Logs wip/feat-388h/.
- 2026-12-14: LANDED land/feat-388-track (83e4627b) on main: touge auto 0.682 → 0.681 (A), manual 0.682 → 0.676 (A), trouble
  1 → 0 (9 seeds); drunk 0 int / 16.8 s (main 1 / 20.2 s), grandma bend p99 2.92 (main 2.82), today/lawful = main. Kept: rear-axle
  throttle cap, oversteer gate, 1 s line hold, slip-balance margin, small-slip steering, dead-end stop 8 m short. Dropped: the
  bend friction-circle brake cap and the extended brake lead (drunk fishtail). 5 gates, smoke PASS, pad OK; 8002 rebuilt.
  S (0.652) not reached; remaining manual leaks: part throttle ~50 s, braking ~23 s, full throttle ~26 s per 27 km.
- 2026-12-14 (from FEAT-400 runs 2 and 3, for the next driver step): on the 24 % hairpin at x −1047, z −585 (seed 3260616168) the DEFAULT
  driver (pace 0.4 → thrMax 0.64) held exactly 0.64 throttle, first gear, 1806 rpm, 2–13 km/h, and fell off the inside of the bend three
  times. The climb rule at src/autopilot.js:569 should lift the cap to 0.27 + 3 × 0.24 = 0.99 there, so either `gr` is not reading that
  grade (smoothed / sign / sampled ahead of the bend) or `u` / `cap` / the foot rate holds it. Worth a repro at that pose before S work
  touches throttle. Runs: wip/feat-400/pc-60min-2 and pc-60min-3 (SYNTHESIS § 2, blind spots 7 and 5).
- 2026-12-14 (f388i, land/feat-388-s): split on main, manual per 27 km vs the feasible plan: part throttle 43 s (circle 30, loop 7,
  foot 4, oversteer 2), brake 31, full 19. The circle's 23 s sat at 10–15 m/s, 0.16 g: 1st on a 10 % climb on the limiter (5600 rpm),
  the road speed reading 4700 (the drive tire runs 10–16 % slip), under the 5335 upshift. Now a band driver reads the tach (road rpm ×
  the measured slip, held through a shift; band > 0.5 only: read by all, drunk 3 → 7 int in 6 seeds). Manual 0.676 → 0.664, circle
  loss 30 → 7 s, 0 trouble; auto 0.681 = main. 5 gates green. Logs wip/feat-388i/.
- 2026-12-14: LANDED land/feat-388-s (b54f011c, merge c83e57ea): the manual's upshift, power-band downshift and rear-circle throttle cap
  read the tach (road rpm × measured drive-wheel slip, held through a shift), for band > 0.5 drivers (touge). Touge manual 0.676 → 0.664 (A),
  auto 0.681 unchanged, trouble 0; presets byte-identical. 5 gates, smoke PASS, pad OK; 8002 rebuilt. NEXT: the automatic (its WOT accel
  is 0.52 of the plan's; WOT shifts + converter), then the 24 % hairpin throttle repro above.
- 2026-12-14 (f388j, land/feat-388-climb): the 24 % hairpin crawl was the HARNESS. autoplay drove a job on the mission's map line
  (mission.js samplePoly: x, z every 25 m, no y), so every grade read 0 (cap = pace's 0.64) and the R 19.5 m hairpin's 25 m chords cut
  the inside. Now it drives mi.segments every 4 m with deck heights. Repro `drive-ai-soak --seed=3260616168 --from=-1010.6,-446.9,2.4,-7.7
  --params=<capture> --pacex=1.3 --job=map|deck`: map 0.64, off the road, rejoin fails, 103 s / 0.4 km; deck 0.95 up 25 %, on deck, 45 s.
  Auto WOT gap = the box's: 1→2 at ~4060 coupled (load from the traction-capped 0.75 pedal), then 2→1 kickdown refused by the 4 s
  projection (29 % of WOT in 2nd where 1st is in band), converter SR 0.86 forever (14 %). Lookahead 1 s tried: 0.54 → 0.46. src unchanged.

- 2026-12-15: **LANDED the climb fix** (land/feat-388-climb 002c8da8 merged on main): autoplay drives board jobs on the priced route (4 m, real road heights) instead of the 25 m height-less map line; drive-ai-soak gains --from/--params/--job/--pacex. Gates 3/3 green, smoke PASS, pad OK, 8002 rebuilt. Proven in the PC's run 5c (0 hairpin reseats, 186 s under 20 km/h vs 545). The automatic's 0.52 gap is the 4R44E model: owed card feat388-auto-box.
- 2026-12-17 orchestrator: landed. Touge auto 0.681 -> 0.675 of par (9 seeds, 0 trouble; manual 0.664). 64 affected gates green --serial; fingerprint-physics differs from step 100 (lock-up, expected).
- 2026-12-21 — cut to Later under ship mode (DEC-810 rule 5): autoplay tooling, not the game.
