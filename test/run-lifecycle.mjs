// GATE (QUAL-41 lifecycle slice): one story run's life in main.js, which node cannot import, so these read its source.
// Each check names the finding it pins (.planning/audits/QUAL-41/lifecycle.md) and fails on the code before its fix.
//   LIFE-01 the tutorial's load back freezes the snapshot as data (the live wallet / bag / alignment are reset under it)
//   LIFE-02 a run is won once: _endRun refuses a second win, and a reload's boss world is already done
//   LIFE-03 the region exit drops the boss world (signs, end marker, rubble)
//   LIFE-05 the hop to the tutorial seed appends to the run's log series
//   LIFE-06 leaving an ended run by the pause menu downloads its log in the click
//   and the job-system audit (2026-12-22): the shop posts no jobs over one in hand; a seat brings the haul bundles in the
//   bed along and leaves the others; an unanswered item card holds the save; no pump opens under a result card
//   BUG-341: an offer with no route is never shown (the board posts them, world-sweep counts them)
import { readFileSync } from 'node:fs'
import * as THREE from 'three'

const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
let fails = 0
const ok = (c, m) => { console.log(`  [${c ? ' ok ' : 'FAIL'}] ${m}`); if (!c) fails++ }
/** The text from `head` to the first line that closes it at `close` (a top-level function: '\n}\n'). */
const body = (head, close = '\n}\n') => { const i = src.indexOf(head); return i < 0 ? '' : src.slice(i, src.indexOf(close, i)) }

