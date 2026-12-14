// tools/audio-proto/squeal-r3-render.mjs — FEAT-398 round 3: renders the recorded-squeal player OFFLINE in node,
// no browser. It runs the SAME curves (squealLayers, rate by road speed, SQUEAL_GAIN, the 0.06 s smoothing)
// that src/tire-audio.js drives on the Web Audio nodes, on a slip trace, and writes 48 kHz stereo WAVs.
//   node tools/audio-proto/squeal-r3-render.mjs [out dir=wip/audio/tyre-screech]
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { squealLayers, SQUEAL_PLAYER as P } from '../../src/tire-audio.js'

const OUT = process.argv[2] || 'wip/audio/tyre-screech'
const SR = 48000, TC = 0.06, VOL = 0.5
const tmp = mkdtempSync(join(tmpdir(), 'sq3r-'))
const layers = ['breakaway', 'slide', 'squeal'].map(n => {
  const o = join(tmp, n + '.raw')
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `assets/audio/tire/${n}.flac`, '-ac', '1', '-ar', '32000', '-f', 'f32le', o])
  const b = readFileSync(o); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))
})
const SRC_RATE = 32000 / SR   // buffer samples per output sample at playback rate 1

function render (secs, slipAt, speedAt, wheels, name) {
  const n = Math.round(secs * SR), out = new Float32Array(n)
  const a = 1 - Math.exp(-1 / (TC * SR))
  const st = wheels.map((w, i) => layers.map((l, k) => ({ pos: ((i * 1.7 + k * 0.9) * 32000) % l.length, g: 0 })))
  for (let i = 0; i < n; i++) {
    const t = i / SR, v = speedAt(t)
    const rate = P.RATE_LO + (P.RATE_HI - P.RATE_LO) * Math.min(1, v / P.V_REF)
    let m = 0
    wheels.forEach((w, wi) => {
      const lv = squealLayers(slipAt(t, wi))
      for (let k = 0; k < 3; k++) {
        const s = st[wi][k], L = layers[k], tgt = VOL * P.GAIN[k] * lv[k] * w
        s.g += a * (tgt - s.g)
        const p = Math.floor(s.pos), f = s.pos - p
        m += s.g * (L[p % L.length] * (1 - f) + L[(p + 1) % L.length] * f)
        s.pos = (s.pos + rate * SRC_RATE) % L.length
      }
    })
    out[i] = m
  }
  const pcm = Buffer.alloc(n * 4), hdr = Buffer.alloc(44)
  let pk = 0, e = 0
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, out[i])); pk = Math.max(pk, Math.abs(out[i])); e += out[i] ** 2; const q = Math.round(v * 32767); pcm.writeInt16LE(q, i * 4); pcm.writeInt16LE(q, i * 4 + 2) }
  hdr.write('RIFF'); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write('WAVEfmt ', 8); hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(2, 22)
  hdr.writeUInt32LE(SR, 24); hdr.writeUInt32LE(SR * 4, 28); hdr.writeUInt16LE(4, 32); hdr.writeUInt16LE(16, 34); hdr.write('data', 36); hdr.writeUInt32LE(pcm.length, 40)
  writeFileSync(join(OUT, name), Buffer.concat([hdr, pcm]))
  console.log(name, 'rms dBFS', (10 * Math.log10(e / n)).toFixed(1), 'peak dBFS', (20 * Math.log10(pk)).toFixed(1))
}
const rear = [0, 1]   // two slipping rear wheels, full load, on asphalt (weight 1), like the control scenario
// the control scenario's trace (tools/audio-proto/scenarios/screech-current.js): 0 -> 12 m/s over 1.5 s, held, out by 6 s; road speed 10 m/s
const donut = t => t > 1 && t < 6 ? 12 * Math.min(1, (t - 1) / 1.5) * Math.min(1, (6 - t) / 1) : 0
render(7, donut, () => 10, [1, 1], 'r3-donut.wav')
// breakaway: slip creeps 0.2 -> 4 m/s over 8 s with a 1.3 Hz stick-slip wobble, rolling at 5 m/s
render(8, (t, w) => Math.max(0, 0.2 + 3.8 * t / 8 + 0.5 * Math.sin(2 * Math.PI * 1.3 * t + w)), () => 5, [1, 1], 'r3-breakaway.wav')
// slide: slip 1 -> 9 m/s over 3 s, held, back to 1 by 8 s, at 15 m/s
render(8, t => 1 + 8 * Math.min(1, t / 3) * Math.min(1, (8 - t) / 3), () => 15, [1, 1], 'r3-slide.wav')
