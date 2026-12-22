---
id: BUG-325
type: bug
status: open
severity: minor
opened: 2026-12-11
source: smoke uiscale (orchestrator, overnight 12-11)
relates: FEAT-248
---

# BUG-325: at Big UI on 1280×720, a tall offer pushes the mission panel off the top of the screen

## Next steps
- Make the offer card's panel fit 720 px at Big (scroll its body, or cap its height), then make the smoke step deterministic.

## Summary
Smoke `uiscale`: "Big offer 1280x720: leaves the screen: mission-panel 206,-40,1074,684". Pre-existing: it fails the same way
at cf1e1d83 (before the 12-10 evening merges) and on main when the smoke runs `SMOKE_STEPS=boot,story,uiscale`; the full
49-step smoke passes or fails depending on which offer is up.

## Description
The panel is 724 px tall at Big, so it starts at y = −40 on a 720 px screen. A player on a 720p screen (or a small window) at
Big cannot see the panel's top.

## Tracker
- [ ] the panel fits 720 px at Big for the longest offer
- [ ] the uiscale step picks a fixed, longest offer so it fails every time on the old code

## Decisions
- FEAT-248 (UI size setting).

## Open questions

## Links
- FEAT-248

## Files
- index.html (mission panel CSS), src/offer-board.js or the job card

## Log
- 2026-12-11: minted from the overnight smoke; bisected to pre-existing.
- 2026-12-11: fix: `max-height: calc((100vh - 12px) / var(--ui-zoom) - 26px); overflow-y: auto` on the job card panels (index.html, next to the 620 px width rule); the smoke's uiscale offer shot now laps all offers (mp-pager n) and shoots the one with the largest scrollHeight. Browser proof (old vs new smoke) owed to the orchestrator.
- 2026-12-21 — cut to Later under ship mode (DEC-810 rule 5): UI scale at or above 130 % at 720p only.
