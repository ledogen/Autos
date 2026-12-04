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
Waits on owed card `feat355-ui-scale-percent-numbers` (what the percent means and its range). Then a Sonnet lane builds it.

## Summary
Owner, 2026-12-03: "Let's just make the UI scale another slider. It should just read in percent." Today UI size is a two-value
setting (DEC-383): small is zoom 1.0, big is zoom 1.4 (DEC-464, `index.html:76`).

## Description
Cost to know before building: about 20 CSS rules are written for `html[data-ui-scale=big]` only (the diagnostics window's
re-flowed layout, the job block, the skip hint, map labels at `src/map2d.js:2986`). A continuous slider has to switch those
re-flows on at a threshold zoom, and the in-between sizes (110 to 130 %) have never been looked at.
A new record will supersede DEC-383 when the card is answered.

## Tracker
- [ ] Owner picks the scale and range (card)
- [ ] Slider in the settings menu, reads in percent, drives `--ui-zoom`
- [ ] Big-only re-flows switch on at a threshold
- [ ] Fit check at the ends and the middle, 1600x900 and 1280x720
- [ ] Old saved setting ('small' / 'big') migrates

## Decisions
DEC-383 (two values) and DEC-464 (big is 1.4x) govern today; the owner's note overrules DEC-383.

## Open questions
See the card.

## Links
- FEAT-248

## Files
- `src/settings.js`, `src/main.js` (~1727), `index.html` (~76), `src/damage-screen.js` (~414), `src/map2d.js` (~2986)

## Log
- 2026-12-03 — minted from the owner's inbox note.
