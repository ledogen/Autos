// src/menu-bake.js — PERF-58 step 3: the menu world's road network, baked (DEC-638, DEC-711).
//
// The menu seat's band build (~2.2 s on the network Worker) sat the title screen on the cream backdrop. The menu world is
// a pinned seed nobody plays, so data/menu-network.json stores that build's reply — exactly what the Worker would post —
// and main.js adopts it instead of building when the request's key matches. Played worlds stay cold (DEC-057): only the
// menu seat (data/menu-places.js row 0) reads the bake, and a key mismatch builds cold as before.
// The file is written and checked by test/menu-bake.mjs (`--write` regenerates it after a world-gen change).

import { hash32 } from './seed.js'
import { snapshotRoadParams } from './road-network-worker.js'

// applyQuality('Normal') at boot: roadRadius = (ring 2 + 0.5) · 2 · CHUNK_SIZE 64.
export const MENU_BAKE_RADIUS = 320

/**
 * The build request's identity: the seat, the radius, and the values of the params the build READ (`keys`, recorded by
 * test/menu-bake.mjs: the top-level RANGER_PARAMS keys the road build, the ponds and the raw terrain touched). Hashing every
 * param would miss on a truck-only write (fittedKg, a part's patch) and the menu would build cold for nothing; hashing only
 * the read ones still misses on a world preset (applyWorld: coarseAmplitude, roadV2), which does change the menu's network.
 */
export const menuBakeKey = (seed, x, z, radius, params, keys) =>
  ({ seed: seed >>> 0, x, z, radius, keys, hash: hash32(JSON.stringify(keys.map((k) => [k, snapshotRoadParams(params[k]) ?? null]))) })
/** Does the bake answer the request (seed, x, z, radius, live RANGER_PARAMS)? */
export const menuBakeFits = (bake, seed, x, z, radius, params) =>
  !!bake && JSON.stringify(bake.key) === JSON.stringify(menuBakeKey(seed, x, z, radius, params, bake.key.keys))

// The export's three typed arrays per run go as base64 of their bytes (exact, ~40 % smaller than decimals); every other
// number is plain JSON except -0 (a primitive's kappa can be -0), which JSON prints as 0, so it travels as the string '-0'.
const RUN_F64 = ['pts', 'polyCum', 'clArc']
const toB64 = (f64) => {
  const u8 = new Uint8Array(f64.buffer, f64.byteOffset, f64.byteLength)
  let s = ''
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
  return btoa(s)
}
const fromB64 = (b64) => {
  const s = atob(b64), u8 = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i)
  return new Float64Array(u8.buffer)
}

/** { key, exportNetwork() data } → the file's text. Throws on a value JSON cannot carry exactly (the bake would differ from the build). */
export function encodeMenuBake(key, data) {
  const runs = data.runs.map((r) => {
    const o = { ...r }
    for (const k of RUN_F64) o[k] = toB64(r[k])
    return o
  })
  return JSON.stringify({ key, data: { ...data, runs } }, (k, v) => {
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`menu-bake: ${k} = ${v} does not survive JSON`)
    if (v === '-0') throw new Error(`menu-bake: ${k} is the string '-0', the -0 marker`)
    return Object.is(v, -0) ? '-0' : v
  })
}

/** The file's text → { key, data }, data ready for RoadSystem.adoptNetwork. */
export function decodeMenuBake(text) {
  const { key, data } = JSON.parse(text, (k, v) => v === '-0' ? -0 : v)
  return { key, data: { ...data, runs: data.runs.map((r) => { const o = { ...r }; for (const k of RUN_F64) o[k] = fromB64(r[k]); return o }) } }
}

/** Fetch the bake's text (null on any failure: the menu then builds cold). Text, not the decode: every adopt decodes its own
 *  copy, since adoptNetwork keeps the run arrays it is handed and a second menu visit must not share the first one's. */
export function loadMenuBake () {
  return fetch(new URL('../data/menu-network.json', import.meta.url)).then((r) => r.ok ? r.text() : null).catch(() => null)
}
