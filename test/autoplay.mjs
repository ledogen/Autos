// test/autoplay.mjs — FEAT-390 (DEC-682): the game drives itself for hours and records what a driver experiences. NOT a gate.
//
// One baseline driver drives a random STORY world in headless Chrome (its own Vite on this checkout), then a new random
// world every --world-h hours, until --hours (or --minutes) run out. Story systems run as for a player, with four
// simplifications the owner set (DEC-682): hunger and energy never run down, the tank never runs dry, the wallet never
// runs out, and nothing is bought or fitted. Damage applies; a truck the game calls disabled takes the game's own tow (the
// Recovery card, X → tow to the shop → confirm), and at the shop its condition goes back to how the run started (the
// shop's repair, without the shopping). A driver that gives up on a truck that still runs (stuck three times, lost the
// road) is re-seated 40 m on along its route, and that is counted. A run that ends (a fatal crash) is booted again on the
// same world.
//
// THE DRIVER is the game's own Driving AI (src/auto-drive.js: the autopilot's controls go through the player's input path,
// vehicle.js setAutoDriver) with its autopilot swapped for the baseline: the default driver (DEC-678: no profile = good,
// careful) made --pace times faster (default 1.3: the owner's "20 to 30 percent faster"; 1.25 measured +20 %): cruise × pace, and the corner
// and braking budgets × pace² (a corner's speed and a stop-inside-sight speed go as the root of the budget, so pace² is
// what moves them by pace). Climbs are the engine's and do not scale. It becomes the FEAT-388 "baseline" preset when that
// lands. summary.json's `pace` says which cap held the speed down (power, cruise, corner, sight, braking for one ahead).
//
// RECORDERS (FEAT-390 ticket): 1 perf (frame times, hitches with their attribution from ?hitch=33 placed at their own
// time, streaming, heap), 2 damage by where and cause, 3 undrivable places, 4 unfair surprises, 5 grade exposure,
// 6 driver workload — in test/lib/autoplay-rec.mjs (pure, self-checked) — and 7 the incident art board: a screenshot of
// each event's place (the freecam 30 m behind and 12 m up, a moment after the event), worst first, artboard.html per world.
// Recorder 4 runs in the page (it needs the carved terrain): each bend on the route ahead is assessed once, its invited
// speed against the distance from which its apex can be seen (line of sight over the carved ground; trees and props are
// not in it), spread over frames. The page is sampled at 10 Hz by a timer; nothing runs per frame
// beyond what ?prof / ?hitch already add (?prof's user-timing entries are cleared every poll so the heap stays honest).
// Damage is read from the run log (src/run-log.js, FEAT-242), never re-derived; the whole log is kept per boot.
// Every event gets a place capture (src/capture.js, the 'p' key's file; `node test/replay.mjs <capture>` reads it).
//
// OUTPUT: perf-runs/autoplay-<stamp>/<seed>/ per world: events.jsonl (one event per line: t, ts (s since the world began),
// km (odometer), seed, x/z, km/h, rec, kind, the numbers, capture, shot), perf.jsonl (one line per 5 s poll),
// summary.json, runlog-<boot>.jsonl, captures/, shots/, artboard.html.
// `node tools/autoplay-summary.mjs perf-runs/autoplay-*` merges sessions into per-world and per-10-km rates.
// Perf numbers are valid only from a session running alone: each world's summary says solo or shared (another
// autoplay or bench process seen at its start).
//
//   node test/autoplay.mjs --minutes=10                       a short trial: one random world
//   node test/autoplay.mjs --hours=8                          a night: a new world every 2 h
//   node test/autoplay.mjs --hours=8 --world-h=1 --seed=123   the first world pinned, then random ones
//   node test/autoplay.mjs --lows                              the same hour as the owner sees it, for the 1 % lows (test/lib/lows.mjs): a real window (2560 x 1440,
//                                                              scale 1, vsync on, the game's own frame cap), quality Normal checked, a production build, muted (the sound graph
//                                                              runs whole; on the Mac add --fake-audio), nothing filmed (--film brings the pictures back); lows/ in the package. --cap=0 (the frame rate setting: 0 = display rate, what the
//                                                              owner plays at), then --roam=<a quarter of --minutes> minutes of FREE ROAM on a random seed in the same window, side by side (0 = none);
//                                                              --windowed: a maximised window, not fullscreen, and --audio: sound on (how a person plays; owner 12-24: his own Chrome felt choppy where the fullscreen muted run did not)
//                                                              --f11: in free roam the page asks for fullscreen itself, so it is its own fullscreen element (PERF-63's A/B: run with and without)
//                                                              --roam-only: the free roam alone (--seed= pins its world, printed and kept in lows.json); --trace: Chrome's own trace of the seconds
//                                                              before each free-roam frame over 100 ms, the first 3 (lows/stall-<n>.json.gz, PERF-62): --lows --roam-only --roam=10 --trace
//                                                              --minutes=3 is a pre-flight; the last line is LOWS OK or LOWS STOPPED and why. --headless = no window (a check of the mode, or a machine somebody is using)
//   node test/autoplay.mjs --playtest --minutes=60 --jobs --needs --fake-audio   FEAT-400: a new player's first hour, captured (below)
// Flags: --driver=default|touge|grandma|drunk|lawful|<skill>,<pace> (FEAT-393: wins over --pace; named in each summary.json) --fastjob=<preset>|none [--fastjob-n=2] (the first plain job, courier or fragile, and every N-th after it is driven by that preset; touge by default under --playtest) --pace=K (1.25) --headed --fake-audio --window=W,H (1045,700) --out=DIR --hitch=MS (33) --needs (FEAT-393 stage 2: fuel, food and sleep are real; off until proven) --jobs (stage 3: take and deliver board jobs; wants --needs, else the wallet is granted)
import { mkdirSync, writeFileSync, appendFileSync, existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { loadavg, cpus } from 'node:os'
import { CHROME, launchChrome, connect, sleep, freezeProbe, traceRing } from './lib/cdp.mjs'
import { freePort, git, startVite, autopilotB64, pageCtl, goLive, skipOpening, closeDialogues, until } from './lib/story-boot.mjs'
import { createRecorders, wheelsOnDeck, progressWatch, parWindow, STRETCH_M, PAR_MARGIN_M } from './lib/autoplay-rec.mjs'
import { createNeedsRec } from './lib/autoplay-needs.mjs'
import { createJobsRec } from './lib/autoplay-jobs.mjs'
import { leavePumpBySeat, visibleBlocks, keyOf, decide, inWords, createTimeline, frameWhy, holdDone, tutorialWords, worldTotals, objectiveLeftM, PARK_REACH_M, stallAction, drivingStall, driveFirst, armKeyOpened, stepKeyOpened, forgetSig, disarmStep, preSkipStep, closeStall, frameWaits, keyToPress, cardStopsDrive, cardTurns, flatFrame, choreWords, withBtnSig, tutorialOnlyFill, stallWatch, clock, STALL_M, towAllowed, clickAgain, driveStep, loopGuard, LOOP_MAX, LOOP_ROUNDS, onPad, lineReversed, lineBehind, stillReading, PUMP_REACH_M, keyNamed, noteSeen, seatHolds, sayKey } from './lib/playtest.mjs'
import { buildLows, createLows, LOWS_PRE, LOWS_FLAGS, LIVE_MS, SEAT_MS } from './lib/lows.mjs'
import { PRESETS, DEFAULT_DRIVER, driverOf } from '../src/autopilot.js'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const has = k => process.argv.includes(`--${k}`)
const CAP = +arg('cap', 0), ROAM = +arg('roam', arg('minutes', 60) / 4)   // --lows only
const LOWS = has('lows'), ROAM_ONLY = LOWS && has('roam-only'), TRACES = LOWS && has('trace') ? 3 : 0, FILM = !LOWS || has('film')
const PLAYTEST = has('playtest') || LOWS
const TOTAL_S = arg('minutes') ? +arg('minutes') * 60 : +arg('hours', LOWS ? 1 : 8) * 3600
const WORLD_S = PLAYTEST ? Infinity : +arg('world-h', 2) * 3600   // a playtest is one run, one world
// --driver (FEAT-393) wins over --pace: default (DEC-678's driver, pace slider 0.4) | grandma | drunk | touge | lawful | <skill>,<pace>
// (two sliders in [0, 1], src/autopilot.js driverOf). It is passed to createAutopilot as it is; --pace is the older speed multiplier.
const DRIVER_ARG = arg('driver', null)
const DRIVER = DRIVER_ARG === null ? null : DRIVER_ARG === 'default' ? { ...DEFAULT_DRIVER } : PRESETS[DRIVER_ARG] ? { ...PRESETS[DRIVER_ARG] }
  : /^[\d.]+,[\d.]+$/.test(DRIVER_ARG) ? { skill: +DRIVER_ARG.split(',')[0], pace: +DRIVER_ARG.split(',')[1] } : (console.error(`--driver=${DRIVER_ARG}: default | ${Object.keys(PRESETS).join(' | ')} | <skill>,<pace>`), process.exit(2))
const DRV = DRIVER ? driverOf(DRIVER) : null
// --fastjob=<preset> (run 2 fix 15, lane H5): the first plain job (courier or fragile) and every --fastjob-n-th after it (2 = alternate) are driven by that preset (touge: a full deed and a B card on film); every other job keeps --driver / --pace.
// The preset and not a higher --pace: the standard driver corners at 0.71 of the grip already and touge at 0.78; it gains by using the whole road, the throttle and the brakes.
const FASTJOB = arg('fastjob', PLAYTEST ? 'touge' : null), FAST = FASTJOB && FASTJOB !== 'none' ? (PRESETS[FASTJOB] ? { ...PRESETS[FASTJOB] } : (console.error(`--fastjob=${FASTJOB}: ${Object.keys(PRESETS).join(' | ')}`), process.exit(2))) : null, FASTN = +arg('fastjob-n', 2)   // 12-22 fix 10; --fastjob=none switches it off
/** FEAT-416: playtest frames are 960 px wide whatever the viewport (the readers' image budget); the layout sees the real viewport. */
const FRAME_CLIP = () => { if (!PLAYTEST) return {}; const [w, h] = WINDOW.split(',').map(Number); return { clip: { x: 0, y: 0, width: w, height: h, scale: 960 / w } } }
const PACE = +arg('pace', 1.3), HITCH = +arg('hitch', LOWS ? 80 : 33), WINDOW = arg('window', LOWS ? '2560,1440' : PLAYTEST ? '1440,900' : '1045,700')   // playtest: a 1440 x 900 laptop viewport, frames shrunk to 960 px (FEAT-416: a 960 px viewport at UI 100 % made the HUD look enormous)   // round 2 on one world: 1.25 = +20 % km/h over 1.0; 1.3 for the middle of the owner's 20–30 %
// --playtest (FEAT-400): from the title screen, New game, the whole tutorial through the UI, then free roam with needs and jobs; the
// package (frames, timeline.jsonl, store.md; the run log and summary kept apart in _withheld/) goes to wip/playtest/<stamp>/.
const NEEDS = has('needs') || PLAYTEST, JOBS = has('jobs') || PLAYTEST   // --jobs (FEAT-393 stage 3): the board's deliveries are taken, driven and delivered through the UI; off until proven
const SEAT_PERF_MS = 10000, DISARM_WAIT_MS = 3000, NAP_JUMP_MS = 30000, RUNLOG_EVERY_MS = 90000, POLL_MS = 5000, CAPTURE_GAP_S = 20, CAPTURES_MAX = 300, FROZEN_S = 180
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const OUT = resolve(arg('out', PLAYTEST ? join(ROOT, 'wip', 'playtest', stamp) : join(ROOT, 'perf-runs', `autoplay-${stamp}`)))
const BIN = arg('chrome', CHROME)
if (!existsSync(BIN)) { console.error(`${LOWS ? 'LOWS STOPPED: ' : ''}no Chrome at ${BIN}: pass --chrome=<path to chrome(.exe)>`); process.exit(1) }
const WIN = process.platform === 'win32'

// Vite, restarted if it stops serving (a night is long). Spawned as node + vite's own script: no shell, so cmd, PowerShell
// and zsh start it the same way.
if (LOWS) { console.log('building dist/ …'); await buildLows(ROOT).catch(e => { console.log(`LOWS STOPPED: the build failed: ${e.message.slice(0, 300)}`); process.exit(1) }) }
let vite = await startVite(ROOT, LOWS)
if (!vite) { console.error(`${LOWS ? 'LOWS STOPPED: ' : ''}vite never served this checkout`); process.exit(1) }
const viteUp = async () => {
  if (await fetch(`http://localhost:${vite.port}/`).then(r => r.ok, () => false)) return true
  try { vite.proc.kill() } catch {}
  vite = await startVite(ROOT, LOWS) ?? vite
  return !!vite.proc && vite.proc.exitCode === null
}
let chromeCleanup = null, lowsNow = null, lowsWhy = null   // lowsWhy: why a --lows run stopped early
const shutdown = () => { try { lowsNow?.write() } catch {} try { chromeCleanup?.() } catch {} try { vite.proc.kill() } catch {} }
// An unattended night must not die of one stray rejection (a CDP reply after its socket closed, say): log it and go on.
process.on('unhandledRejection', e => console.log(`   (unhandled rejection, ignored: ${String(e?.message ?? e).slice(0, 200)})`))
process.on('exit', shutdown)
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { if (LOWS) console.log(`LOWS STOPPED: ${sig} from outside${lowsNow ? ` (what it had is in ${join(OUT, 'lows')})` : ', before anything was recorded'}`); shutdown(); process.exit(1) })
const build = { commit: git(ROOT, 'rev-parse', '--short', 'HEAD'), branch: git(ROOT, 'rev-parse', '--abbrev-ref', 'HEAD'), dirty: git(ROOT, 'status', '--porcelain', '--', 'src', 'data') !== '' }

// Another autoplay or bench on this machine makes the perf numbers shared, not solo (the event data stays good).
// This process and its ancestors (a wrapper shell's command line names this script too) do not count. On Windows the
// process list comes from PowerShell (node.exe only, so a wrapper shell never counts); null when it cannot be read.
// §4.7: the harness's "solo" read false on all five worlds of the first night: `caffeinate -i node test/autoplay.mjs` is a CHILD of
// this process and its command line matches, and only ancestors were excluded. Now this process's whole tree (ancestors and
// descendants) is its own, and a harness is a process whose command STARTS with node (a wrapper never counts).
// machine() is read each poll: { harness: other autoplay/bench processes, chrome: other Chrome browsers, node: other node
// processes, load: 1-min load average per core }. On Windows only the harness count (PowerShell, node.exe) and no load.
const HARNESS = /^(\S*[\\/])?node(\.exe)?\s.*\b(autoplay|playtest-bench)\.mjs/, NODE = /^(\S*[\\/])?node(\.exe)?\s/, CHROMEB = /chrom/i
const machine = () => {
  try {
    const load = WIN ? null : +(loadavg()[0] / cpus().length).toFixed(2)
    if (WIN) return { harness: othersWin(), chrome: null, node: null, load }
    const rows = execFileSync('ps', ['-Ao', 'pid=,ppid=,command=']).toString().trim().split('\n').map(l => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(Boolean).map(r => ({ pid: +r[1], ppid: +r[2], cmd: r[3] }))
    const own = new Set(); for (let p = process.pid; p > 1 && !own.has(p);) { own.add(p); p = rows.find(r => r.pid === p)?.ppid ?? 0 }
    for (let grew = true; grew;) { grew = false; for (const r of rows) if (!own.has(r.pid) && own.has(r.ppid)) { own.add(r.pid); grew = true } }
    const other = rows.filter(r => !own.has(r.pid))
    return { harness: other.filter(r => HARNESS.test(r.cmd)).length, chrome: other.filter(r => !/--type=/.test(r.cmd) && !NODE.test(r.cmd) && CHROMEB.test(r.cmd.slice(0, 120))).length, node: other.filter(r => NODE.test(r.cmd)).length, load }
  } catch { return { harness: null, chrome: null, node: null, load: null } }
}
const othersWin = () => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
  // no double quotes in the command: Windows' argument quoting and PowerShell's parsing disagree about them
  "Get-CimInstance Win32_Process | Where-Object Name -eq 'node.exe' | ForEach-Object { [string]$_.ProcessId + ' ' + $_.CommandLine }"]).toString()
  .split(/\r?\n/).filter(l => /(autoplay|playtest-bench)\.mjs/.test(l) && +l.trim().split(' ')[0] !== process.pid).length

