---
id: FEAT-432
type: feature
status: open
severity: minor
opened: 2026-12-24
source: owner, 2026-12-24 — "Give me an option for an fps counter in the settings menu."
relates: DEC-980, PERF-48, src/frame-cap.js, src/main.js, index.html
---
lane: FC

# FEAT-432: An fps counter in the settings menu

## Next steps
The orchestrator lands it on `loop/playtest-fixes` and rebuilds the owner's play copy, then closes this ticket.

## Summary
Settings, display group: "fps counter", off by default and saved. On, a small tag at the top right edge reads e.g. `142 fps  11 ms`:
drawn frames per second over the last half second, and the longest single frame of about the last second.

## Description
It counts drawn frames (after the frame cap's skip), so it never reads above the "frame rate" setting. It stays up over the menu,
the map and the pause screen. It sits in the 14 px margin the HUD blocks leave at the screen's edge.

## Tracker
- [x] The row, saved with the other settings, off by default
- [x] The readout, refreshed twice a second
- [x] Works in the production build, checked in play, on the map, on the menu and paused
- [ ] Landed

## Decisions
- 2026-12-24, owner: DEC-980.

## Files
`src/frame-cap.js` · `src/main.js` · `src/settings.js` · `index.html` · `test/frame-cap.mjs` · `test/cdp-smoke.mjs`

## Log
- 2026-12-24: built. Production bundle checked headless at 1920x1080 and 900x600: menu, play, map, pause, and UI size 160 % in play;
  nothing under the tag. Gates `frame-cap`, `menu-nav`, `privacy-scrub`; smoke `boot,settings`. The story HUD was forced on in free
  roam, not reached by playing a run.
