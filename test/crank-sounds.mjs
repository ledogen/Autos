// test/crank-sounds.mjs — BUG-294: while the starter cranks, the recorded Tacoma take (starter-take, started on the press
// at STARTER_TRIM.crankFromS, looping its crank window) AND the engine-sim's unfired "motoring" rows sound. The rows tick under the Tacoma take at
// 10-13 Hz; the owner heard it and ruled the starter over the tick fine (2026-12-03), so they play again.
// Drives engine-audio.js against a recording fake AudioContext, then walks the node graph from every started
// source to the destination, multiplying the gains' targets: a source counts as AUDIBLE when its path is open.
// Also proves the loop starts on the press and the check can fail (silent before the key turns).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
const AUDIO = join(dirname(fileURLToPath(import.meta.url)), '../assets/audio/engine/')
let wall = 1000, clock = 0
Object.defineProperty(globalThis, 'performance', { value: { now: () => wall }, configurable: true, writable: true })
globalThis.fetch = async url => ({
  ok: true,
  json: async () => JSON.parse(readFileSync(AUDIO + String(url).split('/').pop(), 'utf8')),
  arrayBuffer: async () => new TextEncoder().encode(String(url)).buffer,
})
const all = []
class Param { constructor (v = 0) { this.value = v } setTargetAtTime (v) { this.target = v } setValueAtTime (v) { this.target = v }
  linearRampToValueAtTime (v) { this.target = v } exponentialRampToValueAtTime () {} cancelScheduledValues () {}
  get eff () { return this.target ?? this.value } }
const PARAMS = new Set(['gain', 'frequency', 'Q', 'detune', 'playbackRate', 'delayTime', 'threshold', 'knee', 'ratio', 'attack', 'release'])
function node (kind) {
  const params = {}, outs = []
  const n = new Proxy({ kind, outs, connect (o) { outs.push(o); return o }, disconnect () {}, start (when, off) { n.started = true; n.startWhen = when; n.startOffset = off }, stop () {}, setPeriodicWave () {} }, {
    get: (t, k) => k in t || !PARAMS.has(k) ? t[k] : (params[k] ??= new Param(k === 'gain' ? 1 : 0)),
    set: (t, k, v) => { t[k] = v; return true },
  })
  all.push(n)
  return n
}
class FakeCtx {
  constructor () { this.state = 'running'; this.sampleRate = 44100; this.destination = node('destination') }
  get currentTime () { return clock }
  resume () { return Promise.resolve() }
  suspend () { return Promise.resolve() }
  decodeAudioData (ab) { return Promise.resolve({ duration: 0.5, tag: new TextDecoder().decode(ab).split('/').pop(), length: 100, numberOfChannels: 1, getChannelData: () => new Float32Array(100) }) }
  createGain () { return node('gain') }
  createBuffer () { const n = node('Buffer'); n.getChannelData = () => new Float32Array(2048); return n }
}
for (const m of ['Oscillator', 'BiquadFilter', 'BufferSource', 'Convolver', 'Delay', 'DynamicsCompressor', 'WaveShaper', 'PeriodicWave'])
  FakeCtx.prototype['create' + m] = function () { return node(m) }
globalThis.window = globalThis
globalThis.AudioContext = FakeCtx

const E = await import('../src/engine-audio.js')
const S = await import('../src/sample-audio.js')
Object.assign(E.STARTER_LAYERS, { chugs: true, chugRate: true, crankRows: true, pinion: true, catchTake: true })   // BUG-294: the full layering; the shipped switches are the owner's call (bare bones while timing)
E.ensureEngineAudio()
await S.ensureSamples()
const tick = (rpm, firing, keyOff) => { wall += 17; clock += 1 / 60; E.updateEngineAudio(rpm, 0, firing, 'vulcan30', keyOff) }
tick(0, false, false)
await new Promise(r => setTimeout(r, 200))   // the bake's async load
for (let i = 0; i < 30; i++) tick(0, false, false)

// Every started source whose path to the destination is open, by label.
const open = (n, g = 1, seen = new Set()) => {
  if (n.kind === 'destination') return g > 1e-6
  if (seen.has(n)) return false
  seen.add(n)
  const k = n.kind === 'gain' ? g * n.gain.eff : g
  return k > 1e-6 && n.outs.some(o => open(o, k, seen))
}
const audible = () => all.filter(n => n.started && (n.kind === 'BufferSource' || n.kind === 'Oscillator') && n.outs.some(o => open(o)))
  .map(n => n.kind === 'Oscillator' ? 'osc' : n.buffer.tag ?? 'noise')

let fail = 0
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fail++ }

check(audible().length === 0, `silent before the key turns (audible: ${audible().join(', ') || 'none'})`)
const crankAt = clock
for (let i = 0; i < 60; i++) { E.startCrankAudio(230); tick(230, false, false) }
const cranking = [...new Set(audible())].sort()
check(cranking.includes('starter-take.flac'), `cranking: the starter take plays (audible: ${cranking.join(', ') || 'none'})`)
check(cranking.some(t => /vulcan30_(crank|\d+_motor)/.test(t)), 'cranking: the engine-sim motoring rows play under it (BUG-294, owner 2026-12-03)')
const chug = all.find(n => n.started && n.buffer?.tag === 'starter-take.flac'), T = E.STARTER_TRIM
check(chug && chug.startOffset === T.crankFromS && chug.startWhen === crankAt && chug.loopStart === T.loopStartS && chug.loopEnd === T.loopEndS,
  `the crank starts on the press (at ${chug?.startWhen} vs ${crankAt}) from ${T.crankFromS} s in the take and loops ${T.loopStartS}..${T.loopEndS} s (offset ${chug?.startOffset}, loop ${chug?.loopStart}..${chug?.loopEnd})`)
E.stopCrankAudio()
for (let i = 0; i < 60; i++) tick(300, false, true)
const off = audible().filter(t => /vulcan30_(crank|\d+_motor)/.test(t))
check(off.length > 0, `key-off: the motoring rows play the coast-down (${off.length} rows open; the check can fail)`)
console.log(fail ? `\n${fail} FAILED` : '\nALL PASS')
process.exit(fail ? 1 : 0)
