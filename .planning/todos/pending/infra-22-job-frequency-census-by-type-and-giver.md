---
id: INFRA-22
type: infra
status: open
severity: minor
opened: 2026-12-02
source: owner, tracker inbox 2026-12-02 — "What kinds of missions come up all the time? I.e. propane pallet And what missions come up basically never? The combination of job type and certain places posting only certain jobs makes it unclear to me."
relates: src/poi.js, data/offers.js, src/offers.js, .planning/story-mode/missions.md
---
lane: unplaced

# INFRA-22: Census of how often each job type and each giver's jobs come up

## Next steps
On main since 2026-12-02 (01a3ea27). Census script `tools/job-census.mjs` and the 300-seed table are on main. Left: the owner reads the table and decides whether any weights change (a separate ticket).

## Summary
MEASURED (300 random worlds, 5 game days each, region 1, nothing taken; tool `tools/job-census.mjs`, full table `.planning/research/job-census-2026-12-02.txt`). Two views: by distinct offers posted, and by time an offer sits on a board. By time on the board the commonest jobs are takeout (15 %), firewood and Larry's papers (6 % each), the empty propane pallet (4.4 %), job box (4.0 %), tyres (3.5 %), eggs (3.4 %), scrap drums (3.3 %), windshield (3.0 %), private note (2.8 %). Of 106 job things, 85 sit under 1 % by time on the board, 50 under 0.3 %: all the general-store sundries (axe, shovel, chainsaw, screws, rope, ...) at 0.03 to 0.05 %. Nothing is impossible: all 106 things and all POI types that can post do appear; the only dead end is the gas pump (posts nothing, receives nothing, by design). The school and office each hold about 43 offer-hours per world against 93 for one residence, but equal the gas station and tackle shop; they are not rarer than the other single-instance POIs, just single. Nothing was rebalanced.

## Description
The owner's question, quoted above. Measure on random seeds (never seed 6 alone): for each job type (propane pallet and the rest), the share of all offers over a sample of worlds and the number of worlds where it never appears; the same per giver type, since some givers post only some jobs. Report the table with the combined type-by-giver view, name the types under a low share, and say what weights or giver lists produce it. Real numbers, no invented answer.

### Result (2026-12-02, lane agent)

Method: the census builds the real region-1 roster (`POI_ROSTER`: 1 mom, 1 Larry, 4 pumps, 1 gas station, 2 auto shops, 1 food vendor, 1 general store, 1 tackle shop, 1 firewood yard, 1 work site, 5 residences, 3 farms, 1 office, 1 school, 1 doctor, 1 stranded motorist), makes an `OfferBoard` per random seed, and steps it every quarter hour through 5 game days from hour 6. Nothing is ever accepted, so every slot just turns over on its own expiry. Two measures: DISTINCT (each offer counted once; a 2 h takeout offer turns over about 12 times a day, so takeout is 74 %) and LIVE (each offer weighted by the hours it is on a board, which is what a player arriving at a random moment finds). Use LIVE for "what do I see".

Families (live share, spread over 300 worlds): delivery 48.8 %, freight 17.4 %, fragile 16.2 %, haul 6.0 %, papers 6.0 %, demolition 5.5 % (absent from 9 of 300 worlds).

Givers (live share): residence 23.5 % (5 of them), takeout vendor 15.4 %, farm 14.0 % (3), auto shop 9.6 % (2), firewood yard 6.0 %, Larry 6.0 %, work site 4.6 %, doctor 4.6 %, motorist 3.1 %, general store 3.1 %, tackle shop 2.9 %, gas station 2.9 %, school 2.2 %, office 2.2 %. A single-instance giver is absent entirely from 2 to 5 % of worlds in 5 days (the budget of 12 shared slots lands on it by chance).

Why the same thing is common in one place and rare in another: a giver picks its FAMILY evenly, then a thing evenly inside that family. So a thing's chance at a giver = 1 / (the giver's families) / (its things in that family). The empty propane pallet is 16.7 % of a residence's freight pick but only 2.8 % at the general store; the general store has 3 families and many things per family, so each of its things gets 1.6 to 2.8 %, and the store itself holds a slot only about 3 % of the time. The doctor's note is 25 % of the doctor's offers, but the doctor is on the board 4.6 % of the time. Firewood, takeout and papers are 100 % of their giver, and their givers (one each, always on) make them common.

Cannot appear: none. Every thing has at least one roster giver and a reachable destination. Not receivers: the gas pump (NOT_A_DESTINATION, and no SOURCES row) is the only POI type that neither posts nor receives. Mom's house posts nothing (no SOURCES row) but receives 88 destination-weights per world. The food vendor posts a lot but receives only 0.8 % (no tagged thing lists it, only generic ones reach it). The stranded motorist (3.1 % posted, 1.8 % received) and the doctor (4.6 % / 1.7 %) and the firewood yard (6.0 % / 1.6 %) receive little for the same reason.

Stability: giver and family shares are stable (sd 0.2 to 5 points of live share); thing shares are noisy because only about 40 non-food offers are posted per world over 5 days: the empty pallet is absent from 12 of 300 worlds, the full propane pallet from 220 of 300.

Not modelled: where the player is and what they take (a taken slot locks and turns over differently), par and deadlines, whether a route exists (a destination wish counts 1/n at each of the n POIs that fit; no roads), the planner's re-roll of an offer that duplicates a sibling (BUG-88), run state (rank, money, tutorial, towing, sleep), the camp requisition lines, regions beyond one, and the real POI count if a pad fails to place. Reward items: the 5-day window means `diffLSD` (minDay 3) only counts from day 4.

Tables (all of them, with per-seed min..max, sd, worlds absent): `.planning/research/job-census-2026-12-02.txt`. Reproduce: `node tools/job-census.mjs --n=300`.

## Tracker
- [x] Census script over at least 24 random seeds, offers by type, by giver, and type by giver (tools/job-census.mjs, 300 seeds; lives in tools/, not test/, since it is not a gate)
- [x] Table reported to the owner, with the rarest and commonest types named (file above; owner has yet to read it)
- [ ] Owner decides whether any weights change (a separate ticket, never decided here)

## Log
- 2026-12-02: minted by the intake scribe from the owner's inbox note. Nothing measured yet.
- 2026-12-02: census built and run by a lane agent (branch tools/job-census). No weights touched.
- 2026-12-02: on main: landed on main (01a3ea27).
