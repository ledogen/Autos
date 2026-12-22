/**
 * src/terrain-bake.js — PERF-48 lever 6: the far terrain material baked into a world atlas.
 *
 * On by default (DEC-234, the owner shipped the hybrid 2026-11-15). Off on the Low tier (setEnabled from
 * main.js applyQuality) and with `?terrainBake=0` in the URL (the A/B switch: main.js never constructs it).
 *
 * The live terrain shader (terrain.js onBeforeCompile) evaluates the noise mottle, the six FEAT-84 surface
 * taps, the height contest and the rock bump for every pixel every frame. Here that work is done ONCE per
 * chunk: an orthographic top-down camera renders the chunk mesh with the live shader cut short at two
 * markers, writing its final albedo (`// @bake-b`) and its final world normal (`// @bake-d`) into two
 * atlases. The baked material is the live one with both blocks swapped for one atlas tap each; lighting,
 * real-time shadows, the baked prop shadow, fog and the tunnel cut-outs still run per pixel, so the bake follows
 * the time of day by construction (it stores surface, never light).
 *
 * Hybrid by distance (DEC-207: the owner rejected the all-baked look nearby). Ground at BAKE_FAR_M and farther
 * from the viewer (horizontal distance; the truck, or the free camera) uses the bake; nearer ground keeps the live shader. Across the
 * BAKE_BLEND_M band inside BAKE_FAR_M the two are cross-faded per pixel (albedo and normal, smoothstep weight),
 * so there is no line. Each chunk gets the cheapest material that is exact for it: wholly inside the band → the
 * live material; wholly past BAKE_FAR_M → the baked one; touching the band → the blend one, which taps the atlas
 * and runs the live blocks only where the weight is below 1.
 *
 * Atlas layout — toroidal, like the prop-shadow atlas (prop-shadow-bake.js), but addressed as ONE continuous
 * image: uv = (−x, z) / (CHUNK_SIZE · BAKE_N) with repeat wrapping, so neighboring chunks are neighboring
 * tiles and mip filtering blends the real world neighbor, no per-tile clamp. The −x is because the camera is
 * NOT mirrored (a mirrored camera flips the winding and with it gl_FrontFacing, which flips the baked normal).
 * BUG-202: a slot is shared by every chunk BAKE_N apart, and the High/Ultra chunk rings (ring + warm + keep: 15 / 19
 * chunks across) are wider than BAKE_N, so two live chunks could both claim one slot and the one baked last showed
 * on the other: another place's ground (gray scree on grass, the sand line jumping at the tile edge) under hard
 * straight seams. Only chunks inside the BAKE_N window around the stream centre ([c − N/2, c + N/2 − 1], the
 * prop-shadow atlas's window) are baked; chunks outside it keep the live shader. The bake state is kept per SLOT
 * (which chunk's pixels the tile holds), so a chunk returning to the window never trusts a tile someone else
 * overwrote while it was out.
 *
 * Measured (wip/perf-48/bake-ab.mjs, paired A/B, 2 random seeds): baking every pixel saves 10–24 % of GPU active
 * cycles; the hybrid keeps ~60 % of that (median −12.8 %, chase view −7.5 %). Known ceilings: the top-down bake
 * streaks steep cut faces past BAKE_FAR_M (keeping steep pixels live was tried and ate most of the saving); debug
 * palette / detail slider edits do not re-bake (a quality change does, via setEnabled).
 */
import * as THREE from 'three'
import { CHUNK_SIZE } from './terrain-height.js'

const BAKE_N = 12            // tiles per side = the baked window (chunks); covers Normal's whole ring (9 across with the keep margin), High/Ultra's inner 12
const BAKES_PER_FRAME = 4    // chunks baked per frame while streaming; the full ring fills in ~30 frames
const BAKE_FAR_M = 70        // DEC-207: ground this far (m, horizontal) from the truck and farther is fully baked
const BAKE_BLEND_M = 15      // cross-fade band just inside BAKE_FAR_M: live at 55 m, baked at 70 m
const TILE_PX = 256          // atlas texels per chunk side → 0.25 m/texel, atlas 3072² (the look the owner shipped)

// A bake texel (0.25 m) is wider than a pebble, so it reads the shader's rank maps mip-averaged: a sharp coverage cut on that
// average turned chance highs into metre-wide dark smudges. The wide cut paints the average share instead.
const SOFT = 'gSoft = 0.4;'

const pmod = (a, n) => ((a % n) + n) % n

/** src with shader marker m (terrain.js) replaced by text; loud if a terrain.js edit dropped the marker. */
function mark(src, m, text) {
    if (!src.includes(m)) throw new Error(`[terrain-bake] shader marker ${m} missing`)
    return src.replace(m, text)
}

