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
// Flags: --driver=default|touge|grandma|drunk|lawful|<skill>,<pace> (FEAT-393: wins over --pace; named in each summary.json) --pace=K (1.25) --headed --fake-audio --window=W,H (1045,700) --out=DIR --hitch=MS (33) --needs (FEAT-393 stage 2: fuel, food and sleep are real; off until proven) --jobs (stage 3: take and deliver board jobs; wants --needs, else the wallet is granted)
import { mkdirSync, writeFileSync, appendFileSync, existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { loadavg, cpus } from 'node:os'
import { CHROME, launchChrome, connect, sleep, freezeProbe } from './lib/cdp.mjs'
import { freePort, git, startVite, autopilotB64, pageCtl, goLive, skipOpening, closeDialogues } from './lib/story-boot.mjs'
import { createRecorders, wheelsOnDeck, progressWatch, parWindow, STRETCH_M, PAR_MARGIN_M } from './lib/autoplay-rec.mjs'
import { createNeedsRec } from './lib/autoplay-needs.mjs'
import { createJobsRec } from './lib/autoplay-jobs.mjs'
import { PRESETS, DEFAULT_DRIVER, driverOf } from '../src/autopilot.js'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const has = k => process.argv.includes(`--${k}`)
const TOTAL_S = arg('minutes') ? +arg('minutes') * 60 : +arg('hours', 8) * 3600
const WORLD_S = +arg('world-h', 2) * 3600
// --driver (FEAT-393) wins over --pace: default (DEC-678's driver, pace slider 0.4) | grandma | drunk | touge | lawful | <skill>,<pace>
// (two sliders in [0, 1], src/autopilot.js driverOf). It is passed to createAutopilot as it is; --pace is the older speed multiplier.
const DRIVER_ARG = arg('driver', null)
const DRIVER = DRIVER_ARG === null ? null : DRIVER_ARG === 'default' ? { ...DEFAULT_DRIVER } : PRESETS[DRIVER_ARG] ? { ...PRESETS[DRIVER_ARG] }
  : /^[\d.]+,[\d.]+$/.test(DRIVER_ARG) ? { skill: +DRIVER_ARG.split(',')[0], pace: +DRIVER_ARG.split(',')[1] } : (console.error(`--driver=${DRIVER_ARG}: default | ${Object.keys(PRESETS).join(' | ')} | <skill>,<pace>`), process.exit(2))
const DRV = DRIVER ? driverOf(DRIVER) : null
const PACE = +arg('pace', 1.3), HITCH = +arg('hitch', 33), WINDOW = arg('window', '1045,700')   // round 2 on one world: 1.25 = +20 % km/h over 1.0; 1.3 for the middle of the owner's 20–30 %
const NEEDS = has('needs'), JOBS = has('jobs')   // --jobs (FEAT-393 stage 3): the board's deliveries are taken, driven and delivered through the UI; off until proven
const POLL_MS = 5000, CAPTURE_GAP_S = 20, CAPTURES_MAX = 300, FROZEN_S = 180
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const OUT = resolve(arg('out', join(ROOT, 'perf-runs', `autoplay-${stamp}`)))
const BIN = arg('chrome', CHROME)
if (!existsSync(BIN)) { console.error(`no Chrome at ${BIN}: pass --chrome=<path to chrome(.exe)>`); process.exit(1) }
const WIN = process.platform === 'win32'

// Vite, restarted if it stops serving (a night is long). Spawned as node + vite's own script: no shell, so cmd, PowerShell
// and zsh start it the same way.
let vite = await startVite(ROOT)
if (!vite) { console.error('vite never served this checkout'); process.exit(1) }
const viteUp = async () => {
  if (await fetch(`http://localhost:${vite.port}/`).then(r => r.ok, () => false)) return true
  try { vite.proc.kill() } catch {}
  vite = await startVite(ROOT) ?? vite
  return !!vite.proc && vite.proc.exitCode === null
}
let chromeCleanup = null
const shutdown = () => { try { chromeCleanup?.() } catch {} try { vite.proc.kill() } catch {} }
// An unattended night must not die of one stray rejection (a CDP reply after its socket closed, say): log it and go on.
process.on('unhandledRejection', e => console.log(`   (unhandled rejection, ignored: ${String(e?.message ?? e).slice(0, 200)})`))
process.on('exit', shutdown)
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { shutdown(); process.exit(1) })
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
  const { RANGER_PARAMS: P } = await import('/data/ranger.js')
  const { createAutopilot, deckOf, makeRoute } = await import('data:text/javascript;base64,${autopilotB64()}')
  const { buildPlaceCapture } = await import('/src/capture.js')
  const { parseWorldSeed } = await import('/src/seed.js')
  const { DAY_PARAMS } = await import('/src/day-params.js')
  const { exitFreecam } = await import('/src/camera.js')
  const { SKY_CYCLE, nightWeight } = await import('/src/sky.js')
  const SEED = ${seed}, PACE = ${PACE}, DRIVER = ${JSON.stringify(DRIVER)}, NEEDS = ${NEEDS}, JOBS = ${JOBS}
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const vs = window.__vs, D = window.__damage, AD = window.__autoDrive, RL = window.__runLog
  const road = () => window.__roadSys()
  const A = window.__ap = { q: [], logs: [], out: [], sur: [], mode: 'seat', ended: false, tows: 0, reseats: 0, k: 0, lastAp: null }

  // The baseline driver: the Driving AI's route and input path, its autopilot rebuilt with the default profile's budgets ×
  // PACE. 24 m/s, 0.42 and 0.38 are createAutopilot's own defaults (src/autopilot.js); the profile (good, careful) scales them.
  AD.skill = undefined; AD.disposition = undefined
  const start0 = AD._start, off0 = AD._off
  AD._start = function () {
    start0.call(this)
    if (!this._ap) return
    const r = road()
    // FEAT-393 stage 3: a taken job is driven along the game's own route for it (the mission's polyline, the one its map line draws),
    // as a one-edge route that ends at the drop; the truck is seated on it facing along it, so the nearest point and the way are not in doubt.
    if (A.jobPoly) { const q = vs.quaternion; this._route = makeRoute([{ points: A.jobPoly }], () => 0.5, { x: vs.position.x, z: vs.position.z, dir: { x: -2 * (q.x * q.z + q.w * q.y), z: -(1 - 2 * (q.x * q.x + q.y * q.y)) } }) }
    const inBore = (x, z) => { const nr = r.queryNearest(x, z, 15); return !!nr && !!r.tunnelSpanAt?.(nr.runKey ?? '', nr.arcS ?? 0, -20) }
    this._ap = createAutopilot({ car: P, route: this._route, inBore, flat: this._h.flat, ...(DRIVER ?? { vMax: 24 * PACE, kLat: 0.42 * PACE * PACE, kBrake: 0.38 * PACE * PACE }), seed: (SEED ^ (++A.k * 0x9e3779b1)) >>> 0 })
    this._ap.locate(vs.position)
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
    if (shown('dialogue-panel')) key('Enter', 'Enter')
    const open = (window.__openMenus?.() ?? []).filter(m => !(A.mode === 'tow' && m === 'recovery'))
    if (open.length || document.getElementById('pause-menu')?.style.display === 'flex') key('Escape', 'Escape')
  }

  // The game's tow: parked, the Recovery card (X), the shop (else the pump), confirm, and the seat lands there.
  const tow = async () => {
    if (!await until(() => document.getElementById('recovery-row')?.style.display === 'flex', 5000)) return 'no recovery row'
    vs.parked = true
    key('x', 'KeyX')
    if (!await until(() => shown('recovery-card'), 3000)) return 'no card'
    const card = document.getElementById('recovery-card'), pick = a => card.querySelector('[data-act="' + a + '"]:not([disabled])')
    const b = pick('towShop') ?? pick('towFuel')
    if (!b) { key('x', 'KeyX'); return 'no tow offered' }
    const p0 = { x: vs.position.x, z: vs.position.z }
    b.click()
    if (!await until(() => pick('towGo'), 2000)) return 'no confirm'
    pick('towGo').click()
    if (!await until(() => Math.hypot(vs.position.x - p0.x, vs.position.z - p0.z) > 30, 15000)) return 'never moved'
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
    AD.setOn(true)
    if (!AD.on && await nearestRoad()) AD.setOn(true)
    A.mode = 'drive'
  }
  let reseatTimes = []
  const handle = async (why) => {
    const t = Date.now(), p = { x: Math.round(vs.position.x), z: Math.round(vs.position.z) }, v = Math.hypot(vs.velocity.x, vs.velocity.z)
    await wait(600)
    // Disabled: the game's own verdict (the stranded hint: stuck and able to pay), or a trouble only a tow cures.
    reseatTimes = reseatTimes.filter(x => t - x < 300000)
    const disabled = document.getElementById('stranded-hint')?.style.opacity === '1' || /roof|side|seized|flat|start|fuel/.test(why) || reseatTimes.length >= 3
    let action = 'reseat', fail = null
    if (disabled) { A.mode = 'tow'; fail = await tow(); if (!fail) { action = 'tow'; A.tows++; restore(); A.towed = !!A.job; A.jobPoly = null; await nearestRoad() } }   // A6: the tow seats the truck in the shop's lot, which has a building in it; the nearest road is the driveway's mouth
    if (action !== 'tow') {
      A.mode = 'reseat'
      // §4.4: at a dead end resume(40) clamps at the route's end and seats the truck back at it (three reseats = a tow). Grow the
      // route; if it cannot grow 50 m past the driver's place, turn it round first so the 40 m lands back down the road.
      const ap = A.lastAp, rt = A.lastRoute
      if (ap && rt) {
        const end = () => rt.path[rt.path.length - 1].s - (rt.path[ap.idx]?.s ?? 0)
        for (let i = 0; i < 20 && end() < 50 && rt.extend(); i++) { /* grow */ }
        if (end() < 50) rt.turnAround()
      }
      const pose = ap?.resume(40)
      if (pose) { await window.__teleport(pose.x, pose.z, pose.heading); await wait(2500) }
      A.reseats++; reseatTimes.push(t)
    }
    A.out.push({ t, ...p, v, why, action: fail ? action + ' (tow failed: ' + fail + ')' : action })
    await resume()
  }

  // FEAT-393 stage 2 (--needs): fuel, food and sleep are real. The Driving AI has no destination to drive to, so a chore is
  // TRAVEL-FREE (a finding: the km are not driven, like the tow): the truck is seated at the right place (the tow's own seat),
  // and everything after is the player's: the brake (Space), F held at the pump, the shop's rows and checkout, the inventory's
  // use button, the camp card (Z, cp-truck, cp-sleep, the slider, cp-sleep-go). A UI that will not answer is a chore failure.
  const NP = NEEDS ? await import('/test/lib/autoplay-needs.mjs') : null
  const ITEMS = NEEDS || JOBS ? (await import('/data/items.js')).ITEMS : null
  const inv = window.__inv, econ = window.__econ
  A.nd = []; A.ch = []
  let choreAfter = 0, nBlocked = 0
  const foods = () => inv.list().map((r, i) => ({ id: r.id, i, sat: ITEMS[r.id]?.satiety ?? 0 })).filter(f => ITEMS[f.id]?.use === 'eat' && inv.usable(f.id)).sort((a, b) => b.sat - a.sat)
  const needState = () => { const d = window.__day(); return { fuelFrac: vs.fuel.gal / P.fuelTankGal, fedLeftH: d.fedLeftH(), energyH: d.energyH(), money: econ.money, hasFood: foods().length > 0 } }
  const nearest = list => list.reduce((b, q) => !b || Math.hypot(q.x - vs.position.x, q.z - vs.position.z) < Math.hypot(b.x - vs.position.x, b.z - vs.position.z) ? q : b, null)
  const cu = async (f, ms) => { for (let t = 0; t < ms; t += 100) { if (f()) return true; if (shown('dialogue-panel')) key('Enter', 'Enter'); await wait(100) } return false }
  const heading = () => { const q = vs.quaternion; return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)) }
  const seatAt = async q => { const s = window.__towSeat(q); await window.__teleport(s.x, s.z, s.heading); await wait(1500) }
  const halt = async () => { await window.__teleport(vs.position.x, vs.position.z, heading()); await wait(1500) }   // a re-seat on the spot: the speed goes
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
      document.querySelector('#inv-screen .inv-slot.full[data-slot="' + f.i + '"]')?.click(); await wait(200)
      const b = document.querySelector('#inv-screen button[data-act="use"]:not([disabled])')
      if (!b) { key('Tab', 'Tab'); return 'no use button for ' + f.id }
      const h0 = d.fedLeftH(); b.click(); await wait(300)
      if (d.fedLeftH() <= h0) { key('Tab', 'Tab'); return 'eating ' + f.id + ' did not feed' }
      ate++
    }
    if (document.getElementById('inv-screen').classList.contains('open')) key('Tab', 'Tab')
    await cu(() => !document.getElementById('inv-screen').classList.contains('open'), 2000)
    return ate ? null : 'nothing eaten'
  }
  const buyFood = async () => {   // the general store: park, the cheapest-per-satiety edible rows, stow, checkout
    const c = nearest(window.__poi().list().filter(q => q.type === 'generalStore' && !q.hidden))
    if (!c) return 'no general store in the region'
    await seatAt(c)
    const open = () => document.getElementById('svc-screen').checkVisibility()
    if (!await park(open)) return 'parking opened no shop'
    document.querySelector('#svc-screen [data-act=shop]')?.click(); await wait(300)   // FEAT-394: a shop with offers up opens on the Shop / Jobs chooser
    document.querySelector('#svc-screen [data-tab=shop]')?.click(); await wait(300)
    const eats = Object.values(ITEMS).filter(it => it.use === 'eat' && it.satiety >= 3)
    const rows = () => [...document.querySelectorAll('#svc-screen [data-act=node][data-slot]')].map(r => { const it = eats.find(e => r.textContent.includes(e.name)); const price = +(r.querySelector('.sv-each')?.textContent.replace(/[^0-9.]/g, '') || 0); return it && price > 0 ? { r, it, price } : null }).filter(Boolean)
    let sat = 0, spent = 0
    for (let k = 0; k < 4 && sat < 8; k++) {
      const b = rows().filter(x => spent + x.price <= econ.money).sort((a, b) => b.it.satiety / b.price - a.it.satiety / a.price)[0]
      if (!b) break
      b.r.click(); await wait(200)
      const st = document.querySelector('#svc-screen .sv-kids [data-act=stow]')
      if (!st) break
      st.click(); await wait(200); sat += b.it.satiety; spent += b.price
    }
    if (!sat) { key('Escape', 'Escape'); return 'no affordable food row' }
    document.querySelector('#svc-screen [data-act=checkout]')?.click(); await wait(500)
    key('Escape', 'Escape'); await cu(() => !open(), 2000)
    return foods().length ? null : 'checkout left no food in the bag'
  }
  const chEat = async () => {
    if (!foods().length) { const w = await buyFood(); if (w) return w }
    else { await halt(); if (!await park(() => vs.parked)) return 'could not park to eat' }
    return await eatBag()
  }
  const chSleep = async () => {   // the truck's own card, 9 m off the ribbon (the cab needs the truck's center off it): Z, the brake, sleep in the truck
    const nr = road().queryNearest(vs.position.x, vs.position.z, 600)
    if (!nr?.point) return 'no road to pull off'
    const t = nr.tangent ?? { x: 0, z: -1 }, l = Math.hypot(t.x, t.z) || 1
    await window.__teleport(nr.point.x + t.z / l * 9, nr.point.z - t.x / l * 9, Math.atan2(-t.x, -t.z)); await wait(1500)
    // Z is a TOGGLE and only answers while the tent shows (#camp-row, the 10 Hz poll; hidden under a job card, at a POI). So wait for the
    // tent, arm the hunt only if it is not already on, and if the card did not open take a real pull (brake off, brake on: the rising edge).
    const panel = () => shown('camp-panel'), e0 = window.__day().energyH(), tent = () => document.getElementById('camp-row')?.style.display === 'flex', on = () => document.getElementById('camp-icon')?.classList.contains('on')
    if (!await cu(tent, 4000)) return 'no tent (camp row hidden)'
    if (!on()) key('z', 'KeyZ')
    if (!await park(panel)) { if (on() && !panel()) key('z', 'KeyZ'); return 'parking opened no camp card' }
    if (document.getElementById('cp-title').textContent === 'camp') { document.getElementById('cp-truck')?.click(); await wait(300) }
    if (!document.getElementById('cp-sleep') || document.getElementById('cp-sleep').style.display === 'none') return 'no sleep button (the card reads: ' + document.getElementById('cp-title').textContent + ')'
    document.getElementById('cp-sleep').click(); await wait(300)
    const sl = document.getElementById('cp-hours'); sl.value = String(Math.min(+sl.max || 8, 8)); sl.dispatchEvent(new Event('input')); await wait(300)
    const go = document.getElementById('cp-sleep-go')
    if (!go || go.disabled) return 'the sleep button is disabled'
    go.click()
    if (!await cu(() => window.__day().energyH() > e0 + 1, 20000)) return 'sleep did not restore energy'
    await cu(() => !document.getElementById('camp-fade').classList.contains('on'), 10000)
    if (panel()) document.getElementById('cp-break')?.click()
    await wait(500)
    return null
  }
  const chore = async kind => {
    const t = Date.now(); A.mode = 'chore'; AD.setOn(false); await wait(300)
    let why = null
    const pose = A.job ? { x: vs.position.x, z: vs.position.z, h: heading() } : null   // a chore is travel-free: a job in hand resumes from where it stood
    try { why = await { fuel: chFuel, eat: chEat, sleep: chSleep }[kind]() } catch (e) { why = 'threw: ' + e.message }
    A.ch.push({ t, kind, ok: !why, why: why ?? undefined, ms: Date.now() - t, ui: why ? ui() : undefined })
    choreAfter = Date.now() + (why ? 120000 : 20000)   // a failed chore waits two minutes before it is tried again
    if (vs.parked) await tap(' ', 'Space')
    if (pose) { await window.__teleport(pose.x, pose.z, pose.h); await wait(1500) }
    await resume()
  }
  // The needs at 0.1 Hz (10 s of wall) for the recorder, and the plan at 1 Hz while driving.
  const needsTick = (n) => {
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
  const JB = JOBS ? await import('/test/lib/autoplay-jobs.mjs') : null
  A.jb = []; A.job = null; A.jobPoly = null
  let jobAfter = 0
  const vis = id => !!document.getElementById(id)?.checkVisibility()
  const MS = () => window.__mission()
  const givers = () => { const b = window.__cargo().board, now = window.__day().clockH()
    return window.__map2d()._getPois().filter(q => q.jobs && q.park && !q.hidden && !q.drop && q.type !== 'expeditionCamp' && b.offers(q.id, now).some(o => JB.JOB.families.includes(b.spec(o)?.family))) }
  const card = () => { const m = MS(), mi = m.mission, sp = m.offer && window.__cargo().board.spec(m.offer), t = document.getElementById('mp-body').textContent
    const pay = /Pays\s*\$([\d,.]+)\s*[–-]\s*\$([\d,.]+)/.exec(t), num = x => +x.replace(/,/g, '')
    return { id: m.offer?.id, family: sp?.family, fetch: !!mi?.fetch, km: (mi?.distance ?? 0) / 1000, parS: mi?.par ?? null, payBase: pay ? num(pay[1]) : null, payMax: pay ? num(pay[2]) : null } }
  const closeCards = async () => { for (let i = 0; i < 4 && (vis('mp-accept') || vis('svc-screen')); i++) { key('Escape', 'Escape'); await wait(400) } }
  const takeJob = async () => {   // → { why, took }
    const q = nearest(givers())
    if (!q) { A.jb.push({ k: 'read', found: false }); return { why: null } }
    await seatAt(q)
    if (!await park(() => vis('svc-screen') || vis('mp-accept'))) return { why: 'parking at ' + q.type + ' opened no card' }
    if (vis('svc-screen')) { document.querySelector('#svc-screen [data-act=jobs]')?.click(); await cu(() => vis('mp-accept'), 3000) }
    const m = MS()
    if (!vis('mp-accept') || m.state !== 'offer') { await closeCards(); return { why: 'no offers card at ' + q.type } }
    const cands = [], n = m.offers.length
    for (let i = 0; i < n && m.state === 'offer'; i++) { cands.push(card()); document.getElementById('mp-next').click(); await wait(250) }
    const pick = JB.pickJob(cands)
    A.jb.push({ k: 'read', found: cands.length > 0, takeable: !!pick })
    if (!pick) { await closeCards(); return { why: null } }
    for (let i = 0; i <= m.offers.length && m.offer?.id !== pick.id; i++) { document.getElementById('mp-next').click(); await wait(250) }
    const acc = document.getElementById('mp-accept')
    if (m.offer?.id !== pick.id || acc.disabled) { await closeCards(); return { why: 'the pick would not take (' + (acc.disabled ? 'accept disabled' : 'card lost') + ')' } }
    const money0 = econ.money
    acc.click()
    if (!await cu(() => m.isOnJob(), 3000)) { await closeCards(); return { why: 'accept did not start the job' } }
    const mi = m.mission, poly = (m.markers()?.poly ?? mi.poly ?? []).map(p => ({ x: p.x, y: p.y ?? 0, z: p.z }))
    if (poly.length < 2) return { why: 'the job has no route line', took: pick }
    A.job = { id: pick.id, t0: Date.now(), km: pick.km, parS: pick.parS, money0 }
    A.jb.push({ k: 'take', t: Date.now(), id: pick.id, family: pick.family, poi: q.type, km: +pick.km.toFixed(2), parS: Math.round(pick.parS ?? 0), payBase: pick.payBase, payMax: pick.payMax,
      thresholds: mi.terms?.thresholds ?? null, tier: mi.terms?.payTier ?? null, dueH: mi.dueH ?? null, clockH: +window.__day().clockH().toFixed(2), money0 })
    // Seated on the route's start facing along it, brake off; the Driving AI then drives the polyline (the _start override above).
    let k = 1; while (k < poly.length - 1 && Math.hypot(poly[k].x - poly[0].x, poly[k].z - poly[0].z) < 8) k++
    A.jobPoly = poly
    await window.__teleport(poly[0].x, poly[0].z, Math.atan2(-(poly[k].x - poly[0].x), -(poly[k].z - poly[0].z))); await wait(1500)
    return { why: null, took: pick }
  }
  const startJob = async () => {
    const t = Date.now(); A.mode = 'chore'; AD.setOn(false); await wait(300)
    let r
    try { r = await takeJob() } catch (e) { r = { why: 'threw: ' + e.message } }
    if (r.why) A.jb.push({ k: 'fail', t, id: A.job?.id ?? null, why: r.why })
    if (r.why && A.job) A.job = null, A.jobPoly = null
    jobAfter = Date.now() + (A.job ? 0 : JB.JOB.retryAfterS * 1000)
    if (vs.parked) await tap(' ', 'Space')
    await resume()
  }
  // A job in hand, once a second: settled (the result card), expired (parked, signed off), gone, or too long (abandoned: two clicks).
  const endJob = async why => {   // why null = delivered
    const t = Date.now(), j = A.job, m = MS(); A.mode = 'chore'; AD.setOn(false); await wait(300)
    try {
      if (!why) { const r = m.result ?? {}; A.jb.push({ k: 'done', t, id: j.id, grade: r.letter, elapsedS: Math.round(r.elapsed ?? 0), parS: Math.round(r.par ?? j.parS ?? 0), payout: r.payout ?? 0, tip: r.tip ?? 0, points: r.points ?? 0, money1: +econ.money.toFixed(2) }) }
      else {
        A.jb.push({ k: 'fail', t, id: j.id, why })
        if (m.state !== 'done') {
          await halt(); await park(() => vs.parked)
          const b = document.getElementById('job-cancel'); b.click(); await wait(300)
          if (!m.expired && m.state !== 'done') { b.click() }   // abandon: the first click arms, the second confirms (an expired job is one click)
          await cu(() => m.state === 'done', 3000)
        }
      }
      if (m.state === 'done' && vis('mp-accept')) { document.getElementById('mp-accept').click(); await wait(500) }   // 'continue'
    } catch (e) { A.jb.push({ k: 'fail', t, id: j.id, why: 'endJob threw: ' + e.message }) }
    A.job = null; A.jobPoly = null; jobAfter = Date.now() + 5000
    if (vs.parked) await tap(' ', 'Space')
    await resume()
  }
  const jobTick = n => {
    if (A.mode !== 'drive' || A.ended || n % 10 !== 7) return
    const m = MS()
    if (A.job) {
      if (A.towed) { A.towed = false; endJob('towed') }
      else if (m.state === 'done') endJob(m.result?.expired ? 'expired' : m.result?.abandoned ? 'abandoned' : null)
      else if (m.mission?.expired) endJob('expired')
      else if (!m.isOnJob()) { A.job = null; A.jobPoly = null; A.jb.push({ k: 'fail', t: Date.now(), id: null, why: 'job gone (state ' + m.state + ')' }) }
      else if (Date.now() - A.job.t0 > 25 * 60000) endJob('abandoned: no arrival in 25 min')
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
  const timer = setInterval(() => {
    if (++n % 10 === 0) { needs(); if (A.mode === 'drive') tidy() }
    if (NEEDS || JOBS) needsTick(n)
    if (JOBS) jobTick(n)
    const p = vs.position, q = vs.quaternion, v = vs.velocity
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
    if (n % 10 === 5 && A.mode === 'drive' && AD.on) assess()
    if (A.mode === 'drive' && !AD.on && !A.ended) { A.mode = 'trouble'; handle(AD.status.replace(/^stopped: /, '')).catch(e => { A.out.push({ t: Date.now(), why: 'handler threw: ' + e.message, action: 'none' }); A.mode = 'drive' }) }
  }, 100)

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
      tris: ri?.triangles, calls: ri?.calls }
    const o = { s: A.q, logs: A.logs, out: A.out, sur: A.sur, nd: A.nd, ch: A.ch, bl: A.blocked, jb: A.jb, perf, ended: A.ended, mode: A.mode, tows: A.tows, reseats: A.reseats }
    A.q = []; A.logs = []; A.out = []; A.sur = []; A.nd = []; A.ch = []; A.blocked = []; A.jb = []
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

// ── one world ──────────────────────────────────────────────────────────────────────────────────────────────────────────
async function world (seed, seconds) {
  const dir = join(OUT, String(seed))
  for (const d of ['captures', 'shots', 'trails']) mkdirSync(join(dir, d), { recursive: true })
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
  const status = { tows: 0, reseats: 0, ended: 0, hung: 0 }
  // A boot that fails (the CDP socket dropped — the machine slept —, the renderer crashed, the page hung, Chrome would not
  // start) is logged as a bootFailed event and the SAME world boots again; only the world's time running out ends it.
  // After a failure it waits 30 s (Vite checked, restarted if down), so a broken host cannot spin.
  let failed = 0
  while (Date.now() < end - 60000) {
    boots++
    if (failed) { await sleep(30000); if (!await viteUp()) console.log('   vite is down and would not restart') }
    let client = null, cleanup = () => {}, js = async () => null
    const errors = []
    let why = 'time'
    try {
      const cdp = await freePort()
      ;({ cleanup } = launchChrome('about:blank', { port: cdp, bin: BIN, headed: has('headed'), windowSize: WINDOW, extraArgs: ['--force-device-scale-factor=2', ...(has('fake-audio') ? ['--disable-audio-output'] : [])] }))
      chromeCleanup = cleanup
      client = await connect({ port: cdp, cmdTimeoutMs: 120000 })
      const ctl = pageCtl(client); js = ctl.js
      client.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text))
      await client.cmd('Inspector.enable')   // its targetCrashed event fails every pending command at once (lib/cdp.mjs)
      await client.cmd('Runtime.enable')
      await goLive(client, ctl, { port: vite.port, seed, query: `&hitch=${HITCH}` })
      await skipOpening(ctl)
      await closeDialogues(ctl)
      const info = await js(PAGE(seed))
      if (boots === 1) { meta.region = info.region; meta.plan = info.plan; rec = createRecorders({ mu: info.mu, emit, plan: info.plan }) }
      console.log(`   boot ${boots}: driving (${info.status})`)
      let tows = 0, reseats = 0, tPrev = Date.now(), frozen = false
      while (Date.now() < end) {
        await sleep(POLL_MS)
        const tDrain = Date.now()
        const d = await js('window.__ap.drain()')
        const m = machine()   // this poll's machine context
        const lines = d.logs.flatMap(l => { try { return [JSON.parse(l)] } catch { return [] } })
        for (const r of d.nd ?? []) { needsRec.sample(r); appendFileSync(join(dir, 'needs.jsonl'), JSON.stringify({ ...r, t: new Date(r.t).toISOString() }) + '\n') }
        for (const l of lines) needsRec.logLine(l)
        for (const c of d.ch ?? []) needsRec.chore(c)
        for (const k of d.bl ?? []) needsRec.noteBlocked(k)
        for (const j of d.jb ?? []) { const { k, ...x } = j; if (k === 'read') jobsRec.read(x.found, x.takeable); else jobsRec[k === 'take' ? 'take' : k === 'done' ? 'done' : 'fail'](x) }
        rec.feed(d.s, lines)   // samples and run-log lines in the order they happened (§4.1)
        for (const s of d.s) if (watch(s.t, s.rs)) frozen = true
        // FEAT-393: each closed stretch is priced by par from the route's own points (the page keeps them; null = the route changed since)
        for (const st of rec.takeStretches()) {
          const pts = await js(`window.__ap.pts(${st.rk}, ${st.a - PAR_MARGIN_M}, ${st.b + PAR_MARGIN_M})`)
          const par = pts && parWindow(pts, st.a, st.b)
          if (par > 0) { rec.parStretch(st, par); appendFileSync(join(dir, 'stretches.jsonl'), JSON.stringify(rec.stretches.at(-1)) + '\n') }
        }
        for (const e of lines) { if (e.e === 'tow' || e.e === 'lifeLost' || e.e === 'runEnd') pending.push({ t: e.real, x: e.pos?.[0], z: e.pos?.[2], v: +((e.spd ?? 0) * 3.6).toFixed(1), rec: 'run', kind: e.e, ...(e.e === 'tow' ? { to: e.to, towKm: e.km } : {}), capture: false }) }
        for (const r of d.out) rec.trouble(r)
        for (const r of d.sur) rec.surprise(r)
        tows = d.tows; reseats = d.reseats
        // recorder 1: one perf line per poll
        const p = d.perf, fr = p.frames
        const span = Math.max(0.5, (tDrain - tPrev) / 1000)   // the time the frames cover: since the last drain, or the last quiet() after a screenshot
        for (const f of fr) frameHist[Math.min(500, Math.round(f))]++
        perfTot.frames += fr.length; perfTot.s += span; perfTot.hitches += p.hitches.length; perfTot.hitch100 += p.hitches.filter(h => h.ms >= 100).length
        perfTot.heap0 ??= p.heapMB; perfTot.heapMax = Math.max(perfTot.heapMax, p.heapMB); perfTot.heapEnd = p.heapMB
        for (const [k, v] of Object.entries(p.cpu)) perfTot.cpu[k] = (perfTot.cpu[k] ?? 0) + v
        const last = d.s.at(-1)
        mach.loadMax = Math.max(mach.loadMax, m.load ?? 0); mach.harnessMax = Math.max(mach.harnessMax, m.harness ?? 0); mach.chromeMax = Math.max(mach.chromeMax, m.chrome ?? 0); mach.nodeMax = Math.max(mach.nodeMax, m.node ?? 0)
        const sorted = [...fr].sort((a, b) => a - b)
        appendFileSync(join(dir, 'perf.jsonl'), JSON.stringify({ t: new Date().toISOString(), fps: +(fr.length / span).toFixed(1), span: +span.toFixed(1), load: m.load, harness: m.harness, chrome: m.chrome, node: m.node, p95: sorted[Math.floor(sorted.length * 0.95)] ?? null, worst: sorted.at(-1) ?? null,
          cpu: p.cpu, hitches: p.hitches.length, hitchEv: p.hitches.length ? p.hitches.map(h => [h.ms, h.prog, h.ev]) : undefined, heapMB: p.heapMB, chunks: p.chunks, pending: p.pending, tris: p.tris, calls: p.calls, x: last && Math.round(last.x), z: last && Math.round(last.z), v: last && +(last.v * 3.6).toFixed(0), mode: d.mode }) + '\n')
        for (const h of p.hitches) {   // at its own time: the sample nearest it places it on the route
          if (h.ms < 100 || !d.s.length) continue
          const at = d.s.reduce((a, b) => Math.abs(b.t - h.t) < Math.abs(a.t - h.t) ? b : a)
          pending.push({ t: h.t, x: Math.round(at.x), z: Math.round(at.z), v: +(at.v * 3.6).toFixed(1), rec: 'perf', kind: 'hitch', ms: h.ms, cpu: h.cpu, unattr: h.unattr, prog: h.prog, ev: h.ev, top: h.top, capture: false })
        }
        // the events: a place capture and a shot each, worst first, at most one per CAPTURE_GAP_S and CAPTURES_MAX per world
        const batch = pending.splice(0)
        for (const e of [...batch].sort((a, b) => severity(b) - severity(a))) {
          if (e.capture && captures < CAPTURES_MAX && e.t - lastCap >= CAPTURE_GAP_S * 1000) {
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
        if (d.ended) { why = 'the run ended'; break }
        // FROZEN (§4.5): the driver drives and its route arc has not gained 30 m in FROZEN_S (rolling back and forth is not progress)
        if (frozen) { why = 'frozen'; writeEvent({ t: Date.now(), x: Math.round(last?.x ?? 0), z: Math.round(last?.z ?? 0), v: 0, rec: 'undrivable', kind: 'frozen', mode: d.mode, trail: rec.trailRows(), capture: null }); break }
      }
      status.tows += tows; status.reseats += reseats
      if (why === 'the run ended') status.ended++
      failed = 0
    } catch (e) {
      why = `failed: ${e.message}`
      status.hung++; failed++
      if (client && /CDP timeout/.test(e.message)) console.log('   ' + await freezeProbe(client).catch(() => 'no probe'))
      writeEvent({ t: Date.now(), rec: 'run', kind: 'bootFailed', why: e.message.slice(0, 300), capture: null })
    }
    // the run log of this boot, whole (src/run-log.js saveNow, its download caught)
    try { const text = await js('window.__ap?.saveLog()'); if (text) writeFileSync(join(dir, `runlog-${boots}.jsonl`), text) } catch {}
    console.log(`   boot ${boots} over (${why}) · ${(rec.m / 1000).toFixed(1)} km so far · ${evLines.length} events${errors.length ? ` · ${errors.length} page errors, first: ${String(errors[0]).slice(0, 160)}` : ''}`)
    try { client?.close() } catch {}
    cleanup(); chromeCleanup = null
    if (Date.now() >= end) break
  }
  // the summary
  const pct = q => { const n = frameHist.reduce((a, b) => a + b, 0); let c = 0; for (let i = 0; i < frameHist.length; i++) { c += frameHist[i]; if (c >= q * n) return i } return null }
  const r = rec.summary()
  const by = {}; for (const e of evLines) by[`${e.rec}.${e.kind}`] = (by[`${e.rec}.${e.kind}`] ?? 0) + 1
  const sum = { ...meta, driver: DRIVER ? { name: DRIVER_ARG, ...DRIVER } : { name: 'pace', pace: PACE }, solo: meta.solo === null ? null : meta.solo && mach.harnessMax === 0, machine: mach, wallS: Math.round((Date.now() - t0) / 1000), boots, ...status, ...r,
    ...(NEEDS || JOBS ? { needs: needsRec.summary() } : {}),
    ...(JOBS ? { jobs: jobsRec.summary() } : {}),
    events: by, worldDamage: evLines.filter(e => e.rec === 'damage' && e.world).length,
    perf: { fps: +(perfTot.frames / Math.max(1, perfTot.s)).toFixed(1), p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), worst: frameHist.findLastIndex(x => x > 0),
      hitches: perfTot.hitches, hitch100: perfTot.hitch100, heapMB: { start: perfTot.heap0, max: perfTot.heapMax, end: perfTot.heapEnd },
      cpuMsPerS: Object.fromEntries(Object.entries(perfTot.cpu).map(([k, v]) => [k, +(v / Math.max(1, perfTot.s)).toFixed(1)]).sort((a, b) => b[1] - a[1])) } }
  writeFileSync(join(dir, 'summary.json'), JSON.stringify(sum, null, 1))
  artboard(dir, seed, evLines)
  console.log(`   pace (share of driving time held by): ${Object.entries(r.pace ?? {}).map(([k, v]) => `${k} ${v} %`).join(' · ')} · surprises ${r.surprises.unfair} unfair of ${r.surprises.assessed}, worst ${r.surprises.worstG} g`)
  if (JOBS) { const j = jobsRec.summary(), n = needsRec.summary(); console.log(`   jobs: ${j.delivered} delivered of ${j.taken} taken (${j.failed} failed ${JSON.stringify(j.failWhy)}) · $${j.payout} over ${j.km} km · ranks ${JSON.stringify(j.grades)} · median time/par ${j.medianRatio} · board read ${j.board.reads}x (${j.board.empty} empty, ${j.board.nothingTakeable} nothing takeable) · money $${n.money.start} -> $${n.money.end} (min $${n.money.min})`) }
  console.log(`world ${seed} done: ${r.km} km at ${r.meanKmh} km/h (driving) · ${sum.tows} tows, ${sum.reseats} reseats, ${sum.ended} run ends · ${evLines.length} events (${sum.worldDamage} world-signal damage) · ${sum.perf.fps} fps, p99 ${sum.perf.p99} ms, ${sum.perf.hitch100} hitches ≥ 100 ms`)
  return sum
}

console.log(`FEAT-390 autoplay → ${OUT} · ${build.branch}@${build.commit}${build.dirty ? ' (uncommitted src/data)' : ''} · ${Math.round(TOTAL_S / 60)} min, a new world every ${Math.round(WORLD_S / 60)} min · pace ×${PACE}`)
mkdirSync(OUT, { recursive: true })
const tEnd = Date.now() + TOTAL_S * 1000
let first = true
while (Date.now() < tEnd - 120000) {
  const seed = first && arg('seed') ? +arg('seed') : randomInt(1, 2 ** 31)   // CLAUDE.md § Seeds: every world random unless pinned
  first = false
  // a world that throws outside its boots (a full disk, say) is reported, and the night goes on with the next one
  try { await world(seed, Math.min(WORLD_S, (tEnd - Date.now()) / 1000)) } catch (e) { console.log(`world ${seed} FAILED: ${e.stack ?? e}`); await sleep(30000) }
}
process.exit(0)
