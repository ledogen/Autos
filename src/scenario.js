// src/scenario.js — FEAT-62: the scenario run, pure state.
//
// One authored scenario (data/scenarios.js) at a time: a 3-2-1 countdown that holds the truck (the
// Quick Job launch — mission.js COUNTDOWN), a running clock on the fixed physics step, a line of
// gates, and a finish line. main.js owns the world side — seating the truck, the light columns, the
// HUD and the finish card — and calls in here; this module owns the rules.
//
// THE RULES
//   • The clock starts at GO, not at the white start line. The truck is seated just behind it and
//     held through the count, so the line is where you are, not a trigger.
//   • Gates are crossed in ANY order, forwards only (a line crossed backwards does nothing), within
//     gateHalfWidth + GATE_SLACK_M of the centerline — so clipping the shoulder outside a column
//     still counts, but going round the gate through the trees does not.
//   • The finish always ends the run. A run that missed a gate gets a time but no board entry: a
//     soft lock (finish refuses until you drive back up the hill) would be worse than an honest
//     "missed a gate".
//
// A CIRCUIT (kind 'circuit', FEAT-363) is a closed line of gates: gates[0] is the start/finish line and the last gate
// leads back to it. The player picks the lap count (CIRCUIT_LAPS) and the direction before the start. Its rules:
//   • The grid sits just behind the line. The first crossing of the line starts lap 1 (whose time still runs from GO).
//   • Gates count only IN ORDER, in the chosen direction: only the next gate is tested, so a skipped gate stalls the
//     sheet until it is driven, and a gate crossed the wrong way does nothing.
//   • Crossing the line with every gate passed counts the lap. With some gates passed it does NOT: the lap is voided
//     (the HUD says so) and a new one starts there. With none passed it does nothing (rolling back over the line).
//   • Reverse flips every heading and runs the gates backwards from the same line; the grid is `spawnReverse`.
//   • The run ends on the last counted lap, so a circuit result is always valid. One board per (laps, direction).
//
// Pure: no THREE, no DOM. Car position comes in through getCar(); results go to the injected
// Leaderboard. Driven only from main.js's fixed-step block, so a frame spike can neither stretch the
// clock nor step over a line (one segment test per line per step — the FEAT-31 lab gate pattern).

export const COUNTDOWN_S = 3      // s — the same start count a Quick Job uses
export const GATE_SLACK_M = 3     // m — crossing tolerance beyond each column
export const CIRCUIT_LAPS = [3, 5, 7]   // FEAT-363 (owner, 2026-12-04): the lap counts a circuit offers
const VOID_NOTE_S = 4             // s — the HUD's "lap not counted" note stays up this long

/** The leaderboard key: a trial's id; a circuit's id + lap count + direction, so times on one board compare. */
export function boardKey (def, laps, reverse) {
  return def.kind === 'circuit' ? `${def.id}:${laps}:${reverse ? 'reverse' : 'forward'}` : def.id
}

/** Body-forward unit vector for a heading (forward = (-sin h, 0, -cos h), the seat convention). */
function fwd (h) { return { x: -Math.sin(h), z: -Math.cos(h) } }

/** Pre-compute a crossing line from an authored pose. */
function line (pose, halfW) {
  const f = fwd(pose.heading)
  return { x: pose.x, z: pose.z, fx: f.x, fz: f.z, halfW }
}

/** Signed distance ahead of the line, and absolute distance along it from the center. */
function measure (l, px, pz) {
  const dx = px - l.x, dz = pz - l.z
  return { along: dx * l.fx + dz * l.fz, lat: Math.abs(dx * -l.fz + dz * l.fx) }
}

/** True when the car went from behind the line to on/past it this step, inside the gate. */
export function crossedLine (l, ax, az, bx, bz) {
  const a = measure(l, ax, az), b = measure(l, bx, bz)
  if (!(a.along < 0 && b.along >= 0)) return false
  // Lateral offset AT the crossing point, not at either end — a fast diagonal crossing would
  // otherwise be judged by a sample up to a meter away from where it actually crossed.
  const t = a.along / (a.along - b.along)
  const lx = ax + (bx - ax) * t, lz = az + (bz - az) * t
  return measure(l, lx, lz).lat <= l.halfW
}

