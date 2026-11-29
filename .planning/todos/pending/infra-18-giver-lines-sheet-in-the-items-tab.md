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
Built on `land/infra-18-giver-lines` (owner-look pending). Remaining: merge, then the orchestrator rewrites the owed card `givers-lines` to point at Items tab > Giver lines.

## Summary
INFRA-16 moved the item setup page into the tracker and the old artifact was deleted on 11-28, but the giver lines sheet
(FEAT-148) did not come across. The owner opened the card's link and got "Page not found". His typed lines are safe in
`items/_lines.json`.

## Tracker
- [x] Giver lines section in the Items tab, showing the saved lines (on branch; data API returns the 16 saved keys)
- [ ] Card `givers-lines` points at it

## Log
- 2026-11-29 — minted by the orchestrator from the owner's card answer.
- 2026-11-29 — lane u: "Giver lines" section (Items tab, between Setup and Thumbnails) on land/infra-18-giver-lines; reuses `iNote`, doc `_lines`. Checked on a copy of the data on :8019 (GET only). No gate covers tools/dashboard. Unverified: the rendered page in a browser.
