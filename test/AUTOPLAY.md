# Autoplay: leave the game driving itself overnight

`test/autoplay.mjs` (FEAT-390, DEC-682) plays story mode on its own in headless Chrome for hours. One baseline driver
drives random worlds, and a new world starts every 2 h. It records frame times, hitches, damage, undrivable places,
unfair bends, grade exposure and driver workload. Every incident also gets a replayable place capture and a screenshot.
The script's header explains the details. This page covers running it on the Windows PC or on the Mac.

## What it needs

- **Node 22 or newer.** It uses Node's built-in WebSocket. Check with `node -v`.
- **Google Chrome**, installed normally. On Windows it is looked for in `Program Files`, `Program Files (x86)` and the
  per-user `AppData\Local` install. If it lives anywhere else, pass `--chrome=<full path to chrome.exe>`.
- **git**, and about 1 GB free for a night's output. The screenshots are most of it.
- **A machine that does not sleep.** On Windows: Settings → System → Power → Screen and sleep → "never" while plugged
  in. On the Mac, start the run under `a keep-awake wrapper (macOS `caffeinate -i`)`. If the machine sleeps anyway, the run survives: every world whose
  connection dropped is booted again on waking. The hours asleep are simply lost.

## Set up once

PowerShell (Windows) or a terminal (Mac):

```
git clone <this repository's URL> autos
cd autos
npm ci
```

`npm ci` installs exactly what `package-lock.json` lists: Vite, three and the rest. The harness starts its own Vite dev
server. It needs nothing else running, and nothing extra to install.

To update later: `git pull`, then `npm ci` again.

## An overnight run

Windows, in PowerShell, from the `autos` folder:

```
node test/autoplay.mjs --hours=8 --fake-audio
```

Mac:

```
a keep-awake wrapper (macOS `caffeinate -i`) node test/autoplay.mjs --hours=8 --fake-audio
```

`--fake-audio` gives Chrome a silent audio output, so the game's sound engine runs without a sound card.

Useful flags:

| flag | meaning |
|---|---|
| `--hours=N` / `--minutes=N` | how long the whole run lasts (default 8 h) |
| `--world-h=N` | hours per world before a new random one (default 2) |
| `--seed=N` | pin the first world (the rest stay random) |
| `--driver=NAME` | FEAT-393: the driver, WINS over `--pace`: `default` (DEC-678's), `grandma`, `drunk`, `touge`, `lawful` (src/autopilot.js PRESETS) or `<skill>,<pace>` (two sliders in 0..1, e.g. `0.8,0.9`). Named in each `summary.json` under `driver`. |
| `--pace=K` | the driver's pace (default 1.3: about 25 % faster than the debug panel's default driver; 1.25 measured +20 %) |
| `--needs` | FEAT-393 stage 2, OFF until proven: fuel, hunger and energy run down for real (nothing held full, no granted money); the AI answers them through the game's own UI (see below). Adds `needs.jsonl` and `summary.json` `needs`. |
| `--jobs` | FEAT-393 stage 3, OFF until proven (wants `--needs`, else the wallet is granted and earnings hide): the AI reads the offer board and delivers plain deliveries through the game's own UI (see below). `summary.json` `jobs`, events `job.take` / `job.done` / `job.fail`, money-over-time in `needs.jsonl`. |
| `--playtest` | FEAT-400: a new player's first hour, captured for AI readers (see the last section). Turns on `--needs` and `--jobs`, one run, one world. |
| `--chrome=<path>` | the Chrome binary, if it is not found on its own |
| `--out=<folder>` | where the output goes (default below) |
| `--headed` | show the Chrome window (for watching; perf numbers are then not comparable) |

Stop a run early with Ctrl+C. Every world that already finished keeps its files.

## Where the output lands

