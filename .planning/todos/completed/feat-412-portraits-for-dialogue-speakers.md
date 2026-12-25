---
id: FEAT-412
type: feature
status: done
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "portraits are an alpha feature. i just dont know what i want the art style to be yet ... Keep the box. Portraits are an alpha feature this reminds me we need them"
relates: FEAT-148, FEAT-288, FEAT-342, FEAT-400, DEC-745, DEC-832, DEC-836
---
lane: PE1, PE2

# FEAT-412: Portraits on the cards, people in the world

## Next steps
None. Dell has a figure and no scene yet; his scene places him.

## Summary
Every speaker was an empty portrait square and nobody was ever in the frame. The card shows the speaker's face (DEC-832), and the same person stands where they speak (DEC-836).

## Description
Sources: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets) [nobody-lives-here] and art fix 15. The open-world reader scores the game lowest on this every run. Also from the finding: no client speaks on delivery, and nothing alive was seen in 22 min of driving (a separate world-life question, not in this ticket).

## Tracker
- [x] Art style: low-poly heads in the game's own style (DEC-832)
- [x] Portrait per speaker (Mom, Katie, Larry, uncle, clients)
- [x] Placeholder box replaced
- [x] The speaker stands in the world: Mom, Larry, the manager, the foreman, every giver and shopkeeper, the stranded driver, Katie at the picnic

## Decisions
- 2026-12-17, owner: Portraits are an alpha feature; art style undecided; the empty box stays until then (DEC-745).

## Links
.planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)

## Files
`src/people.js` · `data/people.js` · `src/portraits.js` · `src/model-service.js` (mergeFigure) · `src/camp-gear.js` (guest) · `test/story-start-clear.mjs`

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-21 — cut to Later under ship mode (DEC-810 rule 5): post-alpha polish.
- 2026-12-22: portraits shipped (DEC-832); 49 figures built (lane PE1, DEC-836).
- 2026-12-23: the figures stand in the world (lane PE2). Closed.
