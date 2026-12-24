// test/tire-squeal-continuous.mjs — FEAT-398 round 5 (DEC-764): the screech's threshold is a CONTINUOUS carcass
// stick-slip cycle, never a gate. (1) Pure: stickSlipStrength is 1 at the screech floor and 0 from SKIP_END; the cycle
// rate stickSlipHz rises with slip and falls with load. (2) Offline: renders the real src/tire-audio.js through
// tools/audio-proto/squeal-r4-render.mjs --check (breakaway = the threshold case, slide, donut) and fails if the
// screech bus's gain is ever cut ≥ 20 dB below the sound on both sides or flips sign (> 0.1 % / > 0.5 per s).
// (3) ONSET (FEAT-425, DEC-860): on the real physics, a held 0.5 g corner at 30, 60 and 90 km/h and a 70 % throttle pull-away are
// silent; a full-throttle pull-away and a handbrake turn speak.
// Round 4's random on/off skipping scored 6-9 % cut and 14-23 flips/s on the breakaway; this model scores 0 / 0.
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stickSlipStrength, stickSlipHz, screechLevel } from '../src/tire-audio.js'
import { drive } from './lib/flat-drive.mjs'
import { RANGER_PARAMS as P } from '../data/ranger.js'

const fail = []
if (stickSlipStrength(5) !== 1 || stickSlipStrength(0.5) !== 1) fail.push('strength not 1 at/below the floor')
if (stickSlipStrength(10) !== 0 || stickSlipStrength(12) !== 0) fail.push('strength not 0 at/above SKIP_END')
if (!(stickSlipStrength(7) > 0 && stickSlipStrength(7) < 1)) fail.push('strength not between at 7 m/s')
const fn = P.mass * 9.81 / 4, h1 = stickSlipHz(1, fn, P), h3 = stickSlipHz(3, fn, P)
if (!(h1 > 10 && h1 < 30)) fail.push(`1 m/s cycle ${h1.toFixed(1)} Hz not 10..30`)
if (!(h3 > h1)) fail.push('cycle rate does not rise with slip')
if (!(stickSlipHz(3, 2 * fn, P) < h3)) fail.push('cycle rate does not fall with load')

// the worst wheel's slip per step, from `from` seconds on
const slips = async (from, o) => { const s = []; let n = -30; await drive({ ...o, onStep: vs => { if (++n / 60 > from - 0.5) s.push(Math.max(...vs.wheelDebug.map(w => w.fn > 50 ? Math.hypot(w.vLong || 0, w.vLat || 0) : 0))) } }); return Math.max(...s) }
const corner = kmh => { const v0 = kmh / 3.6; let st = 0; return slips(4, { v0, tMax: 8, input: (t, vs) => {
  const v = Math.hypot(vs.velocity.x, vs.velocity.z)
  st = Math.max(-0.52, Math.min(0.52, st + (0.5 * Math.min(1, t / 1.5) - v * vs.angularVelocity.y / 9.81) * 0.012))
  return { steer: st, throttle: Math.max(0, Math.min(1, (v0 - v) * 0.6 + 0.1)) }
} }) }
for (const [name, slip, quiet] of [
  ...await Promise.all([30, 60, 90].map(async k => [`0.5 g corner at ${k} km/h`, await corner(k), true])),
  ['pull-away at 70 % throttle', await slips(0, { tMax: 4, input: () => ({ throttle: 0.7 }) }), true],
  ['pull-away at full throttle', await slips(0, { tMax: 4, input: () => ({ throttle: 1 }) }), false],
  ['handbrake turn at 50 km/h', await slips(0, { v0: 14, tMax: 2, input: t => ({ handbrake: t > 0.3, steer: 0.3 }) }), false],
]) {
  const l = screechLevel(slip)
  console.log(`onset: ${name}: worst slip ${slip.toFixed(1)} m/s, screech level ${l.toFixed(2)}`)
  if (quiet ? l > 0 : l < 0.9) fail.push(`${name} ${quiet ? 'screeches' : 'does not screech'} (${slip.toFixed(1)} m/s, level ${l.toFixed(2)})`)
}

const out = execFileSync(process.execPath, [fileURLToPath(new URL('../tools/audio-proto/squeal-r4-render.mjs', import.meta.url)),
  mkdtempSync(join(tmpdir(), 'sq5-')), '--check'], { encoding: 'utf8' }).trim().split('\n')
for (const l of out) if (/screech gain/.test(l)) console.log(l.replace(/ {2}· {2}rms.*/, ''))
if (!out.at(-1).startsWith('PASS')) fail.push(out.at(-1))
console.log(`stick-slip 1 m/s ${h1.toFixed(1)} Hz, 3 m/s ${h3.toFixed(1)} Hz (static load)`)
console.log(fail.length ? 'FAIL: ' + fail.join('; ') : 'PASS: the screech is a continuous stick-slip at the threshold, sustained above it')
if (fail.length) process.exitCode = 1
