---
id: FEAT-403
type: feature
status: open
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "This ties into tutorial work ... I think this will fall out as we restructure the tutorial ... Added to the tutorial rework debt ... tut burden"
relates: FEAT-184, FEAT-229, FEAT-395, FEAT-400, DEC-713
---
lane: A (tutorial lane), Sonnet text; folds into the FEAT-184/229 restructure

# FEAT-403: Tutorial rework debt: the playtest rows the owner tagged for the restructure

## Next steps
Owner restructures the tutorial; whoever builds it takes these four rows as acceptance. Nothing here is built alone.

## Summary
One home for the findings the owner tagged as tutorial burden, so they are not separate tickets. They are rows, to be satisfied by the tutorial restructure (FEAT-184 / FEAT-229).

## Description
Source: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets).

Rows:
1. [moms-five-dollars] The wallet goes $0 to $5 at Mom's with no line, and the clock jumps 7 am to 8 am. Owner: "Mom should explain she's topping you off after you get back from Larry's issue." FEAT-395 already tracks her top-up (DEC-713); this row is the spoken line, and the clock jump.
2. [fuel-lamp] Needle on E with the lamp lit for 14 min before Mom says "plumb outta gas" (14:58, after the shop). Owner: "I think this will fall out as we restructure the tutorial but yeah I guess this is a problem."
3. [first-job-tip] The tutorial job reads Base pay $1.00 / Speed tip $0.00 / off the books after a D: the first thing earned is nothing. Owner: "Added to the tutorial rework debt."
4. [key-strip] The side strip of keys (V, Tab, hold B, Z, X, N, J) is never introduced; V, X and hold B are not taught in the first hour. Owner: "tut burden". The how-to page (FEAT-395) may carry part of it.

## Tracker
- [ ] Mom says where the $5 comes from, and the clock jump is explained or removed
- [ ] Fuel lamp / low tank is spoken to before the 14-minute silence
- [ ] First job pays something the player can see (pay and tip not both nil)
- [ ] Key strip keys introduced (V, X, hold B at least) or labelled

## Links
.planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)

## Files
data/dialogue.js · src/tutorial*.js · src/hud.js (key strip)

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
