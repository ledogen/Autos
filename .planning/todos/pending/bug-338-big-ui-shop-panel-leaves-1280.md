---
id: BUG-338
type: bug
status: open
severity: minor
opened: 2026-12-21
source: FEAT-403 slice 8 card shots (orchestrator, 12-21)
relates: BUG-325, FEAT-248, FEAT-403
---

# BUG-338: at Big UI on 1280×720, the shop screen runs off the left edge

## Next steps
- Make the shop screen (`#svc-screen`, the shelf + cart layout) fit 1280 px at Big: shrink or stack its columns, or scroll it. Fix it with BUG-325, same cause class.

## Summary
At Big UI, 1280×720, the gas-station shop screen is wider than the viewport. Its left edge is off-screen: the title reads "s Station",
shelf rows lose their names ("ef jerky"), and a tutorial card placed inside it is cut off on the left (Katie's "Now check out" card,
portrait clipped). Pre-existing: the before shot (taken before FEAT-403 slice 8) shows the same.

## Description
Seen in `test/feat403-card-shots.mjs` frames, moment #29 big-1280 (before and after, `wip/feat-403/s8/owner/` in the slice 8
worktree). Normal UI at 1280 and Big at 1600 fit. A player on a 720p screen at Big cannot read the shelf names.

## Tracker
- [ ] At Big, 1280×720, the whole shop screen is inside the viewport.
- [ ] The smoke `uiscale` step (or the card-shots check) asserts it.

## Decisions

## Open questions

## Links
- BUG-325 (the offer panel at Big leaves 720p, the same class).

## Files
- the service/shop screen CSS (`#svc-screen`) and its Big UI zoom.

## Log
- 2026-12-21 captured from the slice 8 card shots.
- 2026-12-21 — cut to Later under ship mode (DEC-810 rule 5): UI scale at or above 130 % at 720p only.
