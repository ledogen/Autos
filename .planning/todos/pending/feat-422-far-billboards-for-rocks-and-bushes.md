---
id: FEAT-422
type: feature
status: open
severity: minor
opened: 2026-12-22
source: owner, 2026-12-22 — "we have billboards for trees. Can you look into getting them for rocks and bushes as well? Doesn't necessarily have to be to the border. Just something."
relates: DEC-816, src/props/prop-impostor.js, src/props/prop-system.js
---
lane: polish P7

# FEAT-422: Far billboards for rocks and bushes

## Next steps
Polish lane P7 is building it on the tree impostor system. Lands when green and the cost is small.

## Summary
Trees have far billboards; rocks and bushes do not, so they appear near the truck while the hills beyond stay bare. Extend
the same system to them. It does not have to reach the far border.

## Tracker
- [ ] Rocks and bushes above a size floor have a billboard band beyond their real-mesh radius.
- [ ] No pop at the swap; cost measured before and after (medians and worst).
