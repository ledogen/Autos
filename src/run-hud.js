// src/run-hud.js — the run HUD's scrollers (rank, energy, hunger), promise lines and job-due text (QUAL-38 step 5).
//
// Moved out of main.js unchanged. It owns the meters' private state (_emEls, _rtEls, _rtBeatT, _jpRoot, _spill, …).
// What it needs from main.js arrives once through initRunHud: the systems it reads, the haul/boss/mission helpers, and
// getters for the two main.js `let`s that are re-pointed (missionSystem on a rebuild, _haul per load). main.js calls
// _updateEnergyMeter / _updateRankTimer / _updateJobDue / _updateJobPromise per frame from loop(), reads _jobDueText
// (a live binding) and _jobBeat, and hands _previewEat to the inventory wiring.

import { DAY_PARAMS } from './day.js'
import { formatMass } from './units.js'   // FEAT-408
import { STAGE_COLOR, HUNGER_COLOR, RANK_COLOR } from './ui-colors.js'
import { ITEMS, foodSatietyH } from '../data/items.js'
import { formatGameDuration } from './offer-board.js'
import { RANK_THRESHOLDS_DEFAULT, clockPar } from './par.js'
import { deedsFor, missionDockLines } from './economy.js'
import { ITEM_LOST } from './feedback-lines.js'
import { RANK_TIMER_PARAMS, RANK_ORDER, rankBarMode, deedPips, pipCells, pipLayout, rankTimerLayout, rankTimerFrame, tapeX, heartbeatStep } from './rank-timer.js'
import { hintFire } from './hints.js'
import { endJobPrompt } from './park-badge.js'
import { playGlassBreak } from './glass-audio.js'
import { playHeartbeat } from './heartbeat-audio.js'   // BUG-303 / DEC-627

let storySystem, daySystem, paperRouteSystem, getMission, getHaul, _haulAboard, _missionKind, _bossLive, _bossRows, _hudHtml, _kitAtCamp, _cargoHealth
export function initRunHud (deps) {
  ({ storySystem, daySystem, paperRouteSystem, getMission, getHaul, _haulAboard, _missionKind, _bossLive, _bossRows, _hudHtml, _kitAtCamp, _cargoHealth } = deps)
}

// ── FEAT-342 (DEC-555): the scrollers ──────────────────────────────────────────────────────
// Rank, energy and hunger share ONE geometry (index.html .sc): a label, then a tape of equal-width cells sliding under a fixed
// arrow at the view's middle, toward the next state (the creep is the only warning). tapeX (rank-timer.js) says where a value
// sits on the tape; the tape is snapped to a device pixel and written only when it moves (PERF-48). TAPE_CELL_W / TAPE_VIEW_W
// are the CSS --sc-cell / --sc-view, in px at Small UI.
const TAPE_CELL_W = 79, TAPE_VIEW_W = 251
export function _tapeTo (strip, x) {
  const dpr = window.devicePixelRatio, t = Math.round((TAPE_VIEW_W / 2 - x) * dpr) / dpr
  if (strip._x !== t) { strip._x = t; strip.style.transform = `translateX(${t}px)` }
}
/** Paint a tape's cells (`<prefix>-<state>`) from the state → color table that owns them (day.js, economy.js). */
function _paintCells (prefix, colours) { for (const k in colours) document.getElementById(`${prefix}-${k}`).style.background = colours[k] }

