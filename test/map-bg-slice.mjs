/**
 * test/map-bg-slice.mjs — PERF-46: the map's sheet rebuild stays cut to the frame budget.
 *
 * The rebuild (src/map2d.js _bgWork) is one generator that yields between units of work, and _stepBackground
 * reads the clock between units. The failure mode is silent: drop a `yield` from a tile builder and the map still
 * draws, it just stalls a frame for tens of milliseconds the second after every pan or zoom.
 *
 * So this runs the REAL rebuild on a headless Map2D (canvas calls stubbed) under a FAKE CLOCK that advances one
 * tick per height sample (road._coarseH and the water system's raw height): the work every unit is made of. It
 * checks, for a close view (ground level 0, glyphs on) and the widest the map zooms out to (level 2, water
 * queries over ~20 km):
 *   1. no step runs past its budget by more than UNIT_MAX samples — the largest piece of work that cannot stop
 *      part-way (a water cell's flow trace, a row of a tile). A builder that lost a `yield` overruns by thousands;
 *   2. the job ends and swaps a finished sheet in.
 * Then through the real render(), on cold tiles: a canvas resize (it froze the PC 1.8 s)
 * and a world change (_buildRoad's _bgZoom = 0) also rebuild inside the budget, frame by frame. The resize keeps the old sheet on
 * screen meanwhile, unstretched and with its ground in place; the world change shows no sheet at all until the new one is in (BUG-184).
 * What it cannot see: work that samples nothing (the draw's canvas calls, a ground tile's texel loop). Those are
 * measured in the browser: wip/perf-46/probe.mjs, numbers in PERF-46.
 */

import { RoadSystem } from '../src/road.js'
import { WaterSystem } from '../src/water.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { parseWorldSeed } from '../src/seed.js'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'

let clock = 0
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true, writable: true })
const TICK = 1e-3   // ms per height sample: the fake clock's only source of time
const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] : () => {}, set: (t, k, v) => { t[k] = v; return true } })
const canvas = (width = 0, height = 0) => ({ width, height, getContext: () => ctx })
globalThis.document = { createElement: () => canvas() }
globalThis.ImageData = class { constructor (w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4) } }
globalThis.Path2D = class { moveTo () {} lineTo () {} }
const { Map2D } = await import('../src/map2d.js')

const UNIT_MAX = 4000          // samples a step may overrun its budget by; the observed worst is printed
const BUDGET = 10              // ms — BG_SLICE_MS
const SEED = '6'               // the test seed
let failures = 0
const check = (cond, msg) => { if (!cond) { console.error('  FAIL:', msg); failures++ } }

const ws = parseWorldSeed(SEED)
const road = new RoadSystem(ws, RANGER_PARAMS)
const coarse = road._coarseH.bind(road)
road._coarseH = (x, z) => { clock += TICK; return coarse(x, z) }
const { rawHeightWorld } = makeTerrainHeadless(ws, RANGER_PARAMS, null)
const water = new WaterSystem(ws, RANGER_PARAMS, (x, z) => { clock += TICK; return rawHeightWorld(x, z) })

// The map at the owner's canvas (1045 × 700 CSS px at 2× — 2090 × 1400 device px), its fields set as _resize would.
const m = Object.create(Map2D.prototype)
Object.assign(m, {
    _road: road, _getWater: () => water, _getSeed: () => ws, _tileMemo: new Map(), _coverMemo: new Map(),
    _cssW: 1045, _cssH: 700, _dpr: 2, _bgOffX: 523, _bgOffY: 350, _panX: 0, _panZ: 0,
    _bg: canvas(4180, 2800), _bgNext: canvas(),
})
m._sheetRect = m._computeSheet(m._cssW, m._cssH)

