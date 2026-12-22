---
id: FEAT-406
type: feature
status: closed
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "every story beat has a guiding "goal" up top somehow ... Everything should say drive to the old drums until you're near them ... robustify the "press xxx to reset if you're stuck" prompt"
relates: FEAT-320, FEAT-396, FEAT-359, FEAT-400, FEAT-416, BUG-332
---
lane: Spare, Sonnet, UI/text

# FEAT-406: Objective block: a goal line for every story beat, "[distance] [place] / task", demolition switch, wrong-way, stuck reset

## Next steps
Round 2 (DEC-785) built on branch land/feat-406-words-2: one-line objective in lighter type, action on arrival, real demolition target. Owner look: BROWSER JOB `node test/feat406-shots.mjs` (pictures in wip/FEAT-406/). Remaining: row 5 (stuck prompt).
(Older note follows.) Do after FEAT-416 (scale). Sonnet lane builds the goal line + two-line objective together; then the demolition and wrong-way rows.

## Summary
The text that says where to go and why: a top goal line for each story beat, a two-line objective, demolition drive-to-then-count, a trustworthy wrong-way toast, and a robust stuck-reset prompt instead of the off-road countdown.

## Description
Sources: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets) and the art-pass artifact [link removed] and owed card artpass-5k.

1. [goal-late] Counter "0 / 6 good deeds" is on screen from minute one with no picture of what it buys. Owner: "It should say 'get 6 good deeds' and then transition to 'visit the expedition camp' and then 'join the expedition party' and 'drive past the rock-slides' so every story beat has a guiding goal up top." Story beats come from FEAT-396.
2. Art fix 18: objective breaks onto two lines. Owner: "consider changing it to '2.0 miles - gas station' / 'buy peanuts' and make 'buy peanuts' a different style. Then it reads as: [distance] [place] [objective] and always takes two lines."
3. [demolition-no-target] "Smashed 0 / 11" with no target in view for nine minutes. Owner: "Everything should say drive to the old drums until you're near them, then it should switch to the quantities." (FEAT-320 is the line-distance sibling.)
4. [wrong-way] "Wrong way. Turn around" fires on the route's own 130-160 degree junction turns; no arrow points back when really wrong. Owner: make it work (no note). Seen 9 runs; part of the cause is the bot's driving.
5. [off-road-countdown] "off the road - back on it in 4" then a put-back with "spawn point set"; the reader: "Am I not allowed off the road? In a game called The Roamer?" Owner (blank choice): "we could just robustify the 'press xxx to reset if you're stuck' prompt + mechanic. technically the player can do all the offroad driving they want." So: no countdown for ordinary off-road; a stuck detector offers the key.

## Tracker
- [x] Goal line chain: get 6 good deeds > visit the expedition camp > join the expedition party > drive past the rock-slides
- [x] Objective is one line: [distance] - [place]; the action alone on arrival, lighter type (DEC-785; was two lines, DEC-750)
- [x] Demolition shows "drive to the old drums" until near, then the counts
- [x] Wrong-way toast does not fire on the route's own turns (reads the route under the truck, not 8 m ahead); [x] no arrow: the toast is enough (owner 2026-12-18, DEC-287 stands)
- [ ] Off-road countdown removed; stuck prompt (press key to reset) shows only when stuck

## Decisions
- 2026-12-17, owner: "press xxx to reset if you're stuck" is the answer to off-road: no punishment countdown (card off-road-countdown).

## Links
.planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)

## Files
src/hud.js · src/mission*.js · src/off-road*.js · data/dialogue.js

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-17: lane f406 built rows 1-3 (DEC-750) and the wrong-way fix of row 4 (gps.js tangent under the truck). Not done: the arrow (DEC-287 dropped the U-turn arrow on purpose) and row 5 (stuck detector + key; DEC-321/DEC-281 govern the tutorial countdown). Questions in the lane report. Look: BROWSER JOB handed back.
- 2026-12-18 lane us1218: owner: "No, the toast is enough (DEC-287 stands)"; arrow row closed, no new record.
- 2026-12-19 lane o406: owner answered feat406-objective-words (DEC-785): second line dropped, action replaces the objective on arrival (<30 m), lighter 15 px/600 type, demolition names its real target (`_siteNouns`), camp split kept. Pictures: BROWSER JOB handed back.
- 2026-12-21 — closed under ship mode (DEC-810): objective words merged (1e06b406, DEC-785); row 5 and the rest are post-alpha (Later).
