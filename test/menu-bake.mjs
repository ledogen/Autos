// test/menu-bake.mjs — PERF-58 step 3 gate + regen: the menu world's baked road network is fresh.
//
// The menu world (data/menu-places.js row 0, DEC-711) is a pinned seed nobody plays, so its road network may be stored
// rather than built (DEC-638; played worlds stay cold, DEC-057). data/menu-network.json is the network Worker's reply for the
// menu seat's band build — buildNetworkSnapshot() on the very request main.js's reseat would post (seed, snapshotted params,
// centre, radius, pond discs) — and main.js adopts it instead of building when the request's key matches (src/menu-bake.js).
// A key mismatch at runtime (a changed param, another place row, another radius) falls back to the cold build, so a stale
// bake can never be adopted for the wrong request. What the key cannot see is a CODE change in the generator: this gate
// rebuilds the network from scratch and fails when it differs from the committed file.
//
// Run:    node test/menu-bake.mjs           (gate: PASS when the bake equals a fresh build)
// Regen:  node test/menu-bake.mjs --write   (rewrites data/menu-network.json; commit it)

import { readFileSync, writeFileSync } from 'node:fs'
import { RANGER_PARAMS } from '../data/ranger.js'
import { MENU_PLACES } from '../data/menu-places.js'
import { WaterSystem } from '../src/water.js'
import { parseWorldSeed } from '../src/seed.js'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'
import { snapshotRoadParams, buildNetworkSnapshot, pondDiscPad } from '../src/road-network-worker.js'
import { MENU_BAKE_RADIUS, menuBakeKey, encodeMenuBake, decodeMenuBake } from '../src/menu-bake.js'

const OUT = new URL('../data/menu-network.json', import.meta.url)
const place = MENU_PLACES[0]
const seed = parseWorldSeed(place.seed)
// Every top-level param the build reads goes into the bake's key (src/menu-bake.js menuBakeKey): record the reads.
// An enumeration (a spread, JSON.stringify) reads every key; it asks for each key's descriptor first, and a plain read never
// does, so the read right after a descriptor is skipped. (corridor-router truncatedHeightField spreads the params: its copy's
// reads go untracked, and they are coarse* keys the raw terrain reads directly.)
const read = new Set()
const spy = (o) => {
  let enumKey = null
  return new Proxy(o, {
    getOwnPropertyDescriptor: (t, k) => { enumKey = k; return Reflect.getOwnPropertyDescriptor(t, k) },
    get: (t, k, r) => { if (k === enumKey) enumKey = null; else if (typeof k === 'string') read.add(k); return Reflect.get(t, k, r) },
  })
}
const params = spy(snapshotRoadParams(RANGER_PARAMS))
const P = spy(RANGER_PARAMS)

// The pond discs exactly as main.js _pondDiscs + RoadNetworkClient._pump collect them for this window.
const { rawHeightWorld } = makeTerrainHeadless(seed, P, null)
const water = new WaterSystem(seed, P, rawHeightWorld)
const pad = pondDiscPad(P), R = MENU_BAKE_RADIUS
const discs = []
for (const p of water.pondsNear(place.x - R - pad, place.z - R - pad, place.x + R + pad, place.z + R + pad)) discs.push(p.floorX, p.floorZ, p.radius + p.skirt)

const t0 = performance.now()
const { data } = buildNetworkSnapshot({ seed, params, center: { x: place.x, z: place.z }, radius: R, pondDiscs: Float64Array.from(discs) })
const ms = performance.now() - t0
const keys = [...read].sort()
const fresh = encodeMenuBake(menuBakeKey(seed, place.x, place.z, R, RANGER_PARAMS, keys), data)

if (process.argv.includes('--write')) {
  writeFileSync(OUT, fresh)
  console.log(`[menu-bake] wrote data/menu-network.json: ${(fresh.length / 1024).toFixed(0)} KB, ${data.runs.length} runs, ${keys.length} param keys (build ${ms.toFixed(0)} ms)`)
} else {
  let baked = ''
  try { baked = readFileSync(OUT, 'utf8') } catch { /* missing reads as stale */ }
  // The decode must hand adoptNetwork exactly the Worker's reply (network-worker-parity pins that reply's adopt): every
  // number bit-equal (-0 included), every typed array a Float64Array.
  const same = (a, b) => {
    if (ArrayBuffer.isView(a)) return b instanceof Float64Array && a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
    if (a && typeof a === 'object') {
      const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b ?? {})
      return !!b && typeof b === 'object' && ka.length === kb.length && ka.every((k) => same(a[k], b[k]))
    }
    return Object.is(a, b)
  }
  const exact = same(data, decodeMenuBake(fresh).data)
  console.log(`[${exact ? 'PASS' : 'FAIL'}] ${exact ? '✓' : '✗'} menu-bake: the file decodes to the build's export exactly`)
  const ok = baked === fresh && exact
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${ok ? '✓' : '✗'} menu-bake: data/menu-network.json ${ok ? 'equals' : 'differs from'} a fresh build of the menu seat's network` +
    `\n        ${data.runs.length} runs, ${(fresh.length / 1024).toFixed(0)} KB, build ${ms.toFixed(0)} ms` +
    (ok ? '' : '\n        world-gen or a road/water param changed: regenerate with `node test/menu-bake.mjs --write` and commit the file'))
  process.exit(ok ? 0 : 1)
}