// ── the page side ──────────────────────────────────────────────────────────────────────────────────────────────────────
// window.__ap: the driver swap, the needs held full, the trouble handler (tow / reseat), the 10 Hz sampler, the run-log
// tap, the place capture, and drain() — everything the harness reads, emptied each poll.
const PAGE = (seed) => String.raw`(async () => {
  ${wheelsOnDeck.toString()}
  const STALL_M = ${STALL_M}, towAllowed = ${towAllowed.toString()}
  const imp = p => window.__mods?.[p] ? Promise.resolve(window.__mods[p]) : import(p)   // --lows drives the bundled build: its modules, not a second copy
  const { RANGER_PARAMS: P } = await imp('/data/ranger.js')
  const { createAutopilot, deckOf, makeRoute } = await import('data:text/javascript;base64,${autopilotB64()}')
  const { buildPlaceCapture } = await imp('/src/capture.js')
  const { parseWorldSeed } = await imp('/src/seed.js')
  const { DAY_PARAMS } = await imp('/src/day-params.js')
  const { exitFreecam, getCameraMode } = await imp('/src/camera.js')
  const { THROW_PARAMS } = await imp('/src/throw.js')
  const { SKY_CYCLE, nightWeight } = await imp('/src/sky.js')
  const SEED = ${seed}, PACE = ${PACE}, DRIVER = ${JSON.stringify(DRIVER)}, NEEDS = ${NEEDS}, JOBS = ${JOBS}, PT = ${PLAYTEST}, FAST = ${JSON.stringify(FAST)}, FASTN = ${FASTN}
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const vs = window.__vs, D = window.__damage, AD = window.__autoDrive, RL = window.__runLog
  const road = () => window.__roadSys()
  // Run 5a fix 1: __teleport(x, z, heading, drop = 0.5) drops the truck 0.5 m onto its springs; with cargo aboard that is a landing (milk lost 47 of 49
  // points, glass 37 of 37). Every seat the harness makes is at ride height (drop 0): the seat fits the truck to the ground plane at static equilibrium, zero velocity.
  if (!window.__tpD) { window.__tpD = window.__teleport; window.__teleport = (x, z, h, d = 0, ...r) => window.__tpD(x, z, h, d, ...r) }
  const A = window.__ap = { q: [], logs: [], out: [], sur: [], hk: [], mode: 'seat', ended: false, tows: 0, reseats: 0, k: 0, lastAp: null, limp: false, droveM: 0, towM: null }   // droveM: metres driven by the AI (the odometer the loop breaker and the tow rule read)
  // FEAT-400 (--playtest): what a chore had to know that the screen did not show (test/lib/playtest.mjs); off otherwise
  // Run 2 fixes 11-13: a frame taken on purpose. The card is held preMs (its lines draw in), then the screen reader is asked for a frame (S.want) and given postMs to take it. (No backticks here: this is inside the page template.)
  let wantN = 0
  // Lane H6 fix 2: ...and nothing goes on until that picture is WRITTEN (the harness sets __pt.got; a fixed 1.3 s was shorter than one of its polls with a place capture in it: a result card was clicked away and the road was framed).
  // One at a time (frameQ): a second want would hide the first.
  let frameQ = Promise.resolve()
  const frame1 = async (what, preMs) => { await wait(preMs); for (let t = 0; t < 13000 && (Date.now() - (window.__ptSeatAt ?? 0) < 2500 || !window.__pt.ground()); t += 100) await wait(100)
    const w = window.__pt.want = what + ' #' + (++wantN); if (!await until(() => window.__pt.got === w, 20000)) A.tl.push('no picture was taken in 20 s of: ' + what) }
  const frame = (what, preMs = 0) => PT ? frameQ = frameQ.then(() => frame1(what, preMs)).catch(() => {}) : Promise.resolve()
  const hk = (what, why) => { if (PT) A.hk.push({ t: Date.now(), what, why }) }

  // The baseline driver: the Driving AI's route and input path, its autopilot rebuilt with the default profile's budgets ×
  // PACE. 24 m/s, 0.42 and 0.38 are createAutopilot's own defaults (src/autopilot.js); the profile (good, careful) scales them.
  AD.skill = undefined; AD.disposition = undefined
  const HL = await import('/test/lib/autoplay-halt.mjs')   // run 5c fixes 1, 2: the stop and the route's heading (pure, self-checked)
  const start0 = AD._start, off0 = AD._off
  AD._start = function () {
    start0.call(this)
    if (!this._ap) return
    const r = road()
    // FEAT-393 stage 3: a taken job is driven along the game's own route for it (the mission's polyline, the one its map line draws),
    // as a one-edge route that ends at the drop; the truck is seated on it facing along it, so the nearest point and the way are not in doubt.
    // Run 5c fix 2: the way is the ROUTE's direction at the nearest point, never the truck's (after a spin the truck's nose built the line backward for 4.6 min).
    if (A.jobPoly) { const rf = HL.routeFacing(A.jobPoly, vs.position.x, vs.position.z); this._route = (window.__lowsWrap ?? (f => f))(makeRoute)([{ points: A.jobPoly }], () => 0.5, { x: vs.position.x, z: vs.position.z, dir: rf.dir }, { onDeck: deckOf(r, P.roadHalfWidth ?? 5) }) }   // BUG-352: its junctions crossed on the pad's arc (5 to 25 ms each, the harness's own)
    const inBore = (x, z) => { const nr = r.queryNearest(x, z, 15); return !!nr && !!r.tunnelSpanAt?.(nr.runKey ?? '', nr.arcS ?? 0, -20) }
    this._ap = createAutopilot({ car: P, route: this._route, inBore, surfaceAt: (x, z) => r.surfaceAt(x, z), flat: () => !A.limp && this._h.flat(), ...((A.limp ? { ...(A.job?.pass && JB.RAM_DRIVER), vMax: NP.NEED.limpMs, kLat: 0.25, kBrake: 0.25 } : A.job?.pass ? JB.RAM_DRIVER : A.fast && FAST) || DRIVER || { vMax: 24 * PACE, kLat: 0.42 * PACE * PACE, kBrake: 0.38 * PACE * PACE }), seed: (SEED ^ (++A.k * 0x9e3779b1)) >>> 0 })
    this._ap.locate(vs.position)
    // Run 5c fix 1: A.slow = the foot brake with the hands still steering (throttle 0, brake full, handbrake off); chore / halt set it, then switch the AI off.
    // Limping, stopped on a climb: the driver's throttle stands at what it thinks the rear tires take (0.42 on a 21 % climb with a flat: it stood there 3 min and never called it stuck).
    // A player presses harder: up to the floor over 2 s, and after 10 s of that it is stuck (a reseat).
    let push = 0
    const step0 = this._ap.step; this._ap.step = (v, dt) => { const c = step0(v, dt)
      push = A.limp && !A.slow && c.throttle > 0.2 && Math.hypot(v.velocity.x, v.velocity.z) < 2 ? push + dt : Math.max(0, push - dt)
      if (push > 0 && c.throttle > 0) c.throttle = c.throttleDemand = Math.max(c.throttle, Math.min(1, push / 2))
      if (push > 10 && !c.trouble) c.trouble = 'stuck limping'
      if (A.slow) { c.throttle = 0; c.brake = 1; c.hand = false } else if (A.job?.pass && Math.hypot(v.velocity.x, v.velocity.z) > A.ramV) { c.throttle = 0; c.brake = 0.3 } return c }
  }
  AD._off = function (why) { A.lastAp = this._ap; A.lastRoute = this._route; off0.call(this, why) }   // keep the driver that gave up (its resume() is the reseat pose) and its route

  // DEC-682: hunger and energy held full; and (no shopping) the tank and the wallet never run out.
  const E0 = DAY_PARAMS.fullEnergyH
  const needs = () => {
    if (NEEDS) return   // FEAT-393 stage 2: nothing held full, nothing granted: the chores below answer them
    const d = window.__day(); d._energyH = E0; d._fedUntilH = d.clockH() + 4
    if (vs.fuel) { vs.fuel.gal = P.fuelTankGal; vs.fuel.dry = false }
    if (window.__econ && !JOBS && window.__econ.money < 1e5) window.__econ.money = 1e5
  }
  // The truck as the run started it: what a tow to the shop gives back (the bench's restore, BUG-240's lesson).
  const cond0 = { ...D.condition }, kit0 = Object.fromEntries(['flat', 'toeOffsetDeg', 'camberOffsetDeg'].map(f => [f, D[f] && [...D[f]]]))
  const restore = () => {
    for (const k in cond0) D.set(k, cond0[k])
    for (const f of ['flat', 'toeOffsetDeg', 'camberOffsetDeg']) if (D[f] && kit0[f]) kit0[f].forEach((x, i) => { D[f][i] = x })
    D.publish()
  }
  const key = (k, code) => { for (const t of ['keydown', 'keyup']) document.dispatchEvent(new KeyboardEvent(t, { key: k, code, bubbles: true, cancelable: true })) }
  // A key HELD for a frame: the game reads Space (the brake) as a level sampled once per physics step, so key()'s keydown+keyup in
  // one task never registers (FEAT-393: park()'s Space was a dud; only the teleport's latch ever parked). Z / Tab are events: key() is enough.
  const tap = async (k, code, ms = 120) => { document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code, bubbles: true, cancelable: true })); await wait(ms); document.dispatchEvent(new KeyboardEvent('keyup', { key: k, code, bubbles: true, cancelable: true })) }
  const shown = id => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== 'none' }
  // What is up, for a failed chore's event (the next run reads why a key did nothing): menus, cards, the tent, the job state, speed, brake.
  const ui = () => ({ menus: window.__openMenus?.() ?? [], cards: ['camp-row', 'camp-panel', 'mission-panel', 'svc-screen', 'inv-screen', 'dmg-screen', 'recovery-card', 'dialogue-panel', 'tut-card', 'pause-menu'].filter(shown),
    tentOn: !!document.getElementById('camp-icon')?.classList.contains('on'), mission: window.__mission?.().state ?? null, v: +Math.hypot(vs.velocity.x, vs.velocity.z).toFixed(2), parked: !!vs.parked })
  const until = async (f, ms) => { for (let t = 0; t < ms; t += 100) { if (f()) return true; await wait(100) } return false }
  // Dialogues close with Enter; a screen the game opened on its own (the shop on a tow's arrival, a pump) with Escape.
  const tidy = () => {
    if (shown('dialogue-panel') && !window.__tutorial().live) key('Enter', 'Enter')   // DEC-835: a live card (Larry's last call) turns by itself
    const open = (window.__openMenus?.() ?? []).filter(m => !(A.mode === 'tow' && m === 'recovery'))
    if (open.length || document.getElementById('pause-menu')?.style.display === 'flex') key('Escape', 'Escape')
  }

  // A flat, as a player answers it (--needs; without it a tow restores the truck). It is noticed once: the driver stops, the spare goes on if one is aboard (V, "Fit
  // the spare", the corner, the button), else the plug kit (its use in the bag), else with a job aboard the Recovery card's tire service when wallet and deadline allow. Else the truck limps on it (A.limp: the AI told to drive on, NEED.limpMs) until needPlan has the money and no job: the shop's patch.
  const CN = ['FL', 'FR', 'RL', 'RR'], corners = () => CN.map((c, i) => NP.flatFix(D.flat[i], D.get('tire' + c), D.collapsed(i)))
  const fixHere = async () => {
    const dq = s => document.querySelector('#dmg-screen ' + s), i = D.flat.indexOf(true)
    const spare = inv.list().some(r => r.id === 'spareTire' && !r.flat && (r.wheelCond ?? 1) > 0), kit = inv.list().findIndex(r => r.id === 'tirePlugKit')
    if (i < 0 || !(spare || kit >= 0) || !await until(() => vs.parked && spd() < 0.3, 6000)) return null
    if (spare) { key('v', 'KeyV'); await wait(800); dq('[data-act=spare]')?.click() }
    else {
      const use = () => document.querySelector('#inv-screen button[data-act="use"]:not([disabled])')
      key('Tab', 'Tab'); await wait(800)
      await NP.pressUntil(() => document.querySelector('#inv-screen .inv-slot.full[data-slot="' + kit + '"]')?.click(), use, { tries: 3, gapMs: 300 }, wait)
      use()?.click()
    }
    await wait(800)
    dq('.ds-pick [data-track="tire' + CN[i] + '"]:not([disabled])')?.click(); await wait(300)
    await frame('the flat corner picked', 300)
    dq('[data-act=pick-do]')?.click(); await wait(800)
    return D.flat[i] ? null : spare ? 'fitted the spare' : 'plugged it with the kit'
  }
  // On the open auto shop screen: what each corner needs (NP.flatFix) into the cart, then checkout. → null, or why not.
  const fixFlats = async () => {
    svQ('[data-act=shop]')?.click(); await wait(300)
    const m0 = econ.money, todo = corners()
    for (const [i, c] of CN.entries()) for (const what of todo[i]) {
      if (what === 'patch') {
        svQ('[data-tab=maint]')?.click(); await wait(300)
        for (const [d, id] of ['twbs', 'tw', c, 'tire'].entries()) { svQ('[data-act=node][data-id="' + id + '"][data-d="' + d + '"]:not(.on)')?.click(); await wait(300) }
        await wait(NP.NEED.shelfMs)
        svQ('[data-act=patch][data-track="tire' + c + '"]')?.click(); await wait(300)
      } else {
        svQ('[data-tab=shop]')?.click(); await wait(300)
        for (const r of NP.wearRows(shelf(), what + c, econ.money)) if (await cartRow(r.slot, what + c)) break
      }
    }
    await frame('the tire work in the cart', 300)
    svQ('[data-act=checkout]:not([disabled])')?.click(); await wait(800)
    if (svQ('[data-act=discard]')) { svQ('[data-act=discard]').click(); await wait(300) }
    key('Escape', 'Escape'); await wait(500)
    A.did = 'mended the flat (' + todo.flat().join(', ') + ') for $' + (m0 - econ.money).toFixed(2)
    return corners().flat().length ? 'the shop did not mend the flat (' + corners().flat().join(', ') + ', wallet $' + econ.money.toFixed(2) + ')' : null
  }

  // The game's tow: parked, the Recovery card (X), the shop (else the pump), confirm, and the seat lands there.
  const tow = async (acts = ['towShop', 'towFuel']) => {   // acts: the card's choices, the first enabled one is taken ('tireService' = the same call, the truck stays)
    const isTow = acts[0] !== 'tireService'
    if (isTow && !towAllowed(A.towM, A.droveM)) return 'towed already, no drive since'
    if (!await until(() => document.getElementById('recovery-row')?.style.display === 'flex', 5000)) return 'no recovery row'
    vs.parked = true
    key('x', 'KeyX')
    if (!await until(() => shown('recovery-card'), 3000)) return 'no card'
    const card = document.getElementById('recovery-card'), pick = a => card.querySelector('[data-act="' + a + '"]:not([disabled])')
    await frame('the Recovery card, before the choice', 300)   // run 5g fix 3: all four readers wrote "no bill": the card is framed before the choice and before the confirm
    const b = acts.map(pick).find(Boolean)
    if (!b) { key('x', 'KeyX'); return isTow ? 'no tow offered' : 'no tire service in reach of the wallet' }
    if (!isTow && !NP.serviceFits({ ...needState(), waitH: NP.cardHours(b.nextElementSibling?.textContent) })) { key('x', 'KeyX'); return 'the tire service would miss the deadline' }
    const p0 = { x: vs.position.x, z: vs.position.z }, h0 = window.__day().clockH()
    b.click()
    if (!await until(() => pick('towGo'), 2000)) return 'no confirm'
    await frame('the tow confirm, with its price', 300)
    pick('towGo').click(); if (isTow) A.towM = A.droveM
    if (!await until(() => Math.hypot(vs.position.x - p0.x, vs.position.z - p0.z) > 30 || window.__day().clockH() > h0 + 0.5, 15000)) return 'never moved'   // the clock: a 19 m tow is a tow (12-22: paid, and read as failed)
    await wait(2500)
    return null
  }
  const nearestRoad = async () => {   // no road within the Driving AI's 40 m: onto the nearest one
    const nr = road().queryNearest(vs.position.x, vs.position.z, 600)
    if (!nr?.point) return false
    const t = nr.tangent ?? { x: 0, z: -1 }
    await window.__teleport(nr.point.x, nr.point.z, Math.atan2(-t.x, -t.z))
    await wait(2500)
    return true
  }
  // Back to driving: menus closed, the Driving AI on (from the nearest road if it has none within its 40 m).
  const resume = async () => {
    A.mode = 'seat'
    for (let i = 0; i < 20 && (window.__openMenus?.() ?? []).length; i++) { tidy(); await wait(300) }
    // Run 5c fix 2: a job's route runs start to drop; a truck facing against it (more than 90 deg) is seated on it nose along, drop 0.
    if (A.jobPoly) { const rf = HL.routeFacing(A.jobPoly, vs.position.x, vs.position.z, heading()); if (rf.wrong) { await window.__teleport(rf.x, rf.z, rf.h); await wait(1500) } }
    A.limp = NEEDS && D.flat.some(Boolean)
    AD.setOn(true)
    if (!AD.on && await nearestRoad()) AD.setOn(true)
    A.mode = 'drive'
  }
  let reseatTimes = [], offT = null
  const handle = async (why) => {
    const t = Date.now(), p = { x: Math.round(vs.position.x), z: Math.round(vs.position.z) }, v = Math.hypot(vs.velocity.x, vs.velocity.z)
    await wait(600)
    if (NEEDS && /flat/.test(why)) {
      A.mode = 'chore'
      const here = await fixHere(), no = here || !A.job ? null : await tow(['tireService'])
      const action = here ?? (A.job && !no ? 'called the tire service' : 'limping on the flat (no spare, no kit' + (no ? '; ' + no : '') + ')')
      A.tl.push('a flat tire: ' + action); A.out.push({ t, ...p, v, why, action, droveM: A.droveM })
      if (vs.parked) await tap(' ', 'Space')
      return resume()
    }
    // Disabled: the game's own verdict (the stranded hint: stuck and able to pay), or a trouble only a tow cures.
    reseatTimes = reseatTimes.filter(x => t - x < 300000)
    const disabled = document.getElementById('stranded-hint')?.style.opacity === '1' || /roof|side|seized|flat|start|fuel/.test(why) || reseatTimes.length >= 3
    let action = 'reseat', fail = null
    if (disabled) { A.mode = 'tow'; fail = await tow(); if (!fail) { action = 'tow'; A.tows++; if (!PT) restore(); A.towed = !!A.job; A.jobPoly = null; if (NEEDS && corners().flat().length && await until(() => document.getElementById('svc-screen').checkVisibility(), 5000)) { const w = await fixFlats(); A.tl.push('at the shop after the tow: ' + (w ?? A.did)) } await nearestRoad() } }   // A6: the tow seats the truck in the shop's lot, which has a building in it; the nearest road is the driveway's mouth
    if (action !== 'tow') {
      A.mode = 'reseat'
      // §4.4: at a dead end resume(40) clamps at the route's end and seats the truck back at it (three reseats = a tow). Grow the
      // route; if it cannot grow 50 m past the driver's place, turn it round first so the 40 m lands back down the road.
      const live = AD.on && AD._ap   // run 3 fix 6: the live driver's place (the 6 s off-deck rule fires with the AI on), not the pose of the last time it gave up
      const ap = live ? AD._ap : A.lastAp, rt = live ? AD._route : A.lastRoute
      if (ap && rt) {
        const end = () => rt.path[rt.path.length - 1].s - (rt.path[ap.idx]?.s ?? 0)
        for (let i = 0; i < 20 && end() < 70 && rt.extend(); i++) { /* grow */ }
        if (end() < 70) rt.turnAround()
      }
      const pose = ap?.resume(60)   // 60 m: past the spot the truck left the road (40 landed before the same hairpin twelve times)
      if (pose) { await window.__teleport(pose.x, pose.z, pose.heading); await wait(2500) }
      A.reseats++; reseatTimes.push(t)
    }
    A.out.push({ t, ...p, v, why, action: fail ? action + ' (tow failed: ' + fail + ')' : action, droveM: A.droveM })
    await resume()
  }

  // FEAT-393 stage 2 (--needs): fuel, food and sleep are real. The Driving AI has no destination to drive to, so a chore is
  // TRAVEL-FREE (a finding: the km are not driven, like the tow): the truck is seated at the right place (the tow's own seat),
  // and everything after is the player's: the brake (Space), F held at the pump, the shop's rows and checkout, the inventory's
  // use button, the camp card (Z, cp-truck, cp-sleep, the slider, cp-sleep-go). A UI that will not answer is a chore failure.
  const NP = NEEDS ? await import('/test/lib/autoplay-needs.mjs') : null
  const ITEMS = NEEDS || JOBS ? (await imp('/data/items.js')).ITEMS : null
  const inv = window.__inv, econ = window.__econ
  A.nUp = 0; A.nd = []; A.ch = []; A.tl = []; A.wearTried = {}
  const wornNow = () => NP.wornParts(Object.fromEntries(Object.keys(NP.NEED.wearAt).map(id => [id, D.get(id)])), A.wearTried, Date.now())
  let choreAfter = 0, nBlocked = 0
  const fails = {}   // run 3 fix 8: kind → { n: failures in a row, until: wall ms }; a chore failed NEED.benchAfter times in a row sits out NEED.benchedMs
  const benched = () => Object.keys(fails).filter(k => fails[k].n >= NP.NEED.benchAfter && Date.now() < fails[k].until)
  const foods = () => inv.list().map((r, i) => ({ id: r.id, i, sat: ITEMS[r.id]?.satiety ?? 0, n: r.n ?? 1, spoil: r.spoilH ?? null })).filter(f => ITEMS[f.id]?.use === 'eat' && inv.usable(f.id)).sort(NP.eatOrder)   // run 5c fix 6: what spoils soonest first
  const needState = () => { const d = window.__day(); return { fuelFrac: vs.fuel.gal / P.fuelTankGal, fedLeftH: d.fedLeftH(), energyH: d.energyH(), money: econ.money, hasFood: foods().length > 0, job: !!A.job, dropM: A.jobPoly?.length ? Math.hypot(A.jobPoly.at(-1).x - vs.position.x, A.jobPoly.at(-1).z - vs.position.z) : null, dueH: A.job?.dueH ?? null, clockH: d.clockH(), oil: window.__damage?.get('oil'), benched: benched(), serviced: !!A.serviced, wear: wornNow(), look: PT && !A.modsSeen, flat$: NP.flatCost(corners()), deadTire: corners().flat().some(w => w !== 'patch'), upgrade: PT && A.nUp < NP.NEED.upgrades && Date.now() > (A.upgradeAfter ?? 0), jobs: !!JOBS, sleepFirst: !!A.sleepFirst } }   // FEAT-400: a job in hand holds the meal and the sleep back (needPlan)
  const nearest = list => list.reduce((b, q) => !b || Math.hypot(q.x - vs.position.x, q.z - vs.position.z) < Math.hypot(b.x - vs.position.x, b.z - vs.position.z) ? q : b, null)
  const deeds = () => (econ?.halfPoints ?? 0) / 2   // the HUD's own "good deeds · n / 6"
  // Dialogue read as a person reads it (cu turns a card every 0.1 s): each one stands 4 s, until none has come for 2 s.
  const readCards = async () => { for (let q = 0; q < 20; q++) { if (!shown('dialogue-panel')) { await wait(100); continue } await wait(4000); if (shown('dialogue-panel') && !window.__tutorial().live) key('Enter', 'Enter'); q = 0 } }
  const cu = async (f, ms) => { for (let t = 0; t < ms; t += 100) { if (f()) return true; if (shown('dialogue-panel') && !window.__tutorial().live) key('Enter', 'Enter'); await wait(100) } return false }
  const heading = () => { const q = vs.quaternion; return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)) }
  const seatAt = async q => { hk('where the nearest ' + q.type + ' is, and the drive there', 'the Driving AI has no destination, so the truck is seated at it (travel-free); a player reads the map and drives'); const s = window.__towSeat(q); A.tl.push('cut: the drive to the ' + q.type + ' was not filmed; the truck was seated at it'); await window.__teleport(s.x, s.z, s.heading); await wait(1500); await cu(() => !/spawn point/i.test(document.body.innerText), 4000) }   // run 5g fix 7: the cut is written on the timeline, and the frame waits for the "spawn point set" toast to go
  // Run 5c fix 1 (run 5a's halt held the handbrake at road speed with nobody steering: a 36 m bank, a spin): stop as a driver does, on the foot brake with the
  // Driving AI still steering (A.slow), the handbrake only under HL.HAND_MAX m/s. slowAI is that first half; halt = it, then the handbrake until the truck stands.
  const spd = () => Math.hypot(vs.velocity.x, vs.velocity.y, vs.velocity.z)
  const sKey = t => document.dispatchEvent(new KeyboardEvent(t, { key: 's', code: 'KeyS', bubbles: true, cancelable: true }))
  const footBrake = on => { const ai = on && AD.on && AD._ap; A.slow = !!ai; if (!ai) sKey(on ? 'keydown' : 'keyup') }   // never left set: a stale A.slow would brake the next drive
  const handKey = on => document.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { key: ' ', code: 'Space', bubbles: true, cancelable: true }))
  const rollingBack = () => { const h = heading(); return vs.velocity.x * -Math.sin(h) + vs.velocity.z * -Math.cos(h) < -0.5 }   // run 5g fix 1: the brake key reverses a truck rolling back
  const slowAI = () => HL.slowStop({ sp: spd, brake: footBrake, until, back: rollingBack, hand: handKey })
  const halt = () => HL.halt({ sp: spd, brake: footBrake, until, wait, back: rollingBack, hand: handKey })
  const heldFrame = async (what, ms) => { handKey(true); try { await frame(what, ms) } finally { handKey(false) } }   // run 5g fix 2: the handbrake holds the truck under a result card (it rolled back to 11 km/h)
  const stopAI = async () => { await slowAI(); AD.setOn(false); await wait(300) }   // the Driving AI off only once the truck is slow
  // Space until the UI that parking opens is up (a teleport seats the brake latched: one press lets go, the next parks).
  const park = async ok => { for (let i = 0; i < 3 && !ok(); i++) { if (vs.parked && i) { await tap(' ', 'Space'); await wait(500) } if (!vs.parked) await tap(' ', 'Space'); if (await cu(ok, 3000)) break } return ok() }
  const pumpOpen = () => (window.__openMenus?.() ?? []).includes('pump')
  const chFuel = async () => {
    const c = nearest(window.__poi().list().filter(q => q.pumpZones?.length && !q.hidden))
    if (!c) return 'no pump in the region'
    await seatAt(c)
    if (!await park(pumpOpen)) return 'parking opened no pump'
    const g0 = vs.fuel.gal, f = t => document.dispatchEvent(new KeyboardEvent(t, { key: 'f', code: 'KeyF', bubbles: true, cancelable: true }))
    f('keydown')
    let last = g0, still = 0
    for (let i = 0; i < 600 && still < 12 && vs.fuel.gal < P.fuelTankGal - 0.02; i++) { await cu(() => false, 250); still = vs.fuel.gal > last + 1e-4 ? 0 : still + 1; last = vs.fuel.gal }
    f('keyup'); await wait(300)
    await tap(' ', 'Space')   // the brake off pays
    await cu(() => !pumpOpen(), 3000)
    return vs.fuel.gal > g0 + 0.5 ? null : 'F pumped nothing (' + (vs.fuel.gal - g0).toFixed(2) + ' gal)'
  }
  const eatBag = async () => {   // the inventory (Tab), a slot, its use button, until the hold is up or the bag has nothing that fits under the cap
    const d = window.__day(), cap = DAY_PARAMS.satietyCapH
    let ate = 0
    // The inventory refuses while a pump / shop / offer card owns the brake (damageScreen.blocked, a 10 Hz poll: right after a shop closes it is
    // still set) and moving costs nothing (FEAT-350: it opens at speed). So: close what the harness opened, press Tab again until it is up.
    const invOpen = () => document.getElementById('inv-screen').classList.contains('open')
    if (!await NP.pressUntil(() => { if (!invOpen()) { tidy(); key('Tab', 'Tab') } }, invOpen, { tries: 6, gapMs: 700 }, wait)) return 'Tab opened no inventory'
    for (let k = 0; k < 6; k++) {
      const f = foods().find(x => d.fedLeftH() + x.sat <= cap) ?? (ate ? null : foods().at(-1))   // the smallest one when none fits and nothing was eaten
      if (!f || d.fedLeftH() > cap - 2) break
      // FEAT-400 fix 9: a slot click is a TOGGLE (inventory-screen.js: sel === i ? null : i), and a new item can land in the slot the last
      // meal left selected, so one click may DEselect it: no use button ("no use button for salad", 32:29). Click until the button is up.
      const useBtn = () => document.querySelector('#inv-screen button[data-act="use"]:not([disabled])')
      await NP.pressUntil(() => document.querySelector('#inv-screen .inv-slot.full[data-slot="' + f.i + '"]')?.click(), useBtn, { tries: 3, gapMs: 300 }, wait)
      const b = useBtn()
      if (!b) { key('Tab', 'Tab'); return 'no use button for ' + f.id }
      const h0 = d.fedLeftH(); b.click(); await wait(300)
      if (d.fedLeftH() <= h0) { key('Tab', 'Tab'); return 'eating ' + f.id + ' did not feed' }
      ate++
      if (d.fedLeftH() >= NP.NEED.fedLeftH) break   // run 3 fix 11, lane H5: one item, then the need is read again (two loaves went down under "You are nearly full")
    }
    if (document.getElementById('inv-screen').classList.contains('open')) key('Tab', 'Tab')
    await cu(() => !document.getElementById('inv-screen').classList.contains('open'), 2000)
    return ate ? null : 'nothing eaten'
  }
  const buyFood = async () => { const want = NP.NEED.stockH - NP.foodAboardH(foods())   // the hours of food to add (run 2 fix 6: one stop, between jobs)   // the general store: park, the cheapest-per-satiety edible rows, stow, checkout
    const c = nearest(window.__poi().list().filter(q => q.type === 'generalStore' && !q.hidden))
    if (!c) return 'no general store in the region'
    await seatAt(c)
    const open = () => document.getElementById('svc-screen').checkVisibility()
    if (!await park(open)) return 'parking opened no shop'
    document.querySelector('#svc-screen [data-act=shop]')?.click(); await wait(300)   // FEAT-394: a shop with offers up opens on the Shop / Jobs chooser
    document.querySelector('#svc-screen [data-tab=shop]')?.click(); await wait(300)
    const eats = Object.values(ITEMS).filter(it => it.use === 'eat' && it.satiety >= 3)
    const rows = () => [...document.querySelectorAll('#svc-screen [data-act=node][data-slot]')].map(r => { const it = eats.find(e => r.textContent.includes(e.name)); const price = +(r.querySelector('.sv-each')?.textContent.replace(/[^0-9.]/g, '') || 0); return it && price > 0 ? { r, it, price } : null }).filter(Boolean)
    let sat = 0, spent = 0, openSlot = null   // run 5d fix 1: the row stays open after a stow; clicking it again shut it (one loaf a stop, 14 in the hour)
    for (let k = 0; k < 12 && sat < want; k++) {
      // a day's stock never spends more than half the wallet
      const b = NP.pickFoodRow(rows(), (econ.money > 8 ? 0.5 : 1) * econ.money - spent, NP.NEED.minFreshH)   // run 3 fix 1: pure and self-checked (test/lib/autoplay-needs.mjs)
      if (!b) break
      if (NP.rowNeedsOpen(openSlot, b.r.dataset.slot)) { b.r.click(); await wait(NP.NEED.shelfMs) }   // the row open on the shelf a moment, then the buy
      const st = document.querySelector('#svc-screen .sv-kids [data-act=stow]')
      if (!st) break
      openSlot = b.r.dataset.slot; st.click(); await wait(200); sat += b.it.satiety; spent += b.price
    }
    if (!sat) { key('Escape', 'Escape'); return 'no affordable food row' }
    document.querySelector('#svc-screen [data-act=checkout]')?.click(); await wait(500)
    key('Escape', 'Escape'); await cu(() => !open(), 2000)
    return foods().length ? null : 'checkout left no food in the bag'
  }
  const chEat = async () => {
    if (!foods().length) { if (A.job) return 'no food in the bag and a job in hand (the shop waits for the next gap between jobs)'; const w = await buyFood(); if (w) return w }   // run 2 fixes 5, 6: no shop trip with a job in hand
    else { await halt(); if (!await park(() => vs.parked)) return 'could not park to eat' }
    return await eatBag()
  }
  const shelf = () => [...document.querySelectorAll('#svc-screen [data-act=node][data-slot]')].map(r => ({ slot: r.dataset.slot, id: r.dataset.item, text: r.textContent, price: +(r.querySelector('.sv-each')?.textContent.replace(/[^0-9.]/g, '') || 1e9) }))
  const svQ = sel => document.querySelector('#svc-screen ' + sel)
  // One shelf row onto the cart with a fit button (corner: this socket's). Look first, open only if no button shows (a click on an open row shuts it), skip a disabled one. By slot number,
  // read afresh each time: the screen redraws its rows on every click. false = the cart did not take it.
  const cartRow = async (slot, corner) => {
    const find = () => svQ('[data-act=buy]:not([disabled])[data-slot="' + slot + '"]' + (corner ? '[data-socket="' + corner + '"]' : ''))
    let b = find(); if (!b) { svQ('[data-act=node][data-slot="' + slot + '"]')?.click(); await wait(NP.NEED.shelfMs); b = find() }
    if (!b) return false
    b.click(); await wait(300)
    const old = svQ('.sv-warn + [data-act=sellOff]'); if (old) { old.click(); await wait(300) }   // FEAT-431: a full inventory: the part coming off is sold at the counter
    if (svQ('[data-act=checkout]:not([disabled])')) return true
    const x = [...document.querySelectorAll('#svc-screen [data-act=unqueue]')].at(-1); x?.click(); await wait(300); return false   // over the wallet: off the cart again, or the next row is added on top of it
  }
  // 12-22 fix 9, lane H6 fix 5: two upgrades a run (the parts are the game's shop, and no run ever bought one): the dearest sport part the wallet takes with NEED.upgradeKeep$ left. On the open shop, paid by its checkout.
  const buyUpgrade = async () => {
    const { PARTS } = await imp('/data/parts.js')
    A.upgradeAfter = Date.now() + NP.NEED.upgradeAgainMs
    svQ('[data-tab=shop]')?.click(); await wait(300)
    for (const r of NP.upgradeRows(shelf(), PARTS, econ.money)) {
      if (!await cartRow(r.slot, null)) continue
      await frame('the upgrade in the cart', 300)
      const m0 = econ.money; svQ('[data-act=checkout]:not([disabled])')?.click(); await wait(800)
      if (econ.money < m0) { A.nUp++; A.upgradeAfter = 0; return 'bought an upgrade, ' + PARTS[r.id].name + ', for $' + (m0 - econ.money).toFixed(2) }
    }
    return null
  }
  // Lane H6 fix 6: the flat spare (its lesson leaves it flat) is patched at the first shop visit the wallet covers, on the open auto shop: Shop, My items, the spare, patch, checkout. -> words, or null (no flat spare).
  const mendSpare = async () => {
    const flatSpare = () => inv.list().find(r => r.id === 'spareTire' && r.flat), r = flatSpare(); if (!r) return null
    svQ('[data-tab=shop]')?.click(); await wait(300)
    const find = () => svQ('[data-act=patchOwned][data-index="' + r.index + '"]:not([disabled])')
    if (!find()) { svQ('[data-act=node][data-id="i' + r.index + '"]')?.click(); await wait(NP.NEED.shelfMs) }
    if (!find()) return 'the flat spare has no patch button here'
    find().click(); await wait(300); await frame('the patch for the spare in the cart', 300)
    const m0 = econ.money; svQ('[data-act=checkout]:not([disabled])')?.click(); await wait(800)
    if (!flatSpare()) return 'patched the flat spare for $' + (m0 - econ.money).toFixed(2)
    svQ('[data-act=discard]')?.click(); await wait(300); return 'the spare stays flat (wallet $' + econ.money.toFixed(2) + ')'
  }
  const chService = async () => {   // FEAT-400 fix 7: the auto shop's Service & parts: the power mods looked at once, an oil change when it is due, one upgrade when the wallet has it
    A.serviced = true
    const c = nearest(window.__poi().list().filter(q => q.type === 'autoShop' && !q.hidden))
    if (!c) return 'no auto shop in the region'
    // run 12-20T23-16-57 fix 5: no hiddenKnowledge for the oil: the visit comes at the game's own "the oil is dirty" (NP.NEED.serviceOil)
    await seatAt(c)
    const open = () => document.getElementById('svc-screen').checkVisibility(), q = svQ, did = []
    if (!await park(open)) return 'parking opened no shop'
    q('[data-act=shop]')?.click(); await wait(300)   // the chooser's "Service & parts"
    let why = null
    if (!A.modsSeen) {   // run 2 fix 20: the Power mods row opened once, on film
      A.modsSeen = true; did.push('looked at the power mods')
      q('[data-tab=maint]')?.click(); await wait(300)
      for (const d of [0, 1]) { q('[data-act=node][data-id=engine][data-d="' + d + '"]:not(.on)')?.click(); await wait(300) }
      q('[data-act=node][data-id=mods]:not(.on)')?.click(); await wait(300)
      q('[data-act=node][data-d="2"]:not(.on)')?.click(); await wait(500)   // run 4 fix 16, run 5a fix 10: one row INSIDE the Power mods node (depth 2; depth 1 is the Air filter, no price on film)
      await frame('the power mods', 700)
    }
    if (D.get('oil') < NP.NEED.serviceOil) {
      const o0 = D.get('oil')
      q('[data-tab=maint]')?.click(); await wait(300)
      for (const d of [0, 1]) { q('[data-act=node][data-id=engine][data-d="' + d + '"]:not(.on)')?.click(); await wait(300) }
      const oil = q('[data-act=oil]:not([disabled])')
      if (!oil) why = 'no oil change button (the engine row did not open)'
      else {
        await wait(NP.NEED.shelfMs)   // on the shelf a moment, so a frame holds the page
        oil.click(); await wait(500)
        await wait(NP.NEED.shelfMs)   // and the cart
        q('[data-act=checkout]')?.click(); await wait(800)
        if (D.get('oil') > 0.95) did.push('changed the oil (it was at ' + Math.round(100 * o0) + ' %)'); else why = 'the oil change did not take'
      }
    }
    { const w = await mendSpare(); if (w) did.push(w) }
    if (PT && A.nUp < NP.NEED.upgrades && econ.money >= NP.NEED.upgrade$) did.push(await buyUpgrade() ?? 'no upgrade on the shelf in reach of the wallet')
    if (q('[data-act=discard]')) { q('[data-act=discard]').click(); await wait(300) }   // a cart that would not pay is put back: with work in it Esc only asks
    key('Escape', 'Escape'); await cu(() => !open(), 2000)
    A.did = did.join('; ') || null
    return why
  }
  // Run 5a fix 8: Z (the camp hunt) is a toggle armed for the card; every exit of the chore disarms it, a failure included ("no camping here" followed a failed sleep).
  // Run 5b fix 4: a wear toast (filter, oil, worn tire) is answered at the auto shop between jobs: the oil by its change button, a filter or tire by the
  // shelf row's buy-and-fit. Every worn part is stamped tried first (wearCoolMs), so a part the shop cannot mend is never a loop.
  const chWear = async () => {
    const ids = wornNow()
    for (const id of ids) A.wearTried[id] = Date.now() + NP.NEED.wearCoolMs
    A.tl.push('wear visit: ' + ids.map(id => id + ' at ' + Math.round(100 * D.get(id)) + ' % (alert at ' + Math.round(100 * NP.NEED.wearAt[id]) + ' %)').join(', '))   // run 5i fix 6: which part and why
    hk('that a worn part is mended at the auto shop', 'the harness read ' + ids.join(', ') + ' under its alert level; a player reads the toast ("dirty filter", "worn tire") and chooses the shop')
    const c = nearest(window.__poi().list().filter(q => q.type === 'autoShop' && !q.hidden))
    if (!c) return 'no auto shop in the region'
    await seatAt(c)
    const open = () => document.getElementById('svc-screen').checkVisibility(), q = sel => document.querySelector('#svc-screen ' + sel)
    if (!await park(open)) return 'parking opened no shop'
    q('[data-act=shop]')?.click(); await wait(300)
    let spent = 0
    if (ids.includes('oil')) {
      q('[data-tab=maint]')?.click(); await wait(300)
      for (const d of [0, 1]) { q('[data-act=node][data-id=engine][data-d="' + d + '"]:not(.on)')?.click(); await wait(300) }
      q('[data-act=oil]:not([disabled])')?.click(); await wait(NP.NEED.shelfMs)
    }
    const parts = ids.filter(id => id !== 'oil')
    if (parts.length) {
      q('[data-tab=shop]')?.click(); await wait(300)
      for (const id of parts) {
        // run 5d fix 2, run 5g fix 5: every row for the part, cheapest first, until the cart takes one that fits THIS corner (a spare has no such button)
        for (const r of NP.wearRows(shelf(), id, econ.money - spent)) if (await cartRow(r.slot, id === 'airFilter' ? null : id)) { spent += r.price; break }
      }
    }
    const co = q('[data-act=checkout]:not([disabled])')
    if (!co) { key('Escape', 'Escape'); await cu(() => !open(), 2000); return 'nothing affordable in the cart for ' + ids.join(', ') }
    co.click(); await wait(800)
    const left = NP.wornParts(Object.fromEntries(Object.keys(NP.NEED.wearAt).map(id => [id, D.get(id)])), {}, 0)
    const sp = await mendSpare(), up = PT && A.nUp < NP.NEED.upgrades && econ.money >= NP.NEED.upgrade$ ? await buyUpgrade() : null   // lane H5: in the shop anyway
    if (q('[data-act=discard]')) { q('[data-act=discard]').click(); await wait(300) }
    key('Escape', 'Escape'); await cu(() => !open(), 2000)
    A.did = 'mended ' + (ids.filter(id => !left.includes(id)).join(', ') || 'nothing') + ' (worn: ' + ids.join(', ') + ')' + (sp ? '; ' + sp : '') + (up ? '; ' + up : '')
    return NP.mended(ids, left) ? null : 'the shop mended none of ' + ids.join(', ')   // run 5d fix 2: by the part, not the count
  }
  const chFlat = async () => {
    const c = nearest(window.__poi().list().filter(q => q.type === 'autoShop' && !q.hidden))
    if (!c) return 'no auto shop in the region'
    await seatAt(c)
    return await park(() => document.getElementById('svc-screen').checkVisibility()) ? fixFlats() : 'parking opened no shop'
  }
  const chServiceOrWear = () => NP.flatDue(needState()) ? chFlat() : wornNow().length ? chWear() : chService()
  const chSleep = async () => { try { return await chSleepIn() } finally { if (document.getElementById('camp-icon')?.classList.contains('on') && !shown('camp-panel')) key('z', 'KeyZ') } }
  // --lows: the search below runs 20 samples a timer turn, 100 to 150 ms on the PC, while the truck rolls. Its time is booked to the frame, so that frame is the harness's and
  // not the player's (BUG-344: nearly every slow frame of the PC's free play was this search).
  const booked = (o, k) => ({ [k]: (window.__lowsWrap ?? (f => f))(o[k].bind(o)) })
  const chSleepIn = async () => {   // the truck's own card, 9 m off the ribbon (the cab needs the truck's center off it): Z, the brake, sleep in the truck
    const nr = road().queryNearest(vs.position.x, vs.position.z, 600)
    if (!nr?.point) return 'no road to pull off'
    await closeCards()   // run 5i fix 1: a shop screen left open hid the tent icon (no tent at 48:43)
    const pois = window.__map2d()._getPois().filter(q => q.park && !q.hidden)
    // FEAT-400 fix 6: a flat camp within 600 m of the road (run 5b fix 5: 250 m never found one in three nights) is the better bed (the card: "campsites provide more rest than your truck"), the
    // truck's shoulder is the fallback. The site is graded as the camp's own prompt grades it (camp.js evaluate), as the tutorial's hunt does.
    let site = null
    { const C = booked(window.__campSys(), 'evaluate'), R = booked(road(), 'queryNearest'), p = vs.position
      let ns = 0, best = -1, found = 0   // run 5g fix 10: the best vibe of the first 6 flat sites, not the first one (camps at 24, 8 and 31 %)
      for (let r = 0; r <= 600 && found < 6; r += 12) for (let a = 0; a < 6.28 && found < 6; a += r ? 12 / r : 7) {
        if (++ns % 20 === 0) await wait(16)   // run 5d fix 5: ~8000 samples in one go froze a frame 3.65 s; every 20 a timer turn lets the page draw
        const q = R.queryNearest(p.x + r * Math.cos(a), p.z + r * Math.sin(a), 30); if (!q?.point) continue
        const g = C.evaluate(q.point.x, q.point.z)
        if (g.inZone && g.withinTether && g.flat && g.pad && NP.clearOfPois(q.point, pois, NP.NEED.poiReachM)) {   // run 5i fix 1: never inside a POI's reach (the camp row hides there)
           found++; if (g.vibe > best) { best = g.vibe; site = q } }
      } }
    const sp = site ?? nr
    hk(site ? 'where a flat campsite is' : 'a spot to sleep', site ? 'the vibe bar grades only the spot the truck is on; the harness searched 600 m of road for a flat site (the camp card)' : 'the truck is seated 9 m off the nearest road; no camp near, the camp hunt is not driven')
    const t = sp.tangent ?? { x: 0, z: -1 }, l = Math.hypot(t.x, t.z) || 1, off = site ? 0 : 9
    await window.__teleport(sp.point.x + t.z / l * off, sp.point.z - t.x / l * off, Math.atan2(-t.x, -t.z)); await wait(1500)
    // Z is a TOGGLE and only answers while the tent shows (#camp-row, the 10 Hz poll; hidden under a job card, at a POI). So wait for the
    // tent, arm the hunt only if it is not already on, and if the card did not open take a real pull (brake off, brake on: the rising edge).
    const panel = () => shown('camp-panel'), e0 = window.__day().energyH(), tent = () => document.getElementById('camp-row')?.style.display === 'flex', on = () => document.getElementById('camp-icon')?.classList.contains('on')
    if (!await cu(tent, 4000)) return 'the camp key was not offered here (the tent icon stayed hidden)'
    if (!on()) key('z', 'KeyZ')
    if (!await park(panel)) { if (on() && !panel()) key('z', 'KeyZ'); return 'parking opened no camp card' }
    await frame('the camp card', 2000)   // run 2 fix 12: the card is framed before "make camp" is clicked, not in the fade
    const make = document.getElementById('cp-make')
    if (site && make && make.checkVisibility()) { make.click(); await wait(500); await frame('the camp made', 1500) }   // run 5g fix 10: the made camp is on film   // the camp itself: the card turns to its home face (sleep, break camp)
    else if (document.getElementById('cp-title').textContent === 'camp') { document.getElementById('cp-truck')?.click(); await wait(300) }
    if (!document.getElementById('cp-sleep') || document.getElementById('cp-sleep').style.display === 'none') return 'no sleep button (the card reads: ' + document.getElementById('cp-title').textContent + ')'
    // Run 5a fix 7: a click while the midnight day card is up does nothing ("sleep did not restore energy", the camp broken): wait for its fade, and for the camp fade, then click.
    const clear = () => !document.getElementById('midnight-card')?.classList.contains('on') && !document.getElementById('camp-fade')?.classList.contains('on')
    await cu(clear, 8000)
    document.getElementById('cp-sleep').click(); await wait(300)
    const sl = document.getElementById('cp-hours'); sl.value = String(Math.min(+sl.max || 8, A.job && (needState().dropM ?? 1e9) < NP.NEED.bedM ? 1 : (!A.job && NP.napHours(A.napPar ?? (JOBS ? NP.NEED.typicalParS : null), e0, window.__day().clockH(), site ? 2 : 1)) || NP.sleepHours(window.__day().clockH(), NP.NEED, e0, site ? 2 : 1))); sl.dispatchEvent(new Event('input')); await wait(300)   // run 5c fix 5: the drop is near: the least sleep that gets there
    const go = document.getElementById('cp-sleep-go')
    if (!go || go.disabled) return 'the sleep button is disabled'
    go.click()
    if (!await cu(() => window.__day().energyH() > e0 + 1, 20000)) {   // once more, after the cards' fades (run 5a fix 7); a second miss is the game's
      await cu(clear, 8000); if (!panel()) return 'sleep did not restore energy (the card closed)'
      go.click(); if (!await cu(() => window.__day().energyH() > e0 + 1, 20000)) return 'sleep did not restore energy'
    }
    await cu(() => !document.getElementById('camp-fade').classList.contains('on'), 10000)
    if (panel()) document.getElementById('cp-break')?.click()
    await wait(500)
    return null
  }
  const resultGo = async () => { const a = document.getElementById('mp-accept'); let c = NP?.dinnerChoice(a.textContent, window.__day().fedLeftH()) ?? 'accept'; if (PT && c === 'decline' && !A.dinner1) { c = 'accept'; A.dinner1 = true }   // run 5g fix 12: the first dinner is taken, so a reader learns what dinner is
    document.getElementById(c === 'decline' ? 'mp-decline' : 'mp-accept').click(); if (!/^continue/i.test(a.textContent)) await frame((c === 'decline' ? 'declined: ' : 'taken: ') + a.textContent.slice(0, 40), 300) }   // run 4 fix 15; run 5b fix 6 (5a fix 11): a choice other than 'continue' is framed AFTER the click, so the readers see what was taken
  // Lane H6 fix 3: a meal with a job's clock running costs no stop: the food's quick key (1 to 4) while the Driving AI drives on (eating is allowed rolling, FEAT-350), the bag only when it has none.
  const eatRolling = async () => {
    const t = Date.now(), d = window.__day(), h0 = d.fedLeftH(), rows = inv.list(), keyed = foods().filter(x => rows[x.i].key), f = keyed.find(x => h0 + x.sat <= DAY_PARAMS.satietyCapH) ?? keyed[0], k = f && rows[f.i].key
    A.mode = 'chore'; let why = null, did = null
    if (k) { hk('that a number key eats what is in the bag', 'the bag shows the number on the slot; no line on the drive names it'); key(String(k), 'Digit' + k); await wait(400) }
    if (d.fedLeftH() > h0) did = 'pressed ' + k + ' (' + ITEMS[f.id].name + ') and drove on'
    else { why = await eatBag(); did = 'opened the bag with Tab while driving, ate, shut it, no stop' }
    if (A.mode === 'chore') A.mode = 'drive'
    A.ch.push({ t, kind: 'eat', ok: !why, did, why: why ?? undefined, ms: Date.now() - t, ui: why ? ui() : undefined })
    choreAfter = Date.now() + (why ? 120000 : 20000)
    frame('ate on the move')
  }
  const chore = async kind => {
    if (kind === 'eat' && A.job && foods().length) return eatRolling()
    const t = Date.now(); A.mode = 'chore'; await stopAI()
    if (window.__mission?.().state === 'done' && vis('mp-accept')) { await heldFrame('the result card', 2000); await resultGo(); await wait(600) }   // run 2 fix 17: a shop opens no further than the result card's continue
    // FEAT-400: the harness reads the meal clock and the energy as numbers; a player has only what the HUD says
    const said = document.body.innerText
    if (kind === 'eat' && !/hungry|starving|peckish/i.test(said)) hk('that a meal was due', 'the harness read the meal clock (under 2 h left); the screen named no hunger')
    if (kind === 'sleep' && !/sleepy|tired|exhausted/i.test(said)) hk('that sleep was due', 'the harness read the energy (' + window.__day().energyH().toFixed(1) + ' h left); the screen named no tiredness')
    let why = null; A.did = null
    const pose = A.job && kind !== 'eat' ? { x: vs.position.x, z: vs.position.z, h: heading() } : null   // a chore is travel-free: a job in hand resumes from where it stood
    try { why = await { fuel: chFuel, eat: chEat, sleep: chSleep, service: chServiceOrWear }[kind]() } catch (e) { why = 'threw: ' + e.message }
    if (kind === 'sleep') A.sleepFirst = false, A.napPar = null
    A.ch.push({ t, kind, ok: !why, did: A.did ?? undefined, why: why ?? undefined, ms: Date.now() - t, ui: why ? ui() : undefined })
    const fl = fails[kind] ??= { n: 0, until: 0 }; fl.n = why ? fl.n + 1 : 0; fl.until = Date.now() + NP.NEED.benchedMs
    choreAfter = Date.now() + (why ? 120000 : 20000)   // a failed chore waits two minutes before it is tried again
    if (kind === 'service') await nearestRoad()   // run 5a fix 14: out of the garage: the truck is seated on the road, not driven out through the lot (it hit a prop at 3.8 mph)
    if (vs.parked) await tap(' ', 'Space')
    if (pose) { await window.__teleport(pose.x, pose.z, pose.h); await wait(1500) }
    await resume()
  }
  // The needs at 0.1 Hz (10 s of wall) for the recorder, and the plan at 1 Hz while driving.
  // Run 2 fix 19: the map opened once at the start of free roam (the tutorial card says "Press M for the map") and framed.
  const mapOnce = n => {
    if (!PT || A.mapDone || A.mode !== 'drive' || !AD.on || A.job || n % 10 !== 5) return
    A.mapDone = true
    ;(async () => { A.mode = 'chore'; key('m', 'KeyM'); await wait(800); await frame('the map', 1500); await resume() })()
  }
  // Run 5d fix 4: Z (the camp hunt) left armed by the tutorial's skip is switched off by the icon's own state at any free-roam poll where the tent row shows
  // (Z is ignored while the row is hidden, so it is retried, never waited for in one window). Only while driving: a chore that arms it owns it.
  const strayHunt = n => {
    if (!PT || A.mode !== 'drive' || n % 10 !== 1) return   // run 5j: not gated on the map (mapOnce needs the AI on with no job: a parked truck waiting for a board never opened it, and the hunt stayed armed)
    if (NP && NP.strayHunt({ row: document.getElementById('camp-row')?.style.display === 'flex', on: !!document.getElementById('camp-icon')?.classList.contains('on'), panel: shown('camp-panel') })) key('z', 'KeyZ')
  }
  const needsTick = (n) => {
    mapOnce(n); strayHunt(n)
    if (n % 100 === 0) { const d = window.__day(), s = needState(); A.nd.push({ t: Date.now(), money: +econ.money.toFixed(2), gal: +vs.fuel.gal.toFixed(2), tank: P.fuelTankGal, fedLeftH: +s.fedLeftH.toFixed(2), energyH: +s.energyH.toFixed(2), clockH: +d.clockH().toFixed(2) }) }
    if (!NEEDS || n % 10 !== 3 || A.mode !== 'drive' || !AD.on || A.ended || Date.now() < choreAfter) return
    const s = needState(), k = NP.needPlan(s)
    if (k) chore(k)
    else if (NP.needBlocked(s)) A.blocked.push(NP.needBlocked(s))
  }
  A.blocked = []

  // FEAT-393 stage 3 (--jobs): the board's deliveries, through the UI a player uses. Like a chore, the way TO the giver is travel-free
  // (a finding: the Driving AI has no destination, so the truck is seated at the giver's pad as a tow would, then the brake opens the
  // card: the shop's Shop / Jobs chooser (FEAT-394) → Jobs, or the offers directly). Everything after is driven for real: the offer is
  // read card by card (mp-next), the pick accepted (mp-accept), the truck driven along the mission's own polyline until the game's arrival
  // test settles it, the result card continued (mp-accept, 'continue'). Plain deliveries only (src/../test/lib/autoplay-jobs.mjs JOB).
  const { PROP_MODELS } = await imp('/data/prop-models.js')
  const JB = JOBS ? await import('/test/lib/autoplay-jobs.mjs') : null
  A.jb = []; A.job = null; A.jobPoly = null
  let jobAfter = 0
  const vis = id => !!document.getElementById(id)?.checkVisibility()
  const MS = () => window.__mission()
  const ruleSkipped = new Set()   // run 5j item 12: offer ids the rule read and does not take (a fetch, a long haul): a giver whose offers are all these is not seated at again
  const isRoadside = q => q.type === 'strandedMotorist' || !!PROP_MODELS[q.modelKey]?.rv   // a stranded driver, a motorhome
  const givers = () => { const b = window.__cargo().board, now = window.__day().clockH()
    const live = q => b.offers(q.id, now).filter(o => !ruleSkipped.has(o.id)).map(o => b.spec(o)).filter(Boolean).map(sp => ({ family: sp.family, kind: JB.jobKind({ ...sp, fetch: sp.shape === 'fetch' }) }))
    return window.__map2d()._getPois().filter(q => q.jobs && q.park && !q.hidden && !q.drop && q.type !== 'expeditionCamp' && live(q).some(f => JB.JOB.families.includes(f.family))).map(q => ({ q, want: live(q).some(f => JB.wantKind(f.kind, tookFam)) })) }
  const card = () => { const m = MS(), mi = m.mission, sp = m.offer && window.__cargo().board.spec(m.offer), t = document.getElementById('mp-body').textContent
    const pay = /Pays\s*\$([\d,.]+)\s*[–-]\s*\$([\d,.]+)/.exec(t), num = x => +x.replace(/,/g, '')
    return { id: m.offer?.id, family: sp?.family, passenger: !!sp?.passenger, ts: sp?.thresholdScale ?? 1, noDeed: sp?.deeds === 'none', fetch: !!mi?.fetch, km: (mi?.distance ?? 0) / 1000, parS: mi?.par ?? null, payBase: pay ? num(pay[1]) : null, payMax: pay ? num(pay[2]) : null } }
  const closeCards = async () => { for (let i = 0; i < 4 && (vis('mp-accept') || vis('svc-screen')); i++) { key('Escape', 'Escape'); await wait(400) } }
  const modSeen = new Set(), framedOffers = new Set(), tookFam = new Set(), seenGivers = new Set(), visitedGivers = new Set(), skipGiver = new Map(), said = new Set()
  // The way of a running job, dense: the priced route itself (a pickup's or a multi-drop's current leg), each segment's centreline every 4 m, heights off the deck; the map line only if it has none.
  const deckTop = p => ({ x: p.x, y: road().sampleRoadTopY(p.x, p.z) ?? 0, z: p.z })
  const denseOf = segs => segs.flatMap(g => { const n = Math.max(1, Math.ceil(Math.abs(g.s1 - g.s0) / 4)); return Array.from({ length: n + 1 }, (_, j) => deckTop(g.centerline.pointAt(g.s0 + (g.s1 - g.s0) * j / n))) })
  const routeOf = m => { const mi = m.guideRoute?.() ?? m.mission, dense = denseOf(mi.segments ?? []); return dense.length >= 2 ? dense : (m.markers()?.poly ?? mi.poly ?? []).map(deckTop) }
  const napFirst = () => { if (A.napPar == null) return false; A.sleepFirst = true; A.missN = 0; skipGiver.clear(); return true }   // lane H5: the boards are read, and what is there needs more energy: sleep (a nap when it is early: chSleep)
  // FEAT-400: giver id → skipped until (wall ms); one finding per giver
  const takeJob = async () => {   // → { why, took, dark? }
    { const di = Math.floor((window.__day().clockH() - 5) / 24); if (A.skipDay !== di) { A.skipDay = di; skipGiver.clear() } }   // run 5d fix 3: a new daylight day forgets the givers skipped before it
    const gv = givers(), gs = gv.map(g => g.q), dTo = g => Math.hypot(g.x - vs.position.x, g.z - vs.position.z)
    const road1 = PT && !A.roadDone ? JB.roadsideStop(gs.map(g => ({ id: g.id, d: dTo(g), roadside: isRoadside(g) })), passed, A.nDone ?? 0) : null   // lane H6 fix 9: one stop a run at a roadside thing
    const pg = JB.pickGiver(gv.map(({ q: g, want }) => ({ id: g.id, want, first: g.id === road1, d: dTo(g) })), skipGiver, Date.now(), visitedGivers), q = pg && gs.find(g => g.id === pg.id)
    if (!q) { napFirst(); A.jb.push({ k: 'read', found: false }); return { why: null } }
    visitedGivers.add(q.id)   // 12-22 fix 8
    await seatAt({ ...q, pumpZones: null })   // the storefront's bay: on a gas station's pump lane the brake opens the pump, never the offers (lane H6 run 1: two minutes lost there)
    if (PT && !A.roadDone && isRoadside(q)) { A.roadDone = true; A.tl.push('stopped at the roadside: ' + (q.type === 'strandedMotorist' ? 'a stranded driver' : 'a motorhome') + (passed.has(q.id) ? ', passed on an earlier drive' : '')); await frame('stopped at the roadside', 500) }
    if (!await park(() => vis('svc-screen') || vis('mp-accept'))) return { why: 'parking at ' + q.type + ' opened no card', more: (skipGiver.set(q.id, Date.now() + JB.JOB.skipGiverS * 1000), true) }   // the next giver at once, not two minutes parked here
    if (vis('svc-screen')) { document.querySelector('#svc-screen [data-act=jobs]')?.click(); await cu(() => vis('mp-accept'), 3000) }
    const m = MS()
    if (!vis('mp-accept') || m.state !== 'offer') { await closeCards(); return { why: 'no offers card at ' + q.type } }
    const cands = [], n = m.offers.length
    for (let i = 0; i < n && m.state === 'offer'; i++) {
      const cd = card(); cands.push(cd); if (!JB.ruleOk(cd, JB.JOB, tookFam)) ruleSkipped.add(cd.id)
      if (PT && cd.id != null && !framedOffers.has(cd.id)) {   // run 5g fix 9: every offer card is framed once (the demolition and payroll offers went unseen), and one modifier's "+" is opened on film (what a hover does: .nav-rest)
        framedOffers.add(cd.id); await frame('an offer: ' + (cd.family ?? '?') + ' ' + cd.km.toFixed(1) + ' km', 500)
        // run 5j item 8: the opened text must show: a style rule opens every NEW modifier's detail (a class on the node did not survive the card's redraw: a ring and no text), once per trait
        const mods = [...document.querySelectorAll('#mp-body .jc-mod .jc-x[data-expand]')].filter(x => !modSeen.has(x.textContent))
        if (mods.length) {
          mods.forEach(x => modSeen.add(x.textContent))
          const st = document.createElement('style'); st.textContent = '#mp-body .jc-mod .jc-detail { display: inline-block !important }'; document.head.append(st)
          try { await frame('a modifier opened: ' + mods.map(x => x.querySelector('.jc-mod-name')?.textContent).join(', '), 400) } finally { st.remove() }
        }
      }
      document.getElementById('mp-next').click(); await wait(250)
    }
    // Run 5a fix 6: a job whose par outruns the energy or the light left is not taken; short of energy, sleep first (the next poll), never skip the giver for it.
    const dd = window.__day(), foodH = NP ? dd.fedLeftH() + NP.foodAboardH(foods()) : 0, miss = c => NP ? NP.jobMiss(c.parS, dd.energyH(), dd.clockH(), NP.NEED, foodH) : null, fits = c => !miss(c)   // run 5c fix 3: nor a job longer than the food aboard
    const pick = JB.pickJob(JB.forLastDeed(cands.filter(fits), deeds()), JB.JOB, tookFam)
    if (!pick && NP) { const w = JB.pickJob(cands, JB.JOB, tookFam); if (w && NP.jobMissIsEnergy(w.parS, dd.energyH()) && dd.energyH() < NP.NEED.fullEnergyH - 1) {
      // lane H5: another giver may have a shorter one: two more are read before the sleep
      A.napPar = Math.min(A.napPar ?? Infinity, w.parS); skipGiver.set(q.id, Date.now() + 300000)
      const more = (A.missN = (A.missN ?? 0) + 1) < 3 && gs.some(g => !((skipGiver.get(g.id) ?? 0) > Date.now()))
      if (!more) napFirst()
      A.jb.push({ k: 'read', found: true, takeable: false, sleepFirst: !more }); A.tl.push('left the ' + q.type + ' board: a job is there but its par outruns the energy (' + dd.energyH().toFixed(1) + ' h); ' + (more ? 'another board is read for a shorter one' : 'sleep first')); await closeCards(); return { why: null, more } } }
    A.jb.push({ k: 'read', found: cands.length > 0, takeable: !!pick })
    if (pick && JB.holdForDeed(pick, q.id, gs.filter(g => g.id !== q.id && !((skipGiver.get(g.id) ?? 0) > Date.now())).map(g => g.id), seenGivers, tookFam, JB.lastDeed(deeds()))) {   // run 2 fix 10: a deed across givers
      skipGiver.set(q.id, Date.now() + 300000); A.tl.push('left the ' + q.type + ' board: a deed here is held for another giver' + (JB.jobKind(pick) === 'demolition' ? ' (one demolition job is done: the next board is read first)' : '')); await closeCards(); return { why: null, more: true }
    }
    if (pick) { seenGivers.clear(); tookFam.add(JB.jobKind(pick)); A.sleepFirst = false; A.napPar = null; A.missN = 0 }
    if (!pick && NP && NP.untilDawnH(dd.clockH()) > 0) { A.tl.push('left the ' + q.type + ' board: nothing takeable and it is dark for ' + NP.untilDawnH(dd.clockH()).toFixed(1) + ' h; the truck waits'); await closeCards(); return { why: null, dark: NP.untilDawnH(dd.clockH()) } }   // run 5d fix 3: dark: no skip, no roaming; the truck waits parked for daylight (startJob)
    const left = c => JB.jobKind(c) + ' ' + c.km.toFixed(1) + ' km: ' + (JB.ruleMiss(c, JB.JOB, tookFam) ?? { energy: 'longer than the energy left', light: 'it would end in the dark', food: 'longer than the food aboard' }[miss(c)] ?? 'no reason found')   // lane H5: the real reason, per offer
    if (!pick) {   // nothing takeable here: this giver is left alone for a while and the next one is read (not this card every 120 s)
      skipGiver.set(q.id, Date.now() + JB.JOB.skipGiverS * 1000)
      A.tl.push('left the ' + q.type + ' board: ' + (cands.length ? 'none of its ' + cands.length + ' offers is takeable (' + cands.map(left).join(', ') + ')' : 'no offers'))   // run 5i fix 3
      if (cands.length && !said.has(q.id)) { said.add(q.id); hk('a job here the harness can take', cands.map(left).join(', ') + '; the giver is skipped') }
      const more = givers().some(g => !((skipGiver.get(g.q.id) ?? 0) > Date.now())); if (!more) napFirst()
      await closeCards(); return { why: null, more }
    }
    for (let i = 0; i <= m.offers.length && m.offer?.id !== pick.id; i++) { document.getElementById('mp-next').click(); await wait(250) }
    const acc = document.getElementById('mp-accept')
    await frame('the picked offer', 700)   // run 2 fix 13: the card of the job taken, just before the accept
    if (m.offer?.id !== pick.id || acc.disabled) { await closeCards(); return { why: 'the pick would not take (' + (acc.disabled ? 'accept disabled' : 'card lost') + ')' } }
    const money0 = econ.money
    acc.click()
    if (!await cu(() => m.isOnJob(), 3000)) { await closeCards(); return { why: 'accept did not start the job' } }
    // FEAT-388 (f388j): the map line (src/mission.js samplePoly) is x, z every 25 m with no height. Driven as it was, every climb
    // read flat to the driver (the climb rule never lifted the pace's 0.64 cap: first gear at the converter's stall, 13 km/h up
    // 24 %) and a 19.5 m hairpin was a polygon whose chords cut off the inside of the deck. So: the priced route itself, each
    // segment's centreline every 4 m, heights off the deck (the surface the truck drives); the map line only if it has none.
    const mi = m.mission, poly = routeOf(m)
    if (poly.length < 2) return { why: 'the job has no route line', took: pick }
    { const fp = JB.fastPick(pick, A.nTaken ?? 0, FASTN, deeds()); A.nTaken = fp.n; A.fast = !!FAST && fp.fast }   // run 2 fix 15: this job is driven by the --fastjob preset
    A.job = { poi: q.type, family: pick.family, site: pick.family === 'demolition', pass: 0, base: poly, id: pick.id, dueH: mi.dueH ?? null, t0: Date.now(), km: pick.km, parS: pick.parS, money0 }
    A.jb.push({ k: 'take', fast: A.fast, t: Date.now(), id: pick.id, family: pick.family, poi: q.type, km: +pick.km.toFixed(2), parS: Math.round(pick.parS ?? 0), payBase: pick.payBase, payMax: pick.payMax,
      thresholds: mi.terms?.thresholds ?? null, tier: mi.terms?.payTier ?? null, dueH: mi.dueH ?? null, clockH: +window.__day().clockH().toFixed(2), money0 })
    // Seated on the route's start facing along it, brake off; the Driving AI then drives the polyline (the _start override above).
    A.jobPoly = poly
    { const sp = JB.seatOn(poly); await window.__teleport(sp.x, sp.z, sp.h); await wait(1500) }   // run 4 fix 11: on the route 10 m in, nose along it (the first point left the pavement at 8 km/h)
    return { why: null, took: pick }
  }
  // Lane H5: one look at the expedition camp a run, after the first job (Katie names it, the map shows it, no reader ever saw it). Lane H6 fix 1: and once more with the 6 deeds, when it lets the
  // player in: whatever is said there is read out, the card is framed, its run's preparation card too (the run itself is not driven).
  const campVisit = async () => {
    const c = window.__poi().list().find(q => q.type === 'expeditionCamp' && q.park && !q.hidden)
    if (!c) return
    const let_in = deeds() >= 6
    await seatAt(c); await park(() => shown('camp-panel') || shown('dialogue-panel')); await readCards(); await frame('the expedition camp' + (let_in ? ', with 6 deeds' : ''), 1500)
    if (let_in && vis('cp-boss') && !document.getElementById('cp-boss').disabled) { document.getElementById('cp-boss').click(); await wait(800); await frame('the camp run: getting ready', 1500); document.getElementById('cp-prep-back')?.click(); await wait(500) }
    A.tl.push('looked in at the expedition camp with ' + deeds() + ' good deeds')
    if (shown('camp-panel')) document.getElementById('cp-break')?.click()
    for (let i = 0; i < 10 && (window.__openMenus?.() ?? []).length; i++) { tidy(); await wait(300) }
    await closeCards()
  }
  // Lane H5: the end of a pickup's way out (or a multi-drop's stop): into its marked spot, the brake, and the next leg's way.
  const legStop = async () => {
    const m = MS(), id = m.pickupPoiId(), q = window.__poi().list().find(p => p.id === id)
    A.mode = 'chore'; await stopAI()
    if (!q?.park) return endJob('no marked spot at the pickup')
    A.tl.push('pulled into the marked spot at the ' + q.type + ' (the pickup); the Driving AI cannot steer into a parking box')
    const s = window.__towSeat({ ...q, pumpZones: null }); await window.__teleport(s.x, s.z, s.heading); await wait(1500)
    await frame('at the pickup', 300)
    if (!await park(() => m.pickupPoiId() !== id)) return endJob('parking at the pickup did not take')
    await frame('picked up', 500)
    A.jobPoly = routeOf(m)
    const sp = JB.seatOn(A.jobPoly); await window.__teleport(sp.x, sp.z, sp.h); await wait(1500)
    if (vs.parked) await tap(' ', 'Space')
    await resume()
  }
  const startJob = async () => {
    const t = Date.now(); A.mode = 'chore'; await stopAI()
    let r
    if (NEEDS && NP.foodAboardH(foods()) < NP.NEED.stockH / 2   /* run 5h: stacks count by n */ && econ.money >= NP.NEED.minMeal$ * 3) {   // run 2 fix 6: the day's food in one stop, between jobs
      let why; try { why = await buyFood() } catch (e) { why = 'threw: ' + e.message }
      A.ch.push({ t, kind: 'stock', ok: !why, why: why ?? undefined, ms: Date.now() - t, ui: why ? ui() : undefined }); if (vs.parked) await tap(' ', 'Space')
    }
    if (PT && A.nDone && (!A.campSeen || (deeds() >= 6 && !A.campIn))) { A.campSeen = true; A.campIn = deeds() >= 6; try { await campVisit() } catch (e) { A.tl.push('the visit to the expedition camp threw: ' + e.message) } }
    if (paperDue()) {   // lane H6 fix 9: once a run
      let w; try { w = await paperRound() } catch (e) { w = 'threw: ' + e.message }
      if (w) A.jb.push({ k: 'fail', t: Date.now(), id: A.job?.id ?? null, why: 'the paper route: ' + w })
      A.job = null; A.jobPoly = null; A.towed = false; jobAfter = Date.now() + 5000
      if (vs.parked) await tap(' ', 'Space')
      return resume()
    }
    try { r = await takeJob() } catch (e) { r = { why: 'threw: ' + e.message } }
    if (r.why) A.jb.push({ k: 'fail', t, id: A.job?.id ?? null, why: r.why })
    if (r.why && A.job) A.job = null, A.jobPoly = null
    // Run 5g fix 8: no job taken and nothing due: the truck waits parked (10 min of free play had the Driving AI roam with no destination: a bank, six handbrake cycles, dusk)
    const idle = PT && !A.job && !r.dark && !r.more
    if ((r.dark && !A.job) || idle) {   // run 5d fix 3: parked at the giver until it is light, a need is due, or 10 min of wall time
      const until = Date.now() + (idle ? JB.JOB.retryAfterS * 1000 : Math.min(r.dark * 60000 + 30000, 600000))
      while (Date.now() < until && (idle || NP.untilDawnH(window.__day().clockH()) > 0) && !(NEEDS && NP.needPlan(needState()))) await wait(2000)
    }
    jobAfter = Date.now() + (A.job || r.dark || idle ? 0 : (r.more ? 2000 : JB.JOB.retryAfterS * 1000))   // run 2 fix 8: a skipped giver with another one left: that one at once
    if (vs.parked) await tap(' ', 'Space')
    await resume()
  }
  // A job in hand, once a second: settled (the result card), expired (parked, signed off), gone, or too long (abandoned: two clicks).
  const endJob = async why => {   // why null = delivered
    const t = Date.now(), j = A.job, m = MS(); A.mode = 'chore'; await stopAI()
    try {
      if (!why) { A.nDone = (A.nDone ?? 0) + 1; const r = m.result ?? {}; A.jb.push({ k: 'done', fast: A.fast, family: j.family, t, id: j.id, grade: r.letter, elapsedS: Math.round(r.elapsed ?? 0), parS: Math.round(r.par ?? j.parS ?? 0), payout: r.payout ?? 0, tip: r.tip ?? 0, points: r.points ?? 0, money1: +econ.money.toFixed(2) }) }
      else {
        A.jb.push({ k: 'fail', t, id: j.id, why })
        if (m.state !== 'done') {
          await halt(); await park(() => vs.parked)
          const b = document.getElementById('job-cancel'); b.click(); await wait(300)
          if (!m.expired && m.state !== 'done') { b.click() }   // abandon: the first click arms, the second confirms (an expired job is one click)
          await cu(() => m.state === 'done', 3000)
        }
      }
      if (m.state === 'done' && vis('mp-accept')) { await heldFrame('the result card', 2000); await resultGo(); await wait(500) }   // 'continue', after its lines drew and a frame (run 2 fix 11)
    } catch (e) { A.jb.push({ k: 'fail', t, id: j.id, why: 'endJob threw: ' + e.message }) }
    A.job = null; A.jobPoly = null; A.fast = false; jobAfter = Date.now() + 5000
    if (vs.parked) await tap(' ', 'Space')
    await resume()
  }
  // 12-22 fix 7: a demolition site is driven, not arrived at: from JOB.ramFromM before its first target the route becomes a slow line bent through the ones still standing (JB.ramLine), along the
  // site and back again, until the last one falls (the game settles the job then, wherever the truck is) or the passes run out.
  const siteLeft = () => (window.__site()?.targets ?? []).filter(q => !q.smashed).map(q => ({ x: q.pos.x, z: q.pos.z }))
  const ramPass = async () => {
    const left = siteLeft(), of = window.__site().targets.length
    if (A.job.pass >= JB.JOB.ramPasses) return endJob('abandoned: ' + left.length + ' of ' + of + ' targets still stand after ' + A.job.pass + ' passes')
    A.mode = 'chore'; await stopAI()
    const L = JB.ramLine(A.job.base, left, A.job.pass % 2 ? -1 : 1)
    A.jobPoly = L.line; A.job.offs = L.off; A.job.pass++
    if (A.job.pass === 1) await heldFrame('the demolition site', 300)
    A.tl.push('demolition pass ' + A.job.pass + ' starts: ' + (of - left.length) + ' of ' + of + ' already down, this drive goes through ' + L.aimed + ' of the ' + left.length + ' standing' + (A.job.pass > 1 ? ' (a seat turned the truck round for it)' : ''))
    if (vs.parked) await tap(' ', 'Space')
    await resume()
  }
  // Lane H6 fix 8: C ("change the camera view", the tutorial's own card) on the first free drive: 15 s in each view, a picture in each, then the chase view again.
  const views = async () => {
    A.viewsDone = true
    for (const v of ['chase', 'hood', 'cockpit']) {
      for (let i = 0; i < 3 && getCameraMode() !== v; i++) { key('c', 'KeyC'); await wait(200) }   // (a place capture's freecam ends in the chase view)
      await frame('the view: ' + v, 1500)
      if (!await until(() => A.mode !== 'drive', 13000)) continue
      break
    }
    for (let i = 0; i < 3 && getCameraMode() !== 'chase'; i++) { key('c', 'KeyC'); await wait(200) }
    A.tl.push('pressed C on the drive: chase, hood, cockpit, chase')
  }
  // Lane H6 fix 9: Larry's paper round, once a run: his card and map, the drive leg by leg to each porch on the game's own line, a stop beside it, F held, the mouse until the reticle carries the paper there, F let go.
  const PR = window.__paper?.system
  const paperGiver = () => window.__map2d()._getPois().find(q => q.type === 'larrysHouse' && q.park && !q.hidden && window.__cargo().board.offers(q.id, window.__day().clockH()).length)
  const paperDue = () => PT && PR && !A.paperDone && (A.nDone ?? 0) >= 2 && !JB.lastDeed(deeds()) && NP.jobFits(NP.NEED.typicalParS, window.__day().energyH(), window.__day().clockH()) && !!paperGiver()
  const mouse = (dx, dy) => { A.mx = (A.mx ?? 700) + dx; A.my = (A.my ?? 450) + dy; document.dispatchEvent(new MouseEvent('mousemove', { clientX: A.mx, clientY: A.my, movementX: dx, movementY: dy, bubbles: true })) }
  const throwAt = async c => {   // → delivered?
    const p = vs.position, y = window.__terrain().analyticHeight(c.x, c.z) + 0.3, a = JB.paperPitch(Math.hypot(c.x - p.x, c.z - p.z), p.y + 1.5 - y, THROW_PARAMS)
    if (a === null) return false
    const yaw = Math.atan2(c.x - p.x, c.z - p.z), f = t => document.dispatchEvent(new KeyboardEvent(t, { key: 'f', code: 'KeyF', bubbles: true, cancelable: true }))
    mouse(0, 0); f('keydown')
    for (let i = 0; i < 80; i++) {
      const cam = window.__cam(), d = new cam.position.constructor(0, 0.5, 0.5).unproject(cam).sub(cam.position).normalize()   // the reticle: a quarter of the way down the screen
      const ey = Math.atan2(Math.sin(yaw - Math.atan2(d.x, d.z)), Math.cos(yaw - Math.atan2(d.x, d.z))), ep = a - Math.asin(d.y)
      if (Math.abs(ey) < 0.01 && Math.abs(ep) < 0.01) break
      const px = e => Math.max(-60, Math.min(60, e * 0.5 / 0.005))   // half of what is left at 0.005 rad a pixel, a hand's pace
      mouse(-px(ey), -px(ep)); await wait(60)
    }
    if (!A.aimSeen) { A.aimSeen = true; await frame('aiming the paper at the porch', 300) }
    const n0 = PR.delivered(), s0 = PR.stock(); f('keyup')
    await until(() => PR.state !== 'running' || (PR.stock() < s0 && !PR.run.inFlight), 10000)
    if (PR.state !== 'running' || PR.delivered() > n0) { if (!A.hitSeen) { A.hitSeen = true; await frame('the paper on the porch', 200) } return true }
    return false
  }
  const paperRound = async () => {   // → why it ended early, or null
    const q = paperGiver(); A.paperDone = true
    await seatAt(q)
    if (!await park(() => PR.state !== 'idle')) return 'parking at Larry opened no paper route'
    for (let t = 0; t < 90000 && PR.state === 'planning'; t += 500) { if (shown('dialogue-panel')) await readCards(); await wait(500) }
    if (PR.state !== 'offer') return 'no paper route offer (state ' + PR.state + ')'
    await frame('the paper route on the map', 1000)
    if (window.__map2d().isOpen()) { key('m', 'KeyM'); await wait(800) }
    await frame('the paper route card', 500)
    const d = window.__day(), L0 = PR.line()
    if (!NP.jobFits(L0.par, d.energyH(), d.clockH())) { document.getElementById('pp-decline').click(); return 'the paper route is longer than the energy or the light' }
    const money0 = econ.money
    document.getElementById('pp-accept').click()
    if (!await until(() => PR.isCarrying(), 3000)) return 'the paper route did not start'
    A.job = { poi: 'larrysHouse', family: 'papers', paper: true, id: 'papers', dueH: PR.run.dueH, t0: Date.now(), km: L0.distance / 1000, parS: L0.par, money0 }
    A.jb.push({ k: 'take', t: Date.now(), id: 'papers', family: 'papers', poi: 'larrysHouse', km: +(L0.distance / 1000).toFixed(2), parS: Math.round(L0.par), payBase: 0, payMax: 0, dueH: PR.run.dueH, clockH: +d.clockH().toFixed(2), money0 })
    let why = null, first = true
    while (PR.isCarrying()) {
      if (Date.now() - A.job.t0 > 600000 || A.towed || PR.run.expired) { why = A.towed ? 'towed' : PR.run.expired ? 'expired' : 'the paper route took over 10 min'; break }
      await wait(1000)   // the line is planned again from here after a paper lands
      const L = PR.line(), i = L.stopsAt.findIndex(s => !PR.isDelivered(s.c.id)); if (i < 0) { await wait(1000); continue }
      const to = L.stopsAt[i], leg = denseOf(L.segments.slice(i ? L.stopsAt[i - 1].n : 0, to.n)), n = leg.length
      if (n < 2) { A.mode = 'chore'; await stopAI(); await halt(); if (!await throwAt(to.c)) { why = 'missed from beside the porch'; break } continue }
      const e = leg[n - 1]
      A.jobPoly = leg.concat(JB.pastPorch(leg, denseOf(L.segments.slice(to.n))))   // drawn on past the porch: the Driving AI stops short of a line's end
      if (first) { first = false; const sp = JB.seatOn(A.jobPoly); await window.__teleport(sp.x, sp.z, sp.h); await wait(1500) }
      const dist = () => Math.hypot(to.c.x - vs.position.x, to.c.z - vs.position.z), due = () => { const o = JB.onLine(leg, vs.position.x, vs.position.z); return JB.porchDue(o.len - o.s, dist(), spd()) }
      if (vs.parked) await tap(' ', 'Space')
      if (!due()) { await resume(); await until(() => (A.mode === 'drive' && due()) || !PR.isCarrying() || A.towed || PR.run.expired, 240000) }
      if (!PR.isCarrying() || A.towed) continue
      A.mode = 'chore'; await stopAI(); await halt()
      let hit = false
      for (let k = 0; k < 2 && !hit && PR.isRunning() && PR.stock() > 0; k++) hit = await throwAt(to.c)
      if (!hit && PR.isRunning() && PR.stock() > 0) {   // out of reach or missed twice: once more from beside the porch
        A.tl.push('the paper missed from ' + dist().toFixed(0) + ' m'); const sp = JB.seatOn(leg.slice(-4)); await window.__teleport(e.x, e.z, sp.h); await wait(1500); hit = await throwAt(to.c)
        if (!hit && (A.job.missed = (A.job.missed ?? 0) + 1) > 2) { why = 'the papers kept missing'; break }
      }
    }
    A.mode = 'chore'; await stopAI()
    if (PR.isCarrying()) { await halt(); await park(() => vs.parked); const b = document.getElementById('job-cancel'); b.click(); await wait(300); if (PR.isCarrying()) b.click(); await until(() => PR.state === 'done', 3000) }
    const r = PR.result ?? {}
    A.jb.push(why ? { k: 'fail', t: Date.now(), id: 'papers', why } : { k: 'done', family: 'papers', t: Date.now(), id: 'papers', grade: r.letter, elapsedS: Math.round(r.elapsed ?? 0), parS: Math.round(r.par ?? 0), payout: r.payout ?? 0, tip: r.spot ?? 0, points: 0, money1: +econ.money.toFixed(2) })
    if (PR.state === 'done') { await heldFrame('the result card of the paper route', 2000); document.getElementById('pp-accept').click(); await wait(500) }
    return null
  }
  const passed = new Set()   // lane H6 fix 9: the roadside givers a drive has gone by
  const jobTick = n => {
    if (A.mode !== 'drive' || A.ended || n % 10 !== 7) return
    if (A.job) for (const { q } of givers()) if (isRoadside(q) && Math.hypot(q.x - vs.position.x, q.z - vs.position.z) < 60) passed.add(q.id)
    if (A.job?.paper) return   // paperRound() drives it
    if (PT && A.job && !A.job.site && !A.viewsDone && spd() > 5) views()
    const m = MS()
    if (A.job) {
      const why = JB.jobEndWhy({ towed: A.towed, state: m.state, result: m.result, mission: m.mission, onJob: m.isOnJob(), ageMs: Date.now() - A.job.t0 })   // run 4 fix 9: a destroyed load ends it
      if (A.towed) A.towed = false
      if (why !== undefined) { if (m.mission?.failed && m.state !== 'done') hk('that a destroyed load means park and abandon', 'the top line read "CARGO DESTROYED · park and clean up"; the job box does not say what cleaning up is'); endJob(why) }
      else if (!m.isOnJob()) { A.job = null; A.jobPoly = null; A.jb.push({ k: 'fail', t: Date.now(), id: null, why: 'job gone (state ' + m.state + ')' }) }
      else if (A.job.site && JB.ramDue(A.job, A.jobPoly, siteLeft(), { x: vs.position.x, z: vs.position.z, v: spd() })) ramPass().catch(e => { A.jb.push({ k: 'fail', t: Date.now(), id: null, why: 'ramPass threw: ' + e.message }); resume() })
      else if (m.pickupPoiId() && Math.hypot(A.jobPoly.at(-1).x - vs.position.x, A.jobPoly.at(-1).z - vs.position.z) < 40) legStop().catch(e => { A.jb.push({ k: 'fail', t: Date.now(), id: A.job?.id ?? null, why: 'legStop threw: ' + e.message }); A.job = null; A.jobPoly = null; resume() })
      return
    }
    if (!AD.on || Date.now() < jobAfter || Date.now() < choreAfter) return
    if (NEEDS) { const s = needState(); if (NP.needPlan(s)) return }   // a due need goes first
    startJob()
  }

  // The run log's events (not its 1 s route lines) as they are written: damage, tows, resets, the run's end.
  const ev0 = RL.event
  RL.event = function (type, data) {
    const n = this._buf.length
    ev0.call(this, type, data)
    if (type === 'route' || !this.on) return
    A.logs.push(this._buf.length > n ? this._buf[this._buf.length - 1] : JSON.stringify({ e: type, real: Date.now() }))   // runEnd flushes the buffer
    if (type === 'runEnd' || type === 'campWon') A.ended = true
  }

  // Recorder 4: unfair surprises. Each bend on the route ahead is assessed once. Its corner speed vc = √(0.4 g · R) (R from
  // the route ±15 m about the point), capped at 100 km/h like the road before it; the speed the road before it invites, v0,
  // is the lowest vc over the 30–120 m before it (the recorder then takes the lower of that and the truck's real top speed over
  // the last 30 s). A bend is a hazard where vc < v0 − 2 m/s at its apex (the lowest vc within
  // ±30 m). It is seen from the farthest point back along the route (10 m steps, up to 300 m) from which a line from an eye
  // 1.2 m over the road to 0.5 m over the apex clears the carved ground continuously. The deceleration it needs:
  // (v0² − vc²) / 2 (seen − 1 s of reaction at v0), in g; over 0.5 g is unfair. Crest = the line was first cut by the road's
  // own ground (within 8 m of the deck): a bend hidden over a hill; hairpin = R < 20 m. Spread over frames (one sight line a
  // timer turn), so it never costs a frame more than ~1 ms.
  const AG = 0.4 * 9.81, VCAP = 27.8, seenKeys = new Set(), vh = []   // vh: [wall ms, m/s] for the last 30 s: the truck's real speed
  let assessing = false
  const los = (a, b) => {   // null when b is seen from a, else the cutting point
    const T = window.__terrain(), ya = T.analyticHeight(a.x, a.z) + 1.2, yb = T.analyticHeight(b.x, b.z) + 0.5, d = Math.hypot(b.x - a.x, b.z - a.z), k = Math.max(2, Math.ceil(d / 3))
    for (let i = 1; i < k; i++) { const f = i / k, x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f; if (T.analyticHeight(x, z) > ya + (yb - ya) * f) return { x, z } }
    return null
  }
  const assess = async () => {
    const ap = AD._ap, path = AD._route?.path
    if (assessing || !ap || !path) return
    assessing = true
    try {
      const pts = []   // the route from 300 m behind the car to its end, one point per ≥ 5 m
      const s0 = path[ap.idx]?.s ?? 0
      for (let i = 0; i < path.length; i++) { const q = path[i]; if (q.jump || q.uturn) { if (q.s > s0) break; pts.length = 0; continue } if (q.s < s0 - 300) continue; if (!pts.length || q.s - pts[pts.length - 1].s >= 5) pts.push(q) }
      const jS = path.filter(q => q.turn !== undefined).map(q => q.s)   // arcs of the route's junctions
      const at = s => { let j = 0; while (j < pts.length - 1 && pts[j + 1].s <= s) j++; return j }
      const vc = pts.map((q, k) => {
        const a = pts[at(q.s - 15)], c = pts[at(q.s + 15)], ab = Math.hypot(q.x - a.x, q.z - a.z), bc = Math.hypot(c.x - q.x, c.z - q.z), ca = Math.hypot(c.x - a.x, c.z - a.z)
        const cr = Math.abs((q.x - a.x) * (c.z - a.z) - (q.z - a.z) * (c.x - a.x)), R = cr > 1e-6 ? ab * bc * ca / (2 * cr) : Infinity
        return { R, v: Math.min(VCAP, Math.sqrt(AG * R)) }
      })
      const end = pts.length ? pts[pts.length - 1].s - 20 : 0
      for (let k = 0; k < pts.length; k++) {
        const h = pts[k]
        if (h.s < s0 + 60 || h.s > end) continue
        let apex = true
        for (let j = at(h.s - 30); j <= at(h.s + 30); j++) if (vc[j].v < vc[k].v) { apex = false; break }
        if (!apex) continue
        let v0 = VCAP
        for (let j = at(h.s - 120); j <= at(h.s - 30); j++) v0 = Math.min(v0, vc[j].v)
        if (vc[k].v >= v0 - 2) continue
        const key = A.k + ':' + Math.round(h.s / 25)   // only so a bend is not re-assessed every poll: the recorder drops same-site repeats by route arc
        if (seenKeys.has(key)) continue
        seenKeys.add(key)
        let seen = 0, cut = null
        for (let d = 10; d <= 300 && h.s - d >= pts[0].s; d += 10) {
          cut = los(pts[at(h.s - d)], h)
          await wait(0)
          if (cut) break
          seen = d
        }
        // crest: the line was cut by the deck itself (≤ 4 m off the centre line), not by the bank beside it
        const nr = cut && road().queryNearest(cut.x, cut.z, 4)
        const crest = !!nr?.point && Math.hypot(nr.point.x - cut.x, nr.point.z - cut.z) <= 4
        const kind = crest ? 'crest' : vc[k].R < 20 ? 'hairpin' : 'bend'
        const b = pts[Math.max(0, k - 1)]
        // the raw assessment: autoplay-rec.mjs surprise() chooses v0 (invited speed vs the truck's real one), blind/unfair, junction, dedup
        A.sur.push({ t: Date.now(), x: Math.round(h.x), z: Math.round(h.z), yaw: Math.atan2(h.x - b.x, h.z - b.z), kind, R: Math.round(vc[k].R),
          vcM: vc[k].v, v0InvM: v0, vRealM: Math.max(5, ...vh.map(q => q[1])), seenM: seen, route: A.k, s: Math.round(h.s),
          junc: jS.some(q => Math.abs(q - h.s) <= 20), blocked: !!cut })
      }
    } finally { assessing = false }
  }

  // 10 Hz: the sample, the needs, the tidy-up, the trouble watch. Steer is the wheel angle over the lock the speed allows.
  const onDeck = deckOf(road(), P.roadHalfWidth ?? 5)
  let n = 0
  const tick10 = () => {
    if (++n % 10 === 0) { needs(); if (A.mode === 'drive') tidy() }
    if (NEEDS || JOBS || PT) needsTick(n)
    if (JOBS) jobTick(n)
    const p = vs.position, q = vs.quaternion, v = vs.velocity
    A.ramV = A.job?.pass ? Math.min(A.q.at(-1)?.w === 2 ? JB.RAM_OFF_MS : Infinity, JB.ramCap(A.jobPoly ?? [], A.job.offs ?? [], p.x, p.z)) : Infinity   // lane H5: slow before the wheels leave the pavement
    if (A.mode === 'drive' && AD.on) A.droveM += Math.hypot(v.x, v.z) * 0.1
    const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y)), fl = Math.hypot(fx, fz) || 1
    const fy = 2 * (q.w * q.x - q.y * q.z)
    const r = road(), pad = r._junctionPadCarve(p.x, p.z, 0, -Infinity)?.padTopY != null
    const lock = P.maxSteerAngle / (1 + Math.hypot(v.x, v.z) / P.speedSteerRef)
    A.q.push({ t: Date.now(), x: +p.x.toFixed(1), y: +p.y.toFixed(2), z: +p.z.toFixed(1), v: +Math.hypot(v.x, v.z).toFixed(2), vy: +v.y.toFixed(2),
      yaw: +Math.atan2(fx, fz).toFixed(4), up: +(1 - 2 * (q.x * q.x + q.z * q.z)).toFixed(2), gr: +(fy / Math.sqrt(Math.max(1e-6, 1 - fy * fy)) * 100).toFixed(1),
      st: +Math.max(-1, Math.min(1, (vs.steerAngle ?? 0) / lock)).toFixed(3), th: +(vs.throttle ?? 0).toFixed(2), br: +(vs.brake ?? 0).toFixed(2),
      w: pad ? 1 : wheelsOnDeck(onDeck, p.x, p.z, Math.atan2(fx, fz), P.wheelbase / 2, P.trackFront / 2) ? 0 : 2, vl: +((v.x * -fz + v.z * fx) / fl).toFixed(2),
      ap: A.mode !== 'drive' ? A.mode : AD.on ? (AD._ap?.state ?? 'drive') : 'stopped',
      sim: +window.__simT().toFixed(3), rk: A.k, rs: A.mode === 'drive' && AD.on && AD._route ? Math.round(AD._route.path[AD._ap?.idx]?.s ?? -1) : null, vT: AD._ap?.dbg ? +AD._ap.dbg.vT.toFixed(2) : null, rN: AD._ap?.dbg ? Math.min(999, Math.round(AD._ap.dbg.rNear)) : null })
    vh.push([Date.now(), Math.hypot(v.x, v.z)]); while (vh[0][0] < Date.now() - 30000) vh.shift()
    // Run 2 fix 16: off the deck for 6 s with a job clock running is trouble now, not after the Driving AI's own 27 s verdict
    if (A.job && !A.job.pass && A.mode === 'drive' && AD.on && A.q.at(-1)?.w === 2) offT ??= Date.now(); else offT = null
    if (offT && Date.now() - offT > 6000 && !A.ended) { offT = null; A.mode = 'trouble'; handle('off the road with a job running').catch(e => { A.out.push({ t: Date.now(), why: 'handler threw: ' + e.message, action: 'none' }); A.mode = 'drive' }) }
    if (!window.__lows && n % 10 === 5 && A.mode === 'drive' && AD.on) assess()
    if (A.mode === 'drive' && !AD.on && !A.ended) { A.mode = 'trouble'; handle(AD.status.replace(/^stopped: /, '')).catch(e => { A.out.push({ t: Date.now(), why: 'handler threw: ' + e.message, action: 'none' }); A.mode = 'drive' }) }
  }
  const timer = setInterval(window.__lowsWrap?.(tick10) ?? tick10, 100)

  // Recorder 1: per poll, the frames since the last one (their dt), main-thread ms by bucket, hitches (then reset), heap,
  // terrain streaming. ?prof's user-timing entries are cleared here, or they would pile up for hours.
  const P0 = window.__perfData()
  let fN = P0.buckets['frame.render']?.n ?? 0, bms = Object.fromEntries(Object.entries(P0.buckets).map(([k, b]) => [k, b.ms]))
  window.__hitchReset?.()
  // §1.3: the harness's own look → screenshot → unlook costs frames of 33–100 ms and the odd hitch (83 % of the quiet band last
  // night). quiet() drops everything since the last drain: the frame count, the bucket ms and the hitch log start over.
  // FEAT-393: the route's own points between two arcs (the par of a stretch is priced from them, node side); null if the route has changed since.
  A.pts = (rk, a, b) => rk === A.k && AD._route ? AD._route.path.filter(p => p.s >= a && p.s <= b).map(p => [p.x, p.y, p.z, p.s]) : null
  A.quiet = () => {
    const Pd = window.__perfData(); fN = Pd.buckets['frame.render']?.n ?? 0
    for (const k in Pd.buckets) bms[k] = Pd.buckets[k].ms
    window.__hitchReset?.(); performance.clearMeasures(); performance.clearMarks()
  }
  A.night = () => nightWeight(SKY_CYCLE.hour) > 0.5   // §4.3: the shot's exposure does not follow the dark (black frames): no night shots
  A.drain = () => {
    const Pd = window.__perfData(), n1 = Pd.buckets['frame.render']?.n ?? 0, dn = n1 - fN; fN = n1
    const cpu = {}; for (const k in Pd.buckets) { const d = Pd.buckets[k].ms - (bms[k] ?? 0); bms[k] = Pd.buckets[k].ms; if (k.startsWith('frame.') && d > 0.5) cpu[k.slice(6)] = Math.round(d) }
    const h = window.__hitches?.(); window.__hitchReset?.()
    performance.clearMeasures(); performance.clearMarks()
    const T = window.__terrain(), ri = window.__ri?.()
    const perf = { frames: Pd.frames.slice(-Math.max(0, Math.min(dn, Pd.frames.length))).map(f => +f.toFixed(1)), cpu,
      hitches: (h?.hitches ?? []).map(x => ({ t: Math.round(Date.now() - (Pd.sinceLoadMs - x.t)), ms: x.ms, cpu: x.cpu, unattr: x.unattr, prog: x.prog, ev: x.ev, top: x.top })),   // t: the hitch's own wall time
      heapMB: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576), chunks: T._chunkMap.size, pending: T._pendingWorker.size + T._pendingQueue.length,
      tris: ri?.triangles, calls: ri?.calls, postSeat: Date.now() - (window.__ptSeatAt ?? 0) < ${SEAT_PERF_MS} }   // run 5j item 11: the seconds after a seat (terrain, props and shadows build cold) are reported apart from driving
    const o = { s: A.q, logs: A.logs, out: A.out, sur: A.sur, nd: A.nd, ch: A.ch, bl: A.blocked, jb: A.jb, hk: A.hk, tl: A.tl, perf, ended: A.ended, mode: A.mode, tows: A.tows, reseats: A.reseats }
    A.q = []; A.logs = []; A.out = []; A.sur = []; A.nd = []; A.ch = []; A.blocked = []; A.jb = []; A.hk = []; A.tl = []
    return o
  }
  // Recorder 7: the freecam 30 m behind the place along the truck's heading there and 12 m up, looking at it; unlook() gives
  // the chase camera back.
  A.look = (x, z, yaw) => {
    const T = window.__terrain(), fx = Math.sin(yaw), fz = Math.cos(yaw), cx = x - fx * 30, cz = z - fz * 30
    const gy = T.analyticHeight(x, z), cy = Math.max(T.analyticHeight(cx, cz), gy) + 12
    window.__view(cx, cy, cz, Math.atan2(-(x - cx), -(z - cz)), Math.atan2(gy + 1 - cy, 30))
  }
  A.unlook = () => exitFreecam()
  A.capture = (x, z, complaint) => {
    const T = window.__terrain()
    return buildPlaceCapture({ roadSystem: road(), worldSeed: parseWorldSeed(String(SEED)), seedString: String(SEED), params: P,
      mark: { x, z }, complaint, terrainSample: { groundY: T.analyticHeight(x, z), wheelGroundY: null } })
  }
  A.saveLog = async () => { let text = null; const s0 = RL.save; RL.save = (name, t) => { text = t }; try { await RL.saveNow(false) } finally { RL.save = s0 } return text }
  needs()
  AD.setOn(true)
  if (!AD.on && await nearestRoad()) AD.setOn(true)
  A.mode = 'drive'   // the trouble watch starts here (a driver that would not start is the first trouble)
  const g = 9.81, mu = (P.frictionCoeff ?? 0.8) * (P.pacejkaD ?? 1)
  return { plan: { vMax: ${DRV ? DRV.cruise * 24 : '24 * PACE'}, aLat: ${DRV ? DRV.lat * 0.42 : '0.42 * PACE * PACE'} * mu * g, aBrk: ${DRV ? DRV.brake * 0.38 : '0.38 * PACE * PACE'} * mu * g, sight: 90 }, on: AD.on, status: AD.status, region: window.__story?.()?.region?.() && (r => [Math.round(r.x), Math.round(r.z), r.r])(window.__story().region()), mu: (P.frictionCoeff ?? 0.8) * (P.pacejkaD ?? 1) }
})()`

