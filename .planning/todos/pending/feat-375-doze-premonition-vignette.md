---
id: FEAT-375
type: feature
status: open
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "a very mild premonition. i think subtle fading in/out vignette 1-3 seconds before it hits would add a skill element to driving tired"
relates: DEC-661, FEAT-47, src/main.js, index.html
---
lane: unplaced

# FEAT-375: A faint vignette warns of a doze 1-3 s before it

## Next steps
Queued behind FEAT-374 (main.js).

## Summary
A subtle vignette fades in and out in the 1-3 s before a doze lands, so a tired driver can react (DEC-661).

## Description
The doze must be known 1-3 s ahead: schedule its start that much early (the lead a seeded value in 1-3 s) and drive a
vignette overlay (edges darkening, very mild) up and down once or twice in that window. Strength and lead as sliders.

## Tracker
- [ ] The lead window, seeded, 1-3 s
- [ ] A mild vignette pulse in it
- [ ] Pictures

## Files
`src/main.js` · `index.html`

## Log
- 2026-12-09: minted.
