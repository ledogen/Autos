---
id: QUAL-42
type: quality
status: open
severity: minor
opened: 2026-12-17
source: owner, 2026-12-17 — "make the rest of unanswered work"
relates: FEAT-400, FEAT-416, FEAT-419
---
lane: Spare, Sonnet + owner look (browser job)

# QUAL-42: Verify list: "to check" findings the playtest could not prove

## Next steps
Orchestrator runs one browser pass per row after FEAT-416 lands (some rows are the 960x600 capture); close each row proved or filed as a bug.

## Summary
Ten unanswered "to check" findings from the dive plus the cargo-hit flash the owner doubts. Each needs one look in the real game; several may be the capture tool.

## Description
Source: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets), section 7 (unanswered; ticketed on the owner's "make the rest of unanswered work") and [cargo-hit-silent].

1. [steep-hill] A 24 percent hairpin sits on ordinary job routes at "road climbs: normal": does a floored Ranger hold it, does par count the grade?
2. [phone-ring] "Ring ring ring" sits on screen 47 s while the truck rolls.
3. [stranded-motorist] The prompt appears at a bare shoulder with no car or person.
4. [amber-lamp] Amber engine lamp at the pump with tach 0 (probably key-on check); say so or hide.
5. [doors-fins] Light blue shapes on the cab at job start, look like both doors open, one frame.
6. [turquoise-wedge] Flat turquoise wedge in the first frames (possibly the lake at low sun).
7. [cargo-hit-silent] Fragile cargo 90 to 0 with no flash or number. Owner: "It's supposed to flash red and the shock meter does say damage near it. I'm not sure this is really a problem." Verify the flash fires.
8. [night-dark] -> FEAT-419; [dash-covers], [title-cut] -> FEAT-416; [arrow-slab] -> FEAT-414.
The 'fixed since' entries (fixed-wrong-way-parked, fixed-off-books-card, fixed-camp-hunt-skip) had no answer and need none.

## Tracker
- [ ] steep-hill measured (grade vs par)
- [ ] phone ring: stops or yields when driving?
- [ ] stranded motorist shows a car/person
- [ ] amber lamp explained or hidden
- [ ] doors/turquoise: seen or gone
- [ ] cargo-hit flash verified

## Links
.planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)

## Files
src/ (various) · test/

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