// How bad an event is: the capture order within a poll and the art board's order (worst first).
const severity = e => e.rec === 'damage' ? 20 + (e.world ? 30 : 0) + (e.cause === 'rollover' ? 30 : 0) + 100 * (e.dmg ?? 0)
  : e.rec === 'undrivable' ? (/stuck|trouble|frozen/.test(e.kind) ? 25 : 15)
  : e.rec === 'surprise' ? 40 * (e.needG ?? 0) : 0
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const NUMS = ['where', 'cause', 'dmg', 'why', 'action', 'grade', 'R', 'vcKmh', 'v0Kmh', 'seenM', 'needG', 'steer']
/** Recorder 7: the world's incident art board (.planning/dives/TEMPLATE-artboard.html's form), every shot, worst first. */
function artboard (dir, seed, events) {
  const shots = events.filter(e => e.shot).sort((a, b) => severity(b) - severity(a))
  const fig = e => `  <figure><a href="${e.shot}"><img src="${e.shot}"></a><figcaption>${esc(`${e.rec}.${e.kind}${e.world ? ' (world)' : ''} · ${e.v} km/h · km ${e.km} · ${NUMS.filter(k => e[k] != null).map(k => `${k} ${e[k]}`).join(', ')} · ${e.capture}`)}</figcaption></figure>`
  writeFileSync(join(dir, 'artboard.html'), `<!doctype html>\n<meta charset="utf-8">\n<title>FEAT-390 incidents, world ${seed}</title>\n`
    + `<h1>FEAT-390: autoplay incidents, world ${seed}</h1>\n<p>${shots.length} flagged events, worst first: each place seen from 30 m behind and 12 m up, a moment after the event. The capture under each replays with <code>node test/replay.mjs</code>.</p>\n\n`
    + `<h2>1. World ${seed}</h2>\n<div class="board small">\n${shots.map(fig).join('\n')}\n</div>\n<dive-q id="w${seed}" options="nothing wrong | worth a ticket"></dive-q>\n\n<script src="/dive.js"></script>\n`)
}

