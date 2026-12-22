/**
 * src/props/prop-system.js — Instanced prop renderer + chunk lifecycle for FEAT-06.
 *
 * Owns the baked palette (prop-palette.js) and renders scattered props (prop-scatter.js) via one
 * GLOBAL InstancedMesh per (category × variant) — so total draw calls = Σ variants (54 3D pools,
 * plus 17 impostor quads once billboards are wired), INDEPENDENT of how many chunks are active. Each mesh keeps a free-list of instance slots; a
 * chunk allocates slots when streamed in and returns them when streamed out.
 *
 * Decoupled from road/terrain: the caller injects `samplers` (heightAt / normalAt / roadBlocked),
 * so this module imports nothing from road.js/terrain.js (they're under active bugfix work).
 *
 * Wiring: main.js constructs it with the sampler set from makePropSamplers() and calls
 * update(viewX, viewZ, ringChunks, …) once per frame. Three rings, by Chebyshev chunk distance
 * from the view: 'near' (full 3D), 'far' (trees as billboards, PERF-21), 'bbonly' (billboards
 * only, scattered without ground litter). Scatter is time-sliced (PERF-14); the 3×3 around the
 * truck is forced complete each frame because prop collision must exist there.
 *
 * PERF-05 gotcha: instanced meshes set frustumCulled = false (chunk streaming already bounds
 * them) so we never hit the "stale boundingSphere holes the draw" trap after matrix writes.
 */

import * as THREE from 'three'
import { buildPalette, blobRadii, COVER_CATS, COVER_FAR_CAT, FADE_CATS } from './prop-palette.js'
import { scatterChunk, scatterChunkGen, scatterLitterGen } from './prop-scatter.js'
import { sphereVsCapsule, sphereVsMeshInstance, bushDrag } from './prop-collider.js'
import { BAKE_LAYER, shadowShearScale } from './prop-shadow-bake.js'   // PERF-07: baked prop-shadow atlas (main.js owns the system)
import { PropImpostors, TREE_CATS, BLOB_CATS } from './prop-impostor.js'                     // PERF-21: distant-prop billboards
import { FAR_TREE_STRIDE, FAR_CATS } from '../terrain-far.js'           // PERF-59 F: the far forest's record layout
import { FLORA_PARAMS } from '../../data/flora.js'
import { perfEvent, perfAdd } from '../perf.js'   // PERF-26: streaming-event tags + timed buckets (zero-dep module; no-op unless ?hitch)
import { streamScore } from '../stream-priority.js'   // PERF-33: near-then-ahead queue ordering

// PERF-21: categories that keep rendering FULL 3D even in the billboard-only outer ring (rare,
// landmark-scale, and shaped wrong for a vertical quad — boulders are wide horizontal masses).
const BBONLY_3D_CATS = new Set(['boulder'])
const BLOB_KEY = new RegExp(`^(${BLOB_CATS.join('|')})#`)

// Per-category global instance capacity (split evenly across that category's variants). Every slot
// is allocated up front on the CPU AND the GPU: instanceMatrix + instanceColor = 76 B/slot ×
// ~224.5k slots ≈ 17 MB each side.
const CAPACITY = {
  // Trees sized for the PERF-21 billboard-only outer ring: Ultra streams trees out to the built-
  // terrain edge (ring+warm = 8 → 17² = 289 chunks × ~30 trees ≈ 8.7k, biome-split aspen/pine).
  // Other categories only live within the full propRing (≤ ring-4, 81 chunks) as before.
  aspen: 8000, pine: 8000, rock: 4000, boulder: 200, smallRock: 30000, bush: 4000,
  log: 300,   // FEAT-15: sparse ([0,2]/chunk) — 300 covers a ring-4 Ultra window with slack
  medRock: 12000,   // zone rocks (2026-09-23): ~120/rocky chunk × 81 at Ultra
  // FEAT-85: cover lives in the near+far rings only (never bbonly). Sized for "blanket
  // everything": ~600 clumps per green chunk at Normal density, ×2.2 at Ultra over 81 chunks —
  // but the far ring stands the *Lo pools instead, so each pool carries only its own ring.
  grass: 40000, rye: 6000, sage: 8000,
  grassLo: 80000, ryeLo: 10000, sageLo: 14000,
}
// FEAT-85: "cat#v" → is this a cover key (grass/brush)? Cover skips the shadow bake and the
// road-intrusion sweep (it stands beside the road ON PURPOSE).
// PERF-59 option F (DEC-732): THE FAR FOREST — billboard trees past the billboard ring, out to `reach` (main.js:
// 0.9 × the far ring's reach, where the haze is ~97 % closed). Records come from the terrain Worker (terrain-far.js
// farTreesOfChunk: the near tree pass on raw height(), based on the far ring's grid); the road, pond, stream and tunnel
// keep-outs are applied here at commit, FAR_COMMIT_PER_FRAME chunks a frame so a 64 m step never hitches. A chunk's far
// trees draw only while the near system does not hold that chunk (_commitChunk hides them, releaseChunk shows them), so
// the hand-off at the billboard ring has no gap and no double. Past FAR_THIN_R m (chunk centre, ±FAR_THIN_HYST) a chunk
// keeps one tree in two at FAR_THIN_SCALE, holding the canopy cover. Same pools as the near billboards: no new draw call.
const FAR_THIN_R = 300, FAR_THIN_HYST = 16, FAR_THIN_SCALE = 1.2
const FAR_COMMIT_PER_FRAME = 3   // chunks (~30 trees each: a few hundred road / water queries a frame at most)
const FAR_BATCH = 8              // chunks per Worker request (~0.75 ms each with the rocks, 0.12 the trees alone)
// Rocks, bushes and boulders in the far set (owner 2026-12-22): same records, same pools, out to FAR_BLOB_REACH m at most
// (the tier's tree reach when nearer), dissolved over the last 50 m of it. FAR_BLOB_MIN is the SIZE FLOOR: a rock or bush
// narrower than this (m, drawn width) gets no far slot; pebbles, medium rocks, grass and logs have no far version at all.
// The ZONE rocks (the litter pass: the rocky slopes' rubble) are missing from a billboard-only near chunk, so the far
// set stands them there too, on the near ground, until the chunk's own litter lands.
const FAR_BLOB_REACH = 450, FAR_BLOB_MIN = 2
const isCoverKey = (key) => COVER_CATS.has(key.slice(0, key.indexOf('#')))
// Near cover (grass/rye/sage, not the far-ring *Lo stand-ins) ALWAYS casts into the sun's realtime
// near map, whatever the PERF-07 mode: the bake is 0.25 m/texel (a clump is mush there) and the
// near map is ~2–3 cm/texel. The *Lo pools live ≥ one 64 m chunk out, past the ±40 m near box, so
// they never cast. main.js keeps these out of the coarse far cascade (coverCasters) — same mush
// argument.
const castsNearShadow = (key) => isCoverKey(key) && !key.slice(0, key.indexOf('#')).endsWith('Lo')
// Keys the PERF-07 shadow bake draws: not cover (mush at 0.25 m/texel) and not the FADE_CATS ground
// litter — pebbles/medium rocks shrink to nothing by 77–133 m, but a baked speck outlived them to
// the 380 m shadow fade (R-16, owner 2026-10-15).
const bakesShadow = (key) => {
  const cat = key.slice(0, key.indexOf('#'))
  return !COVER_CATS.has(cat) && !FADE_CATS.has(cat)
}
// Keys the BUG-71 road-intrusion sweep must IGNORE: ground litter the scatter deliberately stands
// inside the road exclusion (smallRock on the shoulder + road, medRock on the shoulder — FADE_CATS)
// and the FEAT-85 cover, which stands beside the road by design. A category missing from this
// list that the scatter places near a road condemns its chunk every sweep: release → re-scatter →
// the same prop → release … (seen 2026-09-24 with medRock: props popping in and out, stutter).
const sweepIgnoresKey = (key) => typeof key === 'string' &&
  (FADE_CATS.has(key.slice(0, key.indexOf('#'))) || isCoverKey(key))

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _qTilt = new THREE.Quaternion()
const _tiltAxis = new THREE.Vector3()
const _e = new THREE.Euler()
const _p = new THREE.Vector3()
const _s = new THREE.Vector3()
const _col = new THREE.Color()
const _HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0)
// S-45: numeric grid-cell key, exact for |gx|,|gz| < 2^20 cells (±8,388 km at 8 m) — no per-query strings.
const cellKey = (gx, gz) => (gx + 1048576) * 2097152 + (gz + 1048576)
// A scatter job's key in _scatterSet: the chunk key, or chunk key + '#L' for a litter-only job (PERF-34).
const scatterKey = (ck, litter) => litter ? ck + '#L' : ck
const SEQ_STRIDE = 65536   // S-45: collidable seq = chunk rank × stride + list index (a chunk holds ≪ 65,536)
const LOD_SWAPS_MAX = 6      // PERF-21: per-frame chunk re-pool ceiling
const LOD_HYSTERESIS = 1     // chunks — BUG-133: a chunk keeps its mode until it is this far past the ring it crossed
const LITTER_DEFER = 1.5     // PERF-34: streamScore units a litter-only job yields to base scatters by
const PREEMPT_MARGIN = 1.0   // PERF-33: streamScore units (≈ chunks) a queued chunk must beat the active one by

