---
id: FEAT-417
type: feature
status: open
severity: minor
opened: 2026-12-17
source: owner, 2026-12-17 — "C. good ... I kind of like the green, especially if condition "Turns red as the cargo is more destroyed" ... a more elegant solution I'm not thinking of"
relates: FEAT-342, FEAT-359, FEAT-405, FEAT-400, UI-STYLE.md
---
lane: Spare, Sonnet, UI/text

# FEAT-417: Finish the card family (direction C) and colour only live status values (proposal)

## Next steps
Sonnet lane: shared card chrome first (mechanical), then a PROPOSAL for the colour vocabulary (owner is unsure); owner picks.

## Summary
Direction C approved: Camp, Home, Shop, Result and the flat-tire popup join the shared card (olive band, or red band for trouble, ink border). Plus Accept label (17) and a colour rule for live values (11).

## Description
Source: the art-pass artifact [link removed] and owed card artpass-5k.

C: owner "good". Rows from the fixes: 13 (no olive band on Camp, Mom's House, shop screens), 16 (card borders change colour: keep ink), 20 (FLAT TIRE popup is a third look: standard card with a red trouble band), 10 (result card STORY MODE title: owner says delivered; verify), 17 ("Accept / mission" wraps: owner "accept", shorten to "Accept"), 12 is a fade-in, not a bug.
11 (proposal, owner unsure): "I kind of like the green, especially if condition 'Turns red as the cargo is more destroyed'. ... I do feel like we don't have a solid vocabulary to express why this should be colored. But the mission information shouldn't be [coloured]. For a mission preview card ... the colors only make it more confusing. Whereas things like a timer, condition, and cash can change their color depending on the status, i.e. you gain cash, it's green, you lose cash ... if you purchase a bunch of firewood and don't end up delivering it, it can show in red. ... I feel like there's a more elegant solution I'm not thinking of as far as how to split these."
Proposal to write: colour only LIVE values (timer, cargo condition, wallet delta) by direction of change; preview cards and static pay lines stay plain ink; document the rule in UI-STYLE.md, and note it supersedes the old "pay and deeds on a card are plain ink" line only for live deltas.

## Tracker
- [ ] Camp, Home, Shop, Result, flat-tire popup use the shared card chrome and ink border
- [ ] Accept label stays on one line
- [ ] Written proposal for live-value colour (timer, condition, wallet), owner approves
- [ ] UI-STYLE.md updated once approved

## Open questions
- Which values change colour, and on what rule (owner unsure)?

## Links
the art-pass artifact [link removed] and owed card artpass-5k

## Files
src/hud.css / styles · UI-STYLE.md

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-21 — cut to Later under ship mode (DEC-810 rule 5): post-alpha polish.