// ── FEAT-400: the playtest ─────────────────────────────────────────────────────────────────────────────────────────────
// A new player's first hour through the game's own UI: the title screen, New game, the whole tutorial, then free roam with
// needs and jobs (the chores above). At each step the harness reads the screen (window.__pt.read(): every visible string,
// the dialogue card and the keys it names, the ringed controls, the buttons, the prompts) and test/lib/playtest.mjs decide()
// picks the action from that alone. A key pressed that no keycap on screen names, and anything a step had to know that the
// screen did not show, is a `hiddenKnowledge` line; a move the harness cannot make as a player (into a parking box, onto a
// campsite, back onto the line) is an `assist` line. Nothing runs per frame: the screen is read twice a second by the harness,
// a frame is a screenshot on demand, and the sounds are tagged once, as each one starts.

// Before the page's own scripts: name each recorded take as it decodes and log it as it starts (the readers cannot hear).
// Synthesized voices (engine, tires, wind, the phone's ring, the stinger) have no buffer and are not named; the ring is
// read off its card instead.
const PT_PRE = `(() => {
  const names = new WeakMap(), S = window.__ptSounds = []
  const ab = Response.prototype.arrayBuffer
  Response.prototype.arrayBuffer = async function () { const b = await ab.call(this); const m = /audio\\/(.+?)\\.(flac|ogg|mp3|wav)/.exec(this.url); if (m) names.set(b, m[1]); return b }
  const dec = BaseAudioContext.prototype.decodeAudioData
  BaseAudioContext.prototype.decodeAudioData = function (b, ...r) { const n = names.get(b), p = dec.call(this, b, ...r); if (n) p.then(x => names.set(x, n), () => {}); return p }
  const st = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...a) { const n = this.buffer && names.get(this.buffer); if (n && S.length < 500) S.push(n); return st.apply(this, a) }
})()`

