---
id: INFRA-20
type: infra
status: closed
severity: minor
opened: 2026-12-01
source: owner inbox notes, 2026-12-01 (two notes)
relates: tools/dashboard/index.mjs, INFRA-11
---
lane: unplaced

# INFRA-20: Tracker: owed cards expand to their full text; tickets can be favourited

## Next steps
Build both in `tools/dashboard/`. Favourite BUG-278 once the feature exists.

## Summary
Owner, note 1: "Typing in a notebox can increase the vertical height of a card, and when that happens, the
description's text scroller does not extend to the new height of the card. More than that, sometimes I wish I could
just view all of the text from a card at once. Can you also put an downward facing arrow underneath the description,
and if I click it, it'll expand the card to the full height of the text."
Owner, note 2: "Add a way to favorite tickets and favorite bug 278".

## Tracker
- [ ] The description scroller follows the card's height when the note box grows
- [ ] A down arrow under the description expands the card to the full text (and collapses again)
- [ ] A favourite toggle on tickets, kept in the owner's private repo (one small JSON file, per the DATA contract), with a filter or a favourites group in the list
- [ ] BUG-278 favourited

## Decisions
None.

## Open questions
None.

## Log
- 2026-12-01: minted from two inbox notes.
- 2026-12-01 — CLOSED. On main 754ba3bc (merged 7adaed26); owner looked: "good".
