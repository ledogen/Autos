---
id: FEAT-342
type: feature
status: open
severity: major
opened: 2026-11-29
source: owner, tracker inbox 2026-11-29 — "we need to unify the ui. lets use the map style to guide us. prompt me to pick a bunch of references i can give you to rework all the menus and styles to match."
relates: DEC-546, DEC-547, DEC-063, DEC-383, DEC-421, DEC-528, .planning/research/UI-STYLE.md, src/map2d.js, index.html
---
lane: unplaced

# FEAT-342: Unify the Roamer storyline's UI on the map's style

## Next steps
Owner: give the references on card `feat342-ui-references`. Nothing is built before that.

## Summary
Every menu, card and HUD piece is reworked to one style, guided by the in-game map. The owner supplies the references.

## Tracker
- [ ] Owner's references in (card `feat342-ui-references`)
- [ ] Conflicts with DEC-063 ruled on (two families, real objects copy the object, the token palette)
- [ ] Proposal sheet: each surface, today next to the new style, approved by the owner
- [ ] UI-STYLE.md rewritten to the new style; menus and HUD rebuilt to it

## Decisions
- 2026-11-29, owner: reads like a USFS brochure, styled after USFS/USGS maps, flat colour blocks, a warmer green, slightly midwestern small town, does not pretend it is not a video game; current font unless it conflicts with USGS styling (DEC-546).
- 2026-11-29, owner: scope is the Roamer storyline only; the AUTOS main menu is the engine's and is not restyled (DEC-547).

## Open questions
- DEC-063 sets two families (System green, Story blue), a fixed token palette, and "real objects copy the object"
  (pump face, gauge cluster, tent sign). A single map-led style may replace some of it. The owner's call, asked on the card.

## Links
Reference images: `wip/ui-refs/` in the main checkout (git-invisible).

## Log
- 2026-11-29 — minted by the orchestrator from the inbox note.
