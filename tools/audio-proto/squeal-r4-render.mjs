// tools/audio-proto/squeal-r4-render.mjs — FEAT-398 round 4: renders src/tire-audio.js ITSELF offline in pure node (no
// browser, DEC-630). The real module runs on webaudio-node.mjs's graph, with src/engine-audio.js swapped for
// engine-audio-node.mjs by a loader hook, driven at 60 fps by the round-3 slip sweeps (breakaway, slide, donut).
//   node tools/audio-proto/squeal-r4-render.mjs [out dir=wip/audio/tyre-screech] [--control=<git rev>] [--variant=<name>]
// --control renders that revision's tire-audio.js as r4-control-*.wav (the stock synth from main, same sweeps).
// --variant=b renders the round-4 code with VARIANTS.b's constants swapped in (source text replace), as r4b-*.wav.
// Everything is level-checked against the donut hold (3-5 s RMS); the stats line per take goes to stdout.
import { register } from 'node:module'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { NodeAudioContext, seedRandom, wav16 } from './webaudio-node.mjs'
import { RANGER_PARAMS as P } from '../../data/ranger.js'

const ROOT = new URL('../../', import.meta.url)
const SRC = new URL('src/', ROOT).href
const STAND_IN = new URL('engine-audio-node.mjs', import.meta.url).href
// tire-audio.js imports exactly two siblings: engine-audio.js (swapped) and suspension.js (the real one, from src/ even
// when the module under test is a temp copy).
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve (s, c, next) {
  if (s === './engine-audio.js') return { url: ${JSON.stringify(STAND_IN)}, shortCircuit: true }
  if (s === './suspension.js') return { url: ${JSON.stringify(SRC + 'suspension.js')}, shortCircuit: true }
  return next(s, c)
}`))

// Round-4 knobs a variant may swap (the constant's whole declaration line prefix → its new value).
const VARIANTS = {
  b: { SCREECH_JIT: 0.06, TEAR_GAIN: 0.42, SHIMMER_DEPTH: 0.6 },
}

const args = process.argv.slice(2)
const OUT = args.find(a => !a.startsWith('--')) || 'wip/audio/tyre-screech'
const control = args.find(a => a.startsWith('--control='))?.slice(10)
const variant = args.find(a => a.startsWith('--variant='))?.slice(10)
mkdirSync(OUT, { recursive: true })
const tmp = mkdtempSync(join(tmpdir(), 'sq4-'))

let file = new URL('src/tire-audio.js', ROOT).pathname, tag = 'r4'
if (control) { file = join(tmp, 'tire-audio.js'); writeFileSync(file, execFileSync('git', ['show', `${control}:src/tire-audio.js`], { cwd: ROOT.pathname })); tag = 'r4-control' }
if (variant) {
  let s = readFileSync(file, 'utf8')
  for (const [k, v] of Object.entries(VARIANTS[variant])) {
    const re = new RegExp(`(const ${k}\\s*=\\s*)[-0-9.]+`)
    if (!re.test(s)) throw new Error('variant knob not found: ' + k)
    s = s.replace(re, `$1${v}`)
  }
  file = join(tmp, 'tire-audio.js'); writeFileSync(file, s); tag = 'r4' + variant
}

const SR = 48000, FPS = 60
let run = 0
async function render (secs, slipAt, speedAt, name) {
  seedRandom(398)
  globalThis.__audioCtx = new NodeAudioContext(SR)
  const m = await import(pathToFileURL(file).href + '?run=' + run++)
  m.ensureTireAudio()
  const fn = P.mass * 9.81 / 4
  const y = globalThis.__audioCtx.render(secs, FPS, t => {
    const v = speedAt(t)
    m.updateTireAudio({
      position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, velocity: { x: v, y: 0, z: 0 },
      wheelDebug: [0, 1, 2, 3].map(i => ({ fn, vLong: i >= 2 ? slipAt(t, i - 2) : 0, vLat: 0 })),
      rimOnRoad: [false, false, false, false], wheelOmega: [0, 1, 2, 3].map(() => v / P.wheelRadius),
    }, P, () => 0)
  })
  const w = wav16(y, SR)
  writeFileSync(join(OUT, `${tag}-${name}.wav`), w.buf)
  let e = 0; for (let i = 3 * SR; i < 5 * SR; i++) e += y[i] * y[i]
  console.log(`${tag}-${name}.wav  rms ${w.rms.toFixed(1)} dBFS  peak ${w.peak.toFixed(1)}  3-5 s rms ${(10 * Math.log10(e / (2 * SR) + 1e-20)).toFixed(1)}`)
}

// The round-3 sweeps (rear wheels only, full static load, on asphalt), so r4 sits beside r3 on the Sounds tab.
// donut: the control scenario (tools/audio-proto/scenarios/screech-current.js): 0 -> 12 m/s over 1.5 s, held, out by 6 s, at 10 m/s
await render(7, t => t > 1 && t < 6 ? 12 * Math.min(1, (t - 1) / 1.5) * Math.min(1, (6 - t) / 1) : 0, () => 10, 'donut')
// breakaway: slip creeps 0.2 -> 4 m/s over 8 s with a 1.3 Hz stick-slip wobble, rolling at 5 m/s
await render(8, (t, w) => Math.max(0, 0.2 + 3.8 * t / 8 + 0.5 * Math.sin(2 * Math.PI * 1.3 * t + w)), () => 5, 'breakaway')
// slide: slip 1 -> 9 m/s over 3 s, held, back to 1 by 8 s, at 15 m/s
await render(8, t => 1 + 8 * Math.min(1, t / 3) * Math.min(1, (8 - t) / 3), () => 15, 'slide')
