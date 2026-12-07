// src/scenario-view.js — the scenario's light columns, HUD readout and result cards (QUAL-38 step 6).
//
// Moved out of main.js unchanged. It owns the columns' private state (_scnGroup, _scnPairs). What it needs from main.js
// arrives once through initScenarioView: the systems it reads, the column materials (main.js builds them with _ringMat,
// which registers them for the night glow), and getters for the roadSystem, _paperScenario and _paperSizeIdx `let`s.
// It writes none of main.js's state.

import * as THREE from 'three'
import { formatTime } from './par.js'
import { PAPER_PARAMS } from './paper-route.js'

let scenarioSystem, scenarioLeaderboard, paperRouteSystem, scene, _scnColMat, _groundSampleY, getRoadSystem, getPaperScenario, getPaperSizeIdx
export function initScenarioView (deps) {
  ({ scenarioSystem, scenarioLeaderboard, paperRouteSystem, scene, _scnColMat, _groundSampleY, getRoadSystem, getPaperScenario, getPaperSizeIdx } = deps)
}

const _SCN_COL_R = 0.35     // m
const _SCN_COL_H = 14       // m
const _SCN_COL_SINK = 1.5   // m
const _scnColGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true)
let _scnGroup = null
let _scnPairs = []   // { kind, idx, x, z, meshes:[left,right], seated }

export function _clearScenarioColumns () {
  if (_scnGroup) scene.remove(_scnGroup)   // geometry + materials are shared singletons
  _scnGroup = null
  _scnPairs = []
}
export function _buildScenarioColumns (def) {
  _clearScenarioColumns()
  _scnGroup = new THREE.Group()
  _scnGroup.name = 'scenario-columns'
  scene.add(_scnGroup)
  const add = (pose, kind, idx) => {
    // Body +X (the road's right) at this heading — the yaw rotation of (1, 0, 0).
    const rx = Math.cos(pose.heading), rz = -Math.sin(pose.heading)
    const meshes = [-1, 1].map(side => {
      const m = new THREE.Mesh(_scnColGeo, _scnColMat[kind])
      m.scale.set(_SCN_COL_R, _SCN_COL_H, _SCN_COL_R)
      m.position.set(pose.x + rx * def.gateHalfWidth * side, 0, pose.z + rz * def.gateHalfWidth * side)
      m.renderOrder = 5
      _scnGroup.add(m)
      return m
    })
    _scnPairs.push({ kind, idx, x: pose.x, z: pose.z, meshes, seated: false })
  }
  if (def.kind === 'circuit') {   // FEAT-363: gates[0] is the start/finish line (white); the rest are gates
    def.gates.forEach((g, i) => add(g, i ? 'gate' : 'start', i))
  } else {
    add(def.start, 'start', 0)
    def.gates.forEach((g, i) => add(g, 'gate', i))
    add(def.finish, 'finish', 0)
  }
  _seatScenarioColumns()
}
/**
 * Stand each pair on the road. A gate 1.5 km away is not streamed yet, so its first height is the
 * bare terrain; the 10 Hz poll keeps re-sampling until the road surface is under it, then stops.
 * One height per pair (the centerline), so the pair stays level across a cambered road.
 */
export function _seatScenarioColumns () {
  for (const p of _scnPairs) {
    if (p.seated) continue
    const y = _groundSampleY(p.x, p.z)
    for (const m of p.meshes) m.position.y = y - _SCN_COL_SINK + _SCN_COL_H * 0.5
    if (getRoadSystem()?.sampleRoadTopY(p.x, p.z) != null) p.seated = true
  }
}
/** A gate goes dark the moment it is crossed — the crossing confirmation. */
export function _syncScenarioColumns () {
  for (const p of _scnPairs) {
    const on = p.kind !== 'gate' || !scenarioSystem.passed[p.idx]
    for (const m of p.meshes) m.visible = on
  }
}

