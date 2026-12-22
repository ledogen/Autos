---
id: BUG-334
type: bug
status: closed
severity: minor
opened: 2026-12-17
source: owner, 2026-12-17 — "I can't explain why the deed moved by 1.5 instead of 1. That seems like a bug."
relates: FEAT-405, FEAT-400, DEC-236
---
lane: Spare, Sonnet (numbers trace)

# BUG-334: "+1 deed" on the result card moves the counter by 1.5

## Next steps
Spare lane: trace why the card prints +1 deed while the counter goes 0 to 1.5 / 6 ("docked for damage" shows no amount). Fix the number or the print. The "dense with information" side is owner-acknowledged with no solution yet (propose one in FEAT-405).

## Summary
The result card prints "+1 deed" but the corner counter went 0 to 1.5 / 6, and "docked for damage" has no amount. Deed lines like "1 if 52%+ intact - 1/2 at 44%+ - +1/2 at C or better" need a calculator.

## Description
Source: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets) [plus-one-deed]. Seen in 4 runs (4, 5g, 5h, 5j). Owner: "That seems like a bug. I agree that the other stuff is a lot to read and dense with information. I just don't know how to show it better."

## Tracker
- [x] Root cause: why 1.5 vs 1
- [x] Card number (dock amount still unprinted: owner call on wording) equals counter movement; the dock amount is printed

## Links
.planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)

## Files
src/story*.js (deed award) · result card

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-17 lane tx1217: root cause = settle() adds the ½ 'right thing' bonus (1.5) but the card hard-printed '+1' for any points>=1. economy.deedLabel prints the real award; gate test/economy.mjs.
- 2026-12-18 lane us1218: DEC-765: the card prints "docked $x.xx for damage" (settle() returns docked; dockedLine). Gate test/feedback-lines.mjs. Ready to close.
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (25b7b187 docked amount, 83faae8f deed label).
