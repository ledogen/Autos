/**
 * src/terrain.js — TerrainSystem for AUTOS
 *
 * Responsibilities:
 *  - Chunk ring management (64 m tiles; visible ring 1–4 + warm margin, set by the quality presets
 *    through setRingRadius — RING_RADIUS=2 is only the constructor default)
 *  - Heightmap generation on a small pool of module Workers (src/terrain-worker.js)
 *  - Frame-spread geometry build (PERF-02: ms-budgeted, nearest-first; MAX_BUILDS_PER_FRAME hard cap)
 *  - analyticHeight/analyticNormal: main-thread direct analytic sampling (no chunk lookup)
 *    — used by queryContacts for physics contacts (no chunk-seam gap)
 *  - reinitWorker(worldSeed, params): sends init message to Worker, rebuilds noise closures
 *  - rebuildAllChunksFromWorker(): Path B — disposes all chunks and re-requests from Worker
 *  - rebuildAllChunks(): Path A — recolors the built chunks in place (Terrain Look sliders)
 *
 * Physics contract: analyticHeight never returns 0 for unloaded chunks.
 * Rendering contract: chunk meshes use shared MeshPhongMaterial — do NOT dispose per-chunk.
 *
 * Anti-patterns: do NOT use Raycaster for height queries (O(N²)); do NOT call
 *                computeVertexNormals from physics (rendering only).
 *
 * Threat mitigations:
 *   T-06-01: BUILD_MS_BUDGET (+ MAX_BUILDS_PER_FRAME cap) bounds main-thread geometry build cost per frame
 *   T-06-03: an evicted chunk's geometry is released to the pool (_releaseChunkGeometry) before chunkMap.delete
 *   T-07-03-SYNC: retired — the Worker imports src/terrain-height.js, the same module this file
 *                 reads, so there is no copy to keep in sync.
 */

import * as THREE from 'three'
// Plan 09-11: potholeNoise, signedCurvature, roadQuality removed from terrain.js —
// pothole/curvature are not needed on the terrain mesh carve path.
// QUAL-07: crownProfile no longer imported — the crown/camber fold moved into the one shared
// RoadSystem._carveCrossSection; the mesh resolves (signedLat, arcS) per vertex and calls it.
import { addWorldVaryings } from './terrain-detail.js'  // FEAT-05: procedural fbm mottle + bump
import { height, makeTerrainNoise, CHUNK_SIZE, GRID_SAMPLES, HEIGHT_PARAM_KEYS } from './terrain-height.js'   // THE height function — the Worker imports the same module
import { makeSurfaceTextures, makeDetailNoiseTexture, _hexLin } from './terrain-texture.js'  // FEAT-84: grass/dirt/rock detail maps (procedural, no assets)
let _detailNoiseTex = null   // PERF-41: one bake per page, shared by every terrain rebuild (seed changes)
import { perfAdd, perfEvent } from './perf.js'  // ?hitch / ?prof timing buckets (no-op otherwise)
import { streamScore } from './stream-priority.js'   // PERF-33: near-then-ahead queue ordering
import { smooth01 as _smooth01 } from './seed.js'
import { SURFACES } from '../data/road-surface.js'   // FEAT-423: the far roads' gravel and dirt
import { gateSunInBore } from './shadow-fade.js'   // BUG-259: no sun deep in a bore (the bore floor)
import { vegBlendOf, farLook, farSpacing } from './terrain-far.js'   // PERF-59: the far ring's builder runs in the Worker; terrain.js swaps its mesh in

// FEAT-05/FEAT-85: vegBlendOf (the vegetation share of a ground sample) lives in terrain-far.js, which the
// terrain Worker imports for the far ring's colours; re-exported here for its other readers.
export { vegBlendOf }

/**
 * FEAT-418 (owner 2026-12-17, direction D): the ground-look options behind one debug switch (Terrain Look →
 * Ground look; `?groundLook=N`). 0 is the shipped look. bands = flat colour bands in place of the fine mottle;
 * near = relief + albedo maps fade out close to the camera (the close-up pixelation); sharp = the dirt + rock maps
 * baked at 512 px instead of 256 (the same fix at the source); the rock map is ALWAYS 512 (owner 12-20, card feat418-views-look: "sharp rock
 * for sure"; was the 'Sharp rock' option); gravel = extra small-rock (non-collidable) scatter
 * candidates per chunk (data/flora.js scatter.zoneRocks.gravel) — the "trade the bump for props" option.
 */
export const GROUND_LOOKS = [
    { name: 'Current' },
    { name: 'Bands', bands: true },
    { name: 'Fade near', near: true },
    { name: 'Sharp maps', sharp: true },
    { name: 'Fade near + gravel', near: true, gravel: 2400 },
    // Owner 12-20: "I think I like it, we might need to tweak the coarseness of the banding": the bands' noise tap scale
    // (× uNoiseScale; smaller = bigger bands). Look 1 is 0.35.
    { name: 'Bands finer', bands: 0.7 },
    { name: 'Bands coarser', bands: 0.18 },
]

// ── Module constants ───────────────────────────────────────────────────────

export { CHUNK_SIZE, GRID_SAMPLES }   // defined in terrain-height.js (the Worker reads the same pair)
const        RING_RADIUS          = 2   // chunks in each direction → 5×5 = 25 total (DEFAULT; runtime-tunable via setRingRadius)
const        RING_KEEP_MARGIN     = 1   // PERF-02: keep (don't dispose) chunks within ring+this — hysteresis kills boundary dispose↔rebuild thrash
const        GEOM_POOL_MAX        = 32  // PERF-05: recycled chunk-geometry pool cap. Steady driving keeps it near-empty (build≈evict); it fills only transiently on a full-ring regen, where the cap bounds retained memory. Recycling kills the per-chunk PlaneGeometry alloc + the non-deterministic GC pause (~16% of dropped-frame time on slow GPUs).
const        MAX_BUILDS_PER_FRAME = 1   // PERF-05: one chunk build/recarve per frame. On slow GPUs a single chunk's carve already blows BUILD_MS_BUDGET, so building 2+ in a frame only deepens the hitch; capping at 1 bounds the worst frame and evens the physics-substep catch-up. Fast machines still fill the ring at 60 chunks/s. (BUILD_MS_BUDGET remains the adaptive limiter.)
const        BUILD_MS_BUDGET      = 3.0 // PERF-02: per-frame ms budget for geometry build + re-carve — adapts to machine speed (vs a fixed count)
const        BANK_DIRT            = 3   // how strongly nearby cut/fill banks push grass to dirt (× their mean extra slope, _bankSlopeGrid)
const        CARVE_ROWS_PER_SLICE = 2   // PERF-26: carve-table rows per resumable slice (PERF-50: 4 → 2; 65 rows → 33 slices, warm p99 ≈ 1 ms on the M-series dev Mac, worst ~1.6 — 4 rows reached the 3 ms budget on road-dense chunks, so 6–9 ms on a 2–3× slower laptop). Smaller = smoother but more generator overhead; this is the granularity that lets BUILD_MS_BUDGET actually bind.
const        MAX_IN_FLIGHT_PER_WORKER = 3 // PERF-33: posted-but-unanswered generate requests per Worker (a Worker answers one in a few ms; 3 keeps it fed across a frame without a deep unrecallable backlog)
const        MAX_REQUESTS_PER_FRAME = 8 // PERF-02: cap worker `generate` dispatches per frame — bounds the postMessage flood at large rings (raised for the deeper warm rings at Far/Ultra)
// FEAT-40 tunnel-mouth skin cut (the shader's capsule; tunnelCutAt() is its JS mirror — both read these).
const        TUNNEL_CUT_LEN       = 16  // m the cut runs into the bore from each mouth (capsule length)
const        TUNNEL_CUT_CAP       = 1.2 // m outside the mouth where the flat outer end sits (inside the tube's 1.5 m proud lip)
const        TUNNEL_CUT_FLOOR     = 1.2 // m below the axis (the deck center) the cut stops — BUG-93: 1.2 m under grade
// BUG-81 item 5: the hole follows the TUBE and is the tube's own size past the collar. A straight,
// level capsule 0.45 m wider than the lining and centered 0.4 m above the deck left skin open outside
// the tube — 0.45 m all round, 0.85 m at the crown, more on the outside of a bend or up a grade — and
// the map showed sky through it (owner's screenshot 2026-11-01). The wide radius stays only inside the
// collar's buried depth, where the ring's outer band hides the ragged cut.
const        TUNNEL_COLLAR_IN     = 0.8  // m — the portal ring's buried depth (road-mesh.js buildPortalRing D0)
const        TUNNEL_HOLE_R        = 0.05 // m past the lining (= the ring's reveal, RIN) beyond the collar

// BUG-132: two carve tables (null = no road reaches the chunk) carve the same ground.
const _sameCarve = (a, b) => a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]))

// ── TerrainSystem class ────────────────────────────────────────────────────

const _NO_STALE = new Map()   // PERF-56 WORLD-07: shared empty lookup for the re-carve pass when nothing is stale (never written)

