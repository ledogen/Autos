---
id: FEAT-351
type: feature
status: open
severity: minor
opened: 2026-12-01
source: owner chat 2026-12-01 (DEC-579, DEC-581)
relates: FEAT-349, FEAT-350, BUG-293, src/hud-menu.js, src/gamepad.js, index.html, test/pad-e2e.mjs
---
lane: unplaced

# FEAT-351: The side menu becomes a two-direction list, Close menu in the middle

## Next steps
On main since 2026-12-02 (9a6efba0). Step 1 (two-direction list, cursor stops on greyed rows, Camp and Tow always present) is on main. Left: step 2 waits on card `feat351-menu-above-job-card` (side menu above the job card); tut-gate not checked here; the owner hands-on.

## Summary
DEC-579: top to bottom Job details, Truck, Inventory, Close menu, Camp, Tow, Abandon. The cursor starts on Close menu.
DEC-581: the cursor stops on greyed rows. Releasing on one does nothing but show the park hint.

## Description
Up is "look at something", down is "do something". With no job the two end rows are absent and nothing else moves.
The resting column's symbols follow the same order (DEC-570: the icons stay where they are when the list opens).
Keyboard direct keys are unchanged.

## Tracker
- [x] Row order and start row
- [x] Cursor stops on greyed rows, park hint on release
- [ ] pad-e2e, tut-gate and smoke updated and green
- [ ] Owner hands-on

## Decisions
- DEC-579, DEC-581. DEC-557's outcome (abandon lowest) stands.
- 2026-12-02, owner (chat, DEC-588): the Camp and Tow rows are always present, greyed when unusable.

## Open questions
- The owner's placement idea (BUG-293 Log, 2026-12-01): the side menu ABOVE the job card with a left margin on the card, so nothing is pushed or covered. Build it on this branch as a second commit and shoot every state for his look. Not a ruling yet.

## Links
- FEAT-349 (the study) · FEAT-352 (third layout)

## Files
- `src/hud-menu.js` · `src/gamepad.js` · `index.html`

## Log
- 2026-12-01 — minted by the orchestrator from the owner's chat ruling.
- 2026-12-02: on main: step 1 landed on main (9a6efba0, DEC-579/581/588); step 2 waits on the card.
