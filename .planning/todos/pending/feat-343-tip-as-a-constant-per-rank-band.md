---
id: FEAT-343
type: feature
status: open
severity: minor
opened: 2026-11-29
source: owner, 2026-11-29 (tracker inbox) — "consider changing the tip compensation to follow the A-S rank thresholds and be a constant pay for each rank band instead of a continuous curve"
relates: DEC-004, DEC-018, SM-INV-4, FEAT-342, src/economy.js
---
lane: unplaced

# FEAT-343: Tip as a constant per rank band instead of a continuous curve

## Next steps
Owner: answer card `feat343-tip-by-rank-band`. It reverses a standing invariant, so nothing is built before that.

## Summary
Today the speed tip is a straight line in the time ratio: the whole tip at the S threshold, half at par, none at ratio 1.348
(`src/economy.js`). The idea: one fixed tip per rank band (S, A, B, C, D), stepping at the rank thresholds. It would
make the new rank scroller (FEAT-342) show exactly where the pay changes.

## Description
Conflict to rule on first: SM-INV-4 / DEC-004 say the payout is CONTINUOUS and rank is display only ("money must never be
a function of the letter"). A stepped tip is the opposite, so it needs a new decision record that supersedes DEC-004's
continuity. Effects to weigh: a step puts a cliff at each threshold (one second late costs a whole band), and nothing is
gained by driving faster inside a band. Numbers to choose: the tip share per band.

## Tracker
- [ ] Owner ruling (card `feat343-tip-by-rank-band`)
- [ ] Per-band tip shares chosen
- [ ] Built in `src/economy.js`, gate `test/economy.mjs` updated

## Open questions
- Step or keep the line; if step, the share per band.
- 2026-11-30 — owner picked 'Step it: one tip per rank band', no numbers: DEC-572 (supersedes DEC-004). Defaults S 100 / A 88 / B 72 / C 57 / D 25 % of the tip. To build.
