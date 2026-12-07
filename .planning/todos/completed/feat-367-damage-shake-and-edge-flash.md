---
id: FEAT-367
type: feature
status: closed
severity: minor
opened: 2026-12-07
source: owner, 2026-12-07 — "a small amount of screen shake and maybe a light colored translucent vignette or like damage edge indicator almost like an fps blood splash but for the car health"
relates: FEAT-120, FEAT-247, DEC-651, src/hit-feedback.js
---
lane: unplaced

# FEAT-367: Hit shake and damage edge flash

## Next steps
Owner: look at the pictures (BROWSER JOB, `test/feat367-shots.mjs`) and say whether the strength and the paper colour read right; the numbers are constants at the top of `src/hit-feedback.js`.

## Summary
A hit (bump stop, landing, landed collision, blowout) shakes the camera a few cm for ~0.35 s and flashes a pale vignette on the screen edges for ~0.65 s, both scaled by the hit's severity and capped. Shake has a settings toggle.

## Description
Severity comes from the events that already play the sounds: `contact-audio.js` bump/landing `s`, main.js landed impact (`landed.v / 20`) and blowout (0.8). The shake offset is applied to the camera only around the world render. Edge colour is `--r-paper` (the light token the owner asked for).

## Tracker
- [x] Shake + edge flash driven by existing hit events
- [x] Settings row "screen shake" (default on)
- [x] Pure gate `test/hit-feedback.mjs`
- [ ] Owner look at the pictures and the strength

## Decisions
- 2026-12-07, owner: DEC-651.

## Files
`src/hit-feedback.js` · `src/contact-audio.js` · `src/main.js` · `src/settings.js` · `index.html` · `test/hit-feedback.mjs` · `test/feat367-shots.mjs`

## Log
- 2026-12-07: built; gate green; pictures pending (browser job). Wheel bends have no separate event today, so they shake only through the bump/impact that bent them.
- 2026-12-07: owner "Good: land it"; merged ea9cb4f8; main-check green (20 gates, smoke, pad after stepping pad-e2e past the new row). Closed.
