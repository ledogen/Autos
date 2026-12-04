---
id: FEAT-355
type: feature
status: open
severity: minor
opened: 2026-12-03
source: owner inbox note 2026-12-03
relates: FEAT-248, DEC-383, DEC-464, src/settings.js, index.html
---
lane: unplaced

# FEAT-355: UI size as a percent slider

## Next steps
Built on `land/feat-355-ui-size-slider` (DEC-622); waits on the owner's look at the in-between sizes (:3915) and a landing.

## Summary
Owner, 2026-12-03: "Let's just make the UI scale another slider. It should just read in percent." Today UI size is a two-value
setting (DEC-383): small is zoom 1.0, big is zoom 1.4 (DEC-464, `index.html:76`).

## Description
Cost to know before building: about 20 CSS rules are written for `html[data-ui-scale=big]` only (the diagnostics window's
re-flowed layout, the job block, the skip hint, map labels at `src/map2d.js:2986`). A continuous slider has to switch those
re-flows on at a threshold zoom, and the in-between sizes (110 to 130 %) have never been looked at.
A new record will supersede DEC-383 when the card is answered.

## Tracker
- [x] Owner picks the scale and range (card)
- [x] Slider in the settings menu, reads in percent, drives `--ui-zoom`
- [x] Big-only re-flows switch on at a threshold
- [x] Fit check at the ends and the middle, 1600x900 and 1280x720
- [x] Old saved setting ('small' / 'big') migrates

## Decisions
DEC-383 (two values) and DEC-464 (big is 1.4x) govern today; the owner's note overrules DEC-383.

DEC-622: 100 % = small, 140 % = big, 50 to 160 %. The 160 % top and the 10 % step are defaults, not the owner's words.
Built: `uiScale` is a number; main.js `_applyUiScale` sets `--ui-zoom` inline and `data-ui-scale=big` from 130 % up (threshold chosen by eye: the diagnostics re-flow needs the room by 130, below it the normal layout fits). Cluster zoom = `--ui-zoom / 1.4`, mission HUD / paper HUD / job stack = `--ui-zoom * 1.15 / 1.4` (1 and 1.15 at 140 %, as before).

## Open questions
See the card.

## Links
- FEAT-248

## Files
- `src/settings.js`, `src/main.js` (~1727), `index.html` (~76), `src/damage-screen.js` (~414), `src/map2d.js` (~2986)

## Log
- 2026-12-03 — minted from the owner's inbox note.
- 2026-12-03 — built (lane agent): slider, migration, damage drawing no longer stays 380 px below 100 %. Identity: element rects at 100 and 140 % equal main's small and big (hud, diagnostics, map). Pictures `wip/feat-355/`. Smallest text at 50 %: 6 px. Unverified: a real job HUD (forced readout only), a real pad on the slider.