// ── FEAT-55: the Energy meter and (FEAT-198) hunger under it, top-right under the wallet ───
// The tape is the [fullEnergyH … −sleepDebtMaxH] timeline, one cell a stage, so one in-game hour of waking creeps a different
// distance in each: sleepy and tired are 2 h cells, rested and exhausted are long. Per frame, because the creep is the point.
let _emEls = null, _emOn = false, _emKnots = null, _hmKnots = null
export function _updateEnergyMeter () {
  if (!_emEls) {
    const root = document.getElementById('energy-meter')
    if (!root) return
    _emEls = { root, strip: document.getElementById('em-strip'), hView: document.getElementById('hm-view'), hStrip: document.getElementById('hm-strip'),
      rate: document.getElementById('em-rate'), eGhost: document.querySelector('#energy-meter .sc-ghost'), hGhost: document.querySelector('#hm-view .sc-ghost') }
    _paintCells('em-seg', STAGE_COLOR)
    _paintCells('hm-seg', HUNGER_COLOR)
  }
  const on = storySystem.isActive() && !storySystem.isEntering()
  if (on !== _emOn) {
    _emOn = on
    _emEls.root.style.display = on ? 'block' : 'none'
    if (on) {
      // Cell boundaries from the LIVE thresholds — they are debug sliders, so lay the tapes out each time they come up.
      const full = daySystem.fullEnergyH(), top = _hmTopH()
      _emKnots = [0, full - DAY_PARAMS.sleepyAtH, full - DAY_PARAMS.tiredAtH, full, full - daySystem.debtFloorH()]
      // FEAT-198: hunger's cells are the hungerWords bands from the satiety cap down to 0 h left, then 'hungry' for the hunger
      // ramp (past the ramp the drain is flat, so the arrow stops).
      _hmKnots = [0, ...DAY_PARAMS.hungerWords.map(([h]) => top - h), top + DAY_PARAMS.hungryRampH]
    }
  }
  if (!on) return
  _ghost(_emEls.eGhost, _emKnots, daySystem.fullEnergyH() - (_jobAfter?.energyH ?? 0), daySystem.fullEnergyH() - daySystem.energyH(), _jobAfter)
  _tapeTo(_emEls.strip, tapeX(daySystem.fullEnergyH() - daySystem.energyH(), _emKnots, TAPE_CELL_W))
  const n = daySystem.drainArrows()   // FEAT-409
  if (n !== _emRate) { _emRate = n; _emEls.rate.textContent = '▼'.repeat(n); if (n) hintFire('rate') }
  // FEAT-198 (owner, 2026-11-11): hunger mirrors energy. Hidden with hunger switched off (the debug toggle: hungerWord() is null).
  const hLeft = _hmPreviewH ?? daySystem.fedLeftH()
  const hw = daySystem.hungerWord(hLeft)
  if (hw !== _hmWord) { _hmWord = hw; _emEls.hView.style.display = hw ? '' : 'none' }
  _ghost(_emEls.hGhost, _hmKnots, _hmTopH() - (_jobAfter?.fedLeftH ?? 0), _hmTopH() - hLeft, _jobAfter)
  if (hw) _tapeTo(_emEls.hStrip, tapeX(_hmTopH() - hLeft, _hmKnots, TAPE_CELL_W))
}
/** FEAT-372: while a service checkout is open, the hollow ▽ on each scroller where it will stand after the job's hours
 *  (DaySystem.outlookAfter: the clock's own rules). `o` null clears. The pointer is the offset from the live arrow, pinned
 *  inside the window's faded edges. */
let _jobAfter = null
export function _previewJob (o) { _jobAfter = o }
function _ghost (el, knots, after, now, o) {
  if (!el) return
  el.style.display = o ? 'block' : 'none'
  if (!o) return
  const half = TAPE_VIEW_W / 2 - 40
  el.style.left = `calc(50% - 7px + ${Math.max(-half, Math.min(half, tapeX(after, knots, TAPE_CELL_W) - tapeX(now, knots, TAPE_CELL_W)))}px)`
}
/** FEAT-301 (DEC-438, replacing FEAT-283's green box, which ran off the strip on a big meal): hovering "eat" draws the
 *  hunger strip and its word at the level the meal leaves (DaySystem.leftAfterMeal: the one rule eat() applies). `id` null clears it. */
let _hmPreviewH = null
export function _previewEat (id) {
  const it = id && ITEMS[id]
  _hmPreviewH = it?.kind === 'food' && it.satiety != null ? daySystem.leftAfterMeal(foodSatietyH(id, _kitAtCamp())) : null
}
let _hmWord, _emRate = 0
/** The hunger strip's full end: the satiety cap (FEAT-250: foods stack up to it — DaySystem.eat). */
const _hmTopH = () => DAY_PARAMS.satietyCapH

