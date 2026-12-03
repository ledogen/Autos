---
id: FEAT-352
type: feature
status: open
severity: minor
opened: 2026-12-01
source: owner chat 2026-12-01 (DEC-582)
relates: FEAT-125, FEAT-349, DEC-431, DEC-465, DEC-467, src/gamepad.js, test/pad-e2e.mjs
---
lane: unplaced

# FEAT-352: Third pad layout "do not be late": shifting on the shoulders

## Next steps
On main since 2026-12-02 (83ce8063). Left: the owner confirms or changes the [DEFAULT] cells (card `feat352-layout-buttons`: A handbrake, X clutch, B menu), then hands-on with a real pad.

DEC-616 (owner 2026-12-03, "Throw with A. Disable throwing while in a menu"), built on land/feat-352-throw-a: in this layout A throws while aiming and RB only upshifts; no throw in any menu, any layout, any device. Professor and Ventura Highway still throw with RB (the owner's answer named this layout only).

DEC-582: a third named layout beside Professor and Ventura Highway. RB upshifts, LB downshifts.

## Description
The owner fixed the name and the shoulder shifts. The rest is the build's [DEFAULT], his to change:
- A: handbrake / park tap [DEFAULT] (the common racing-game place for it).
- X: clutch [DEFAULT] (the right thumb holds it while the fingers shift).
- B held: the side menu [DEFAULT], as in Professor. Y ignition, triggers, sticks, View, Start, D-pad unchanged.
`PAD_LAYOUTS` in `src/gamepad.js` is a swap table (physical button to the Professor button whose driving role it
plays), so this is `{ 4: 2, 5: 0, 0: 5, 2: 4 }` plus the cells DEC-465 special-cased for RB (cards, the pump, the
result card, the paper throw tap while aiming), which must be re-checked for a layout where RB is the upshift.

## Tracker
- [x] Layout in the table, selectable on the settings page, saved
- [x] Every prompt and the binding chart read right in it (cards, pump, result card, map, aiming)
- [x] pad-e2e covers it
- [ ] Owner hands-on

## Decisions
- DEC-582.

## Open questions
- Clutch on X, handbrake on A, menu on B: the owner's to confirm or change.

## Links
- FEAT-349

## Files
- `src/gamepad.js` (PAD_LAYOUTS, BINDINGS roles, LAYOUT_KEYS, RB drive key, padBByMotion) · `src/main.js` (selector option, pump prompt) · `src/settings.js` (comment) · `test/pad-e2e.mjs`

## Log
- 2026-12-01 — minted by the orchestrator from the owner's chat ruling.
- 2026-12-02 — built on land/feat-352-third-layout. RB/LB shift, A handbrake, X clutch, B menu/back; pump and camp prompts now key off 'B by motion' (VH only) rather than 'RB brakes'. Unverified: a real controller.
- 2026-12-02: on main: landed on main (83ce8063, DEC-582).
- 2026-12-03 — land/feat-352-throw-a: A throws while aiming in 'do not be late' (silent as a drive key: no handbrake/park from that press), RB upshifts at once; main.js _canThrow/pad.canThrow refuse in any menu/window/map/pump/dialogue (`_menuUp`); throw prompt + binding row follow the layout (`padRoleName('throw')`). pad-e2e extended. Unverified: a real pad.
