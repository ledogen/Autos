// PERF-50: the boot warm-up compiles the programs the first tunnel needs, so none compiles mid-drive.
// A shader program is keyed by three's getProgramCacheKey: the material's parameters PLUS some of the drawn
// geometry's (normals present, colour item size, tangents, morphs) and the object kind (mesh / instanced).
// main.js warms the bore lining and the portal ring as `new THREE.Mesh(new THREE.PlaneGeometry(), m)` (scaled to 0);
// this gate computes three r184's real key, headless (WebGLPrograms with stubbed GL state), for that warm mesh
// and for EVERY tube and portal ring the game builds on the seeds below, and requires the real keys ⊆ the warm keys.
// It also pins that the two materials are page singletons a RoadMeshSystem never disposes (a reseed would
// otherwise drop the compiled programs with them).
import * as THREE from 'three'
import { WebGLPrograms } from 'three/src/renderers/webgl/WebGLPrograms.js'
import { RoadSystem } from '../src/road.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { parseWorldSeed } from '../src/seed.js'
import { REGION_WARM_RADIUS_M } from '../src/story.js'
import { spawnDecision } from './lib/spawn-decision.mjs'
import { wirePondNoGo } from './lib/pond-no-go.mjs'

globalThis.ImageData ??= class { constructor (w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4) } }
const { RoadMeshSystem, boreMaterials } = await import('../src/road-mesh.js')

const SEEDS = process.env.SEEDS ? process.env.SEEDS.split(',') : ['515997046', '675325687']
let fail = 0
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fail++ }

// three's key, with the GL-side state stubbed as the game runs it (sun + far sun with shadows, hemisphere fill).
const renderer = { getRenderTarget: () => null, state: { buffers: { depth: { getReversed: () => false } } },
  outputColorSpace: THREE.SRGBColorSpace, toneMapping: THREE.ACESFilmicToneMapping,
  shadowMap: { enabled: true, type: THREE.PCFSoftShadowMap } }
const progs = new WebGLPrograms(renderer, { get: () => null }, { has: () => true },
  { precision: 'highp', logarithmicDepthBuffer: false, getMaxPrecision: (p) => p }, {}, { numPlanes: 0, numIntersection: 0 })
const lights = { directional: [0, 1], directionalShadowMap: [0, 1], hemi: [0], numLightProbes: 0, numSpotLightShadowsWithMaps: 0,
  point: [], pointShadowMap: [], rectArea: [], spot: [], spotLightMap: [], spotShadowMap: [] }
const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0, 0.004)
const key = (mesh) => progs.getProgramCacheKey(progs.getParameters(mesh.material, lights, [0, 1], scene, mesh, []))

const [lining, portal] = boreMaterials()
const warm = new Set([lining, portal].map((m) => key(new THREE.Mesh(new THREE.PlaneGeometry(), m))))   // main.js's _bootWarm

// Singletons, never disposed by a system.
const sink = { add () {}, remove () {} }
const a = new RoadMeshSystem(sink, null, null, P, 1), b = new RoadMeshSystem(sink, null, null, P, 2)
let disposed = 0
for (const m of boreMaterials()) m.addEventListener('dispose', () => disposed++)
check(a._getTunnelMaterial() === b._getTunnelMaterial() && a._getPortalMaterial() === b._getPortalMaterial(), 'bore materials are shared by every RoadMeshSystem')
// The junction pads' clone of the ribbon material shares the ribbon's programs (it compiled 10 of its own at the
// first junction tile while its key fell back to three's default, the hook's source text).
const pl = new THREE.PlaneGeometry()
check(key(new THREE.Mesh(pl, a._getJunctionMaterial())) === key(new THREE.Mesh(pl, a._material)), 'junction pad material draws the ribbon\'s program')
a._material = b._material = { dispose () {} }; a.clearAll = b.clearAll = () => {}
a.dispose(); b.dispose()
check(disposed === 0, 'RoadMeshSystem.dispose leaves the bore materials alive')

let tubes = 0, rings = 0, plugs = 0
for (const s of SEEDS) {
  const seed = parseWorldSeed(s), road = new RoadSystem(seed, P), C = spawnDecision(seed, P)
  wirePondNoGo(road, seed, P); road.setRadius(REGION_WARM_RADIUS_M); road.update(new THREE.Vector3(C.x, 0, C.z))
  const rm = new RoadMeshSystem(sink, road, null, P, seed)
  const bad = new Set()
  for (const [runKey, e] of road._network) for (const sp of e.tunnelSpans ?? []) {
    const L = e.polyCum.at(-1), s0 = Math.max(0, sp.s0), s1 = Math.min(L, sp.s1)
    const t = rm.buildTunnelTube(runKey, s0, s1, s0 !== sp.s0 || s1 !== sp.s1 ? { ...sp, s0, s1 } : sp, P)
    if (t?.tube) { tubes++; const k = key(new THREE.Mesh(t.tube, lining)); if (!warm.has(k)) bad.add('tube ' + k) }
    // FEAT-425: a slice ending inside the bore is plugged. The plug has no index, so RoadPhysics makes no collider of it
    // (terrain-physics.js syncTile): the truck drives through; and it draws the lining's warmed program.
    // Only in the full dark, 25 m from a mouth (a plug in the lit stretch showed a bright rim round it).
    if (rm.buildTunnelTube(runKey, s0, Math.min(s0 + 10, s1), { ...sp, s0, s1 }, P)?.cap && s0 === sp.s0 && road.isMouth(runKey, s0)) bad.add('plug in the lit stretch')
    if (s1 - s0 > 52) {
      const m = s0 + (s1 - s0) / 2, cap = rm.buildTunnelTube(runKey, m - 10, m, sp, P)?.cap
      if (!cap || cap.index || cap.attributes.color.array.some(c => c)) bad.add('plug missing, indexed or lit')
      else { plugs++; const k = key(new THREE.Mesh(cap, lining)); if (!warm.has(k)) bad.add('plug ' + k) }
    }
    for (const [at, dir] of [[sp.s0, -1], [sp.s1, +1]]) {
      const g = rm.buildPortalRing(runKey, at, dir, P)
      if (g) { rings++; const k = key(new THREE.Mesh(g, portal)); if (!warm.has(k)) bad.add('portal ' + k) }
    }
  }
  check(bad.size === 0, `seed ${s}: every tube and portal ring draws a warmed program${bad.size ? ' — new: ' + [...bad].join(' | ') : ''}`)
}
check(tubes > 0 && rings > 0 && plugs > 0, `the seeds build bores (${tubes} tubes, ${rings} portal rings, ${plugs} mid-bore plugs)`)
if (fail) { console.log(`\n${fail} FAIL`); process.exit(1) }
console.log('\nALL PASS')
