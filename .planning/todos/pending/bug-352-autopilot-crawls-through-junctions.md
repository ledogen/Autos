---
id: BUG-352
type: bug
status: open
severity: major
opened: 2026-12-24
source: owner, 2026-12-24, watching the PC's playtest — "the auto drive system really struggles to get through intersections in a timely manner"
relates: FEAT-293, FEAT-388, FEAT-400, BUG-323, BUG-350, DEC-084, DEC-690, DEC-698, src/autopilot.js, test/autoplay.mjs, test/drive-ai-soak.mjs
---
lane: AP

# BUG-352: the driving AI crawls through the turns of a planned line

## Next steps
Nothing owed on the driver. The playtest loop's next PC run shows it: its tutorial should end about 40 s sooner (below).

## Summary
On a line it was given (the tutorial's GPS line, a job's route) the driver took every real turn at a junction at 3 m/s on full
lock, often a wheel's width or more off the pavement, 12 s for what takes 7. The line ran corner to corner through the node
points, and only the driver's own random route knew how to cross a junction on an arc. Now both do.

## Description
### What was measured
The PC recordings keep frame times only, no position, so the passages were driven headless on the real physics:
`node test/drive-ai-soak.mjs --passages --job=deck --skill=1 --pace=0.75 --km=6 --seed=…` is a mission's line with the tutorial's
driver, one printed line per junction passage (a node of degree 3 or more, entered to 40 m).

### Cause
1. A planned line is ONE edge. BUG-323's pad arc is laid where two edges join, so a line's own junctions never got one: the path
   turned 90 to 140 degrees at the node point, which on a pulled-back pad is its back edge. The speed plan read that corner as a bend of
   R 5 to 8 m; the hands met full lock; the full-lock rule then asks 0.7 of the speed down to 3 m/s; and it still ran wide.
2. Where an arc was laid (free roam), the driver still held its lane 2.5 m right of it. The arc is the widest the deck holds, 1 m
   off the inside edge, so on a right turn the lane made R 8.4 into R 6 and ran off the pavement; on a left turn with no deck outside the arc
   it ran off the outside.

### Fix (src/autopilot.js)
1. `makeRoute` with `onDeck` lays a line's corners (a vertex that turns 10 degrees or more, over twice its neighbors) on the pad arc too.
   test/autoplay.mjs hands it the deck for the GPS line and the job route.
2. Such an arc is itself the line to drive (`mid`), reached and left at 0.12 m of offset per m. A left turn with deck to spare keeps its lane.

No budget, look-ahead or speed rule changed: a turn is taken at the plan's own sqrt(aLat R).

### Before and after
Thirty passages on three random seeds (826088078, 2079903519, 995876323), the same lines before and after. Seconds within 40 m of
the node, means; a "before" of 3 m/s is the full-lock crawl.

| turn | passages | seconds | lowest speed, m/s | off the deck, s | rejoins |
|---|---|---|---|---|---|
| tutorial driver, all | 18 | 8.7 -> 6.2 | 7.8 -> 10.7 | 10.8 -> 0 | 0 -> 0 |
| ... of them over 100 degrees | 6 | 12.2 -> 7.3 | 2.9 -> 6.6 | 7.5 -> 0 | 0 -> 0 |
| job driver, all | 12 | 9.2 -> 6.2 | 6.7 -> 10.5 | 12.6 -> 0 | 2 -> 0 |
| ... of them over 100 degrees | 2 | 15.3 -> 6.9 | 2.8 -> 7.0 | 9.7 -> 0 | 2 -> 0 |

The driver stopped at none of them, before or after. The sharp turns now run at the plan's own corner speed for the arc (R 10 to 17 m:
6 to 9 m/s). A road straight through a junction was 3.2 s before and 3.1 s after at 24 to 26 m/s.

The tutorial's six driven legs on its own seed, same rig: 566 s -> 525 s (within 40 m of junctions 153 -> 113 s), 17 s off the deck -> 0.
In the real page (headless, this Mac) the tutorial then ended after 914 s with no reseat; the PC's runs before the fix ended at about 950 s.
Free roam (the network route, `--skill=0.5 --pace=0.75`): the arcs were there already, so the times stand;
over 20 passages on three seeds the seconds off the deck at junctions go 5.8 -> 1.1.

### Left alone
In a fenced world (`keep`) a junction whose other roads all leave the fence is a dead end, and the driver turns round on the pad: 21 to
28 s. It is 2 of about 28 arrivals per seed in a 1.5 km test region, never in free roam (no fence), and never on a planned line.

Free roam's worst places are not junctions: seed 288320931 puts this driver (skill 0.5, pace 0.75) 30 s off the road in 7 km
before this change and 33 s after (before, it gave up near (915, -92)). Not looked at here.

## Tracker
- [x] Passages measured, the cause named with numbers
- [x] Turns taken at the radius' speed; no excursion, stop or trouble on the measured passages
- [ ] Seen on the PC's next playtest run

## Files
`src/autopilot.js` · `test/autoplay.mjs` · `test/drive-ai-soak.mjs`

## Log
- 2026-12-25: built and measured as above. Gates: autopilot self-check (a line's corner is the same arc as two edges' join), drive-ai,
  bug327-fence-edge, autoplay-lib, privacy-scrub green. Not run: the full suite, the full smoke, the manual-gearbox drives.