export class TerrainSystem {
    /**
     * Create and start the TerrainSystem.
     *
     * @param {THREE.Scene} scene     - The Three.js scene to add chunk meshes to.
     * @param {object}      params    - Vehicle params object (reads the height() fields — HEIGHT_PARAM_KEYS in terrain-height.js).
     * @param {number}      worldSeed - Unsigned 32-bit seed integer (from parseWorldSeed).
     *                                  Drives all three noise layers deterministically.
     */
    constructor(scene, params, worldSeed) {
        this._scene   = scene
        this._params  = params
        this._worldSeed = worldSeed ?? 0

        // Draw-distance (Phase 3): visible ring radius in chunks (runtime-tunable via setRingRadius).
        // _warmMargin extends the GENERATED ring one chunk beyond the visible edge so terrain is built
        // before it enters view — nearest-first ordering (PERF-02) still fills visible chunks first.
        this._ringRadius = RING_RADIUS
        this._warmMargin = 1

        // Private state
        this._initialFillDone = false     // PERF-13: false → burst budgets until the first full ring lands
        this._chunkMap      = new Map()   // key → { mesh, heights, carveData? }
        this._pendingWorker = new Set()   // keys requested but not yet received
        this._pendingQueue  = []          // received {key,cx,cz,heights} awaiting geometry build (drained near-then-ahead, PERF-33)
        this._activeBuild   = null        // PERF-26: the chunk whose carve table is mid-build, carried across frames
        this._activeRecarve = null        // PERF-33: the LIVE chunk whose re-carve is mid-build, carried across frames
        this._epoch         = 0           // PERF-33: bumped on a full regen — replies to older requests (old seed) are dropped
        this._inFlight      = 0           // PERF-33: generate requests posted and not yet answered (any epoch — a stale one still occupies its Worker)
        this._motion        = null        // PERF-33: StreamMotion of the stream centre (near-then-ahead ordering)
        this._geomPool      = []          // PERF-05: recycled chunk BufferGeometry (65×65 XZ plane; only Y/normal/color change per chunk) — avoids per-chunk PlaneGeometry alloc + GC
        this._physicsHook   = null        // FEAT-48: TerrainPhysics (engine heightfield colliders) — syncChunk/disposeChunk/clear
        this._onRecarve     = null        // BUG-132: (cx, cz) ⇒ a re-carve changed this chunk's ground (setRecarveHook)
        this._ringScan      = { cx: 0, cz: 0, r: -1, epoch: -1, done: false }   // S-38: last request scan (skip while unchanged + complete)

        // Main-thread analytic noise closures (seeded same way as Worker — deterministic agreement)
        this._noiseCoarse   = null
        this._noiseFine     = null
        this._noiseRegional = null

        // Phase 9: Road carve reference — set via setRoadSystem() after both systems are constructed.
        // Kept null until set; all carve paths guard with this._roadSystem?.queryNearest check.
        this._roadSystem    = null

        // FEAT-18: stream channel carve hook — set via setWaterCarve() (main.js injects a pure
        // sampler over WaterSystem; terrain never imports water.js). null = no stream carve
        // (headless gates / pre-wiring) → every height path byte-unchanged.
        this._waterCarve    = null

        // Shared terrain material — one instance, reused across all chunks.
        // vertexColors:true enables the 5-zone feathered material system (D-09/D-10/D-11,
        // Plan 09-05). Per-vertex colors written in _flushPendingQueue.
        // Do NOT dispose this per-chunk (matches wheelMat shared pattern).
        // QUAL-32: matte ground. Phong's default specular (0x111111, shininess 30) under a sun at
        // intensity 3–5 painted a broad sheen across dirt at low sun once the relief normals gave
        // the lobe something to catch. Soil and rock have no sheen in this style.
        this._material = new THREE.MeshPhongMaterial({
            vertexColors: true,
            specular: new THREE.Color(params.terrainSpecular ?? 0x000000),
            shininess: params.terrainShininess ?? 4,
        })
        // FEAT-84: one shared set of grass/dirt/rock detail maps, baked once from a fixed seed
        // (world-independent — a texture is a look, not a place). ~40 ms, pure typed arrays.
        this._surfTex = this._bakeSurfaceTextures()

        // FEAT-05: per-pixel procedural detail on top of the per-vertex biome color — fbm
        // albedo mottle + a normal bump that ramps in with rockiness (steep OR above-treeline),
        // so granite reads bumpy and meadow reads smooth. Uniforms are live-tunable from the
        // debug panel; uDetailScale=0 is the PERF-05 kill-switch. Single shared material →
        // shader compiles once (not per chunk).
        this._terrainUniforms = {
            uDetailScale: { value: params.terrainDetailScale    ?? 1.0  },
            uNoiseScale:  { value: params.terrainNoiseScale      ?? 0.3 },
            uNoiseTex:    { value: _detailNoiseTex ??= makeDetailNoiseTexture() },   // PERF-41: the fbm + its bump differences, baked once per page
            uMottle:      { value: params.terrainMottleStrength  ?? 0.6 },
            uBump:        { value: params.terrainBumpStrength    ?? 0.7  },
            uCliffLo:     { value: params.roadCliffSlopeLo       ?? 0.3  },
            uCliffHi:     { value: params.roadCliffSlopeHi       ?? 0.6  },
            uTreeLo:      { value: params.terrainTreelineLo      ?? 60   },
            uTreeHi:      { value: params.terrainTreelineHi },
            // PERF-07: baked prop-shadow atlas (toroidal clipmap; prop-shadow-bake.js). setShadowAtlas
            // wires the live texture + strength; uShadowStrength 0 (default / headless) skips the sample.
            uShadowAtlas:    { value: null },
            uShadowAtlasN:   { value: 16.0 },   // ATLAS_N — tiles per side
            uShadowTilePx:   { value: 128.0 },  // TILE_PX — texels per tile (for the in-tile blur)
            uShadowStrength: { value: 0.0 },
            // Compensation for applying the baked shadow to the FAR cascade ONLY (see the
            // lights_fragment_begin patch): that light carries only SHADOW_FAR_SPLIT of the key, so
            // the strength is divided by that share to keep open-sun prop shadows looking the same
            // as when it multiplied the whole key. main.js sets it; 1.0 = single-light fallback.
            uShadowLightGain: { value: 1.0 },
            // QUAL-18: baked shadows dissolve with view distance (LOD) so the far ring softens into
            // fog instead of ending on a line. View-space distance in meters.
            uShadowFadeStart:{ value: 150.0 },
            uShadowFadeEnd:  { value: 240.0 },
            // FEAT-40: tunnel-mouth cutouts. The terrain SKIN is fragment-discarded inside a capsule
            // at each bore portal (pos.xyz = mouth center, pos.w = hole radius; axis.xyz = unit
            // inward tangent, axis.w = inward length) so the camera can see into the tube. Visual
            // only — physics/height sampling never read this. Synced in _syncTunnelUniforms.
            uTunnelN:    { value: 0 },
            uTunnelPos:  { value: Array.from({ length: 24 }, () => new THREE.Vector4()) },
            uTunnelAxis: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) },
            uTunnelBend: { value: Array.from({ length: 24 }, () => new THREE.Vector3()) },   // BUG-81: centre = pos + axis·t + bend·t²
            // FEAT-84: per-zone surface detail (terrain-texture.js). The vertex `aSurf` weights
            // (grass, dirt, rock) pick between three tileable albedo-modulation+height / normal
            // pairs, height-weighted so the taller feature wins at an interface. uSurfScale is
            // repeats per meter per zone; uSurfDepth the blend transition width; uSurfAlbW and
            // uSurfNormal the two strengths (0 = palette color / geometric normal untouched).
            // Everything sits behind uDetailScale > 0 like the fbm, so Low's kill-switch holds.
            uSurfAlbG: { value: this._surfTex.grass.map }, uSurfNrmG: { value: this._surfTex.grass.normalMap },
            uSurfAlbD: { value: this._surfTex.dirt.map },  uSurfNrmD: { value: this._surfTex.dirt.normalMap },
            uSurfAlbR: { value: this._surfTex.rock.map },  uSurfNrmR: { value: this._surfTex.rock.normalMap },
            uSurfScale:  { value: new THREE.Vector3(
                1 / params.terrainTexTileGrass,
                1 / (params.terrainTexTileDirt  ?? 2.4),
                1 / (params.terrainTexTileRock  ?? 8.0)) },
            uSurfDepth:  { value: params.terrainTexBlendDepth ?? 0.22 },
            // Albedo (color) modulation per zone — owner 2026-09-25: on rock and on engineered
            // cut faces (vSurf.w forces it there), OFF on grass and dirt (fill included) where it
            // read as "gravel wallpaper" against the flat palette. Relief stays on every zone.
            uSurfAlbW:   { value: new THREE.Vector3(
                params.terrainTexAlbedoGrass ?? 0,
                params.terrainTexAlbedoDirt  ?? 0,
                params.terrainTexAlbedoRock  ?? 0.55) },
            uSurfNormal: { value: params.terrainTexNormal     ?? 0.8  },
            // FEAT-84 local coloring: where the height contest hands a zone MORE share than its
            // vertex weight (rock poking through dirt), the fragment is pulled toward that zone's
            // palette color — otherwise a rock texel is just dirt-colored relief. Written from the
            // params in _syncSurfacePalette, so the color pickers keep driving them.
            uColGrass: { value: new THREE.Color() }, uColDirt: { value: new THREE.Color() }, uColRock: { value: new THREE.Color() },
            // THE color key for "rock with foliage underneath" (owner 2026-09-25, scenes 20 vs
            // 22): wherever rock is present, the ground BETWEEN the rocks — grass, dirt, or the
            // rock zone's own joints — pulls toward uRockGapGreen, gated by inclination
            // (uRockGreenSlope: steep faces go bare). One key for every biome, so a rock poking
            // through grass reads the same as a rock in a scree. Not the albedo map: that only
            // carries the fragment tints now.
            uRockGapGreen:    { value: new THREE.Color() },
            uUnderRockGreen:  { value: params.terrainUnderRockGreen  ?? 0.8  },
            // Biome dither (owner 2026-09-27): the rock share is perturbed per texel by a
            // world-space noise field before the coverage rule, so a dirt↔rock boundary is a
            // wide band of rock islands and dirt pockets, not a line. Weighted by s·(1−s) so pure
            // meadow and pure rock stay pure. x = amplitude, y = frequency (1/m).
            uBiomeDither:     { value: new THREE.Vector2(params.terrainBiomeDither ?? 0.5, params.terrainBiomeDitherFreq ?? 0.3) },
            // Rock coverage curve (owner 2026-09-25, scene 10): rock may occupy share^γ of the
            // tile, tallest fragments first — a light blend is a few rocks poking through, not a
            // faint rock wash. 1 = linear; higher = sparser at the soft end.
            uRockSparsity:    { value: params.terrainRockSparsity },
            // … and pure dirt keeps a small floor of its own (a few rocks poking through a
            // basin's dirt rim); grass contributes nothing, so a lowland meadow shows none.
            uDirtRockFloor:   { value: params.terrainDirtRockFloor   ?? 0.03 },
            // A pebble is a rock and rocks are gray (owner 2026-09-25, scene 21): the dirt
            // map's own pebbles take the rock color — this share of them (tallest first) on
            // pure dirt, all of them as the rock share rises — so across a dirt→rock blend only
            // the NUMBER of gray rocks changes, never their color.
            uDirtPebbleGrey:  { value: params.terrainDirtPebbleGrey  ?? 0.35 },
            // Green between the rock fragments only on low-inclination rock — shoulders, hill
            // tops (owner 2026-09-25: steep faces slide, nothing grows in the joints). The joint
            // texels' green goes to a gray of the same brightness as the slope passes Lo→Hi.
            // Engineered cut faces are exempt (the owner likes the stripes there).
            uRockGreenSlope:  { value: new THREE.Vector2(params.terrainRockGreenSlopeLo ?? 0.25, params.terrainRockGreenSlopeHi ?? 0.5) },
            // A/B lever (owner 2026-09-24): 0 skips the whole FEAT-84 block — six texture taps,
            // the blend, the splotch lattices — leaving the FEAT-05 flat palette + fbm mottle.
            uSurfOn:          { value: params.terrainTexEnabled === false ? 0 : 1 },
            // FEAT-383: the driveway's edge dither (x = band m, y = cell m; 0 = screen pixels). OFF here: only
            // driveMaterial (below) carries a live one, so the terrain and the bore floor never discard by it.
            uDriveEdge:       { value: new THREE.Vector2() },
            // FEAT-418 ground-look options (GROUND_LOOKS, setGroundLook): uniforms only, so the program set never
            // changes when the debug switch flips. uGroundBands > 0 = the fbm mottle posterised into flat bands, from a noise tap at that scale;
            // uGroundNear = (on, lo m, hi m): relief + albedo maps fade to the flat palette nearer than lo..hi.
            uGroundBands:     { value: 0 },
            uGroundNear:      { value: new THREE.Vector3(0, params.terrainNearFadeLo ?? 3, params.terrainNearFadeHi ?? 10) },
        }
        this.groundUniforms = this._terrainUniforms   // DEC-882: a gravel road wears these maps (road-mesh.js rsGravel)
        this._applyGroundLookUniforms()
        this._syncSurfacePalette()
        this._material.onBeforeCompile = (shader) => {
            Object.assign(shader.uniforms, this._terrainUniforms)
            addWorldVaryings(shader)
            // FEAT-84: the per-vertex surface weights ride to the fragment as a varying.
            // FEAT-383: aEdge, the driveway's distance to its outline (main.js); the terrain has none and never reads it.
            shader.vertexShader = 'attribute vec4 aSurf;\nvarying vec4 vSurf;\nattribute float aEdge;\nvarying float vEdge;\n' + shader.vertexShader
            shader.vertexShader = shader.vertexShader.replace(
                '#include <begin_vertex>',
                '#include <begin_vertex>\n  vSurf = aSurf;\n  vEdge = aEdge;'
            )
            shader.fragmentShader = 'uniform float uDetailScale, uNoiseScale, uMottle, uBump, uCliffLo, uCliffHi, uTreeLo, uTreeHi;\n' +
                'uniform sampler2D uSurfAlbG, uSurfNrmG, uSurfAlbD, uSurfNrmD, uSurfAlbR, uSurfNrmR;\n' +
                'uniform vec3 uSurfScale, uSurfAlbW; uniform float uSurfDepth, uSurfNormal;\n' +
                'uniform float uUnderRockGreen, uSurfOn, uRockSparsity, uDirtRockFloor, uDirtPebbleGrey; uniform vec2 uRockGreenSlope, uBiomeDither;\n' +
                'uniform vec3 uColGrass, uColDirt, uColRock, uRockGapGreen;\n' +
                'uniform float uGroundBands; uniform vec3 uGroundNear; float gNear = 1.0;\n' +
                'varying vec4 vSurf;\nvarying float vEdge;\nuniform vec2 uDriveEdge;\n' +
                // FEAT-84: blended tangent-space normal (xy), written at <color_fragment> where the
                // blend weights are computed, consumed at <normal_fragment_begin> (separate scope).
                'vec2 tsNrm = vec2(0.0); vec3 tsNrmSide = vec3(0.0);\n' +
                'uniform sampler2D uShadowAtlas; uniform float uShadowAtlasN, uShadowTilePx, uShadowStrength, uShadowFadeStart, uShadowFadeEnd, uShadowLightGain;\n' +
                'uniform int uTunnelN; uniform vec4 uTunnelPos[24]; uniform vec4 uTunnelAxis[24]; uniform vec3 uTunnelBend[24];\n' +
                // Baked prop-shadow occlusion, written at <color_fragment> and consumed by the
                // directional-light patch below. Global because those two chunks are separate scopes.
                'float rsBakedShade = 1.0;\n' +
                // PERF-41: the detail noise is BAKED (terrain-texture.js makeDetailNoiseTexture: R = fbm, GB = the bump's
                // finite differences), read once at <color_fragment> for the mottle and kept for the rock bump at
                // <normal_fragment_begin>; the biome dither's coarse octave reuses it while the two scales match.
                'uniform sampler2D uNoiseTex;\nvec4 tdT = vec4(0.0, 0.0, 0.5, 0.5);\n' + shader.fragmentShader
            // FEAT-40: cut the skin at tunnel mouths — capsule test in world space, then discard.
            shader.fragmentShader = shader.fragmentShader.replace(
                '#include <clipping_planes_fragment>',
                `#include <clipping_planes_fragment>
                for (int ti = 0; ti < 24; ti++) {
                    if (ti >= uTunnelN) break;
                    vec3 tq = vWorldPos - uTunnelPos[ti].xyz;
                    vec3 tax = uTunnelAxis[ti].xyz;
                    float ta = dot(tq.xz, tax.xz);
                    // FLAT outside end just beyond the tube's proud lip: a capsule end-cap sphere
                    // bulged ~R beyond the mouth and ate a whole disc of ground outside it.
                    if (ta < ${(-TUNNEL_CUT_CAP).toFixed(3)}) continue;
                    float tt = clamp(ta, ${(-TUNNEL_CUT_CAP).toFixed(3)}, uTunnelAxis[ti].w);
                    // BUG-81: the tube's own centre at tt — the deck's tangent and grade, bent by the
                    // run's curve (quadratic through the centre TUNNEL_CUT_LEN in).
                    float tb = max(tt, 0.0);
                    tq -= tax * tt + uTunnelBend[ti] * (tb * tb);
                    float tr = uTunnelPos[ti].w - (ta < ${TUNNEL_COLLAR_IN.toFixed(3)} ? 0.0 : ${(0.45 - TUNNEL_HOLE_R).toFixed(3)});
                    // tq.y gate: only cut skin ABOVE the apron plane — a full capsule also ate the
                    // carved ground beside/below the road just outside the mouth (visible hole).
                    // BUG-93: the plane sits 1.2 m under grade (axis +0.4), not 0.3: on the low side
                    // of a cambered bore the apron runs lower than −0.3, and the carved skin between
                    // the two showed as a ragged gravel shelf over it inside the mouth. The cap
                    // above (ta < −1.2) is what keeps the ground just outside the mouth now.
                    if (tq.y > ${(-TUNNEL_CUT_FLOOR).toFixed(3)} && dot(tq, tq) < tr * tr) discard;
                }
                // FEAT-383: the driveway's outer band dissolves into the ground under it — each cell (uDriveEdge.y m of
                // ground, so a whole stone stays or goes and the pattern holds still as the camera moves; 0 = screen
                // pixels) is cut while its hash is above the distance's share of the band. Opaque: no sorting.
                if (uDriveEdge.x > 0.0) {
                    vec2 de_c = uDriveEdge.y > 0.0 ? floor(vWorldPos.xz / uDriveEdge.y) : floor(gl_FragCoord.xy);
                    vec3 de_p = fract(de_c.xyx * 0.1031);
                    de_p += dot(de_p, de_p.yzx + 33.33);
                    if (vEdge < uDriveEdge.x * fract((de_p.x + de_p.y) * de_p.z)) discard;
                }`
            )
            // Albedo mottle (after vColor is folded into diffuseColor).
            shader.fragmentShader = shader.fragmentShader.replace(
                '#include <color_fragment>',
                `#include <color_fragment>
                // @bake-a
                // Rock colouring (owner 2026-09-25: "brown dirt turning into brown rocks turning
                // into grey rocks"): the vertex colour carries NO rock share any more — dirt/grass
                // only — and rock is painted here by the share rock WINS: the vertex share when the
                // textures are off, the per-texel height contest when they are on. So a half-rock
                // vertex is brown dirt with grey fragments on it, never a brown-grey average.
                // Engineered faces (vSurf.w) keep their own cut/fill colour.
                float ts_rockW = vSurf.z * (1.0 - vSurf.w);
                if (uDetailScale > 0.0) {
                    tdT = texture2D(uNoiseTex, vWorldPos.xz * (uNoiseScale / 64.0));
                    float td_n = tdT.r;
                    // FEAT-418 bands: the mottle (only — td_n still feeds the biome dither) from a ~3x coarser tap of the
                    // same noise, cut into 4 flat steps of its 0..0.75 range: flat-colour patches with crisp faceted edges.
                    float td_m = td_n;
                    if (uGroundBands > 0.0) td_m = (floor(texture2D(uNoiseTex, vWorldPos.xz * (uNoiseScale * uGroundBands / 64.0)).r * 5.333) + 0.5) / 5.333;
                    diffuseColor.rgb *= 1.0 + uMottle * uDetailScale * (td_m - 0.5);
                    // FEAT-418 near fade: 0 at uGroundNear.y m from the camera, 1 by .z (the bake's camera is 2 km up: 1).
                    if (uGroundNear.x > 0.0) gNear = smoothstep(uGroundNear.y, uGroundNear.z, distance(vWorldPos, cameraPosition));
                    // FEAT-84: height-weighted three-way surface blend. Each zone's map carries an
                    // albedo MODULATION (rgb, 0.5 = ×1) and its HEIGHT (a). Weight' = vertex weight ×
                    // (1 + texel height); the tallest wins, feathered over uSurfDepth — so at a grass/
                    // rock interface the rock plates poke through the thinning tufts instead of a
                    // dissolve, while a zone with zero vertex weight can never show (its height is
                    // scaled away — an additive form let rock plates surface in every dirt hollow).
                    if (uSurfOn > 0.5) {
                    vec2 ts_p = vWorldPos.xz;
                    vec4 ts_g = texture2D(uSurfAlbG, ts_p * uSurfScale.x);
                    vec4 ts_d = texture2D(uSurfAlbD, ts_p * uSurfScale.y);
                    vec4 ts_r = texture2D(uSurfAlbR, ts_p * uSurfScale.z);
                    // Steep ground: the rock zone is ALSO projected from the side (the plane facing
                    // the surface normal — ZY on ±X faces, XY on ±Z faces) and the two are blended
                    // by steepness, so a cliff keeps fragment shapes instead of streaking the
                    // top-down projection down its face. u is mirrored by the face's sign so the
                    // relief lights the same way from both sides. Rock only — grass/dirt never
                    // stand on ground steep enough to show the stretch.
                    vec3 ts_an = abs(vWorldNrm);
                    float ts_steep = smoothstep(0.35, 0.65, 1.0 - clamp(vWorldNrm.y, 0.0, 1.0));
                    bool ts_xf = ts_an.x > ts_an.z;
                    float ts_sgn = ts_xf ? sign(vWorldNrm.x) : -sign(vWorldNrm.z);
                    vec2 ts_ps = (ts_xf ? vec2(vWorldPos.z * ts_sgn, vWorldPos.y) : vec2(vWorldPos.x * ts_sgn, vWorldPos.y)) * uSurfScale.z;
                    // PERF-41: the side pair is read only where it has weight — ts_steep is exactly 0 below ~49° (most
                    // pixels), where mix(·, ·, 0) and the ×ts_steep side normal discard it, so the picture is identical.
                    // The mip derivatives are taken outside the branch (textureGrad): inside a branch the neighbouring
                    // pixels that the implicit LOD needs may not run.
                    vec2 ts_psX = dFdx(ts_ps), ts_psY = dFdy(ts_ps);
                    vec4 ts_rs = vec4(0.0), ts_nRs = vec4(0.5);
                    if (ts_steep > 0.0) { ts_rs = textureGrad(uSurfAlbR, ts_ps, ts_psX, ts_psY); ts_nRs = textureGrad(uSurfNrmR, ts_ps, ts_psX, ts_psY); }
                    ts_r = mix(ts_r, ts_rs, ts_steep);
                    // Normal maps, sampled here so their .b — the height RANK (a true quantile,
                    // terrain-texture.js _rankOf) — can rank texels for the coverage rules below;
                    // .xy feed the relief at the end of the block. The absolute height ts_*.a stays
                    // the input of the height contest and the joint test.
                    vec4 ts_nG = texture2D(uSurfNrmG, ts_p * uSurfScale.x);
                    vec4 ts_nD = texture2D(uSurfNrmD, ts_p * uSurfScale.y);
                    vec4 ts_nR = texture2D(uSurfNrmR, ts_p * uSurfScale.z);
                    float ts_rq = mix(ts_nR.b, ts_nRs.b, ts_steep);   // rock rank, side-projected on steep faces like ts_r
                    // Rock by COVERAGE, not by contest (owner 2026-09-25): the rock share s admits
                    // s^γ of the tile, and the map's own heights rank the texels — tallest fragments
                    // claim it first, the joint filler last — so thinning rock gets SPARSER, not
                    // fainter. A short smoothstep anti-aliases the cut.
                    // Dithered rock share: two noise octaves (~8 m and ~2 m) push the share up
                    // and down across the boundary band; the s·(1−s) weight pins the pure ends.
                    float ts_s0 = clamp(vSurf.z, 0.0, 1.0);
                    float ts_dc = uBiomeDither.y == uNoiseScale ? td_n : texture2D(uNoiseTex, ts_p * (uBiomeDither.y / 64.0)).r;
                    float ts_dn0 = ts_dc * 0.7 + texture2D(uNoiseTex, (ts_p * uBiomeDither.y * 3.7 + 17.0) / 64.0).r * 0.3 - 0.5;
                    float ts_s = clamp(ts_s0 + ts_dn0 * uBiomeDither.x * 4.0 * ts_s0 * (1.0 - ts_s0) * 2.0, 0.0, 1.0);
                    // Dirt floor in PATCHES (owner 2026-09-28: "a small baseline of rocks poking through,
                    // strongly amplified by the rock biome"): the same dither field scales the floor
                    // 0–2× so pure dirt carries drifts of plates, not a uniform sprinkle; s^γ is the
                    // amplification and takes over as soon as the rock share exceeds the floor.
                    float ts_cov = max(pow(ts_s, uRockSparsity), vSurf.y * uDirtRockFloor * clamp(1.0 + 2.0 * ts_dn0, 0.0, 2.0));
                    float ts_rw = (1.0 - smoothstep(ts_cov - 0.04, ts_cov + 0.04, 1.0 - ts_rq)) * step(0.001, ts_cov);
                    // Grass and dirt contest the remainder by height as before.
                    vec2 ts_h2 = vSurf.xy * (1.0 + vec2(ts_g.a, ts_d.a));
                    float ts_ma = max(ts_h2.x, ts_h2.y) - uSurfDepth;
                    vec2 ts_b2 = max(ts_h2 - ts_ma, 0.0);
                    ts_b2 /= max(ts_b2.x + ts_b2.y, 1e-5);
                    vec3 ts_b = vec3(ts_b2 * (1.0 - ts_rw), ts_rw);
                    ts_rockW = ts_b.z * (1.0 - vSurf.w);
                    // Rock with foliage underneath — one key for every biome: as rock becomes
                    // present the ground between the rocks pulls toward the gap green (applied
                    // before the rock mix, so only the non-rock texels keep it), except on steep
                    // natural faces (they slide) and engineered faces (their own look).
                    float ts_rslope = 1.0 - clamp(vWorldNrm.y, 0.0, 1.0);
                    float ts_keep = (1.0 - smoothstep(uRockGreenSlope.x, uRockGreenSlope.y, ts_rslope)) * (1.0 - vSurf.w);
                    float ts_under = smoothstep(0.02, 0.45, ts_s) * ts_keep * uUnderRockGreen * uDetailScale;
                    diffuseColor.rgb = mix(diffuseColor.rgb, uRockGapGreen, ts_under);
                    diffuseColor.rgb = mix(diffuseColor.rgb, uColRock, ts_rockW);
                    // …and inside the rock zone the joints between fragments (the map's low
                    // texels) take the same key, so a scree and a grassy knoll share one read.
                    float ts_joint = 1.0 - smoothstep(0.30, 0.45, ts_r.a);
                    diffuseColor.rgb = mix(diffuseColor.rgb, uRockGapGreen, ts_rockW * ts_joint * ts_keep * uUnderRockGreen);
                    // Dirt pebbles are rocks, and rocks are grey: the dirt map's pebbles take the
                    // rock colour — tallest first, uDirtPebbleGrey of them (by area) on pure dirt,
                    // all of them once the rock share passes ~1/3. ts_pr is the bake's per-PEBBLE
                    // rank (normal map .b: 0 = soil, (0.05, 1] = a whole pebble by its peak), so the
                    // share is honest and a pebble flips as one piece — never a grey crown on a
                    // brown skirt. Engineered fill keeps its own look.
                    float ts_pr = ts_nD.b;
                    float ts_pcov = mix(uDirtPebbleGrey, 1.0, clamp(ts_s * 3.0, 0.0, 1.0));
                    float ts_pg = (1.0 - smoothstep(ts_pcov - 0.05, ts_pcov + 0.05, 1.0 - ts_pr)) * step(0.02, ts_pr);
                    diffuseColor.rgb = mix(diffuseColor.rgb, uColRock, ts_b.y * ts_pg * (1.0 - vSurf.w));
                    // Local colouring for the two soft zones: the share grass/dirt GAINED over its
                    // vertex weight pulls the fragment toward that zone's own palette colour.
                    // Engineered faces exempt (× (1 − w)) like every other zone rule — BUG-74: this
                    // pull was the "gravel seam" at the asphalt edge: the mixed rock/dirt band of a
                    // cut bench (the interpolation band under the sign test, the whole fade now)
                    // had dirt winning texels over its vertex weight and went orange.
                    vec2 ts_gain = max(ts_b.xy - vSurf.xy, 0.0) * uDetailScale * (1.0 - vSurf.w);
                    diffuseColor.rgb = mix(diffuseColor.rgb, uColDirt,  ts_gain.y);
                    diffuseColor.rgb = mix(diffuseColor.rgb, uColGrass, ts_gain.x);
                    // Per-zone albedo weights; an engineered CUT face (vSurf.w, rock) forces the
                    // rock albedo on. Fill embankments take no dirt albedo (owner 2026-09-25: the
                    // skirt read as "green with rocks poking through" — the map's baked tint).
                    vec3 ts_aw = vec3(uSurfAlbW.x, uSurfAlbW.y, max(uSurfAlbW.z, vSurf.w)) * (uDetailScale * gNear);
                    // A grey pebble is a rock (owner 2026-09-28 "they're brown"): it takes the rock
                    // map's albedo flecks too — the flat rock colour alone reads brown on sunlit
                    // dirt; the bright fragment flecks are what make a rock face read grey.
                    float ts_pebW = ts_b.y * ts_pg * (1.0 - vSurf.w);
                    vec3 ts_alb = vec3(1.0) + (ts_g.rgb * 4.0 - 1.0) * ts_b.x * ts_aw.x
                                            + (ts_d.rgb * 4.0 - 1.0) * ts_b.y * ts_aw.y
                                            + (ts_r.rgb * 4.0 - 1.0) * (ts_b.z + ts_pebW) * ts_aw.z;
                    diffuseColor.rgb *= ts_alb;
                    vec2 ts_ng = ts_nG.xy * 2.0 - 1.0;
                    vec2 ts_nd = ts_nD.xy * 2.0 - 1.0;
                    vec2 ts_nr = ts_nR.xy * 2.0 - 1.0;
                    // Option B (owner 2026-09-26): a dirt pebble that did NOT become a grey stone
                    // loses its relief too, so it stops reading as a brown rock — dirt is clods
                    // plus the grey stones, and the stone count still rises toward the rock zone.
                    float ts_dn = 1.0 - step(0.02, ts_pr) * (1.0 - ts_pg);
                    tsNrm = (ts_ng * ts_b.x + ts_nd * ts_b.y * ts_dn + ts_nr * (1.0 - ts_steep) * ts_b.z) * (uSurfNormal * uDetailScale * gNear);
                    // Side-projected rock normal: tangent (u, v) → world (u along the face's
                    // horizontal axis, mirrored by ts_sgn; v up). Applied at <normal_fragment_begin>.
                    vec2 ts_nrs = ts_nRs.xy * 2.0 - 1.0;
                    tsNrmSide = (ts_xf ? vec3(0.0, ts_nrs.y, ts_nrs.x * ts_sgn) : vec3(ts_nrs.x * ts_sgn, ts_nrs.y, 0.0))
                              * (ts_steep * ts_b.z * uSurfNormal * uDetailScale * gNear);
                    } else diffuseColor.rgb = mix(diffuseColor.rgb, uColRock, ts_rockW);   // textures off
                } else diffuseColor.rgb = mix(diffuseColor.rgb, uColRock, ts_rockW);       // Low tier
                // PERF-07: baked prop-shadow atlas. World XZ → toroidal tile (cx,cz mod N) → atlas UV
                // (a pure fn of position, so no per-chunk uniform). A 5-tap in-tile blur softens the
                // 0.5 m/texel silhouette; inTile is clamped to the tile interior so linear filtering
                // never bleeds across the (non-adjacent) neighbouring atlas tile.
                //
                // The sampled occlusion is stashed in rsBakedShade and applied to the FAR (terrain
                // cascade) DIRECTIONAL LIGHT — see the lights_fragment_begin patch below — NOT
                // multiplied into albedo here as it used to be.
                //
                // Darkening albedo made a prop's shadow survive everywhere: it double-darkened
                // ground the terrain cascade had already shadowed, and at night it painted tree
                // shadows the moon could never have cast. Attenuating a LIGHT composes correctly
                // instead — no light reaching the ground means no prop shadow left to add.
                //
                // It must be the FAR light specifically. The near light (main.js sun) frames only
                // ±20 m around the TRUCK, so terrain 100 m away is never shadowed in its map and it
                // keeps lighting that ground with its whole (1 - SHADOW_FAR_SPLIT) share. Applying
                // the baked shadow to it would therefore still draw prop shadows onto ground the
                // terrain has already occluded from the sun — the exact artefact this fixes. The
                // far cascade is the light that models terrain-scale sun occlusion, and baked prop
                // shadows are terrain-scale sun occlusion, so they belong to the same light.
                // @bake-b
                rsBakedShade = 1.0;
                // QUAL-18: the baked shadow fades out with view distance (LOD dissolve). PERF-41: the fade is taken
                // FIRST and the taps skipped past its end (beyond ~240 m, much of a vista) — they would be ×0 there.
                float sh_fade = 1.0 - smoothstep(uShadowFadeStart, uShadowFadeEnd, length(vViewPosition));
                if (uShadowStrength > 0.0 && sh_fade > 0.0) {
                    vec2 sh_cf   = vWorldPos.xz / ${CHUNK_SIZE.toFixed(1)};
                    vec2 sh_tile = mod(floor(sh_cf), uShadowAtlasN);
                    vec2 sh_in   = fract(sh_cf);
                    float sh_htx = 0.5 / uShadowTilePx;                 // half-texel in tile-UV units
                    float sh_stp = 1.0 / uShadowTilePx;                 // one texel in tile-UV units
                    float sh_a = 0.0;
                    vec2 sh_off[5];
                    sh_off[0] = vec2(0.0);        sh_off[1] = vec2( sh_stp, 0.0); sh_off[2] = vec2(-sh_stp, 0.0);
                    sh_off[3] = vec2(0.0, sh_stp); sh_off[4] = vec2(0.0, -sh_stp);
                    for (int si = 0; si < 5; si++) {
                        vec2 sh_c = clamp(sh_in + sh_off[si], sh_htx, 1.0 - sh_htx);
                        sh_a += texture2D(uShadowAtlas, (sh_tile + sh_c) / uShadowAtlasN).r;   // atlas is R8 (PERF-21)
                    }
                    sh_a *= 0.2;                                        // average of the 5 taps
                    rsBakedShade = 1.0 - min(1.0, sh_a * uShadowStrength * uShadowLightGain) * sh_fade;
                }`
            )
            // Apply the baked prop shadow to the DIRECTIONAL lights only (the sun + main.js's
            // terrain cascade) — never to the headlight spots, which a baked SUN occlusion map says
            // nothing about. Inlining lights_fragment_begin is what buys per-light targeting: the
            // chunk's own `RE_Direct(...)` call text is shared by the dir/point/spot blocks, whereas
            // `getDirectionalLightInfo(...)` appears exactly once, immediately before the directional
            // RE_Direct. Unroll pragmas still resolve — WebGLProgram expands them on the final string,
            // after includes. If a three upgrade renames that call this fails LOUD in dev and simply
            // leaves the baked shadows unapplied in play (no broken shader).
            {
                const LFB = THREE.ShaderChunk.lights_fragment_begin
                const hook = 'getDirectionalLightInfo( directionalLight, directLight );'
                if (LFB.includes(hook)) {
                    // UNROLLED_LOOP_INDEX == 1 selects the SECOND directional light — main.js adds
                    // `sun` then `sunFar`, so that is the terrain cascade (see the note above for
                    // why it must be that one). three substitutes the literal when it unrolls the
                    // light loop, and its own chunks use this same guard, so it is a supported hook.
                    // The #if makes this a no-op on any build with a single directional light.
                    shader.fragmentShader = shader.fragmentShader.replace(
                        '#include <lights_fragment_begin>',
                        LFB.replace(hook, hook +
                            '\n\t\t#if UNROLLED_LOOP_INDEX == 1\n' +
                            '\t\tdirectLight.color *= rsBakedShade;\n' +
                            '\t\t#endif')
                    )
                    // BUG-259: the bore floor (boreFloorMaterial, below: this one program) takes no sun deep in a bore. Its
                    // color is the cut bench's × the bore shade (road-mesh.js buildTunnelTube); on the terrain the gate is 0.
                    const cutR = _hexLin(params.terrainCutoutColor ?? 0x757066)[0]
                    shader.uniforms.uBoreSunGate = { value: 0 }
                    shader.fragmentShader = 'uniform float uBoreSunGate;\n' + gateSunInBore(shader.fragmentShader, `( vColor.r / ${cutR.toFixed(5)} )`, 'uBoreSunGate')
                } else {
                    console.warn('[terrain] lights_fragment_begin shape changed — baked prop shadows not applied')
                }
            }
            // Normal bump (after the geometric normal is established). Rockiness = max(steepness,
            // altitude) so the bump is granite-only; flat low meadow stays smooth.
            shader.fragmentShader = shader.fragmentShader.replace(
                '#include <normal_fragment_begin>',
                `#include <normal_fragment_begin>
                // @bake-c
                if (uDetailScale > 0.0) {
                    float td_slp = 1.0 - clamp(vWorldNrm.y, 0.0, 1.0);
                    float td_rock = max(smoothstep(uCliffLo, uCliffHi, td_slp),
                                        smoothstep(uTreeLo, uTreeHi, vWorldPos.y));
                    vec2 td_d = tdT.gb * 2.0 - 1.0;   // fbm(p + 0.6 x̂) − fbm(p), fbm(p + 0.6 ẑ) − fbm(p)
                    normal = normalize(normal + mat3(viewMatrix) * (vec3(-td_d.x, 0.0, -td_d.y) * (uBump * uDetailScale * td_rock * gNear)));
                    // FEAT-84: the blended surface normal map, planar in world XZ (same encoding as
                    // td_wb: x→−∂h/∂x, y→−∂h/∂z), rotated into view space like the fbm bump above.
                    normal = normalize(normal + mat3(viewMatrix) * (vec3(tsNrm.x, 0.0, tsNrm.y) + tsNrmSide));
                }
                // @bake-d`
            )
        }
        this._material.customProgramCacheKey = () => 'feat05-alpine-terrain'
        // BUG-112: the bore's dirt floor beside the deck (road-mesh.js buildTunnelTube) is drawn with THIS shader,
        // so the cut bench's broken-rock gravel runs on into the tube instead of turning to a flat tan at the mouth
        // (owner 2026-11-06: "It goes from a gravel texture to a flat dirt color"). A sibling material: the same
        // shader text (the cache key shares the one program) and the same live uniforms, except the mouth cut-out,
        // switched off — the floor lies inside the very capsule that discard removes.
        this.boreFloorMaterial = this._material.clone()
        this.boreFloorMaterial.onBeforeCompile = (shader, renderer) => {
            this._material.onBeforeCompile(shader, renderer)
            shader.uniforms.uTunnelN = { value: 0 }
            shader.uniforms.uBoreSunGate = { value: 1 }   // BUG-259: no sun deep in the bore
        }
        this.boreFloorMaterial.customProgramCacheKey = this._material.customProgramCacheKey
        // FEAT-383: the POI driveway's sibling — the bore floor's (it wears the same cut gravel, BUG-112) plus a live edge
        // dither. Same program, so no compile and no draw call of its own; driveEdge is the live uniform (debug panel).
        this.driveEdge = { value: new THREE.Vector2(params.driveEdgeBand ?? 0.5, params.driveEdgeCell ?? 0.1) }
        this.driveMaterial = this._material.clone()
        this.driveMaterial.onBeforeCompile = (shader, renderer) => {
            this.boreFloorMaterial.onBeforeCompile(shader, renderer)
            shader.uniforms.uDriveEdge = this.driveEdge
        }
        this.driveMaterial.customProgramCacheKey = this._material.customProgramCacheKey
        // PERF-59: the chunks are LAND to the fog (sky.js fog_fragment): they never take the content dissolve at
        // the built edge. Set after the two clones above, which are surfaces on the land, not the land.
        this._material.defines = { ...(this._material.defines ?? {}), FOG_LAND: '' }

        // PERF-59 (DEC-726, option A): the FAR RING — coarse land from the built square's edge to where the fog
        // closes, built in the Worker pool from the same height() (src/terrain-far.js), swapped in whole.
        // Vertex colour, flat-shaded (ART-STYLE: faceted), no shadows, no physics, LAND to the fog. The polygon
        // offset pushes it behind the near chunks where both draw (a new row built before the ring re-centres).
        // farRoadMaterial (set by main.js) is the road tiles' own: the far road's strip rides the ring as a child mesh (_farRoads).
        this.farRoadMaterial = null
        this._far = { R: 0, mesh: null, hx: 0, hz: 0, key: '', epoch: -1, look: 0, wantKey: '', wantLook: 0, road: null, roadRev: -1, pending: false, seq: 0, ms: 0 }
        this._chunksHidden = false   // setChunksVisible(false) (the lab) — wins over the far ring's visibility rule
        this._farTreeCb = new Map()  // PERF-59 F: requestFarTrees seq → callback
        this._farTreeSeq = 0
        this._farMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true,
            polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 })
        this._farMaterial.defines = { FOG_LAND: '' }
        // PERF-59 F (DEC-733): THE CANOPY SHELL (terrain-far.js CANOPY_H). aCanopy = [rise m, forest share] per vertex; the
        // rise and the canopy colour come in over uShell (setFarShell: where the far billboards dissolve out), by horizontal
        // distance from the camera, so the shell grows in as the trees go and nothing pops. Flat shading re-facets it for free.
        // uNoShell: the built square around the CURRENT stream chunk (_updateFar). Inside it the shell stays down: the new row is
        // built before the ring re-centres, and the far ring overlapping it must stay under it (the polygon offset), not 10 m over it.
        this._farShellU = { uShell: { value: new THREE.Vector2(1e8, 1e9) }, uCanopyC: { value: new THREE.Vector3(0, 0, 0) },
            uNoShell: { value: new THREE.Vector4(0, 0, 0, 0) } }
        this._farMaterial.onBeforeCompile = (sh) => {
            Object.assign(sh.uniforms, this._farShellU)
            sh.vertexShader = sh.vertexShader
                .replace('#include <common>', '#include <common>\nattribute vec2 aCanopy;\nuniform vec2 uShell;\nuniform vec3 uCanopyC;\nuniform vec4 uNoShell;')
                .replace('#include <begin_vertex>', `#include <begin_vertex>
                vec2 shellW = (modelMatrix * vec4(transformed, 1.0)).xz;
                float shellRise = smoothstep(uShell.x, uShell.y, length(shellW - cameraPosition.xz));
                if (all(greaterThan(shellW, uNoShell.xy)) && all(lessThan(shellW, uNoShell.zw))) shellRise = 0.0;
                transformed.y += aCanopy.x * shellRise;
                vColor.rgb = mix(vColor.rgb, uCanopyC, aCanopy.y * shellRise);`)
        }

        // PERF-19.2: spawn a small POOL of identical workers (was a single worker). The
        // ready→ring-complete fill is bound by the SERIAL per-chunk `generate` cadence, not the
        // build budget (PERF-13), so fanning `generate` requests across N workers cuts that trickle
        // ~N×. All workers run src/terrain-worker.js (same seeded noise → identical
        // heightfields regardless of which worker serves a chunk), push into the SAME _pendingQueue
        // (replies carry the chunk key; _flushPendingQueue sorts nearest-first, so out-of-order
        // arrival across the pool is already handled), and are round-robined below. Pool size leaves
        // headroom for the main thread + the separate road worker; a 1-worker fallback keeps
        // low-core machines at parity with the old single-worker behavior.
        const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4
        const poolSize = Math.max(1, Math.min(3, cores - 2))
        this._workers = []
        this._rrCursor = 0            // round-robin dispatch cursor across the pool
        // Worker message handler: push received heightmaps into the shared FIFO queue.
        // The key deliberately stays reserved in _pendingWorker here — it is only
        // removed once _flushPendingQueue actually builds and tracks the chunk in
        // _chunkMap. This keeps the !_pendingWorker.has(key) guard in
        // _updateChunkRing effective for the full request→built window, preventing
        // the duplicate-request race that orphaned spawn-chunk meshes.
        // PERF-33: a reply from before a stream jump / full regen (older epoch) is dropped — its key was
        // already released, and after a regen its heights belong to the OLD seed (the Worker answers its
        // FIFO of pre-init generates before it reaches the new init).
        const onMsg = (e) => {
            if (e.data.type === 'far') { this._onFarReply(e.data); return }   // PERF-59: not a generate (not in _inFlight)
            if (e.data.type === 'farTrees') {   // PERF-59 F: the far forest's records, back to PropSystem
                const cb = this._farTreeCb.get(e.data.seq)
                this._farTreeCb.delete(e.data.seq)
                cb?.(e.data.chunks, e.data.offs, e.data.data)
                return
            }
            const { key, cx, cz, heights, epoch } = e.data
            this._inFlight = Math.max(0, this._inFlight - 1)
            if (epoch !== this._epoch) return
            this._pendingQueue.push({ key, cx, cz, heights })
        }
        for (let i = 0; i < poolSize; i++) {
            // A real module worker (Vite bundles it as its own chunk, like the road workers): it
            // imports terrain-height.js, so Worker heights == main-thread heights by construction.
            const w = new Worker(new URL('./terrain-worker.js', import.meta.url), { type: 'module' })
            w.onmessage = onMsg
            this._workers.push(w)
        }

        // Initialize every Worker and the main-thread noise closures with the starting seed.
        this.reinitWorker(this._worldSeed, params)
    }

    /**
     * PERF-07: wire the baked prop-shadow atlas into the shared terrain material. `tex` is the
     * atlas texture (prop-shadow-bake.js), `atlasN`/`tilePx` its layout, `strength` the shadow
     * darkness (0 disables the sample). Called by main.js once the bake system exists; no-op paths
     * (headless, realtime-shadow mode) simply never call it, so uShadowStrength stays 0.
     */
    setShadowAtlas(tex, atlasN, tilePx, strength) {
        this._terrainUniforms.uShadowAtlas.value    = tex
        this._terrainUniforms.uShadowAtlasN.value   = atlasN
        this._terrainUniforms.uShadowTilePx.value   = tilePx
        this._terrainUniforms.uShadowStrength.value = strength
    }

    /** QUAL-18: baked-shadow view-distance dissolve bounds (m). Params: FLORA_PARAMS.shadows. */
    setShadowFade(start, end) {
        this._terrainUniforms.uShadowFadeStart.value = start
        this._terrainUniforms.uShadowFadeEnd.value   = Math.max(end, start + 1)
    }

    /**
     * Enable or disable terrain streaming.
     * When disabled, update() early-returns — _updateChunkRing and _flushPendingQueue do not run.
     * Existing chunk meshes remain in the scene (not disposed) so they can be restored instantly.
     * Called by the FEAT-31 testing lab: disable on enterLab, re-enable on exitLab.
     *
     * @param {boolean} flag - true = streaming active (default); false = streaming paused.
     */
    setEnabled(flag) {
        this._enabled = flag
    }

    /**
     * Set the visible chunk-ring radius (chunks in each direction) — the draw-distance lever.
     * The generated ring extends one warm-margin chunk beyond this so new terrain finishes building
     * before it enters view (no edge pop-in). Growing requests new chunks on the next update();
     * shrinking disposes the now-out-of-ring chunks via the existing dispose loop. Called by the
     * Quality presets (main.js applyQuality).
     * @param {number} n — ring radius in chunks (≥ 1)
     * @param {number} [warmMargin] — rings to generate BEYOND the visible ring (pop-in lead). Scales
     *   with draw distance: higher tiers see further (lighter fog) so they need a deeper warm ring to
     *   keep the build frontier out past the visible edge. Omit to leave the current margin unchanged.
     */
    setRingRadius(n, warmMargin) {
        this._ringRadius = Math.max(1, Math.floor(n))
        if (warmMargin != null) this._warmMargin = Math.max(0, Math.floor(warmMargin))
    }

    /**
     * Return the set of active chunk keys ("X,Z") currently loaded in the chunk ring.
     * Used by RoadMeshSystem.syncToChunkRing() to co-locate road tile lifetime with
     * terrain chunk lifetime (SURF-01 streaming lifecycle).
     *
     * @returns {Map<string, {cx:number, cz:number}>} the live chunk map — read-only for the caller
     */
    /** BUG-164: is the ground under (wx, wz) a built chunk mesh? What stands on it draws only then. */
    hasChunkAt(wx, wz) {
        return this._chunkMap.has(this._chunkKey(Math.floor(wx / CHUNK_SIZE), Math.floor(wz / CHUNK_SIZE)))
    }

    getActiveChunkKeys() {
        return this._chunkMap   // PERF-56 WORLD-03: the live Map itself (has / size / values().cx,cz), not a per-frame copy of its keys
    }

    /**
     * Show or hide all currently-loaded chunk meshes without disposing them.
     * Used by the FEAT-31 testing lab to hide terrain while keeping chunks in memory
     * so they reappear immediately on returnToWorld without requiring re-streaming.
     *
     * @param {boolean} flag - true = visible (default); false = hidden.
     */
    setChunksVisible(flag) {
        this._chunksHidden = !flag
        this._syncChunkVisibility()
        if (this._far.mesh) this._far.mesh.visible = flag
    }

    /**
     * PERF-59: the far ring reaches R m (where the fog closes: main.js _syncFogEdge); 0 = no far ring.
     * The ring is drawn only when R passes the built square's edge.
     */
    setFarRadius(R) {
        this._far.R = R > 0 && isFinite(R) ? R : 0
    }

    /**
     * PERF-59: request, swap and retire the far ring. Its HOLE is a fully built square of chunks, so the hole never
     * opens over missing ground. THE RULE (owner, 2026-12-17: the whole far ring vanished on a fast free-cam run):
     * a far ring that could be drawn is never absent. The old ring stays up until a new one lands, however far the
     * stream has run on (its hole then sits off-centre; built chunks draw over the ring there, polygon offset), and
     * _updateChunkRing keeps its hole's chunks (and a pending request's) built meanwhile. Only another seed (epoch)
     * or ring size drops it. The new ring centres on the stream chunk once its square is built; while streaming lags
     * behind (sustained speed), on the built square nearest it along the line back to the old hole, so the ring
     * follows the build front instead of waiting for a square that never completes.
     * Main-thread cost: a few hundred map lookups per candidate (≤ 2k + 1 of them) while waiting, and one buffer
     * upload per swap (every 64 m).
     * @private
     */
    _updateFar(ccx, ccz) {
        const f = this._far
        const k = this._ringRadius + this._warmMargin
        const E = f.R + CHUNK_SIZE   // past the fog's close: the camera sits up to ~a chunk off the hole centre
        const want = f.R > (k + 0.5) * CHUNK_SIZE && this._workers.length > 0
        this._farShellU.uNoShell.value.set((ccx - k) * CHUNK_SIZE, (ccz - k) * CHUNK_SIZE, (ccx + k + 1) * CHUNK_SIZE, (ccz + k + 1) * CHUNK_SIZE)
        const rs = this._roadSystem   // the network arrived or changed: re-request, as a re-colour does
        if (rs && (f.road !== rs || f.roadRev !== rs._networkRev)) { f.road = rs; f.roadRev = rs._networkRev; f.wantLook++ }
        f.wantKey = want ? `${k}|${E}` : ''
        if (f.mesh && (f.key !== f.wantKey || f.epoch !== this._epoch)) this._setFar(null)
        if (!want || f.pending) return
        if (f.mesh && f.hx === ccx && f.hz === ccz && f.look === f.wantLook) return
        // The centre: the stream chunk, else the first built square stepping back toward the live ring's hole.
        const n = f.mesh ? Math.min(2 * k + 1, Math.max(Math.abs(f.hx - ccx), Math.abs(f.hz - ccz))) : 0
        let hx = ccx, hz = ccz, i = 0
        for (; i <= n; i++) {
            const t = n ? i / Math.max(Math.abs(f.hx - ccx), Math.abs(f.hz - ccz)) : 0
            hx = Math.round(ccx + (f.hx - ccx) * t); hz = Math.round(ccz + (f.hz - ccz) * t)
            if (f.mesh && hx === f.hx && hz === f.hz && f.look === f.wantLook) return   // nothing nearer is built
            if (this._squareBuilt(hx, hz, k)) break
        }
        if (i > n) return
        f.pending = true
        f.reqHx = hx; f.reqHz = hz
        f.reqLook = f.wantLook
        const w = this._workers[this._rrCursor]
        this._rrCursor = (this._rrCursor + 1) % this._workers.length
        w.postMessage({ type: 'far', seq: ++f.seq, epoch: this._epoch, key: f.wantKey, look: farLook(this._params),
            hx, hz, k, E, s: farSpacing(k), roads: this._farRoads((hx + 0.5) * CHUNK_SIZE, (hz + 0.5) * CHUNK_SIZE, E) })
    }

    /**
     * PERF-59 far roads: the network's runs within E m of (x, z), for the Worker (terrain-far.js farRoadRibbon's `roads`).
     * Deck heights are the run profile's (cached per run), the ones the road tiles and the carve read.
     * @private
     */
    _farRoads(x, z, E) {
        const rs = this._roadSystem, runs = [], at = { gradeY: 0, tx: 1, tz: 0 }
        if (!this.farRoadMaterial) return null
        for (const [key, e] of rs?._network ?? []) {
            const near = (p) => Math.abs(p.x - x) < E && Math.abs(p.z - z) < E
            let i0 = e.points.findIndex(near)
            if (i0 < 0) continue
            const i1 = Math.min(e.points.length, e.points.findLastIndex(near) + 3)   // a section past the edge each way
            i0 = Math.max(0, i0 - 2)
            const pts = new Float32Array((i1 - i0) * 6), arc0 = e.arcOrigin ?? 0
            for (let i = i0; i < i1; i++) {
                const p = e.points[i], arc = e.polyCum[i] - arc0
                rs.runProfile(arc, key, at)
                pts.set([p.x, at.gradeY, p.z, arc, at.tx, at.tz], (i - i0) * 6)
            }
            runs.push({ key, spans: e.tunnelSpans ?? null, kind: SURFACES[e.surface]?.kind ?? 0, pts })
        }
        return { half: this._params.roadHalfWidth, dirt: this._params.roadDirtColor, runs }
    }

    /** PERF-59: is every chunk of the (2k+1)² square around (cx, cz) built? @private */
    _squareBuilt(cx, cz, k) {
        for (let dx = -k; dx <= k; dx++) for (let dz = -k; dz <= k; dz++) {
            if (!this._chunkMap.has(this._chunkKey(cx + dx, cz + dz))) return false
        }
        return true
    }

    /** PERF-59 F (DEC-733): the canopy shell rises in over [a, b] m from the camera (the far billboards' dissolve band). */
    setFarShell(a, b) {
        this._farShellU.uShell.value.set(a, b > a ? b : a + 1)
    }

    /**
     * PERF-59 F (DEC-732): the far forest's trees for chunks [cx0, cz0, cx1, cz1, …], built in the Worker pool
     * (terrain-far.js farTreesOfChunk, based on the far ring's grid at this tier's spacing). cb(chunks, offs, data)
     * runs on the reply. No Worker (headless): never called back, so no far forest.
     */
    requestFarTrees(chunks, params, cb) {
        if (!this._workers.length) return
        const seq = ++this._farTreeSeq
        this._farTreeCb.set(seq, cb)
        const w = this._workers[this._rrCursor]
        this._rrCursor = (this._rrCursor + 1) % this._workers.length
        w.postMessage({ type: 'farTrees', seq, chunks, params, s: farSpacing(this._ringRadius + this._warmMargin) }, [chunks.buffer])
    }

    /** PERF-59: a far ring from the Worker — swap it in if it still fits where the stream is. @private */
    _onFarReply(d) {
        const f = this._far
        if (d.seq !== f.seq) return
        f.pending = false
        f.ms = d.ms
        if (d.epoch !== this._epoch || d.key !== f.wantKey || this._enabled === false) return
        // The stream ran on while the Worker built it: swap it in if its hole is still whole (_updateChunkRing keeps it).
        if (!this._squareBuilt(d.hx, d.hz, d.k)) return
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3))
        g.setAttribute('color', new THREE.BufferAttribute(d.col, 3))
        g.setAttribute('aCanopy', new THREE.BufferAttribute(d.can, 2))
        this._farShellU.uCanopyC.value.fromArray(farLook(this._params).canopy)
        g.setIndex(new THREE.BufferAttribute(d.idx, 1))
        g.computeBoundingSphere()
        this._setFar(g, d)
        f.look = f.reqLook
    }

    /** PERF-59: replace the far mesh (null = none), then re-apply the chunks' visibility. @private */
    _setFar(geom, d) {
        const f = this._far
        if (f.mesh) {
            this._scene.remove(f.mesh)
            for (const c of f.mesh.children) c.geometry.dispose()
            f.mesh.geometry.dispose()   // a fresh geometry each swap: dispose frees its GPU buffers (BUG-72)
            f.mesh = null
        }
        if (geom) {
            const m = new THREE.Mesh(geom, this._farMaterial)
            m.position.set(d.ox, 0, d.oz)
            m.visible = !this._chunksHidden
            if (d.road?.idx.length && this.farRoadMaterial) {
                const rg = new THREE.BufferGeometry()
                for (const [name, a, n] of [['position', d.road.pos, 3], ['normal', d.road.nor, 3], ['color', d.road.col, 3], ['aMark', d.road.mark, 4]]) rg.setAttribute(name, new THREE.BufferAttribute(a, n))
                rg.setIndex(new THREE.BufferAttribute(d.road.idx, 1))
                const rm = new THREE.Mesh(rg, this.farRoadMaterial)
                rm.receiveShadow = true   // as the road tiles: the same shader program
                m.add(rm)
            }
            this._scene.add(m)
            f.mesh = m
            f.hx = d.hx; f.hz = d.hz; f.key = d.key; f.epoch = d.epoch
        }
        this._syncChunkVisibility()
    }

    /**
     * PERF-59: with a far ring up, a chunk draws when it lies in the ring's hole or in the square around the
     * current stream chunk (the new row, built before the ring re-centres). The kept band behind (RING_KEEP_MARGIN)
     * is hidden: the far ring covers it, so the two never overlap there. Without a ring every chunk draws.
     * @private
     */
    _syncChunkVisibility() {
        for (const ch of this._chunkMap.values()) ch.mesh.visible = this._chunkShown(ch.cx, ch.cz)
    }

    /** PERF-59: the visibility rule above, for one chunk. @private */
    _chunkShown(cx, cz) {
        const f = this._far, k = this._ringRadius + this._warmMargin
        if (this._chunksHidden) return false
        if (!f.mesh) return true
        const sx = this._lastCcx ?? f.hx, sz = this._lastCcz ?? f.hz
        return Math.max(Math.abs(cx - f.hx), Math.abs(cz - f.hz)) <= k || Math.max(Math.abs(cx - sx), Math.abs(cz - sz)) <= k
    }

    /**
     * Every tunnel mouth of the live network, rebuilt when the network changes. S-40: keyed on the
     * INSTANCE too — a reseed swaps in a new RoadSystem whose rev restarts at 0, and a rev that
     * happened to match would keep the old world's portals open. Null without a network.
     */
    _tunnelPortals() {
        const rs = this._roadSystem
        if (!rs || !rs._network) return null
        if (this._tunnelUniformRoad !== rs || this._tunnelUniformRev !== rs._networkRev) {
            this._tunnelUniformRoad = rs
            this._tunnelUniformRev = rs._networkRev
            this._tunnelPortalList = []
            const R = (this._params.tunnelBoreRadius ?? 8) + 0.45
            for (const [runKey, e] of rs._network) {
                if (!e.tunnelSpans) continue
                for (const sp of e.tunnelSpans) {
                    for (const [s, inward] of [[sp.s0, 1], [sp.s1, -1]]) {
                        if (rs.isMouth && !rs.isMouth(runKey, s)) continue   // BUG-67: a split inside a sibling's tube has no mouth
                        const p = rs.runPointAt(runKey, s)
                        if (!p) continue
                        const pr = rs.runProfile(s, runKey)
                        // BUG-81 item 5: the tube's centerline as pos + axis·t + bend·t² — the axis is the
                        // deck tangent with its grade, the bend fitted to the center TUNNEL_CUT_LEN in.
                        const ax = pr.tx * inward, az = pr.tz * inward
                        const g = (rs.runProfile(s + inward, runKey).gradeY - pr.gradeY)
                        const L = TUNNEL_CUT_LEN, q = rs.runPointAt(runKey, s + inward * L)
                        const yq = rs.runProfile(s + inward * L, runKey).gradeY
                        const bend = q ? { x: (q.x - p.x - ax * L) / (L * L), y: (yq - pr.gradeY - g * L) / (L * L), z: (q.z - p.z - az * L) / (L * L) }
                            : { x: 0, y: 0, z: 0 }
                        this._tunnelPortalList.push({ x: p.x, y: pr.gradeY, z: p.z, r: R, ax, ay: g, az, bend })
                    }
                }
            }
            this._tunnelSyncX = Infinity   // force the uniform slot refill
        }
        return this._tunnelPortalList
    }

    /**
     * BUG-93: does a tunnel mouth cut the skin away at (x, z)? The shader's capsule test, run on the
     * ground point — over EVERY mouth, not just the 24 in the uniforms. The prop scatter asks it:
     * the skin's analytic height there is the mouth-funnel notch, which the shader then discards,
     * so a rock or grass clump placed on it hung in the mouth with its shadow on the bore floor.
     */
    tunnelCutAt(x, z) {
        const list = this._tunnelPortals()
        if (!list?.length) return false
        let y = null
        for (const p of list) {
            let qx = x - p.x, qz = z - p.z
            if (qx * qx + qz * qz > (TUNNEL_CUT_LEN + p.r) ** 2) continue
            y ??= this.analyticHeight(x, z)
            let qy = y - p.y
            const ta = qx * p.ax + qz * p.az
            if (ta < -TUNNEL_CUT_CAP) continue
            const tt = Math.min(ta, TUNNEL_CUT_LEN), tb = Math.max(tt, 0) ** 2
            qx -= p.ax * tt + p.bend.x * tb; qy -= p.ay * tt + p.bend.y * tb; qz -= p.az * tt + p.bend.z * tb
            const r = p.r - (ta < TUNNEL_COLLAR_IN ? 0 : 0.45 - TUNNEL_HOLE_R)
            if (qy > -TUNNEL_CUT_FLOOR && qx * qx + qy * qy + qz * qz < r * r) return true
        }
        return false
    }

    // FEAT-40: refresh the tunnel-mouth cutout uniforms. The full portal list rebuilds when the
    // road network changes (rev-guarded); the 24 uniform slots are then filled with the portals
    // NEAREST the car, re-selected when the car has moved — a dense region can carry far more
    // than 24 mouths, and first-in-map-order left distant ones cut and nearby ones sealed.
    // pos.w = hole radius overlapped by the portal ring's outer band, axis.w = inward capsule
    // length (covers the skin crossing the tube near the mouth).
    _syncTunnelUniforms(carPos) {
        const list = this._tunnelPortals()
        if (!list) return
        const moved = Math.hypot(carPos.x - (this._tunnelSyncX ?? Infinity), carPos.z - (this._tunnelSyncZ ?? 0))
        if (!(moved > 100) && this._terrainUniforms.uTunnelN.value === Math.min(24, list.length)) return
        this._tunnelSyncX = carPos.x; this._tunnelSyncZ = carPos.z
        const sel = list.length > 24
            ? [...list].sort((a, b) => ((a.x - carPos.x) ** 2 + (a.z - carPos.z) ** 2) - ((b.x - carPos.x) ** 2 + (b.z - carPos.z) ** 2)).slice(0, 24)
            : list
        const posArr = this._terrainUniforms.uTunnelPos.value
        const axArr  = this._terrainUniforms.uTunnelAxis.value
        const bendArr = this._terrainUniforms.uTunnelBend.value
        for (let i = 0; i < sel.length; i++) {
            posArr[i].set(sel[i].x, sel[i].y, sel[i].z, sel[i].r)
            axArr[i].set(sel[i].ax, sel[i].ay, sel[i].az, TUNNEL_CUT_LEN)
            bendArr[i].set(sel[i].bend.x, sel[i].bend.y, sel[i].bend.z)
        }
        this._terrainUniforms.uTunnelN.value = sel.length
    }

    /**
     * Update chunk ring and build pending geometries. Call once per render frame,
     * OUTSIDE the physics fixed-step accumulator (render rate only).
     *
     * @param {{x:number,z:number}} carPos stream centre (truck, or camera in free-cam)
     * @param {import('./stream-priority.js').StreamMotion|null} motion PERF-33: travel direction for
     *   near-then-ahead ordering (null ⇒ nearest-first)
     * @param {import('./stream-budget.js').StreamBudget|null} budget PERF-33: the shared per-frame
     *   streaming budget (terrain spends first); null ⇒ this system's own ceilings only (headless)
     */
    update(carPos, motion = null, budget = null) {
        // Streaming paused (FEAT-31 testing lab) — no-op to prevent chunk ring changes while there.
        if (this._enabled === false) return
        this._motion = motion
        this._budget = budget
        this._syncTunnelUniforms(carPos)
        const { cx: ccx, cz: ccz } = this._worldToChunk(carPos.x, carPos.z)
        this._lastCcx = ccx; this._lastCcz = ccz   // isRingSettled() asks about the ring the LAST update built
        let _pt = performance.now()
        this._updateChunkRing(ccx, ccz)
        perfAdd('terrain.updateChunkRing', performance.now() - _pt)   // includes dispatch-path carve + re-carve pass
        _pt = performance.now()
        this._flushPendingQueue(ccx, ccz)
        perfAdd('terrain.flushPendingQueue', performance.now() - _pt) // mesh build (geometry+carve+normals+colors)
        this._updateFar(ccx, ccz)   // PERF-59
        // PERF-13: initial-fill burst ends once every chunk of the VISIBLE ring is built — from then
        // on the strict per-frame budgets own the frame (hitches only matter once the player can see).
        // The warm margin is left out: it exists to be built before it is seen, not to hold the burst.
        if (!this._initialFillDone) {
            const r = this._ringRadius
            let full = true
            for (let dx = -r; dx <= r && full; dx++) for (let dz = -r; dz <= r; dz++) {
                if (!this._chunkMap.has(this._chunkKey(ccx + dx, ccz + dz))) { full = false; break }
            }
            if (full) this._initialFillDone = true
        }
    }

    /**
     * Re-initialize the Worker and main-thread noise closures for a new world seed / params.
     * Sends {type:'init', worldSeed, params} to the Worker; builds three seeded noise closures
     * on the main thread so analyticHeight/analyticNormal are immediately available.
     *
     * @param {number} worldSeed - Unsigned 32-bit seed.
     * @param {object} params    - Terrain params object (same as constructor).
     */
    reinitWorker(worldSeed, params) {
        this._worldSeed = worldSeed
        this._params    = params

        // Main-thread noise closures — the same makeTerrainNoise the Worker calls on 'init'.
        const noise = makeTerrainNoise(worldSeed)
        this._noiseCoarse   = noise.noiseCoarse
        this._noiseFine     = noise.noiseFine
        this._noiseRegional = noise.noiseRegional

        // Send init to Worker — Worker reinitializes its own three noise closures.
        // Pass ONLY the structured-cloneable terrain-layer fields. The live params object
        // accumulates non-cloneable runtime scratch (e.g. main.js attaches a _rotateVector
        // function and typed-array suspension buffers). Cloning the whole object throws a
        // DataCloneError, which silently aborts the regenerate before rebuildAllChunksFromWorker
        // runs — freezing the visible mesh while physics (reads params locally, no clone)
        const workerParams = Object.fromEntries(HEIGHT_PARAM_KEYS.map((k) => [k, params[k]]))
        // PERF-19.2: reinit ALL pool workers so a seed/param change re-seeds every worker's noise.
        for (const w of this._workers) w.postMessage({ type: 'init', worldSeed, params: workerParams })
    }

    /**
     * Attach the RoadSystem reference so analyticHeight/_flushPendingQueue can apply
     * the road carve (SURF-04/SURF-05). Must be called after both TerrainSystem and
     * RoadSystem are constructed (main.js wires them up).
     *
     * @param {object|null} roadSystem — RoadSystem instance, or null to detach.
     */
    setRoadSystem(roadSystem) {
        this._roadSystem = roadSystem ?? null
    }

    /**
     * FEAT-18: attach the stream-channel carve sampler (main.js injects it over WaterSystem —
     * terrain.js never imports water.js, same decoupling as the road carve's setRoadSystem).
     * The carve is blended MAIN-THREAD ONLY — the Worker returns raw heights and never sees it.
     *
     * THE height composition (CAUSEWAY, 2026-07-16 — MESH and PHYSICS are now IDENTICAL):
     *     hStream = raw + sw·(bedY − raw)          stream channel cuts RAW terrain
     *     surface = hStream + bw·(gradeY − hStream) road carve fills the cut back to gradeY,
     *                                               un-suppressed, in the three chunk-Y
     *                                               writers (_composeCarvedY) AND
     *                                               analyticHeight (physics)
     * At a crossing the road embankment fills the channel to grade, forming a continuous causeway;
     * the stream is culverted under it (the water ribbon is suppressed over the crossing by BUG-33)
     * and resumes on the far side. The road RIBBON mesh seats on the filled terrain like everywhere
     * else — no floating deck, no raw channel-wall notch. Replaced the old (1−sw) notch-and-bridge
     * composition, which left the road embankment un-graded inside the channel (a dark vertical cut
     * at the deck edges).
     *
     * @param {object|null} waterCarve — { streamsNear(x0,z0,x1,z1)→streams,
     *   sampleAt(x,z,streams?,raw?)→{blendW,bedY} } (bedY + raw WORLD-space), or null to detach.
     */
    setWaterCarve(waterCarve) {
        this._waterCarve = waterCarve ?? null
    }

    /**
     * FEAT-48: attach the engine terrain-collider mirror (TerrainPhysics). Every chunk Y write
     * (build / recarve / amplitude rebuild) re-syncs its collider; dispose paths drop it —
     * MESH == PHYSICS holds through carve updates by construction. Late registration is fine:
     * chunks already built are synced immediately here.
     */
    setPhysicsHook(hook) {
        this._physicsHook = hook ?? null
        if (hook) {
            const N = GRID_SAMPLES, S = CHUNK_SIZE
            for (const [key, chunk] of this._chunkMap) {
                const ci = key.indexOf(',')
                hook.syncChunk(key, +key.slice(0, ci), +key.slice(ci + 1), chunk.mesh.geometry.attributes.position, N, S)
            }
        }
    }

    /**
     * BUG-132: `fn(cx, cz)` runs when a re-carve CHANGES a live chunk's ground (its carve table differs
     * from the one it replaces). Props are seated on analyticHeight when their chunk scatters, and a
     * positional adopt re-carves ground under props that already stand: seed 19's portal cutting left
     * its hillside rocks 5–14 m in the air. main.js releases the props standing on it (PropSystem.releaseGround);
     * they re-scatter on the new ground. Every recarveInPlace caller goes through here, so none can strand a prop.
     */
    setRecarveHook(fn) {
        this._onRecarve = fn ?? null
    }

    /**
     * Re-carve live chunks IN PLACE, keeping their meshes, colliders and raw heights. Use it when
     * the carve INPUTS changed but the seed did not: a newly adopted road network, or pads handed
     * to the carve. rebuildAllChunksFromWorker is for a new seed, where the heights themselves change.
     *
     * The difference matters behind story entry. Disposing the ring put the player on ZERO chunks and
     * ZERO ground colliders for the whole refill (0.8 s at 1×, 4 s at 4×-throttled CPU, measured
     * 2026-09-22), and paid the worker round-trip for heights that were already in memory. Here the
     * old ground stays on screen and on the collider until each chunk's new carve lands.
     *
     * Pads never bump roadGeneration (road.js setPoiPads: by design, so the route caches survive),
     * so the generation check in the re-carve pass cannot see them. That is why this marks chunks
     * stale EXPLICITLY (chunk.carveStale) rather than faking a generation.
     *
     * @param {Array<{x:number,z:number,reach:number}>|null} regions — only chunks a region's disc
     *   touches are re-carved (same overlap test _carveTableGen uses for pads). null ⇒ every chunk.
     * @param {{burst?:boolean}} [opts] — burst:false drains at the normal driving budget instead of
     *   the loading-screen burst (BUG-76: a positional adopt re-carves the chunks it re-shaped while
     *   the player is driving, where a burst would hitch).
     */
    recarveInPlace(regions = null, { burst = true } = {}) {
        const S = CHUNK_SIZE, cell = S / (GRID_SAMPLES - 1)
        const touches = (cx, cz) => {
            if (!regions) return true
            const x0 = cx * S, z0 = cz * S
            for (const r of regions) {
                const px = Math.max(x0, Math.min(x0 + S, r.x)), pz = Math.max(z0, Math.min(z0 + S, r.z))
                if (Math.hypot(r.x - px, r.z - pz) <= r.reach + cell) return true
            }
            return false
        }
        let marked = 0
        for (const [key, chunk] of this._chunkMap) {
            const ci = key.indexOf(',')
            if (touches(+key.slice(0, ci), +key.slice(ci + 1))) { chunk.carveStale = true; marked++ }
        }
        // A chunk mid-carve captured the OLD inputs (pad list, spline samples) when its generator was
        // made — restart it. Queued chunks have not started, so they will read the new inputs anyway.
        const job = this._activeBuild
        if (job && touches(job.cx, job.cz)) {
            job.gen = this._carveTableGen(job.cx, job.cz, job.heights)
            job.carveData = undefined   // PERF-50: a finished carve waiting on its stage 2 is stale too
            job.covered = this._roadCoversChunk(job.cx, job.cz)   // S-40: coverage at the carve's (re)start
        }
        const rj = this._activeRecarve   // PERF-33: same for a re-carve in flight
        if (rj && touches(rj.cx, rj.cz)) {
            rj.gen = this._carveTableGen(rj.cx, rj.cz, this._chunkMap.get(rj.key).heights)
            rj.carveData = undefined
            rj.covered = this._roadCoversChunk(rj.cx, rj.cz)
        }
        // Behind a loading screen nobody sees a hitch, so spend the burst budget on these (the same
        // reasoning as PERF-13's initial fill). Cleared by the re-carve pass once nothing is stale.
        if (marked && burst) this._recarveBurst = true
        return marked
    }

    /**
     * PERF-33: chunk (cx, cz) is built AND carved against the current road inputs — the per-chunk test
     * isRingSettled() applies to the whole visible ring. The freeze guard uses isChunkDrivable() instead.
     */
    isChunkReady(cx, cz) {
        const chunk = this._chunkMap.get(this._chunkKey(cx, cz))
        if (!chunk || chunk.carveStale) return false
        if (!this._roadSystem) return true
        return chunk.builtRoadGeneration === this._roadSystem.roadGeneration()
            && chunk.builtRoadCovered === this._roadCoversChunk(cx, cz)
    }

    /**
     * PERF-33 freeze guard: chunk (cx, cz) has ground the truck can drive on. Looser than isChunkReady:
     * a chunk queued for a re-carve IN PLACE (carveStale, or a generation bump) keeps its mesh and
     * heightfield until the new carve swaps in, so it is still ground. Holding for it froze the sim
     * mid-descent (capture 2026-10-05, seed 381142870): a positional adopt split the run under the
     * truck at a new T, the run-keyed diff dirtied its whole length — road Y unchanged to the mm — and
     * the guard paused until the truck's own chunk re-carved. The coverage stamp still counts: a
     * chunk carved before the network reached it has no road cut at all.
     */
    isChunkDrivable(cx, cz) {
        const chunk = this._chunkMap.get(this._chunkKey(cx, cz))
        if (!chunk) return false
        return !this._roadSystem || chunk.builtRoadCovered === this._roadCoversChunk(cx, cz)
    }

    /**
     * True when the VISIBLE ring around the last update's center is fully built and carved against
     * the current inputs — the moment a loading screen can hand the world over. The warm margin is
     * left out on purpose: it exists to be built before it is seen, not to hold the handover.
     */
    isRingSettled() {
        if (this._lastCcx === undefined || this._activeBuild || this._activeRecarve) return false
        const r = this._ringRadius
        for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
            if (!this.isChunkReady(this._lastCcx + dx, this._lastCcz + dz)) return false
        }
        return true
    }

    /** How many chunks of that ring are ready: moves while a load gets anywhere (main.js _loadProgress). */
    ringReady() {
        if (this._lastCcx === undefined) return 0
        const r = this._ringRadius
        let n = 0
        for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) n += this.isChunkReady(this._lastCcx + dx, this._lastCcz + dz)
        return n
    }

    /** PERF-33: deadline for `capMs` of work — capped by the shared frame budget when one is wired. */
    _deadline(capMs) {
        return this._budget ? this._budget.deadline(capMs) : performance.now() + capMs
    }

    /** PERF-33: true while terrain is filling (initial fill / post-jump refill / behind-a-load recarve) —
     *  the frame loop lifts the shared budget to FILL for these, the moments a hitch is allowed. */
    isFilling() {
        return !this._initialFillDone || this._recarveBurst === true
    }

    /**
     * PERF-33: the stream center JUMPED (teleport, spawn, free-cam placement). The backlog for the old
     * spot is dropped lazily and ONLY where it is out of range — _flushPendingQueue discards replies and
     * an active carve outside the keep ring, and the in-flight cap bounds what a Worker still owes —
     * so work a spawn warm already queued AT the destination survives. What this adds is the refill
     * budget: the initial-fill burst, since the player is at the edge of generation by definition,
     * which is where a hitch is allowed.
     */
    onStreamJump() {
        this._initialFillDone = false
    }

    /**
     * Path B rebuild: dispose ALL built chunk meshes, clear all state, re-request ring
     * on the next update() call. Use after seed/coarse-param changes.
     * The _pendingWorker race-fix ordering is preserved: _pendingWorker is cleared here
     * so all keys are releasable, and the next update() will re-request the ring cleanly.
     */
    rebuildAllChunksFromWorker() {
        // Dispose all built chunk meshes and remove from scene
        for (const [, chunk] of this._chunkMap) {
            this._scene.remove(chunk.mesh)
            this._releaseChunkGeometry(chunk.mesh.geometry)  // PERF-05: recycle for the imminent re-stream
        }
        this._chunkMap.clear()
        this._physicsHook?.clear()      // FEAT-48: full regen drops every engine terrain collider
        this._initialFillDone = false   // PERF-13: a full regen is a load — burst the refill too
        this._epoch++                   // PERF-33: in-flight replies were generated for the old seed — drop them

        // Clear pending state — Worker will process new generate requests after reinit
        this._pendingWorker.clear()
        this._pendingQueue.length = 0
        this._activeBuild = null   // PERF-26: its chunk was just disposed — drop the half-built carve
        this._activeRecarve = null // PERF-33: likewise a half-built re-carve
    }

    /**
     * PERF-05: acquire a chunk geometry. The X/Z grid layout, UVs, and index buffer are identical for
     * every chunk (the chunk's world position lives on the mesh, not the geometry), so an evicted chunk's
     * geometry is reusable as-is — the build loop overwrites position.Y, then _computeGridNormals and
     * _writeChunkVertexColors overwrite the normal + color attributes. Pulling from the pool avoids a
     * fresh PlaneGeometry allocation + rotateX + the eventual GC pause every chunk (the non-deterministic
     * cost that surfaces as random hitches on slow hardware). Index + UV buffers are also never re-uploaded.
     * @private
     */
    _acquireChunkGeometry() {
        const pooled = this._geomPool.pop()
        if (pooled) return pooled
        const geom = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, GRID_SAMPLES - 1, GRID_SAMPLES - 1)
        geom.rotateX(-Math.PI / 2)  // XY plane → XZ (Three.js Y-up); baked once, never re-applied on reuse
        return geom
    }

    /**
     * PERF-05: return an evicted chunk geometry to the pool for reuse (replaces the former per-eviction
     * geometry.dispose()). Only geometries removed from the scene and about to leave _chunkMap are passed
     * here, so a live geometry can never enter the pool. Over the cap → dispose, so a full-ring regen
     * burst can't grow the pool without bound.
     * @private
     */
    _releaseChunkGeometry(geom) {
        if (this._geomPool.length < GEOM_POOL_MAX) this._geomPool.push(geom)
        else geom.dispose()
    }

    /**
     * Sample terrain height at world-space (wx, wz) with NO carve hook applied.
     * Returns exactly the `raw` value from analyticHeight — height() — but
     * skips the _sampleCarveWorld blend entirely. The carve-free height every consumer that must
     * not double-count the carve reads: the water system, the headless harness, and the pond /
     * stream gates. (It was introduced as the CR-04 fix for the D-06 design-grade smoother, which
     * baked crown/camber/pothole in and re-added them downstream; that smoother is gone.)
     *
     * Main-thread only: the Worker returns raw heights and applies no carve blend.
     *
     * @param {number} wx - World X coordinate.
     * @param {number} wz - World Z coordinate.
     * @returns {number} Raw (carve-free) terrain height in meters.
     */
    rawHeightWorld(wx, wz) {
        if (!this._noiseCoarse) throw new Error('rawHeightWorld called before reinitWorker — call-order bug')
        return height(wx, wz, this._noiseCoarse, this._noiseFine, this._noiseRegional, this._params)
    }

    /**
     * Sample the CARVED terrain height at world-space (wx, wz) analytically: the Worker's
     * three-layer formula, then the road/pad carve blend. Never returns 0 for
     * unloaded chunks — it does not read chunk data (fixes the chunk-seam gap, RESEARCH §Pitfall 6).
     *
     * @param {number} wx - World X coordinate.
     * @param {number} wz - World Z coordinate.
     * @returns {number} Height in meters.
     */
    // nrHint (optional): a precomputed roadSystem.carveHint(wx,wz) result, threaded through so a tight
    // cluster of samples (analyticNormal's ±0.5 m offsets, queryContacts' height+normal for one wheel)
    // shares ONE road tile-scan instead of re-querying per call. undefined = query internally (legacy).
    // queryY (optional): the querying probe's own world Y. Only physics contact queries pass it —
    // inside a FEAT-40 bore span it disambiguates the two stacked surfaces (bore floor vs the raw
    // hill overhead). Callers without a Y (props, camera, map) always get the terrain skin.
    // out (optional): receives out.blendW, the road-carve blend this height was composed with (0 =
    // no road) — the water ribbons' BUG-33 road test reads it from the SAME _sampleCarveWorld call.
    analyticHeight(wx, wz, nrHint, queryY, out) {
        // Precondition: reinitWorker (called synchronously in the constructor) must have built
        // the noise closures. Throw rather than silently returning 0 — a 0 here would seat the
        // truck at sea level inside the terrain and violate the "never returns 0" contract (WR-07).
        if (!this._noiseCoarse) throw new Error('analyticHeight called before reinitWorker — call-order bug')
        const raw = height(wx, wz, this._noiseCoarse, this._noiseFine, this._noiseRegional, this._params)

        // FEAT-18: stream channel carve of the RAW terrain (see setWaterCarve for the composition).
        let hs = raw
        if (this._waterCarve) {
            const s = this._waterCarve.sampleAt(wx, wz, undefined, raw)
            if (s.blendW > 1e-6) hs = raw + s.blendW * (s.bedY - raw)
        }

        // Phase 9 carve hook (SURF-04): blend road design grade into terrain height at on-road positions.
        // The same blend the mesh writers apply (_composeCarvedY) — MESH == PHYSICS.
        // rawAmp is passed to _sampleCarveWorld to avoid re-calling analyticHeight (infinite recursion).
        // FEAT-18 CAUSEWAY: the road carve fills the stream-carved terrain back to gradeY, un-suppressed
        // — at a crossing the road core pulls the surface to gradeY (a filled embankment causeway; the
        // channel holds off-road, and the blend is smooth between). MESH == PHYSICS: the terrain mesh
        // (_composeCarvedY) uses this same un-suppressed blend, so the ribbon deck seats
        // on the filled terrain and collision agrees with the rendered surface.
        // FEAT-40: queryY threads into the road resolve — inside a bore span the road only owns
        // below-apex probes; above-apex or Y-less queries fall through to a neighboring surface
        // run or raw terrain (the hill overhead) inside _sampleCarveWorld.
        if (out) out.blendW = 0
        if (this._roadSystem) {
            const c = this._roadSystem._sampleCarveWorld(wx, wz, raw, nrHint, queryY)
            if (out && c) out.blendW = c.blendW
            if (c && c.blendW > 1e-6) return hs + c.blendW * (c.gradeY - hs)
        }
        return hs
    }

    /**
     * Compute terrain surface normal at world-space (wx, wz) using central-difference
     * over analyticHeight. Returns a plain {x, y, z} unit normal.
     * Built on analyticHeight so normal and height are always consistent.
     *
     * @param {number} wx - World X coordinate.
     * @param {number} wz - World Z coordinate.
     * @returns {{ x: number, y: number, z: number }} Unit normal pointing away from surface.
     */
    analyticNormal(wx, wz, nrHint, queryY) {
        const EPS = 0.5
        // PERF (contact path): find the road run ONCE (at the center) and reuse it for all 4 offsets,
        // collapsing ~5 road queries/wheel-contact → 1. The offsets project onto this run, so the
        // finite difference still captures grade + crown/camber accurately (sub-mm projection error
        // over ±0.5 m). When called WITHOUT a hint, derive one here so any normal-only caller benefits.
        const hint = (nrHint !== undefined) ? nrHint
            : (this._roadSystem ? this._roadSystem.carveHint(wx, wz) : null)
        const hL  = this.analyticHeight(wx - EPS, wz, hint, queryY)
        const hR  = this.analyticHeight(wx + EPS, wz, hint, queryY)
        const hD  = this.analyticHeight(wx,       wz - EPS, hint, queryY)
        const hU  = this.analyticHeight(wx,       wz + EPS, hint, queryY)
        const nx  = -(hR - hL) / (2 * EPS)
        const ny  = 1
        const nz  = -(hU - hD) / (2 * EPS)
        const len = Math.sqrt(nx*nx + ny*ny + nz*nz)
        return { x: nx/len, y: ny/len, z: nz/len }
    }

    // ── Private methods ────────────────────────────────────────────────────

    /**
     * Convert chunk grid coordinates to a string key.
     * @private
     */
    _chunkKey(cx, cz) {
        return `${cx},${cz}`
    }

    /**
     * Convert world coordinates to chunk grid coordinates.
     * @private
     */
    _worldToChunk(wx, wz) {
        return {
            cx: Math.floor(wx / CHUNK_SIZE),
            cz: Math.floor(wz / CHUNK_SIZE)
        }
    }

    /**
     * Update the chunk ring (visible ring + warm margin) around the car's current chunk.
     * Disposes out-of-ring chunks (geometry only — material is shared).
     * Requests new in-ring chunks from the worker if not already loaded/pending.
     *
     * @param {number} ccx - Car's current chunk X.
     * @param {number} ccz - Car's current chunk Z.
     * @private
     */
    _updateChunkRing(ccx, ccz) {
        const ringRadius  = this._ringRadius
        const buildRadius = ringRadius + this._warmMargin   // Phase 3: generate one warm ring beyond visible

        // T-06-03 + PERF-02 hysteresis: dispose a chunk only once it falls OUTSIDE ring+keepMargin
        // (Chebyshev distance), not the instant it leaves the build ring. Without the margin, idling
        // on a chunk boundary dispose↔rebuilds the edge row every frame (a stutter that feels random).
        const keepRadius = buildRadius + RING_KEEP_MARGIN
        // PERF-59: the live far ring's hole, and a pending one's, stay built (_updateFar): ≤ 2 extra squares of chunks.
        const far = this._far, live = !!far.mesh, req = far.pending && far.reqHx !== undefined
        for (const [key, chunk] of this._chunkMap) {
            if (Math.max(Math.abs(chunk.cx - ccx), Math.abs(chunk.cz - ccz)) > keepRadius
                && !(live && Math.max(Math.abs(chunk.cx - far.hx), Math.abs(chunk.cz - far.hz)) <= buildRadius)
                && !(req && Math.max(Math.abs(chunk.cx - far.reqHx), Math.abs(chunk.cz - far.reqHz)) <= buildRadius)) {
                this._scene.remove(chunk.mesh)
                this._releaseChunkGeometry(chunk.mesh.geometry)  // PERF-05: recycle (was T-06-03 dispose)
                this._chunkMap.delete(key)
                this._physicsHook?.disposeChunk(key)             // FEAT-48: drop the engine collider with the mesh
            }
        }

        // D1 (plan 09-19): version-mismatch re-carve pass (fixes bug #6 — slider-no-rebuild-carve).
        // Any live chunk whose builtRoadGeneration differs from the current road generation was
        // carved against an old route (e.g. after maxGrade slider re-routes). Re-build its carve
        // table on the main thread and re-apply the blend to the existing mesh Y positions.
        // This is an in-place recarve — no worker round-trip; no new geometry allocation needed
        // because GRID_SAMPLES and CHUNK_SIZE are fixed, and chunk.heights holds the raw heights.
        // Frame-spread: cap re-carves at MAX_BUILDS_PER_FRAME per ring-sync tick (same discipline
        // as _flushPendingQueue) so a sudden re-route doesn't spike the main thread.
        // The carve never enters the Worker — it is a post-read main-thread blend.
        if (this._roadSystem) {
            const currentRoadGen = this._roadSystem.roadGeneration()
            // recarveInPlace() arms a burst behind a loading screen (story entry); the BUG-76 adopt
            // reconciliation calls it with burst:false and drains at the driving budget below.
            const burst = this._recarveBurst === true
            const recarveDeadline = this._deadline(burst ? 16 : BUILD_MS_BUDGET)   // PERF-02: time-slice, not fixed count
            const maxRecarves = burst ? 8 : MAX_BUILDS_PER_FRAME
            let recarved = 0, anyStale = false
            // Two independent reasons a live chunk's carve is stale:
            //   (a) the road CHANGED SHAPE under it   → generation differs (param re-route);
            //   (b) the road ARRIVED over it          → it was carved outside network coverage
            //       and the window has since grown to include it. A 'move' adopt deliberately
            //       does not bump the generation, so (a) cannot see this — which left a
            //       teleport destination permanently uncarved (deck in the air, no ribbon)
            //       until the chunk happened to be evicted and re-streamed.
            //   (c) the road MOVED under it on a positional adopt (BUG-76) → carveStale, set by
            //       recarveInPlace() from RoadSystem's adopt diff.
            // PERF-33: collect first, then recarve near-then-ahead (was _chunkMap insertion order,
            // i.e. oldest chunk first — often the one about to be evicted behind the truck).
            const stale = []
            for (const [key, chunk] of this._chunkMap) {
                const { cx, cz } = chunk
                const covered = this._roadCoversChunk(cx, cz)
                if (chunk.builtRoadGeneration === currentRoadGen && chunk.builtRoadCovered === covered && !chunk.carveStale) continue
                stale.push({ key, chunk, cx, cz, covered, score: streamScore(cx - ccx, cz - ccz, this._motion) })
            }
            stale.sort((a, b) => a.score - b.score)
            // PERF-33: SLICED re-carve — the same resumable _carveTableGen the new-chunk build uses
            // (PERF-26). The whole-table _buildCarveTable call here was the one unsliced carve left on
            // the main thread: 25–42 ms per chunk at cpu×4, fired on every adopt that moved coverage.
            // One chunk is carried across frames in _activeRecarve; the first slice each frame is free
            // (so it always progresses), the rest runs to the shared deadline.
            const byKey = stale.length || this._activeRecarve ? new Map(stale.map((e) => [e.key, e])) : _NO_STALE   // PERF-56 WORLD-07: nothing stale, nothing in flight → no Map (the loop breaks at once)
            let first = true
            while (recarved < maxRecarves) {
                let job = this._activeRecarve
                if (job && (!this._chunkMap.has(job.key) || !byKey.has(job.key))) job = this._activeRecarve = null   // evicted, or no longer stale
                if (!job) {
                    const next = stale.find((e) => !e.done)
                    if (!next || (!first && performance.now() >= recarveDeadline)) { if (next) anyStale = true; break }
                    next.done = true
                    job = this._activeRecarve = {
                        key: next.key, cx: next.cx, cz: next.cz, covered: next.covered,
                        roadGen: currentRoadGen, gen: this._carveTableGen(next.cx, next.cz, next.chunk.heights),
                    }
                } else {
                    const e = byKey.get(job.key); if (e) e.done = true
                    // A re-route landing mid-carve would splice two road generations into one table.
                    if (job.roadGen !== currentRoadGen) {
                        job.gen = this._carveTableGen(job.cx, job.cz, this._chunkMap.get(job.key).heights)
                        job.carveData = undefined
                        job.roadGen = currentRoadGen
                        job.covered = this._roadCoversChunk(job.cx, job.cz)
                    }
                }
                first = false
                if (job.carveData === undefined) {
                    let r = job.gen.next()                       // always advance one slice
                    while (!r.done && performance.now() < recarveDeadline) r = job.gen.next()
                    if (!r.done) { anyStale = true; break }      // budget spent mid-chunk — resume next frame
                    job.carveData = r.value
                    // PERF-50 (QUAL-40 WORLD-02): the slice that finished the carve usually lands AT the deadline —
                    // the finishing writes below wait a frame instead of stacking on it (burst: straight through).
                    if (!burst && performance.now() >= recarveDeadline) { anyStale = true; break }
                }
                this._activeRecarve = null
                const { key, cx, cz, covered } = job
                const chunk = this._chunkMap.get(key)
                const newCarveData = job.carveData
                // Re-apply heights + carve blend to the mesh Y positions (same formula as _flushPendingQueue).
                // FEAT-18: chunk.streamData is reused as-is — streams are a pure fn of (seed, water
                // params), independent of the road generation this pass reconciles.
                const N   = GRID_SAMPLES
                const pos = chunk.mesh.geometry.attributes.position
                for (let i = 0; i < N * N; i++) {
                    pos.setY(i, this._composeCarvedY(chunk.heights[i], newCarveData, chunk.streamData, i))
                }
                pos.needsUpdate = true
                perfEvent('terrain.recarve')   // PERF-26: full-grid Y rewrite + re-upload of a LIVE chunk
                chunk.mesh.geometry.computeBoundingSphere()  // PERF-05 pooling fix: keep frustum-cull bounds in sync with re-carved Y
                this._computeGridNormals(chunk.mesh.geometry, cx, cz)  // PERF-03: grid-FD normals (BUG-75: border rows need the chunk coords)
                this._writeChunkVertexColors(chunk.mesh.geometry, newCarveData, chunk.heights, chunk.localMean, chunk.cx, chunk.cz)
                if (this._onRecarve && !_sameCarve(chunk.carveData, newCarveData)) this._onRecarve(cx, cz)   // BUG-132
                // Stamp the inputs this carve was BUILT against (generation + coverage at its start), so a
                // change that landed while it was in flight is still seen as stale by the next pass.
                chunk.carveData = newCarveData ?? null
                chunk.builtRoadGeneration = job.roadGen
                chunk.builtRoadCovered = covered
                chunk.carveStale = false
                this._physicsHook?.syncChunk(key, cx, cz, pos, N, CHUNK_SIZE)  // FEAT-48: recarved Y ⇒ rebuild collider
                recarved++
            }
            // A full pass that recarved nothing ⇒ nothing is stale any more: disarm the burst.
            if (burst && recarved === 0 && !anyStale) this._recarveBurst = false
        }

        // Request new chunks not yet loaded or pending.
        // PERF-03 #0: send a bare generate — the Worker returns RAW heights and never sees the carve;
        // _flushPendingQueue owns the single carve-table build and applies the blend on the main thread.
        // PERF-02: request missing chunks NEAREST-FIRST, budgeted per frame. The worker processes
        // `generate` messages FIFO, so posting nearest-first makes replies (and thus the build queue)
        // arrive nearest-first → the area under/ahead of the truck fills before the periphery (no
        // visible hole where it matters). Remaining chunks ride the next tick — _pendingWorker dedups,
        // so no extra bookkeeping. MAX_REQUESTS_PER_FRAME bounds the postMessage flood at large rings.
        // S-38: once a scan finds nothing missing, every key of this ring is built or pending, and
        // only a move, a radius change or a full regen (epoch) can open a hole — skip the scan
        // (a (2·buildRadius+1)² key build + lookups per frame) until one of them changes.
        const scan = this._ringScan
        if (scan.done && scan.cx === ccx && scan.cz === ccz && scan.r === buildRadius && scan.epoch === this._epoch) return
        const missing = []
        for (let dx = -buildRadius; dx <= buildRadius; dx++) {
            for (let dz = -buildRadius; dz <= buildRadius; dz++) {
                const cx = ccx + dx, cz = ccz + dz, key = this._chunkKey(cx, cz)
                if (!this._chunkMap.has(key) && !this._pendingWorker.has(key)) {
                    missing.push({ key, cx, cz, score: streamScore(dx, dz, this._motion) })
                }
            }
        }
        scan.cx = ccx; scan.cz = ccz; scan.r = buildRadius; scan.epoch = this._epoch; scan.done = missing.length === 0
        missing.sort((a, b) => a.score - b.score)   // PERF-33: near-then-ahead (was nearest-first)
        // PERF-19.2: scale the per-frame dispatch budget with the pool size so N workers stay fed
        // (an 8/frame cap would leave a 3-worker pool starved — dispatch, not generation, would
        // become the limiter). ×1 for the single-worker fallback = the old PERF-02 behavior.
        // PERF-33: plus an IN-FLIGHT cap. A posted request cannot be recalled, so everything queued
        // inside a Worker is work a teleport or a turn has to wait behind; keeping only a few per
        // Worker keeps that backlog short and lets the ordering above re-decide every frame.
        const inFlightRoom = MAX_IN_FLIGHT_PER_WORKER * this._workers.length - this._inFlight
        const reqBudget = Math.max(0, Math.min(missing.length, MAX_REQUESTS_PER_FRAME * this._workers.length, inFlightRoom))
        // PERF-19.2: round-robin the nearest-first requests across the worker pool so N chunks
        // generate concurrently. Nearest-first ordering is preserved in aggregate (adjacent chunks
        // land on different workers and finish in ~parallel); _flushPendingQueue re-sorts on drain.
        for (let i = 0; i < reqBudget; i++) {
            const { key, cx, cz } = missing[i]
            this._pendingWorker.add(key)
            const w = this._workers[this._rrCursor]
            this._rrCursor = (this._rrCursor + 1) % this._workers.length
            w.postMessage({ type: 'generate', cx, cz, key, epoch: this._epoch })
            this._inFlight++
        }
    }

    /**
     * Path A: RECOLOR every built chunk in place — the Terrain Look palette / biome sliders
     * (debug.js _recolor). Only colors move: the shader palette (_syncSurfacePalette) and each
     * chunk's vertex colors + surface weights. Y, normals and colliders are untouched (nothing a
     * recolor slider reads changes them). The meadow radius (terrainRelRadius) is one of those
     * sliders, so the cached local-mean grid is recomputed here.
     */
    rebuildAllChunks() {
        this._syncSurfacePalette()
        this._far.wantLook++   // PERF-59: the far ring re-colours too (re-requested; the old one stays until it lands)
        for (const chunk of this._chunkMap.values()) {
            chunk.localMean = this._localMeanGrid(chunk.cx, chunk.cz)
            this._writeChunkVertexColors(chunk.mesh.geometry, chunk.carveData, chunk.heights, chunk.localMean, chunk.cx, chunk.cz)
        }
    }

    /**
     * FEAT-18: per-chunk stream-channel table — the stream analogue of _buildCarveTable.
     * Layout Float32Array [sw_0, bedY_0, sw_1, bedY_1, ...] (row-major, index = zi*N + xi).
     * bedY is world-space, like carveData's gradeY. null when no water
     * is wired or no stream channel touches the chunk (the common case — cheap bbox reject).
     * Pure fn of (cx, cz, waterSystem) → window-invariant. @private
     */
    _buildStreamTable(cx, cz, rawHeights) {
        if (!this._waterCarve) return null
        const N = GRID_SAMPLES, S = CHUNK_SIZE, cell = S / (N - 1)
        const ox = cx * S, oz = cz * S
        // m — must cover the widest channel + bank so any channel reaching into the chunk is
        // fetched. FEAT-24 widths are slope-scaled, so the bound comes from the injected hook
        // (main.js computes it from the water params); 16 covers the pre-FEAT-24 defaults.
        const PAD = Math.max(16, this._waterCarve.maxReach ? this._waterCarve.maxReach() : 0)
        const streams = this._waterCarve.streamsNear(ox - PAD, oz - PAD, ox + S + PAD, oz + S + PAD)
        if (!streams || streams.length === 0) return null
        const table = new Float32Array(N * N * 2)
        let touched = false
        for (let zi = 0; zi < N; zi++) {
            for (let xi = 0; xi < N; xi++) {
                const idx = zi * N + xi
                // raw world-space height — the multi-channel min-composition tie-breaker.
                const s = this._waterCarve.sampleAt(ox + xi * cell, oz + zi * cell, streams, rawHeights[idx])
                if (s.blendW > 1e-6) {
                    table[idx * 2] = s.blendW; table[idx * 2 + 1] = s.bedY
                    touched = true
                }
            }
        }
        return touched ? table : null
    }

    /**
     * FEAT-18: THE mesh vertex-height composition (see setWaterCarve for the derivation) — shared
     * by the three mesh Y-write loops (_flushPendingQueue, recarve, rebuildAllChunks) so they can
     * never drift. raw, streamData bedY and carveData gradeY are all world-space. @private
     *
     * CAUSEWAY (2026-07-16): the road carve is composed over the stream-carved terrain WITHOUT
     * suppression — where a road core covers a channel it fills the cut back to gradeY, forming a
     * continuous embankment causeway (the stream is culverted under the crossing; the water ribbon
     * is suppressed there by BUG-33). This makes MESH == PHYSICS (analyticHeight uses the same
     * un-suppressed blend), so the road ribbon deck seats on the terrain instead of floating over a
     * raw channel-wall notch. Replaced the old (1−sw) notch-and-bridge composition.
     */
    _composeCarvedY(raw, carveData, streamData, i) {
        let h = raw
        if (streamData) {
            const sw = streamData[i * 2]
            if (sw > 1e-6) h = raw + sw * (streamData[i * 2 + 1] - raw)
        }
        if (carveData) {
            const bw = carveData[i * 2]
            if (bw > 1e-6) h = h + bw * (carveData[i * 2 + 1] - h)
        }
        return h
    }

    /**
     * Does the road network reach this chunk? RoadSystem.networkCoversTile (corners + center, five
     * squared-distance tests) — runs once per live chunk per ring-sync tick, alongside the generation
     * check it complements. No road wired: nothing to wait for.
     */
    _roadCoversChunk(cx, cz) {
        return !this._roadSystem || this._roadSystem.networkCoversTile(cx, cz)
    }

    /**
     * Build the per-chunk carve table for chunk (cx, cz).
     * Returns a Float32Array(GRID_SAMPLES * GRID_SAMPLES * 2) with layout:
     *   [blendW_0, gradeY_0, blendW_1, gradeY_1, ...]  (row-major: index = zi*N + xi)
     * Returns null if no road system is attached or no road is within range of this chunk.
     *
     * The table is a pure function of (cx, cz, roadSystem, params) — never mutates chunk.heights.
     * Built on the main thread only (the carve never enters the Worker): once per new chunk in
     * _flushPendingQueue and again by the re-carve pass.
     *
     * SURF-05: carveData stored on the chunk is NEVER written into chunk.heights (post-read blend).
     * @private
     */
    // PERF-03 #1: `rawHeights` is the Worker's already-computed raw 65×65 noise grid for this
    // chunk (row-major). When provided, the per-vertex loop reuses rawHeights[zi*N+xi]
    // instead of re-evaluating the multi-octave `height()` noise — byte-identical (same fn, same inputs),
    // just not recomputed. Available now that the table is built in _flushPendingQueue (has the heights)
    // and the re-carve path (chunk.heights). Every caller passes it.
    _buildCarveTable(cx, cz, rawHeights) {
        // Reached through the prototype, not `this`: the headless gates and bench-worldgen call this
        // method as TerrainSystem.prototype._buildCarveTable.call(fakeThis, …) with a plain object
        // carrying only the fields the carve reads, so `this._carveTableGen` would be undefined.
        const gen = TerrainSystem.prototype._carveTableGen.call(this, cx, cz, rawHeights)
        let r; do { r = gen.next() } while (!r.done)
        return r.value
    }

    /**
     * PERF-26: the carve table, built in resumable row slices.
     *
     * This is the same code _buildCarveTable always ran — only the scheduling changed. The
     * per-vertex loop measured 16–25 ms per chunk on a fast machine and up to 118 ms under load,
     * against a 3 ms BUILD_MS_BUDGET that could not bind: _flushPendingQueue builds at least one
     * chunk per frame regardless of the deadline, and the chunk was an atomic unit. So every chunk
     * crossing cost 2–7 dropped frames. Yielding every CARVE_ROWS_PER_SLICE rows makes the unit
     * divisible, so the budget finally means something and a chunk fades in over a few frames
     * instead of stalling one.
     *
     * The rows are independent and every per-chunk input (spline samples, pad nodes, extent bounds)
     * is hoisted above the loop, so a slice boundary cannot change the result: the table is
     * byte-identical to the synchronous build. _buildCarveTable above drains it in one call and
     * keeps the exact signature the re-carve pass, the headless gates (which reach it through the
     * prototype) and bench-worldgen rely on.
     */
    *_carveTableGen(cx, cz, rawHeights) {
        if (!this._roadSystem) return null

        const N    = GRID_SAMPLES
        const S    = CHUNK_SIZE
        const cell = S / (N - 1)
        const p    = this._params

        const halfWidth       = p.roadHalfWidth      ?? 5
        const shoulderWidth   = p.roadShoulderWidth   ?? 2.5
        const fillSlope       = p.roadFillSlope       ?? 3.0
        const cutSlope        = p.roadCutSlope        ?? 1.0
        // QUAL-07: crown/camber/clearance fold + fill/cut toe + blend now live in the ONE shared
        // RoadSystem._carveCrossSection (the same fn physics uses). The per-vertex loop only RESOLVES
        // (signedLat, arcS) and calls it; crownHeight/clearanceMargin/maxEmbankmentToe/carveHalfWidth are
        // read inside that fn.

        // Maximum lateral extent to bother querying: ribbon + carve core + the capped embankment apron.
        // Mirrors the toe cap in _carveCrossSection (carveHalfWidth + maxEmbankmentToe +
        // DEEP_BANK_TOE_EXTRA, FEAT-40 deep banks) — the real bound on how far the fill/cut bank
        // spreads — so no carved vertex is ever missed by this early-reject. BUG-76: RoadSystem owns
        // the one definition, because the adopt diff sizes its dirty discs with the same number.
        const maxExt = this._roadSystem.carveReach()

        const originX = cx * S
        const originZ = cz * S

        // Junction-pad footprints (incl. the open-side back-arc bulb) are a first-class carve region that
        // can reach BEYOND the nearest road SAMPLE — the open sector has no ribbon nearby — so the
        // sample-distance skip (and the chunk early-rejects) would wrongly cull the pad rim. Collect pad
        // nodes (reach = ringMaxR + shoulder + maxToe) whose reach overlaps this chunk; a vertex within
        // one's reach is never skipped, and _junctionPadCarve (read from road.js's cached ring) covers it.
        // Same ring the pad MESH reads → mesh == collision on the whole footprint.
        // FEAT-46: padReachNodes() lists story-mode POI lay-by pads alongside the junction pads, for
        // exactly the same reason — a lay-by sits off the shoulder, so its rim is routinely beyond
        // the nearest road sample. Empty of POI entries in free roam and in every headless gate.
        const _padNodes = this._roadSystem.padReachNodes ? this._roadSystem.padReachNodes() : []
        const _chunkPad = []
        for (const nd of _padNodes) {
            const cxp = Math.max(originX, Math.min(originX + (N - 1) * cell, nd.x))
            const czp = Math.max(originZ, Math.min(originZ + (N - 1) * cell, nd.z))
            if (Math.hypot(nd.x - cxp, nd.z - czp) <= nd.reach + cell) _chunkPad.push(nd)
        }
        const _nearPad = (wx, wz) => {
            for (const nd of _chunkPad) { const r = nd.reach; if ((nd.x - wx) ** 2 + (nd.z - wz) ** 2 <= r * r) return true }
            return false
        }

        // Quick bounding-box check: does any road come within maxExt of this chunk?
        // (Runs ONCE per chunk — not the lag. The lag was per-vertex queryNearest below, now removed.)
        const chunkCX = originX + S * 0.5
        const chunkCZ = originZ + S * 0.5
        const queryRadius = maxExt + S * 0.71  // half-diagonal of chunk + maxExt
        const nearest = this._roadSystem.queryNearest(chunkCX, chunkCZ, queryRadius)
        if (!nearest && _chunkPad.length === 0) return null  // no road AND no pad near this chunk

        // ── Plan 09-16: Pre-sample spline points ONCE per chunk (SURF-04 perf fix) ──
        //
        // collectChunkSplinePoints performs the same tile-block scan as queryNearest but
        // samples every nearby spline at ~1.5 m arc intervals into a flat [x,y,z,...] array.
        // This is the SINGLE getPointAt site on the carve path — it runs outside the vertex
        // loop so the 4225-vertex inner loop never calls getPointAt or queryNearest.
        //
        // The search radius (queryRadius) is the same value used for the chunk early-reject
        // above, which already includes points slightly beyond the chunk edge.  This means
        // adjacent chunks share the same set of spline samples near their shared boundary →
        // continuous carved trough, no seam steps (SURF-05 continuity preserved).
        // QUAL-07: the samples are only a cheap per-vertex distance probe to SKIP the precise resolve
        // for vertices too far from any road. The actual surface comes from _resolveRoadSurface.
        const _ptC = performance.now()
        const samples = this._roadSystem.collectChunkSplinePoints(chunkCX, chunkCZ, queryRadius)
        // QUAL-16: append deg-2 connector centerline points so the per-vertex distance SKIP below doesn't
        // drop a connector's outer flank (far from every RUN sample) → its fill/cut bench gets carved
        // (mesh == collision; no wall at the asphalt edge). Same stride-3 layout as the run samples.
        const _connSamples = this._roadSystem.collectConnectorSamples(chunkCX, chunkCZ, queryRadius)
        for (let k = 0; k < _connSamples.length; k++) samples.push(_connSamples[k])
        perfAdd('carve.collectSplines', performance.now() - _ptC)
        if (samples.length === 0 && _chunkPad.length === 0) return null  // no spline points AND no pad here

        const table = new Float32Array(N * N * 2)
        let anyNonZero = false

        // QUAL-07: the carve-core half-width (= halfWidth + carveExtraWidth, capped at minRadius so
        // adjacent hairpin arms can't undermine each other) is computed inside _carveCrossSection now —
        // the per-vertex loop just resolves (signedLat, arcS) and calls it.

        // ── Per-vertex inner loop ────────────────────────────────────────────────
        // QUAL-07: each carve-band vertex resolves via _resolveRoadSurface (the physics resolver) + the
        // shared _carveCrossSection, so the mesh == the collision surface. The cheap squared-distance
        // probe over `samples` (no getPointAt — those were taken once in collectChunkSplinePoints) only
        // SKIPS far vertices so the heavier resolve runs on the carve band, not all 4225 vertices.
        const STRIDE = 3  // samples stride: [x, y, z]

        // PERF (D-arc): conservative per-chunk lateral bound so the inner loop can SKIP the expensive
        // per-vertex work (full height() + runProfile + camberProfile) for vertices that are too far
        // from any road to ever be carved. The widest possible fill/cut toe is
        //   halfWidth + shoulderWidth + maxDelta·max(fillSlope,cutSlope), maxDelta = max |roadY − terrainY|.
        // Bound maxDelta from the road sample Y range vs the chunk's terrain range (corners+center, 5
        // height() calls), + a generous margin. extBestD2 (true nearest) beyond this ⇒ table = 0 anyway,
        // so skipping is loss-free except on extreme causeways (cosmetic; revisit if seen).
        let _rYmin = Infinity, _rYmax = -Infinity
        for (let si = 1; si < samples.length; si += STRIDE) { const y = samples[si]; if (y < _rYmin) _rYmin = y; if (y > _rYmax) _rYmax = y }
        let _tMin = Infinity, _tMax = -Infinity
        for (let c = 0; c < 5; c++) {
            const sx = (c & 1), sz = (c >> 1) & 1, mid = c === 4 ? 0.5 : 0
            const th = height(originX + (mid || sx) * S, originZ + (mid || sz) * S, this._noiseCoarse, this._noiseFine, this._noiseRegional, this._params)
            if (th < _tMin) _tMin = th; if (th > _tMax) _tMax = th
        }
        const _maxDelta = Math.max(Math.abs(_rYmax - _tMin), Math.abs(_rYmax - _tMax), Math.abs(_rYmin - _tMin), Math.abs(_rYmin - _tMax))
        const _maxToe = halfWidth + shoulderWidth + _maxDelta * Math.max(fillSlope, cutSlope) + cell * 2
        const _maxToe2 = _maxToe * _maxToe

        for (let zi = 0; zi < N; zi++) {
            for (let xi = 0; xi < N; xi++) {
                const wx = originX + xi * cell
                const wz = originZ + zi * cell
                const idx = (zi * N + xi) * 2

                // PERF skip: cheap nearest-sample distance bounds the precise resolve to the carve band.
                // A vertex farther than the widest possible fill/cut toe from ANY road sample can't be
                // carved, so it never needs the (heavier) _resolveRoadSurface call below.
                let extBestD2 = Infinity
                for (let si = 0; si < samples.length; si += STRIDE) {
                    const sdx = samples[si] - wx, sdz = samples[si + 2] - wz
                    const d2 = sdx * sdx + sdz * sdz
                    if (d2 < extBestD2) extBestD2 = d2
                }
                const nearPad = _nearPad(wx, wz)
                if (extBestD2 > _maxToe2 && !nearPad) { table[idx] = 0; table[idx + 1] = 0; continue }

                // Raw terrain height at this vertex (world-space).
                const rawH   = rawHeights[zi * N + xi]

                // ── QUAL-07: resolve EXACTLY like physics → mesh == collision BY CONSTRUCTION ──
                // The mesh resolves the road via the SAME _resolveRoadSurface physics uses (nearest
                // footprint-interior RUN, continuous polyline projection → run-global arcS + true
                // perpendicular signedLat, with the BUG-21 apex-sliver fallback), then the SAME
                // _carveCrossSection. So the rendered dirt surface IS the analyticHeight surface the truck
                // and props ride — no float, no floating rocks. Because physics is continuous+smooth, the
                // tessellation is too (this is NOT the hand-rolled point-to-segment projection that tore
                // the mesh — it's physics' own resolver). No mesh-only D3 max-floor: physics doesn't do it,
                // and _resolveRoadSurface already picks ONE run, so we match _sampleCarveWorld exactly.
                // FEAT-40 bore span: the terrain MESH keeps the raw hill over a bore (no carve) —
                // a bored run never owns a mesh vertex. Fall through to the next-nearest surface
                // run (parallel corridor) exactly like the Y-less physics path in _sampleCarveWorld,
                // else leave the vertex raw. The abrupt carved→raw step at a portal is the portal
                // face; the headwall mesh covers it.
                let nr = this._roadSystem._resolveRoadSurface(wx, wz)
                let _excl = null, notch = null
                while (nr) {
                    const adx = wx - nr.point.x, adz = wz - nr.point.z
                    const aArc = (nr.arcS ?? 0) + adx * nr.tangent.x + adz * nr.tangent.z
                    if (!this._roadSystem.boreSpanAt(nr.runKey ?? '', aArc)) break   // BUG-259: an underground junction's chamber too
                    // FEAT-40: skin vertex over a bore — mouth-funnel notch (same rule as the
                    // Y-less physics path in _sampleCarveWorld), else fall through to the
                    // next-nearest surface run / raw hill.
                    const aLat = adx * nr.tangent.z - adz * nr.tangent.x
                    notch = this._roadSystem._boreSkinCS(nr, aArc, aLat, rawH, undefined, wx, wz)
                    if (notch) break
                    ;(_excl ??= new Set()).add(nr.runKey ?? '')
                    if (_excl.size > 3) { nr = null; break }
                    nr = this._roadSystem._resolveRoadSurface(wx, wz, _excl)
                }
                if (notch) {
                    table[idx]     = notch.blendW
                    table[idx + 1] = notch.gradeY
                    if (notch.blendW > 1e-6) anyNonZero = true
                    continue
                }
                // NB (QUAL-16 × FEAT-40 × junction pad): no early `if (!nr) continue` here — the deg-2
                // connector overlay AND the junction-pad carve below still cover the bend-outside void /
                // open-side pad rim where no run resolves. cs is guarded by `if (nr)`; null flows through.
                // Composed EXACTLY as physics (_sampleCarveWorld) does → mesh == collision.
                let cs = null
                let latDist = Infinity     // FEAT-46: the POI pad's road gate reads this (see below)
                let arcSEff = 0            // BUG-123: the pad merge's ribbon-edge distance reads it (below)
                if (nr) {
                    const dx = wx - nr.point.x, dz = wz - nr.point.z
                    arcSEff = (nr.arcS ?? 0) + dx * nr.tangent.x + dz * nr.tangent.z
                    const signedLat = dx * nr.tangent.z - dz * nr.tangent.x
                    latDist = Math.abs(signedLat)
                    // FEAT-40 rival blend (self-overlap/bore seams) + QUAL-10 pad-plane inter-leg ruled
                    // blend (wx,wz forwarded to _carveDirtY). queryY undefined — the mesh is the Y-less path.
                    cs = this._roadSystem._carveCrossSectionBlended(nr, signedLat, arcSEff, rawH, undefined, wx, wz)
                }
                // QUAL-16: compose the deg-2 kink CONNECTOR's full cross-section over the run surface —
                // identical composition to _sampleCarveWorld (mesh == collision). Connector grade
                // dominates its core (one flat graded bench, no wall/sawtooth at the asphalt edge from the
                // cliff-y run-vs-run surface at a sharp kink) and feathers back to the run grade at its toe.
                const co = this._roadSystem._connectorCarve(wx, wz, rawH)
                if (co) {
                    cs = this._roadSystem._withConnector(cs, co)   // BUG-129: one composition, shared with physics
                }
                cs = this._roadSystem._bendFill(cs, nr, co, latDist, wx, wz)   // BUG-343: as physics does
                // FEAT-46 POI lay-by bench — the SAME dominance composition _sampleCarveWorld uses, so
                // mesh == collision on the pullout by construction. latDist gates it out of the road's
                // own cross-section; with no pads set this is a null check.
                const pq = this._roadSystem._poiPadCarve(wx, wz, rawH, latDist)
                if (pq) cs = this._roadSystem._withPoiPad(cs, pq)   // BUG-214: one layered composition, shared with physics

                // Junction-pad carve composed with the leg + connector carve by the same _mergeCarve physics uses
                // (mesh == collision at the rim). Covers the open-side rim no run reaches.
                const csP = this._roadSystem._mergeCarve(cs, this._roadSystem._junctionPadCarve(wx, wz, rawH),
                    nr ? this._roadSystem._ribbonEdgeDist(nr.runKey ?? '', arcSEff, latDist) : Infinity)
                if (!csP) { table[idx] = 0; table[idx + 1] = 0; continue }

                table[idx]     = csP.blendW
                table[idx + 1] = csP.gradeY
                if (csP.blendW > 1e-6) anyNonZero = true
            }
            // PERF-26 slice boundary. Rows are independent, so this is a pure scheduling point.
            if (zi % CARVE_ROWS_PER_SLICE === CARVE_ROWS_PER_SLICE - 1) yield
        }

        return anyNonZero ? table : null
    }

    /**
     * FEAT-05 meadows: per-vertex LOCAL-MEAN raw-terrain height — the low-pass landform used to
     * derive relative elevation (rel = rawHeight - localMean). Negative rel = a local basin where
     * water collects → meadow; rel ≈ 0 = a flat bench → fertile/forest.
     *
     * Seam-free + deterministic: sampled from rawHeightWorld() (a pure fn of world coords, carve-free
     * so road cuts never read as meadows) on a coarse grid that extends a HALO of `terrainRelRadius`
     * beyond the chunk, then box-blurred (separable) so in-chunk nodes always average a FULL window of
     * real neighbor terrain — no chunk-edge discontinuity. Cheap: ~(baseNodes+2·halo)² height evals
     * per chunk (≈360 at defaults), not one per vertex. Returns world-space meters.
     *
     * @param {number} cx - chunk X index
     * @param {number} cz - chunk Z index
     * @returns {Float32Array} N·N local-mean heights (row-major i = zi·N + xi), world-space meters
     * @private
     */
    _localMeanGrid(cx, cz) {
        const N = GRID_SAMPLES, S = CHUNK_SIZE
        const cell   = S / (N - 1)
        const STRIDE = 8                                   // low-res grid: every 8th cell
        const R      = this._params.terrainRelRadius ?? 40 // m — neighborhood radius
        const halo   = Math.max(1, Math.ceil(R / (cell * STRIDE)))
        const base   = Math.floor((N - 1) / STRIDE) + 1    // in-chunk low-res nodes per side
        const LN     = base + 2 * halo

        // Sample raw landform at each low-res node (incl. halo into neighbor chunks).
        const lr = new Float32Array(LN * LN)
        for (let jz = 0; jz < LN; jz++) {
            const wz = cz * S + (jz - halo) * STRIDE * cell
            for (let jx = 0; jx < LN; jx++) {
                const wx = cx * S + (jx - halo) * STRIDE * cell
                lr[jz * LN + jx] = this.rawHeightWorld(wx, wz)
            }
        }

        // Separable box-blur (kernel radius = halo) → local mean. Edge count-clamping only affects
        // halo-border nodes, which are never bilerp'd into the chunk interior.
        const tmp = new Float32Array(LN * LN)
        for (let z = 0; z < LN; z++) for (let x = 0; x < LN; x++) {
            let s = 0, c = 0
            for (let k = -halo; k <= halo; k++) { const xx = x + k; if (xx >= 0 && xx < LN) { s += lr[z * LN + xx]; c++ } }
            tmp[z * LN + x] = s / c
        }
        const blur = new Float32Array(LN * LN)
        for (let z = 0; z < LN; z++) for (let x = 0; x < LN; x++) {
            let s = 0, c = 0
            for (let k = -halo; k <= halo; k++) { const zz = z + k; if (zz >= 0 && zz < LN) { s += tmp[zz * LN + x]; c++ } }
            blur[z * LN + x] = s / c
        }

        // Bilerp the blurred low-res grid to per-vertex resolution.
        const out = new Float32Array(N * N)
        for (let zi = 0; zi < N; zi++) {
            const fz = zi / STRIDE + halo
            const iz = Math.min(LN - 2, Math.floor(fz)), tz = fz - iz
            for (let xi = 0; xi < N; xi++) {
                const fx = xi / STRIDE + halo
                const ix = Math.min(LN - 2, Math.floor(fx)), tx = fx - ix
                const m00 = blur[iz * LN + ix],       m10 = blur[iz * LN + ix + 1]
                const m01 = blur[(iz + 1) * LN + ix], m11 = blur[(iz + 1) * LN + ix + 1]
                out[zi * N + xi] = (m00 * (1 - tx) + m10 * tx) * (1 - tz)
                                 + (m01 * (1 - tx) + m11 * tx) * tz
            }
        }
        return out
    }

    /** 1 − normal.y of the RAW (carve-free) ground at grid vertex i of the chunk whose corner is (ox, oz). A neighbour outside
     *  the grid is sampled from the same raw surface, so two chunks agree along their border (BUG-75). */
    _rawSlope(heights, i, ox, oz) {
        const N = GRID_SAMPLES, cell = CHUNK_SIZE / (N - 1), xi = i % N, zi = (i / N) | 0
        const h = (x, z) => x < 0 || z < 0 || x >= N || z >= N ? this.rawHeightWorld(ox + x * cell, oz + z * cell) : heights[z * N + x]
        return 1 - 1 / Math.hypot(1, (h(xi + 1, zi) - h(xi - 1, zi)) / (2 * cell), (h(xi, zi + 1) - h(xi, zi - 1)) / (2 * cell))
    }

    /**
     * How much steeper grading made the ground around each vertex: max(0, carved − raw slope), averaged over ±8 m. 0 away
     * from any bank, so natural ground keeps its own rule. It turns the scrap of flat hillside left between two cut or fill
     * banks to the banks' dirt (the lime blobs beside mom's pad). Read on a 4 m grid with a halo sampled from the same
     * surfaces, so neighbouring chunks agree along their border. Road carve only: a stream bank is natural ground.
     */
    _bankSlopeGrid(carveData, heights, cx, cz) {
        const N = GRID_SAMPLES, cell = CHUNK_SIZE / (N - 1), ST = 4, H = 2
        const M = (N - 1) / ST + 1 + 2 * H, step = ST * cell
        const raw = new Float32Array(M * M), car = new Float32Array(M * M)
        for (let z = 0; z < M; z++) for (let x = 0; x < M; x++) {
            const xi = (x - H) * ST, zi = (z - H) * ST, k = z * M + x
            let r, w = 0, g = 0
            if (xi >= 0 && zi >= 0 && xi < N && zi < N) {
                const i = zi * N + xi
                r = heights[i]; w = carveData[i * 2]; g = carveData[i * 2 + 1]
            } else {
                const wx = cx * CHUNK_SIZE + xi * cell, wz = cz * CHUNK_SIZE + zi * cell
                r = this.rawHeightWorld(wx, wz)
                const c = this._roadSystem?._sampleCarveWorld(wx, wz, r)
                if (c) { w = c.blendW; g = c.gradeY }
            }
            raw[k] = r; car[k] = w > 1e-6 ? r + w * (g - r) : r
        }
        // Excess per 4 m cell (slope from its four corners), then each node averages the 4 × 4 cells within 8 m of it.
        const slope = (h, k) => 1 - 1 / Math.hypot(1, (h[k + 1] + h[k + M + 1] - h[k] - h[k + M]) / (2 * step), (h[k + M] + h[k + M + 1] - h[k] - h[k + 1]) / (2 * step))
        const ex = new Float32Array(M * M)
        for (let z = 0; z < M - 1; z++) for (let x = 0; x < M - 1; x++) { const k = z * M + x; ex[k] = Math.max(0, slope(car, k) - slope(raw, k)) }
        const B = (N - 1) / ST + 1, avg = new Float32Array(B * B)
        for (let z = 0; z < B; z++) for (let x = 0; x < B; x++) {
            let s = 0
            for (let dz = 0; dz < 2 * H; dz++) for (let dx = 0; dx < 2 * H; dx++) s += ex[(z + dz) * M + x + dx]
            avg[z * B + x] = s / (2 * H) ** 2
        }
        return (i) => {   // bilinear, at grid vertex i
            const fx = (i % N) / ST, fz = ((i / N) | 0) / ST, x = Math.min(B - 2, fx | 0), z = Math.min(B - 2, fz | 0), tx = fx - x, tz = fz - z, k = z * B + x
            return (avg[k] * (1 - tx) + avg[k + 1] * tx) * (1 - tz) + (avg[k + B] * (1 - tx) + avg[k + B + 1] * tx) * tz
        }
    }

    /**
     * Write per-vertex colors for the 5-zone feathered material system (D-09/D-10/D-11).
     *
     * Called from _flushPendingQueue AFTER _computeGridNormals() so the normal attribute
     * is available for cliff slope detection (D-11).
     *
     * Zone priority (all blended/feathered — no hard lines, D-09):
     *   dirt → vegetation → granite rock  (vegetation = fertile↔meadow by relative elevation;
     *     rock driven by slope cliff band D-11 OR above-treeline altitude — FEAT-05)
     *   → Engineered carve zone (feathered by blendW from the carve system): shoulder dirt
     *     (D-07 fill color) ↔ broken rock (D-10 cutout color) by excavation depth through a
     *     fade CENTERED on the cut/fill crossover (roadCutRockFade). BUG-74: was the SIGN of
     *     grade−raw, which flipped along the flat 3 m bench beside the asphalt wherever the raw
     *     hill happened to cross the grade — a hard tan strip against the rock bench (case 25:
     *     bench fill +2 → +0.4 m, rock 1 from the first vertex past 8 m; a 0.5 m scrape as a
     *     full scree wall). The rock bench itself is wanted (owner: the ballast a road is built
     *     on, like a railroad) — only its edge had to become a fade.
     * Cutout color is distinct from natural cliff/rock color (D-10).
     *
     * @param {THREE.BufferGeometry} geom      — geometry with position + normal attributes
     * @param {Float32Array|null}    carveData — [blendW, gradeY, ...] per vertex (or null)
     * @param {Float32Array}         heights   — raw (carve-free) heights per vertex
     * @param {Float32Array}         localMean — the chunk's _localMeanGrid (cached on the chunk record)
     * @param {number} cx, cz        — the chunk
     * @private
     */
    _writeChunkVertexColors(geom, carveData, heights, localMean, cx, cz) {
        const N = GRID_SAMPLES
        const ox = cx * CHUNK_SIZE, oz = cz * CHUNK_SIZE
        const bankAt = carveData ? this._bankSlopeGrid(carveData, heights, cx, cz) : null

        // Cliff thresholds from params (D-11). Fall back to defaults if not in params.
        const cliffLo = this._params.roadCliffSlopeLo ?? 0.3
        const cliffHi = this._params.roadCliffSlopeHi ?? 0.6
        // BUG-74: half-width (m of excavation) of the rock↔dirt fade centered on the cut/fill crossover.
        const cutRockFade = this._params.roadCutRockFade ?? 2.0
        // BUG-74 class 1: the fill BURIES the natural rock by its own thickness (roadFillRockBury m
        // of fill hides it all). Coverage is s^γ of the tile, tallest fragments first (the shader's
        // rank rule), so scaling the share by (1 − bury)^(1/γ) scales COVERAGE by (1 − bury): as the
        // fill thins toward its toe the tallest fragments surface first — the height contest the
        // owner asked for ("use the height wiring to bring the rocks below the dirt"), not a weight.
        const fillBury = this._params.roadFillRockBury
        const invGamma = 1 / (this._params.terrainRockSparsity ?? 6)

        const nrmAttr = geom.attributes.normal
        const nVerts = N * N

        // BUG-72 (main) / BUG-73 (branch): write INTO the geometry's existing color and aSurf
        // attributes when they fit. Replacing them with new BufferAttributes every write stranded
        // the old ones' GPU buffers — three.js frees attribute buffers only on geometry.dispose(),
        // and a pooled geometry is never disposed — so every chunk build AND every re-carve leaked
        // ~50 KB of VRAM (+39 MB per minute of fast free-cam); under that pressure uploads start
        // failing and a chunk renders BLACK (BUG-72) or, with aSurf unbound, as a flat tile (BUG-73).
        let colAttr = geom.attributes.color, surfAttr = geom.attributes.aSurf
        if (!colAttr || colAttr.itemSize !== 3 || colAttr.count !== nVerts) { colAttr = new THREE.BufferAttribute(new Float32Array(nVerts * 3), 3); geom.setAttribute('color', colAttr) }
        if (!surfAttr || surfAttr.itemSize !== 4 || surfAttr.count !== nVerts) { surfAttr = new THREE.BufferAttribute(new Float32Array(nVerts * 4), 4); geom.setAttribute('aSurf', surfAttr) }
        const colorArr = colAttr.array
        // FEAT-84: (grass, dirt, rock) surface weights, sum 1 — the shader's texture blend reads
        // these; they are the same feathered biome decision the color below is made from.
        const surfArr = surfAttr.array

        // ── Alpine biome palette (FEAT-05) — decoded from params as LINEAR RGB (/255) ───
        // Replaces the old desert warm-brown set. Natural biome is dirt→grass→rock, selected
        // by slope + altitude (treeline); engineered cut/fill zones still override via carve.
        const p = this._params
        const [DT_R, DT_G, DT_B] = _hexLin(p.terrainDirtColor) // dirt — the "general" mid
        const [GR_R, GR_G, GR_B] = _hexLin(p.terrainGrassColor) // FERTILE/forest green (flat bench)
        const [MD_R, MD_G, MD_B] = _hexLin(p.terrainMeadowColor) // MEADOW green (local basins)
        // (granite — terrainRockColor — is painted by the SHADER by the share rock wins; see uColRock)
        const [CO_R, CO_G, CO_B] = _hexLin(p.terrainCutoutColor ?? 0x757066) // engineered cut face (D-10)
        const [DF_R, DF_G, DF_B] = _hexLin(p.terrainFillColor   ?? 0x6b5740) // dirt fill foundation (D-07)
        // Biome thresholds (slope = 1 - normal.y; altitude = raw terrain world Y).
        const grassSlopeMax = p.terrainGrassSlopeMax ?? 0.16
        const treeLo = p.terrainTreelineLo ?? 60
        const treeHi = p.terrainTreelineHi
        // Relative-elevation thresholds (meadow). rel = worldH - localMean.
        const relLo = p.terrainMeadowRelLo ?? -12
        const relHi = p.terrainMeadowRelHi ?? -2
        const knollLo = p.terrainKnollRelLo ?? 1.5, knollHi = p.terrainKnollRelHi ?? 6
        const knollRock = p.terrainKnollRock ?? 0.55

        for (let i = 0; i < nVerts; i++) {
            const idx3 = i * 3

            // ── Slope for cliff blend (D-11) ────────────────────────────────
            // slope = 1 - normal.y; near 0 = flat, near 1 = vertical
            const ny = nrmAttr ? nrmAttr.getY(i) : 1.0
            const slope = 1.0 - Math.max(0.0, Math.min(1.0, ny))
            // smoothstep(cliffLo, cliffHi, slope)
            let cliffBlend = 0
            if (slope >= cliffHi) {
                cliffBlend = 1.0
            } else if (slope > cliffLo) {
                const tC = (slope - cliffLo) / (cliffHi - cliffLo)
                cliffBlend = tC * tC * (3 - 2 * tC)
            }

            // ── Road zone blend (carveData) ──────────────────────────────────
            // BUG-74: cut-ness is excavation DEPTH through a fade CENTERED on the cut/fill crossover
            // — 0.5 where the grade meets the raw hill, full broken rock once the road sits
            // cutRockFade m into it (the ballast bench the road is built on), shoulder dirt once it
            // rides that far up on fill. Was a sign test (isFill = delta > 0), which painted a hard
            // tan-vs-rock line wherever the raw hill crossed grade on the flat bench.
            let carveZoneBlend = 0  // 0 = general terrain; 1 = fully in the carve zone
            let cutness = 0         // 0 = shoulder dirt; 1 = broken-rock ballast / cut face
            let bury = 0            // BUG-74: 0 = natural rock shows; 1 = buried under the fill
            if (carveData) {
                const blendW = carveData[i * 2]
                if (blendW > 1e-6) {
                    const gradeY = carveData[i * 2 + 1]
                    const delta  = gradeY - heights[i]   // positive = fill, negative = cut
                    carveZoneBlend = blendW
                    cutness = _smooth01(-cutRockFade, cutRockFade, -delta)
                    bury = Math.min(1, Math.max(0, blendW * delta) / fillBury)   // the fill's real thickness here
                }
            }

            // ── Color blend pipeline (FEAT-05 alpine biome) ──────────────────
            // Natural biome: dirt (mid) → grass (flat + below treeline) → rock (steep OR
            // above treeline), then the engineered road cut/fill zone overrides on top.

            // Altitude (raw terrain, pre-carve — embankments don't change biome by their cut Y).
            const worldH = heights[i]
            // Vegetated where it's both flat enough AND below treeline (vegBlendOf — the ONE
            // definition; groundAt()/groundClassify() serve the same rule to the prop scatter, FEAT-85).
            // Graded ground is only as green as the hill it was cut from: a carve's feathered edge planes a steep dirt slope
            // flat, and on the carved slope alone that read as meadow. Nor does a scrap between two banks stay green (bankAt).
            const vegSlope = (carveZoneBlend > 0 ? Math.max(slope, this._rawSlope(heights, i, ox, oz)) : slope) + (bankAt ? BANK_DIRT * bankAt(i) : 0)
            const vegBlend = vegBlendOf(vegSlope, worldH, grassSlopeMax, treeLo, treeHi)
            // Within vegetated ground, relative elevation splits MEADOW (local basin, water collects)
            // from FERTILE/forest (flat bench). rel below relLo → full meadow; at/above relHi → fertile.
            const rel = worldH - localMean[i]
            const meadowness = 1 - _smooth01(relLo, relHi, rel)
            const VG_R = GR_R + (MD_R - GR_R) * meadowness
            const VG_G = GR_G + (MD_G - GR_G) * meadowness
            const VG_B = GR_B + (MD_B - GR_B) * meadowness
            // Rock from steepness (the cliff band) OR from altitude (bare granite above treeline)
            // OR from standing proud of the neighborhood (FEAT-84 knolls — owner 2026-09-23:
            // "rocks poking thru grass around local maxima"). rel > 0 is the same relative
            // elevation the meadow rule reads negative; the knoll share is capped so the vertex
            // stays a rock/grass MIX and the height contest + local coloring do the poking.
            const knoll = _smooth01(knollLo, knollHi, rel) * knollRock
            const rockBlend = Math.max(cliffBlend, _smooth01(treeLo, treeHi, worldH), knoll)

            // Step 1: dirt → vegetation (fertile/meadow). Rock is NOT blended into the vertex
            // colour (owner 2026-09-25) — the shader paints it by the share rock wins (sRock, or
            // the per-texel height contest), so a mixed vertex is brown WITH gray on it.
            let r = DT_R + (VG_R - DT_R) * vegBlend
            let g = DT_G + (VG_G - DT_G) * vegBlend
            let b = DT_B + (VG_B - DT_B) * vegBlend

            // FEAT-84: surface weights follow the same ladder — rock takes what steepness/altitude
            // claims, grass what is left of the vegetated share, dirt the remainder.
            let sRock = rockBlend
            let sGrass = vegBlend * (1 - rockBlend)
            let sDirt = 1 - sRock - sGrass

            // Step 2: blend road zone on top (feathered by blendW — free from carve system)
            if (carveZoneBlend > 1e-6) {
                // Shoulder dirt (fill color) → cutout color by cut-ness; the shader paints the
                // rock share on top, so a wall's toe is dirt with fragments thickening up the face.
                const zr = DF_R + (CO_R - DF_R) * cutness
                const zg = DF_G + (CO_G - DF_G) * cutness
                const zb = DF_B + (CO_B - DF_B) * cutness
                r = r + (zr - r) * carveZoneBlend
                g = g + (zg - g) * carveZoneBlend
                b = b + (zb - b) * carveZoneBlend
                // BUG-74: a FILL is the natural ground with its rock buried by the fill's thickness
                // (above); a CUT pulls to its broken rock as before. Only the cut is an engineered
                // face with its own look — `aSurf.w` below is the carve weight × cut-ness, so the
                // fill takes every natural rule (coverage, dither, stones, under-rock green).
                sRock  *= Math.pow(1 - bury, invGamma)
                sRock  += (1 - sRock) * carveZoneBlend * cutness
                sGrass += (0 - sGrass) * carveZoneBlend
                sDirt   = 1 - sRock - sGrass
            }

            colorArr[idx3    ] = r
            colorArr[idx3 + 1] = g
            colorArr[idx3 + 2] = b
            surfArr[i * 4    ] = sGrass
            surfArr[i * 4 + 1] = sDirt
            surfArr[i * 4 + 2] = sRock
            surfArr[i * 4 + 3] = carveZoneBlend * cutness   // engineered CUT face: keeps its color, gets albedo (BUG-74: fill is ground)
        }

        colAttr.needsUpdate = true
        surfAttr.needsUpdate = true
    }

    /**
     * FEAT-84: push the palette-derived shader colours (local-coloring targets, grass splotch
     * colors) from the params. Called at construction and on every recolor (the color pickers
     * route through rebuildAllChunks), so the pickers move the textures' colors too.
     */
    _syncSurfacePalette() {
        const p = this._params, U = this._terrainUniforms
        if (!U || !U.uColGrass) return
        const grass = _hexLin(p.terrainGrassColor)
        U.uColGrass.value.setRGB(...grass)
        U.uColDirt.value.setRGB(..._hexLin(p.terrainDirtColor))
        U.uColRock.value.setRGB(..._hexLin(p.terrainRockColor))
        U.uSurfAlbW.value.set(p.terrainTexAlbedoGrass ?? 0, p.terrainTexAlbedoDirt ?? 0, p.terrainTexAlbedoRock ?? 0.55)
        U.uUnderRockGreen.value  = p.terrainUnderRockGreen  ?? 0.8
        U.uBiomeDither.value.set(p.terrainBiomeDither ?? 0.5, p.terrainBiomeDitherFreq ?? 0.3)
        U.uRockGapGreen.value.setRGB(..._hexLin(p.terrainRockGapGreen))
        U.uRockSparsity.value    = p.terrainRockSparsity
        U.uDirtRockFloor.value   = p.terrainDirtRockFloor   ?? 0.03
        U.uDirtPebbleGrey.value  = p.terrainDirtPebbleGrey  ?? 0.35
        U.uRockGreenSlope.value.set(p.terrainRockGreenSlopeLo ?? 0.25, p.terrainRockGreenSlopeHi ?? 0.5)
        // The texture palettes are ABSOLUTE targets relative to the picker colours (dirt pebbles,
        // rock gap green), so a picker change re-bakes the maps (~40 ms) and swaps the uniforms.
        const key = this._surfTexKey()
        if (key !== this._surfTex.key) {
            const old = this._surfTex
            this._surfTex = this._bakeSurfaceTextures()
            U.uSurfAlbG.value = this._surfTex.grass.map; U.uSurfNrmG.value = this._surfTex.grass.normalMap
            U.uSurfAlbD.value = this._surfTex.dirt.map;  U.uSurfNrmD.value = this._surfTex.dirt.normalMap
            U.uSurfAlbR.value = this._surfTex.rock.map;  U.uSurfNrmR.value = this._surfTex.rock.normalMap
            for (const z of ['grass', 'dirt', 'rock']) { old[z].map.dispose(); old[z].normalMap.dispose() }
        }
    }

    _surfTexKey() {
        const p = this._params
        // Only the dirt base is baked in; the rock color reaches the shader as uColRock, so a rock
        // color change must not trigger a ~40 ms re-bake that produces identical bytes.
        const L = GROUND_LOOKS[p.terrainGroundLook ?? 0]
        return `${p.terrainDirtColor}|${L?.sharp ? 1 : 0}|1`
    }

    /**
     * FEAT-418: switch the ground look (GROUND_LOOKS index). Uniforms, plus a re-bake of the surface maps when
     * 'sharp' changes (~0.2–0.5 s once) — never a shader compile. The far bake atlas and the props are the
     * caller's (main.js setGroundLook re-bakes the atlas and re-scatters for the gravel option).
     */
    setGroundLook(n) {
        this._params.terrainGroundLook = n
        this._applyGroundLookUniforms()
        this._syncSurfacePalette()
    }

    _applyGroundLookUniforms() {
        const L = GROUND_LOOKS[this._params.terrainGroundLook ?? 0] ?? GROUND_LOOKS[0], U = this._terrainUniforms
        U.uGroundBands.value = L.bands === true ? 0.35 : (L.bands || 0)   // the bands' tap scale; 0 = off
        U.uGroundNear.value.x = L.near ? 1 : 0
    }
    _bakeSurfaceTextures() {
        const p = this._params
        const L = GROUND_LOOKS[p.terrainGroundLook ?? 0]
        const t = makeSurfaceTextures(8401, 256, { dirt: p.terrainDirtColor }, L?.sharp ? 512 : 256, 512)   // rock always 512 (FEAT-418, owner 12-20)
        t.key = this._surfTexKey()
        return t
    }

    /**
     * FEAT-85: what the ground at world (wx, wz) reads as — `green` is the SAME slope + treeline
     * rule _writeChunkVertexColors paints green with (so the roadside cover stands where the ground
     * is green), `rock` the same steepness-or-altitude rule that paints granite (so nothing grows
     * on it); the remainder is dirt. Read from the analytic (carved) surface — a pure function of
     * seed + coords like every other scatter sampler. Meadow-vs-fertile is not split here.
     */
    groundAt(wx, wz) {
        const n = this.analyticNormal(wx, wz)
        const slope = 1 - Math.max(0, Math.min(1, n.y))
        const h = this.analyticHeight(wx, wz)
        const g = this.groundClassify(slope, h)
        // h + slope ride along so the scatter's litter passes never re-sample ground they hold.
        return { green: g.green, rock: g.rock, h, slope }
    }
    /** The green/rock rule alone, on a (slope, height) the caller already holds (PERF-34: the
     *  litter's ground grid takes its slope from its own height grid instead of analyticNormal). */
    groundClassify(slope, h) {
        const p = this._params
        const treeLo = p.terrainTreelineLo ?? 60, treeHi = p.terrainTreelineHi
        const green = vegBlendOf(slope, h, p.terrainGrassSlopeMax ?? 0.16, treeLo, treeHi)
        const rock = Math.max(_smooth01(p.roadCliffSlopeLo ?? 0.3, p.roadCliffSlopeHi ?? 0.6, slope), _smooth01(treeLo, treeHi, h))
        return { green, rock }
    }
    /**
     * PERF-03 (Workstream B): write per-vertex normals from central differences over the carved
     * height GRID (the position attribute's Y values), replacing THREE's computeVertexNormals()
     * face-normal pass. ~65×65 reads + one normalize per vertex — far cheaper than building and
     * averaging face normals — and because it reads the POST-carve Y it preserves carve-aware shading
     * (the road trough / fill embankment still light correctly). At the chunk border the neighbor
     * sample comes from analyticHeight (BUG-75), so shading is continuous across chunk seams.
     * Convention matches analyticNormal:
     * n = normalize(-dh/dx, 1, -dh/dz). Vertex layout is row-major i = zi*N + xi (xi→+x, zi→+z),
     * the same layout pos.setY uses, so grid-index differences map directly to world x/z.
     *
     * @param {THREE.BufferGeometry} geom — geometry whose position.Y holds the carved heights
     * @private
     */
    _computeGridNormals(geom, cx, cz) {
        const N    = GRID_SAMPLES
        const cell = CHUNK_SIZE / (N - 1)
        const pos  = geom.attributes.position
        let   nrm  = geom.attributes.normal
        if (!nrm || nrm.count !== N * N) {
            nrm = new THREE.BufferAttribute(new Float32Array(N * N * 3), 3)
            geom.setAttribute('normal', nrm)
        }
        const inv2c = 1 / (2 * cell)
        // BUG-75: the border rows get a REAL neighbor — the carved analytic height one cell
        // outside the chunk (the same surface the neighbor's own Y grid is composed from), so
        // both chunks compute the same normal along a shared border whatever the load order.
        // One-sided differences here were the straight shading step across every chunk edge,
        // and every slope-keyed rule (cliff share, bare-rock, under-rock green) stepped with it.
        // 4 × N analytic samples per chunk (~1 ms).
        const ox = cx * CHUNK_SIZE + CHUNK_SIZE / 2, oz = cz * CHUNK_SIZE + CHUNK_SIZE / 2   // mesh origin
        const outside = (xi, zi) => this.analyticHeight(ox + (xi - (N - 1) / 2) * cell, oz + (zi - (N - 1) / 2) * cell)
        for (let zi = 0; zi < N; zi++) {
            for (let xi = 0; xi < N; xi++) {
                const i = zi * N + xi
                let dhx, dhz
                if      (xi === 0)     dhx = (pos.getY(i + 1) - outside(-1, zi))    * inv2c
                else if (xi === N - 1) dhx = (outside(N, zi)  - pos.getY(i - 1))    * inv2c
                else                   dhx = (pos.getY(i + 1) - pos.getY(i - 1))    * inv2c
                if      (zi === 0)     dhz = (pos.getY(i + N) - outside(xi, -1))    * inv2c
                else if (zi === N - 1) dhz = (outside(xi, N)  - pos.getY(i - N))    * inv2c
                else                   dhz = (pos.getY(i + N) - pos.getY(i - N))    * inv2c
                const nx = -dhx, ny = 1, nz = -dhz
                const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
                nrm.setXYZ(i, nx / len, ny / len, nz / len)
            }
        }
        nrm.needsUpdate = true
    }

    /**
     * Build up to MAX_BUILDS_PER_FRAME chunk geometries from the pending FIFO queue.
     * Spreading builds across frames prevents frame spikes at chunk boundaries.
     * T-06-01: capped at MAX_BUILDS_PER_FRAME builds/frame (more while the fill burst is armed).
     * @private
     */
    _flushPendingQueue(ccx = 0, ccz = 0) {
        // PERF-13: burst mode during the initial fill — nobody sees a hitch before the world exists,
        // so spend ~a frame per tick building (8 chunks / 16 ms vs the steady 1 / 3 ms) and cut the
        // ready→ring-complete trickle. Reverts to the strict PERF-02/05 budgets once the ring lands
        // (and re-arms on rebuildAllChunksFromWorker — a full regen is a load, not play).
        const burst = !this._initialFillDone
        const maxBuilds = burst ? 8 : MAX_BUILDS_PER_FRAME
        const deadline = this._deadline(burst ? 16 : BUILD_MS_BUDGET)   // PERF-02: time-slice the build (vs a fixed count)
        // PERF-33: drop replies that scrolled out of the keep ring while in flight — building them
        // only for the ring pass to evict them next frame was a full carve of pure waste.
        const keepR = this._ringRadius + this._warmMargin + RING_KEEP_MARGIN
        const job0 = this._activeBuild
        if (job0 && Math.max(Math.abs(job0.cx - ccx), Math.abs(job0.cz - ccz)) > keepR) {
            this._pendingWorker.delete(job0.key)   // a half-built carve for a spot we left (jump / fast turn)
            this._activeBuild = null
        }
        if (this._pendingQueue.length) {
            const kept = []
            for (const q of this._pendingQueue) {
                if (Math.max(Math.abs(q.cx - ccx), Math.abs(q.cz - ccz)) > keepR) this._pendingWorker.delete(q.key)
                else kept.push(q)
            }
            this._pendingQueue = kept
        }
        // PERF-02 → PERF-33: near-then-ahead drain (the same streamScore the requests were posted by;
        // replies from a round-robin pool arrive only roughly in that order).
        if (this._pendingQueue.length > 1) {
            const m = this._motion
            for (const q of this._pendingQueue) q.score = streamScore(q.cx - ccx, q.cz - ccz, m)
            this._pendingQueue.sort((a, b) => a.score - b.score)
        }
        let built = 0
        // Deadline checked AFTER the first iteration so the queue can never starve. PERF-26: that
        // free first pass is now bounded — it buys one carve SLICE plus (if the carve finishes) the
        // ~1 ms of finishing stages, not a whole 25–120 ms chunk.
        while ((this._activeBuild || this._pendingQueue.length > 0) && built < maxBuilds &&
               (built === 0 || performance.now() < deadline)) {

            // ── PERF-26 stage 1: the carve table, in resumable row slices ──────────────────
            if (!this._activeBuild) {
                const next = this._pendingQueue.shift()
                this._activeBuild = {
                    ...next,
                    gen: this._carveTableGen(next.cx, next.cz, next.heights),   // PERF-03 #1: reuse the Worker's raw heights
                    roadGen: this._roadSystem?.roadGeneration() ?? -1,
                    // S-40: road coverage when the carve STARTED (stamped at commit as builtRoadCovered,
                    // like the re-carve path) — a flip mid-build then still reads as stale next pass.
                    covered: this._roadCoversChunk(next.cx, next.cz),
                    carveData: undefined,
                }
            }
            const job = this._activeBuild
            // A re-route landing mid-build would splice two road generations into one table — a
            // visibly torn chunk. Restart the carve against the new generation instead. (The
            // re-carve pass in _updateChunkRing only fixes chunks that are already committed.)
            const roadGenNow = this._roadSystem?.roadGeneration() ?? -1
            if (job.roadGen !== roadGenNow) {
                job.gen = this._carveTableGen(job.cx, job.cz, job.heights)
                job.carveData = undefined
                job.roadGen = roadGenNow
                job.covered = this._roadCoversChunk(job.cx, job.cz)
            }
            if (job.carveData === undefined) {   // (a finished carve is null or a table, never undefined)
                const _pt = performance.now()
                let r = job.gen.next()                                    // always advance one slice
                while (!r.done && performance.now() < deadline) r = job.gen.next()
                perfAdd('flush.buildCarveTable', performance.now() - _pt)
                if (!r.done) return          // budget spent mid-chunk — resume this same chunk next frame
                job.carveData = r.value
                // PERF-50 (QUAL-40 WORLD-02): the slice that finished the carve usually lands AT the deadline, and
                // stage 2 is several ms of its own — start it next frame instead of stacking it (burst: straight through).
                if (!burst && performance.now() >= deadline) return
            }

            // ── stage 2: the rest of the build runs to completion once carve is done ──
            const { key, cx, cz, heights } = job
            const carveData = job.carveData
            this._activeBuild = null
            built++

            const N = GRID_SAMPLES
            const S = CHUNK_SIZE

            // PERF-05: pooled 65×65 XZ-plane geometry (recycled across chunks; fresh only on pool miss).
            // The X/Z grid + UV + index are chunk-invariant — only Y (below), normals, and colors change.
            const geom = this._acquireChunkGeometry()

            // Overwrite Y values from heights Float32Array (row-major: heights[zi*N+xi])
            // Phase 9 carve hook (SURF-05): blend road design grade using chunk.carveData — the
            // same blend analyticHeight applies.
            // carveData was built above in resumable slices (PERF-26); the main thread owns it because
            // it needs road access the Worker does not have.
            // FEAT-18: stream-channel table (null when no channel touches the chunk — the common case).
            let _pt = performance.now()
            const streamData = this._buildStreamTable(cx, cz, heights)
            perfAdd('flush.buildStreamTable', performance.now() - _pt)
            const pos = geom.attributes.position
            for (let i = 0; i < N * N; i++) {
                // heights[i] is raw from the Worker (world-space meters); apply the
                // shared stream+road composition (_composeCarvedY — the same formula analyticHeight
                // applies from the live samplers).
                pos.setY(i, this._composeCarvedY(heights[i], carveData, streamData, i))
            }
            pos.needsUpdate = true
            // PERF-05 pooling fix: a recycled geometry carries the PREVIOUS chunk's cached
            // boundingSphere; Three.js only auto-computes it when null, so without this the new
            // (displaced-Y) chunk is frustum-culled against stale bounds → terrain holes that pop
            // in/out as the camera moves. Recompute from the freshly written positions.
            geom.computeBoundingSphere()
            _pt = performance.now()
            this._computeGridNormals(geom, cx, cz)  // PERF-03: grid-FD normals (rendering only; physics uses analyticNormal); BUG-75: border rows use the carved analytic neighbor
            perfAdd('flush.gridNormals', performance.now() - _pt)

            // ── Alpine biome vertex colors (FEAT-05; D-09/D-10/D-11 feathering kept) ─────
            // Natural biome (all feathered, D-09): dirt → vegetation → granite, where vegetation
            // splits into FERTILE/forest vs MEADOW by relative elevation (local basins read meadow).
            // Selected by slope (cliff band, D-11), absolute altitude (treeline), and rel = worldH -
            // localMean. Engineered cut/fill zones override via carveData blendW (D-10/D-07, free).
            // Asphalt lives on the road-mesh.js ribbon (not on terrain chunks).
            _pt = performance.now()
            const localMean = this._localMeanGrid(cx, cz)   // carve-free: cached on the record for re-carves
            this._writeChunkVertexColors(geom, carveData, heights, localMean, cx, cz)
            perfAdd('flush.writeVertexColors', performance.now() - _pt)

            const mesh = new THREE.Mesh(geom, this._material)
            // Center the chunk mesh at the chunk's world-space origin + half-size offset
            mesh.position.set(cx * S + S / 2, 0, cz * S + S / 2)
            mesh.visible = this._chunkShown(cx, cz)   // PERF-59: a late reply landing in the kept band stays under the far ring
            mesh.receiveShadow = true
            // Terrain CASTS as well as receives: main.js's `sunFar` cascade renders a ±256 m shadow
            // box specifically so ridges shade valleys at low sun. Into that far map ONLY: the near
            // (truck-framed) pass switches castShadow off around itself (BUG-217, the wrapped shadow
            // pass in main.js). Chunks are frustum-culled per shadow camera, so only the boxed ones are
            // drawn, and the far pass re-renders on a coarse 64 m snap rather than per frame (see the
            // far-cascade follow in main.js) — that gating is what makes this affordable.
            mesh.castShadow = true

            // Idempotent build guard: if a stale entry already exists for this key
            // (defensive — normally prevented by the _pendingWorker reservation, but
            // guards against any future double-build path), dispose its geometry so it
            // cannot accumulate as an orphaned untracked mesh in the scene.
            // Do NOT dispose this._material — it is the shared MeshPhongMaterial.
            if (this._chunkMap.has(key)) {
                const stale = this._chunkMap.get(key)
                this._scene.remove(stale.mesh)
                this._releaseChunkGeometry(stale.mesh.geometry)  // PERF-05: recycle (was T-06-03 dispose)
            }

            this._scene.add(mesh)
            perfEvent('terrain.chunk')   // PERF-26: commit point — the frame this geometry first draws
            this._physicsHook?.syncChunk(key, cx, cz, pos, N, S)  // FEAT-48: engine heightfield from the same Y writes

            // Store mesh, raw heights (the re-carve path reuses them), carveData, and builtRoadGeneration
            // (D1, plan 09-19: the road generation at which this chunk's carve was built;
            // _updateChunkRing re-carves chunks whose stored version ≠ roadGeneration()).
            this._chunkMap.set(key, {
                cx, cz,   // S-38: the ring passes read these instead of re-parsing the key
                mesh, heights, carveData: carveData ?? null,
                localMean,   // S-38: a pure fn of (cx, cz, seed, terrainRelRadius) — recomputed only by a recolor
                streamData: streamData ?? null,   // FEAT-18: stream table (the recarve path reuses it)
                builtRoadGeneration: this._roadSystem?.roadGeneration() ?? -1,
                // Was the road network actually REACHING this chunk when its carve was built? A
                // chunk carved outside coverage is flat because the network had not arrived, not
                // because there is no road — and a positional adopt never bumps roadGeneration, so
                // the generation check alone can never reconcile it. See _roadCoversChunk.
                builtRoadCovered: job.covered,
            })

            // Release the pending reservation only after _chunkMap is updated.
            // This is the single authoritative release point — the key is held in
            // _pendingWorker from the moment the worker is posted until here, so
            // _updateChunkRing's !_pendingWorker.has(key) guard stays effective
            // for the entire request→built window (closes the duplicate-request race).
            this._pendingWorker.delete(key)
        }
    }
}