export function _renderScenarioUI () {
  const hud = document.getElementById('mission-hud')
  const panel = document.getElementById('scenario-panel')
  if (panel) delete panel.dataset.result   // BUG-109: set again below while it shows a result
  if (!hud || !panel) return
  const hudText = hud.querySelector('.hud-text') ?? hud
  const sc = scenarioSystem
  const show = (el, on) => { el.style.display = on ? 'block' : 'none' }
  switch (sc.state) {
    case 'countdown':
      show(panel, false); show(hud, true)
      hudText.innerHTML = `<span class="mh-count">${Math.max(1, Math.ceil(sc.countdown))}</span>`
      break
    case 'running':
      show(panel, false); show(hud, true)
      if (sc.isCircuit()) {   // FEAT-363: lap n / N, this lap, best lap, total
        const best = sc.bestLap()
        hudText.textContent = `lap ${Math.min(sc.lapTimes.length + 1, sc.laps)} / ${sc.laps}   ${formatTime(sc.lapElapsed())}`
          + `   best ${best != null ? formatTime(best) : '--'}   total ${formatTime(sc.elapsed)}`
          + (sc.lapVoided() ? '   missed a gate, lap not counted' : '')
      } else {
        hudText.textContent = `${formatTime(sc.elapsed)}   gate ${sc.gatesPassed()} / ${sc.def.gates.length}`
      }
      break
    case 'done': {
      show(hud, false); show(panel, true)
      panel.dataset.result = ''   // BUG-109: a result card — the pad drives through it (menu-nav.js)
      const r = sc.result
      const title = document.getElementById('sp-title')
      if (title) title.textContent = `scenario · ${sc.def.name}` + (sc.isCircuit() ? ` · ${sc.laps} laps${sc.reverse ? ' · reverse' : ''}` : '')
      const status = !r.valid
        ? `<span class="sp-miss">missed ${r.missed} gate${r.missed === 1 ? '' : 's'} &mdash; time not recorded</span>`
        : r.newBest ? '<span class="sp-best">NEW BEST</span>'
        : r.rank ? `<span class="mp-dim">#${r.rank} on the board</span>`
        : '<span class="mp-dim">off the board</span>'
      const rows = scenarioLeaderboard.entries(sc.boardKey).slice(0, 5)
        .map((e, i) => `<tr class="${r.valid && r.rank === i + 1 ? 'sp-you' : ''}"><td>${i + 1}</td>`
          + `<td>${formatTime(e.elapsed)}</td><td class="mp-dim">${new Date(e.at).toLocaleDateString()}</td><td class="mp-dim">${e.gearbox ?? ''}</td></tr>`)
        .join('')
      // FEAT-363: a circuit lists its laps, the best one marked.
      const laps = r.lapTimes ? '<br>' + r.lapTimes.map((t, i) => `<span class="${t === r.bestLap ? 'sp-best' : 'mp-dim'}">lap ${i + 1} ${formatTime(t)}</span>`).join(' &nbsp;') : ''
      document.getElementById('sp-body').innerHTML =
        `<span class="mp-big">${formatTime(r.elapsed)}</span><br>${status}${laps}`
        + (rows ? `<table class="sp-board">${rows}</table>` : '')
      break
    }
    default:
      show(hud, false); show(panel, false)
  }
}

/** The scenario's result card (#scenario-panel), from the paper round's result or a run-ender. */
export function _renderPaperScenarioCard ({ over = null } = {}) {
  const panel = document.getElementById('scenario-panel')
  if (!panel) return
  const r = over ? null : paperRouteSystem.result
  const valid = !!r && !r.abandoned && !r.outOfPapers && !r.expired && !!r.letter
  const n = r?.customers ?? PAPER_PARAMS.tiers[getPaperSizeIdx()]
  const board = `${getPaperScenario().id}:${n}`
  let status
  if (over) status = `<span class="sp-miss">${over} &mdash; no time</span>`
  else if (!valid) status = `<span class="sp-miss">${r?.abandoned ? 'abandoned' : 'not every paper delivered'} &mdash; no time</span>`
  else {
    if (r._boardKey !== board) { r._sub = scenarioLeaderboard.submit(board, r.elapsed); r._boardKey = board }   // once per result
    const sub = r._sub
    status = `<b>${r.letter}</b> &nbsp;<span class="mp-dim">par ${formatTime(r.par)}</span> &nbsp;`
      + (sub.newBest ? '<span class="sp-best">NEW BEST</span>' : sub.rank ? `<span class="mp-dim">#${sub.rank} on the board</span>` : '<span class="mp-dim">off the board</span>')
  }
  const rows = scenarioLeaderboard.entries(board).slice(0, 5)
    .map((e, i) => `<tr class="${valid && r._sub?.rank === i + 1 ? 'sp-you' : ''}"><td>${i + 1}</td>`
      + `<td>${formatTime(e.elapsed)}</td><td class="mp-dim">${new Date(e.at).toLocaleDateString()}</td><td class="mp-dim">${e.gearbox ?? ''}</td></tr>`)
    .join('')
  document.getElementById('sp-title').textContent = `scenario · ${getPaperScenario().name} · ${n} customers`
  document.getElementById('sp-body').innerHTML = (valid ? `<span class="mp-big">${formatTime(r.elapsed)}</span><br>` : '') + status
    + (rows ? `<table class="sp-board">${rows}</table>` : '')
  document.getElementById('paper-panel').style.display = 'none'
  panel.style.display = 'block'
  panel.dataset.result = ''   // BUG-109: a result card — the pad drives through it (menu-nav.js)
}
