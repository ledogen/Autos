# SHIP — the road to the public alpha (DEC-810)

The one live list while ship mode is in force. If it is not on this page, it is not alpha work.
Ship mode ends when the alpha is public; then this file is archived and post-alpha roadmapping starts.

## Where we are (2026-12-21)

Triage of 79 open tickets found the game **built**: the complete run (start → tutorial → work → camp win or death →
summary) is on main, and the 12-20 PC autoplay run cleared the tutorial on its own. No playtest finding hard-locks a run.
What was left open was waiting on owner looks, which DEC-810 removes as a gate.

## 1. Last builds (agent lanes, parallel)

| Lane | Item | Status |
|---|---|---|
| A | Story run is closed to debug cheats and map teleport (FEAT-43, FEAT-407 row 9, FEAT-41) | ✅ landed a7d87666; `?debug=1` lifts both (DEC-045) |
| B | Parked on a POI pad, engine off: the prompt says how to start and drive off (playtest soft-lock loop) | ✅ landed |
| C | Phone calls' `<click>` card draws as a sound cue, not a spoken line | ✅ landed |
| D | Menu loads straight into nature: no void, no truck drop (owner 12-21; PERF-58) | ✅ landed 7cac8d30 |
| E | Hero truck: grille gaps closed, body-coloured strip under the front bumper trimmed (owner inbox 12-22) | ✅ landed 6fc62a50 |
| G | The dragged view holds while parked, recenters only when driving (FEAT-420 redo; owner 12-22) | ✅ landed |
| H | Cockpit camera at the driver's eye, steering wheel turns, live cluster on the dash if cheap (owner 12-22) | ✅ landed; interior fixed in P5 69665fd5 |
| — | FEAT-397 exhaust ladder + FEAT-379 rock-slide sounds | ✅ landed e43ddf58 |
| — | FEAT-402 contact shadow, no sky probe (DEC-811) | ✅ landed 44f158e8 |
| F | Tracker bookkeeping: 60 built tickets closed, 17 cut to Later in MILESTONES.md | ✅ landed |
| — | FEAT-167 the shop descriptions cut to two lines; FEAT-148 the empty giver lines | ✅ landed df11ba49 |

## 1b. Visual polish (owner 12-22: tokens to spend before the 12-24 reset; CPU is the limit)

- A visual audit captures ~50 frames on 3 random seeds and ranks the top ~15 issues by player exposure × ugliness → polish lanes on disjoint files.
- Testing for polish: look-only changes check by screenshots, not heavy gates (DEC-097). ONE full smoke per landing batch, not per lane.
  Heavy suites go to the Windows PC (DEC-761) in its window.
- The audit's best frames feed the trailer and the Steam capsule.

Polish lanes running (Opus 5.6, the `lane` agent type), from the audit in `wip/visual-audit/2026-12-22/`:
Landed 12-22 (night): P2 ground (lime patches gone, ground maps softened) 56c8e317 · P3 stream water 029fb3a7 · P4 place
dressing + aspens · P5 cockpit reads as a cab, brake pool fades by day, zone strands fade near the camera 69665fd5 · P6 the
drive-off prompt restyled c93ee559 · the owner's 12-22 notes (DEC-816): pad steering 4.8 → 2.0 rad/s, screech from 2.5 m/s of
slip, BUG-339 D-pad on the Shop / Jobs chooser 7dc71890.
P1 the built edge fades by alpha, not dots, and FEAT-421 the road drawn out to the fog (454-490 m, was ~175 m) ec2e32eb · P7 FEAT-422
far billboards for rocks and bushes out to 450 m 49782757. Every polish lane has landed.
Lane W landed: 33 shop descriptions cut to two lines (FEAT-167 closed); the job givers' lines filled, the owner's kept word for word (FEAT-148).
Checks on the final build, 12-22 05:00: PC full suite 233/233 green (6dd18ca0); pad-e2e ALL OK and cdp-smoke on a quiet Mac.
The lift rock is back under the menu truck's camera-side front tire (owner inbox 12-22; DEC-817) ed498843.
Owner's 12-22 try-out: parked view good, truck front good, pad prompt loved; the menu still shows cream for a while on a
loaded PC (re-evaluate; if the cream is long on a quiet machine, shorten the shader warm-up or bake the terrain ring). Left alone by owner ruling: the empty portrait box (DEC-745), the
far fog (DEC-807), the menu spot (DEC-711).