export class PropSystem {
  /**
   * @param {{scene:THREE.Object3D, worldSeed:number, samplers:object, params?:object}} opts
   */
  constructor({ scene, worldSeed, samplers, params = FLORA_PARAMS }) {
    this._scene = scene
    this._seed = worldSeed >>> 0
    this._params = params
    this._chunkSize = params.chunkSize

    const { variants, material, treeMaterial, coverMaterial, coverDepthMaterial, groundMaterial, coverUniforms } = buildPalette(this._seed, params)
    this._samplers = { ...samplers, blobRadius: blobRadii(variants) }   // BUG-54: each rock sinks by its own size
    this._material = material
    // Rocks, bushes, boulders: the trees' dissolve (TREE_EDGE) on their own band, 3D and billboard alike (setFarForest).
    this._blobEdge = { value: new THREE.Vector2(0, 0) }
    this._blobMaterial = new THREE.MeshLambertMaterial({ vertexColors: true })
    this._blobMaterial.defines = { TREE_EDGE: '' }
    this._blobMaterial.onBeforeCompile = (shader) => { shader.uniforms.skyTreeEdge = this._blobEdge }
    this._treeMaterial = treeMaterial   // PERF-59 F: aspen + pine, the trees' own dissolve (TREE_EDGE)
    this._coverMaterial = coverMaterial   // FEAT-85: wind + distance fade (uniforms shared below)
    this._coverDepthMaterial = coverDepthMaterial   // near-cover shadow pass: the same wind, no fade
    this._groundMaterial = groundMaterial // small/medium rocks: the fade alone
    this._coverUniforms = coverUniforms
    this._variants = variants          // PERF-21: impostor bake needs the variant geometries

    // PERF-07: prop shadow mode. castRealtime=false (default) drops props from the sun's realtime
    // shadow pass and stands in the baked shadow atlas (prop-shadow-bake.js, owned by main.js);
    // true keeps the old per-frame realtime casting. Flipped live via the GUI checkbox.
    const shadowsP = params.shadows || { castRealtime: false }
    const castRealtime = !!shadowsP.castRealtime

    // meshes: key "cat#v" -> { mesh, free:[], used:0 };  collision: key -> descriptor | null
    this._meshes = new Map()
    this._collision = new Map()
    for (const cat of Object.keys(variants)) {
      const entries = variants[cat]
      // FEAT-418: the gravel option's extra small rocks (≤ ~2200 per litter chunk) get room of their own.
      const cap = (CAPACITY[cat] ?? 1000) + (cat === 'smallRock' ? 25 * (params.scatter?.zoneRocks?.gravel ?? 0) : 0)
      const perVariant = Math.max(1, Math.floor(cap / entries.length))
      const isCover = COVER_CATS.has(cat)  // FEAT-85: cover material, no bake
      entries.forEach((entry, v) => {
        const mesh = new THREE.InstancedMesh(entry.geo, isCover ? coverMaterial : FADE_CATS.has(cat) ? groundMaterial
          : TREE_CATS.includes(cat) ? treeMaterial : BLOB_CATS.includes(cat) || BBONLY_3D_CATS.has(cat) ? this._blobMaterial : material, perVariant)
        mesh.frustumCulled = false           // PERF-05: chunk streaming bounds these
        if (castsNearShadow(cat + '#')) mesh.customDepthMaterial = coverDepthMaterial
        mesh.castShadow = false              // set by setShadowCasting() below
        mesh.receiveShadow = true
        // PERF-10: draw only the occupied slot prefix. mesh.count is maintained at `top` (the
        // high-water occupied index + 1) by _flush(); drawing full capacity pushed EVERY hidden
        // zero-scale slot through the vertex stage of the main AND shadow passes — measured 85 %
        // of all scene triangles (2.26M → 0.35M at Normal). Slots stay pre-hidden so anything
        // inside the prefix that is free still renders as degenerate.
        mesh.count = 0
        // start all slots hidden
        for (let i = 0; i < perVariant; i++) mesh.setMatrixAt(i, _HIDDEN)
        mesh.instanceMatrix.needsUpdate = true
        // free list (use high indices first so low slots fill contiguously)
        const free = []
        for (let i = perVariant - 1; i >= 0; i--) free.push(i)
        // geoMaxY caches the unscaled prop height for the PERF-07 bake's canopy-center h0. The
        // per-instance ground-fit factor (aShadowK) lives only on the bake scratch meshes.
        if (!entry.geo.boundingBox) entry.geo.computeBoundingBox()
        const key = cat + '#' + v
        // occ/top: occupancy bitmap + high-water mark for PERF-10 count compaction.
        // dirtyLo/dirtyHi: slot span touched since the last _flush — PERF-21 partial uploads
        // (a one-chunk stream used to re-upload the species' whole capacity buffer, 256 KB).
        this._meshes.set(key, { mesh, free, used: 0, cap: perVariant, occ: new Uint8Array(perVariant), top: 0, geoMaxY: entry.geo.boundingBox.max.y, dirtyLo: Infinity, dirtyHi: -1 })
        this._collision.set(key, entry.collision || null)
        scene.add(mesh)
      })
    }

    // "cx,cz" -> { places: [placement records], owned: [{key, slot, imp}], mode: 'near'|'far' }.
    // `places` (matrix/tint/k per prop) is RETAINED for the chunk's lifetime — PERF-21 LOD swaps
    // re-place a chunk between the 3D and impostor pools without re-scattering, and the shadow
    // bake's tile source reads matrices from here (pool-independent).
    this._chunks = new Map()
    this._dirty = new Set()        // 3D mesh keys needing instanceMatrix/instanceColor upload
    this._roadScanCursor = 0       // round-robin cursor for invalidateRoadIntrusions' chunk budget
    this._overflowWarned = false

    // ── PERF-21 billboard impostor LOD ─────────────────────────────────────────────────
    // Inactive (everything renders 3D) until main.js wires the renderer via setImpostors().
    // Chunks with Chebyshev ring distance > _lodRing from the camera chunk render their
    // billboardable categories (IMPOSTOR_CATS) as instanced quads instead of 3D instances.
    this._impostors = null
    this._impMeshes = null         // key "cat#v" -> { mesh, aPos, aSize, aTint, size, free, occ, top, cap, dirtyLo, dirtyHi }
    this._impDirty = new Set()
    this._far = null               // PERF-59 F: the far forest (setFarForest); null = off
    this._lodRing = (params.lod && params.lod.ring3d != null) ? params.lod.ring3d : 2
    this._lodHyst = LOD_HYSTERESIS   // BUG-133 (a field so a headless harness can pin pure rings with 0)
    this._fullRing = Infinity      // full-prop radius (set each update); beyond → billboard-only
    this._ccx = null               // camera chunk (set each update; null = everything 'near')
    this._ccz = null

    // PERF-14: time-sliced scatter. A whole chunk's scatter is 20–40 ms of sampler calls
    // (analyticHeight/roadClear per candidate) — running it synchronously on chunk entry was THE
    // measured streaming hitch (100–190 ms when a ring row enters). Chunks are queued nearest-
    // first and their scatter generators are stepped under a per-frame ms budget; placements
    // commit atomically per chunk when the generator finishes. Determinism untouched (same rng
    // stream + order — see scatterChunkGen). The 3×3 around the VEHICLE is force-completed
    // synchronously (collision correctness beats a rare hitch); everything else drips in.
    this._scatterQueue = []        // [{ ck, cx, cz, score }] near-then-ahead (PERF-33 streamScore)
    this._scatterSet = new Set()   // cks queued or active (dedup)
    this._scanKey = ''             // PERF-56 WORLD-06: centre chunk + ring of the last wanted-square scan; '' = rescan (a release opened a hole)
    this._activeScatter = null     // { ck, cx, cz, gen } — the generator being stepped
    this._scatterFillDone = false  // false → burst budget until the first queue drain (PERF-13 spirit)

    // ── PERF-07 baked prop shadows ──────────────────────────────────────────────────────
    // The shadow-bake system (world atlas) is owned by main.js (it needs the WebGL renderer, absent
    // headless). setShadowBake wires it; _commitChunk marks a chunk's tile (+ neighbors) dirty so
    // its silhouettes bake once (from the scratch scene — _buildBakeScene). castShadow follows the
    // mode (realtime OR baked, never both).
    this._shadowBake = null
    this.setShadowCasting(castRealtime)   // initial mode from params.shadows

    // ── FEAT-06b collision index ──────────────────────────────────────────────────────
    // Per-chunk collidable lists are the source of truth; a uniform grid gives O(1)-ish nearest-prop
    // lookup for the truck contact query. Kept INCREMENTALLY (review-2 S-45): a commit inserts its
    // chunk's items in rebuild order, a release filters them out — a full rebuild of every live collidable cost
    // 4–6 ms per chunk commit at Ultra (~17 commit frames per row crossing). Each
    // collidable stores RAW baked dims + instance scale; the collision-scale params are applied LIVE
    // at query time (so the debug sliders tune without a re-stream).
    this._collidables = new Map()  // "cx,cz" -> chunk.cols [{ kind, x, y, z, radius, height, scale }] — not bbonly (R-15)
    this._grid = new Map()         // cellKey(gx, gz) -> [collidable, ...]
    this._gridCell = 8             // m
    this._physicsHook = null       // FEAT-48: PropPhysics (engine static colliders) — syncChunk/disposeChunk/clear
    this._gridDirty = true
    this._colRank = 0              // S-45: chunk registration counter → collidable `seq` (grid cell order)
  }

  /**
   * Show/hide every prop mesh (3D instanced pools AND the PERF-21 billboard impostor pools).
   * Used by the FEAT-31 testing lab to tear the generated world down to a bare plane —
   * visibility only, nothing is disposed or re-scattered, so returning is instant.
   */
  setVisible(visible) {
    for (const e of this._meshes.values()) if (e.mesh) e.mesh.visible = visible
    if (this._impMeshes) for (const e of this._impMeshes.values()) if (e.mesh) e.mesh.visible = visible
  }

  // ── PERF-07 shadow bake ───────────────────────────────────────────────────────────────
  /**
   * Attach the main-thread shadow-bake system (main.js owns it). Marks every already-committed
   * chunk dirty so existing props bake in (props scattered before the wiring landed).
   */
  setShadowBake(bake) {
    this._shadowBake = bake
    if (bake) {
      // PERF-21: hand the bake system a per-tile caster source so one tile bake shades only the
      // 3×3 chunks around it (~1k instances) instead of every live prop in the ring (~25k). This
      // was the stream-in hitch: 8 tiles/frame × the full population through the vertex stage.
      if (!this._bakeScene) this._buildBakeScene()
      bake.setTileSource((cx, cz) => this._fillBakeScene(cx, cz))
      for (const chunk of this._chunks.values()) this._markShadowTiles(chunk.cx, chunk.cz, chunk.mode !== 'bbonly')
    }
  }

  /**
   * Re-queue EVERY live prop chunk's shadow tile, nearest-first from chunk (cx,cz). Called when the
   * key light has moved far enough that the baked projections are stale (day/night cycle) — the
   * bake system commits the new shear, this supplies the work list, and its own slicer rolls it out
   * over the following frames.
   *
   * Nearest-first is the whole point: a roll takes several frames, so ordering by distance means the
   * tiles under and ahead of the player re-project first and the ring edge (which is fog-dimmed and
   * inside QUAL-18's baked-shadow dissolve anyway) trails.
   *
   * bbonly chunks are skipped — they never baked a tile, so re-queuing them would burn slicer budget
   * stamping empty tiles.
   * @returns {number} queue length after marking (0 if baked shadows are off)
   */
  remarkShadowTilesForSun(cx, cz) {
    if (!this._shadowBake || !this._shadowBake.markAll) return 0
    const keys = []
    for (const [ck, chunk] of this._chunks) {
      if (chunk.mode === 'bbonly') continue
      keys.push([ck, Math.max(Math.abs(chunk.cx - cx), Math.abs(chunk.cz - cz))])
    }
    keys.sort((a, b) => a[1] - b[1])
    return this._shadowBake.markAll(keys.map(e => e[0]))
  }

  /**
   * PERF-21: scratch scene for per-tile shadow bakes — one InstancedMesh per (cat#variant) that
   * SHARES the palette's vertex position buffer (uploaded once) but owns small instanceMatrix /
   * aShadowK buffers, refilled per bake from the live chunks' slots. Material is irrelevant (the
   * bake overrides it); layers must include BAKE_LAYER for the bake camera's mask.
   */
  _buildBakeScene() {
    this._bakeScene = new THREE.Scene()
    this._bakeMeshes = new Map()
    for (const [key, rec] of this._meshes) {
      if (!bakesShadow(key)) continue      // FEAT-85 cover + R-16 ground litter cast no baked shadow
      const src = rec.mesh.geometry
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', src.getAttribute('position'))   // shared — no duplicate VRAM
      const kAttr = new THREE.InstancedBufferAttribute(new Float32Array(rec.cap).fill(1), 1)
      kAttr.setUsage(THREE.DynamicDrawUsage)
      geo.setAttribute('aShadowK', kAttr)
      const mesh = new THREE.InstancedMesh(geo, this._material, rec.cap)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.frustumCulled = false
      mesh.castShadow = false
      mesh.receiveShadow = false
      mesh.layers.set(BAKE_LAYER)
      mesh.count = 0
      this._bakeScene.add(mesh)
      this._bakeMeshes.set(key, { mesh, kAttr, n: 0 })
    }
  }