export class ScenarioSystem {
  /**
   * @param {object} deps
   * @param {() => {x:number, z:number}} deps.getCar — the truck's CG in world XZ
   * @param {import('./leaderboard.js').Leaderboard} deps.leaderboard
   * @param {() => void} [deps.onChange] — fired on every state change (not on clock ticks)
   */
  constructor ({ getCar, leaderboard, onChange = () => {} }) {
    this._getCar = getCar
    this.leaderboard = leaderboard
    this._onChange = onChange
    this.def = null
    this.state = 'idle'          // 'idle' | 'countdown' | 'running' | 'done'
    this.countdown = 0
    this.elapsed = 0
    this.passed = []             // per gate: crossed this run
    this.result = null
    this._gates = []
    this._finish = null
    this._last = null            // car XZ at the previous step
    // FEAT-363 circuit state (unused by a trial)
    this.laps = 0                // laps to drive
    this.reverse = false
    this.spawn = null            // the grid pose for this direction (def.spawn or def.spawnReverse)
    this.boardKey = null
    this._order = []             // gate indices in driving order; [0] is the line
    this._next = 0               // position in _order of the next gate to cross
    this.lapTimes = []           // counted laps, s
    this._lapStart = 0           // elapsed at the start of the current lap
    this._voidAt = -Infinity     // elapsed when the last lap was voided
  }

  isActive () { return this.state !== 'idle' }
  /** The countdown holds the truck (main.js feeds this to setLaunchHold, like the Quick Job). */
  isHeld () { return this.state === 'countdown' }
  gatesPassed () { return this.passed.filter(Boolean).length }
  isCircuit () { return this.def?.kind === 'circuit' }
  lapElapsed () { return this.elapsed - this._lapStart }
  bestLap () { return this.lapTimes.length ? Math.min(...this.lapTimes) : null }
  /** The last lap was voided (a gate missed) within the last few seconds — the HUD shows it. */
  lapVoided () { return this.elapsed - this._voidAt < VOID_NOTE_S }
  /**
   * FEAT-363 (DEC-645): the authored pose of the next line to cross, which main.js hands the GPS as its target; null
   * unless running. A circuit: the next gate in driving order (the line before lap 1 and once every gate of the lap
   * is done). A trial: the first gate not yet passed, in authored (driving) order, then the finish.
   */
  nextGate () {
    if (this.state !== 'running') return null
    const g = this.def.gates
    return this._finish === null ? g[this._order[this._next % this._order.length]] : g.find((_, i) => !this.passed[i]) ?? this.def.finish
  }

  /**
   * FEAT-363 (DEC-648): the next `k` lines to cross, in driving order, for a GPS that never runs out between two gates. A
   * circuit wraps across laps (the line again after the last gate) and stops at the final crossing; a trial ends at the finish.
   */
  nextGates (k = 2) {
    if (this.state !== 'running') return []
    const g = this.def.gates
    if (this._finish !== null) return [...g.filter((_, i) => !this.passed[i]), this.def.finish].slice(0, k)
    const n = this._order.length, out = []
    for (let j = this._next; out.length < k; j++) {
      if (this.lapTimes.length + Math.floor((j - 1) / n) >= this.laps) break   // past the final line
      out.push(g[this._order[j % n]])
    }
    return out
  }