export class TerrainBake {
    /** @param {THREE.WebGLRenderer} renderer */
    constructor(renderer) {
        // false → every chunk live, nothing baked (Low tier, see setEnabled). ponytail: the two atlases (~100 MB of
        // VRAM with mips) stay allocated while disabled; free them in setEnabled(false) if Low-tier VRAM matters.
        this.enabled = true
        this._truck = { value: new THREE.Vector2() }                                       // uBakeTruck (x, z)
        this._band = { value: new THREE.Vector2(BAKE_FAR_M - BAKE_BLEND_M, BAKE_FAR_M) }   // uBakeBand
        this._r = renderer
        this._tp = TILE_PX
        const size = BAKE_N * TILE_PX
        const opts = (colorSpace) => ({
            colorSpace, depthBuffer: false, generateMipmaps: true,
            minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
            wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8,
        })
        // Albedo in an sRGB target: the hardware encodes on write and decodes on read, so 8 bits keep dark tones.
        this._alb = new THREE.WebGLRenderTarget(size, size, opts(THREE.SRGBColorSpace))
        this._nrm = new THREE.WebGLRenderTarget(size, size, opts(THREE.NoColorSpace))
        // Allocate now, while generateMipmaps is true, so the storage has its mip chain (the bake later turns
        // the flag off for all but a frame's last tile).
        renderer.initRenderTarget(this._alb); renderer.initRenderTarget(this._nrm)
        // BUG-182: a GPU reset (webglcontextrestored; three re-inits first, it listened first) leaves both atlases
        // empty. Re-allocate them with their mip chains and let update() re-bake every tile.
        renderer.domElement.addEventListener('webglcontextrestored', () => {
            renderer.initRenderTarget(this._alb); renderer.initRenderTarget(this._nrm); this._state.clear()
        })
        this._cam = new THREE.OrthographicCamera(-CHUNK_SIZE / 2, CHUNK_SIZE / 2, CHUNK_SIZE / 2, -CHUNK_SIZE / 2, 1, 4000)
        this._cam.up.set(0, 0, 1)    // screen up = +Z, screen right = −X (hence the −x in the atlas uv)
        this._scene = new THREE.Scene()
        this._mesh = new THREE.Mesh(undefined, undefined)
        this._mesh.frustumCulled = false
        this._scene.add(this._mesh)
        this._live = null            // the TerrainSystem material the clones below were made from
        this._state = new Map()      // atlas slot → { key, mesh, v }: the chunk whose pixels the tile holds, as of its bake
    }

    /** Quality tier change: on/off, and every tile re-bakes (the tier may have changed the shader's look). */
    setEnabled(on) {
        this.enabled = on
        this._state.clear()
    }

    _makeMaterials(live) {
        this._live = live
        this._state.clear()
        const variant = (key, patch) => {
            const m = live.clone()
            // PERF-59: Material.clone() drops `defines`; the live one's FOG_LAND (the land never takes sky.js's content
            // dissolve) must survive, or the baked chunks in the built edge's last 64 m dissolve and bare the far ring's skirt.
            m.defines = { ...live.defines }
            m.onBeforeCompile = (shader, r) => { live.onBeforeCompile(shader, r); patch(shader) }
            m.customProgramCacheKey = () => key
            return m
        }
        this._bakeAlb = variant('perf48-bake-alb', (s) => {
            s.fragmentShader = s.fragmentShader.replace('// @bake-a', SOFT).replace('// @bake-b', 'gl_FragColor = vec4(diffuseColor.rgb, 1.0); return;')
        })
        this._bakeNrm = variant('perf48-bake-nrm', (s) => {
            s.fragmentShader = s.fragmentShader.replace('// @bake-a', SOFT).replace('// @bake-d',
                'gl_FragColor = vec4(normalize(transpose(mat3(viewMatrix)) * normal) * 0.5 + 0.5, 1.0); return;')
        })
        const scale = 1 / (CHUNK_SIZE * BAKE_N)
        const uv = `(vec2(-vWorldPos.x, vWorldPos.z) * ${scale.toExponential(8)})`
        const head = 'uniform sampler2D uBakeAlb, uBakeNrm;\n'
        const bind = (s) => { s.uniforms.uBakeAlb = { value: this._alb.texture }; s.uniforms.uBakeNrm = { value: this._nrm.texture } }
        this._baked = variant('perf48-baked', (s) => {
            bind(s)
            let f = head + s.fragmentShader
            f = mark(f, '// @bake-a', `diffuseColor.rgb = texture2D(uBakeAlb, ${uv}).rgb;\nif (false) {\n`)
            f = mark(f, '// @bake-b', '}\n')
            f = mark(f, '// @bake-c', `normal = normalize(mat3(viewMatrix) * (texture2D(uBakeNrm, ${uv}).xyz * 2.0 - 1.0));\nif (false) {\n`)
            f = mark(f, '// @bake-d', '}\n')
            s.fragmentShader = f
        })
        // The band: w = 0 → live, 1 → baked. Both atlas taps sit before the branch (uniform control flow, so their
        // mip choice is defined); the live blocks run only where w < 1 and are mixed out by w.
        this._blend = variant('perf48-blend', (s) => {
            bind(s)
            s.uniforms.uBakeTruck = this._truck
            s.uniforms.uBakeBand = this._band
            let f = head + 'uniform vec2 uBakeTruck, uBakeBand;\nfloat bkW; vec3 bkAlb, bkNrm;\n' + s.fragmentShader
            f = mark(f, '// @bake-a', `bkW = smoothstep(uBakeBand.x, uBakeBand.y, distance(vWorldPos.xz, uBakeTruck));
bkAlb = texture2D(uBakeAlb, ${uv}).rgb; bkNrm = texture2D(uBakeNrm, ${uv}).xyz * 2.0 - 1.0;
if (bkW < 1.0) {\n`)
            f = mark(f, '// @bake-b', '}\ndiffuseColor.rgb = mix(diffuseColor.rgb, bkAlb, bkW);\n')
            f = mark(f, '// @bake-c', 'if (bkW < 1.0) {\n')
            f = mark(f, '// @bake-d', '}\nnormal = normalize(mix(normal, mat3(viewMatrix) * bkNrm, bkW));\n')
            s.fragmentShader = f
        })
    }

