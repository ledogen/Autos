// tools/audio-proto/squeal-r3-cut.mjs — FEAT-398 round 3 (DEC-723): cuts the three tyre-squeal loops in
// assets/audio/tire/ from the Sonniss GDC 2018 Part 5 "Pole Position - Skids & Screeches Tarmac" takes.
//   node tools/audio-proto/squeal-r3-cut.mjs [<dir of the Part 5of8 library>]
// Each layer: spans of the source (seconds) joined by an equal-power crossfade, the ends crossfaded into a
// seamless loop, mono 32 kHz, scaled to RMS -20 dBFS (peak <= -1 dBFS), FLAC. Needs ffmpeg.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const LIB = process.argv[2] || 'wip/sonniss/vehicles/Sonniss.com - GDC 2018 - Game Audio Bundle Part 5of8/Sonniss.com - GDC 2018 - Game Audio Bundle Part 5of8'
const T = `${LIB}/Pole Position - Skids & Screeches Tarmac/Skids_Tarmac_`
const SR = 32000, XF = Math.round(0.12 * SR)
const LAYERS = {
  // chirp, catch: three breakaway bursts of the wet-tyre take, each with its quiet scrub tail
  breakaway: { src: 't3_exterior_skidding_wet_tires_CSS5_handheld', spans: [[0.9, 3.6], [6.3, 9.0], [12.3, 14.6]] },
  // the steady scrub of the tyre in circles (centroid ~420 Hz)
  slide: { src: 't4_exterior_skidding_in_circles_MKH8060_stand', spans: [[20.5, 27]] },
  // the tonal squeal of the same take (centroid ~1.1 kHz)
  squeal: { src: 't4_exterior_skidding_in_circles_MKH8060_stand', spans: [[108, 114]] },
}
const tmp = mkdtempSync(join(tmpdir(), 'sq3-'))
const load = (f) => { const o = join(tmp, 'a.raw'); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', f, '-ac', '1', '-ar', String(SR), '-f', 'f32le', o]); const b = readFileSync(o); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) }

function join2 (a, b) {   // equal-power crossfade of b onto the tail of a
  const o = new Float32Array(a.length + b.length - XF); o.set(a)
  for (let i = 0; i < XF; i++) { const u = (i + 0.5) / XF; o[a.length - XF + i] = a[a.length - XF + i] * Math.cos(u * Math.PI / 2) + b[i] * Math.sin(u * Math.PI / 2) }
  o.set(b.subarray(XF), a.length)
  return o
}
for (const [name, L] of Object.entries(LAYERS)) {
  const x = load(T + L.src + '.wav')
  let y = null
  for (const [s, e] of L.spans) { const seg = x.slice(Math.round(s * SR), Math.round(e * SR)); y = y ? join2(y, seg) : seg }
  // seamless loop: crossfade the last XF samples into the first XF, drop them
  const n = y.length - XF, z = y.slice(0, n)
  for (let i = 0; i < XF; i++) { const u = (i + 0.5) / XF; z[i] = y[i] * Math.sin(u * Math.PI / 2) + y[n + i] * Math.cos(u * Math.PI / 2) }
  let e2 = 0, pk = 0; for (const v of z) { e2 += v * v; pk = Math.max(pk, Math.abs(v)) }
  const g = Math.min(0.1 / Math.sqrt(e2 / n), 0.891 / pk)   // RMS -20 dBFS, peak -1
  for (let i = 0; i < n; i++) z[i] *= g
  writeFileSync(join(tmp, name + '.raw'), Buffer.from(z.buffer))
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', join(tmp, name + '.raw'), '-c:a', 'flac', '-compression_level', '12', `assets/audio/tire/${name}.flac`])
  console.log(name, (n / SR).toFixed(2) + ' s', 'gain', g.toFixed(2), 'rms dBFS', (20 * Math.log10(g * Math.sqrt(e2 / n))).toFixed(1), 'peak', (20 * Math.log10(g * pk)).toFixed(1))
}