const PT_PAGE = () => String.raw`(async () => {
  if (window.__pt) return true
  const imp = p => window.__mods?.[p] ? Promise.resolve(window.__mods[p]) : import(p)   // --lows drives the bundled build: its modules, not a second copy
  ${visibleBlocks.toString()}
  ${lineReversed.toString()}
  ${lineBehind.toString()}
  const { createAutopilot, deckOf, makeRoute } = await import('data:text/javascript;base64,${autopilotB64()}')
  const { RANGER_PARAMS: P } = await imp('/data/ranger.js')
  const { bakeRoute } = await imp('/src/gps.js')
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const vis = e => !!e && e.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true })
  const byId = id => document.getElementById(id), shown = id => vis(byId(id))
  const tx = e => visibleBlocks(e, vis).join(' ')
  const pt = window.__pt = { dmg: [], lastCard: '', line: null }
  let els = []
  const reg = e => (els.push(e), els.length - 1)
  // damage and the tow, as the run log writes them (a frame each)
  const RL = window.__runLog
  if (RL) { const e0 = RL.event; RL.event = function (type, data) { if (['crash', 'puncture', 'tire', 'lifeLost', 'tow'].includes(type)) pt.dmg.push(type); return e0.call(this, type, data) } }
  const CTRL = 'button, input, [data-act], [data-tab], .sv-line, .inv-slot, .ds-part, .ds-row, .hud-icon, .ds-pbtn'
  const SCREENS = ['inv-screen', 'dmg-screen', 'svc-screen', 'camp-panel', 'mission-panel', 'paper-panel', 'recovery-card', 'pause-menu']
  const TOASTS = ['ignition-hint', 'reset-countdown', 'machine-word', 'stranded-hint', 'hint-toast', 'say-toast']
  // 12-20: a control another LAYER covers (a screen, a card, the map) is not clickable (run 5: the camp card's "inventory" under
  // the open inventory, re-clicked for 9 min, shutting it each time); one in its own layer is (a row scrolled out of its list).
  const LAYERS = '#' + [...SCREENS, 'map-window', 'dialogue-panel'].join(', #')
  const covered = e => { const b = e.getBoundingClientRect(), h = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!h && !e.contains(h) && !h.contains(e) && h.closest(LAYERS) !== e.closest(LAYERS) }
  // The card menu-nav.js walks now (its cardContainer, same order): only a control on IT can be reached with the arrows (12-20, the
  // PC's world 500433158: the camp card's #cp-item, under the open inventory, was walked to in vain and the lunch never eaten).
  const navCard = () => ['inv-screen', 'dmg-screen', 'svc-screen'].map(byId).find(e => e?.classList.contains('open'))
    ?? ['camp-panel', 'mission-panel', 'paper-panel', 'scenario-panel', 'recovery-card'].map(byId).find(e => e?.style.display === 'block')
  const walked = e => covered(e) && !!navCard()?.contains(e)
  pt.read = () => {
    els = []
    const S = {}, v = window.__vs, ap = window.__ap
    S.loading = shown('boot-loading') || shown('load-caption')
    S.title = shown('mm-root') ? 'root' : shown('mm-setup-panel') ? 'setup' : null
    S.live = getComputedStyle(byId('run-hud')).display !== 'none' && !document.body.classList.contains('stage-on')
    S.strings = visibleBlocks(document.body, vis).slice(0, 250)
    const dead = e => e.disabled || e.matches('.tut-locked')   // lane H4: greyed by the lesson (src/tut-gate.js): a press does nothing
    S.makeLocked = vis(byId('cp-make')) && dead(byId('cp-make'))
    S.buttons = [...document.querySelectorAll('button, [data-act]')].filter(e => !dead(e) && vis(e) && !covered(e)).slice(0, 150)
      .map(e => ({ i: reg(e), text: (tx(e) || e.title || '').slice(0, 60), act: e.dataset.act ?? ({ 'mp-accept': 'accept', 'cp-make': 'camp-make', 'cp-break': 'camp-break' }[e.id] ?? null), inv: !!e.closest('#inv-screen') }))   // inv (run 5c): which buttons sit in the open bag
    // …and the covered ones the arrows can still reach: a card's named control under another card (the inventory's "eat" under mom's)
    S.under = [...document.querySelectorAll('button, [data-act]')].filter(e => !dead(e) && vis(e) && covered(e) && walked(e)).slice(0, 40).map(e => ({ i: reg(e), text: (tx(e) || e.title || '').slice(0, 60) }))
    S.tutCard = shown('tut-card') ? [...byId('tut-card').querySelectorAll('button')].filter(vis).map(e => ({ i: reg(e), text: tx(e) })) : null
    const dp = byId('dialogue-panel')
    if (vis(dp)) {
      const t = byId('dlg-text'), words = [...t.querySelectorAll('span')].filter(w => !w.children.length)
      S.dlg = { speaker: byId('dlg-speaker').textContent, text: tx(t), typed: words.every(w => w.style.visibility !== 'hidden'), waits: dp.classList.contains('dlg-waits'),
        any: /press any key/.test(byId('dlg-more')?.textContent ?? ''), keys: [...t.querySelectorAll('.dlg-key')].filter(vis).map(tx).filter(Boolean),
        live: !!window.__tutorial?.()?.live }   // FEAT-403 (DEC-804): the screen does not tell a live card (it turns by itself) from one that waits
      if (S.dlg.typed && !S.dlg.live) pt.lastCard = S.dlg.text   // a live card's ask is optional: no later step acts on it
      pt.cardAt = Date.now()
      if (S.dlg.typed && pt.up?.text !== S.dlg.text) pt.up = { text: S.dlg.text, at: Date.now() }
      S.dlg.upMs = S.dlg.typed ? Date.now() - pt.up.at : 0   // lane H4: how long the whole card has stood (stillReading)
    } else { S.dlg = null; pt.up = null }
    S.quietMs = Date.now() - (pt.cardAt ?? 0)
    // A slot's name is its hidden label. A covered control on a card the arrows walk (menu-nav.js) counts: run 19-37-51, the
    // shop's peanuts row sat below the fold, under Katie's card, and was dropped.
    S.rings = [...document.querySelectorAll('.tut-hi')].filter(e => vis(e) && (walked(e) || !covered(e))).map(e => ({ i: reg(e), text: (tx(e) || e.title || e.querySelector('.sl-name')?.textContent || e.id || '').slice(0, 60),
      range: e.matches('input[type=range]'), row: walked(e), inv: !!e.closest('#inv-screen'), on: e.classList.contains('on'), hint: !e.matches(CTRL), disp: e.matches('.ds-part') || getComputedStyle(e).cursor === 'help' }))   // disp (run 5e fix 1): a display highlight, not a control the card asks for
    S.wpt = !!window.__tutorial?.()?.wpt   // the player's own pin (the map draws the leg's when there is none)
    S.picking = !!document.querySelector('#dmg-screen.picking')   // run 5g item 0
    S.keycaps = [...new Set([...document.querySelectorAll('.keycap, .dlg-key, .k')].filter(vis).map(tx).filter(Boolean))]
    S.screens = SCREENS.filter(shown)
    S.menus = window.__openMenus?.() ?? []
    // 12-22 (PC 21-30): the hunt offers a site where the truck stands: the game's own grade (its bar is up only while hunting, slow, on camping ground), never the box's words
    const g = shown('camp-vibe') && v ? window.__campSys().evaluate(v.position.x, v.position.z) : null
    S.campSite = !!g && g.inZone && g.withinTether && g.flat && !!g.pad
    S.prompt = shown('poi-prompt') ? tx(byId('poi-prompt')) : S.campSite ? tx(byId('camp-prompt-text')) : null   // run 4 fix 5: the camp box is a prompt too
    S.toast = TOASTS.filter(shown).map(id => tx(byId(id))).filter(Boolean).join(' | ') || null
    S.say = shown('say-toast') ? { text: tx(byId('say-toast')), keys: [...byId('say-toast').querySelectorAll('.keycap')].filter(vis).map(tx) } : null
    S.pump = !!byId('pump-display')?.classList.contains('on')
    S.offer = shown('mission-panel') && window.__mission?.()?.state === 'offer'
    S.seated = Date.now() - (window.__ptSeatAt ?? 0) < 2000 || !pt.ground()
    S.result = (shown('mission-panel') && window.__mission?.()?.state === 'done') || (shown('paper-panel') && window.__paper?.system.state === 'done')
    const tut = window.__tutorial?.()
    S.tut = tut ? { phase: tut.phase, stop: tut.stop } : null   // read only to know the hour has reached free roam, and the camp hunt
    S.gps = !!window.__gps?.()
    S.quest = !!window.__questMark?.()?.onScreen
    S.campRow = byId('camp-row')?.style.display === 'flex'; S.campOn = !!byId('camp-icon')?.classList.contains('on')
    S.v = v ? Math.hypot(v.velocity.x, v.velocity.z) : 0; S.parked = !!v?.parked; S.pos = v ? [Math.round(v.position.x), Math.round(v.position.z)] : null
    S.clock = document.querySelector('#run-hud .rh-clock')?.textContent ?? null
    S.lastCard = pt.lastCard
    S.want = pt.want ?? ''   // a frame asked for by the page (autoplay frame())
    S.dmg = pt.dmg.splice(0)
    S.sounds = (window.__ptSounds ?? []).splice(0)
    S.driver = pt.line ? 'the AI driving the GPS line' : ap ? (ap.mode === 'drive' ? (ap.job ? 'the AI driving the job route (' + ap.job.km.toFixed(1) + ' km, from the ' + ap.job.poi + ')' : 'the AI driving (no destination)') : ap.mode === 'chore' ? 'a chore' : ap.mode)
      : S.parked ? 'parked' : S.v > 0.5 ? 'rolling' : 'stopped'
    S.marks = { loading: S.loading ? 'loading' : '', title: S.title ?? '', dlg: S.dlg?.typed ? S.dlg.speaker + ': ' + S.dlg.text : '', menus: S.menus.join(), screens: S.screens.join(),
      prompt: S.prompt ?? '', toast: S.toast ?? '', want: S.want }
    S.sig = [S.marks.dlg, S.marks.screens, S.marks.menus, S.rings.map(r => r.text + r.on).join(), S.prompt, S.parked, S.title, !!S.tutCard].join('|')
    return S
  }
  pt.saveLog = async () => { const L = window.__runLog; let text = null; const s0 = L.save; L.save = (n, t) => { text = t }; try { await L.saveNow(false) } finally { L.save = s0 } return text }
  pt.click = i => { const e = els[i]; if (!e?.isConnected) return false; if (e.click) e.click(); else e.dispatchEvent(new MouseEvent('click', { bubbles: true })); return true }   // an SVG part (the condition screen's flat corner) has no click()
  // A slider stepped as a drag would, until the card's words show (the sleep alarm: "reads wake 6 am"); up first, then down.
  pt.slide = async (i, target) => {
    const e = els[i]; if (!e) return false
    const box = e.closest('#camp-panel, #svc-screen, #inv-screen') ?? document.body, ok = () => !target || tx(box).includes(target)
    const st = +e.step || 1, lo = +e.min || 0, hi = +e.max || 100
    for (const dir of [1, -1]) for (let k = 0; k < (hi - lo) / st + 1 && !ok(); k++) {
      const nv = +e.value + dir * st; if (nv > hi || nv < lo) break
      e.value = String(nv); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); await wait(60)
    }
    return ok()
  }
  // 12-20 (run 19-08-25): where a click lands on the picked place (else the sheet center), and the map's state for the timeline
  pt.mapAt = () => { const m = window.__map2d?.(), c = m?._canvas, s = m?._sheet?.(); if (!c || !s) return null; const r = c.getBoundingClientRect(), [x, y] = m._cursor(); return { x: Math.round(r.left + (x ?? s.cx)), y: Math.round(r.top + (y ?? s.cy)) } }
  pt.mapState = () => { const m = window.__map2d?.(); return m && { hoverX: m._hoverX ?? null, padCursor: !!m._padCursor, at: m._hoverPoi ?? null, shelf: m.shelfUp, pan: [Math.round(m._panX), Math.round(m._panZ)], wpt: window.__tutorial?.()?.wpt ?? null, until: window.__tutorial?.()?.until ?? null } }
  // FEAT-428: the nearest shop on the map, or the lesson's marked place ('next'): where it is on the page, whether the mouse can point at it
  // there (on the sheet, nothing drawn over it), whether its card is up, and the arrow that steps toward it.
  pt.mapSpot = spot => {
    const m = window.__map2d?.(); if (!m?.isOpen()) return null
    const b = m._getBoard(), car = window.__car(), D = q => Math.hypot(q.x - car.x, q.z - car.z)
    const q = m._places().filter(p => spot === 'next' ? p.id === 'next' : p.id !== 'next' && b.view(p.id, 0)?.sells).sort((p, r) => D(p) - D(r))[0]; if (!q) return null
    const r = m._canvas.getBoundingClientRect(), x = r.left + m._sx(q.x), y = r.top + m._sy(q.z), [cx, cy] = m._stepId ? m._cursor() : [m._sx(car.x), m._sy(car.z)]
    const dx = x - r.left - cx, dy = y - r.top - cy
    return { x: Math.round(x), y: Math.round(y), up: m._hoverPoi === q.id, on: document.elementFromPoint(x, y) === m._canvas, key: Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? '→' : '←') : dy > 0 ? '↓' : '↑' }
  }
  // The REAL selection, never the harness's belief (run 19-37-51): a card's control is picked when menu-nav's highlight (.nav-focus) is on it.
  pt.selOn = i => {
    const e = els[i], f = document.querySelector('.nav-focus')
    return !!e && !!f && (e.contains(f) || (!e.isConnected && f.textContent === e.textContent))
  }
  // The GPS line, driven by the game's Driving AI as a one-edge route (its own route picker has no destination).
  const AD = () => window.__autoDrive
  const install = () => {
    const ad = AD(); if (ad._start.__pt) return
    const s0 = ad._start
    const f = function () {
      s0.call(this)
      if (!pt.line || !this._ap) return
      const q = window.__vs.quaternion, p = window.__vs.position
      this._route = (window.__lowsWrap ?? (f => f))(makeRoute)([{ points: pt.line }], () => 0.5, { x: p.x, z: p.z, dir: { x: -2 * (q.x * q.z + q.w * q.y), z: -(1 - 2 * (q.x * q.x + q.y * q.y)) } }, { onDeck: deckOf(window.__roadSys(), P.roadHalfWidth ?? 5) })   // BUG-352
      this._ap = createAutopilot({ car: P, route: this._route, surfaceAt: (x, z) => window.__roadSys().surfaceAt(x, z), flat: this._h.flat, seed: 7, skill: 1, pace: 0.75 })   // lane H6 fix 12: about 35 mph in the tutorial (the default 0.4 drove it at 22 to 29)
      this._ap.locate(p)
    }
    f.__pt = true; ad._start = f
  }
  const end = () => pt.line?.[pt.line.length - 1]
  const dEnd = () => { const e = end(), p = window.__vs.position; return e ? Math.hypot(e.x - p.x, e.z - p.z) : Infinity }
  pt.lineDrive = async (dry, seat) => {   // dry (run 4 fix 1): ask only, touch nothing; seat: onto the line 40 m on, not driven from here
    const keep0 = [pt.line, pt.lineSrc]
    const g = window.__gps?.(); if (!g?.segments) return { ok: false, why: 'no line' }
    const r = bakeRoute(g.segments); if (!r || r.n < 2) return { ok: false, why: 'the line is too short' }
    pt.line = Array.from({ length: r.n }, (_, i) => ({ x: r.px[i], y: r.py[i], z: r.pz[i] })); pt.lineSrc = g
    if (dEnd() < 40) { pt.line = null; return { ok: false, why: 'already at the line\'s end' } }
    if (dry) { [pt.line, pt.lineSrc] = keep0; return { ok: true } }
    const q = window.__vs.quaternion   // run 12-20T23-16-57 fix 4: the line runs back past the truck: seated facing along it at once
    const fwd = { x: -2 * (q.x * q.z + q.w * q.y), z: -(1 - 2 * (q.x * q.x + q.y * q.y)) }
    if (seat || lineReversed(pt.line, window.__vs.position, fwd) || lineBehind(pt.line, window.__vs.position, fwd)) return { ok: await pt.reseatLine(), why: AD().status, reversed: !seat }
    install(); const ad = AD(); if (ad.on) ad.setOn(false)
    ad.setOn(true)
    if (!ad.on) pt.line = null
    return { ok: ad.on, why: ad.status, len: Math.round(r.length) }
  }
  if (!window.__tp0) { window.__tp0 = window.__teleport; window.__teleport = (x, z, h, d = 0, ...r) => { window.__ptSeatAt = Date.now(); return window.__tp0(x, z, h, d, ...r) } }   // run 3 fix 15: every seat is stamped; 12-22 fix 1: and at ride height (the pack is aboard from the tutorial on)
  // 12-22 blind spot 12: every seat flashed "spawn point set" over the frame (32 of 336): the harness's words, not the game's, so the element never shows here
  { const st = document.createElement('style'); st.textContent = '#spawn-toast { display: none !important }'; document.head.append(st) }
  // 12-22 fix 11: is the ground built under and around the truck (100 m, eight ways)? A frame before that showed the truck in empty sky. 12 s after the seat it is no longer waited for.
  pt.ground = () => { const T = window.__terrain?.(), p = window.__vs?.position; if (!T || !p || Date.now() - (window.__ptSeatAt ?? 0) > 12000) return true
    for (let a = 0; a < 8; a++) if (!T.hasChunkAt(p.x + 100 * Math.cos(a * Math.PI / 4), p.z + 100 * Math.sin(a * Math.PI / 4))) return false
    return T.hasChunkAt(p.x, p.z) }
  pt.padPrompt = () => shown('poi-prompt') ? tx(byId('poi-prompt')) : null   // run 12-20T23-16-57 fix 1: read without read()'s side effects (sounds, damage)
  pt.lineStop = () => { pt.line = null; if (AD()?.on) AD().setOn(false) }
  pt.lineState = () => pt.line && { on: AD().on, status: AD().status, toEnd: Math.round(dEnd()), same: window.__gps?.() === pt.lineSrc }
  // Assists: the moves a player makes that the Driving AI cannot (each one is logged by the harness).
  const tp = async (x, z, h) => { await window.__teleport(x, z, h); await wait(1500) }
  const near = (list, x, z) => list.reduce((b, q) => !b || Math.hypot(q.x - x, q.z - z) < Math.hypot(b.x - x, b.z - z) ? q : b, null)
  pt.seatPlace = async () => {   // into the marked spot of the place the line ends at (or the truck is at)
    const p = end() ?? window.__vs.position, q = near(window.__poi().list().filter(q => q.park && !q.hidden), p.x, p.z)
    if (!q || Math.hypot(q.x - p.x, q.z - p.z) > 120) return null
    pt.lineStop(); const s = window.__towSeat({ ...q, pumpZones: null }); await tp(s.x, s.z, s.heading); return q.type   // the storefront's marked bay, not a pump
  }
  pt.reseatLine = async () => {   // back onto the line, 40 m on from its nearest point
    const L = pt.line, p = window.__vs.position; if (!L) return false
    let k = 0; L.forEach((q, i) => { if (Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(L[k].x - p.x, L[k].z - p.z)) k = i })
    let s = 0, j = k; while (j < L.length - 2 && s < 40) { s += Math.hypot(L[j + 1].x - L[j].x, L[j + 1].z - L[j].z); j++ }
    const a = L[j], b = L[Math.min(L.length - 1, j + 1)]
    const keep = L; pt.lineStop(); await tp(a.x, a.z, Math.atan2(-(b.x - a.x), -(b.z - a.z))); pt.line = keep
    install(); AD().setOn(true); return AD().on
  }
  pt.toPump = async () => {   // onto a pump lane of the station the objective names (lane H4: never just the one nearest the truck), and only once the truck is there
    const p = window.__vs.position, id = window.__worstDay().pump?.id, q = window.__poi().list().find(q => q.id === id && q.pumpZones?.length)
    if (!q || Math.hypot(q.x - p.x, q.z - p.z) > ${PUMP_REACH_M}) return false; pt.lineStop(); const s = window.__towSeat(q); await tp(s.x, s.z, s.heading); return true
  }
  pt.toQuest = async () => {   // 3 m out from the marked thing toward the road, nose on it
    const k = window.__tutorial?.()?.pack; if (!k) return false
    const nr = window.__roadSys().queryNearest(k.x, k.z, 200), r = nr?.point ?? { x: k.x + 10, z: k.z }
    const h = Math.atan2(r.x - k.x, r.z - k.z); await tp(k.x + 3 * Math.sin(h), k.z + 3 * Math.cos(h), h); return true
  }
  pt.toCampsite = async () => {   // a flat site in the camping area, graded as the camp's own prompt grades it (camp.js evaluate)
    const book = window.__lowsWrap ?? (f => f), C0 = window.__campSys(), R0 = window.__roadSys(), C = { evaluate: book(C0.evaluate.bind(C0)) }, R = { queryNearest: book(R0.queryNearest.bind(R0)) }, d = window.__tutorial?.()?.camp ?? window.__vs.position
    const seen = new Set(), sites = []; let ns = 0   // lane H4: every flat site within 300 m, the best vibe first (the first that passed scored 26 % twice)
    for (let r = 0; r <= 300; r += 12) for (let a = 0; a < 6.28; a += r ? 12 / r : 7) {
      if (++ns % 20 === 0) await wait(0)
      const nr = R.queryNearest(d.x + r * Math.cos(a), d.z + r * Math.sin(a), 30); if (!nr?.point) continue
      const k = Math.round(nr.point.x / 12) + ',' + Math.round(nr.point.z / 12); if (seen.has(k)) continue; seen.add(k)
      const g = C.evaluate(nr.point.x, nr.point.z)
      if (g.inZone && g.withinTether && g.flat && g.pad) sites.push({ nr, vibe: g.vibe })
    }
    sites.sort((a, b) => b.vibe - a.vibe)
    for (const { nr } of sites.slice(0, 6)) {
      await tp(nr.point.x, nr.point.z, Math.atan2(-nr.tangent.x, -nr.tangent.z))
      const v = window.__vs.position, h = C.evaluate(v.x, v.z)
      if (h.inZone && h.withinTether && h.flat && h.pad) return { sites: sites.length, best: Math.round(sites[0].vibe * 100), worst: Math.round(sites.at(-1).vibe * 100), took: Math.round(h.vibe * 100) }
    }
    return null
  }
  return true
})()`

