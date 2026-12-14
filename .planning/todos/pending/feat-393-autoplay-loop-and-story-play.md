---
id: FEAT-393
type: feature
status: open
severity: major
opened: 2026-12-12
source: owner chat 2026-12-12 (DEC-691)
relates: FEAT-390, FEAT-388, test/autoplay.mjs, test/lib/autoplay-rec.mjs, tools/autoplay-summary.mjs, src/autopilot.js, DEC-685
---

# FEAT-393: the autoplay loop (driver, logging, world) and autoplay playing the story

## Next steps
- Stage 1 when a lane slot frees (harness only, no src/; runs beside FEAT-388).
- The Mac runs autoplay only when no lane is running (owner: "once … quiet"); the Windows PC carries the long perf-valid runs.

## Summary
DEC-691. One loop, repeated: run autoplay → summarise → three outputs → build the fixes → run again and compare.
1. **Driver:** touge toward S-rank pace (DEC-685: time ≤ 0.652 × par on the same stretch), the presets' characters (DEC-690).
2. **Logging:** every event the recorders emit is checked against what happened (screenshot, trail, capture). False alarms
   and missed events are logging bugs and get fixed in the same loop.
3. **World:** the places the driver could not drive, or drove badly through, go to the owner to disposition as a world
   deep dive (screenshots, numbers, a ruling per finding). Rulings become tickets; nothing in the world changes unasked.
Alongside the loop, autoplay learns to play the story the way a player does, through the game's own UI.

## Description
**The loop, per cycle** (a cycle = one Mac or Windows run, 2–9 h):
- run with the driver under test (touge from FEAT-388 when it lands; today's default as the control);
- `tools/autoplay-summary.mjs` with a `--compare=<previous run>` table: km/h, time/par by stretch, events per 10 km, off-pavement,
  tows, the recorders' own error rate;
- a cycle report in `wip/feat-390/<run>/REPORT.md`: driver findings → FEAT-388 follow-ups; logging findings → fixes in
  autoplay-rec; world findings → the owner's deep dive (one per cycle, only findings that recur or are severe).

**Story play, staged.** The harness drives the UI like a player (DOM clicks and keys, as the tow already does), so the menus get
tested too. The game's code is not changed to make autoplay work; a menu the harness cannot drive is a finding.
- Stage 1 (loop tooling): par ratio per stretch in the recorder; `--compare`; a `--driver=touge|default|<skill>,<pace>` flag;
  the cycle report scaffold; logging audit (sample 20 events per kind, mark true/false, fix the worst kind).
- Stage 2 (needs are real): fuel, hunger and energy stop being held full. The AI buys fuel at a pump, eats, and camps or sleeps
  through the game's cards. Recorders: money, fuel, hunger and energy over time, every purchase.
- Stage 3 (missions): read the offer board, take a job, route to pickup and drop (the game's own map marker and route), deliver;
  record the rank, time/par and payout per mission. Routing decisions: which job, which way.
- Stage 4 (the shop): buy parts and tires when condition is low (DEC-690's throttle discipline keeps the wear honest), and the
  items a run needs.
- Later: the arc's boss (FEAT-326), run ends, a whole run start to finish.

## Tracker
- [ ] Stage 1: --driver, par ratio per stretch, --compare, cycle report, logging audit
- [ ] first loop cycle on the Mac (quiet) with touge vs default; report + world deep dive to the owner
- [ ] Stage 2: real needs (fuel, food, sleep/camp) through the UI
- [ ] Stage 3: missions (board → job → route → deliver), rank and payout recorded
- [ ] Stage 4: buying parts, tires and items

## Decisions
- DEC-691 (supersedes DEC-682), DEC-685, DEC-690, DEC-687 (blind crests are not world findings)

## Open questions

## Links
- FEAT-390 (autoplay), FEAT-388 (driver), BUG-327 (auto drive refuses a road past the region fence)

## Files
- test/autoplay.mjs, test/lib/autoplay-rec.mjs, tools/autoplay-summary.mjs, test/AUTOPLAY.md

## Log
- 2026-12-12: minted from the owner's chat.
- 2026-12-13: Stage 2 proof on the Windows PC (land/feat-390-autoplay@3e1fe983, pushed at the owner's word): 20 min --needs trial clean (seed 1267831279: 14.9 km at 51.4 km/h, 0 tows, 1 reseat, 59.8 fps, p99 18 ms). Night run started 10:08 (--hours=8 --needs, folder perf-runs/autoplay-2026-12-13T10-08-14 on the PC). Whether needs were answered (pump/eat/sleep counts) is read from the folders when they come back.
- 2026-12-13: trial needs block: 2 meals (packed lunch) and 1 sleep (8 h) answered through the UI, 0 failures; no refuel because the tank bottomed at 4.6 gal, just above the 0.25 × 16.5 = 4.1 gal trigger. Money stayed $10 (no jobs until Stage 3), so the night run's first refuel buys ~3 gal and the next one is blocked 'broke': expected to strand until Stage 3 earns money.
- 2026-12-13: Windows 8 h --needs night run ended clean (exit 0, 4 worlds, 286.9 km at 52.8 km/h, 59.8 fps, p99 22.5 ms, 2.1 hitches/h). Money $10 → ~0 in every world (no income), so fuel and food went unaffordable: tank empty (2079816588: first empty at game 191 h), hungry 49–86 h per world. Refuels 6/6 ok. Harness findings to fix: sleep 'parking opened no camp card' ×21 (camps never used, 0 in every world); eat 'Tab opened no inventory' ×6, 'parking opened no shop' ×1, 'no use button for salad' ×1 (the other 41 eat fails are 'no affordable food row' = broke). Reseats 226–787 per world (undrivable.trouble 72/10 km); suspected: stranded on an empty tank, being checked on the PC.
- 2026-12-13: PC probe of the night run: 2047 of 2077 trouble reseats came with an empty tank (< 0.2 gal), so the storm is the stranding, not the driver; the 15 with fuel are all 'off the road', 3 at one spot (-1081,566) on seed 2079816588 (world finding for the deep dive). Sleep fails: all 21 are park()'s 3 tries timing out after Z at the harness's 9 m roadside pull-off; energy ≤ 0 in 2 of 3 samples. Eat 'Tab opened no inventory': the route samples show 14–22 m/s after, so the truck may not have been stopped. The recorder stores no UI state at a fail (add it). Lane f393d: root-cause both.
- 2026-12-14: Stage 3 trial on the Windows PC (land/feat-390-autoplay@eeae0e19, 30 min `--needs --jobs`, seed 1851532528): exit 0,
  17.0 km at 39 km/h, 1 tow, 2 reseats, 59.7 fps, p99 18 ms. Jobs: 5 delivered of 8 taken (2 expired, 1 towed: the 5.4 km office
  job), all graded D at a median time/par of 1.11 (1.06–1.37); $29.05 paid ($5.02 tips) = $2.08/km. Money $10 → $18.09 (peak ~$35;
  the drop exceeds logged spend, probably the tow fee, unverified). Needs: 5 meals, 3 sleeps, 1 refuel, 0 chore fails. Pace:
  corner-held 66.9 % (earlier runs 20–35 %). The default driver, not touge, so D ranks are the driver; jobs work end to end.
