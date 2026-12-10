---
id: FEAT-375
type: feature
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "a very mild premonition. i think subtle fading in/out vignette 1-3 seconds before it hits would add a skill element to driving tired"
relates: DEC-661, FEAT-47, src/main.js, index.html
---
lane: unplaced

# FEAT-375: A faint vignette warns of a doze 1-3 s before it

## Next steps
Built; only Pictures (owner) left.

## Summary
A subtle vignette fades in and out in the 1-3 s before a doze lands, so a tired driver can react (DEC-661).

## Description
The doze must be known 1-3 s ahead: schedule its start that much early (the lead a seeded value in 1-3 s) and drive a
vignette overlay (edges darkening, very mild) up and down once or twice in that window. Strength and lead as sliders.

## Tracker
- [x] The lead window, drawn per doze, 1-3 s (sliders)
- [x] A mild vignette pulse in it (strength slider)
- [ ] Pictures

## Files
`src/main.js` · `index.html`

## Log
- 2026-12-09: minted.
- 2026-12-09: built on land/feat-375-doze-vignette. day.js `_warn` (real ms) runs between the scheduler's doze draw and the doze; `premonition()` 0..1 (1 pulse, 2 if lead >= 2 s); `.vignette` in `#doze-overlay` (index.html), opacity written beside the lids in main.js; DAY_PARAMS premonition{Min,Max}Ms/Strength + debug sliders; day-clock gate extended.
- 2026-12-09: LANDED on main (8002 rebuilt at eb0752f4). Main-check: gates green, pad-e2e ALL OK, smoke all steps but skipMenus after menuWin (BUG-319, separate).