for (const [name, zoom] of [['close (level 0, glyphs)', 1.0], ['widest', 0.11]]) {
    m._zoom = zoom
    m._startBackground()
    const job = m._bgJob
    let overMax = 0, steps = 0
    while (m._bgJob && steps < 1e6) {
        const t = clock
        m._stepBackground(BUDGET)
        overMax = Math.max(overMax, (clock - t) - BUDGET)
        steps++
    }
    const over = Math.max(0, Math.round(overMax / TICK))
    console.log(`  ${name}: zoom ${zoom}, ground level ${job.lv}, ${job.todo.length} tiles, ${steps} steps of ${BUDGET / TICK} samples, worst overrun ${over} samples`)
    check(!m._bgJob && m._bgZoom === zoom, `${name}: the job did not finish and swap`)
    check(over <= UNIT_MAX, `${name}: a step ran ${over} samples past its budget (> ${UNIT_MAX}) — a builder lost a yield`)
}

// render() itself: every overlay stubbed, the background path real.
const blits = []
Object.assign(m, {
    _open: true, _legendWas: '', _dpr: 2, _zoomInit: true, _canvas: canvas(2090, 1400), _layoutW: 1045, _layoutH: 700,
    _ctx: new Proxy({}, { get: (t, k) => k === 'drawImage' ? (...a) => blits.push(a) : () => {}, set: () => true }),
})
m._legendState = () => ''
for (const k of ['_paintLegend', '_checkParamChange', '_syncRegionWindow', '_playOutgrewMap', '_keyPan', '_padStep', '_updateHover', '_canTeleport',
    '_drawCampZones', '_drawTunnels', '_drawCustomers', '_drawPois', '_drawFog', '_drawWaypoint', '_drawMission', '_drawStartArrow', '_drawCar', '_drawCollar', '_drawCarEdge',
    '_drawOfferCard', '_drawPadCursor', '_drawCursorCoords']) m[k] = () => false
globalThis.window = { devicePixelRatio: 2 }
const frames = (name) => {   // render() until the rebuild is in; returns the frames' blits while it was not
    const during = []
    let worst = 0, n = 0
    m._tileMemo.clear(); m._coverMemo.clear()
    do {
        const t = clock, before = m._bg
        blits.length = 0
        m.render()
        worst = Math.max(worst, (clock - t) - BUDGET); n++
        if (m._bg === before) during.push([...blits])
    } while (m._bgJob && n < 1e6)
    const over = Math.max(0, Math.round(worst / TICK))
    console.log(`  ${name}: ${n} frames, worst overrun ${over} samples`)
    check(over <= UNIT_MAX, `${name}: a frame ran ${over} samples past its budget (> ${UNIT_MAX}): the sheet was rebuilt whole in one frame`)
    check(during.length > 1, `${name}: the rebuild was not spread over frames`)
    return during
}
m._zoom = 1.0; m._bgDirty = true
frames('settle')
const old = { sheet: m._bg, w: m._cssW * 2, h: m._cssH * 2 }
m._layoutW = 1345; m._layoutH = 700   // 300 px wider
const held = frames('resize')
const mid = m._sheet()
for (const [img, x, y, w, h] of held.map(b => b[0] ?? [])) {
    if (img !== old.sheet || w !== old.w || h !== old.h || Math.abs(x + w / 2 - mid.cx) > 1 || Math.abs(y + (old.h - 700) / 2) > 1) {
        check(false, `resize: the old sheet is not on screen in place and to scale (at ${x}, ${y}, ${w} × ${h})`); break
    }
}
check(m._bg.width === 1345 * 2 * 2 && m._bgBox.w === 1345 * 2, 'resize: the finished sheet is not the new size')
m._bgZoom = 0; m._bgDirty = true
check(frames('world change').every(b => b.length === 0), 'world change: the last world\'s sheet was drawn under the rebuild')

// PERF-61: a story map copies play's network once per revision, however often a job's route asks for a wider ring.
let copies = 0
const play = { _worldSeed: ws, _network: new Map([['a', {}]]), _networkRev: 7, _proto: { radius: 2500 }, exportNetwork: () => ({}) }
const s = Object.assign(Object.create(Map2D.prototype), { _open: true, _netClient: {}, _pumpToken: 0, _streamCenter: { x: 0, z: 0 }, _getSeed: () => ws, _getRegion: () => ({ x: 0, z: 0, r: 2500 }),
    _playNetSource: () => play, _radiusSteps: () => [400, 2700], _road: { setRadius () {}, adoptNetwork () { copies++ } } })