  /**
   * Arm a scenario. The caller has already seated the truck at this.spawn's pose (def.spawn, or
   * def.spawnReverse for a reversed circuit — the same choice, made by the caller before the seat).
   * A circuit takes `laps` (one of CIRCUIT_LAPS) and `reverse`; a trial ignores both.
   */
  enter (def, { laps = CIRCUIT_LAPS[0], reverse = false } = {}) {
    this.def = def
    const hw = def.gateHalfWidth + GATE_SLACK_M
    const circuit = def.kind === 'circuit'
    this.laps = circuit ? laps : 0
    this.reverse = circuit && reverse
    this.spawn = this.reverse ? def.spawnReverse : def.spawn
    this.boardKey = boardKey(def, laps, this.reverse)
    const n = def.gates.length
    this._gates = def.gates.map(g => line(this.reverse ? { ...g, heading: g.heading + Math.PI } : g, hw))
    this._order = def.gates.map((_, i) => this.reverse ? (n - i) % n : i)
    this._finish = circuit ? null : line(def.finish, hw)
    this.restart()
  }

  /** Back to the count with a clean sheet. The caller re-seats the truck. */
  restart () {
    if (!this.def) return
    this.state = 'countdown'
    this.countdown = COUNTDOWN_S
    this.elapsed = 0
    this.passed = this._gates.map(() => false)
    this.result = null
    this._last = null
    this._next = 0
    this.lapTimes = []
    this._lapStart = 0
    this._voidAt = -Infinity
    this._onChange()
  }

  exit () {
    this.def = null
    this.state = 'idle'
    this.result = null
    this._last = null
    this._onChange()
  }

  /** One fixed physics step. */
  update (dt) {
    if (this.state === 'countdown') {
      this.countdown -= dt
      if (this.countdown <= 0) { this.state = 'running'; this.elapsed = 0; this._onChange() }
      this._last = null
      return
    }
    if (this.state !== 'running') return
    this.elapsed += dt

    const c = this._getCar()
    const last = this._last
    this._last = { x: c.x, z: c.z }
    if (!last) return
    if (this._finish === null) { if (this._stepCircuit(last, c)) this._onChange(); return }

    let changed = false
    for (let i = 0; i < this._gates.length; i++) {
      if (this.passed[i]) continue
      if (crossedLine(this._gates[i], last.x, last.z, c.x, c.z)) { this.passed[i] = true; changed = true }
    }
    if (crossedLine(this._finish, last.x, last.z, c.x, c.z)) {
      const missed = this.passed.filter(p => !p).length
      const board = missed === 0 ? this.leaderboard.submit(this.def.id, this.elapsed) : { rank: null, newBest: false }
      this.result = { elapsed: this.elapsed, missed, valid: missed === 0, ...board }
      this.state = 'done'
      changed = true
    }
    if (changed) this._onChange()
  }

  /** FEAT-363: one step of a circuit (the rules in the header). Returns true when the state changed. */
  _stepCircuit (last, c) {
    const n = this._order.length
    // _next: 0 = the line not yet crossed, 1 … n−1 = the next gate's place in _order, n = every gate done.
    if (crossedLine(this._gates[0], last.x, last.z, c.x, c.z)) {
      if (this._next === 0) { this._next = 1; return true } // the first crossing: lap 1 is under way (timed from GO)
      if (this._next === n) {                              // every gate, in order: the lap counts
        this.lapTimes.push(this.elapsed - this._lapStart)
        if (this.lapTimes.length >= this.laps) {
          const board = this.leaderboard.submit(this.boardKey, this.elapsed)
          this.result = { elapsed: this.elapsed, missed: 0, valid: true, lapTimes: [...this.lapTimes], bestLap: this.bestLap(), ...board }
          this.state = 'done'
          return true
        }
      } else if (this._next > 1) this._voidAt = this.elapsed  // some gates but not all: the lap is voided
      else return false                                    // none: rolled back over the line, nothing to do
      this._lapStart = this.elapsed
      this.passed = this._gates.map(() => false)
      this._next = 1
      return true
    }
    if (this._next === 0 || this._next === n) return false
    const gi = this._order[this._next]
    if (!crossedLine(this._gates[gi], last.x, last.z, c.x, c.z)) return false
    this.passed[gi] = true
    this._next++
    return true
  }
}
