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
  in. On the Mac, start the run under `caffeinate -i`. If the machine sleeps anyway, the run survives: every world whose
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
caffeinate -i node test/autoplay.mjs --hours=8 --fake-audio
```

`--fake-audio` gives Chrome a silent audio output, so the game's sound engine runs without a sound card.

Useful flags:

| flag | meaning |
|---|---|
| `--hours=N` / `--minutes=N` | how long the whole run lasts (default 8 h) |
| `--world-h=N` | hours per world before a new random one (default 2) |
| `--seed=N` | pin the first world (the rest stay random) |
| `--pace=K` | the driver's pace (default 1.3: about 25 % faster than the debug panel's default driver; 1.25 measured +20 %) |
| `--chrome=<path>` | the Chrome binary, if it is not found on its own |
| `--out=<folder>` | where the output goes (default below) |
| `--headed` | show the Chrome window (for watching; perf numbers are then not comparable) |

Stop a run early with Ctrl+C. Every world that already finished keeps its files.

## Where the output lands

```
perf-runs/autoplay-<date-time>/<seed>/
  summary.json      the world's totals: km, km/h, events by kind, grade, workload, pace, perf; `off` lists recorders that did not run
  events.jsonl      one event per line (time, km, place, speed, kind, the numbers, its capture and screenshot)
  perf.jsonl        one line per 5 s: fps, frame times, main-thread ms by subsystem, hitches, heap, streaming
  artboard.html     every screenshot, worst first — open it in a browser
  captures/         place captures: `node test/replay.mjs <file>` rebuilds that road and checks it
  shots/            the screenshots
  runlog-<n>.jsonl  the game's own run log per boot: `node tools/run-log-summary.mjs <file>`
```

`perf-runs/` is git-ignored. Nothing is uploaded anywhere.

## Bring it back and read it

Copy the whole `perf-runs\autoplay-<date-time>` folder from the Windows PC into `perf-runs/` on the Mac (a USB stick, a
shared folder, anything). Then, on either machine:

```
node tools/autoplay-summary.mjs perf-runs/autoplay-*
```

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
