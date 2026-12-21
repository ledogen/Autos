// test/tire-squeal-continuous.mjs — FEAT-398 round 5 (DEC-764): the screech's threshold is a CONTINUOUS carcass
// stick-slip cycle, never a gate. (1) Pure: stickSlipStrength is 1 at the screech floor and 0 from SKIP_END; the cycle
// rate stickSlipHz rises with slip and falls with load. (2) Offline: renders the real src/tire-audio.js through
// tools/audio-proto/squeal-r4-render.mjs --check (breakaway = the threshold case, slide, donut) and fails if the
// screech bus's gain is ever cut ≥ 20 dB below the sound on both sides or flips sign (> 0.1 % / > 0.5 per s).
// Round 4's random on/off skipping scored 6-9 % cut and 14-23 flips/s on the breakaway; this model scores 0 / 0.
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stickSlipStrength, stickSlipHz } from '../src/tire-audio.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'

const fail = []
if (stickSlipStrength(1.0) !== 1 || stickSlipStrength(0.5) !== 1) fail.push('strength not 1 at/below the floor')
if (stickSlipStrength(6) !== 0 || stickSlipStrength(12) !== 0) fail.push('strength not 0 at/above SKIP_END')
if (!(stickSlipStrength(3) > 0 && stickSlipStrength(3) < 1)) fail.push('strength not between at 3 m/s')
const fn = P.mass * 9.81 / 4, h1 = stickSlipHz(1, fn, P), h3 = stickSlipHz(3, fn, P)
if (!(h1 > 10 && h1 < 30)) fail.push(`1 m/s cycle ${h1.toFixed(1)} Hz not 10..30`)
if (!(h3 > h1)) fail.push('cycle rate does not rise with slip')
if (!(stickSlipHz(3, 2 * fn, P) < h3)) fail.push('cycle rate does not fall with load')

const out = execFileSync(process.execPath, [fileURLToPath(new URL('../tools/audio-proto/squeal-r4-render.mjs', import.meta.url)),
  mkdtempSync(join(tmpdir(), 'sq5-')), '--check'], { encoding: 'utf8' }).trim().split('\n')
for (const l of out) if (/screech gain/.test(l)) console.log(l.replace(/ {2}· {2}rms.*/, ''))
if (!out.at(-1).startsWith('PASS')) fail.push(out.at(-1))
console.log(`stick-slip 1 m/s ${h1.toFixed(1)} Hz, 3 m/s ${h3.toFixed(1)} Hz (static load)`)
console.log(fail.length ? 'FAIL: ' + fail.join('; ') : 'PASS: the screech is a continuous stick-slip at the threshold, sustained above it')
if (fail.length) process.exitCode = 1
