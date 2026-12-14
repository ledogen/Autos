---
id: BUG-332
type: bug
status: open
severity: low
opened: 2026-12-14
source: FEAT-400 AI playtests (wip/feat-400/pc-60min-2/2026-12-14T18-00-51/SYNTHESIS.md § 2, § 5)
relates: FEAT-400, DEC-236, DEC-326, DEC-287
---
lane: free lane

# BUG-332: Playtest text fixes (off-the-books card, Larry typos, parked "Wrong way")

## Next steps
Owner: decide whether DEC-236's word-for-word RUN_INTRO may take the two typo fixes (see Open questions). Then a browser look at the result card.

## Summary
Three plain wrong-text bugs both playtests found. The result card said "no deed (needed B or better)" on an off-the-books job. A parked truck showed "Wrong way. Turn around". Larry's cards carry typos.

## Tracker
- [x] Result card prints "off the books · no deed on offer" when the job's `deeds` is `none` (src/main.js `_payRows`).
- [x] "Wrong way" stays closed while the truck is under 1 m/s (src/gps.js `_updateWrongWay`).
- [x] LARRY_CALL "its" → "it's" (data/dialogue.js).
- [ ] RUN_INTRO typos: "its" → "it's", "an new" → "a new", full stop after "outside world" (blocked by DEC-236/DEC-326, owner's words).

## Decisions
- DEC-236 (superseded by DEC-326 for a played tutorial) holds RUN_INTRO "word for word", owner's words, "nothing else in the words is changed". DEC-326 keeps it as the skip's call.

## Open questions
- May the three typos in RUN_INTRO (the skip path's four cards) be fixed? They are inside the owner's quoted words.

## Links
FEAT-400 synthesis, § 5 "Wrong" and "Typos".

## Files
`src/main.js` · `src/gps.js` · `data/dialogue.js`

## Log
- 2026-12-14: fixes 1 and 3 and the LARRY_CALL typo landed on land/bug-332-playtest-text. No gate covers the card or the alert; not exercised in a browser.
- 2026-12-14: LANDED on main (16 gates green, pad ALL OK, 8002 rebuilt). The first smoke FAILED at BUG-203's "no Wrong way with the truck
  turned against the tutorial's line": that step seated a PARKED truck. DEC-287's words are "whenever the player is GOING the wrong way",
  and a parked truck facing back is the start arrow's job (DEC-297), so the smoke now cranks, releases the handbrake and holds W before it
  reads the alert. Smoke PASS 50 steps. Open: the RUN_INTRO typos wait on card bug332-larry-typos (DEC-326 / DEC-236 keep those words).
