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
- [x] steep-hill: grade IS in par (par.js gradeAt); 24 % is the road solve's hard cap (ROAD_V2.gMaxRoad); holding it floored is a browser/headless drive (BROWSER JOB)
- [x] phone ring: misread, the ring card freezes the sim until a key
- [ ] stranded motorist shows a car/person (code guards it; needs one look at the model)
- [x] amber lamp: by design, check-engine lit at engine condition <= 50 % or key at start
- [ ] doors/turquoise: seen or gone
- [ ] cargo-hit flash verified

## Links
.planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)

## Files
src/ (various) · test/

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-17 (lane q42), verdicts from the code, no code changed:
  1. steep-hill: REAL BY DESIGN. `ROAD_V2.gMaxRoad` = 0.24 is the profile solve's hard cap, so 24 % hairpins are legal at any climb setting. Par prices grade (par.js `gradeAt`, forward pass slows the reference when `a` goes negative). Whether a floored Ranger holds it (1190 kg, 1st 2.47) needs a drive: browser job.
  2. phone-ring: MISREAD. The ring card is a plain press-any-key card; `DialogueSystem.holding` (no `until`) makes `_heldPause()` freeze the sim (main.js). The bot's screenshots showed the card because it never pressed a key; a rolling truck under it is a capture artefact. Only `until:` cards (key-hint cards) let the truck move, and they are not ring cards.
  3. stranded-motorist: CODE GUARDED. `showWhileJob` hides the marker unless an offer is live or taken (main.js `_updatePoiPresence`), and poi.js:2032 skips hidden ones for prompts. Left: the `brokenCar` model failing to load, which only a look shows (browser job).
  4. amber-lamp: BY DESIGN. cluster.js lights check-engine at key `start` (bulb check) or when engine condition <= `engineKnee` 0.50 (main.js:12193, FEAT-364). At a pump with tach 0 it means a damaged engine. Nothing to hide.
  5. doors-fins, 6. turquoise-wedge: NEEDS BROWSER (single capture frames, 1 run each; the 960x600 capture rows).
  7. cargo-hit-silent: WIRED. `_fragileStep` sets `blink`, `_fragileBlink` (frame loop) calls `debrisSystem.blink` red emissive for 0.3 s; the load stays mounted when destroyed. A 0.3 s fade can miss a capture frame. Needs one look (browser job).
