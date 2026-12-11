---
id: BUG-323
type: bug
status: closed
severity: minor
opened: 2026-12-10
source: FEAT-386 lane (driver profiles), seed 1385724447
relates: FEAT-386, FEAT-293, src/autopilot.js (makeRoute), src/road.js (junction pads)
---

# BUG-323: junction exits up to 150° make switchbacks tighter than the Ranger can turn

## Next steps
- Owner call (card `bug323-switchback-fix`): the census says the junction decks are wide enough and the driving AI's
  line is the fault. Recommended: leave the junctions as built and give the AI a line across the pad (option 1 below).
- If option 1 is picked: it is driver work in the FEAT-386 lane (src/autopilot.js `makeRoute` + the soak's off-deck
  test), not world work. No generator change.

## Summary
The ticket's premise does not hold. Junction decks hold a turn the Ranger can make at 1191 of 1196 junctions over 21
story regions. The switchback on seed 1385724447 holds an 11.25 m arc (the truck needs 4.98 m). The AI leaves the deck
because its route turns at the node point, which sits at the back of the pad, 17–22 m behind where the roads join it.

## Description
**The census** (`node test/bug323-switchback-census.mjs --seeds=<list>`, not a gate, ~14 s a seed). It covers the story
region of seed 1385724447 plus 20 random seeds (`wip/bug-323/seeds.txt`). For every junction and every ordered pair of
its legs, it finds the widest single circular arc a driver can take from leg A to leg B. That driver enters along leg A's
heading at the mouth (where the leg's ribbon meets the pad) at any lateral offset, turns on one radius, and leaves along
leg B's heading. The whole path, including 5 m of lead-in and lead-out, must stay ≥ 1.0 m inside the pavement. That
1.0 m is half the track (0.72 m) plus the tyre, rounded. "Pavement" is the welded pad rings, the deg-2 connector strips
and every run's ribbon trimmed at its mouths, rasterised at 0.25 m. The radius is measured at the rear-axle centre.

**The Ranger** (data/ranger.js: wheelbase 2.85 m, maxSteerAngle 0.52 rad, track 1.43 m):
- full lock: 4.98 m at the rear-axle centre. Kerb to kerb (outer front tyre): radius 6.47 m, a 12.9 m circle.
- comfortable at 15 km/h: 7.08 m. That is 0.25 g, DEC-501's comfort figure. The speed envelope allows 6.6 m at that speed,
  so 0.25 g is the limit that binds.

**Numbers** (21 seeds: 1196 junctions with a pad or a connector, 4530 leg pairs turning ≥ 20°):

| | pairs | junctions |
|---|---|---|
| turn ≥ 120° (the switchbacks) | 492 | 236 (20 % of junctions) |
| widest arc on those: p10 / median | 12.75 m / 16 m | |
| below 15 m | 142 | |
| below 12 m | 22 | |
| below the 7.08 m comfortable 15 km/h radius | 4 + 6 U-turn pairs | 5 (0.4 %) |
| below the 4.98 m full-lock radius | 2 + 6 U-turn pairs | 4 (0.3 %) |

Per seed, the junctions below 7.08 m are: 2861157607 → 1; 1652560298 → 1; 1982883417 → 2; 1500635888 → 1. The other 17
seeds have none, seed 1385724447 included.

Widest arc on the ≥ 120° pairs, by the generator rule that made the junction:

| cause | pairs | narrowest | median |
|---|---|---|---|
| lattice site (corridors meeting where they were routed) | 292 | 5.75 m | 16 m |
| T promotion | 174 | 10.75 m | 15.75 m |
| deg-2 connector | 18 | 8.5 m | 16 m |
| crossing made an X (BUG-234) | 8 | 0 m | 10.25 m |

**The five junctions below 7.08 m are one class: two legs that leave the node side by side.**
- seed 2861157607 (−1200, 779), crossing X: a loop. Two short runs (40 m and 43 m) join this X to the same next node.
  They leave 78° apart, but at their mouths they head 20° apart, about 10 m from each other. The turn between them is
  160° with no arc. The deg-2 connector next to it, at (−1236, 796), holds 8.5 m.
- seed 1652560298 (−688, 992), lattice site, 4 legs: two legs leave 14° apart, so the mouths are pulled back to the
  37.5 m maximum and the pad reaches 38.6 m. One of those legs curls 108° between the node and its mouth.
- seed 1500635888 (−949, 2320), lattice site, 4 legs: two legs leave 6° apart, mouths at 37.5 m. The turn from one to
  the other is a 176° U-turn on a 5.75 m arc.
- seed 1982883417 (−685, −1830), T promotion, and (−657, −1844), crossing X: legs that leave the node in the same
  direction. A turn between them is a 179° U-turn.

This is the hugging-legs class (BUG-274, DEC-543/576/605), not a switchback class.

**Seed 1385724447, the reported site.** The junction at (296, −101) is a lattice site. All three legs leave it on one side,
headed 49°, −1° and −37°, so the pad pulls their mouths back 17.5, 22.4 and 22.5 m. The pad reaches 23.3 m.
- the soak's 146° turn: an 11.25 m arc fits on the pad, 2.3× the truck's lock radius.
- the 129° turn: 15.5 m.
- the soak's 97° turn: ≥ 30 m.

The soak's off-deck points at (289–299, −85 to −89) and (333, −144) are really off the pavement: none is inside a pad
ring, and they are 7–15 m from any centreline. Three things together cause it:
1. `makeRoute` (src/autopilot.js) joins the legs' polylines at the node point.
2. At a pulled-back pad, that node point is the back edge of the pad.
3. The route therefore makes the whole 146° turn at one point, with zero radius. The truck follows the route there,
   cannot turn, and runs off the back of the pad.

A second fault: the soak's off-deck test (`|lat| > halfWidth` from the route) does not know about pads. On a 23 m pad,
the truck can be on the deck and still count as off it.

**No generator rule limits exit angles.** The "150°" is the driving AI's own `MAX_TURN` (src/autopilot.js:45). That is
the sharpest exit it will choose. The router has no matching limit. Sharp leg pairs come from lattice sites and T
promotions, and the pad's mouth pullback (up to 37.5 m) is what gives them room.

**Options** (cost, then what changes in the world, then what the records say):
1. **Give the AI a line across the pad (recommended).** At a junction, `makeRoute` replaces the corner at the node
   point with the census's arc: mouth to mouth on the widest radius the deck holds. Where that arc is below lock (the 5
   hugging-leg junctions), it skips the exit or makes a three-point turn. The soak's off-deck test reads the real deck
   (the pad ring plus ribbons).
   Cost: one lane task in src/autopilot.js and test/drive-ai-soak.mjs, and the drive-ai gates re-baselined.
   World: no change. Every road, POI and fingerprint stays the same.
   Records: DEC-428/DEC-084 (the autopilot grows into the AI cars, ours to change). No junction ruling is touched.