## 2. Release (after the builds land)

| Step | Who | Status |
|---|---|---|
| Game name | **owner** | ✅ **The Roamer** (DEC-812, 2026-12-22); the title screen already reads it |
| Steamworks account, app fee, tax/bank forms | **owner** | NOT started (owner 12-22). The one step with a wait nobody can shorten |
| Domain + social accounts | **owner** | after the name |
| Full gate suite + smoke + one autoplay run on the release build | agent | ✅ gates 233/233 on the PC (7e2029c2), `cdp-smoke` 51 steps and `pad-e2e` green on a quiet Mac (6dd18ca0, and again at d1f1d704 after the two playtest fixes). The one playtest capture ran on the PC at 7e2029c2 (60 min): the tutorial ended on its own after 1652 s, 0 console errors, 38.6 km, 0 tows, 59.4 fps, p99 24 ms. Package `wip/playtest/pc-2026-12-22T13-45-48/`; the blind review is filed on FEAT-400 (sim fan thumbs up with reservations, sandbox fan thumbs down "not yet"). Its two defects are fixed on main: BUG-340, a black screen at Mom's door for as long as her cards were up (the tired blink froze shut), and the parked prompt wrapping one word a line at small windows. Everything else in it is design feedback, cut to Later |
| Trailer rough cut (replay cameras + autopilot + ffmpeg) | agent; owner picks music and approves the cut | ✅ rough cut v1 built (f515cf22): `wip/trailer/roamer-rough-v1.mp4`, 45 s, 1080p60, game sound only, cut on a 100 bpm grid from 12.0 s; shot list, music timing map and re-film commands in `wip/trailer/SHOTS.md` (`test/trailer-film.mjs`, `test/trailer-cut.mjs`). Waits on the owner: music, and the cut. Weakest shots, to re-film first: the roll at 39.0 s, the pond at 4.2 s, the valley at 0.0 s. Brief is DEC-815: starts quiet (ambiance, realism), modding shown briefly, then hauling fast with suspension motion and bump-stop hits; ~45 s; ends on the title. Film with the truck in frame: ground detail streams around the truck, not the camera |
| Store copy draft | agent; owner approves | drafted: `.planning/release/steam-store-draft.md` (3 open points for the owner: how the alpha reaches players, Early Access, price) |
| Steam capsule art (in-game shots) | agent; owner approves | first pass built from the trailer's 1080p stills, in `wip/capsule/`: `roamer-header.png` 920×430, `roamer-main.png` 1232×706, `roamer-small.png` 462×174, `roamer-vertical.png` 748×896, `roamer-library.png` 600×900. Layout is `wip/capsule/capsule.html`, re-rendered by `wip/capsule/shoot.sh`. Not made: the 3840×1240 library hero (needs a 4K shot). Sizes are from memory: check them against Steamworks at upload |
| Repo rename + web address move | agent, at the owner's command (push) | after the domain |
| Go/no-go drive | **owner** | last |

## 3. Cut to Later (DEC-810 rule 5)

FEAT-136 (Safari/Firefox pads), FEAT-188 (ridge silhouettes), FEAT-396 (second-act beats), FEAT-120's 13 todo rows,
FEAT-382/412/413/415/417, FEAT-388/393/416 (autoplay tooling), BUG-169 (Windows 144 Hz), BUG-285 (night stall, not
reproduced in 12 sessions — reopen if autoplay hits it), BUG-308, BUG-325/338 (UI scale ≥ 130 % at 720p), BUG-333,
the scrape recording (FEAT-120 card), ground bands (FEAT-418), FEAT-69 freight lists, the FEAT-400 dive's polish findings.

## Rules of the road

- Built + green (gates, smoke, autoplay) = closed. Owner looks are post-alpha feedback, not gates.
- Every `[DEFAULT]` is final. Agent calls go on one line in the ticket, no new record, no card.
- Owner-only: the name, anything public, money and accounts, the go/no-go drive.
