---
id: BUG-286
type: bug
status: open
severity: minor
opened: 2026-11-30
source: owner inbox note, 2026-11-30
relates: src/main.js (spawn, tow reset, teleports), src/debris.js, prop placement
---
lane: unplaced

# BUG-286: A prop can sit inside the truck at spawn, a tow reset or a teleport

## Next steps
Built on `fix/bug-286-clear-landing` (worktree `../CarGame-bug286`), gated headless. Owner drive: skip the opening on
seed 3434494790 (mom's start seat had a grade sign inside the truck); the truck should sit ~3 m along the road from it.
Follow-up worth a ticket: `src/road-signs.js` keeps signs out of POI pads but not out of FEAT-318's shoulder parking
strips, which is how that sign got into mom's spot.

## Summary
The owner spawned into story mode with a road sign clipping through the bed. The sign clung to the truck. It did not
disturb the driving (the prop force cap held, which the owner praised). The owner wants the landing spot cleared for
the spawn, all tow resets and every other teleport, so the player never clips through props when put down.

## Description
Every put-down goes through two functions in `src/main.js`: `_reseatTruckAtSpawnInner` (boot and free-roam spawn, R,
the set-spawn reset, map double-click, free-cam "teleport here", the tutorial's reset to the road, a tow, the story start
seats via `_seatAt`, the edge return, a resumed run, lab enter/exit, scenario and reseed seats) and
`_reseatOnRegionGround` (story entry's re-fit). Boss retries do not exist on main. Both now ask `src/landing.js`
`clearLanding` for the nearest spot (along the heading ±15 m, across ±3 m) where the chassis plan box (physics.js
`CHASSIS_PROFILE` + 0.3 m) overlaps no blocker: POI marker and route-house boxes, every yard satellite, mailbox, road
sign and barricade (from placement data, so a not-yet-streamed sign counts; a knockable by its mesh's plan reach), a
knocked ornament where it lies, every live debris body but the bed load, and streamed trees/rocks. An exact pose (free
cam, Shift+R, resume) is kept verbatim unless blocked; then it becomes a ground seat at the clear spot.

Mechanism: the seat moves, the props stay. A building, a tree or the fire pit cannot be removed, so moving the pose is
the one rule that covers everything, streamed placements and live bodies alike, and nothing is deleted on the player's
behalf. The logger's initial-conditions load (`src/logger.js`, a debug replay) is left verbatim.

## Tracker
- [x] Every put-down path listed, with the one shared clearing step
- [x] A headless gate: N random seeds, every put-down kind, no prop collider overlapping the truck's box (`test/landing-clear.mjs`)
- [ ] Owner drive

## Decisions
- Owner 2026-11-30: clear the spawn area, all tow resets and any other teleports (his words in the inbox note).
- DEC-473 (knocked props stand again on restream) is why a resumed run needs the check too.

## Open questions
- Seed and place of the sighting are not known (no run log attached). 3434494790 reproduces the shape at mom's.

## Links
- BUG-135 / `test/story-start-clear.mjs` (start seats vs POI solids and trees) · BUG-114 / `test/tow-seat.mjs`

## Files
- `src/landing.js` (new) · `src/main.js` · `src/debris.js` (`planRects`) · `src/props/prop-system.js` (`collidablesNear`) ·
  `src/physics.js` (exports `CHASSIS_PROFILE`) · `test/landing-clear.mjs` (new) · `test/gates.mjs`

## Log
- 2026-11-30 — minted by the orchestrator from the owner's inbox note.
- 2026-11-30 — 451e1285 fix, ab8f5f92 gate. landing-clear on 6 + 3434494790 + 2 random: raw (main's seat) 1237/15161
  seats blocked, incl. mom's start seat on 3434494790 (signGrade); cleared 0. Unverified: main.js gathering (needs the
  running game), live debris and free-cam seats (not headless), the owner drive.