    /**
     * Per frame: queue chunks whose mesh or vertex data changed since their bake, bake a few, and give every
     * chunk its material by its distance from it (live / blend / baked, see the header; live before its bake
     * or while disabled).
     * @param {THREE.Material} liveMat  terrainSystem's shared material (a new TerrainSystem → new clones)
     * @param {Map} chunkMap  terrainSystem's chunk records ({ cx, cz, mesh })
     * @param {THREE.Vector3} truck  the stream center: the truck, or the free camera while it flies
     * @param {number} ccx  stream-center chunk x (Math.floor(x / CHUNK_SIZE)): center of the baked window
     * @param {number} ccz  stream-center chunk z
     */
    update(liveMat, chunkMap, truck, ccx, ccz) {
        if (!this.enabled) { for (const c of chunkMap.values()) c.mesh.material = liveMat; return }
        if (liveMat !== this._live) this._makeMaterials(liveMat)
        this._truck.value.set(truck.x, truck.z)
        const h = CHUNK_SIZE / 2, w = BAKE_N >> 1, { x: r0, y: r1 } = this._band.value
        const todo = []
        for (const [key, c] of chunkMap) {
            if (c.cx < ccx - w || c.cx >= ccx + w || c.cz < ccz - w || c.cz >= ccz + w) { c.mesh.material = this._live; continue }
            const g = c.mesh.geometry
            let v = 0
            for (const a of Object.values(g.attributes)) v += a.version
            const slot = pmod(-c.cx - 1, BAKE_N) * BAKE_N + pmod(c.cz, BAKE_N)
            const st = this._state.get(slot)
            const fresh = st && st.key === key && st.mesh === c.mesh && st.v === v
            if (!fresh && todo.length < BAKES_PER_FRAME) todo.push([key, c, v, slot])
            // nearest and farthest point of the chunk square from the truck (horizontal)
            const ax = Math.abs(truck.x - c.mesh.position.x), az = Math.abs(truck.z - c.mesh.position.z)
            const nx = Math.max(ax - h, 0), nz = Math.max(az - h, 0), fx = ax + h, fz = az + h
            const m = !fresh || Math.hypot(fx, fz) <= r0 ? this._live
                : Math.hypot(nx, nz) >= r1 ? this._baked : this._blend
            c.mesh.material = m
        }
        if (todo.length) this._bakeTiles(todo)
    }

    _bakeTiles(todo) {
        const r = this._r, tp = this._tp
        const prevTarget = r.getRenderTarget()
        for (const rt of [this._alb, this._nrm]) {
            this._mesh.material = rt === this._alb ? this._bakeAlb : this._bakeNrm
            for (let i = 0; i < todo.length; i++) {
                const [, c] = todo[i]
                const px = pmod(-c.cx - 1, BAKE_N) * tp, py = pmod(c.cz, BAKE_N) * tp
                const { x, z } = c.mesh.position
                this._cam.position.set(x, 2000, z)
                this._cam.lookAt(x, 0, z)
                this._cam.updateMatrixWorld(true)
                this._mesh.geometry = c.mesh.geometry
                this._mesh.position.copy(c.mesh.position)
                // rt.viewport/scissor are raw pixels (see prop-shadow-bake.js: renderer.setViewport scales by DPR).
                rt.viewport.set(px, py, tp, tp)
                rt.scissor.set(px, py, tp, tp)
                rt.scissorTest = true
                rt.texture.generateMipmaps = i === todo.length - 1   // one mip rebuild per atlas per frame
                r.setRenderTarget(rt)
                r.render(this._scene, this._cam)
            }
        }
        r.setRenderTarget(prevTarget)
        for (const [key, c, v, slot] of todo) this._state.set(slot, { key, mesh: c.mesh, v })
    }
}
