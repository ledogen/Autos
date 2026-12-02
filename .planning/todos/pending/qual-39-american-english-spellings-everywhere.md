---
id: QUAL-39
type: quality
status: open
severity: minor
opened: 2026-12-02
source: owner, tracker inbox 2026-12-02 — "Standardized on American English spellings of things. Off the top of my head I know color and center are using the British spellings."
relates: src/, data/, index.html, .planning/research/UI-STYLE.md
---
lane: free lane

# QUAL-39: Standardize on American English spellings

## Next steps
A free lane lists every British spelling in player-visible text first (colour, centre, grey, tyre and the like), then changes the text and, where safe, identifiers. Report the list before touching code identifiers.

## Summary
The owner wants American English throughout. He names colour and centre as British. The ticket system itself is also British in places (tyre, colour); player-visible text comes first.

## Description
Scope in order: (1) every string the player can read (menus, HUD, dialogue, item names, tutorial); (2) data files and comments; (3) code identifiers, only where a rename is mechanical and the gates pass. A grep list with counts comes first. The in-game word "tire" is already used; check "tyre", "grey", "kerb", "metre", "litre", "harbour" and the rest of the usual set.

## Tracker
- [ ] Grep list of British spellings with counts, by layer
- [ ] Player-visible text changed
- [ ] Data and comments changed
- [ ] Identifiers renamed where mechanical, gates green

## Log
- 2026-12-02: minted by the intake scribe from the owner's inbox note. Nothing changed.
