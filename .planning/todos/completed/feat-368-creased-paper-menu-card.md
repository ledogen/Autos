---
id: FEAT-368
type: feature
status: closed
severity: minor
opened: 2026-12-07
source: owner, 2026-12-07 — "add a slight faceted appearance to the paper card on the main menu. It should look like the paper has creases."
relates: FEAT-365, DEC-647, DEC-652, index.html
---
lane: unplaced

# FEAT-368: Creased, grained, torn paper for the main menu card

## Next steps
Orchestrator: shoot it (`tools/chrome-slot.sh node test/feat365-wash-shots.mjs --out=wip/feat-368`), look, send a second pass if needed.

## Summary
The main menu's paper page gets flat creased facets, a very faint fibre grain, and a believable irregular torn edge in place of the
7-point cut and the bold 5 px band. Main menu only; other menus may follow (owner not sure yet).

## Tracker
- [x] Facets: four crease half-planes, tones 78 % to 70 % paper, ink >= 11.2:1 on the darkest
- [x] Grain: inline SVG feTurbulence, ~3 % mean alpha
- [x] Tear: 80 vertices, widest x 596 px (cap 604), light fibre sliver instead of the band
- [x] FEAT-365 rule comment rewritten; DEC-652
- [ ] Owner looks at the pictures

## Decisions
- 2026-12-07, owner: see DEC-652 (verbatim).

## Files
`index.html` (#main-menu block) · `data/menu-places.js` (comment) · `.planning/decisions/dec-652-creased-paper-menu-card.md`

## Log
- 2026-12-07: built by CSS only; not yet seen in a browser (DEC-630).
- 2026-12-07/08: owner asked for the crease stroke to become a light catch (4d1b4057), then "push latest everything to main" = land it; merged 55b881dc; main-check green (3 gates, pad; smoke green on rerun, the papers step a one-off). Closed.
