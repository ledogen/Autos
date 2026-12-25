---
id: FEAT-437
type: feature
status: open
severity: major
opened: 2026-12-24
source: owner, 2026-12-24 — "We shouldn't be recommending the player buy the v6 engine after you get the first four actually scratch that leave just the first four sub missions something to eat better camping gear better tires upgrade the truck don't put anything else up there once the player completes them however when the player gets six good deeds it says visit the expedition camp so that should be like the main focus I feel like the eye is drawn to the list because you're used to looking at it for the whole run but when it says visit the expedition camp up top it's like not as clear I'm sure you can figure out how to make it clear"
relates: DEC-805, DEC-750, DEC-529, FEAT-403, FEAT-406, FEAT-400, src/main.js, src/service.js, src/boss-prep.js
---
lane: OB

# FEAT-437: The run list is the four goals only, and at six deeds the camp call takes its place

## Next steps
The orchestrator lands it on `loop/playtest-fixes`, then closes this ticket.

## Summary
The status block's list holds the four optional goals and nothing else. When the sixth good deed lands, the list gives way to
"visit the expedition camp" on a green band, in the spot the player has been reading all run.

## Description
| Stage | Top line | List's place |
|---|---|---|
| under six deeds | get 6 good deeds · 4 / 6 | the four rows, done ones ticked and struck |
| six deeds, all four done | 6 / 6 good deeds | **visit the expedition camp** |
| six deeds, some undone | 6 / 6 good deeds | **visit the expedition camp**, the undone rows dim under it |
| camp visited | 6 / 6 good deeds | **join the expedition party**, the undone rows under it |
| run taken | 6 / 6 good deeds | **drive past the rock-slides** |

- Map marker raised at the sixth deed: rejected, the camp is on the map from the start.
- Call visible during a job: already so, the block stays up through a job.

## Tracker
- [x] No row after the four (V6 / next part, price rise, crew's part rows removed with their code)
- [x] The camp call in the list's place from the sixth deed, with one toast
- [x] Never an empty block below six deeds
- [ ] Landed

## Decisions
- 2026-12-24, owner: the note above (DEC-805 and DEC-750 amended).

## Files
`src/main.js` · `src/service.js` · `src/shop-stock.js` · `src/boss-prep.js` · `index.html` · `test/feedback-lines.mjs` · `test/service.mjs` · `test/boss-prep.mjs` · `test/cdp-smoke.mjs`

## Log
- 2026-12-24: built; feedback-lines, service, boss-prep, shop-stock, outlook-line, tut-gate, autoplay-lib green. `[DEFAULT]` words: the toast.
- 2026-12-24: smoke filtered (seed 6, box at load 100+): boot, story, store green. `expedition` stops on its own first line ("the camp's prompt before six deeds"), and does the same on the base 08f582087 when run filtered, so its new six-deeds check has not run yet; the same state was shot in the real page.
- 2026-12-25, lane FX (review): a run left below six deeds no longer makes the next one toast "6 good deeds": `_campWas` is reset with the other run locals. Check in feedback-lines.