// One playtest per world: its package folder, its timeline, its frames. attach() binds a boot's CDP client.
function ptSession (out) {
  mkdirSync(join(out, 'frames'), { recursive: true }); mkdirSync(join(out, '_withheld'), { recursive: true })
  writeFileSync(join(out, 'store.md'), 'A game where you drive a truck around.\n')
  const tl = createTimeline({ write: l => appendFileSync(join(out, 'timeline.jsonl'), l + '\n') })
  const tally = { hiddenKnowledge: 0, assists: 0, stuckS: 0, tutorialS: null, tutorialHow: null, tutorialKm: 0, tutorialDriveS: 0, km: 0, driveS: 0 }   // km: driven while the harness reads (a teleport's jump is not)
  const sayT = {}   // lane H5: the toast's key (sayKey)
  let client = null, js = null, prev = null, lastObs = 0, lastFrame = 0, loadAt = null, widthOk = null, got = ''
  const hkSeen = new Set()
  const shot = async (why, S, extra = {}) => {
    if (why === 'toast') await sleep(300)   // run 5g fix 13: a toast is caught fading in and read as faint: the picture is taken once it is up
    const f = tl.frameName()
    if (!FILM) { lastFrame = Date.now(); return }
    try {
      const take = async () => Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70, ...FRAME_CLIP() })).result.data, 'base64')
      let buf = await take()
      if (flatFrame(buf.length)) {   // 12-22 fix 12: six black frames went to the readers unremarked: once more a second later, and the line says which it was
        await sleep(1000); buf = await take()
        extra.flat = flatFrame(buf.length) ? 'black or blank, and still so 1 s later' : 'the first take was black or blank; this is the second, 1 s later'
      }
      writeFileSync(join(out, f), buf)
      if (widthOk === null) {   // the JPEG's width, from its SOF marker: the package promises 960 px
        for (let i = 2; i < buf.length - 9; i++) if (buf[i] === 0xff && (buf[i + 1] === 0xc0 || buf[i + 1] === 0xc2)) { widthOk = buf.readUInt16BE(i + 7); break }
        if (widthOk !== 960) console.log(`   playtest: frames are ${widthOk} px wide, not 960 (pass --window=960,600)`)
      }
    } catch (e) { extra.shotFailed = String(e.message).slice(0, 120) }
    lastFrame = Date.now()
    tl.line({ ev: 'frame', frame: f, why, ...extra }, S ?? prev)
  }
  return {
    tl, tally,
    attach (c, j) { client = c; js = j; prev = null },
    // Each read: the sounds onto the timeline, the load span, and a frame when the screen changed or 15 s went by.
    async observe (S) {
      if (S.sounds?.length) tl.sound(S.sounds)
      const say = sayKey(S, sayT)
      if (say) {   // lane H5: "turn on your headlights with L": framed, then pressed (the tunnels were black on film)
        await shot('toast', S); const k = keyOf(say)
        for (const type of ['keyDown', 'keyUp']) { await client.cmd('Input.dispatchKeyEvent', { type, key: k.key, code: k.code, windowsVirtualKeyCode: k.vk }); await sleep(80) }
        tl.input(inWords({ do: 'key', label: say })); tl.line({ ev: 'input', why: 'the toast names this key: ' + (S.say?.text ?? '') }, S)
      }
      if (S.pos && prev?.pos) { const d = Math.hypot(S.pos[0] - prev.pos[0], S.pos[1] - prev.pos[1]); if (d < 60) tally.km += d / 1000; tally.driveS += driveStep(d, (Date.now() - lastObs) / 1000) }
      lastObs = Date.now()
      if (S.marks.dlg && S.marks.dlg !== prev?.marks.dlg && /Ring ring ring/.test(S.dlg.text)) tl.sound(['phone ring (synthesized)'])
      if (S.loading && loadAt === null) loadAt = Date.now()
      if (!S.loading && loadAt !== null) { tl.line({ ev: 'span', span: 'load', s: +((Date.now() - loadAt) / 1000).toFixed(1) }, S); loadAt = null }
      const why = S.dmg?.length ? 'damage: ' + S.dmg.join(', ') : frameWhy(prev?.marks, S.marks) ?? (Date.now() - lastFrame >= 15000 ? 'every 15 s' : null)
      if (why && seatHolds(S, prev)) return   // run 12-20T23-16-57 fix 6: a typed card is framed even so; run 3 fix 15: no frame in the 2 s after a seat (the "spawn point set" toast, "Wrong way"); prev stays, so a real change is framed once it has passed
      if (why === 'screens' && S.result) { prev = S; return }   // run 5h fix 6: the result card's own frame is taken 2 s on (heldFrame / the tutorial's); the one on its first frame is mid-animation (blank rows)
      if (why && frameWaits(S)) return   // run 4 fix 14: a card still typing out is not framed ("Pull"); prev stays, so the change is framed once it has typed
      prev = S
      if (why) {   // lane H6 fix 2: a picture asked for is acknowledged once it is on disk, and a result card's says so when the card is not up
        await shot(why, S, S.want !== got && /^the result card/.test(S.want) && !S.result ? { cardMissing: true } : {})
        if (S.want !== got) { got = S.want; await js(`window.__pt.got = ${JSON.stringify(got)}`).catch(() => {}) }
      }
      if (why) await globalThis.__cardHook?.(client, S, why)   // FEAT-403 s8: test/feat403-card-shots.mjs measures each card moment at every UI size
    },
    async input (a, S) { tl.input(inWords(a)); tl.line({ ev: 'input', why: a.why }, S ?? prev) },
    async hidden (what, why, S) {   // once per what: a finding, not a counter
      if (hkSeen.has(what)) return; hkSeen.add(what); tally.hiddenKnowledge++
      for (let i = 0; i < 8 && S && frameWaits(S); i++) { await sleep(500); S = (await js('window.__pt.read()').catch(() => null)) ?? S }   // run 5g fix 19: not while a card is still typing ("Pull over and park" with an empty key box)
      await shot('hiddenKnowledge', S, { ev: 'hiddenKnowledge', what, need: why })
    },
    async assist (what, why, S) { tally.assists++; tl.input(`(harness) ${what}`); tl.line({ ev: 'assist', what, why }, S ?? prev) },
    span (kind, s, S) { tl.line({ ev: 'span', span: kind, s: +s.toFixed(1) }, S ?? prev) },
  }
}

