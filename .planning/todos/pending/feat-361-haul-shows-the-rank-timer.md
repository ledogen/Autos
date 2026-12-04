---
id: FEAT-361
type: feature
status: open
severity: minor
opened: 2026-12-03
source: owner inbox note 2026-12-03
relates: DEC-626, DEC-399, DEC-178, src/run-hud.js
---
lane: unplaced

# FEAT-361: A haul shows the rank timer

## Next steps
Built on land/feat-361-haul-rank-timer (pure-node proven). Owner needs to SEE it in the browser: haul, plain giver, bar appears near the goal, tip-only (no gold deed mark). Fragile and freight get the same tip bar (DEC-628).

## Summary
Owner, 2026-12-03: "Completed a haul mission and I feel like it would have been more exciting if it had a rank timer And you
are tipped on speed so I think we should just add it. Maybe give me a card telling me why I removed the ring timer in the
first place." (DEC-626)

## Description
Why it was off (DEC-178, owner's deep dive QUAL-36, 2026-11-14): "The tip is a clock on every type, but only the types where
time is the job should show it". A haul's letter and deed come from the bundles delivered, so a time bar "would promise a
grade the job does not give". The code already has the answer for that: with an Impatient giver, a calm job's bar shows the
TIP only (`src/run-hud.js` ~107).

## Tracker
- [x] Haul shows the bar (tip only), with and without an Impatient giver (`rankBarMode` in rank-timer.js, used by run-hud.js `_rankTimerSource`)
- [x] Fragile and freight show the tip bar too (DEC-628)
- [x] Gate asserts updated (test/rank-timer.mjs)
- [ ] Seen in the browser (nobody has)

## Decisions
DEC-626 (amends DEC-399 / DEC-178 for haul).
DEC-628 (owner, card `feat361-haul-rank-timer-why`, 2026-12-04): "Haul, fragile and freight all get the tip bar". Every calm job shows the tip-only bar, no deed gate mark; Impatient no longer gates the bar.

## Open questions
- None.

## Links
- QUAL-36

## Files
- `src/run-hud.js`

## Log
- 2026-12-03 — minted from the owner's inbox note.