ok(/JSON\.parse\(JSON\.stringify\(\{ \.\.\._runSnapshot\(\)/.test(body('function _returnToRunWorld (')),
    'LIFE-01: _returnToRunWorld copies the snapshot as data, as a save does')
// Every read of the board's offers in main.js is one of two: _takeableOffers (the parked panel, the brake, the map card), which
// keeps only an offer with a plan, and the map diamond's status, which drops one already known to have none.
ok(src.match(/offerBoard\??\.offers\(/g).length === 2
    && /offerBoard\.offers\(poiId, now\)\.filter\(o => offerBoard\.spec\(o\)\?\.family === 'papers' \|\| _planOffer\(o\)\)/.test(body('function _takeableOffers ('))
    && /offerBoard\.offers\(poiId, now\)\.filter\(o => o\.route !== null\)/.test(src), 'BUG-341: an offer with no route is hidden')
ok(/if \(kind === 'win' && _endlessWon\) return/.test(body('function _endRun (')), 'LIFE-02: _endRun refuses a second win')
ok(/done: _endlessWon/.test(body('function _buildBossWorld (')), 'LIFE-02: a won run\'s boss world is built done')
const clear = body('function _clearBossWorld (')
ok(/_legSigns\.clear\(\)/.test(clear) && /bossSlide\.clear\(\)/.test(clear) && /scene\.remove\(_boss\.marker\)/.test(clear)
    && /_clearBossWorld\(\)/.test(body('onRegionExit: () => {', '\n  },\n')), 'LIFE-03: onRegionExit drops the boss world')
const hop = body('function _playTutorial (')
ok(/_tutHopLog = runLog\.series\(\)/.test(hop) && hop.indexOf('_tutHopLog =') < hop.indexOf('storySystem.exit()')
    && /_pendingResume\?\.runLog \?\? _tutHopLog/.test(body('onRegionLive: (', '\n  },\n')), 'LIFE-05: the tutorial hop carries the run\'s log series')
ok(/'pm-menu'\)\?\.addEventListener\('click', \(\) => \{[^\n]*_downloadRunLog\(\)/.test(src)
    && /_downloadRunLog\(\)/.test(body("document.getElementById('pm-story')?.addEventListener('click'", '\n  }\n')),
    'LIFE-06: pause menu "main menu" / "free roam" out of an ended run download its log')

/** A top-level main.js function, run on stand-ins for what it reads. */
const run = (name, deps) => new Function(...Object.keys(deps), `${body(`function ${name} (`)}\n}\nreturn ${name}()`)(...Object.values(deps))

const jobs = src.match(/\n  jobs: (\(\) => .*),\n/)?.[1] ?? '() => null'
const shopJobs = (held) => new Function('_servicePoi', '_jobHeld', '_takeableOffers', 'daySystem', `return (${jobs})()`)({ id: 's' }, () => held, () => ['o'], { clockH: () => 7 })
ok(shopJobs(false)?.length === 1 && shopJobs(true)?.length === 0 && /const offers = serviceScreen\.jobs\(\)/.test(src), 'the shop posts its jobs, and none while a job is in hand')

{ // the truck was at x = 0 and is now seated at x = 500, turned 90 degrees; bundle 1 is in the bed, bundle 2 on the road behind
  const V = THREE.Vector3, Q = THREE.Quaternion, turn = new Q().setFromAxisAngle(new V(0, 1, 0), Math.PI / 2)
  const bodies = { 1: { p: new V(0.2, 1, 1.5), q: new Q() }, 2: { p: new V(3, 0, 9), q: new Q() } }
  const chassis = { p: new V(), q: new Q() }, _fP = new V()
  run('_restrapFreight', {
    _freight: null, _loose: null, _loadFreight () {}, _loadLoose () {}, _haul: { handles: [1, 2] }, _haulQd: new Q(), _fP,
    _inBed: h => bodies[h].p.distanceTo(chassis.p) < 3,
    _bedLocalPose: h => ({ p: bodies[h].p.clone().sub(chassis.p).toArray(), q: bodies[h].q.toArray() }),   // the chassis was unturned
    _bedPoint: at => { chassis.p.set(500, 2, 0); _fP.set(at.x, at.y, at.z).applyQuaternion(turn).add(chassis.p); return { v: {}, q: turn, w: {} } },
    physicsEngine: { setTransform: (h, p, q) => { bodies[h].p.copy(p); bodies[h].q.copy(q) }, setVelocity () {}, wake () {} },
  })
  ok(bodies[1].p.distanceTo(new V(501.5, 3, -0.2)) < 1e-9 && bodies[1].q.angleTo(turn) < 1e-6 && bodies[2].p.x === 3,
    `a seat brings the bundle in the bed along, in its place, and leaves the one that fell out (${bodies[1].p.toArray().map(n => n.toFixed(2))})`)
}

const saveBlock = (job, paper) => run('_saveBlock', { missionSystem: { isOnJob: () => false, ...job }, paperRouteSystem: { isCarrying: () => false, ...paper },
  _jobSnapshot: () => null, serviceCenter: { pending: () => false }, fuelStop: { isOpen: false }, runTaken: () => false })
const card = { state: 'done', result: { award: {} } }
ok(saveBlock(card, {}) && saveBlock({}, card) && saveBlock({ state: 'done', result: {} }, {}) === null, 'a result card with an item to choose holds the save; one without does not')

const at = (state) => run('_pumpInReach', { storySystem: { isActive: () => true, isEntering: () => false }, _campUi: null, _campBusy: false, _pumpsShut: () => false,
  missionSystem: { state }, paperRouteSystem: { state: 'idle' }, vehicleState: { position: { x: 0, z: 0 } }, poiSystem: { list: () => [{ x: 0, z: 0, pumpZones: [{}] }] },
  overDropZone: () => true, PARK_SLACK: 0 })
ok(at('idle') && at('done') === null && /pump && \([^)]*_shopAfterCard/.test(src), 'the pump waits out the result card, then opens')

{ // FEAT-326: an attempt live in the save is ended aloud by the first tick after Continue, never dropped in silence
  const field = src.match(/\n    boss: (.*?),\s+\/\//)?.[1] ?? 'null'
  const saved = (live, lost) => new Function('_bossLive', '_bossLost', `return ${field}`)(() => live, lost)
  ok(saved(true, false) === true && saved(false, true) === true && saved(false, false) === false, 'FEAT-326: the save says an attempt is live, also until the resumed one has been ended')
  let why = null
  new Function('_bossLost', '_bossFail', '_boss', 'vehicleState', `${body('function _bossTick (')}\n}\n_bossTick(0.1)`)(true, w => { why = w }, null, { position: {} })
  ok(why && /_bossLost = !!s\.boss/.test(body('function _restoreRun (')), 'FEAT-326: Continue with an attempt live fails it, as any failed attempt')
  ok(/_edgeBusy/.test(body('function _autosave (')), 'FEAT-326: no save between the fail and the seat at the camp')
}

console.log(fails ? `\nrun-lifecycle: ${fails} FAIL` : '\nrun-lifecycle: all ok')
process.exit(fails ? 1 : 0)
