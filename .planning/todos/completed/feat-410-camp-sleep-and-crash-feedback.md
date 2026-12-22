---
id: FEAT-410
type: feature
status: closed
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "make the rest of unanswered work"
relates: FEAT-230, FEAT-181, FEAT-173, FEAT-395, FEAT-400
---
lane: Spare/Opus (camp visuals), Sonnet, UI/text (lines)

# FEAT-410: Camp, sleep and crash feedback: show the camp, the sleep result, the tow bill, food warnings

## Next steps
Rows 3-6 built (DEC-767, words await the owner's check). Row 1 (tent/fire/Katie) stays for an asset lane; row 2 (camp lesson) untouched.

Split: Sonnet for the lines and warnings; the camp tent/fire/Katie visible is an art+model piece for whoever owns camp gear (asset tickets exist).

## Summary
Make the camp, the night and the aftermath of a crash visible instead of silent.

## Description
Source: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets). Owner answered make it work (no note) on the first four; the last three had no answer and became tickets by the owner's word on the misses entry.

1. [camp-not-visible] "camp is made. vibe 26%" shows bare ground; the hint names a cook/fire button that is not there. Show tent, fire, Katie; fix the hint.
2. [camp-lesson-unreadable] "not flat - park on the shoulder" / "no camping here" say not how flat or which way; map "Camping area" lines match nothing. Make the lesson readable.
3. [after-crash-silent] After a tow, the shop appears with the wallet $13.20 lower and no line (bill, distance, time); a rear hit that took a third of armor raised no alert.
4. [sleep-black-frame] (unanswered, ticketed) Sleep is a black frame with no morning line: how long, how good; 2:59 am looks like sunrise.
5. [picnic-hungrier] (unanswered, ticketed) Peanuts add 3 h of food, then a 279-minute skip leaves 1 h. Say "you spent the afternoon".
6. [rotten-food] (unanswered, ticketed) Food rots with no warning; "spoils in 19h 35m" is not on the HUD when it nears.
(truck-rest-number is in FEAT-409.)

## Tracker
- [ ] Camp shows a tent/fire (and Katie when present); hint matches the buttons
- [ ] Camp lesson says how flat and which way
- [x] Tow gives a line: bill, distance, time (the hard-hit alert is not built: no line was asked)
- [x] Morning line after sleep: hours slept and quality
- [x] Time-skip explains the food loss
- [x] HUD warns when food is about to rot

## Links
.planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)

## Files
src/camp*.js · src/sleep*.js · src/tow*.js · src/hud.js

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-17: lane un1217 read it; nothing built. Every row needs new player-facing lines (owner writes dialogue) or camp art, or is a bigger flow change (sleep/tow/time-skip). Questions went back in the lane report.
- 2026-12-18 lane us1218: rows 3-6 built as src/feedback-lines.js + _feedbackLines in main.js (day.js takeSkip); gate test/feedback-lines.mjs; DEC-767 draft holds the lines. Unverified in the browser.
- 2026-12-21 — closed under ship mode (DEC-810): rows 3-6 built and merged (25b7b187, 5f8731cb, DEC-767); rows 1-2 (the camp tent/fire/Katie visible, the camp lesson) move to Later.