  /**
   * Refill the scratch scene with the instances of the 3×3 chunks around (cx,cz). Reads the
   * RETAINED placement records, not the render pools — a billboarded (far-LOD) tree keeps
   * casting its baked ground shadow.
   */
  _fillBakeScene(cx, cz) {
    for (const dst of this._bakeMeshes.values()) dst.n = 0
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const chunk = this._chunks.get((cx + dx) + ',' + (cz + dz))
      if (!chunk) continue
      const places = chunk.places
      for (let pi = 0; pi < chunk.bakeEnd; pi++) {   // S-49: the litter tail is never baked
        const pr = places[pi]
        const dst = this._bakeMeshes.get(pr.key)
        if (!dst) continue
        dst.mesh.instanceMatrix.array.set(pr.mat, dst.n * 16)
        dst.kAttr.array[dst.n] = pr.k
        dst.n++
      }
    }
    for (const dst of this._bakeMeshes.values()) {
      dst.mesh.count = dst.n
      if (dst.n > 0) {
        dst.mesh.instanceMatrix.addUpdateRange(0, dst.n * 16)
        dst.mesh.instanceMatrix.needsUpdate = true
        dst.kAttr.addUpdateRange(0, dst.n)
        dst.kAttr.needsUpdate = true
      }
    }
    return this._bakeScene
  }

  /**
   * Live toggle between realtime prop shadow casting and the baked shadow atlas.
   *   v=true  → props cast into the sun's realtime shadow map (free day/night; the per-frame cost).
   *   v=false → props dropped from the shadow pass (the perf win); the baked atlas stands in.
   * The terrain-atlas strength + bake activity are toggled by the caller (main.js) alongside this.
   */
  setShadowCasting(v) {
    for (const [key, rec] of this._meshes) rec.mesh.castShadow = castsNearShadow(key) || (v && !isCoverKey(key))
  }

  /** The near-cover meshes casting into the sun's realtime map — main.js hides them from the far cascade. */
  get coverCasters() {
    const out = []
    for (const [key, rec] of this._meshes) if (castsNearShadow(key)) out.push(rec.mesh)
    return out
  }

  // ── FEAT-85 roadside cover (live dials — uniforms on the shared cover material) ─────────
  /** Distance fade window (m): clumps shrink toward the ground from `start`, gone by `end`. */
  setCoverFade(start, end) {
    this._coverUniforms.uFadeStart.value = start
    this._coverUniforms.uFadeEnd.value = Math.max(end, start + 0.01)
  }
  /** Wind sway amplitude multiplier (0 = still). */
  setCoverWind(strength) { this._coverUniforms.uWind.value = strength }

  // ── PERF-21 billboard impostors ───────────────────────────────────────────────────────
  /**
   * Activate distant-prop billboards (main.js owns the renderer — headless never calls this).
   * Bakes the per-variant impostor atlas with the CURRENT sky-look lighting and creates one
   * instanced-quad mesh per billboardable variant. Live chunks re-pool over the next frames
   * via _syncChunkLod.
   * @param {THREE.WebGLRenderer} renderer
   * @param {{sun: THREE.DirectionalLight, ambient: THREE.HemisphereLight, heads?: THREE.SpotLight[]}} lights — heads: the
   *        truck's two head spots (BUG-133: billboards in the beam are lit like their 3D twins)
   */
  setImpostors(renderer, lights) {
    if (this._impostors || !renderer) return
    this._impostors = new PropImpostors(renderer, lights, this._blobEdge)
    const entries = this._impostors.build(this._variants)
    if (this._params.lod && this._params.lod.litGain != null) this._impostors.setLitGain(this._params.lod.litGain)
    this._impMeshes = new Map()
    const base = new THREE.PlaneGeometry(1, 1)      // shared unit quad (position/uv/index reused)
    for (const [key, e] of entries) {
      const rec3d = this._meshes.get(key)
      if (!rec3d) continue
      const cap = rec3d.cap * 2   // PERF-59 F: the far forest shares these pools (Ultra: ≤ ~4.6 k kept far trees)
      const geo = new THREE.InstancedBufferGeometry()
      geo.index = base.index
      geo.setAttribute('position', base.getAttribute('position'))
      geo.setAttribute('uv', base.getAttribute('uv'))
      const mk = (itemSize) => {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * itemSize), itemSize)
        a.setUsage(THREE.DynamicDrawUsage)
        return a
      }
      const aPos = mk(3), aSize = mk(1), aTint = mk(3), aAxis = mk(3)
      geo.setAttribute('aPos', aPos)
      geo.setAttribute('aSize', aSize)
      geo.setAttribute('aTint', aTint)
      geo.setAttribute('aAxis', aAxis)   // per-instance trunk axis — billboards lean like their 3D tree
      geo.instanceCount = 0
      this._impostors.bindAtlas(e.material)
      const mesh = new THREE.Mesh(geo, e.material)
      mesh.frustumCulled = false                    // same PERF-05 reasoning as the 3D pools
      mesh.castShadow = false                       // ground shadow comes from the baked atlas
      mesh.receiveShadow = false
      this._scene.add(mesh)
      const free = []
      for (let i = cap - 1; i >= 0; i--) free.push(i)
      this._impMeshes.set(key, {
        mesh, aPos, aSize, aTint, aAxis, size: e.size,
        free, occ: new Uint8Array(cap), top: 0, cap, dirtyLo: Infinity, dirtyHi: -1,
      })
    }
  }

  /** Re-bake the impostor atlas (sky look changed). No-op when impostors are off. */
  rebakeImpostors() { if (this._impostors) this._impostors.rebake() }

  /** Live billboard sun-side brightening (GUI slider). No-op when impostors are off. */
  setImpostorLitGain(v) { if (this._impostors) this._impostors.setLitGain(v) }

  // ── PERF-59 F: the far forest (see FAR_THIN_R above) ─────────────────────────────────────
  /**
   * Turn the far forest on (reach > 0, and impostors active) or off. Re-armed by main.js on every tier change.
   * @param {(chunks: Int32Array, params: object, cb: (chunks: Int32Array, offs: Int32Array, data: Float32Array) => void) => void} source
   *        asks the terrain Worker for chunks [cx0, cz0, cx1, cz1, …]; cb gets per-chunk spans of data (offs: n + 1 float offsets)
   * @param {number} reach  m from the camera: trees out to here (the chunks whose corner reaches it are held); 0 = off
   * @param {() => boolean} ready  the far LAND is drawn (terrain far ring up): no commits before, so no tree stands on sky
   * @param {number} contentEdge  m: with no far set, where rocks and bushes dissolve (the built edge, over its last 64 m)
   */
  setFarForest(source, reach, ready = () => true, contentEdge = Infinity) {
    const end = reach > 0 ? Math.min(reach, FAR_BLOB_REACH) : contentEdge
    if (isFinite(end)) this._blobEdge.value.set(reach > 0 ? end - 50 : Math.max(end * 0.5, end - 64), end)
    else this._blobEdge.value.set(0, 0)
    if (this._far) for (const fc of this._far.chunks.values()) this._farUnplace(fc)
    this._far = source && reach > 0 ? { source, reach, ready, chunks: new Map(), pending: new Set(), inbox: [], scanKey: '' } : null
  }

  /** PERF-59 F: request, commit, thin and drop far chunks (update(); a no-op without impostors). @private */
  _syncFarForest(wx, wz, ccx, ccz, inner) {
    const F = this._far
    if (!F || !this._impMeshes) return
    const cs = this._chunkSize, R = F.reach + cs * Math.SQRT1_2, K = Math.ceil(R / cs)   // + half a chunk diagonal: trees to `reach`
    const wanted = (cx, cz) => {
      const dx = cx - ccx, dz = cz - ccz
      return Math.max(Math.abs(dx), Math.abs(dz)) >= inner && Math.hypot(dx, dz) * cs <= R
    }
    const scanKey = ccx + ',' + ccz + ',' + inner
    if (scanKey !== F.scanKey) {
      F.scanKey = scanKey
      // A chunk promoted inside `inner` keeps its far zone rocks until its own litter lands.
      const held = (fc) => wanted(fc.cx, fc.cz) || (this._farShows(fc) === 'zone' && Math.max(Math.abs(fc.cx - ccx), Math.abs(fc.cz - ccz)) < inner)
      for (const [ck, fc] of F.chunks) if (!held(fc)) { this._farUnplace(fc); F.chunks.delete(ck) }
      for (const ck of F.pending) { const c = ck.indexOf(','); if (!wanted(+ck.slice(0, c), +ck.slice(c + 1))) F.pending.delete(ck) }
      const want = []
      for (let dz = -K; dz <= K; dz++) for (let dx = -K; dx <= K; dx++) {
        const cx = ccx + dx, cz = ccz + dz, ck = cx + ',' + cz
        if (wanted(cx, cz) && !F.chunks.has(ck) && !F.pending.has(ck)) { want.push([dx * dx + dz * dz, cx, cz]); F.pending.add(ck) }
      }
      const params = { ...this._params, blobRadius: this._samplers.blobRadius, groundLook: this._samplers.groundLook?.() }
      want.sort((a, b) => a[0] - b[0])   // nearest first: the hand-off ring before the haze
      for (let i = 0; i < want.length; i += FAR_BATCH) {
        const list = new Int32Array(want.slice(i, i + FAR_BATCH).flatMap(([, cx, cz]) => [cx, cz]))
        F.source(list, params, (chunks, offs, data) => {
          if (this._far !== F) return   // turned off, or a newer setFarForest
          for (let c = 0; c < chunks.length / 2; c++) F.inbox.push([chunks[2 * c], chunks[2 * c + 1], data.subarray(offs[c], offs[c + 1])])
        })
      }
    }
    // Commit a few chunks a frame: the keep-outs the Worker cannot know (roads, POI pads, ponds, streams, tunnel mouths).
    for (let n = 0; n < FAR_COMMIT_PER_FRAME && F.inbox.length && F.ready(); n++) {
      const [cx, cz, d] = F.inbox.shift(), ck = cx + ',' + cz
      if (!F.pending.delete(ck)) continue   // scrolled out while in flight
      const S = this._samplers, x0 = cx * cs, z0 = cz * cs
      const near = S.waterNear ? S.waterNear(x0, z0, x0 + cs, z0 + cs) : { ponds: !!S.waterAt, streams: !!S.streamAt }
      const trees = []
      for (let i = 0, o = 0; o < d.length; i++, o += FAR_TREE_STRIDE) {
        const x = d[o], z = d[o + 2]
        const kind = d[o + 8], blob = kind >= 32, cat = FAR_CATS[(kind & 127) >> 4], key = cat + '#' + (kind & 15)
        const irec = this._impMeshes.get(key), solid = BBONLY_3D_CATS.has(cat)
        if (!irec && !solid) continue
        const width = solid ? 2 * this._meshes.get(key).mesh.geometry.boundingBox.max.x * d[o + 3] : irec.size * d[o + 3]
        if (blob && width < FAR_BLOB_MIN) continue
        // a rock's keep-out grows by its own half width, as in the near scatter (BUG-23)
        if ((blob && S.roadClear ? !S.roadClear(x, z, this._params.scatter.roadExclusion + width / 2) : S.roadBlocked(x, z)) || (S.skinCut && S.skinCut(x, z))) continue
        if (near.ponds && S.waterAt?.(x, z)?.inWater) continue
        if (near.streams && S.streamAt?.(x, z)?.inChannel) continue
        if (blob) trees.push({ key, blob, zone: kind >= 128, x, y: d[o + 1], z, scale: d[o + 3], seat: d[o + 4], tint: [d[o + 5], d[o + 6], d[o + 7]], rotY: d[o + 9] })
        else trees.push({ key, odd: i & 1, x, y: d[o + 1], z, scale: d[o + 3], b: d[o + 4], ax: d[o + 5], ay: d[o + 6], az: d[o + 7] })
      }
      const fc = { cx, cz, trees, owned: [], thin: false, blobs: false }
      F.chunks.set(ck, fc)
      this._farPlace(fc)
    }
    // Thin by distance (a whole chunk at once, with hysteresis so a camera on the line never flip-flops).
    // Its rocks and bushes stand while any of it is inside their dissolve band (past it they are all dissolved: no pop).
    const blobR = this._blobEdge.value.y + cs * Math.SQRT1_2
    for (const fc of F.chunks.values()) {
      if (!fc.owned.length) continue
      const d = Math.hypot((fc.cx + 0.5) * cs - wx, (fc.cz + 0.5) * cs - wz)
      const thin = fc.thin ? d >= FAR_THIN_R - FAR_THIN_HYST : d > FAR_THIN_R + FAR_THIN_HYST
      const blobs = d < blobR + (fc.blobs ? FAR_THIN_HYST : 0)
      if (thin !== fc.thin || blobs !== fc.blobs) { this._farUnplace(fc); fc.thin = thin; fc.blobs = blobs; this._farPlace(fc) }
    }
  }

  /** What a far chunk draws: 'all' until the near system holds the chunk, then only its zone rocks, until its litter lands. @private */
  _farShows(fc) {
    const near = this._chunks.get(fc.cx + ',' + fc.cz)
    return !near ? 'all' : near.litter ? 'none' : 'zone'
  }

  /** PERF-59 F: give a far chunk's trees billboard slots (thinned when fc.thin). A full pool skips the tree. @private */
  _farPlace(fc) {
    const shows = this._farShows(fc)
    if (fc.owned.length || shows === 'none') return
    const k = fc.thin ? FAR_THIN_SCALE : 1
    for (const t of fc.trees) {
      if (shows === 'zone' && !t.zone) continue
      if (t.blob) {
        if (!fc.blobs) continue
        const y = (shows === 'zone' ? this._samplers.heightAt(t.x, t.z) : t.y) + t.seat
        const irec = this._impMeshes.get(t.key), rec = this._meshes.get(t.key)
        if (irec) { if (irec.free.length) fc.owned.push(t.key, this._impPut(t.key, irec, t.x, y, t.z, irec.size * t.scale, t.tint[0], t.tint[1], t.tint[2], 0, 1, 0)) }
        else if (rec.free.length) {
          _m.compose(_p.set(t.x, y, t.z), _q.setFromEuler(_e.set(0, t.rotY, 0)), _s.setScalar(t.scale))
          fc.owned.push(t.key, this._put3d(t.key, rec, _m.elements, t.tint))
        }
        continue
      }
      if (fc.thin && t.odd) continue
      const irec = this._impMeshes.get(t.key)
      if (!irec || !irec.free.length) continue
      fc.owned.push(t.key, this._impPut(t.key, irec, t.x, t.y, t.z, irec.size * t.scale * k, t.b, t.b, t.b, t.ax, t.ay, t.az))
    }
    if (!fc.owned.length) fc.owned.push(null, -1)   // placed, with nothing to draw (all trees on roads, or none)
  }

  /** PERF-59 F: free a far chunk's billboard slots (keeps its trees for the next _farPlace). @private */
  _farUnplace(fc) {
    for (let i = 0; i < fc.owned.length; i += 2) {
      if (fc.owned[i] === null) continue
      if (this._impMeshes.has(fc.owned[i])) this._impFree(fc.owned[i], fc.owned[i + 1])
      else this._free3d(fc.owned[i], fc.owned[i + 1])   // a boulder
    }
    fc.owned.length = 0
  }

  /** PERF-59 F: far trees drawn now, and far chunks held (gates, the perf probe). */
  farForestStats() {
    let trees = 0, shown = 0
    if (this._far) for (const fc of this._far.chunks.values()) if (fc.owned.length) { shown++; for (let i = 0; i < fc.owned.length; i += 2) if (fc.owned[i] !== null) trees++ }
    return { chunks: this._far?.chunks.size ?? 0, shown, trees, pending: this._far?.pending.size ?? 0 }
  }


  /** 3D-prop ring radius in chunks (quality tier / GUI). Chunks beyond it billboard. */
  setLodRing(n) { this._lodRing = Math.max(0, Math.round(n)) }

  // ── chunk lifecycle ─────────────────────────────────────────────────────────────────
  // Synchronous ensure — the hard-radius / gate path. If this chunk's scatter is mid-flight or
  // queued, it is completed HERE and now; otherwise scatter runs whole. Normal streaming goes
  // through the queued path in update() instead.
  ensureChunk(cx, cz) {
    const ck = cx + ',' + cz
    if (this._chunks.has(ck)) return
    if (!this._groundReady(cx, cz)) return   // BUG-132: nothing to stand on yet (the truck is held there too)
    // PERF-26: the ONE unbudgeted scatter path. Fires when driving outruns the 3 ms/frame drip and
    // the truck's 3×3 collision chunks must exist this frame — i.e. exactly on a slow machine.
    perfEvent('props.hardScatter')
    const _t0 = performance.now()
    // PERF-34 (2026-09-29): the hard path scatters the BASE passes only — trees, collidable rocks,
    // boulders, bushes, logs: what the 3×3 exists for — and queues the litter (cover + zone
    // rocks, FEAT-84/85) at the FRONT of the drip, exactly like a bbonly→near promotion. Measured
    // at 200 mph (test/hitch-report.mjs --truck --speed=89): the full scatter was 55–60 ms per
    // chunk in the page (its litter alone makes ~1,450 carved-height queries), 2–3 chunks per
    // crossing → 120–180 ms frames, 47 hitches / 40 s; main's base-only cost is ~7 ms. The
    // cover and pebbles then land a few frames after the ground, which nobody at 89 m/s can see.
    let placements, shearK = null
    if (this._activeScatter && this._activeScatter.ck === ck && !this._activeScatter.litter && !this._activeScatter.withLitter) {
      const job = this._activeScatter              // a base-only job already in flight: finish it
      let r; do { r = job.gen.next() } while (!r.done)
      placements = r.value
      shearK = job.shearK
      this._activeScatter = null
      this._scatterSet.delete(ck)
    } else {
      if (this._activeScatter && this._activeScatter.ck === ck && !this._activeScatter.litter) {
        this._activeScatter = null                 // a full job in flight: drop it, its litter re-queues below
        this._scatterSet.delete(ck)
      }
      this._dequeueScatter(ck)
      const gen = scatterChunkGen(cx, cz, this._seed, this._samplers, this._params, { litter: false })
      let r; do { r = gen.next() } while (!r.done)
      placements = r.value
    }
    const _t1 = performance.now()
    perfAdd('props.hard.scatter', _t1 - _t0)
    this._commitChunk(ck, placements, false, shearK)
    if (!this._scatterSet.has(ck + '#L')) {
      this._scatterQueue.unshift({ ck, cx, cz, score: 0, litter: true })
      this._scatterSet.add(ck + '#L')
    }
    perfAdd('props.hard.commit', performance.now() - _t1)
  }

  /**
   * BUG-132: a chunk scatters only on BUILT ground (samplers.groundReady — main.js: terrain isChunkDrivable).
   * Props seat on analyticHeight; scattered before their terrain chunk existed, they kept that seat when
   * the chunk then built against a newer road network — a fresh build, not a re-carve, so the terrain's
   * recarve hook never released them (seed 3845087383: 22 rocks up to 7 m under the fill). Once the
   * chunk is built, every later change to its ground is a re-carve, which releases the chunk. Headless
   * (no sampler) every chunk is ready.
   */
  _groundReady(cx, cz) {
    return !this._samplers.groundReady || this._samplers.groundReady(cx, cz)
  }

  _dequeueScatter(ck) {
    if (!this._scatterSet.has(ck)) return
    this._scatterSet.delete(ck)
    const i = this._scatterQueue.findIndex(j => j.ck === ck && !j.litter)
    if (i >= 0) this._scatterQueue.splice(i, 1)
  }

  /**
   * Placement records → retained place records + collidable descriptors (shared by both commits).
   * @returns {number} bakeEnd — one past the last record the shadow bake draws (`bakeEnd` in, when
   *   none is added). The litter (zone rocks, then cover) is always the TAIL of a chunk's places and
   *   none of it bakes, so _fillBakeScene stops there (S-49) — the per-record check still skips
   *   anything unbaked inside the range.
   * @param {Float64Array|null} shearK — per-placement k from _shearKGen, marched in the scatter's slices;
   *   null → marched here, against the sun now.
   */
  _buildPlaces(placements, places, collidables, bakeEnd = 0, shearK = null) {
    // sunShear is absent headless (no sky); the sun does not move inside one commit.
    const shear = shearK ? null : this._samplers.sunShear ? this._samplers.sunShear() : null
    const sheared = shear !== null && shear.lengthSq() > 1e-6
    for (let pi = 0; pi < placements.length; pi++) {
      const pl = placements[pi]
      const key = pl.cat + '#' + pl.variant
      const rec = this._meshes.get(key)
      if (!rec) continue
      _p.set(pl.x, pl.y, pl.z)
      _e.set(0, pl.rotY, 0)
      _q.setFromEuler(_e)
      if (pl.tilt) {   // per-instance lean (trees); pivots at the geometry origin = trunk base
        _tiltAxis.set(Math.cos(pl.tiltAz), 0, Math.sin(pl.tiltAz))
        _qTilt.setFromAxisAngle(_tiltAxis, pl.tilt)
        _q.multiply(_qTilt)
      }
      _s.setScalar(pl.scale)
      _m.compose(_p, _q, _s)
      // PERF-07: per-instance ground fit for the shadow bake — scale the flat-plane sun shear so
      // THIS prop's baked shadow lands on the real sloped terrain (shadowShearScale). h0 = canopy
      // centre (0.65 × geometry height × scale); flat ground → k = 1, which is also the headless
      // default (no sunShear) and matches the old flat projection. Computed ONCE here and kept on
      // the placement record — LOD re-places never re-march.
      const k = shearK ? shearK[pi] : sheared ? this._shearK(pl, rec, shear.x, shear.y) : 1
      places.push({
        key, mat: Float32Array.from(_m.elements), k,
        x: pl.x, y: pl.y, z: pl.z, scale: pl.scale, tint: pl.tint,
      })
      if (bakesShadow(key)) bakeEnd = places.length

      // FEAT-06b: record the collidable (capsule for trees, sphere for rocks, bush for soft-drag)
      const col = this._collision.get(key)
      if (col && col.kind === 'logCapsule') {
        // FEAT-15: bake WORLD capsule endpoints from the placement transform — the same
        // local→world mapping the instance matrix applies (pitch about local Z by pl.tilt,
        // then yaw pl.rotY), to the tube-axis ends (±length/2, radius, 0) in local space.
        const hl = (col.length / 2) * pl.scale
        const rAxis = col.radius * pl.scale
        const cp = Math.cos(pl.tilt || 0), sp = Math.sin(pl.tilt || 0)
        const cy = Math.cos(pl.rotY), sy = Math.sin(pl.rotY)
        const end = (d) => {
          const lx = d * cp - rAxis * sp          // pitch about Z: (d, rAxis) → …
          const ly = d * sp + rAxis * cp
          return { x: pl.x + lx * cy, y: pl.y + ly, z: pl.z - lx * sy }   // yaw about Y
        }
        const A = end(-hl), B = end(hl)
        collidables.push({
          kind: col.kind, x: pl.x, y: pl.y, z: pl.z,
          ax: A.x, ay: A.y, az: A.z, bx: B.x, by: B.y, bz: B.z,
          radius: col.radius, boundR: col.boundR, scale: pl.scale,
        })
      } else if (col && col.kind === 'capsule') {
        // Standing trunk — bake WORLD endpoints so the capsule INHERITS THE TREE'S TILT
        // (owner-spotted via the collider wireframes, 2026-08-15: colliders stood vertical
        // under leaning trees). Local axis (0,1,0) through the same rotation the instance
        // matrix applies: tilt about (cos tiltAz, 0, sin tiltAz), then yaw about Y.
        const h = (col.height || 0) * pl.scale
        const st = Math.sin(pl.tilt || 0), ct = Math.cos(pl.tilt || 0)
        const vx = -Math.sin(pl.tiltAz || 0) * st, vy = ct, vz = Math.cos(pl.tiltAz || 0) * st
        const cyw = Math.cos(pl.rotY), syw = Math.sin(pl.rotY)
        const dx = vx * cyw + vz * syw, dz = -vx * syw + vz * cyw
        collidables.push({
          kind: 'capsule', x: pl.x, y: pl.y, z: pl.z,
          ax: pl.x, ay: pl.y, az: pl.z,
          bx: pl.x + dx * h, by: pl.y + vy * h, bz: pl.z + dz * h,
          radius: col.radius, height: col.height || 0, scale: pl.scale,
          // grid footprint must cover the LEAN (top can reach h·sin(tilt) from the base)
          boundR: Math.max(col.radius, (col.height || 0) * st / 2 + col.radius),
        })
      } else if (col) collidables.push({
        kind: col.kind, x: pl.x, y: pl.y, z: pl.z,
        radius: col.radius, height: col.height || 0, scale: pl.scale,
        rotY: pl.rotY, tris: col.tris,   // rotY/tris used by 'mesh' (rock, boulder) contacts; undefined otherwise
      })
    }
    return bakeEnd
  }

  /** PERF-07 shadow ground fit of one placement (1 = flat). March only the props whose shadows are long
   *  enough for slope error to show (trees, boulders); small rocks/bushes keep the flat default — ~17
   *  height samples each would dominate the commit for zero visible gain. */
  _shearK(pl, rec, sx, sz) {
    const h0 = rec.geoMaxY * 0.65 * pl.scale
    return h0 > 2 ? shadowShearScale(pl.x, pl.y, pl.z, h0, sx, sz, this._samplers.heightAt) : 1
  }

  /**
   * PERF-50: the shadow-fit marches of a finished scatter, one yield per march, so they run in the
   * scatter's budgeted slices instead of inside the atomic commit (~15 height samples per tree, 229 per
   * chunk median, 509 worst: 2–5 ms per commit in the page). The sun is read once, here — the commit
   * then bakes against the sun of a few frames earlier, which is the same fit a commit on that frame made.
   * Returns null when there is no shear (headless, sun overhead): the commit then takes k = 1 as before.
   */
  *_shearKGen(placements) {
    const shear = this._samplers.sunShear ? this._samplers.sunShear() : null
    if (shear === null || shear.lengthSq() <= 1e-6) return null
    const sx = shear.x, sz = shear.y   // copied: sunShear hands out a shared scratch vector
    const ks = new Float64Array(placements.length).fill(1)
    for (let i = 0; i < placements.length; i++) {
      const pl = placements[i], rec = this._meshes.get(pl.cat + '#' + pl.variant)
      if (!rec || rec.geoMaxY * 0.65 * pl.scale <= 2) continue
      ks[i] = this._shearK(pl, rec, sx, sz)
      yield
    }
    return ks
  }

  /** A scatter job's generator with its shear marches appended (job.shearK holds them when it is done). */
  *_scatterWithShear(gen, job) {
    const placements = yield* gen
    job.shearK = yield* this._shearKGen(placements)
    return placements
  }

  _commitChunk(ck, placements, withLitter = true, shearK = null) {
    perfEvent('props.chunk')   // PERF-26: commit point — instance slots fill + shadow tile marks dirty
    const _c0 = performance.now()
    const places = []
    const collidables = []
    const bakeEnd = this._buildPlaces(placements, places, collidables, 0, shearK)
    const _c1 = performance.now(); perfAdd('props.commit.build', _c1 - _c0)
    const comma = ck.indexOf(',')
    const cx = parseInt(ck.slice(0, comma), 10), cz = parseInt(ck.slice(comma + 1), 10)
    // litter: false ⇒ scattered without the cover + zone-rock passes (bbonly ring); a promotion
    // queues scatterLitterGen for it and _commitLitter appends the result.
    // `cols` is RETAINED like `places`: a billboard-only chunk registers no collision (R-15 — nothing
    // drives out there; at Ultra that ring is 208 of 289 chunks), and registers it on promotion or
    // when the vehicle's 3×3 reaches it (update()).
    const chunk = { places, cols: collidables, owned: [], mode: this._chunkMode(cx, cz), litter: withLitter, cx, cz, bakeEnd }
    this._chunks.set(ck, chunk)
    const fc = this._far?.chunks.get(ck)
    if (fc) { this._farUnplace(fc); this._farPlace(fc) }   // PERF-59 F: the near chunk takes over from its far trees (not from the zone rocks it has not got)
    this._placeChunk(chunk, chunk.mode)
    const _c2 = performance.now(); perfAdd('props.commit.place', _c2 - _c1)
    if (chunk.mode !== 'bbonly') this._registerCollidables(ck, chunk)
    perfAdd('props.commit.collide', performance.now() - _c2)

    // PERF-07: this chunk's props changed → (re)bake its shadow tile and its neighbors' (silhouettes
    // cross chunk seams). The bake system slices the work; a no-op when realtime casting / headless.
    // Billboard-only ring chunks take NO tile of their own (see _chunkMode) — they mark on promotion
    // instead — but their trees still shade the DRAWN neighbor beside them. Measured after a spawn
    // (2026-10-02): a ring-edge tile baked before its outer neighbor had scattered was short ~4,000
    // texels (≈250 m² of shadow) until that neighbor was promoted. So a bbonly commit re-queues the
    // drawn neighbors it touches.
    this._markShadowTiles(cx, cz, chunk.mode !== 'bbonly')
  }

  /**
   * PERF-07: queue chunk (cx,cz)'s own shadow tile (at the FRONT, when `own`) plus its DRAWN live
   * neighbors' tiles. Every prop-change mark routes through here instead of the bake system's
   * old mark-all-8-neighbors path, which also queued bbonly ring-edge neighbors — tiles nothing looks at up
   * close (measured 2026-10-04, seed 3219501713: 24 of 59 spawn bakes, ~40 % of a 20 s drive's bake
   * CPU ms). Skipped neighbors are never lost: a bbonly one is marked on promotion (_syncChunkLod),
   * and an ABSENT one marks itself when it commits drawn (_commitChunk) — baking it earlier would
   * stamp a tile that is re-baked on arrival anyway (or, if it arrives bbonly, never wanted).
   */
  _markShadowTiles(cx, cz, own) {
    const bake = this._shadowBake
    if (!bake || !bake.enabled) return
    if (own) bake.markFront(cx, cz)
    const keys = []
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue
      const nk = (cx + dx) + ',' + (cz + dz), nb = this._chunks.get(nk)
      if (nb && nb.mode !== 'bbonly') keys.push(nk)
    }
    if (keys.length) bake.markAll(keys)
  }

  /** The deferred litter of a promoted chunk: append its records and place only those. */
  _commitLitter(ck, placements, shearK = null) {
    const chunk = this._chunks.get(ck)
    if (!chunk || chunk.litter) return          // released meanwhile, or already carried
    perfEvent('props.litter')
    const from = chunk.places.length
    const collidables = chunk.cols
    const nCol = collidables.length
    chunk.bakeEnd = this._buildPlaces(placements, chunk.places, collidables, chunk.bakeEnd, shearK)
    chunk.litter = true
    const fc = this._far?.chunks.get(ck)
    if (fc) this._farUnplace(fc)   // its own zone rocks from here on
    this._placeChunk(chunk, chunk.mode, from)
    if (collidables.length !== nCol) {          // zone rocks' large class is collidable
      if (this._collidables.has(ck)) {
        this._indexCollidables(ck, collidables, nCol)   // grew in place from nCol
        this._physicsHook?.syncChunk(ck, collidables)
      } else if (chunk.mode !== 'bbonly') this._registerCollidables(ck, chunk)
    }
    if (chunk.mode !== 'bbonly') this._markShadowTiles(chunk.cx, chunk.cz, true)
  }

  /**
   * PERF-21: a chunk's render mode by Chebyshev ring distance from the camera:
   *   'near'   (d ≤ lodRing)  — every category as full 3D instances.
   *   'far'    (d ≤ fullRing) — billboardable categories as impostors, the rest 3D.
   *   'bbonly' (d > fullRing) — trees, rocks and bushes as impostors, boulders 3D; logs get no render slots
   *            at all (they'd be sub-pixel 3D noise), and the chunk takes no shadow-bake tiles
   *            (beyond the QUAL-18 fade reach anyway, and marking it would overflow the toroidal
   *            atlas at Ultra's billboard radius). This is the ring that carries trees out to the
   *            full drawn-terrain distance (user call 2026-07-17).
   * BUG-133: `cur` (a standing chunk's mode) adds hysteresis — a chunk is promoted at the ring and demoted only
   * LOD_HYSTERESIS chunks past it. Without it a camera stepping 1 m across one chunk line re-swapped 10 chunks every
   * crossing, both ways (owner: billboards "flip flop … at certain angles"), and every swap changes the silhouette.
   */
  _chunkMode(cx, cz, cur = null) {
    if (!this._impMeshes || this._ccx === null) return 'near'
    const d = Math.max(Math.abs(cx - this._ccx), Math.abs(cz - this._ccz)), h = this._lodHyst
    if (d <= this._lodRing || (cur === 'near' && d <= this._lodRing + h)) return 'near'
    return d <= this._fullRing || (cur === 'far' && d <= this._fullRing + h) ? 'far' : 'bbonly'
  }

  /** Allocate render-pool slots for a chunk's retained placements (see _chunkMode for modes). */
  _placeChunk(chunk, mode, from = 0) {
    chunk.mode = mode
    for (let pi = from; pi < chunk.places.length; pi++) {
      const pr = chunk.places[pi]
      // Billboardable categories go to the impostor pool when far; anything else stays 3D —
      // except in the billboard-only outer ring, where non-billboardable categories are skipped
      // (sub-pixel 3D noise at that range) UNLESS they're landmark-scale (BBONLY_3D_CATS).
      if (mode === 'bbonly' && this._impMeshes && !this._impMeshes.has(pr.key)
          && !BBONLY_3D_CATS.has(pr.key.slice(0, pr.key.indexOf('#')))) continue
      // PERF-44: ground litter (pebbles, medium rocks) has shrunk to nothing by ~0.7 × fadeEnd; the far ring
      // starts ≥ one chunk (64 m) out, so with farLitter off it gets no slots (the 3D pools are drawn whole).
      if (mode === 'far' && FADE_CATS.has(pr.key.slice(0, pr.key.indexOf('#'))) && this._params.scatter?.cover?.farLitter === false) continue
      if ((mode === 'bbonly' || (mode === 'far' && !BLOB_KEY.test(pr.key))) && this._impMeshes) {   // rocks + bushes: 3D to the ring's end
        const irec = this._impMeshes.get(pr.key)
        if (irec && irec.free.length > 0) {
          // Trunk axis = the placement matrix's local +Y column, normalized — carries the
          // per-tree parametric lean into the billboard so the LOD swap doesn't snap upright.
          const m = pr.mat
          const al = Math.hypot(m[4], m[5], m[6]) || 1
          const slot = this._impPut(pr.key, irec, pr.x, pr.y, pr.z, irec.size * pr.scale, pr.tint[0], pr.tint[1], pr.tint[2], m[4] / al, m[5] / al, m[6] / al)
          chunk.owned.push({ key: pr.key, slot, imp: true })
          continue
        }
        if (irec && !this._overflowWarned) {
          console.warn('[PropSystem] impostor pool full for', pr.key, '— falling back to 3D'); this._overflowWarned = true
        }
      }
      // FEAT-85 far-ring LOD: cover in the 'far' ring stands its cheap stand-in (grass → grassLo,
      // 3–4 tris for 40–85) — the pool key is swapped here, so a promote/demote re-place moves
      // the clump between the two pools with the placement untouched. Live-toggled by
      // cover.farLod (re-place through the GUI rebuild).
      let key = pr.key
      if (mode === 'far' && this._params.scatter?.cover?.farLod !== false) {
        const hash = key.indexOf('#'), lo = COVER_FAR_CAT[key.slice(0, hash)]
        if (lo) key = lo + key.slice(hash)
      }
      const rec = this._meshes.get(key)
      if (!rec || rec.free.length === 0) {
        if (!this._overflowWarned) {
          console.warn('[PropSystem] instance pool full for', key, '— raise CAPACITY'); this._overflowWarned = true
        }
        continue
      }
      chunk.owned.push({ key, slot: this._put3d(key, rec, pr.mat, pr.tint), imp: false })
    }
  }

  /** Write one 3D instance into a free slot of pool `rec` (the caller checked rec.free.length). @returns the slot */
  _put3d(key, rec, mat, tint) {
    const slot = rec.free.pop()
    rec.used++
    rec.occ[slot] = 1                                  // PERF-10: track occupancy for count compaction
    if (slot >= rec.top) rec.top = slot + 1
    rec.mesh.instanceMatrix.array.set(mat, slot * 16)
    _col.setRGB(tint[0], tint[1], tint[2])
    rec.mesh.setColorAt(slot, _col)
    this._dirty.add(key)
    if (slot < rec.dirtyLo) rec.dirtyLo = slot
    if (slot > rec.dirtyHi) rec.dirtyHi = slot
    return slot
  }

  /** Free one 3D instance slot (a zero-scale matrix: no fragments). */
  _free3d(key, slot) {
    const rec = this._meshes.get(key)
    if (!rec) return
    rec.mesh.setMatrixAt(slot, _HIDDEN)
    rec.free.push(slot)
    rec.used--
    rec.occ[slot] = 0                                  // PERF-10: shrink the draw prefix when the top frees
    while (rec.top > 0 && !rec.occ[rec.top - 1]) rec.top--
    this._dirty.add(key)
    if (slot < rec.dirtyLo) rec.dirtyLo = slot
    if (slot > rec.dirtyHi) rec.dirtyHi = slot
  }

  /** PERF-21: write one billboard into a free slot of pool `irec` (the caller checked irec.free.length). @returns the slot */
  _impPut(key, irec, x, y, z, size, r, g, b, ax, ay, az) {
    const slot = irec.free.pop()
    irec.occ[slot] = 1
    if (slot >= irec.top) irec.top = slot + 1
    const i3 = slot * 3
    irec.aPos.array[i3] = x; irec.aPos.array[i3 + 1] = y; irec.aPos.array[i3 + 2] = z
    irec.aSize.array[slot] = size
    irec.aTint.array[i3] = r; irec.aTint.array[i3 + 1] = g; irec.aTint.array[i3 + 2] = b
    irec.aAxis.array[i3] = ax; irec.aAxis.array[i3 + 1] = ay; irec.aAxis.array[i3 + 2] = az
    if (slot < irec.dirtyLo) irec.dirtyLo = slot
    if (slot > irec.dirtyHi) irec.dirtyHi = slot
    this._impDirty.add(key)
    return slot
  }

  /** PERF-21: free one billboard slot (a degenerate quad: no fragments). */
  _impFree(key, slot) {
    const irec = this._impMeshes.get(key)
    if (!irec) return
    irec.aSize.array[slot] = 0
    irec.free.push(slot)
    irec.occ[slot] = 0
    while (irec.top > 0 && !irec.occ[irec.top - 1]) irec.top--
    this._impDirty.add(key)
    if (slot < irec.dirtyLo) irec.dirtyLo = slot
    if (slot > irec.dirtyHi) irec.dirtyHi = slot
  }

  /** Free a chunk's render-pool slots (both pools). Retains `places` — LOD swaps re-place. */
  _unplaceChunk(chunk) {
    for (const { key, slot, imp } of chunk.owned) {
      if (imp) this._impFree(key, slot)
      else this._free3d(key, slot)
    }
    chunk.owned.length = 0
  }

  /**
   * PERF-21: re-pool chunks whose camera ring distance crossed _lodRing. Chunk-granular — a 64 m
   * chunk's billboardable props swap together, ~1–2 chunk-rows per camera chunk crossing, budgeted
   * so a fast drive never spends more than `budget` re-places in one frame. The swap is a pure
   * slot move from retained records (no scatter, no samplers, no shadow re-bake).
   */
  _syncChunkLod(streamBudget = null) {
    if (!this._impMeshes || this._ccx === null) return
    // PERF-33: up to 6 swaps, but past the first only while the shared streaming budget has time left
    // (6 in one frame measured ~16 ms at cpu×4). The first is always allowed so LOD never stalls.
    let budget = LOD_SWAPS_MAX
    for (const [ck, chunk] of this._chunks) {
      const { cx, cz } = chunk
      const want = this._chunkMode(cx, cz, chunk.mode)
      if (want === chunk.mode) continue
      const promoted = chunk.mode === 'bbonly' && want !== 'bbonly'
      perfEvent('props.lodSwap')   // PERF-26: 3D ⇄ billboard re-place of a whole chunk's instances
      const demoted = want === 'bbonly' && chunk.mode !== 'bbonly'
      this._unplaceChunk(chunk)
      this._placeChunk(chunk, want)
      if (promoted) this._registerCollidables(ck, chunk)     // R-15: collision only where it can be reached
      else if (demoted) this._unregisterCollidables(ck)      // (update() re-adds it if the truck is there)
      // Promotion out of the billboard-only ring: the chunk skipped its shadow bake at commit —
      // bake now that its ground shadows are within the visible/fade range. (Demotion needs no
      // mark: the trees haven't moved, the already-baked tile stays valid.)
      if (promoted) this._markShadowTiles(cx, cz, true)
      // Promoted without its litter (scattered in the bbonly ring): queue the litter-only job,
      // time-sliced like a scatter. Keyed ck#L in _scatterSet so a full scatter can't collide.
      if (promoted && !chunk.litter && !this._scatterSet.has(ck + '#L')) {
        this._scatterQueue.push({ ck, cx, cz, score: 0, litter: true })
        this._scatterSet.add(ck + '#L')
      }
      if (--budget <= 0 || (streamBudget && streamBudget.remaining() <= 0)) break
    }
  }

  releaseChunk(cx, cz) {
    const ck = cx + ',' + cz
    const chunk = this._chunks.get(ck)
    if (!chunk) return
    this._scanKey = ''   // PERF-56 WORLD-06: a hole in the ring — the next update() rescans the square
    if (this._scatterSet.has(ck + '#L')) {      // a pending litter job for a chunk that is going away
      this._scatterSet.delete(ck + '#L')
      const i = this._scatterQueue.findIndex(j => j.ck === ck && j.litter)
      if (i >= 0) this._scatterQueue.splice(i, 1)
      if (this._activeScatter && this._activeScatter.ck === ck && this._activeScatter.litter) this._activeScatter = null
    }
    this._unplaceChunk(chunk)
    const wasBBOnly = chunk.mode === 'bbonly'
    this._chunks.delete(ck)
    const fc = this._far?.chunks.get(ck)
    if (fc) { this._farUnplace(fc); this._farPlace(fc) }   // PERF-59 F: …and hands back to them, the same frame (no gap)
    this._unregisterCollidables(ck)
    // PERF-07: this chunk's props are gone → re-bake still-live neighbors so their tiles drop the
    // departed silhouettes (a neighbor still in-ring re-bakes without them; its own tile is reused
    // by whichever chunk lands on the toroidal slot next). Billboard-only chunks never baked.
    if (!wasBBOnly) this._markShadowTiles(cx, cz, true)
  }

  /**
   * BUG-132: the ground of terrain chunk (cx, cz) changed (terrain setRecarveHook). Release every live
   * chunk with a prop standing on it — its own, and a neighbor whose tree cluster spills over the
   * border (seed 1791962762: an aspen 2.65 m deep in the next chunk's new fill) — and restart a
   * scatter in flight there, which was sampling the old ground. They re-scatter on the new ground.
   */
  releaseGround(cx, cz) {
    const cs = this._chunkSize
    const on = (p) => Math.floor(p.x / cs) === cx && Math.floor(p.z / cs) === cz
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const chunk = this._chunks.get((cx + dx) + ',' + (cz + dz))
      if (chunk && ((!dx && !dz) || chunk.places.some(on))) this.releaseChunk(cx + dx, cz + dz)
    }
    const a = this._activeScatter
    if (a && !a.litter && Math.abs(a.cx - cx) <= 1 && Math.abs(a.cz - cz) <= 1) {
      this._scatterQueue.push({ ck: a.ck, cx: a.cx, cz: a.cz, score: 0 })
      this._activeScatter = null
    }
  }

  /** Live (committed) prop chunks — the size of one whole-ring intrusion pass. */
  liveChunkCount() { return this._chunks.size }
  /** True when chunk (cx, cz) has been scattered and committed. */
  hasChunk(cx, cz) { return this._chunks.has(cx + ',' + cz) }

  /**
   * Drop every chunk a road has moved INTO, so it re-scatters against the network that now exists.
   *
   * Why this is needed at all: the scatter asks `roadClear(x, z, keepOut)`, and the road system can
   * only answer for runs REGISTERED in its current streamed window. Road GEOMETRY is window-
   * invariant, but run MEMBERSHIP is not — a run whose edge falls outside the band is simply not
   * there to be found — so "no road here" and "no road here YET" are the same answer. Props are
   * permanent and the play window is a rolling 320 m band, so a tree placed on honestly-empty
   * ground can have a road appear through it later, and nothing ever re-checked it. Measured
   * 2026-09-05 on story→free-roam→reseed: 21 trees/bushes/rocks inside the 9 m exclusion, worst a
   * bush 1.35 m off the centerline — placed by a scatter whose 990 road queries all ran against a
   * present, covering network. That is why no "regenerate at time T" fix works (all three attempts
   * produced byte-identical violations): at any single instant the registered set is incomplete
   * relative to what it becomes. Re-testing when the ROADS change is the only thing that closes it.
   *
   * TERMINATION (the part to preserve if this is ever edited): small rocks are skipped, because
   * they IGNORE the road exclusion by design ("dense on the shoulder, sparse ON the road surface")
   * — testing them would drop the same chunk on every adopt, forever. Everything else is tested at
   * the BASE exclusion while the scatter rejects at `exclusion + the prop's own bound radius`, so a
   * prop that trips this is always rejected by the re-scatter and the chunk settles clean.
   *
   * BUDGETED, because this runs on every network adopt — i.e. on every band move while driving,
   * which is exactly where PERF-26/28 spent their effort. The naive full sweep measured 14.15 ms
   * for 4016 live placements (≈0.29 ms/chunk), which is a visible stutter on its own and ~4× that
   * on the slow-device proxy. Two bounds, both cheap:
   *   • a chunk-level pre-filter — ONE query at the chunk center out to (half-diagonal + exclusion)
   *     rules out every prop in it at once, since a prop can be at most half a diagonal from center;
   *   • a per-call chunk budget with a round-robin cursor, so a sweep costs a bounded few ms and
   *     the rest of the ring is covered by the next adopts.
   * Budgeting is safe because the guarantee is EVENTUAL: a road that appears under a tree is a
   * cosmetic defect for the couple of adopts it takes the cursor to come round, not a correctness
   * one — nothing downstream reads prop placement.
   *
   * BUG-71 (2026-09-21): budgeting is safe ONLY where the rest of the pass is guaranteed to come.
   * PERF-33 moved that guarantee off the adopt: an adopt now OWES a whole-ring pass and the frame
   * loop pays it a couple of chunks per frame (owePropSweep in main.js), so a parked truck completes
   * it too. Story mode's go-live passes Infinity — one pass behind the loading screen, since its
   * region freeze means no adopt ever fires. The caller decides; this method honors the number.
   *
   * @param {(x, z, keepOut) => boolean} roadClear - true when NO road centerline is within keepOut.
   * @param {number} exclusion - FLORA_PARAMS.scatter.roadExclusion.
   * @param {number} budget - chunks to examine this call; Infinity = the whole live ring.
   * @param {{x, z, r}|null} near - BUG-322: examine only the chunks within r (m, plan) of (x, z) — a seat's
   *   synchronous pass over the ground it is about to read (main.js _clearLanding).
   * @returns {number} chunks dropped (0 on the overwhelmingly common no-change adopt).
   */
  invalidateRoadIntrusions(roadClear, exclusion, budget = 10, near = null) {
    if (!roadClear || !(exclusion > 0) || this._chunks.size === 0) return 0
    const keys = [...this._chunks.keys()]
    const n = keys.length
    // Half the chunk's diagonal: the furthest a placement can sit from its center.
    const CH = this._chunkSize
    const reach = CH * Math.SQRT1_2 + exclusion
    const start = this._roadScanCursor % n
    const take = Math.min(budget, n)
    const doomed = []
    for (let i = 0; i < take; i++) {
      const ck = keys[(start + i) % n]
      const chunk = this._chunks.get(ck)
      if (!chunk) continue
      const { cx, cz } = chunk
      if (near && Math.max(Math.abs(cx * CH + CH / 2 - near.x), Math.abs(cz * CH + CH / 2 - near.z)) > near.r + CH / 2) continue
      // Whole-chunk reject: no road anywhere near it ⇒ no placement in it can be intruded.
      if (roadClear(cx * CH + CH / 2, cz * CH + CH / 2, reach)) continue
      for (const p of chunk.places || []) {
        if (sweepIgnoresKey(p.key)) continue   // litter + cover stand inside the exclusion by design
        if (roadClear(p.x, p.z, exclusion)) continue
        doomed.push([cx, cz, (start + i) % n])
        break                    // one intruded prop condemns the chunk; no need to price the rest
      }
    }
    // Releasing a chunk deletes its key, so every key after it slides down one index. Pull the
    // cursor back by the doomed keys that sat BEFORE it, or the next call starts one chunk late per
    // drop and those chunks are never examined — the owed pass is exactly one ring of visits, so a
    // skipped chunk kept its props on the road for good (measured: free-roam reseed 6 → 3015284719,
    // 152 props left inside the exclusion; every drop skipped its neighbor).
    let next = (start + take) % n
    next -= doomed.filter(d => d[2] < next).length
    this._roadScanCursor = next
    for (const [cx, cz] of doomed) this.releaseChunk(cx, cz)
    return doomed.length
  }

  /**
   * Stream the prop ring around (worldX, worldZ). PERF-14: scatter is QUEUED and time-sliced —
   * missing chunks enqueue nearest-first and their generators are stepped under a per-frame ms
   * budget, so entering a chunk row never blocks the frame. Pass the VEHICLE position via
   * (hardX, hardZ) to force-complete the 3×3 chunks around it synchronously (prop collision must
   * exist under the truck; freecam passes nothing and just streams visually).
   */
  update(worldX, worldZ, ringChunks, hardX = null, hardZ = null, bbRingChunks = null, motion = null, budget = null) {
    const cs = this._chunkSize
    const ccx = Math.floor(worldX / cs), ccz = Math.floor(worldZ / cs)
    this._ccx = ccx; this._ccz = ccz               // PERF-21: LOD ring center
    this._impostors?.updateHeads()                  // BUG-133: the head spots' pose + output for the billboard shader
    this._fullRing = ringChunks                    // beyond this (to bbRing) = billboard-only trees
    // The billboard-only outer ring streams ONLY when impostors are active — headless (gates) and
    // pre-wire boots keep the classic full-prop ring exactly as before.
    const outer = (this._impMeshes && bbRingChunks != null) ? Math.max(ringChunks, bbRingChunks) : ringChunks
    // QUAL-34: the wanted ring is a Chebyshev square — test integers, not a per-frame Set of key strings.
    const inRing = (cx, cz) => Math.abs(cx - ccx) <= outer && Math.abs(cz - ccz) <= outer
    // PERF-56 WORLD-06: the square only needs a rescan when the centre chunk or the ring changes, or a release opened a hole.
    const scanKey = ccx + ',' + ccz + ',' + outer
    if (scanKey !== this._scanKey) {
      this._scanKey = scanKey
      for (let dz = -outer; dz <= outer; dz++)
        for (let dx = -outer; dx <= outer; dx++) {
          const cx = ccx + dx, cz = ccz + dz
          const ck = cx + ',' + cz
          if (!this._chunks.has(ck) && !this._scatterSet.has(ck)) {
            this._scatterQueue.push({ ck, cx, cz, score: 0 })
            this._scatterSet.add(ck)
          }
        }
    }
    // PERF-33: re-score EVERY frame against the current center + travel direction. The score used to
    // be frozen at enqueue time and re-sorted only when something new arrived, so after moving, the
    // queue served chunks by where the player USED to be. ≤ a few dozen entries — trivial.
    // PERF-34: a litter-only job (cover + zone rocks of a chunk that already has its base props)
    // yields to every BASE scatter within LITTER_DEFER chunks of it — otherwise the truck's own
    // chunk's litter, at score ≈ 0, starved the base scatter of the chunks ahead and the hard
    // path fired on every crossing at 200 mph.
    for (const q of this._scatterQueue) q.score = streamScore(q.cx - ccx, q.cz - ccz, motion) + (q.litter ? LITTER_DEFER : 0)
    if (this._scatterQueue.length > 1) this._scatterQueue.sort((a, b) => a.score - b.score)
    // Drop queued/active work that scrolled out of the ring.
    for (let i = this._scatterQueue.length - 1; i >= 0; i--) {
      const q = this._scatterQueue[i]
      if (!inRing(q.cx, q.cz)) {
        this._scatterSet.delete(scatterKey(q.ck, q.litter))
        this._scatterQueue.splice(i, 1)
      }
    }
    if (this._activeScatter && !inRing(this._activeScatter.cx, this._activeScatter.cz)) {
      const a = this._activeScatter
      this._scatterSet.delete(scatterKey(a.ck, a.litter))
      this._activeScatter = null
    }
    // PERF-33: pre-empt a far chunk mid-scatter when a clearly more urgent one is waiting (the ground
    // around the player, or a whole chunk-step nearer). It goes back in the queue and restarts later;
    // a 20–40 ms scatter restarting is cheaper than an empty patch next to the truck.
    if (this._activeScatter && this._scatterQueue.length) {
      const a = this._activeScatter
      const aScore = streamScore(a.cx - ccx, a.cz - ccz, motion)
      if (this._scatterQueue[0].score < aScore - PREEMPT_MARGIN) {
        // `litter` MUST ride along: a litter-only job re-queued without it came back as a FULL
        // scatter of a chunk that was already live, and _commitChunk then replaced the chunk record
        // without releasing its instance slots (ghost props, pools filling up).
        this._scatterQueue.push({ ck: a.ck, cx: a.cx, cz: a.cz, score: aScore, litter: a.litter })
        this._activeScatter = null
      }
    }
    // Map iteration survives deleting the visited entry (releaseChunk deletes only that one, adds none).
    for (const chunk of this._chunks.values()) if (!inRing(chunk.cx, chunk.cz)) this.releaseChunk(chunk.cx, chunk.cz)
    this._syncFarForest(worldX, worldZ, ccx, ccz, Math.min(outer, ringChunks + 1))   // PERF-59 F, from the billboard-only ring out (its zone rocks)

    // Hard radius: the truck's 3×3 must be collision-complete THIS frame (rare synchronous
    // scatter — only when driving outruns the drip feed).
    if (hardX != null) {
      const hcx = Math.floor(hardX / cs), hcz = Math.floor(hardZ / cs)
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const cx = hcx + dx, cz = hcz + dz
        if (inRing(cx, cz)) this.ensureChunk(cx, cz)
      }
    }

    // Budgeted scatter: step the active generator (then the queue) until the deadline. Burst
    // until the first full drain (initial fill — PERF-13 spirit: pre-drivable hitches are free).
    // PERF-33: capped by the shared streaming budget when wired — props spend after terrain and road.
    const budgetMs = this._scatterFillDone ? 3 : 50
    const deadline = budget ? budget.deadline(budgetMs) : performance.now() + budgetMs
    while (performance.now() < deadline) {
      if (!this._activeScatter) {
        const i = this._scatterQueue.findIndex((q) => this._groundReady(q.cx, q.cz))   // BUG-132
        if (i < 0) break
        const next = this._scatterQueue.splice(i, 1)[0]
        // Litter deferral: a chunk that will only billboard (bbonly ring) scatters WITHOUT the
        // litter passes (cover + zone rocks — the expensive half, and nothing of it is drawn
        // there). When it is later promoted, _syncChunkLod queues a litter-only job for it.
        const litterOnly = !!next.litter
        const withLitter = litterOnly || this._chunkMode(next.cx, next.cz) !== 'bbonly'
        const gen = litterOnly
          ? scatterLitterGen(next.cx, next.cz, this._seed, this._samplers, this._params)
          : scatterChunkGen(next.cx, next.cz, this._seed, this._samplers, this._params, { litter: withLitter })
        const job = { ...next, withLitter, shearK: null }
        job.gen = this._scatterWithShear(gen, job)
        this._activeScatter = job
      }
      const job = this._activeScatter
      let r = null
      while (performance.now() < deadline) { r = job.gen.next(); if (r.done) break }
      if (r && r.done) this._finishScatter(job, r.value)
    }
    if (!this._scatterFillDone && !this._activeScatter && this._scatterQueue.length === 0) this._scatterFillDone = true

    this._syncChunkLod(budget)                      // PERF-21: pool swaps after streaming settles
    // R-15: the vehicle's 3×3 ALWAYS collides, whatever LOD label the budgeted swap above has reached —
    // a lagging promotion (6 swaps/frame, 1 when the stream budget is spent) or a freecam parked far
    // from the truck must never leave it in a billboard-only chunk without colliders.
    if (hardX != null) {
      const hcx = Math.floor(hardX / cs), hcz = Math.floor(hardZ / cs)
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const ck = (hcx + dx) + ',' + (hcz + dz), chunk = this._chunks.get(ck)
        if (chunk) this._registerCollidables(ck, chunk)
      }
    }
    this._flush()
    this._coverUniforms.uTime.value = performance.now() * 0.001   // FEAT-85: wind clock
  }

  /**
   * PERF-33: the stream center JUMPED (teleport, spawn, free-cam placement). update() already drops
   * queued and active work that left the ring and re-scores the rest near-then-ahead every frame, so
   * the stale backlog clears itself; what a jump adds is the fill burst, so the ground around the
   * arrival point fills at load speed instead of the 3 ms play drip.
   */
  onStreamJump() {
    this._scatterFillDone = false
  }

  /** PERF-33: true while the scatter is in its fill burst (the frame loop lifts the shared budget). */
  isFilling() { return !this._scatterFillDone }

  /** The active scatter job's generator finished with `placements`: retire the job and commit it. */
  _finishScatter(job, placements) {
    this._activeScatter = null
    this._scatterSet.delete(scatterKey(job.ck, job.litter))
    if (job.litter) this._commitLitter(job.ck, placements, job.shearK)
    else this._commitChunk(job.ck, placements, job.withLitter, job.shearK)
  }

  /** Drain all queued/in-flight scatter synchronously. Test-only (gates); teleports use onStreamJump. */
  drainScatter() {
    if (this._activeScatter) {
      const job = this._activeScatter
      let r; do { r = job.gen.next() } while (!r.done)
      this._finishScatter(job, r.value)
    }
    while (this._scatterQueue.length) {
      const { ck, cx, cz, litter } = this._scatterQueue.shift()
      this._scatterSet.delete(scatterKey(ck, litter))
      if (litter) {
        const g = scatterLitterGen(cx, cz, this._seed, this._samplers, this._params)
        let r; do { r = g.next() } while (!r.done)
        this._commitLitter(ck, r.value)
      } else this._commitChunk(ck, scatterChunk(cx, cz, this._seed, this._samplers, this._params))
    }
    this._flush()
  }

  _flush() {
    for (const key of this._dirty) {
      const rec = this._meshes.get(key)
      if (!rec) continue
      // PERF-21: upload only the touched slot span. Without ranges, three re-uploads the WHOLE
      // capacity buffer per dirty mesh (aspen/pine: 4000×64 B = 256 KB) on every chunk stream.
      // The min/max span may cover untouched slots between two dirty chunks — still far smaller,
      // and their array contents are valid, so over-uploading is harmless. First-ever upload
      // (buffer creation) always sends the full array regardless of ranges. NEVER clear ranges
      // here: the renderer merges + clears them on upload, and two flushes can land between
      // renders (drainScatter + update in one frame) — clearing would drop the first span.
      if (rec.dirtyHi >= 0) {
        const lo = rec.dirtyLo, n = rec.dirtyHi - rec.dirtyLo + 1
        rec.mesh.instanceMatrix.addUpdateRange(lo * 16, n * 16)
        if (rec.mesh.instanceColor) rec.mesh.instanceColor.addUpdateRange(lo * 3, n * 3)
        rec.dirtyLo = Infinity; rec.dirtyHi = -1
      }
      rec.mesh.instanceMatrix.needsUpdate = true
      if (rec.mesh.instanceColor) rec.mesh.instanceColor.needsUpdate = true
      rec.mesh.count = rec.top   // PERF-10: draw the occupied prefix only (read at draw time, no flag needed)
    }
    this._dirty.clear()
    // PERF-21: impostor pools — same dirty-span partial upload, prefix-count draw.
    for (const key of this._impDirty) {
      const irec = this._impMeshes && this._impMeshes.get(key)
      if (!irec) continue
      if (irec.dirtyHi >= 0) {
        const lo = irec.dirtyLo, n = irec.dirtyHi - irec.dirtyLo + 1
        irec.aPos.addUpdateRange(lo * 3, n * 3)
        irec.aSize.addUpdateRange(lo, n)
        irec.aTint.addUpdateRange(lo * 3, n * 3)
        irec.aAxis.addUpdateRange(lo * 3, n * 3)
        irec.dirtyLo = Infinity; irec.dirtyHi = -1
      }
      irec.aPos.needsUpdate = true
      irec.aSize.needsUpdate = true
      irec.aTint.needsUpdate = true
      irec.aAxis.needsUpdate = true
      irec.mesh.geometry.instanceCount = irec.top
    }
    this._impDirty.clear()
  }

  // ── FEAT-06b collision queries ──────────────────────────────────────────────────────────
  /**
   * S-45: register a chunk's collidables (from index `from` — a litter commit grows the chunk's list
   * in place) and keep the grid current without a rebuild. A full rebuild fills each cell in
   * _collidables order (chunk insertion order, then list order), so every item carries that rank as
   * `seq` and _gridAdd inserts by it: a new chunk lands last (a push), a grown chunk's items slot in
   * after its own older ones. The cell arrays are then exactly what a rebuild would produce.
   */
  _indexCollidables(ck, list, from = 0) {
    let base
    if (from === 0) {
      const old = this._collidables.get(ck)          // never expected: re-commit of a live chunk
      if (old) { this._collidables.delete(ck); if (!this._gridDirty) this._gridRemove(old) }
      this._collidables.set(ck, list)                // a new key is LAST in Map order, so it ranks last
      base = ++this._colRank * SEQ_STRIDE
    } else base = list[0].seq                        // list[0].seq = this chunk's rank × SEQ_STRIDE
    for (let i = from; i < list.length; i++) list[i].seq = base + i
    if (!this._gridDirty) this._gridAdd(list, from)
  }

  /** Index a chunk's retained collidables and build their engine colliders (no-op: none, or already in). */
  _registerCollidables(ck, chunk) {
    if (!chunk.cols.length || this._collidables.has(ck)) return
    this._indexCollidables(ck, chunk.cols)
    this._physicsHook?.syncChunk(ck, chunk.cols)   // FEAT-48: rigid engine colliders for the chassis/debris
  }

  /** Drop a chunk's collidables from the index, the grid and the engine (release / bbonly demotion). */
  _unregisterCollidables(ck) {
    const cols = this._collidables.get(ck)
    if (!cols) return
    this._collidables.delete(ck)
    if (!this._gridDirty) this._gridRemove(cols)
    this._physicsHook?.disposeChunk(ck)
  }

  /** Grid cell span of one collidable → this._span [gx0, gx1, gz0, gz1]. */
  _cellSpan(c) {
    const cs = this._gridCell
    // generous footprint (covers live scale-factor changes); logs use their half-length
    // bound (boundR) — the tube radius alone would miss grid cells the trunk crosses.
    const R = (c.boundR ?? c.radius) * c.scale * 2
    const sp = this._span || (this._span = [0, 0, 0, 0])
    sp[0] = Math.floor((c.x - R) / cs); sp[1] = Math.floor((c.x + R) / cs)
    sp[2] = Math.floor((c.z - R) / cs); sp[3] = Math.floor((c.z + R) / cs)
    return sp
  }

  _gridAdd(list, from = 0) {
    for (let li = from; li < list.length; li++) {
      const c = list[li]
      const [gx0, gx1, gz0, gz1] = this._cellSpan(c)
      for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
        const k = cellKey(gx, gz)
        let arr = this._grid.get(k); if (!arr) { arr = []; this._grid.set(k, arr) }
        let i = arr.length
        while (i > 0 && arr[i - 1].seq > c.seq) i--   // in rank order; a rebuild or new chunk always pushes
        if (i === arr.length) arr.push(c); else arr.splice(i, 0, c)
      }
    }
  }

  /** Filter a released chunk's items out of the cells they touch; the survivors keep rebuild order. */
  _gridRemove(list) {
    const gone = new Set(list), cells = new Set()
    for (const c of list) {
      const [gx0, gx1, gz0, gz1] = this._cellSpan(c)
      for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) cells.add(cellKey(gx, gz))
    }
    for (const k of cells) {
      const arr = this._grid.get(k)
      if (!arr) continue
      const kept = arr.filter((c) => !gone.has(c))
      if (kept.length) this._grid.set(k, kept); else this._grid.delete(k)
    }
  }

  _ensureGrid() {
    if (!this._gridDirty) return
    this._grid.clear()
    for (const list of this._collidables.values()) this._gridAdd(list)
    this._gridDirty = false
  }

  /** Unique collidables in the cells overlapping (x ± r, z ± r), in cell order. A reused scratch array. */
  _cellsAround(x, z, r) {
    const cs = this._gridCell
    const gx0 = Math.floor((x - r) / cs), gx1 = Math.floor((x + r) / cs)
    const gz0 = Math.floor((z - r) / cs), gz1 = Math.floor((z + r) / cs)
    const seen = this._scratchSeen || (this._scratchSeen = new Set())
    const near = this._scratchNear || (this._scratchNear = [])
    seen.clear(); near.length = 0
    for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
      const arr = this._grid.get(cellKey(gx, gz))
      if (!arr) continue
      for (const c of arr) { if (seen.has(c)) continue; seen.add(c); near.push(c) }
    }
    return near
  }

  /** BUG-286: the hard collidables (trunks, logs, rocks) streamed in within about `r` of (x, z): what a put-down lands
   *  clear of (main.js _landingBlockers). A shared scratch array — read it before the next query. */
  collidablesNear(x, z, r) {
    this._ensureGrid()
    return this._cellsAround(x, z, r)
  }

  /**
   * Hard-contact query: sphere (cx,cy,cz,r) vs nearby trees (capsule) + rocks/boulders (sphere).
   * Returns [{ normal:THREE.Vector3, depth, contactPoint:THREE.Vector3 }] — the SAME shape main.js
   * queryContacts emits (normal out of solid, depth > 0, contactPoint on the solid surface), so the
   * splice is just `hits.push(...propSystem.queryProps(cx,cy,cz,r))`. The surface point is the query
   * center walked back along -normal by (r - depth) (the sphere penetrates the solid by `depth`).
   * Pass `out` (main.js: the wheel's hits array) to append in place — no per-query array (S-49).
   */
  queryProps(cx, cy, cz, r, out = []) {
    this._ensureGrid()
    const C = this._params.collision
    for (const c of this._cellsAround(cx, cz, r)) {
      let hit = null
      if (c.kind === 'capsule' || c.kind === 'logCapsule') {
        // General capsule between the baked (tilt-inclusive) world endpoints — the vertical
        // fast path missed leaning trunks (endpoints baked in _commitChunk). FEAT-15: a fallen
        // log is the same capsule with the same live trunkRadiusScale (bark + slop), so one
        // slider tunes both.
        const capR = c.radius * c.scale * C.trunkRadiusScale
        hit = sphereVsCapsule(cx, cy, cz, r, c.ax, c.ay, c.az, c.bx, c.by, c.bz, capR)
      } else if (c.kind === 'mesh') {
        // BUG-22c / BUG-54: rock or boulder — broad-phase reject against the bounding sphere, then exact triangle test.
        const cullR = r + c.radius * c.scale
        const dx = cx - c.x, dy = cy - c.y, dz = cz - c.z
        if (dx * dx + dy * dy + dz * dz < cullR * cullR) {
          hit = sphereVsMeshInstance(cx, cy, cz, r, c.tris, c.x, c.y, c.z, c.rotY, c.scale)
        }
      }
      if (hit) {
        const t = r - hit.depth   // distance from query center to the solid surface along -normal
        out.push({
          normal: new THREE.Vector3(hit.nx, hit.ny, hit.nz),
          depth: hit.depth,
          contactPoint: new THREE.Vector3(cx - hit.nx * t, cy - hit.ny * t, cz - hit.nz * t),
        })
      }
    }
    return out
  }

  /**
   * Accumulate bush soft-drag for a point moving at (vx,vy,vz) into `out` {x,y,z} (returns it).
   * Never a hard contact — capped low (FLORA collision.bush). Call once/frame for the chassis.
   */
  bushDragForce(cx, cy, cz, vx, vy, vz, out = { x: 0, y: 0, z: 0 }) {
    this._ensureGrid()
    out.x = 0; out.y = 0; out.z = 0   // reset so callers can pass a reused scratch object
    const B = this._params.collision.bush
    for (const c of this._cellsAround(cx, cz, 0)) {
      if (c.kind !== 'bush') continue
      const br = c.radius * c.scale
      const f = bushDrag(cx, cy, cz, vx, vy, vz, c.x, c.y, c.z, br, br, B.k, B.fMax)
      if (f) { out.x += f.x; out.y += f.y; out.z += f.z }
    }
    return out
  }

  /** Total collidable props currently indexed (diagnostics / tests). */
  collidableCount() {
    let n = 0
    for (const list of this._collidables.values()) n += list.length
    return n
  }

  /** Total live instances (diagnostics / tests). */
  liveCount() {
    let n = 0
    for (const rec of this._meshes.values()) n += rec.used
    return n
  }

  dispose() {
    for (const rec of this._meshes.values()) {
      this._scene.remove(rec.mesh)
      rec.mesh.geometry.dispose()
      rec.mesh.dispose()
    }
    if (this._bakeMeshes) {
      for (const dst of this._bakeMeshes.values()) { dst.mesh.geometry.dispose(); dst.mesh.dispose() }
      this._bakeMeshes = null
      this._bakeScene = null
    }
    if (this._impMeshes) {
      for (const irec of this._impMeshes.values()) { this._scene.remove(irec.mesh); irec.mesh.geometry.dispose() }
      this._impMeshes = null
    }
    if (this._impostors) { this._impostors.dispose(); this._impostors = null }
    this._material.dispose()
    this._treeMaterial.dispose()
    this._blobMaterial.dispose()
    this._coverMaterial.dispose()   // FEAT-85
    this._coverDepthMaterial.dispose()
    this._groundMaterial.dispose()
    this._meshes.clear()
    this._chunks.clear()
    this._collidables.clear()
    this._physicsHook?.clear()   // FEAT-48: drop the engine prop colliders with the system
    this._grid.clear()
  }

  /**
   * FEAT-48: attach the engine prop-collider mirror (PropPhysics). Chunk commit/evict/dispose
   * keep it in sync; late registration re-syncs standing chunks. resyncAll() on the mirror is
   * the hook for the live collision-scale sliders (radii bake at sync time).
   */
  setPhysicsHook(hook) {
    this._physicsHook = hook ?? null
    if (hook) for (const [ck, list] of this._collidables) hook.syncChunk(ck, list)
  }
}