// ── FEAT-87: the live rank timer — the rank scroller (FEAT-342, DEC-555) ───────────────────
// The job's rank bands — S·A·B·C·D, cut at the thresholds FROZEN at accept × par — are the five cells of a tape slid under a fixed
// arrow by the MISSION clock (the same `elapsed` the result card grades on, so the bar and the letter cannot disagree). Pure
// geometry and the per-frame read live in rank-timer.js (rankTimerLayout / rankTimerFrame / tapeX); this is the DOM. Per frame,
// because the creep IS the display. It sits in the job block (bottom left) with the other two scrollers.
//
// Binding (SM-INV-3 as amended 2026-08-17; FEAT-87 rulings): NO digits on this surface — the only text is the letters on the
// cells. Boundary proximity, never `3:41 remaining`. The creep toward the next cell and the heartbeat in the last escalateS
// seconds before a line are the warning (DEC-555, DEC-560: no glow, no letter tile; DEC-627: the heartbeat is back). The offer's bonus gate is a gold mark on the tape; crossing it plays the "optional item lost"
// beat, crossing the C/D line "too slow". Both are display only — the payout underneath is the same continuous line (SM-INV-4).
//
// NOT ON SCREEN UNTIL IT MATTERS [owner, 2026-10-01]: the bar shows RT.appearS seconds before the S/A line (rank-timer.js `shown`)
// and stays to the end of the job; on a courier job only once the goal is near (R-22).
//
// Sources: a POI/Quick job (missionSystem — countdown / staging / running, with `mission.bonus.gate` as the marked line) or a
// paper round (paperRouteSystem — staging / running). The paper route's letter is graded on par × coverage, which is not known
// until the round is in; the bar draws the full-coverage bands, i.e. the clock you are held to if you serve everyone, and marks
// no gate (rounds carry no bonus item).
const RT = RANK_TIMER_PARAMS
let _rtEls = null, _rtKey = null, _rtLayout = null, _rtPrev = -1
let _rtBeatT = 0, _rtShown = false, _rtPhase = 0, _rtLastNow = 0   // the heartbeat oscillator's phase and last hot frame (0 = calm)
let _rtLetter = null   // FEAT-345: the band last seen under the arrow; a worse one = a line went past
let _rtNearKey = null, _rtNear = false   // R-22: the near-the-goal latch, per job
function _rankTimerSource () {
  const m = getMission()
  if (m && m.mission && (m.state === 'countdown' || m.state === 'staging' || m.state === 'running')) {
    if (m.mission.expired) return null   // FEAT-113: a job that pays nothing has no rank to chase
    // QUAL-36 (DEC-399, superseding DEC-178; DEC-181): a job is HURRIED or CALM. Courier-family jobs and demolition are
    // hurried, and so is fragile since DEC-822; haul and freight are calm (their letter is count / kg, so a time bar would promise a
    // grade the job does not give), so their bar shows the TIP only, no marks. FEAT-361 (DEC-626, DEC-628): every
    // calm job shows it (rank-timer.js rankBarMode); the clock is the mission's own, from the start line, as the tip's.
    const mode = rankBarMode(m.mission)
    // R-22 (owner, 2026-10-24): the bar shows only once the goal is NEAR — the last nearFrac of the
    // route (never under nearMinM) — and stays from there. Latched per job, so a GPS re-plan that
    // lengthens the route cannot take it away again.
    if (_rtNearKey !== m.mission) { _rtNearKey = m.mission; _rtNear = false }
    // DEC-827: a demolition job's clock starts at its first target down, and the bar shows from there (_promiseRows says so till then).
    if (m.mission.rankPar) _rtNear = m.mission.rankT0 != null
    else if (!_rtNear && m.state === 'running') _rtNear = m.routeRemaining() <= Math.max(RT.nearMinM, RT.nearFrac * (m.mission.distance ?? 0))
    return { key: m.mission, elapsed: m.rankElapsed(), par: clockPar(m.mission),
             thresholds: m.mission.terms?.thresholds ?? RANK_THRESHOLDS_DEFAULT,
             gate: mode === 'tip' ? null : m.mission.bonus?.gate ?? null, pips: deedPips(m.mission), job: m.mission, near: _rtNear }
  }
  const p = paperRouteSystem
  if (p && p.isCarrying() && p.run && p.route && !p.run.expired) {
    return { key: p.run, elapsed: p.run.elapsed, par: p.route.par,
             thresholds: p.run.thresholds ?? RANK_THRESHOLDS_DEFAULT, gate: null, pips: true }   // a round's deed is its letter's too (settleFlat)
  }
  return null
}
// ── R-17: THE PROMISE LINES — "Cargo 14 bundles aboard", and a courier's "Clock S rank - 02:10" ──
// One format on every type (owner, 2026-10-24), in a box in the job block. FEAT-342 (DEC-560) took the live Deed and Item rows
// out: the rank scroller's creep says what is about to be lost. The courier's clock (Q-6, owner 2026-10-31) is the held band's
// line as a countdown until the scroller shows (R-22); the scroller then replaces it.
function _promiseRows (m) {
  const p = paperRouteSystem
  if (p?.isCarrying() && p.run && !p.run.expired) return _clockRow(p.run, p.run.elapsed, 'rank')   // FEAT-400: a round's letter is its clock's too
  const j = m.mission
  if (!j || !m.isOnJob() || j.expired || j.failed || !j.fromPoi) return null
  const kind = _missionKind(j)
  if (kind === 'haul') { const n = getHaul()?.mission === j ? _haulAboard() : j.bundles; return [{ label: 'Cargo', what: `${n} bundle${n === 1 ? '' : 's'} aboard` }, ...(_clockRow(j, m.rankElapsed(), 'pay') ?? [])] }
  if (kind === 'freight') return [{ label: 'Cargo', what: formatMass(j.cargoKg) }, ...(_clockRow(j, m.rankElapsed(), 'pay') ?? [])]
  if (kind) return null
  if (j.rankPar && j.rankT0 == null && !_rtShown) return [{ label: 'Clock', what: 'starts at first hit' }]   // DEC-827 [DEFAULT] wording
  return _clockRow(j, m.rankElapsed(), 'rank')
}
/** The clock from the start of the job to the moment the scroller shows (null from there): what the held band is worth, a rank, or on a
 *  haul or freight job the tip alone (DEC-181, DEC-628: the letter there is the count or the kg). FEAT-400: papers and calm jobs too,
 *  their clock was first seen as the S ran out. Pay, never "tip": the range on the card holds it (DEC-872). [DEFAULT] the two pay wordings. */