const pump = () => { s._streaming = true; s._pump() }
pump(); pump()
check(copies === 1 && s._streamFull && !s._streaming, `the same network was copied ${copies} times for two opens`)
play._networkRev++; pump()
check(copies === 2, 'a changed play network was not copied again')
s._road = { ...s._road }; pump()
check(copies === 3, 'a rebuilt map kept no copy of play\'s network')

// FEAT-428: the arrows step from place to place: nearest the truck first, then the nearest in that quarter of the map, else stay.
{ const at = (id, x, z, more) => ({ id, x, z, ...more })
  const g = Object.assign(Object.create(Map2D.prototype), { _stepId: null, _getCar: () => ({ x: 0, z: 0 }), _getNextStop: () => null, _deferBgRedraw () {}, _restreamIfDrifted () {},
    _getPois: () => [at('mute', 1, 1), at('hid', 2, 0, { hidden: true }), at('a', 50, 0), at('b', 300, 40), at('c', 200, 190), at('d', 60, 400), at('e', -900, 0)],
    _getBoard: () => ({ sells: q => q.id === 'b', status: id => ({ source: id !== 'mute' && id !== 'b' }) }) })
  const walk = (...steps) => { g._stepId = null; return steps.map(([x, z]) => (g._step(x, z), g._stepId)).join() }
  const U = [0, -1], D = [0, 1], L = [-1, 0], R = [1, 0]
  check(walk(U, R, D, L, L) === 'a,b,c,e,e', `the walk went ${walk(U, R, D, L, L)}`)
  check(walk(D) === 'a' && g._panX === 50 && g._panZ === 0 && g._tracking === false, 'the first press is not the place nearest the truck, centered') }

// FEAT-428 (DEC-337): B lets go of the place stepped to though the pad's cursor stands on it; the legend hides what is under it from the mouse.
{ const { pad } = await import('../src/gamepad.js'), legend = {}, shop = { id: 'shop', x: 500, z: 0 }
  const m = Object.assign(Object.create(Map2D.prototype), { _sheetRect: { cx: 400, cy: 300 }, _stepId: null, _panX: 0, _panZ: 0, _zoom: 1, _canvas: { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) }, _legendEl: legend,
    _getPois: () => [shop], _getNextStop: () => null, _getCar: () => ({ x: 0, z: 0 }), _hoverLocked: () => false, _deferBgRedraw () {}, _restreamIfDrifted () {},
    _getBoard: () => ({ sells: () => true, status: () => null, view: () => ({ count: 0, name: 'shop' }) }) })
  const card = () => { m._padStep(); m._updateHover(); return m._hoverView?.name ?? null }
  const key = (key) => { let took = false; m._onKeyDown({ key, stopPropagation () { took = true }, preventDefault () {} }); return took }
  const move = (x, y, target = m._canvas) => m._onMouseMove({ clientX: x, clientY: y, movementX: 3, movementY: 0, target })
  const letGo = (who) => {
    key('ArrowRight'); check(card() === 'shop', `${who}: stepped to a place, no card`)
    check(key('Escape') && card() === null && card() === null && m._panX === 500, `${who}: let go of the place, its card is still up`)
    check(!key('Escape'), `${who}: a second B does not fall through to close the map`) }
  pad.active = true; pad.mouseLive = false
  letGo('pad')
  m._panBy(1, 0, 0.001); check(card() === 'shop', 'pad: after a pan the cursor does not answer again')
  letGo('pad again'); key('ArrowRight'); check(card() === 'shop', 'pad: after letting go a step shows no card')
  pad.active = false; card(); move(400, 300); check(card() === 'shop', 'the mouse on a place, no card')
  letGo('keys, the mouse resting there'); move(401, 300); check(card() === 'shop', 'the mouse moved on the place, no card')
  move(402, 300, legend); check(card() === null && m._hoverX === undefined, 'the legend answers for the place under it')
  m._dragging = true; m._lastX = 402; m._lastY = 300; move(410, 300, legend); check(m._hoverX === 410 && m._panX === 492, 'a drag over the legend stops'); m._dragging = false }

if (failures) { console.error(`map-bg-slice: ${failures} failure(s)`); process.exit(1) }
console.log('map-bg-slice: PASS')