2. **Cap the exit angle in routing.** No pair may turn sharper than about 120–130°, so a sharper fork is re-routed or
   not built.
   Cost: router work plus a census of the re-routed roads. 236 of 1196 junctions (20 %) have a ≥ 120° pair today.
   World: many roads move and POIs are re-picked (welcome for a generator win, but this one is not a win). Connectivity
   falls where a fork is dropped.
   Records: this runs against the T-promotion ruling (owner 2026-09-07: "a T always beats no T", the departure tests
   rank and never veto; it is in memory, no DEC holds it). It also runs against connectivity only goes up
   (feedback_connectivity_over_culling, DEC-591's reason) and against DEC-366 (chained forks). The census shows it fixes
   nothing the deck cannot already hold.
3. **A bigger pad at sharp exits.** Pull the mouths back further, or grow the pad at sharp pairs.
   Cost: pad and carve work in src/road.js plus the junction gates (junction-stitch, pad fill, ride).
   World: pads change at 20 % of junctions; roads, POIs and fingerprints change.
   Records: DEC-068 forbids round or flared pad rungs and node-centred bulbs (pads must weld). DEC-539 caps pad-fill
   slivers. Today's pads already hold ≥ 10.75 m at every ordinary sharp junction, so this buys nothing outside the
   hugging-legs class.
4. **Leave it; the AI makes a three-point turn.** This is option 1's fallback on its own. It is cheap, but on its own the
   AI would three-point turn at 1385724447's junction, which has an 11 m arc. Not recommended alone.

## Tracker
- [x] census: count and worst cases (21 seeds, 1196 junctions)
- [ ] owner call on the fix (card `bug323-switchback-fix`)
- [x] if option 1: the line across the pad in `makeRoute` + the soak reads the real deck (FEAT-386 lane)

## Decisions
- DEC-068: junction pads weld to ribbons; no round or flared rung, no bulb (rules out a bigger pad drawn as a disc).
- T promotion (owner 2026-09-07, memory project_t_promotion_rulings; no DEC): a T always beats no T; the departure tests
  rank and never veto. The 45 m crowding guard is not a rule. Owner 11-13: not sure the old ruling is still true, so ask
  before changing promotion. An exit-angle cap would need that ask.
- DEC-366: chained forks at one junction are allowed.
- DEC-543 / DEC-576 / DEC-605: two hugging legs are their own task; narrow fix; re-route floor 15 m. The 5 junctions
  below 7.08 m are this class.
- DEC-591 / DEC-606: router hairpins stay 12 m; roadMinTurnRadius stays 15 m, because changing it moves junction radii
  and roads.
- DEC-428 (with DEC-084): the autopilot is the driving AI, ours to change.
- DEC-501: 0.25 g comfort (used for the 15 km/h radius).

## Open questions
- Owner: which fix (card `bug323-switchback-fix`; recommended: option 1, the AI's line, no world change).
- Not measured: pad grade and crossfall along the 11 m arc. The census checks plan view only, so the truck's drive over
  it is the proof (the FEAT-386 soak after option 1).

## Links
- FEAT-386 (found it; its Log has the follow-up), FEAT-293 (the driving AI), BUG-274 (hugging legs)

## Files
- test/bug323-switchback-census.mjs (the census)
- src/autopilot.js (makeRoute, MAX_TURN), test/drive-ai-soak.mjs (off-deck test) — on the FEAT-386 branch
- src/road.js (pads, mouths), not to change under the recommendation

## Log
- 2026-12-10: minted from the FEAT-386 lane's report.
- 2026-12-10: census on 21 seeds (test/bug323-switchback-census.mjs). The decks hold ≥ 10.75 m at every sharp junction
  except 5 of 1196, all hugging legs. The AI's route corners at the node point at the back of the pad, and that is the
  fault. Options and card drafted; nothing built.
- 2026-12-10: option 1 built on land/feat-386-driver-profiles (bbbdabfa). makeRoute's `onDeck` (profiled drivers only; the
  default route is bit for bit) joins a ≥ 45° junction turn on the widest arc (≤ 30 m) whose path keeps 1 m of deck either
  side, entry ≤ 40 m back on the arriving leg, exit ≤ 40 m out on the next; an exit below 5 m (full lock) is not taken.
  The soak's off-deck test reads the deck (`deckOf`: the pad query + halfWidth of a run). Over 2 seeds × 3 km, all nine
  profiles spend 0 s off the deck within 30 m of (296, −101); today's driver, which still turns at the node, spends 33.6 s
  there. Full table in FEAT-386's Description. Not measured: the 5 hugging-leg junctions (none on these seeds).
- 2026-12-10: closed. The junctions hold the truck (5 of 1196 below 7 m, all BUG-274 side-by-side legs); the AI turned at the pad's back edge. Fixed in the driver (FEAT-386: mouth to mouth on the widest arc), landed with FEAT-386.
