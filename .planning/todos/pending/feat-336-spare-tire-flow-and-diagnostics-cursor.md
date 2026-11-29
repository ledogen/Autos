---
id: FEAT-336
type: feature
status: open
severity: minor
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: vehicle diagnostics menu, spare tire flow, UI-STYLE.md, feedback: controller button budget
---
lane: unplaced

# FEAT-336: Spare tire in fewer presses; diagnostics menu cursor predictable

## Next steps
Built 43497ca8 (cursor limited to the picker column, confirm is primary). Left: owner look + pad-e2e check on main; menu clean-up proposal card (restyle) is the owner's call.
(old) Agent reads the menu code and the pad focus rules, then: applying a spare limits the cursor to the four tires; fewer presses; cursor movement made predictable. A menu clean-up proposal goes to the owner as a card before a restyle.

## Summary
Owner: "Changing a spare tire takes too many button clicks and when you select the tire the confirmation button is hard to navigate to because of the density of the vehicle diagnostics menu. I think we should clean up the vehicle diagnostics menu and make the cursor movement more predictable. I also think when you're applying a spare it should limit you to just choosing the four tires. You shouldn't be able to select anything else, so it's easier to get that done."

## Tracker
- [x] Applying a spare: only the four tires are selectable
- [x] Fewer presses from "use spare" to done (count before/after)
- [ ] Cursor movement in the diagnostics menu is predictable (pad e2e)
- [ ] Owner look

## Log
- 2026-11-28 — minted from the inbox note.
- 2026-11-29 — 43497ca8: in pick mode menu-nav reaches only `.ds-pick` buttons; the confirm is data-primary (wake lands on it when a target is preset; after a pick the highlight jumps to it). Presses after the card opens: pick + confirm = 2 (before: walk the dense pictogram to the side column, then pick, then walk to confirm). tut-gate green (source checks); pad-e2e/cursor predictability and look not run.
