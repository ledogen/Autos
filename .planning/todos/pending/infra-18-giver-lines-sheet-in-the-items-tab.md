---
id: INFRA-18
type: infra
status: open
severity: minor
opened: 2026-11-29
source: owner, owed card givers-lines 2026-11-29 ("Page not found")
relates: INFRA-16, FEAT-148, tools/dashboard/items-questions.js
---
lane: unplaced

# INFRA-18: The giver lines sheet is missing from the tracker's Items tab

## Next steps
Add a "Giver lines" section to the Items tab that reads and writes `items/_lines.json` in the owner's private repo
(the doc id `_lines` is already in the file contract above `DATA` in `tools/dashboard/index.mjs`; the saved file holds
`first` plus one `t_<thing>` answer per item). Copy the question list from the old page in `wip/_items-setup/`. Then
rewrite the owed card `givers-lines` to point at it.

## Summary
INFRA-16 moved the item setup page into the tracker and the old artifact was deleted on 11-28, but the giver lines sheet
(FEAT-148) did not come across. The owner opened the card's link and got "Page not found". His typed lines are safe in
`items/_lines.json`.

## Tracker
- [ ] Giver lines section in the Items tab, showing the saved lines
- [ ] Card `givers-lines` points at it

## Log
- 2026-11-29 — minted by the orchestrator from the owner's card answer.