function _clockRow (key, e, earns) {
  if (_rtShown || !_rtLayout || _rtKey !== key) return null
  const b = _rtLayout.bands.find(b => e < b.t1)
  if (!b || !isFinite(b.t1)) return null
  // BUG-245: the minutes are padded too, so the line keeps one width and the box never shifts.
  const s = Math.max(0, b.t1 - e), mm = Math.floor(s / 60), ss = Math.floor(s % 60)
  return [{ label: 'Clock', what: `${earns === 'pay' && b.letter === 'S' ? 'top' : b.letter} ${earns} - ${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')} real time` }]   // FEAT-400: beside Due in, which is game time. DEC-567: one line, "S rank - 02:56"
}
// BUG-245: the rows (labels) are built only when they change; the live text is then written into the SAME elements.
let _jpRoot = null, _jpKey = null
export function _updateJobPromise () {
  if (!_jpRoot) { _jpRoot = document.getElementById('job-promise'); if (!_jpRoot) return }
  const rows = storySystem.isActive() && !storySystem.isEntering() ? (_bossLive() ? _bossRows() : _promiseRows(getMission())) : null   // FEAT-326 (DEC-528)
  const key = rows ? rows.map(r => r.label).join('|') : ''
  if (key !== _jpKey) {
    _jpKey = key
    _jpRoot.innerHTML = rows ? rows.map(r => `<div class="jp-row"><span class="jp-l">${r.label}</span><span class="jp-text"></span></div>`).join('') : ''
    _jpRoot.style.display = key ? 'block' : 'none'
  }
  rows?.forEach((r, i) => _hudHtml(_jpRoot.children[i].querySelector('.jp-text'), r.what))
}
// R-23 (owner, 2026-10-24): the top-center readout lands the bad news LIVE — the moment the job turns,
// not on the result card. Persistent while the condition holds; a partial spill flashes for a beat.
const HUD_BEAT_S = 3
let _spill = { key: null, aboard: -1, lost: 0, until: 0 }
export function _jobBeat (m) {
  const j = m.mission
  if (!j) return null
  if (j.failed) return j.fragile ? `CARGO DESTROYED · ${endJobPrompt('clean up', 'Cargo destroyed')} (1 h, no pay)` : `CARGO LOST · ${endJobPrompt('abandon', 'Abandon job')} (no pay)`   // HTML
  if (j.cargoOut) return 'TIRE OUT OF THE BED · go back for it'   // FEAT-144
  if (j.bundles && getHaul()?.mission === j) {
    const aboard = _haulAboard(), now = performance.now() / 1000
    if (_spill.key !== j) _spill = { key: j, aboard, lost: 0, until: 0 }
    if (aboard < _spill.aboard) { _spill.lost += _spill.aboard - aboard; _spill.until = now + HUD_BEAT_S }
    else if (now >= _spill.until) _spill.lost = 0
    _spill.aboard = aboard
    if (aboard === 0) return 'LOAD LOST · nothing left in the bed'
    if (now < _spill.until) return `${_spill.lost} BUNDLE${_spill.lost > 1 ? 'S' : ''} LOST`   // the Cargo row says what is left (R-29)
  }
  return null
}
// R-30 (owner, 2026-10-24): "due in" moved UP into the top readout beside the distance ("1.24 km to go ·
// due in 2h 05m") so the overlay under it is one box (#job-promise). This keeps the string current.
export let _jobDueText = ''
/** The live job's deadline on the day clock (hours), or null: no job, or it is past due. One read for the due text and the sleep card (FEAT-405). */
export function _liveDueH () {
  if (!storySystem.isActive() || storySystem.isEntering()) return null
  const m = getMission(), p = paperRouteSystem
  if (m?.isOnJob() && !m.mission?.expired) return m.mission?.dueH ?? null
  if (p?.isCarrying() && !p.run?.expired) return p.run?.dueH ?? null
  return null
}
export function _updateJobDue () {
  const h = _liveDueH()
  _jobDueText = Number.isFinite(h) ? formatGameDuration(Math.max(0, h - daySystem.clockH())) : ''   // FEAT-395: a noFail job past due reads 0, not below
}
export function _updateRankTimer () {
  if (!_rtEls) {
    const root = document.getElementById('rank-timer')
    if (!root) return
    _paintCells('rt-seg', RANK_COLOR)
    _rtEls = { root, strip: document.getElementById('rt-strip'), gate: document.getElementById('rt-gate'), beat: document.getElementById('rt-beat'),
               pips: { whole: document.getElementById('rt-pip'), half: document.getElementById('rt-half') }, pipX: null, pipKey: '' }
  }
  const E = _rtEls
  const src = (storySystem.isActive() && !storySystem.isEntering()) ? _rankTimerSource() : null
  if (!src) {
    if (_rtKey !== null) {       // the job ended or was put down: hide once, forget the layout
      _rtKey = null; _rtLayout = null; _rtShown = false
      E.root.style.display = 'none'
      E.root.classList.remove('rt-lost', 'rt-slow')
    }
    return
  }
  if (src.key !== _rtKey) {
    // A new job in hand: lay the tape out from its contract (the gate's mark is the only part that moves with it).
    _rtKey = src.key
    _rtLayout = rankTimerLayout(src.par, src.thresholds, src.gate)
    _rtPrev = -1; _rtShown = false; _rtLetter = null
    E.root.classList.remove('rt-lost', 'rt-slow')
    E.root.style.display = 'none'
    E.gate.classList.remove('lost')
    E.root.classList.toggle('rt-deeds', src.pips)   // DEC-822: the deed rule, drawn at the B and C lines (index.html .rt-pip)
    E.gate.style.display = _rtLayout?.gateT != null ? 'block' : 'none'
    if (_rtLayout?.gateT != null) E.gate.style.left = `${tapeX(_rtLayout.gateT, _rtLayout.tape, TAPE_CELL_W)}px`
  }
  if (!_rtLayout) return
  const e = src.elapsed
  const f = rankTimerFrame(_rtLayout, e, _rtPrev < 0 ? e : _rtPrev, RT)
  _rtPrev = e
  // A paper round shows appearS before the S/A line; a courier job when the goal is near (R-22, `src.near`); then to the end.
  const shown = src.near != null ? src.near : f.shown
  _rtShown = shown
  E.root.style.display = shown ? 'block' : 'none'
  if (!shown) return
  _tapeTo(E.strip, tapeX(e, _rtLayout.tape, TAPE_CELL_W))
  // DEC-848: the deed the job would settle for if it arrived now, off the result card's own rule (a load's condition moves the lines)
  const lines = src.job && missionDockLines(src.job), health = lines ? _cargoHealth(src.job) : 1
  const cells = pipCells(l => deedsFor(l, health, lines)), pipKey = `${cells.whole}|${cells.half}|${f.letter}`
  if (E.pipX !== E.strip._x || E.pipKey !== pipKey) {   // the deed pips ride their lines
    E.pipX = E.strip._x; E.pipKey = pipKey
    const at = pipLayout(cells, E.pipX, TAPE_CELL_W, TAPE_VIEW_W)
    for (const k in at) {
      const p = at[k], el = E.pips[k]
      el.classList.toggle('none', !p)
      if (!p) continue
      el.style.transform = `translateX(calc(${p.right}px - 100%))`
      if (el.textContent !== p.text) el.textContent = p.text
      el.classList.toggle('bare', !p.label); el.classList.toggle('off', !p.tick)
      el.classList.toggle('past', RANK_ORDER.indexOf(f.letter) >= cells[k])   // DEC-822: a pip whose line went past is struck (CSS)
    }
  }
  // BUG-303: a line went past (FEAT-87's event) = the synthesized side-window break, once per rank missed (owner 2026-12-03: preferred over the FEAT-345 mug sample).
  if (_rtLetter && f.letter !== _rtLetter) playGlassBreak()
  _rtLetter = f.letter
  // The beats. A beat holds for RT.beatS (the CSS animation runs the flash; the class is removed on the clock so a second beat can
  // re-trigger it). Both fire once, on the crossing frame.
  const now = performance.now() / 1000
  // BUG-303 / DEC-627: the heartbeat returns, sound only. Calm (`_rtLastNow` 0) steps with dt 0; the pause-safe dt cap is the old one.
  const hb = heartbeatStep(_rtPhase, f.intensity, _rtLastNow ? Math.min(0.1, now - _rtLastNow) : 0, f.heavy, RT)
  _rtPhase = hb.phase; _rtLastNow = f.intensity > 0 ? now : 0
  if (hb.beat) playHeartbeat(hb.level)
  if (f.lost || f.slow) {
    E.root.classList.remove('rt-lost', 'rt-slow')
    void E.root.offsetWidth    // restart the CSS animation if a beat is already playing
    E.root.classList.add(f.lost ? 'rt-lost' : 'rt-slow')
    E.beat.textContent = f.lost ? ITEM_LOST : 'Too slow, job still pays'
    if (f.lost) E.gate.classList.add('lost')
    _rtBeatT = now + RT.beatS
  } else if (_rtBeatT && now >= _rtBeatT) {
    _rtBeatT = 0
    E.root.classList.remove('rt-lost', 'rt-slow')
  }
}

