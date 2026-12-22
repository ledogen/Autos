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
- [x] Stage 1 built (pure-node proven; the live browser run is the orchestrator's): --driver, par ratio per stretch, --compare, cycle report, logging audit
- [ ] Stage 1 proven live: a 10-minute `--driver=touge` run writes `timePar` and `stretches.jsonl`
- [x] first loop cycle on the Mac (quiet) with touge vs default; report + world deep dive to the owner
- [x] Stage 2 built (`--needs`, off by default; pure parts self-checked, node syntax and page parse checked)
- [ ] Stage 2 proven live: `node test/autoplay.mjs --minutes=20 --needs --fake-audio --out=wip/feat-393/needs-1` (what to read: test/AUTOPLAY.md, Real needs)
- [ ] Stage 3: missions (board → job → route → deliver), rank and payout recorded (built 12-13 as `--jobs`, test/lib/autoplay-jobs.mjs; the browser trial is the orchestrator's; the way TO the giver is travel-free)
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
- 2026-12-12: Stage 1 built on land/feat-393-loop-tooling. --driver (named in summary.json; wins over --pace); time/par recorder (1 km windows of route arc priced by computePar over the route's points ±200 m, because par from a standing start at a window edge would flatter the ratio); summary --compare / --report / --audit. Self-check extended; summary tool run on baseline-1/2 (no par data: says so) and --compare baseline-2 vs 1. Unproven: the live run (A.pts, `rk` in the sample, the poll's par pricing).
- 2026-12-12: CYCLE 1 on the Mac (solo, 05:56–09:58; perf-runs/cycle1-touge, perf-runs/cycle1-default; FEAT-388 steering on main):
  touge 118.4 km at 61 km/h, time/par median 0.803 (p10 0.733, p90 0.89), S share 0; default 89.1 km at 45.3 km/h, median 1.107.
  Both: 0 tows, 60 fps, p99 19 ms, 0 hitches ≥ 100 ms. Touge adds bumpStop 1.69/10 km (default 0), crest +0.79, hairpin +0.68.
  Same-seed pair is 700917722 only (the second worlds differ: 1974342060 vs 1166977095; --seed pins the first world only).
  Leads: touge's bump stops cluster at ONE place, 700917722 (517–525, −925…−931), 6 events, next to the hairpin at (554, −940);
  off-pavement repeats at 1974342060 (1520, 1715) and (−330, 433). Logging: surprise.junction (4.48/10 km, the top kind) has
  no shot, trail or capture, so it cannot be audited against evidence. Harness fix this cycle: autopilotB64 inlines ./tire.js
  (ee7ed696; every boot failed after FEAT-388). REPORT.md scaffold written; audit + world deep dive NEXT (queued lane).
- 2026-12-12: CYCLE 1 analysis (lane c393). Logging audit over 207 km / 4 worlds: junction 20/20 unjudgeable (fixed, 06beb028: trail always, capture when > 0.5 g); bumpStop 12 incidents in 20 events (one line per corner); blind 6 of 24 with nothing to brake for; offPavement 25 of 32 fire at the 1 s minimum at 5 repeating sites (suspect the 5 m deck test at portals and wide bends); crest, hairpin, bend, climb, trouble all true. Driver: touge 0.803 median vs S 0.652, power holds 39.6 % of driving time (default 4 %), lateral g under 0.5 for 95 % of it, 34 steering reversals per km (default 10): three FEAT-388 levers (engine-aware target, corner budget, steering damping). World deep dive `.planning/dives/FEAT-393-cycle1-world.html` + owed card feat393-cycle1-world: steep roads (25 to 46 %, BUG-326 family), the 700917722 sag, repeated off-pavement sites, junction turns over 0.5 g. Report: wip/feat-393/cycle1-REPORT.md. Next logging fixes (bumpStop dedup, blind guard, cross-route site dedup, off-pavement evidence) listed in it.
- 2026-12-12: Stage 2 built on land/feat-390-autoplay (lane s393; no Chrome run, DEC-630). `--needs`: the harness stops holding needs full and granting money; `needPlan` (test/lib/autoplay-needs.mjs, pure, self-checked: fuel < 25 % and $3, meal hold < 1 h and food or $2, energy <= 3 h) picks a chore, and the page answers it through the game's own UI: pump (Space, hold F, Space), general-store shop (rows, stow, checkout) then inventory (Tab, slot, use), camp card in the truck (Z, Space, cp-truck, cp-sleep, slider, cp-sleep-go). Recorders: needs.jsonl every 10 s, summary `needs`, events need.refuel/ate/slept/purchase/<kind>Failed. FINDINGS (harness cannot do): the Driving AI has no destination, so chores are travel-free teleports to the seat (like the tow): fuel range and the walk to a store are untested; camp zones are not hunted (truck face only). Unproven: every selector in the page chores (copied from cdp-smoke store/camp/pump steps, never run here).
- 2026-12-12: owner answered the cycle-1 world dive (DEC-696): steep roads → BUG-326 next; the 700917722 sag is fine; off-pavement
  at portals and bends is a LOGGING error (widen the deck test there: autoplay-rec fix); junction turns wait for cycle 2's pictures.
- 2026-12-13: DEC-696 item 3 (lane aprec): the old deck test was exact (99.98 % of 1 m grid cells = the road mesh) but read the truck's CENTRE; at bends/portals the centre sits 5-8 m off the centreline with inner wheels on asphalt. `w` is now read at the four wheel points (wheelsOnDeck, autoplay-rec.mjs). Cycle-1 re-score (test/offpavement-rescore.mjs): 32 events -> 0 reach 1 s (max 0.8 s); the same trails shifted 14 m off the road still fire 32/32.
- 2026-12-13: Stage 2 proof on the Windows PC (land/feat-390-autoplay@3e1fe983, pushed at the owner's word): 20 min --needs trial clean (seed 1267831279: 14.9 km at 51.4 km/h, 0 tows, 1 reseat, 59.8 fps, p99 18 ms). Night run started 10:08 (--hours=8 --needs, folder perf-runs/autoplay-2026-12-13T10-08-14 on the PC). Whether needs were answered (pump/eat/sleep counts) is read from the folders when they come back.
- 2026-12-13: trial needs block: 2 meals (packed lunch) and 1 sleep (8 h) answered through the UI, 0 failures; no refuel because the tank bottomed at 4.6 gal, just above the 0.25 × 16.5 = 4.1 gal trigger. Money stayed $10 (no jobs until Stage 3), so the night run's first refuel buys ~3 gal and the next one is blocked 'broke': expected to strand until Stage 3 earns money.
- 2026-12-13: Stage 3 built (lane ap3, no Chrome run, DEC-630): `--jobs`. Board read through the UI (chooser -> Jobs -> mp-next per card), `pickJob` (pure, self-checked) takes the best base pay per km among plain deliveries 0.4-6 km, accept via mp-accept, the truck driven along the mission's own polyline (one-edge makeRoute) to the game's arrival test, continue. Needs first, a job resumes after. Also fixed: the Stage 2 shop chore pressed `[data-tab=shop]`, which the FEAT-394 chooser hides while offers are up (now presses `[data-act=shop]` first). Travel to the giver is not driven (no destination in the Driving AI). Not driven: fetch/haul/freight/fragile/demolition/paper jobs.
- 2026-12-13: night-run chore fails read from code (lane f393d, no Chrome). Sleep "no camp card" and eat "Tab opened no inventory": the harness pressed Space with key() (keydown+keyup in one task), but vehicle.js samples Space as a level once per physics step, so every Space was a dud and park() worked only off the teleport's brake latch; Z (a toggle, answers only while #camp-row shows) was pressed once with no wait for the tent and left armed on failure; Tab (refused while damageScreen.blocked, a 10 Hz poll, e.g. right after a shop closes or in a pump/offer reach) was pressed once. Fix: held-frame tap(), tent wait + arm-only-if-off, pressUntil(Tab). Failed chore events carry `ui` (menus, cards, tent, job state, speed, brake). Unproven live (BROWSER JOB: the next --needs run). Game-side: Tab opens at speed by design (FEAT-350), so the "truck not stopped" theory is wrong.
- 2026-12-13: Windows 8 h --needs night run ended clean (exit 0, 4 worlds, 286.9 km at 52.8 km/h, 59.8 fps, p99 22.5 ms, 2.1 hitches/h). Money $10 → ~0 in every world (no income), so fuel and food went unaffordable: tank empty (2079816588: first empty at game 191 h), hungry 49–86 h per world. Refuels 6/6 ok. Harness findings to fix: sleep 'parking opened no camp card' ×21 (camps never used, 0 in every world); eat 'Tab opened no inventory' ×6, 'parking opened no shop' ×1, 'no use button for salad' ×1 (the other 41 eat fails are 'no affordable food row' = broke). Reseats 226–787 per world (undrivable.trouble 72/10 km); suspected: stranded on an empty tank, being checked on the PC.
- 2026-12-13: PC probe of the night run: 2047 of 2077 trouble reseats came with an empty tank (< 0.2 gal), so the storm is the stranding, not the driver; the 15 with fuel are all 'off the road', 3 at one spot (-1081,566) on seed 2079816588 (world finding for the deep dive). Sleep fails: all 21 are park()'s 3 tries timing out after Z at the harness's 9 m roadside pull-off; energy ≤ 0 in 2 of 3 samples. Eat 'Tab opened no inventory': the route samples show 14–22 m/s after, so the truck may not have been stopped. The recorder stores no UI state at a fail (add it). Lane f393d: root-cause both.
- 2026-12-14: Stage 3 trial on the Windows PC (land/feat-390-autoplay@eeae0e19, 30 min `--needs --jobs`, seed 1851532528): exit 0,
  17.0 km at 39 km/h, 1 tow, 2 reseats, 59.7 fps, p99 18 ms. Jobs: 5 delivered of 8 taken (2 expired, 1 towed: the 5.4 km office
  job), all graded D at a median time/par of 1.11 (1.06–1.37); $29.05 paid ($5.02 tips) = $2.08/km. Money $10 → $18.09 (peak ~$35;
  the drop exceeds logged spend, probably the tow fee, unverified). Needs: 5 meals, 3 sleeps, 1 refuel, 0 chore fails. Pace:
  corner-held 66.9 % (earlier runs 20–35 %). The default driver, not touge, so D ranks are the driver; jobs work end to end.
- 2026-12-21 — cut to Later under ship mode (DEC-810 rule 5): autoplay tooling, not the game.
