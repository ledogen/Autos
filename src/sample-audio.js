/**
 * src/sample-audio.js — FEAT-344: the one shared sample player for the owner's recorded takes (the
 * 2026-11-29 field session and the Sonniss picks, FEAT-120 cards). Files are FLAC under assets/audio/,
 * fetched and decoded once after the first user gesture (ensureSamples, from main.js _unlockAudio),
 * then played through the world bus, so the camera-aware mix (cab lowpass, tunnel reverb) applies.
 *
 *   playSample(pick, opts)  — one-shot. `pick` is a name or an array of names: an array picks a random one,
 *                             never the same as last time. Pitch ±7.5 %, gain ±3 dB unless `jitter: false`.
 *   loopSample(name, opts)  — a looping voice; returns { src, gain } so the caller owns rate and fade.
 *   setBed(name, level)     — an ambient loop that follows a level per frame (birds, fire, streams, job site).
 *
 * Names are 'dir/file' under assets/audio/ without the extension. Everything returns null (and plays
 * nothing) until the context is running and the take has decoded, and in the headless gates, which have
 * no Web Audio. The small world events with no module of their own (strap, handbrake, shop) live here.
 */

import { getAudioContext, getWorldBus, jit, liveContext } from './engine-audio.js'

const DIR = 'assets/audio/'
const SET = {
  'shop/impact-driver': 11, 'shop/air-ratchet': 8, 'shop/impact-rattle': 8,
  'shop/miter-saw': 1, 'shop/change-tyre': 1, 'shop/socket-wrench': 1, 'shop/air-blow-gun': 1,
}
const sets = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}-${i + 1}`)
export const SHOP_TOOLS = Object.entries(SET).map(([p, n]) => sets(p, n))
const NAMES = [
  'pump/spin-up', 'pump/loop', 'pump/wind-down', 'strap/tighten', 'strap/break', 'glug/glug',
  ...['small', 'med', 'big'].flatMap(s => sets(`hits/${s}`, 2)), ...sets('hits/debris', 2),
  'bump/low', 'bump/med', 'bump/high', 'handbrake/pull', 'handbrake/release',
  'engine/keyoff', 'engine/starter-take',
  ...sets('piano/plink', 2), ...sets('piano/crash', 2),   // DEC-820
  'money/paid', 'money/paying', 'ambience/camp-zip',
  ...sets('rockslide/impact', 4), 'rockslide/bed', 'rockslide/bed-boss', 'rockslide/blast',   // FEAT-379
  'ambience/birds-1', 'ambience/birds-2', 'ambience/campfire', 'ambience/jobsite', 'ambience/stream-far', 'ambience/stream-near',
  ...SHOP_TOOLS.flat(),
]

const bufs = new Map()
let loading = false
const last = new Map()   // array key → the name played last

/** Fetch and decode every take once. Idempotent; a take that fails to load stays silent. */
export async function ensureSamples () {
  const ctx = getAudioContext()
  if (!ctx || loading) return
  loading = true
  await Promise.all(NAMES.map(async n => {
    try { bufs.set(n, await ctx.decodeAudioData(await (await fetch(`${DIR}${n}.flac`)).arrayBuffer())) }
    catch (e) { console.warn(`[sample-audio] ${n} failed to load`, e) }
  }))
}

const db = (d) => Math.pow(10, (Math.random() * 2 - 1) * d / 20)

function pickName (pick) {
  if (!Array.isArray(pick)) return pick
  const key = pick[0], prev = last.get(key)
  const pool = pick.length > 1 ? pick.filter(n => n !== prev) : pick
  const n = pool[Math.floor(Math.random() * pool.length)]
  last.set(key, n)
  return n
}

/**
 * @param {string|string[]} pick
 * @param {{gain?:number, jitter?:boolean, at?:number, fadeIn?:number, from?:number, rate?:number, pan?:number, out?:AudioNode}} [o] gain is linear; `at` s from now; `from` s into the take; `rate` × the pitch; `pan` −1 (left) … 1 (right); `out` the node it plays into (default the world bus)
 * @returns {{src:AudioBufferSourceNode, gain:GainNode, dur:number}|null}
 */
export function playSample (pick, { gain = 1, jitter = true, at = 0, fadeIn = 0, from = 0, rate = 1, pan = 0, out = null } = {}) {
  const ctx = liveContext(), buf = ctx && bufs.get(pickName(pick))
  if (!buf) return null
  const t = ctx.currentTime + at
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.playbackRate.value = rate * (jitter ? jit(0.075) : 1)
  const g = ctx.createGain()
  const level = gain * (jitter ? db(3) : 1)
  if (fadeIn) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + fadeIn) } else g.gain.value = level
  src.connect(g)
  const dest = out ?? getWorldBus()
  if (pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(dest) } else g.connect(dest)
  src.start(t, from)
  return { src, gain: g, dur: (buf.duration - from) / src.playbackRate.value }
}

/** A looping take starting `at` s from now, `from` s into the take (no jitter: the caller drives the rate). `loopStart`..`loopEnd`
 *  (s, both > 0) loop a window of it: a `from` before the window plays into it once (Web Audio's own loop points). `out` as playSample's. */
export function loopSample (name, { gain = 1, at = 0, from = 0, loopStart = 0, loopEnd = 0, out = null } = {}) {
  const ctx = liveContext(), buf = ctx && bufs.get(name)
  if (!buf) return null
  const src = ctx.createBufferSource()
  src.buffer = buf; src.loop = true
  if (loopEnd > loopStart) { src.loopStart = loopStart; src.loopEnd = loopEnd }
  const g = ctx.createGain()
  g.gain.value = gain
  src.connect(g); g.connect(out ?? getWorldBus())
  src.start(ctx.currentTime + at, from)
  return { src, gain: g }
}

const beds = new Map()   // name → { src, gain }: the loops setBed keeps alive

/**
 * An ambient loop held at `level` (linear), approached with time constant `tau` s. Starts when the level is
 * first above zero, stops once it has faded to silence. Call every frame (or every few) with the level you want.
 * `out` the node a NEW loop plays into (default the world bus).
 */
export function setBed (name, level, tau = 0.6, out = null) {
  const ctx = liveContext(); if (!ctx) return
  let b = beds.get(name)
  if (!b) {
    if (!(level > 0.001) || !(b = loopSample(name, { gain: 0, out }))) return
    beds.set(name, b)
  }
  b.gain.gain.setTargetAtTime(level, ctx.currentTime, tau)
  if (level <= 0.001 && b.gain.gain.value < 0.001) { b.src.stop(); beds.delete(name) }
}

/** Fade a voice out over `s` seconds and stop it. */
export function fadeOut ({ src, gain }, s) {
  const t = getAudioContext(false).currentTime
  gain.gain.cancelScheduledValues(t)
  gain.gain.setValueAtTime(gain.gain.value, t)
  gain.gain.linearRampToValueAtTime(0, t + s)
  src.stop(t + s + 0.01)
}

// ── Small world events ───────────────────────────────────────────────────────────────────────────
const LEVEL = 0.8

/** Accepting a freight or fragile job: the tote slides, then the ratchet strap tightens. */
export const playStrapTighten = () => playSample('strap/tighten', { gain: LEVEL })
/** The strap comes off on delivery. */
export const playStrapBreak = () => playSample('strap/break', { gain: LEVEL })
/** DEC-820: a piano in the bed taking a bump (fragile.js makePianoRing's note): the strings ringing for a light one, the
 *  whole broken upright for a hard one. */
export const playPianoHit = ({ hard, level }) =>
  playSample(sets(hard ? 'piano/crash' : 'piano/plink', 2), { gain: 0.25 + 0.75 * level })
/** The handbrake lever (Land Cruiser takes). */
export const playHandbrake = (down) => playSample(down ? 'handbrake/pull' : 'handbrake/release', { gain: LEVEL })

/**
 * Service shop ambience: while `on`, a tool every 10–15 s (DEC-951, owner 2026-12-24: "like 10 to 15 seconds between
 * sounds"; replaces BUG-302's 2.25–7.5 s). The TOOL is picked first, never the same twice running, then one of
 * its takes. Per frame; `dt` in seconds.
 */
export const SHOP_WAIT_S = [10, 5]   // [min, spread] of the wait between tools
/** BUG-302: only the auto shop's lift has tools going; every storefront (general store, farm stall, ...) opens the same screen. */
export const shopAmbienceAt = (poiType) => poiType === 'autoShop'
let shopWait = 0
let shopTool = -1
export function stepShopAmbience (on, dt) {
  shopWait -= dt   // runs on while the screen is closed: reopening it is no shortcut to the next tool
  if (!on || shopWait > 0) return
  let i
  do i = Math.floor(Math.random() * SHOP_TOOLS.length); while (i === shopTool)
  shopTool = i
  if (playSample(SHOP_TOOLS[i], { gain: 0.5 })) shopWait = SHOP_WAIT_S[0] + Math.random() * SHOP_WAIT_S[1]
}