```
perf-runs/autoplay-<date-time>/<seed>/
  summary.json      the world's totals: km, km/h, events by kind, grade, workload, pace, perf; `off` lists recorders that did not run
  events.jsonl      one event per line (time, km, place, speed, kind, the numbers, its capture and screenshot)
  perf.jsonl        one line per 5 s: fps (over `span` seconds: the harness's own screenshots are cut out of it), frame times,
                    main-thread ms by subsystem, hitches (`hitchEv`: [ms, new shaders, streaming events] per hitch), heap, streaming,
                    and the machine: `load` (1-min per core), `harness` / `chrome` / `node` (OTHER such processes running)
  artboard.html     every screenshot, worst first — open it in a browser
  captures/         place captures: `node test/replay.mjs <file>` rebuilds that road and checks it
  shots/            the screenshots (none at night: the free camera's exposure does not follow the dark; the event says `shotSkipped: night`)
  trails/           the last 30 s of 10 Hz samples before each undrivable event (and `frozen`): { cols, rows }; the event names its file
  runlog-<n>.jsonl  the game's own run log per boot: `node tools/run-log-summary.mjs <file>`
```

`perf-runs/` is git-ignored. Nothing is uploaded anywhere.

Fields worth knowing: a damage event's `where`/`cause`/`world` are read from the sample current when the run log wrote the line
(samples and log lines are replayed in time order). A surprise has `shape` (crest, bend, hairpin, blind), `v0Kmh` (the lower of the
speed the road before it invites and the truck's own top speed over the last 30 s; `v0InvKmh` is the first), `s` (arc on its route)
and `route`; a bend within 20 m of a junction is kind `junction` (its own kind, never counted unfair), and a second one within 25 m of
arc on the same route is dropped. `summary.json`: `solo` is true only if no other autoplay or bench process was seen at the start OR
on any poll; `machine` holds the per-poll maxima. A world is `frozen` when the driver drives but its route arc gains < 30 m in 180 s.
After a tow the truck is seated at the nearest road (the shop's driveway mouth); a reseat at a route's end turns the route round first.

## Bring it back and read it

Copy the whole `perf-runs\autoplay-<date-time>` folder from the Windows PC into `perf-runs/` on the Mac (a USB stick, a
shared folder, anything). Then, on either machine:

```
node tools/autoplay-summary.mjs perf-runs/autoplay-*
```

`--solo` treats old worlds as solo (the first night's check read false: it counted its own `caffeinate` wrapper). Surprise events
without `route` (that night's) are collapsed within 25 m.

This prints one line per world (km, km/h, tows, frame rate, events per 10 km) and the merged rates. Mac and Windows
folders merge the same way.

## On Windows, what is different

- **Off on Windows:** the load average, which Windows does not have. `summary.json` says so under `off`. The "solo"
  check (is another autoplay running beside this one?) uses PowerShell's process list. If that cannot be read, solo
  shows as `?`.
- **The same on both:** everything the game reports about itself — frame times, hitches with their attribution,
  damage, events, captures, screenshots and the art board.
- **Not needed for autoplay:** the Mac-only samplers that `test/playtest-bench.mjs` uses (power, per-thread counters) and
  `tools/chrome-slot.sh`. Autoplay runs without them.
- **Graphics:** Chrome renders WebGL through Direct3D 11 (`--use-angle=d3d11`). Set the `CDP_ANGLE` environment variable to
  override it.
- **Comparing machines:** frame times from the Windows PC are that machine's numbers. Compare them only with other runs
  on the same machine.
- **The overnight gate queue (INFRA-01, DEC-735) shares the PC.** A perf run always runs ALONE: before starting one, wait
  until `..\autos-pc-test\running.lock` is gone. The queue (`tools/pc-test-runner.mjs`) yields to any perf run it sees.

## The loop's tools (FEAT-393, DEC-691)

- **time/par per stretch:** the recorder cuts each route into 1 km windows of route arc (a tow, reseat or new route in a window drops it)
  and prices each with `computePar` (src/par.js) over the route's own points ±200 m. `summary.json` `timePar` = stretches, median,
  p10, p90 and the share at S (≤ 0.652); every stretch is a line in `stretches.jsonl`. Runs from before this have no par data and say so.
  The par is the route polyline's (curvature from 6 m tangents, the points' own heights): close to the game's, not the game's edge-for-edge.
- `node tools/autoplay-summary.mjs <run> --compare=<older run>`: side-by-side km/h, time/par, tows, reseats, off-pavement and events per 10 km by kind, with deltas.
- `... <run> --report`: writes `<run>/REPORT.md` (Driver / Logging / World sections, numbers filled in, the top 10 places per world-event kind with capture and screenshot paths).
- `... <run> --audit=<kind>` (`undrivable.offPavement` or just `offPavement`): 20 random events with their screenshot, trail and capture paths, to mark true / false.

## Real needs (FEAT-393 stage 2, `--needs`)

Without the flag, hunger and energy are held full and the tank and wallet never run out (DEC-682). With it, nothing is held and
nothing is granted. Once a second while driving, `needPlan` (`test/lib/autoplay-needs.mjs`, pure) reads the HUD values and picks
one chore, in this order: **fuel** (tank under 25 %, wallet at least $3), **eat** (last meal's hold under 1 h left, food aboard or
at least $2), **sleep** (energy at or below 3 h; the game calls SLEEPY at 4, TIRED at 2). The three knobs are `NEED` in that file.
A need that is due but cannot be paid for counts under `blockedPolls` (seconds): the run is broke, which is a finding.

Each chore parks the AI (mode `chore`, which the recorders treat like a tow: no distance, no par window), seats the truck at the
right place, and then does what a player does:

| chore | seat | UI sequence |
|---|---|---|
| fuel | the nearest POI with `pumpZones` (the tow's own `__towSeat`) | Space until the pump opens, hold F until full or no more flow, Space (the brake off pays) |
| eat | in place, or the nearest general store when the bag has no food | store: Space, the shop's cheapest-per-satiety rows, stow, checkout, Esc. Then Tab, a slot, the use button (until the hold is up to the satiety cap) |
| sleep | 9 m off the nearest road (the cab needs the truck's centre off the ribbon) | Z, Space, `cp-truck` if the card says camp, `cp-sleep`, the hours slider (8), `cp-sleep-go` |

A failed chore waits 2 minutes before it is tried again; it is an event `need.<kind>Failed` with its reason. Recorders: `needs.jsonl`
(every 10 s: money, gallons, `fedLeftH`, `energyH`, game clock), and from the run log the events `need.refuel`, `need.ate`,
`need.slept`, `need.purchase`. `summary.json` `needs`: hungry game-hours, minimum fuel / energy, money start/end/min, refuels (gal, $),
meals, sleeps, purchases, chores ok/failed by reason, `blockedPolls`.

**What a player-like harness cannot do (findings, not patched):** the Driving AI has no destination, so every chore is TRAVEL-FREE
(a teleport to the seat, like the tow): the km between a need and its answer are never driven, so fuel range and the walk to a
store are untested. Camp zones are not hunted: sleep is always the truck face. The first run is the proof; read the failed chores.

Proving run (20 minutes; wants Chrome, so the orchestrator runs it): `node test/autoplay.mjs --minutes=20 --needs --fake-audio --out=wip/feat-393/needs-1`,
then `grep -A40 '"needs"' wip/feat-393/needs-1/*/summary.json`. A game hour is 60 real seconds (`dayLengthSec` 1440), a run starts at energy 16 h and
fed 8 h, so the meal falls due about minute 7, sleep (energy 3 h) about minute 13, and fuel whenever the tank passes 25 %. Look for: a
`meals.n` ≥ 1 with `fedLeftH` rising in `needs.jsonl`, a `sleeps.n` ≥ 1 with `energyH` jumping up, `refuels.n` ≥ 1 if fuel came due,
`chores` with no failures (or one reason per failure: that reason names the UI the harness could not drive), `purchases` matching the money drop,
and the driver driving again after each chore (`km` still growing, no `frozen`).

## Jobs (FEAT-393 stage 3, `--jobs`)

Once a second while driving and with no need due, the page picks the nearest giver POI with a live delivery, seats the truck at its
pad (TRAVEL-FREE like a chore: the Driving AI has no destination, so the way TO the giver is not driven: a finding) and parks. The card
opens as a player sees it: the shop's Shop / Jobs chooser (FEAT-394) then `[data-act=jobs]`, or the offers directly (`mp-accept`). Every
offer is read with `mp-next` (km, par, the Pays row); `pickJob` (`test/lib/autoplay-jobs.mjs`, pure, self-checked) takes the best base
pay per km among plain deliveries of 0.4-6 km (no fetch, load, haul, site or paper tour yet), `mp-accept` takes it. The truck is seated on the
mission's own polyline (the line its map draws) and the Driving AI drives that line as a one-edge route to the drop; the game's arrival test
settles it; `mp-accept` ('continue') closes the result card. A need that comes due mid-job is answered first, and the truck returns to where it stood.
Failures are events with a reason: expired (signed off parked), towed (the job is abandoned), abandoned after 25 min, parking or
accept that opened nothing. `summary.json` `jobs`: taken, delivered, failed by reason, grades, payout, tips, km, $ per km, median time/par,
board reads (empty / nothing takeable) and every job's row. Trial: `node test/autoplay.mjs --minutes=20 --needs --jobs --fake-audio`.

## The playtest capture (FEAT-400, `--playtest`)

```
node test/autoplay.mjs --playtest --minutes=60 --jobs --needs --fake-audio
```

It starts at the title screen on a fresh Chrome profile (a new player), clicks **new game**, then **start** with the seed left
blank (a random world), plays the whole tutorial through the game's UI, and then free roam with jobs, fuel, food and camping (the
chores above) until the minutes run out. `--playtest` turns on `--needs` and `--jobs` itself; one run, one world.

**Prompt-following.** Twice a second the harness reads the screen (`window.__pt.read()`: every visible string, the dialogue card and
the keys it names, the ringed controls, the buttons, the prompts and toasts) and `decide()` in `test/lib/playtest.mjs` picks the next
action from that alone: a card that does not wait turns on Enter after a reading pause; a card that waits gets its ringed control
first, then the keys it names (held when it says hold), then the buttons it names; with no card, the HUD's asks (an offer, the pump,
a park prompt, the ignition hint); with nothing asked and a GPS line on the road, the game's Driving AI drives that line. Two kinds
of line mark where the screen was not enough:

- `hiddenKnowledge`: the harness needed something the screen never showed: a key pressed that no keycap on screen names (for
  example Space for the handbrake on a card that says "set the handbrake"), where a flat campsite is, that a meal or sleep was due
  when the HUD said nothing, where the nearest pump, store or job giver is in free roam, or what to do at all (20 s with nothing to
  act on). Each one once, with a frame. These are findings in their own right.
- `assist`: a move a player makes that the harness cannot: driving along the GPS line (the Driving AI does it), into a parking box,
  onto a pump lane, up to the marked pack, back onto the line when the AI gives up. In free roam every chore and job seat is
  travel-free (the Driving AI has no destination), and the timeline says so.

Stuck for 2 minutes, or 40 minutes into the tutorial, it holds M to skip the tutorial (the skip prompt the game shows).

**The package**, in `wip/playtest/<date-time>/` (git-ignored; `--out=` moves it):

```
store.md          one line: "A game where you drive a truck around." Nothing else about the project.
frames/NNNN.jpg   960 px wide (the window is 960 x 600 at scale 1): one every 15 s, plus one at every card, dialogue line, menu,
                  screen, prompt, toast, damage event, load screen and hiddenKnowledge line
timeline.jsonl    one line per frame or event: rt (s since start), t (ISO), game (the HUD clock), frame, ev (frame | input |
                  hiddenKnowledge | assist | span | end), why, input (the player's input in words: "held I", clicked "start"),
                  screen (every visible string), sounds (recorded takes by name as they start, and the phone's ring; the
                  synthesized engine, tires and wind are not named), kmh, driver; spans: load, drive (a GPS leg), stuck
_withheld/        for the synthesis agent only, never the personas: autoplay/ (summary.json with a `playtest` block,
                  runlog-<n>.jsonl the game's run log, events, needs, perf, captures)
```

The readers watch someone else play: frames and words, no handling feel and no audio. Their reports must say so.

On the Windows PC, run it from the `autos` folder like the overnight run; the package lands in `wip\playtest\` beside `perf-runs\`.
Copy the whole `<date-time>` folder back. A 5-minute check (`--playtest --minutes=5`) reaches about mom's call and the first drive.

## The review that closes a playtest (DEC-727)

Every `--playtest` session ends with a blind review. The orchestrator runs the skill `.claude/skills/playtest-review` with the package path:
four fresh readers (blank player, racing fan, driving-sim fan, open-world fan; model fable) see only frames, timeline and the store line,
then one synthesis agent compares their reports with the run log and the harness code and labels each finding GAME / HARNESS / BOTH.
Game findings become owner cards or tickets; harness findings become a lane brief. The prompts are files in `test/playtest-review/`
(`reader.md`, `personas.json`, `synthesis.md`); `node tools/playtest-review-prep.mjs <package> [--previous=<SYNTHESIS.md>]` builds the isolated
copy and renders them (`--check` self-tests it).
