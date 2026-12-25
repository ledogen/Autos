---
id: FEAT-435
type: feature
status: open
severity: minor
opened: 2026-12-24
source: owner, 2026-12-24 — "I feel like it should just say optional item, S rank only, Jerry can -$15" and "I don't like the way it looks and reads"
relates: DEC-872, DEC-022, DEC-119, DEC-554, FEAT-424, FEAT-199, src/offer-board.js, src/job-card.js, src/main.js
---
lane: JC

# FEAT-435: The offer card's pay line and optional item, said plainly

## Next steps
The orchestrator lands it on `loop/playtest-fixes`, then closes this ticket.

## Summary
The pay row states its range alone, without "+ speed tip". The optional item reads "S rank only: Jerry can, −$15.00" and is a plain fact:
no underline, no "+", nothing the cursor stops on.

## Description
The optional item's row was an expandable fact (DEC-554): a dotted underline and a circled "+" that opens a detail on hover or on the
pad's rest. The choice itself is made on the result card. The line filled its row, so the "+" wrapped alone onto the next one.

It half took the cursor because of a bug under every expandable fact on the card. The 10 Hz poll rewrites a card when its markup differs
from what it last wrote, and the cursor's own CSS class counted as a difference. So the row was rewritten and the cursor lost within
0.1 s, and the detail never opened on a controller. The compare now ignores the cursor's classes; Type, Stock and the modifiers open again.

## Tracker
- [x] The range alone on the offer card, map card, job box and haul picker
- [x] The optional item is a plain fact in the owner's words
- [x] The cursor stays on the facts that do expand
- [ ] Landed

## Decisions
- 2026-12-24, owner: DEC-872 and DEC-022 as amended.
- [DEFAULT] the punctuation of the item line; "− damage" stays beside a fragile job's range.

## Files
`src/offer-board.js` · `src/job-card.js` · `src/main.js` · `test/offer-board.mjs` · `test/cdp-smoke.mjs` · `test/feat435-look.mjs`

## Log
- 2026-12-24: built. Pictures: `node test/feat435-look.mjs --out=<dir>`. That speed pays was already said twice in the tutorial, so no line was added.
