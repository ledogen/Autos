// test/rockslide-audio.mjs — FEAT-379: rock-slide sound reads the slides and nothing else. A fake AudioContext counts the
// voices started: a rock free-falling makes none, a rock that hits the ground makes one impact, a shower of hits is capped
// at 6 live voices, rocks past FAR_M are silent, and the bed starts once rock is moving.
let wall = 1000, clock = 0, starts = 0
Object.defineProperty(globalThis, 'performance', { value: { now: () => wall }, configurable: true, writable: true })
globalThis.fetch = () => Promise.resolve({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) })
const param = () => new Proxy(Object.assign(function () {}, { value: 0 }), { get: (o, k) => k in o ? o[k] : () => {} })
const node = () => new Proxy({ connect () {}, disconnect () {}, start () { starts++ }, stop () {}, getChannelData: () => new Float32Array(16) },
  { get: (t, k) => k in t ? t[k] : (t[k] = param()), set: (t, k, v) => { t[k] = v; return true } })
class FakeCtx {
  constructor () { this.state = 'running'; this.sampleRate = 44100; this.destination = node() }
  get currentTime () { return clock }
  resume () { return Promise.resolve() }
  decodeAudioData () { return Promise.resolve({ duration: 0.4 }) }
}
for (const m of ['createGain', 'createOscillator', 'createBiquadFilter', 'createBufferSource', 'createBuffer', 'createConvolver',
  'createDelay', 'createDynamicsCompressor', 'createWaveShaper', 'createStereoPanner']) FakeCtx.prototype[m] = function () { const n = node(); n.context = this; return n }
globalThis.window = globalThis
globalThis.AudioContext = FakeCtx

const S = await import('../src/sample-audio.js')
const R = await import('../src/rockslide-audio.js')
const E = await import('../src/engine-audio.js')
E.getAudioContext(true); await S.ensureSamples()

// Fake debris: rock i at x[i], velocity v[i].
const x = [], v = []
const debris = {
  pose: (h, p) => p.set(x[h], 0, 0),
  velocity: (h, lin) => { Object.assign(lin, v[h]); return true },
}
const ear = { x: 0, y: 0, z: 0, rx: 1, rz: 0 }
const DT = 1 / 60
const step = (hs, kind = 'regular') => { clock += DT; R.stepRockSlideAudio(debris, [{ kind, bodies: hs }], ear, DT) }
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) process.exitCode = 1 }

x[0] = 10; v[0] = { x: 0, y: 0, z: 0 }
step([0])
for (let i = 0; i < 20; i++) { v[0].y -= 9.81 * DT; step([0]) }   // speeds up past MOVE_MS: the bed starts
let base = starts
for (let i = 0; i < 20; i++) { v[0].y -= 9.81 * DT; step([0]) }
check(starts === base, 'free fall: no impact voice')
v[0] = { x: 0, y: 0, z: 0 }; step([0])
check(starts === base + 1, `ground hit: one impact started (${starts - base})`)
base = starts
for (let i = 0; i < 50; i++) { x[i] = 10; v[i] = { x: 0, y: -8, z: 0 } }
step(Array.from({ length: 50 }, (_, i) => i)); for (let i = 0; i < 50; i++) v[i] = { x: 0, y: 0, z: 0 }
for (let k = 0; k < 3; k++) step(Array.from({ length: 50 }, (_, i) => i))
check(starts - base <= 6, `a shower of hits is capped at 6 voices: ${starts - base} started`)
x[60] = 500; v[60] = { x: 0, y: -9, z: 0 }; step([60]); base = starts; v[60] = { x: 0, y: 0, z: 0 }; step([60])
check(starts === base, 'a rock beyond FAR_M is silent')
// DEC-763: the bed is heard from the slide. A 30-rock slide at 60 m (min(1, 12/60) = 0.2 each) is 1/5 of the same slide at
// 10 m, not saturated to full as the r1 cut's "attenuate, sum, then saturate" had it.
const near = R.bedGain('regular', { m: 30, a: 30 }), far = R.bedGain('regular', { m: 30, a: 30 * 12 / 60 })
check(near > 0 && Math.abs(far / near - 0.2) < 1e-9, `bed 60 m off is ${(20 * Math.log10(far / near)).toFixed(1)} dB under 10 m (want -14)`)

