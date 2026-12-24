---
id: BUG-342
type: bug
status: open
severity: critical
opened: 2026-12-24
source: owner, tracker inbox 2026-12-24 — "I'm on the tutorial seed. I parked at the burger joint to take a mission and Lizzie Adler said, 'Thanks kid, come again' and I can't even clear that card. I don't even know who Lizzie is or what she has to do with the story or why she's talking to me."
relates: FEAT-400, FEAT-424, data/dialogue.js, data/offers.js, src/story-beats.js
---
lane: N1

# BUG-342: a shopkeeper's line on a card that cannot be cleared

## Next steps
Lane N1 (it holds the dialogue-card work) finds why the line shows on parking at a job giver and why it will not clear.

## Summary
On the tutorial world the owner parked at the burger joint to take a job. A card from "Lizzie Adler" said "Thanks,
kid. Come again." and could not be cleared. He does not know who she is or why she is talking.

## Description
- The line is `beat-order2` in `data/dialogue.js`: a shopkeeper's line after an order (FEAT-396, DEC-715), the owner's
  own words, meant to be said beside the shop's screen by that shop's person, once a run.
- Here it showed with no shop screen, at a place where he had come for a job, under a name the game never introduced.
- Unproven reading: the beat was queued by an earlier order (the tutorial's shop stops) and held back by the rule
  that makes a call wait under an open card (lanes Q6 and Q7, 12-23); it then played at the next place he parked,
  under that place's person, as a `live` card with nothing that clears it while parked.

## Tracker
- [x] Reproduced: which state shows the line with no result card under it
- [x] The card can always be cleared, by keyboard and by pad
- [x] A shopkeeper's line shows only beside that shop's screen, at the moment of the order, or not at all
- [x] A gate for both

## Log
- 2026-12-24: minted from the inbox.
- 2026-12-24: FIXED on `loop/playtest-fixes` (lane N1, eb340f492, DEC-871; merged at c0cbc6989). Cause reproduced headless: the run's second order at the joint queued the shopkeeper's thanks, the 12-23 rule that holds a call under an offer card held it too, and it played later under the shop person's name. A live card now clears with the button it prints (42 cases, gate `card-clear`), an in-person line is dropped when it cannot be said there and then, and a live card's timer runs under the pause menu. Not proven that the frozen timer is why the owner's card stayed. Not seen in a browser. Closes when the branch lands on main.