/** The title screen to free roam, through the UI. Returns 'free', or 'time' when the run's time ran out first. */
async function ptTutorial (client, ctl, pt, end) {
  const { js } = ctl
  const press = async (label, ms = 120) => {
    const k = keyOf(label === 'Escape' ? 'Esc' : label) ?? keyOf('Enter')
    await client.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk })
    await sleep(ms); await client.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk })
  }
  // A key the screen never showed is hidden knowledge (Enter on a card that says "press any key" is not).
  const seen = { caps: new Set(), strings: new Set() }   // run 12-20T23-16-57 fix 3: the keys and strings shown this session
  const named = (label, S) => keyNamed(label, S, seen)
  const keyFor = async (label, S, ms, what) => { if (!named(label, S)) await pt.hidden(what ?? `the ${label} key`, `pressed ${label}; no keycap on screen names it`, S); await press(label, ms) }
  const look = async () => { try { const S2 = await js('window.__pt.read()'); await pt.observe(S2); return S2 } catch { return null } }
  // 12-22 fix 5: a card that turns on any key takes every key, the brake too: turned first, page by page, frames going on. While the Driving AI is on it goes on steering.
  // Lane H4: each one read first (stillReading; it was 13 cards in 34 s), but at once while the truck rolls with nobody steering.
  const turnCards = async () => {
    for (let i = 0; i < 400; i++) {
      const S2 = await look(); if (!cardTurns(S2?.dlg)) return
      if (S2.dlg.typed && !stillReading(S2.dlg, S2.v > 1.2 && !(await js('window.__pt.lineState()'))?.on)) { await press('Enter'); await pt.input({ do: 'key', label: 'Enter', why: 'the card turns on any key: turned before the brake, which it would swallow' }, S2) }
      await sleep(700)
    }
  }
  const holdUntil = async (label, ok, maxMs) => {
    const k = keyOf(label), send = type => client.cmd('Input.dispatchKeyEvent', { type, key: k.key, code: k.code, windowsVirtualKeyCode: k.vk })
    await send('keyDown')
    for (let end1 = Date.now() + maxMs, n = 1; Date.now() < end1 && !await ok(); n++) {
      await sleep(200)
      if (n % 4) continue
      const S2 = await look()
      if (cardTurns(S2?.dlg)) { await send('keyUp'); await turnCards(); await send('keyDown') }   // a card came up under the hold (the phone)
    }
    await sleep(250); await send('keyUp')
  }
  // A full stop and a fresh pull of the handbrake (a latched brake from a seat is no pull): the smoke's park().
  const parkNow = async S => {
    await turnCards()
    if (S.parked) { await keyFor('Space', S, 120, 'Space is the handbrake'); await sleep(500) }
    const speed = () => js('window.__vs.velocity.length()')
    if (await speed() > 1.2) {   // S brakes to a crawl, then Space latches (held on a slope a locked rear axle slides)
      if (!named('S', S)) await pt.hidden('the S key brakes', 'braked with S; no keycap on screen names it', S)
      await holdUntil('S', async () => await speed() <= 1.2, 15000)
    }
    if (!named('Space', S)) await pt.hidden('Space is the handbrake', 'set the handbrake with Space; no keycap on screen names it', S)
    await holdUntil('Space', async () => await speed() <= 0.5, 30000)
    if (!await js('!!window.__vs.parked')) await press('Space')
    await sleep(400); return await js('!!window.__vs.parked')
  }
  // Held until the screen answers (the card turns, the prompt goes), at most 6 s; M is the skip's 1.3 s.
  const holdKey = async (label, S) => {
    if (!named(label, S)) await pt.hidden(`the ${label} key`, `held ${label}; no keycap on screen names it`, S)
    // The screen's answer: the card turned or closed, or the engine runs (the tach). NOT "cranking": that is the starter turning,
    // and letting go then aborts the crank (src/ignition.js); the 5 min shakedown let go there and the engine never caught.
    const k = keyOf(label), look = 'document.getElementById("dlg-text")?.textContent + "|" + document.getElementById("dialogue-panel")?.style.display + "|" + (window.__vs?.ignition?.state === "running")'
    const s0 = await js(look), h0 = Date.now()
    await client.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk })
    while (!holdDone(label, Date.now() - h0, s0, await js(look))) await sleep(200)
    await client.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk })
  }
  // Run 12-20T23-16-57 fix 1: off a shop's or a house's pad by hand, as a person drives off: the engine on (I), the handbrake off,
  // W until the pad's prompt goes (4 s at most). The Driving AI holds the handbrake while it cranks and at a standstill, and on the
  // pad that pull reopened the card: 20 rounds of "Esc back" + drive at the tire shop, 20 of "Space leave" at Mom's.
  const rollOff = async S => {
    if (!await js('window.__vs.ignition?.state === "running"')) { await holdKey('I', S); await pt.input({ do: 'hold', label: 'I', why: 'the engine off on the pad: started it to drive off' }, S) }
    if (await js('!!window.__vs.parked')) { await keyFor('Space', S, 120, 'Space is the handbrake'); await sleep(400) }
    if (!named('W', S)) await pt.hidden('the W key', 'held W; no keycap on screen names it', S)
    const k = keyOf('W'), t0 = Date.now()
    await client.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk })
    while (Date.now() - t0 < 4000 && onPad(await js('window.__pt.padPrompt()'))) await sleep(200)
    await sleep(300); await client.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk })
    await pt.input({ do: 'hold', label: 'W', why: `drove off the pad (${S.prompt}) before the Driving AI took over` }, S)
  }
  // FEAT-400 run-2 fixes 2 and 3: the marked spot, where the truck stands or the line ends (the Driving AI cannot steer into a parking box).
  // DEC-835: the pump stays shut until mom's call has paid the $3 (DEC-804), so an early truck waits for her. The seat lands parked, and that opens the pump: a second
  // pull let the brake off before the fill ("Not yet, honey"), so the brake is pulled only when no pump came up.
  const pumpHere = async S => {
    for (let t = Date.now() + 40000; Date.now() < t && await js('window.__worstDay().pumpsShut'); await sleep(500)) await look()
    const ok = await js('window.__pt.toPump()')
    if (ok) { await pt.assist('pulled up at a pump', 'the objective says to; the Driving AI cannot steer into a pump lane', S); if (!await js('document.getElementById("pump-display").classList.contains("on")')) await parkNow(await look() ?? S) }
    return ok
  }
  const seatHere = async (S, at) => {
    if (S.tut?.stop === 'pump') return pumpHere(S)   // lane H4: the station's pump, not its storefront bay first
    const place = await js('window.__pt.seatPlace()')
    if (place) { pt.tally.seats = (pt.tally.seats ?? 0) + 1; await pt.assist(`put the truck in the marked spot at the ${place}`, `${at}; the Driving AI cannot steer into a parking box`, S); await parkNow(S)
      await sleep(2300); await js('window.__pt.want = "the first card after the arrival #" + (window.__ptArr = (window.__ptArr ?? 0) + 1)'); await sleep(1300) }   // run 5g fix 20: the seat's 2 s no-frame window swallowed the arrival card (Mom's $5 line, Larry at 2 / 5): framed explicitly once it has passed
    return place
  }
  const clickSeen = new Set(), tried = new Map(), driveTries = new Map(), done = new Set()   // done: once-only moves, kept when a screen's tries are forgotten (run 4 fix 3)
  const loop = {}   // 12-20: the loop guard's state (loopGuard)
  let sig = '', stuckAt = null, retried = 0, drive = null, skips = 0, freeAt = null, stallReseats = 0
  const endStall = S => { if (stuckAt) pt.span('stuck', closeStall(pt.tally, stuckAt), S); stuckAt = null }
  const t0 = Date.now()
  await js('window.__pt.lineStop()')
  let keyOpened = null, framedResult = false, skipped = false
  const preZ = new Set(), preEsc = new Set()
  let disarmPending = false   // run 4 fix 10: Z is ignored while the tent row is hidden (the skip lands at a POI), so it waits for the row instead of pressing at once
  // run 5b fix 2: no return while the disarm waits (67 frames of "no camping here"): bounded drain, DISARM_WAIT_MS for the tent row (run 5j item 9: 3 s, was 20: 26 s idle at Larry's), then it is logged and left
  const drainDisarm = async () => {
    pt.tally.tutEndMs ??= Date.now()   // run 5j item 14: the tutorial ended here, not after the disarm's wait
    for (let t0d = Date.now(); disarmPending && Date.now() - t0d < DISARM_WAIT_MS; await sleep(500)) {
      let S; try { S = await js('window.__pt.read()') } catch { continue }
      const d = disarmStep(disarmPending, S); if (d !== 'wait') disarmPending = false
      if (d === 'press') { await press('z', 120); await pt.input({ do: 'key', label: 'z', why: 'the camp hunt the skip left armed: off' }, S) }
    }
    if (disarmPending) { disarmPending = false; pt.tl.line({ ev: 'stuck', why: `the camp hunt was not disarmed in the tutorial return (no tent row in ${DISARM_WAIT_MS / 1000} s): the free-roam tick retries it` }, null) }
  }
  const disarmCamp = async () => { disarmPending = true }   // run 3 fix 13: Z is a toggle; the skip leaves the camp hunt armed (the box sat on 100 later frames)
  while (Date.now() < end) {
    await sleep(500)
    let S
    try { S = withBtnSig(await js('window.__pt.read()')) } catch (e) { console.log(`   playtest: the screen read threw: ${String(e.message).slice(0, 160)}`); await sleep(2000); continue }
    await pt.observe(S); noteSeen(seen, S)
    { const d = disarmStep(disarmPending, S); if (d !== 'wait') disarmPending = false; if (d === 'press') { await press('z', 120); await pt.input({ do: 'key', label: 'z', why: 'the camp hunt the skip left armed: off' }, S); continue } }
    if (!S.result) framedResult = false
    else if (!framedResult) { framedResult = true; await sleep(2000); await js('window.__pt.want = "the result card #t" + (++window.__ptRes || (window.__ptRes = 1))'); await sleep(1300); continue }   // run 3 fix 14: the tutorial's result card, framed after its pay lines drew (the page's frame() covers free-roam jobs only)
    if (keyOpened) {   // run 3 fix 12, run 4 fix 2: the card has turned: what its N key opened (the job card) is closed, and nothing else
      const st = stepKeyOpened(keyOpened, S); keyOpened = st.ko
      const cb = st.close && (S.buttons ?? []).find(x => x.act === 'close')
      if (cb && await js(`window.__pt.click(${cb.i})`)) { await pt.input({ do: 'click', text: cb.text }, S); continue }
    }
    if (drive) {   // on the line: stop for any card or screen, a prompt to act on, the place at its end; help the AI when it gives up
      endStall(S)   // 12-22 fix 4: a drive that starts ends the stall; the span ran on through 72 s of driving
      const L = await js('window.__pt.lineState()')
      const left = objectiveLeftM(S.strings)
      const stop = (cardStopsDrive(S.dlg?.live ? null : S.dlg) && !(drive.card && S.dlg.text === drive.card && !(left != null && left < PARK_REACH_M))) || S.tutCard || S.screens.length || S.menus.length || /\bhold\b/i.test(S.toast ?? '') || !L || !L.same
        || ((S.campSite || /\bpark\b/i.test(S.prompt ?? '')) && L.toEnd < 80)   // the place the line ends at (a place passed on the way is not it)
      if (L && L.toEnd < drive.best - 20) { drive.best = L.toEnd; drive.tBest = Date.now() }
      const arrived = L && L.toEnd < 30 && S.v < 0.5, stalled = L && (!L.on || Date.now() - drive.tBest > 90000)
      if (!stop && !stillReading(S.dlg)) { const kp = keyToPress(S.dlg?.live ? null : S.dlg, drive.pressed ??= new Set()); if (kp) { drive.pressed.add(S.dlg.text); await keyFor(kp, S); keyOpened = armKeyOpened(kp, S); await pt.input({ do: 'key', label: kp, why: 'the card names this key: pressed once on the drive (run 5g fix 6)' }, S); continue } }
      if (!stop && !arrived && !stalled) continue
      const at = !L ? '' : arrived ? `the AI stopped ${L.toEnd} m from the line's end` : `the AI ${L.on ? 'made no headway for 90 s' : `stopped (${L.status})`} ${L.toEnd} m from the line's end`
      const reseat = !stop && !(arrived || L.toEnd < 60 || drive.reseats >= 3)
      if (reseat && await js('window.__pt.reseatLine()')) { drive.reseats++; drive.tBest = Date.now(); await pt.assist('put the truck back on the line, 40 m on', at, S); continue }
      pt.span('drive', (Date.now() - drive.t0) / 1000, S)   // lane H4: written where the drive ends, on this screen; after the seat and the cards it printed the old wallet and hour under later lines
      if (stop && drive.card && S.dlg?.text === drive.card && /\bpark\b/i.test(drive.card)) await seatHere(S, `the park card is up with the objective ${left == null ? '?' : Math.round(left)} m off`)   // fix 2: the card stopped the drive before the helper could run
      if (!stop && !reseat) await seatHere(S, at)
      await turnCards()
      await js('window.__pt.lineStop()')
      if (stop && S.v > 1.2) await parkNow(S)   // run 3 fix 5: a card stopped the drive: brake to a stop (the AI off left the truck coasting off the road, twice)
      drive = null
      continue
    }
    if (S.sig !== sig) {
      endStall(S)
      forgetSig([tried, driveTries], sig)   // run 4 fix 3
      sig = S.sig; stuckAt = null; retried = 0
    }
    loopGuard(loop, S, null)
    let a = decide(S, new Set([...(tried.get(sig) ?? []), ...done, ...(loop.banned ?? [])]))
    if (a.do === 'wait') continue
    if (a.do !== 'stuck' && a.do !== 'free' && loopGuard(loop, S, a)) {
      if (a.do === 'drive') {   // run 12-20T23-16-57 fix 2: LOOP_ROUNDS (back, drive) rounds with no progress: back on the line, 40 m on
        if ((await js('window.__pt.lineDrive(false, true)')).ok) {   // seated straight off the pad: never started on it
          drive = { t0: Date.now(), reseats: 1, best: Infinity, tBest: Date.now(), card: null }
          pt.tl.line({ ev: 'stuck', why: `the loop guard: ${inWords(a)} ${LOOP_ROUNDS} rounds with no tutorial progress: reseated on the GPS line` }, S)
          await pt.assist('put the truck back on the line, 40 m on', `the drive ended at once ${LOOP_ROUNDS} times (a card came back each time)`, S); continue
        }
        await js('window.__pt.lineStop()')   // no line to seat on: the drive goes ahead as asked
      } else {
        pt.tl.line({ ev: 'stuck', why: `the loop guard: ${inWords(a)} ${LOOP_MAX} times with no tutorial progress; banned until it comes` }, S)
        a = decide(S, new Set([...(tried.get(sig) ?? []), ...done, ...loop.banned]))
        if (a.do === 'wait') continue
      }
    }
    if (a.do !== 'free' && Date.now() - t0 > 40 * 60000 && skips < 2) {   // the hour's cap on the tutorial: the skip a player has
      skips = 2; for (let i = 0; i < 2; i++) { await press('m', 1300); await sleep(800) }
      await pt.input({ do: 'hold', label: 'M', why: 'the tutorial ran 40 min: skipped it' }, S); await disarmCamp(); skipped = true; continue
    }
    if (a.do !== 'free') freeAt = null
    else if ((freeAt ??= Date.now()) && Date.now() - freeAt > 4000) { await drainDisarm(); return skipped ? 'skipped' : 'free' }   // free roam, settled (no card for 4 s)
    if (a.do === 'free') continue
    if (a.do === 'key' && a.label === 'Enter' && stillReading(S.dlg)) continue   // reading it
    if (a.do === 'stuck') {
      stuckAt ??= Date.now()
      const s = (Date.now() - stuckAt) / 1000
      // A card or a ringed control on screen that the harness could not make work is the HARNESS's failure, not the game's:
      // a `stuck` line, and its ways are tried again (twice, 15 s apart) as a player would. Only a screen that asks nothing
      // at all is hidden knowledge.
      const asked = S.dlg || S.rings?.some(r => !r.hint) || S.prompt
      if (s > 15 && retried < 2 && asked) { retried++; tried.delete(sig); closeStall(pt.tally, stuckAt); stuckAt = null; pt.tl.line({ ev: 'stuck', why: `${a.why}; trying again (${retried})` }, S); continue }
      if (s > 20 && !asked) await pt.hidden(`what to do next (the screen: ${S.strings.slice(-3).join(' / ').slice(0, 120)})`, `${a.why}; ${Math.round(s)} s with nothing on screen to act on`, S)
      // A stall is not the end of the tutorial (FEAT-400): the truck goes back on the GPS line and the lesson carries on, four times at most;
      // the skip prompt ("hold M to skip tutorial") is the last resort and is logged as a stuck finding.
      if (s > 120 || Date.now() - t0 > 35 * 60000) {
        if (stallAction(S.gps, stallReseats, 4, !drivingStall(S)) === 'reseat') {   // run 5h fix 1, 12-20: never with a screen or menu up (the seat shuts it)
          stallReseats++; pt.tally.reseats = (pt.tally.reseats ?? 0) + 1
          const r = await js('window.__pt.lineDrive()')
          if (r.ok && await js('window.__pt.reseatLine()')) {
            drive = { t0: Date.now(), reseats: 1, best: Infinity, tBest: Date.now(), card: null }; tried.delete(sig); closeStall(pt.tally, stuckAt); stuckAt = null   // run 4 fix 13: the whole span counts
            pt.tl.line({ ev: 'stuck', why: `${a.why}; ${Math.round(s)} s stalled: reseated on the GPS line (${stallReseats} of 4)` }, S)
            await pt.assist('put the truck back on the line, 40 m on', `stalled ${Math.round(s)} s on a screen the harness could not act on`, S); continue
          }
          await js('window.__pt.lineStop()')
          // fix 3: at the line's end the line refuses ("already at the line's end"): the marked spot is the way on, not the skip
          if (!r.ok && /already/.test(r.why ?? '') && await seatHere(S, `stalled ${Math.round(s)} s at the line's end`)) { closeStall(pt.tally, stuckAt); stuckAt = null; tried.delete(sig); continue }
          if (stallReseats < 4) { await sleep(1500); continue }   // run 5b: a failed reseat uses the next one; the skip only when all four are spent (it skipped with 2 of 4 left)
        }
        { const ps = preSkipStep(S, preZ.has(sig), preEsc.has(sig))   // run 5g fixes 17, 21: Z if the hunt is lit, Esc, and the card again, once per screen, before the skip
          if (ps !== 'skip') { (ps === 'z' ? preZ : preEsc).add(sig); await press(ps === 'z' ? 'z' : 'Escape', 120); await pt.input({ do: 'key', label: ps === 'z' ? 'z' : 'Esc', why: `stalled ${Math.round(s)} s: ${ps === 'z' ? 'the camp hunt off' : 'Esc once'}, then the card again, before the skip` }, S); tried.delete(sig); await sleep(1500); continue } }
        if (skips++ > 3) { await drainDisarm(); return 'stuck' }
        pt.tl.line({ ev: 'stuck', why: `${a.why}; ${Math.round(s)} s stalled, ${stallReseats} reseats spent: the skip, as a last resort` }, S)
        const sees = S.strings.some(x => /hold M.* to skip/i.test(x))
        if (!sees) await pt.hidden('that holding M skips the tutorial', 'no skip prompt on screen', S)
        for (let i = 0; i < 2; i++) { await press('m', 1300); await sleep(800) }
        await pt.input({ do: 'hold', label: 'M', why: 'stuck in the tutorial: skipped it' }, S)
        await disarmCamp(); skipped = true
        closeStall(pt.tally, stuckAt); stuckAt = Date.now()
      }
      continue
    }
    if (a.what === 'campsite') done.add(a.key)
    if (!tried.has(sig)) tried.set(sig, new Set())
    tried.get(sig).add(a.key ?? `${a.do}:${a.label ?? ''}`)
    // Do it.
    if (a.do === 'click') {
      if (!await js(`window.__pt.click(${a.i})`)) continue
      await sleep(700); const S2 = withBtnSig(await js('window.__pt.read()').catch(() => null))   // run 5c fix 10: the screen did not change: once more at once, not after the 15 s retry
      if (S2 && clickAgain(S.sig, S2.sig, a.i, clickSeen)) await js(`window.__pt.click(${a.i})`)
    }
    else if (a.do === 'key') { await keyFor(a.label, S); if (!/^(Enter|Space|Esc.*)$/i.test(a.label)) keyOpened = armKeyOpened(a.label, S) }
    else if (a.do === 'hold') await holdKey(a.label, S)
    else if (a.do === 'walk') {
      const on = () => js(`window.__pt.selOn(${a.i ?? -1})`)
      for (let k = 0; k < 40 && !await on(); k++) { await press(k < 20 ? '↓' : '↑'); await sleep(150) }
      if (!await on()) { a.why += ' (40 presses never reached it)'; pt.tl.line({ ev: 'diag', what: `the walk never reached "${a.text}"`, map: await js('window.__pt.mapState()') }, S) }
      else if (a.i != null && a.press) await press('Enter')   // a card's control: walked to, then pressed (menu-nav presses the highlight)
    } else if (a.do === 'mappoint') {   // the mouse on it where it shows; off the sheet or under a card, a step of the arrows toward it brings it in
      let at
      for (let i = 0; i < 20 && (at = await js(`window.__pt.mapSpot(${JSON.stringify(a.spot)})`)) && !at.up; i++) {
        if (at.on) await client.cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y, button: 'none', clickCount: 0 })
        else await press(at.key)
        await sleep(250)
      }
      if (at?.up) await sleep(2000)   // its card is read
      else { a.why += ' (never reached it)'; pt.tl.line({ ev: 'diag', what: `the map never came to ${a.text}`, map: await js('window.__pt.mapState()') }, S) }
    } else if (a.do === 'mapclick') {
      pt.tl.line({ ev: 'diag', what: 'N on the picked place dropped no pin', map: await js('window.__pt.mapState()') }, S)
      const at = await js('window.__pt.mapAt()')
      if (at) for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await client.cmd('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 })
    } else if (a.do === 'slide') { if (!await js(`window.__pt.slide(${a.i}, ${JSON.stringify(a.target)})`)) a.why += ' (the target never showed)' }
    else if (a.do === 'fill') {   // hold F until the tank level (a number: the pump's digit wheels are constant text, run 3 fix 2) stops rising for 3 s, or the card turns
      if (!named('F', S)) await pt.hidden('the F key fills the tank', 'held F at the pump; no keycap on screen names it', S)
      const k = keyOf('F')
      await client.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk })
      const gal = () => js('window.__vs.fuel.gal'), card = () => js('document.getElementById("dlg-text")?.textContent ?? ""')
      let g = await gal(), c0 = await card(), still = 0
      for (let i = 0; i < 120 && still < 6; i++) { await sleep(500); const g1 = await gal(); still = g1 > g + 1e-4 ? 0 : still + 1; g = g1; if (i > 1 && await card() !== c0) break }
      await client.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk })
    } else if (a.do === 'park') {
      if (!await parkNow(S)) pt.tl.line({ ev: 'stuck', why: 'the handbrake did not hold after the pull (parked reads false)' }, S)   // run 4 fix 6
    } else if (a.do === 'drive') {
      const { r } = await driveFirst({ parked: S.parked, ask: () => js('window.__pt.lineDrive(true)'),   // run 4 fix 1: ask the line before the handbrake goes
        release: async () => { if (!await js('!!window.__vs.parked')) return; await keyFor('Space', S, 120, 'Space is the handbrake'); await sleep(400) },   // run 5b: read the brake LIVE: a stale parked=true tapped Space on a free truck, which pulled it at the pump and reopened the face
        start: async () => { if (onPad(S.prompt)) await rollOff(S); return js('window.__pt.lineDrive()') } })
      if (!r.ok) {
        a.why += ` (not driven: ${r.why})`; await pt.input(a, S)
        // fixes 2 and 3; 12-20: with no card too (runs 5-6: "take the pack" at Larry's after the job, 2 min stalled before this seat)
        if (/already/.test(r.why ?? '') && (!S.dlg || S.dlg.live || /\bpark\b/i.test(S.dlg.text ?? ''))) await seatHere(S, S.dlg ? 'a park card at the line\'s end' : 'at the line\'s end with nothing asked')
        continue
      }
      drive = { t0: Date.now(), reseats: 0, best: Infinity, tBest: Date.now(), card: /\bpark\b/i.test(S.dlg?.text ?? '') ? S.dlg.text : null }   // a park card stays up while the line is driven to its end
      if ((driveTries.get(sig) ?? 0) < 4) { driveTries.set(sig, (driveTries.get(sig) ?? 0) + 1); tried.get(sig)?.delete(a.key) }   // FEAT-400: "drive" may be tried again on this screen (a parked-short truck rolls on), four times at most
      if (r.reversed) { drive.reseats = 1; await pt.assist('put the truck on the line facing along it, 40 m on', 'the line runs back past the truck or lies behind it; the Driving AI cannot turn round', S) }
      await pt.assist('drove along the GPS line (the game\'s Driving AI)', 'the line on the road says where to go; the harness does not steer by hand', S)
      if (leavePumpBySeat(S) && await js('window.__pt.reseatLine()')) await pt.assist('put the truck on the line 40 m on, out of the pump lane', 'the Driving AI\'s start in a pump lane reopens the pump (run 5c)', S)
      continue
    } else if (a.do === 'assist') {
      if (a.what === 'quest') { if (await js('window.__pt.toQuest()')) await pt.assist('drove up to the marked pack', 'the quest mark shows it; the Driving AI only follows roads', S) }
      else if (a.what === 'pump') await pumpHere(S)
      else {
        const site = await js('window.__pt.toCampsite()'); if (!site) continue
        pt.tl.line({ ev: 'diag', what: `flat campsites within 300 m: ${site.sites}, vibe ${site.worst} to ${site.best} %; took ${site.took} %` }, S)
        await pt.hidden('where a flat campsite is', 'the vibe bar grades only the spot the truck is on; the harness searched the camping area', S)
        await pt.assist('drove to a flat campsite', 'the camp hunt is not driven', S)
        // run 4 fix 6: no pull here (Katie's cards were up and Space turned one, the truck rolled back): the cards turn, then the camp
        // box's own prompt (read since fix 5) parks it, and the park action checks `parked`
      }
      continue
    }
    await pt.input(a, S)
    await sleep(600)   // the game's answer, before the next read
  }
  return 'time'
}

// Free roam under --playtest: the screen read twice a second (frames, sounds, spans) while the page's chores play.
async function ptIdle (js, pt, ms) { const t = Date.now() + ms; while (Date.now() < t) { await sleep(500); try { await pt.observe(await js('window.__pt.read()')) } catch {} } }
const jobWords = j => (j.family === 'papers' ? (j.k === 'take' ? `took Larry's paper route [travel-free to it]: ${j.km} km` : `finished the paper route, $${j.payout} + $${j.tip} for the throws`) : j.k === 'take' ? `took a job at the ${j.poi} [travel-free to it]: ${j.family}, ${j.km} km, pays $${j.payBase}-$${j.payMax} (read every offer card; a plain job first, then one freight, one demolition and one pickup job a run, then a deed-offering one, then the best pay per km)`
  : j.k === 'done' ? `${j.family === 'demolition' ? 'knocked them all down' : 'delivered it'}, $${j.payout}${j.tip ? ` + $${j.tip} tip` : ''}` : `a job failed: ${j.why}`) + (j.fast ? ` [driven by the FAST preset (--fastjob=${FASTJOB}), not the standard driver: run 3 fix 19]` : '')

// --lows: the same window in free roam, a random seed typed into the game's own setup page, driven by the game's Driving AI (re-seated by it when stuck).
async function freeRoam (client, js, port) {
  const seed = ROAM_ONLY && arg('seed') ? +arg('seed') : randomInt(1, 2 ** 31), up = async (what, e, ms) => { if (!await until(() => js(e), ms, 250)) throw new Error('never came up: ' + what) }
  await sleep(2000)
  await client.cmd('Page.navigate', { url: `http://localhost:${port}/index.html?prof=1&hitch=${HITCH}` })
  await up('the title', '!!document.getElementById("mm-new") && window.__rsReady === true && !!window.__lows', 90000)
  await js(`window.__settings.frameCap = ${CAP}; document.getElementById("mm-new").click()`)
  for (let i = 0; i < 4 && !/free roam/.test(await js('document.querySelector("[data-key=gameMode] .sel-val").textContent')); i++) await js('document.querySelector("[data-key=gameMode] .sel-next").click()')
  await js(`document.getElementById("su-seed").value = "${seed}"; document.getElementById("su-start").click()`)
  await up('free roam', 'getComputedStyle(document.getElementById("main-menu")).display === "none" && !document.body.classList.contains("stage-on")', 120000)
  await js(`(() => { const a = window.__autoDrive, tp = window.__teleport; window.__teleport = (...r) => { window.__ptSeatAt = Date.now(); return tp(...r) }; window.__ptSeatAt = Date.now()
    a.resetWhenStuck = true; a.pace = 0.75; const h = a._h.teleport; a._h.teleport = (...r) => { window.__ptSeatAt = Date.now(); return h(...r) }; a.setOn(true); window.__lows.roam = true })()`)
  if (has('f11')) {   // PERF-63: the page takes the fullscreen itself (the window's own --start-fullscreen is the browser's). Asked for directly, as a user gesture:
    // an F11 key sent over CDP never reached the game's handler in a real Windows window (PC runs 13 and 14), so this proves the mechanism, not the key.
    await client.cmd('Page.bringToFront')   // PC run 21: 'refused: TypeError: not granted' with focus false (the window was never the foreground one)
    const fs = await client.cmd('Runtime.evaluate', { expression: 'document.documentElement.requestFullscreen().then(() => "taken", e => "refused: " + e)', userGesture: true, awaitPromise: true, returnByValue: true })
    console.log(`   --f11: ${fs?.result?.result?.value ?? fs?.result?.value ?? JSON.stringify(fs)} · fullscreenElement ${await js('document.fullscreenElement ? document.fullscreenElement.tagName : "none"')} · focus ${await js('document.hasFocus()')} · visibility ${await js('document.visibilityState')}`)
    await up('the page as the fullscreen element', 'document.fullscreenElement === document.documentElement', 10000)
  }
  console.log(`   free roam: seed ${seed}, ${ROAM} min`); if (lowsNow) lowsNow.meta.roamSeed = seed
  // --trace: the seat's own cold build is over before the ring starts
  let ring = null, saved = 0, seenAt = null
  if (TRACES) { await sleep(LIVE_MS + SEAT_MS); await js('window.__lows.stallN = 0'); ring = await traceRing(client) }
  // Windows: who else used the CPU and the GPU, by process, once a second (typeperf, part of Windows, no admin): run 8's stall fell in a minute when the whole machine was busier than the game makes it
  const watch = TRACES && process.platform === 'win32' ? spawn('typeperf', ['\\Process(*)\\% Processor Time', '\\GPU Engine(*engtype_3D)\\Utilization Percentage', '-si', '1', '-f', 'CSV', '-y', '-o', join(OUT, 'lows', 'machine.csv')], { stdio: 'ignore' }).on('error', e => console.log(`   no machine.csv: ${e.message}`)) : null
  for (const t = Date.now() + ROAM * 60000; Date.now() < t; await sleep(3000)) {
    if (ring && await js('window.__lows.stallN')) {   // saved a poll (3 s) after it was seen: stalls come in bursts, and the ring still holds the seconds before
      if (!seenAt) seenAt = Date.now()
      else { const f = join(OUT, 'lows', `stall-${++saved}.json.gz`), mb = await ring.save(f, saved === TRACES); console.log(`   a stall in free roam: ${mb} MB of trace in ${f}`); if (saved === TRACES) ring = null; seenAt = null; await sleep(2000); await js('window.__lows.stallN = 0') }
    }
    // a drive that gave up starts again, a lane further on when the truck is no longer on a road
    await js(`(() => { const a = window.__autoDrive; if (a.on) return; window.__vs.parked = false; a.setOn(true)
      if (!a.on) { const v = window.__vs.position, p = [...window.__roadSys()._network.values()].flatMap(e => e.points.map((q, i) => [q, e.points[i + 1] ?? e.points[i - 1]])).sort((a, b) => Math.hypot(a[0].x - v.x, a[0].z - v.z) - Math.hypot(b[0].x - v.x, b[0].z - v.z))[0]
        if (p) window.__teleport(p[0].x, p[0].z, Math.atan2(-(p[1].x - p[0].x), -(p[1].z - p[0].z))) } })()`)
  }
  if (lowsNow) lowsNow.meta.pageFullscreen = await js('!!document.fullscreenElement')   // read at the end: true in a run without --f11 = something took it, no A
  watch?.kill()
  if (ring) console.log(`   ${await ring.save(join(OUT, 'lows', seenAt ? `stall-${++saved}.json.gz` : 'clean.json.gz'), true)} MB of trace: ${seenAt ? 'a stall just before the end' : 'the last seconds of the drive, no stall in them (to compare with)'}`)
}

