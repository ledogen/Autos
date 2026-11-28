---
id: FEAT-279
type: feature
status: open
severity: minor
opened: 2026-11-17
source: owner, 2026-11-17 (inbox) — "We should work on adding world clutter to make it feel more interesting. I'd like to see a proposal for making the sign system functional. I think wor…"
relates: FEAT-72, ASSET-31, FEAT-278
---
lane: Engine & world

# FEAT-279: A proposal for making the road-sign system functional

## Next steps
The proposal is answered (DEC-501) and Tier 1 is built as FEAT-72 (`land/feat-72-road-signs`, owner's look card `feat72-signs-look`). Close this ticket when FEAT-72 lands; Tier 2 (bend / hairpin faces, MPH and grade plaques, hidden side-road sign) is a new ticket the orchestrator mints.

## Summary
The signs are built (ASSET-31) but nothing places them. The owner wants a proposal for a functional sign system: little signs marking hairpin turns, steep grades and the like that reflect what the player is about to see.

## Description
Owner's words, verbatim (inbox 20261118013441-v9hd):

> We should work on adding world clutter to make it feel more interesting. I'd like to see a proposal for making the sign system functional. I think world clutter can go in after the initial loading screen. Since the player doesn't see it all at once, it can stream in slowly right after a new game is started. It would be cool to mark things like hairpin turns, steep grades, etc. with little signs that actually reflect what you are going to see. 
> Separately, but still as part of the world clutter system, I think we could put random mailboxes around.

One owner message (inbox 20261118013441-v9hd) split into three tickets: FEAT-278 (the clutter system and its streaming), FEAT-279 (the sign-system proposal), FEAT-280 (random mailboxes).

## Tracker
- [x] A written proposal reaches the owner (what each sign marks, how it is placed from road geometry, how it never lies): the deep dive, 2026-11-18
- [x] The owner picks from it before anything is built (DEC-501, 2026-11-20)
- [x] Tier 1 built to DEC-501 (FEAT-72, 2026-11-26)
- [ ] Tier 2's bends and plaques (DEC-501 "Tier 1, then Tier 2"): needs its own ticket and new sign faces

## Decisions
- 2026-11-20, owner: DEC-501 (the dive's picks, verbatim there).

## Open questions
- Which hazards get a sign (hairpin, steep grade, others)?
- Is a proposal enough for the alpha, or is it post-alpha? He said nothing on release.

## Links
FEAT-72, ASSET-31, FEAT-278, FEAT-26 (the slide finder that can vouch for signRockslide), BUG-216 / BUG-97 (junction sags) · dive: `.planning/dives/FEAT-279-signs.html`

## Files
FEAT-72 (road-furniture placement) · assets/models/sign-*.glb

## Log
- 2026-11-17 minted by the scribe from the owner's inbox (20261118013441-v9hd).
- 2026-11-18 lane u: proposal written as a deep dive (14 questions). Census of 12 random seeds' story regions (552 km): the world places 0 signs; the demolition old sign line is ~1 in 8 true; per km per direction 1.48 bends need ≥ 15 km/h of slowing (0.85 at ≥ 30), 0.23 hairpins/km, ≥ 15 % grade for ≥ 150 m 0.36/km, 51 % of junction approaches hidden at stopping distance. Script `wip/feat-279/sign-census.mjs` + `sum.mjs` in CarGame-spare-base (git-invisible). Unverified: T-sign truth counts every 3-way approach (stem vs through not split); sag counts on runs only (pads not seen).
- 2026-11-25 orchestrator: the dive was SUBMITTED on 11-20 and sat unseen for five days (no .taken). Picks recorded as DEC-501. Next: FEAT-72's build brief from DEC-501 (Tier 1 first), queued behind the road.js jobs.
- 2026-11-26 lane s: Tier 1 built as FEAT-72 on `land/feat-72-road-signs` (src/road-signs.js, gate test/road-signs.mjs 37/37). Unsigned by design until Tier 2: lone bends ≥ 30 km/h and lone hairpins (no face model), free roam.