// ── one world ──────────────────────────────────────────────────────────────────────────────────────────────────────────
async function world (seed, seconds) {
  const dir = PLAYTEST ? join(OUT, '_withheld', 'autoplay') : join(OUT, String(seed))   // FEAT-400: the autoplay's own files are held back from the readers
  for (const d of ['captures', 'shots', 'trails']) mkdirSync(join(dir, d), { recursive: true })
  const pt = PLAYTEST ? ptSession(OUT) : null
  // Windows has no load average (node reports 0): null there, and the summary lists it under `off`.
  const meta = { seed, startedAt: new Date().toISOString(), platform: process.platform, others: machine().harness, load: WIN ? null : +(loadavg()[0] / cpus().length).toFixed(2), pace: PACE, hitchMs: HITCH, window: WINDOW, ...build }
  meta.solo = meta.others === null ? null : meta.others === 0
  meta.off = [...(WIN ? ['load average (none on Windows)'] : []), ...(meta.others === null ? ['solo check (process list unreadable)'] : [])]
  console.log(`world ${seed}: ${Math.round(seconds / 60)} min · ${meta.solo === null ? 'solo unknown' : meta.solo ? 'solo' : `SHARED (${meta.others} other harness processes)`} · load ${meta.load ?? '–'}/core → ${dir}`)
  const t0 = Date.now(), end = t0 + seconds * 1000
  const evLines = [], pending = []
  let rec = null, captures = 0, lastCap = 0, boots = 0
  const frameHist = new Array(501).fill(0)   // 1 ms bins, the last ≥ 500 ms
  const mach = { loadMax: 0, harnessMax: 0, chromeMax: 0, nodeMax: 0 }, watch = progressWatch({ windowS: FROZEN_S })
  let trails = 0
  const perfTot = { frames: 0, s: 0, hitches: 0, hitch100: 0, heap0: null, heapMax: 0, heapEnd: 0, cpu: {} }
  const seatTot = { frames: 0, s: 0, hitches: 0, hitch100: 0, cpu: {}, polls: 0 }, seatHist = new Array(501).fill(0)   // run 5j item 11: polls within SEAT_PERF_MS of a seat
  const writeEvent = e => {
    e.ts = Math.round((e.t - t0) / 1000); e.km ??= +(rec.m / 1000).toFixed(2)
    if (e.trail) {   // the last 30 s of 10 Hz samples go to their own file, the event keeps its name
      const f = `trails/${String(++trails).padStart(3, '0')}-${e.kind}.json`
      writeFileSync(join(dir, f), JSON.stringify({ cols: ['t', 'x', 'z', 'v', 'st', 'th', 'br', 'gr', 'w', 'ap'], rows: e.trail })); e.trail = f
    }
    evLines.push(e); appendFileSync(join(dir, 'events.jsonl'), JSON.stringify({ ...e, t: new Date(e.t).toISOString(), seed }) + '\n')
  }
  const emit = e => pending.push(e)
  rec = createRecorders({ emit })
  const jobsRec = createJobsRec({ emit })   // FEAT-393 stage 3: only fed under --jobs
  const needsRec = createNeedsRec({ emit })   // FEAT-393 stage 2: only fed under --needs
  const stalled = stallWatch(t0); let stall = null
  const status = { tows: 0, reseats: 0, ended: 0, hung: 0 }
  // Run 5j item 4: the wall clock jumping (a 1 s timer that fires late: the machine slept) is not the game's. A playtest ends there, and a boot that failed
  // after frames exist ends it too: a restart would film a second tutorial into the same package.
  const napped = { n: 0, s: 0 }; let lastTick = Date.now(), over = false
  const checkNap = () => { const n = Date.now(); if (n - lastTick > NAP_JUMP_MS) { napped.n++; napped.s += (n - lastTick) / 1000 } lastTick = n }
  const napTimer = setInterval(checkNap, 1000); napTimer.unref()
  // A boot that fails (the CDP socket dropped — the machine slept —, the renderer crashed, the page hung, Chrome would not
  // start) is logged as a bootFailed event and the SAME world boots again; only the world's time running out ends it.
  // After a failure it waits 30 s (Vite checked, restarted if down), so a broken host cannot spin.
  let failed = 0
  while (Date.now() < end - 60000 && !over) {
    boots++
    if (failed) { await sleep(30000); if (!await viteUp()) console.log('   vite is down and would not restart') }
    let client = null, cleanup = () => {}, js = async () => null, lows = null, lowsPoll = null, lowsTimer = null, lowsView = ''
    const errors = []
    const saveRunLog = async () => { try { const text = await js('(window.__ap ?? window.__pt)?.saveLog?.()'); if (text) writeFileSync(join(dir, `runlog-${boots}.jsonl`), text) } catch {} }
    let why = 'time'; const nap0 = napped.n
    try {
      const cdp = await freePort()
      ;({ cleanup } = launchChrome('about:blank', { port: cdp, bin: BIN, headed: has('headed') || (LOWS && !has('headless')), windowSize: WINDOW, audio: has('audio'), extraArgs: [...(LOWS ? (has('windowed') ? [...LOWS_FLAGS.filter(f => f !== '--start-fullscreen'), '--start-maximized'] : LOWS_FLAGS) : []), `--force-device-scale-factor=${PLAYTEST ? 1 : 2}`, ...(has('fake-audio') ? ['--disable-audio-output'] : []), ...process.argv.filter(x => /^--(enable|disable)-features=/.test(x))] }))   // --enable-features= / --disable-features= pass through to Chrome (the last of each kind wins there: repeat CalculateNativeWinOcclusion in your own --disable-features)
      chromeCleanup = cleanup
      client = await connect({ port: cdp, cmdTimeoutMs: 120000 })
      const ctl = pageCtl(client); js = ctl.js
      client.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text))
      await client.cmd('Inspector.enable')   // its targetCrashed event fails every pending command at once (lib/cdp.mjs)
      await client.cmd('Runtime.enable')
      let ptTime = false
      if (PLAYTEST) {   // FEAT-400: the title screen, New game (the seed left blank: a first playthrough, which a fresh browser profile always is, gets TUTORIAL.seed, src/main.js _startStory), the tutorial through the UI
        pt.attach(client, js)
        await client.cmd('Page.enable')
        // the viewport set exactly (WINDOW at scale 1; frames shrunk to 960 by FRAME_CLIP): on Windows the window frame ate the window size (frames came out 944 x 505)
        const [vw, vh] = WINDOW.split(',').map(Number)
        if (LOWS) { await sleep(2000); const at = await js('[innerWidth, innerHeight, devicePixelRatio].join()'); lowsView = at === `${vw},${vh},1` ? `${vw}x${vh} real window` : `${vw}x${vh} emulated in a window of ${at}` }
        if (!/real/.test(lowsView)) await client.cmd('Emulation.setDeviceMetricsOverride', { width: vw, height: vh, deviceScaleFactor: 1, mobile: false })
        await client.cmd('Page.addScriptToEvaluateOnNewDocument', { source: PT_PRE })
        if (LOWS) await client.cmd('Page.addScriptToEvaluateOnNewDocument', { source: LOWS_PRE })
        await client.cmd('Page.navigate', { url: `http://localhost:${vite.port}/index.html?prof=1&hitch=${HITCH}` })
        if (!await until(() => js('!!document.getElementById("mm-new") && window.__rsReady === true'), 90000)) throw new Error('the title screen never came up')
        await js(PT_PAGE())
        if (LOWS) {
          const q = await js('window.__quality()'); if (q !== 'Normal') throw new Error(`the game runs at quality ${q}, not Normal`)
          await js(`window.__settings.frameCap = ${CAP}`)
          const lock = async () => (await client.cmd('Runtime.evaluate', { expression: 'window.__lows.lock()', awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value
          const gpu = await js('(() => { const g = window.__renderer().getContext(), e = g.getExtension("WEBGL_debug_renderer_info"); return e && g.getParameter(e.UNMASKED_RENDERER_WEBGL) })()')
          const drew = await js('(() => { const c = window.__renderer().domElement; return c.width + "x" + c.height })()')
          lows = lowsNow = createLows(join(OUT, 'lows'), { build, startedAt: new Date().toISOString(), platform: process.platform, gpu, viewport: lowsView, canvas: drew, quality: q, frameCap: await js('window.__settings.frameCap'), sound: has('fake-audio') ? 'on, into a fake output device (--fake-audio)' : 'on, the browser muted', wakeLock: await lock() ? 'granted' : `refused (${await js('window.__lows.wakeLost ?? window.__lows.wakeWhy ?? "?"')})` })
          console.log(`   lows: ${gpu} · ${lowsView}, canvas ${drew} · quality ${q} · cap ${lows.meta.frameCap} · wake lock ${lows.meta.wakeLock}`)
          let busy = false
          lowsPoll = async () => { if (busy) return; busy = true; try { const d = await js('window.__lows.take()'); if (d) lows.add(d); if (d && !d.wake) await lock() } catch {} finally { busy = false } }
          lowsTimer = setInterval(lowsPoll, 5000)
        }
        const tutT0 = Date.now()
        const r = ROAM_ONLY ? 'time' : await ptTutorial(client, ctl, pt, end)
        Object.assign(pt.tally, { tutorialS: Math.round(((pt.tally.tutEndMs ?? Date.now()) - tutT0) / 1000), tutorialHow: r, tutorialKm: pt.tally.km, tutorialDriveS: pt.tally.driveS })   // every exit: free, time, stuck
        console.log(`   boot ${boots}: ${tutorialWords(pt.tally)} · ${pt.tally.hiddenKnowledge} hiddenKnowledge · ${pt.tally.assists} assists · ${pt.tl.frames} frames`)
        ptTime = r === 'time'
        await js('window.__pt.lineStop()')
        seed = +(await js('window.__worldCode?.().split("/")[0]')) || seed; meta.seed = seed
      } else {
        await goLive(client, ctl, { port: vite.port, seed, query: `&hitch=${HITCH}` })
        await skipOpening(ctl)
        await closeDialogues(ctl)
      }
      const info = ptTime ? null : await js(PAGE(seed))
      if (info && boots === 1) { meta.region = info.region; meta.plan = info.plan; rec = createRecorders({ mu: info.mu, emit, plan: info.plan }) }
      if (info) console.log(`   boot ${boots}: driving (${info.status})`)
      let tows = 0, reseats = 0, tPrev = Date.now(), frozen = false, logAt = Date.now()
      if (ptTime) why = 'time (in the tutorial)'
      while (!ptTime && Date.now() < end) {
        if (PLAYTEST) await ptIdle(js, pt, POLL_MS); else await sleep(POLL_MS)
        const tDrain = Date.now()
        if (!LOWS && tDrain - logAt > RUNLOG_EVERY_MS) { logAt = tDrain; await saveRunLog() }   // run 5j item 3: the log is kept on a timer too (a page that is gone at the boot's end gave none)
        const d = await js('window.__ap.drain()')
        const m = LOWS ? { harness: 0, chrome: null, node: null, load: null } : machine()   // this poll's machine context (--lows reads the whole machine's CPU per minute instead: on Windows this one starts a PowerShell)
        const lines = d.logs.flatMap(l => { try { return [JSON.parse(l)] } catch { return [] } })
        for (const r of d.nd ?? []) { needsRec.sample(r); appendFileSync(join(dir, 'needs.jsonl'), JSON.stringify({ ...r, t: new Date(r.t).toISOString() }) + '\n') }
        for (const l of lines) needsRec.logLine(l)
        for (const c of d.ch ?? []) needsRec.chore(c)
        for (const k of d.bl ?? []) needsRec.noteBlocked(k)
        for (const j of d.jb ?? []) { const { k, ...x } = j; if (k === 'read') jobsRec.read(x.found, x.takeable); else jobsRec[k === 'take' ? 'take' : k === 'done' ? 'done' : 'fail'](x) }
        if (PLAYTEST) {   // FEAT-400: the chores and jobs in words, and what they had to know, onto the timeline
          for (const h of d.hk ?? []) await pt.hidden(h.what, h.why)
          for (const w of d.tl ?? []) { pt.tl.input(`(harness) ${w}`); pt.tl.line({ ev: 'input', why: 'a cut' }) }   // run 5g fix 7
          for (const c of d.ch ?? []) { pt.tl.input(`(harness) ${choreWords(c)}${c.ok ? '' : ` (failed: ${c.why})`}`); pt.tl.line({ ev: 'input', why: `a need came due: ${c.kind}` }) }
          for (const j of d.jb ?? []) if (j.k !== 'read') { pt.tl.input(`(harness) ${jobWords(j)}`); pt.tl.line({ ev: 'input', why: 'jobs' }) }
        }
        rec.feed(d.s, lines)   // samples and run-log lines in the order they happened (§4.1)
        for (const s of d.s) if (watch(s.t, s.rs)) frozen = true
        // FEAT-393: each closed stretch is priced by par from the route's own points (the page keeps them; null = the route changed since)
        for (const st of rec.takeStretches()) {
          const pts = await js(`window.__ap.pts(${st.rk}, ${st.a - PAR_MARGIN_M}, ${st.b + PAR_MARGIN_M})`)
          const par = pts && parWindow(pts, st.a, st.b)
          if (par > 0) { rec.parStretch(st, par); appendFileSync(join(dir, 'stretches.jsonl'), JSON.stringify(rec.stretches.at(-1)) + '\n') }
        }
        if (PLAYTEST) for (const e of lines) if (e.e === 'tow') { pt.tl.input(`(harness) the tow: $${(+e.price).toFixed(2)}, ${(+e.hours).toFixed(1)} h, to the ${e.to}`); pt.tl.line({ ev: 'input', why: 'the tow bill' }) }   // run 5g fix 3
        for (const e of lines) { if (e.e === 'tow' || e.e === 'lifeLost' || e.e === 'runEnd') pending.push({ t: e.real, x: e.pos?.[0], z: e.pos?.[2], v: +((e.spd ?? 0) * 3.6).toFixed(1), rec: 'run', kind: e.e, ...(e.e === 'tow' ? { to: e.to, towKm: e.km } : {}), capture: false }) }
        for (const r of d.out) { rec.trouble(r); stall ??= stalled({ droveM: 0, ...r }) }
        for (const r of d.sur) rec.surprise(r)
        tows = d.tows; reseats = d.reseats
        // recorder 1: one perf line per poll
        const p = d.perf, fr = p.frames
        const span = Math.max(0.5, (tDrain - tPrev) / 1000)   // the time the frames cover: since the last drain, or the last quiet() after a screenshot
        const T0 = p.postSeat ? seatTot : perfTot, H0 = p.postSeat ? seatHist : frameHist
        for (const f of fr) H0[Math.min(500, Math.round(f))]++
        T0.frames += fr.length; T0.s += span; T0.hitches += p.hitches.length; T0.hitch100 += p.hitches.filter(h => h.ms >= 100).length; if (p.postSeat) seatTot.polls++
        perfTot.heap0 ??= p.heapMB; perfTot.heapMax = Math.max(perfTot.heapMax, p.heapMB); perfTot.heapEnd = p.heapMB
        for (const [k, v] of Object.entries(p.cpu)) T0.cpu[k] = (T0.cpu[k] ?? 0) + v
        const last = d.s.at(-1)
        mach.loadMax = Math.max(mach.loadMax, m.load ?? 0); mach.harnessMax = Math.max(mach.harnessMax, m.harness ?? 0); mach.chromeMax = Math.max(mach.chromeMax, m.chrome ?? 0); mach.nodeMax = Math.max(mach.nodeMax, m.node ?? 0)
        const sorted = [...fr].sort((a, b) => a - b)
        appendFileSync(join(dir, 'perf.jsonl'), JSON.stringify({ t: new Date().toISOString(), fps: +(fr.length / span).toFixed(1), span: +span.toFixed(1), load: m.load, harness: m.harness, chrome: m.chrome, node: m.node, p95: sorted[Math.floor(sorted.length * 0.95)] ?? null, worst: Math.max(0, sorted.at(-1) ?? 0, ...p.hitches.map(h => h.ms)) || null,   // the game's own dt is clamped at 250 ms (main.js MAX_FRAME_TIME), its hitch log is not
          cpu: p.cpu, postSeat: p.postSeat || undefined, hitches: p.hitches.length, hitchEv: p.hitches.length ? p.hitches.map(h => [h.ms, h.prog, h.ev]) : undefined, heapMB: p.heapMB, chunks: p.chunks, pending: p.pending, tris: p.tris, calls: p.calls, x: last && Math.round(last.x), z: last && Math.round(last.z), v: last && +(last.v * 3.6).toFixed(0), mode: d.mode }) + '\n')
        for (const h of p.hitches) {   // at its own time: the sample nearest it places it on the route
          if (h.ms < 100 || !d.s.length) continue
          const at = d.s.reduce((a, b) => Math.abs(b.t - h.t) < Math.abs(a.t - h.t) ? b : a)
          pending.push({ t: h.t, x: Math.round(at.x), z: Math.round(at.z), v: +(at.v * 3.6).toFixed(1), rec: 'perf', kind: 'hitch', ms: h.ms, cpu: h.cpu, unattr: h.unattr, prog: h.prog, ev: h.ev, top: h.top, capture: false })
        }
        // the events: a place capture and a shot each, worst first, at most one per CAPTURE_GAP_S and CAPTURES_MAX per world
        const batch = pending.splice(0)
        for (const e of [...batch].sort((a, b) => severity(b) - severity(a))) {
          if (FILM && e.capture && captures < CAPTURES_MAX && e.t - lastCap >= CAPTURE_GAP_S * 1000) {
            const c = await js(`window.__ap.capture(${e.x}, ${e.z}, ${JSON.stringify(`${e.rec}.${e.kind}`)})`)
            const f = `captures/${String(++captures).padStart(3, '0')}-${e.kind}.json`
            writeFileSync(join(dir, f), JSON.stringify(c)); lastCap = e.t; e.capture = f
            // recorder 7: the place, from the freecam (the chase camera comes back after the shot)
            if (await js('window.__ap.night()')) e.shotSkipped = 'night'   // the freecam's exposure does not follow the dark: black frames
            else try {
              await js(`window.__ap.look(${e.x}, ${e.z}, ${e.yaw ?? 0})`); await sleep(1500)
              const { result } = await client.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })
              e.shot = f.replace('captures/', 'shots/').replace('.json', '.jpg'); writeFileSync(join(dir, e.shot), Buffer.from(result.data, 'base64'))
            } finally { await js('window.__ap.unlook()') }
          } else e.capture = null
        }
        for (const e of batch.sort((a, b) => a.t - b.t)) writeEvent(e)
        tPrev = tDrain
        if (batch.some(e => e.capture)) { await js('window.__ap.quiet()'); tPrev = Date.now() }   // §1.3: the look and the captures are not the game's frames
        if (PLAYTEST && napped.n > nap0) { why = 'the machine slept'; over = true; pt.tl.line({ ev: 'harness', why: `the recording stopped here (the machine went to sleep for ${Math.round(napped.s / 60)} min): not the game's doing` }); break }
        if (d.ended) { why = 'the run ended'; break }
        if (stall) { why = stall; over = true; if (PLAYTEST) pt.tl.line({ ev: 'harness', why: `the recording stopped here (${stall})` }); break }
        // FROZEN (§4.5): the driver drives and its route arc has not gained 30 m in FROZEN_S (rolling back and forth is not progress)
        if (frozen) { why = 'frozen'; if (PLAYTEST) { stall = `the bot is stuck: the drive made no progress for ${FROZEN_S} s at ${clock(Date.now() - t0)}`; over = true; pt.tl.line({ ev: 'harness', why: `the recording stopped here (${stall})` }) }; writeEvent({ t: Date.now(), x: Math.round(last?.x ?? 0), z: Math.round(last?.z ?? 0), v: 0, rec: 'undrivable', kind: 'frozen', mode: d.mode, trail: rec.trailRows(), capture: null }); break }
      }
      status.tows += tows; status.reseats += reseats
      if (why === 'the run ended') status.ended++
      failed = 0
    } catch (e) {
      why = `failed: ${e.message}`
      checkNap(); const slept = napped.n > nap0
      if (!slept) status.hung++
      failed++
      if (LOWS) { over = true; lowsWhy = e.message }   // a failure is cheap and says so
      if (PLAYTEST && (slept || pt.tl.frames > 0)) over = true   // run 5j item 4
      if (client && /CDP timeout/.test(e.message)) console.log('   ' + await freezeProbe(client).catch(() => 'no probe'))
      writeEvent({ t: Date.now(), rec: 'run', kind: 'bootFailed', why: e.message.slice(0, 300), ...(slept ? { machineSlept: true } : {}), capture: null })
      if (PLAYTEST) pt.tl.line({ ev: 'harness', why: slept ? `the recording stopped here (the machine went to sleep for ${Math.round(napped.s / 60)} min): not the game's doing` : `the recording stopped here (the machine or the browser went away: ${e.message.slice(0, 160)}): not the game's doing` })   // run 5e fix 2: the readers' copy shows the cut
    }
    // the run log of this boot, whole (src/run-log.js saveNow, its download caught)
    if (LOWS) { over = true; if (!/^time/.test(why) && !lowsWhy) console.log(`   lows: the story part ended early after ${Math.round((Date.now() - t0) / 60000)} min: ${why}`) }   // one boot: a second would write over the first
    if (lows) await saveRunLog()   // the story's, before the page goes to free roam
    if (lows && !lowsWhy && ROAM > 0) await freeRoam(client, js, vite.port).catch(e => { lowsWhy = `free roam: ${e.message.slice(0, 200)}` })
    if (lows) { clearInterval(lowsTimer); await sleep(1600); await lowsPoll(); for (const l of lows.lines()) console.log(l) }
    if (ROAM_ONLY) { try { client?.close() } catch {} cleanup(); chromeCleanup = null; return null }   // no story: nothing to sum up
    await saveRunLog()
    console.log(`   boot ${boots} over (${why}) · ${(rec.m / 1000).toFixed(1)} km so far · ${evLines.length} events${errors.length ? ` · ${errors.length} page errors, first: ${String(errors[0]).slice(0, 160)}` : ''}`)
    try { client?.close() } catch {}
    cleanup(); chromeCleanup = null
    if (Date.now() >= end) break
  }
  // the summary
  const pctOf = (h, q) => { const n = h.reduce((a, b) => a + b, 0); let c = 0; for (let i = 0; i < h.length; i++) { c += h[i]; if (c >= q * n) return i } return null }, pct = q => pctOf(frameHist, q)
  const r = rec.summary()
  const by = {}; for (const e of evLines) by[`${e.rec}.${e.kind}`] = (by[`${e.rec}.${e.kind}`] ?? 0) + 1
  const sum = { ...meta, driver: DRIVER ? { name: DRIVER_ARG, ...DRIVER } : { name: 'pace', pace: PACE }, solo: meta.solo === null ? null : meta.solo && mach.harnessMax === 0, machine: mach, wallS: Math.round((Date.now() - t0) / 1000), machineSleptS: Math.round(napped.s), boots, ...status, ...(stall ? { stall } : {}), ...r,
    ...(NEEDS || JOBS ? { needs: needsRec.summary() } : {}),
    ...(JOBS ? { jobs: jobsRec.summary() } : {}),
    events: by, worldDamage: evLines.filter(e => e.rec === 'damage' && e.world).length,
    perf: { fps: +(perfTot.frames / Math.max(1, perfTot.s)).toFixed(1), p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), worst: frameHist.findLastIndex(x => x > 0),
      hitches: perfTot.hitches, hitch100: perfTot.hitch100, heapMB: { start: perfTot.heap0, max: perfTot.heapMax, end: perfTot.heapEnd },
      cpuMsPerS: Object.fromEntries(Object.entries(perfTot.cpu).map(([k, v]) => [k, +(v / Math.max(1, perfTot.s)).toFixed(1)]).sort((a, b) => b[1] - a[1])),
      postSeat: { note: `driving numbers above exclude the polls within ${SEAT_PERF_MS / 1000} s of a seat; these are those polls`, polls: seatTot.polls, fps: +(seatTot.frames / Math.max(1, seatTot.s)).toFixed(1), p95: pctOf(seatHist, 0.95), worst: seatHist.findLastIndex(x => x > 0), hitches: seatTot.hitches, hitch100: seatTot.hitch100 } } }
  if (PLAYTEST) { delete pt.tally.tutEndMs; sum.tutorialSeats = pt.tally.seats ?? 0; sum.tutorialReseats = pt.tally.reseats ?? 0 }   // run 5j item 14: the top level's tows / reseats are the free play's
  if (PLAYTEST) Object.assign(sum, tutorialOnlyFill(sum, pt.tally))
  if (PLAYTEST) { sum.playtest = { ...pt.tally, frames: pt.tl.frames }; pt.tl.line({ ev: 'end', ...sum.playtest }); console.log(`playtest → ${OUT}: ${pt.tl.frames} frames · ${pt.tally.hiddenKnowledge} hiddenKnowledge · ${pt.tally.assists} assists · ${tutorialWords(pt.tally)} · stuck ${Math.round(pt.tally.stuckS)} s`) }
  writeFileSync(join(dir, 'summary.json'), JSON.stringify(sum, null, 1))
  artboard(dir, seed, evLines)
  console.log(`   pace (share of driving time held by): ${Object.entries(r.pace ?? {}).map(([k, v]) => `${k} ${v} %`).join(' · ')} · surprises ${r.surprises.unfair} unfair of ${r.surprises.assessed}, worst ${r.surprises.worstG} g`)
  if (JOBS) { const j = jobsRec.summary(), n = needsRec.summary(); console.log(`   jobs: ${j.delivered} delivered of ${j.taken} taken (${j.failed} failed ${JSON.stringify(j.failWhy)}) · $${j.payout} over ${j.km} km · ranks ${JSON.stringify(j.grades)} · median time/par ${j.medianRatio} · board read ${j.board.reads}x (${j.board.empty} empty, ${j.board.nothingTakeable} nothing takeable) · money $${n.money.start} -> $${n.money.end} (min $${n.money.min})`) }
  const T = PLAYTEST ? worldTotals(r, pt.tally) : r
  if (PLAYTEST) sum.total = { km: T.km, meanKmh: T.meanKmh }
  console.log(`world ${seed} done: ${T.km} km at ${T.meanKmh} km/h (driving${PLAYTEST ? `; ${+pt.tally.tutorialKm.toFixed(2)} km of it in the tutorial, ${r.km} km free play` : ''}) · ${sum.tows} tows, ${sum.reseats} reseats, ${sum.ended} run ends · ${evLines.length} events (${sum.worldDamage} world-signal damage) · ${sum.perf.fps} fps, p99 ${sum.perf.p99} ms, ${sum.perf.hitch100} hitches ≥ 100 ms${stall ? ` · STOPPED EARLY, ${stall}` : ''}`)
  return sum
}

console.log(`FEAT-390 autoplay → ${OUT} · ${build.branch}@${build.commit}${build.dirty ? ' (uncommitted src/data)' : ''} · ${Math.round(TOTAL_S / 60)} min, a new world every ${Math.round(WORLD_S / 60)} min · pace ×${PACE}`)
mkdirSync(OUT, { recursive: true })
const tEnd = Date.now() + TOTAL_S * 1000
let first = true, kmAll = 0
while (Date.now() < tEnd - 120000) {
  const seed = first && arg('seed') ? +arg('seed') : randomInt(1, 2 ** 31)   // CLAUDE.md § Seeds: every world random unless pinned
  first = false
  // a world that throws outside its boots (a full disk, say) is reported, and the night goes on with the next one
  try { const sm = await world(seed, Math.min(WORLD_S, (tEnd - Date.now()) / 1000)); kmAll += (+(sm?.total?.km ?? sm?.km ?? sm?.driver?.km ?? 0) || 0) } catch (e) { console.log(`world ${seed} FAILED: ${e.stack ?? e}`); await sleep(30000) }
  if (PLAYTEST) break   // one run
}
if (LOWS) {
  const v = lowsNow?.write().validMinutes ?? 0
  console.log(!lowsWhy && v > 0 ? `LOWS OK: ${v} valid minutes in ${join(OUT, 'lows')}` : `LOWS STOPPED: ${lowsWhy ?? (lowsNow ? 'no valid minute (the page was hidden or throttled: is the display on and unlocked?)' : 'nothing was recorded')}`)
  process.exit(!lowsWhy && v > 0 ? 0 : 1)
}
// a night where no boot ever drove (every boot failed) exits 1, so the failure is not hidden behind exit 0
if (!(kmAll > 0)) { console.log('FAILED: 0 km driven in the whole run'); process.exit(1) }
process.exit(0)
