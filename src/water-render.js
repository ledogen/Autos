/**
 * src/water-render.js — procedural water surfaces for FEAT-17 ponds + FEAT-18 streams.
 *
 * STATUS: wired into main.js (constructed at boot, added to the scene, sync()'d every frame).
 * Render is deliberately DECOUPLED from detection: src/water.js stays a THREE-free,
 * headless-testable leaf; this module turns its pure pond/stream records into meshes.
 *
 * Design (locked scope, ponds/streams tickets): SIMPLE procedural water, no assets.
 *   - Pond: a flat clipped plane at the pond's waterLevel. The shoreline "clip" is free —
 *     terrain rises above waterLevel toward the rim and occludes the disc via the depth
 *     buffer, so a flat disc of radius = pond.radius shows water only where terrain is
 *     below it. No shader clip needed for v1.
 *   - Stream: a strip following the centerline at bed+waterDepth (DESCENDING, not a flat plane),
 *     width = 2·p.w (the FEAT-24 per-point half-width), then DRESSED into the drawn sheet
 *     (buildStreamSheet): its edges reach the bank, its ends run into the ground.
 *
 * One shared material. The ripple is GEOMETRY (ART-STYLE: no texture): every triangle carries its own
 * slightly tilted normal, so the sun and the grazing-angle lightening pick facets out one by one.
 */

import * as THREE from 'three'
import { makeCobbleTextures } from './stone-texture.js'   // FEAT-25: procedural riverbed cobble
import { perfEvent } from './perf.js'

// The cobble maps are world-independent (fixed seed) — baked once per page and shared by every
// WaterRenderer a reseed builds, so they are never disposed (S-39: was a re-bake per reseed).
let _cobbleTex = null

// Simple shared water material (transparency + tint). depthWrite off so overlapping water
// surfaces don't z-fight; terrain (opaque, drawn first) still occludes submerged areas.
// Seen from above it is a dark teal; at a grazing angle it pales and closes up (a fresnel-style mix on
// the DIFFUSE color, so it dims at dusk with everything else — no reflection pass).
export function makeWaterMaterial(opts = {}) {
    const material = new THREE.MeshStandardMaterial({
        color:       opts.color ?? 0x2a5a68,
        transparent: true,
        opacity:     opts.opacity ?? 0.78,
        roughness:   opts.roughness ?? 0.3,
        metalness:   opts.metalness ?? 0.0,
        depthWrite:  false,
        side:        THREE.DoubleSide,
    })
    material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            float graze = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.21, 0.23), 0.6 * graze);
            diffuseColor.a = mix(diffuseColor.a, 0.95, graze);`)
    }
    return material
}

// ── The faceted ripple, shared by ponds and streams ───────────────────────────────────────
const RIPPLE_TILT = 0.10   // the most one facet leans off its own plane, per axis (slope)
// 0..1 from a position: the same place always ripples the same way (window-invariant).
const hash01 = (x, z) => { const h = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return h - Math.floor(h) }

/** Append one upward-wound triangle (points [x, y, z]) with a flat, slightly tilted normal of its own. */
function pushFacet(pos, nrm, a, b, c) {
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    const l = Math.hypot(nx, ny, nz)
    if (l < 1e-6) return
    if (ny < 0) { [b, c] = [c, b]; nx = -nx; ny = -ny; nz = -nz }
    const mx = a[0] + b[0] + c[0], mz = a[2] + b[2] + c[2]
    nx = nx / l + (hash01(mx, mz) * 2 - 1) * RIPPLE_TILT
    nz = nz / l + (hash01(mz, mx) * 2 - 1) * RIPPLE_TILT
    ny /= l
    const k = 1 / Math.hypot(nx, ny, nz)
    for (const p of [a, b, c]) { pos.push(p[0], p[1], p[2]); nrm.push(nx * k, ny * k, nz * k) }
}

function facetGeometry(pos, nrm) {
    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3))
    geom.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3))
    return geom
}

// ── Pond disc at waterLevel ───────────────────────────────────────────────────────────────
// Concentric rings of 6k segments (even triangles, 384 over 8 rings), centered on the basin floor; the
// inner vertices are nudged so the facets do not read as rings. The rim is a plain 48-gon.
export function buildPondMesh(pond, material, rings = 8) {
    const step = pond.radius / rings
    const at = (k, i) => {
        if (k === 0) return [0, 0, 0]
        const a = (i % (6 * k)) / (6 * k) * Math.PI * 2, x = Math.cos(a) * k * step, z = Math.sin(a) * k * step
        if (k === rings) return [x, 0, z]
        return [x + (hash01(x + pond.floorX, z) - 0.5) * step * 0.7, 0, z + (hash01(z + pond.floorZ, x) - 0.5) * step * 0.7]
    }
    const pos = [], nrm = []
    for (let k = 1; k <= rings; k++) for (let s = 0; s < 6; s++) for (let j = 0; j < k; j++) {
        const o = s * k + j, i = s * (k - 1) + j
        pushFacet(pos, nrm, at(k, o), at(k, o + 1), at(k - 1, i))
        if (j < k - 1) pushFacet(pos, nrm, at(k - 1, i), at(k, o + 1), at(k - 1, i + 1))
    }
    const mesh = new THREE.Mesh(facetGeometry(pos, nrm), material)
    mesh.position.set(pond.floorX, pond.waterLevel, pond.floorZ)
    mesh.renderOrder = 1                                         // draw after terrain
    mesh.userData.water = { kind: 'pond', key: pond.key }
    return mesh
}

// ── Shared span/classification machinery (FEAT-25: water ribbon + bed ribbon share this) ─────
// Groups a stream's centerline into the contiguous index spans that should actually be drawn,
// applying the BUG-32 window clip and BUG-33 road/pad suppression. Extracted so the water
// surface ribbon and the cobble BED ribbon key off the IDENTICAL spans — the bed can never
// paint where the water was suppressed (over a road deck / lifted pad), and neither can drift
// from the other. Returns an array of [i0,i1] spans, or null if nothing is drawable.
//
// `surfaceLift` is passed relative to the centerline terrain y (waterDepth − depth): BOTH
// ribbons pass the WATER-surface lift so the suppression decision is made against where the
// water would actually stand (the bed ribbon is drawn lower but suppressed on the same rule).
//
// BUG-32: an optional bbox CLIPS the ribbon to the render window — a stream can run 1.4 km
// while the terrain ring shows ~200 m, and unclipped ribbons hang in the void. Points are
// grouped into contiguous in-window spans (one strip each, one point of overhang per end so
// the cut edge sits past the window, under fog); indices never bridge span gaps.
//
// BUG-33: an optional sampler surfaceAt(x, z) → { h, blendW } suppresses ribbon spans that would
// paint the road blue. h is the COMPOSED driving surface, blendW the road-carve blend it was
// composed with — one road resolve for both (S-36):
//  - road rule: where a road core covers a probe (blendW > 0.5) and the water level is not
//    clearly BELOW the deck surface, the span is suppressed — the deck fills the channel, so real
//    water could not stand there at all. Water clearly below the deck keeps rendering (the
//    opaque deck occludes it via the depth buffer).
//  - pad backstop, for surfaces the road blend doesn't cover (junction pads): in an honest channel
//    the water sits exactly waterDepth above the carved bed, so waterY > h + waterDepth + slack
//    means SOMETHING was pulled up through the channel.
//
// Returns { spans, ground, roadW } or null. `ground` holds the three probe heights h per centerline
// point (−w, 0, +w; NaN where a point was not probed) and `roadW` their road-carve blends, so the bed
// reuses them instead of re-sampling.
// The ONLY way the window reaches a ribbon: a point outside the bbox grown by the stream's widest half-width.
const outOfWindow = (p, bbox, pad) => p.x < bbox.minX - pad || p.x > bbox.maxX + pad || p.z < bbox.minZ - pad || p.z > bbox.maxZ + pad

/** PERF-50 (QUAL-40 WORLD-01): the stream's in/out-of-window pattern (the indices where outOfWindow flips). A ribbon is a
 *  pure function of it (plus the road surface), so two windows with the same signature build identical geometry. */
export function streamWindowSig(stream, bbox) {
    const pad = stream.maxWidth ?? stream.width, pts = stream.points
    let sig = '', prev = null
    for (let i = 0; i < pts.length; i++) {
        const out = outOfWindow(pts[i], bbox, pad)
        if (out !== prev) { sig += (out ? 'o' : 'i') + i; prev = out }
    }
    return sig
}

export function computeStreamSpans(stream, surfaceLift, bbox, surfaceAt) {
    const pts = stream.points
    if (pts.length < 2) return null

    const spans = []
    const ground = new Float64Array(pts.length * 3).fill(NaN)
    const roadW = new Float32Array(pts.length * 3)
    if (!bbox && !surfaceAt) {
        spans.push([0, pts.length - 1])
        return { spans, ground, roadW }
    }
    const pad = (stream.maxWidth ?? stream.width)
    const STAND_SLACK = 0.25   // m — composition tolerance above the honest waterDepth stand
    const ACTIVE = 0, OUT_WINDOW = 1, OVER_ROAD = 2
    const classify = (p, i) => {
        if (bbox && outOfWindow(p, bbox, pad)) return OUT_WINDOW
        if (surfaceAt) {
            const waterY = p.y + surfaceLift
            const ceiling = stream.waterDepth + STAND_SLACK
            // Probe the centerline and BOTH ribbon edges — a road grazing one side of
            // the channel lifts the ground under that edge while the centerline still
            // reads the honest bed. Edge probes at the FULL half-width: the road rule
            // below is immune to bank grazing (banks have no road blend), and the
            // ceiling rule needs the true edge to catch decks clipping the ribbon rim.
            const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]
            let tx = b.x - a.x, tz = b.z - a.z
            const tl = Math.hypot(tx, tz) || 1
            const nx = -tz / tl, nz = tx / tl
            const half = p.w ?? stream.width
            for (let e = -1; e <= 1; e++) {
                const px = p.x + nx * half * e, pz = p.z + nz * half * e
                const sf = surfaceAt(px, pz)   // one composed-surface sample per probe
                const g = sf.h
                ground[i * 3 + e + 1] = g
                roadW[i * 3 + e + 1] = sf.blendW
                // Road rule: a road core under the probe, with water NOT clearly below
                // the deck → the deck fills the channel; water cannot stand there.
                if (sf.blendW > 0.5 && waterY > g - 0.1) return OVER_ROAD
                // Pad backstop: water standing impossibly above the composed ground.
                // Skipped at the exact edges when the bend swings the perpendicular
                // into the rising bank (ground > bed is honest there): only fire when
                // the probe ground is BELOW the water minus the honest stand — i.e.,
                // something flat was pulled up under standing water.
                if (waterY > g + ceiling &&
                    (e === 0 || waterY > g + ceiling + 0.5)) return OVER_ROAD
            }
        }
        return ACTIVE
    }
    const cls = new Array(pts.length)
    for (let i = 0; i < pts.length; i++) cls[i] = classify(pts[i], i)
    // BUG-326 (seed 6 at (399, −22), a stream stepping 1.8 m down across a 25 % road's shoulder): two ACTIVE rows can
    // straddle a road core between them, so the strip's triangles hang over it (+0.42 m). Where either row felt a road
    // blend, the road rule is also read at the link's midpoint (centre and both edges); over the road, the span breaks.
    const cut = new Uint8Array(pts.length)
    if (surfaceAt) for (let i = 1; i < pts.length; i++) {
        if (cls[i - 1] !== ACTIVE || cls[i] !== ACTIVE) continue
        let w = 0
        for (let k = 0; k < 6; k++) w = Math.max(w, roadW[(i - 1) * 3 + k])
        if (!(w > 0)) continue
        const a = pts[i - 1], b = pts[i], tl = Math.hypot(b.x - a.x, b.z - a.z) || 1
        const nx = -(b.z - a.z) / tl, nz = (b.x - a.x) / tl, half = ((a.w ?? stream.width) + (b.w ?? stream.width)) / 2
        const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, waterY = (a.y + b.y) / 2 + surfaceLift
        for (let e = -1; e <= 1 && !cut[i]; e++) {
            const sf = surfaceAt(mx + nx * half * e, mz + nz * half * e)
            if (sf.blendW > 0.5 && waterY > sf.h - 0.1) cut[i] = 1
        }
    }
    // Spans of ACTIVE points. A span end extends one point of overhang ONLY into an
    // OUT_WINDOW neighbor (the cut hides past the window, under fog) — never into an
    // OVER_ROAD one (that would put the cut edge back on the visible road surface).
    let start = -1
    for (let i = 0; i <= pts.length; i++) {
        const c = i < pts.length ? cls[i] : OUT_WINDOW
        if (c === ACTIVE && start >= 0 && cut[i]) {
            const s0 = (start > 0 && cls[start - 1] === OUT_WINDOW) ? start - 1 : start
            if (i - 1 > s0) spans.push([s0, i - 1])
            start = i
        } else if (c === ACTIVE) { if (start < 0) start = i }
        else if (start >= 0) {
            const s0 = (start > 0 && cls[start - 1] === OUT_WINDOW) ? start - 1 : start
            const s1 = (i < pts.length && c === OUT_WINDOW) ? i : i - 1
            if (s1 > s0) spans.push([s0, s1])
            start = -1
        }
    }
    return spans.length === 0 ? null : { spans, ground, roadW }
}

/** The span set a stream's water ribbon AND its cobble bed are built on (WATER-surface lift). */
export function streamSpans(stream, bbox, surfaceAt) {
    return computeStreamSpans(stream, stream.waterDepth - stream.depth, bbox, surfaceAt)
}

// ── Stream ribbon following the descending centerline ──────────────────────────────────────
// Builds a triangle strip: at each centerline point, offset ± p.w (the per-point half-width) perpendicular to
// the local tangent (XZ), at y = centerlineY − depth + waterDepth (the water surface, which
// sits above the carved bed and descends with the channel). Span clipping + road/pad
// suppression are delegated to computeStreamSpans (BUG-32 / BUG-33 above).
// `sp` (optional): the result of streamSpans() when the caller already has it — the water and
// the bed share one span set, and computing it is the expensive part.
export function buildStreamMesh(stream, material, bbox, surfaceAt, sp = streamSpans(stream, bbox, surfaceAt)) {
    const pts = stream.points
    if (pts.length < 2) return null
    const surfaceLift = stream.waterDepth - stream.depth   // relative to centerline terrain y
    if (!sp) return null
    const { spans } = sp

    let nPts = 0
    for (const [a, b] of spans) nPts += b - a + 1
    const positions = new Float32Array(nPts * 2 * 3)
    const indices = []
    let row = 0

    for (const [i0, i1] of spans) {
        const rowStart = row
        for (let i = i0; i <= i1; i++, row++) {
            const p = pts[i]
            const half = p.w ?? stream.width               // FEAT-24: per-point channel half-width
            // Tangent from neighbors (central where possible).
            const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]
            let tx = b.x - a.x, tz = b.z - a.z
            const tl = Math.hypot(tx, tz) || 1
            tx /= tl; tz /= tl
            const nx = -tz, nz = tx                        // left-perpendicular in XZ
            const y = p.y + surfaceLift
            const o = row * 6
            positions[o + 0] = p.x + nx * half; positions[o + 1] = y; positions[o + 2] = p.z + nz * half
            positions[o + 3] = p.x - nx * half; positions[o + 4] = y; positions[o + 5] = p.z - nz * half
        }
        for (let r = rowStart; r < row - 1; r++) {
            const l0 = r * 2, r0 = r * 2 + 1, l1 = (r + 1) * 2, r1 = (r + 1) * 2 + 1
            indices.push(l0, r0, l1,  r0, r1, l1)
        }
    }

    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geom.setIndex(indices)
    geom.computeVertexNormals()
    const mesh = new THREE.Mesh(geom, material)
    mesh.renderOrder = 1
    mesh.userData.water = { kind: 'stream', key: stream.key }
    return mesh
}

// ── FEAT-25: cobbled riverbed ribbon DRAPED over the carved channel ──────────────────────────
// Same span machinery as buildStreamMesh, but the geometry hugs the composed terrain instead of
// floating at a flat bed plane. The first cut (flat strip at bedY + 6 cm, +1 m margin) was
// invisible in-game: everything inside the channel sits under the 0.72-opacity water, and the
// flat margins were BURIED inside the rising bank ramps — so no dry cobble ever showed
// (FEAT-25 reopen, 2026-07-08). Instead:
//   - 5 columns per row at cross-offsets {0, ±w, ±(w + margin)} — matching the carve's
//     piecewise-linear cross-section (flat bed to ±w, bank ramp beyond) so the drape never
//     chords across a kink.
//   - y = surfaceAt(x,z).h + 0.06 : 6 cm above the COMPOSED terrain (analyticHeight includes the
//     stream carve), so the margins climb the bank toe and read as dry cobble shoulders above
//     the waterline — the visible part of the riverbed. The 0/±w columns are the span pass's own
//     probes (sp.ground, same points); only the ±(w + margin) columns and the window-overhang rows
//     sample again. Falls back to the flat bed plane when no sampler is injected (headless fixtures).
//   - margin = bankWidth/2 : the lower half of each bank ramp gets cobbled.
//   - UVs : u = 0..1 across the strip, v = arcS / 12 → one cobble repeat per ~12 m of stream.
// It reuses computeStreamSpans with the WATER-surface lift (waterDepth − depth) so the bed is
// suppressed on the IDENTICAL spans as the water — never visible over a lifted pad.
// BUG-159: the span rule KEEPS water clearly below a road deck (the opaque deck hides it). The bed
// is not at water level — it drapes the composed surface, which on a road core IS the deck — so
// those kept rows laid cobble on the pavement, and chords between a deck row and the channel below
// hung a sheet up to ~1.2 m over the road (seed 2879661543, a stream running under its causeway).
// So the bed drops every quad with a corner on a road core (blendW > 0.5, the road rule's own
// threshold), all five columns checked; the water ribbon keeps the span set unchanged.
export function buildStreamBedMesh(stream, material, bbox, surfaceAt, sp = streamSpans(stream, bbox, surfaceAt)) {
    const pts = stream.points
    if (pts.length < 2) return null
    if (!sp) return null
    const { spans, ground, roadW } = sp

    const margin = (stream.bankWidth ?? 5) * 0.5
    const COLS = 5
    let nPts = 0
    for (const [a, b] of spans) nPts += b - a + 1
    const positions = new Float32Array(nPts * COLS * 3)
    const uvs = new Float32Array(nPts * COLS * 2)
    const onRoad = new Uint8Array(nPts * COLS)          // BUG-159: vertex sits on a road core
    const indices = []
    let row = 0

    for (const [i0, i1] of spans) {
        const rowStart = row
        for (let i = i0; i <= i1; i++, row++) {
            const p = pts[i]
            const w = p.w ?? stream.width
            const half = w + margin
            // Tangent from neighbors (central where possible).
            const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]
            let tx = b.x - a.x, tz = b.z - a.z
            const tl = Math.hypot(tx, tz) || 1
            tx /= tl; tz /= tl
            const nx = -tz, nz = tx                         // left-perpendicular in XZ
            const bedFallbackY = p.y - stream.depth + 0.06  // flat bed plane (no-sampler fixtures)
            const v = p.s / 12                              // one cobble repeat per ~12 m of arc
            for (let c = 0; c < COLS; c++) {
                const off = [half, w, 0, -w, -half][c]      // kink-aligned cross offsets, left → right
                const px = p.x + nx * off, pz = p.z + nz * off
                // Columns 1/2/3 (off = +w/0/−w) are the span probes e = +1/0/−1 → ground[i·3 + 2/1/0].
                const g = (c >= 1 && c <= 3) ? ground[i * 3 + 3 - c] : NaN
                let y = bedFallbackY
                if (surfaceAt) {
                    const sf = Number.isNaN(g) ? surfaceAt(px, pz) : null
                    y = (sf ? sf.h : g) + 0.06
                    onRoad[row * COLS + c] = (sf ? sf.blendW : roadW[i * 3 + 3 - c]) > 0.5 ? 1 : 0
                }
                const o = (row * COLS + c) * 3
                positions[o + 0] = px; positions[o + 1] = y; positions[o + 2] = pz
                const u = (row * COLS + c) * 2
                uvs[u + 0] = (off + half) / (2 * half); uvs[u + 1] = v
            }
        }
        for (let r = rowStart; r < row - 1; r++) {
            for (let c = 0; c < COLS - 1; c++) {
                const l0 = r * COLS + c, r0 = l0 + 1, l1 = (r + 1) * COLS + c, r1 = l1 + 1
                if (onRoad[l0] | onRoad[r0] | onRoad[l1] | onRoad[r1]) continue
                indices.push(l0, r0, l1,  r0, r1, l1)
            }
        }
    }

    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
    geom.setIndex(indices)
    geom.computeVertexNormals()
    const mesh = new THREE.Mesh(geom, material)
    mesh.renderOrder = 0                                    // before water (renderOrder 1), after terrain
    mesh.userData.water = { kind: 'bed', key: stream.key + '|bed' }
    return mesh
}

// ── The DRAWN stream surface: the water strip dressed to its channel ─────────────────────────
// The strip (buildStreamMesh) stops dead at the channel lip ±w, 0.6 m above the bed, and one centerline
// point short of a road, so on its own it is a flat rectangle hanging over the grass. The sheet keeps its
// rows and changes only what is drawn, from the heights the bed ribbon already sampled (bed column 0/4 =
// w + bankWidth/2 out, 1/3 = the lip, 2 = center; each + 6 cm):
//   - EDGE: pushed out to where the bank rises through the water level, plus a tuck: the ground hides it.
//   - LEVEL: never above the LOWER bank (on a side slope the low side holds the water), never climbing
//     downstream, at least SHALLOW over the bed. No bank to meet at all → the edge dips to the bed.
//   - END at a road, and at the stream's own source and mouth: carried on in END_STEP steps until the
//     ground rises through it or a road core starts; the last row goes under the ground either way.
//     A window cut (its row was never probed) stays as it is, under fog.
//   - inPond(x, z, y): true where a pond stands over the point; the sheet stops there (no double tint).
const SHALLOW = 0.25, EDGE_TUCK = 0.4, END_STEP = 2, END_REACH = 18   // m
export function buildStreamSheet(stream, material, sp, strip, bed, surfaceAt, inPond = () => false) {
    const pts = stream.points, S = strip.geometry.attributes.position.array, B = bed.geometry.attributes.position.array
    const margin = (stream.bankWidth ?? 5) * 0.5, lift = stream.waterDepth - stream.depth
    const pos = [], nrm = []
    const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
    // One drawn row, left bank → right bank; the two inner points wander so the triangles are not a ladder.
    const cross = (r) => [r.L, mix(r.C, r.L, 0.2 + 0.5 * hash01(r.C[0], r.C[2])), mix(r.C, r.R, 0.2 + 0.5 * hash01(r.C[2], r.C[0])), r.R]
    const band = (p, q) => {
        const a = cross(p), b = cross(q)
        for (let c = 0; c < 3; c++) {
            if (hash01(a[c][0], b[c][2]) < 0.5) { pushFacet(pos, nrm, a[c], a[c + 1], b[c]); pushFacet(pos, nrm, a[c + 1], b[c + 1], b[c]) }
            else { pushFacet(pos, nrm, a[c], a[c + 1], b[c + 1]); pushFacet(pos, nrm, a[c], b[c + 1], b[c]) }
        }
    }
    // The rows that carry an end row on: dir +1 downstream, −1 upstream.
    const runOut = (i, row, dir) => {
        const out = [], nx = (row.L[0] - row.C[0]) / row.dL, nz = (row.L[2] - row.C[2]) / row.dL
        let level = row.C[1], a = pts[i], b = pts[i + dir], reach = END_REACH
        if (!b) {                                              // the stream's own source / mouth: a bowl of radius w
            const o = pts[i - dir], l = Math.hypot(a.x - o.x, a.z - o.z) || 1
            reach = Math.min(reach, Math.max(row.dL, row.dR) + margin)
            b = { x: a.x + (a.x - o.x) / l * END_REACH, z: a.z + (a.z - o.z) / l * END_REACH, y: a.y }
        }
        let base = 0
        for (let d = END_STEP; ; d += END_STEP) {
            let len = Math.hypot(b.x - a.x, b.z - a.z) || 1e-6
            while (d - base > len && pts[i + 2 * dir]) {
                base += len; i += dir; a = pts[i]; b = pts[i + dir]
                len = Math.hypot(b.x - a.x, b.z - a.z) || 1e-6
            }
            const t = Math.min(1, (d - base) / len), x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t
            level = Math.min(level, a.y + (b.y - a.y) * t + lift)
            const at = [[x + nx * row.dL, z + nz * row.dL], [x, z], [x - nx * row.dR, z - nz * row.dR]].map(([px, pz]) => ({ px, pz, g: surfaceAt(px, pz) }))
            const c = at[1].g.h
            const last = d >= reach || c >= level || c < level - stream.waterDepth - 0.3 || at.some(v => v.g.blendW > 0.5)
            const [L, C, R] = at.map(({ px, pz, g }) => [px, last || g.h < level - stream.waterDepth ? Math.min(level, g.h - 0.35) : g.h > level ? level - 0.35 : level, pz])
            out.push({ L, C, R })
            if (last) return out
        }
    }

    let r = 0
    for (const [i0, i1] of sp.spans) {
        const rows = []
        let prev = Infinity
        for (let i = i0; i <= i1; i++, r++) {
            const s = r * 6, h = (c) => B[(r * 5 + c) * 3 + 1] - 0.06
            const cx = (S[s] + S[s + 3]) / 2, cz = (S[s + 2] + S[s + 5]) / 2, w = Math.hypot(S[s] - cx, S[s + 2] - cz) || 1
            const level = prev = Math.min(S[s + 1], Math.max(h(2) + SHALLOW, Math.min(h(0) - 0.05, h(4) - 0.05, prev)))
            const side = (lip, bank, o) => {
                const held = bank > level, t = held ? Math.max(0, Math.min(1, (level - lip) / (bank - lip || 1))) : 0
                const d = w + (held ? margin * t + EDGE_TUCK : 0), k = d / w
                return { d, p: [cx + (S[o] - cx) * k, held ? level : Math.min(level, lip - 0.1), cz + (S[o + 2] - cz) * k] }
            }
            const L = side(h(1), h(0), s), R = side(h(3), h(4), s + 3)
            rows.push({ L: L.p, C: [cx, level, cz], R: R.p, dL: L.d, dR: R.d, under: inPond(cx, cz, level) })
        }
        for (let a = 1; a < rows.length; a++) {
            const p = rows[a - 1], q = rows[a]
            if (p.under && q.under) continue
            const mid = { L: mix(p.L, q.L, 0.5), C: mix(p.C, q.C, 0.5), R: mix(p.R, q.R, 0.5) }
            const under = inPond(mid.C[0], mid.C[2], mid.C[1])
            if (!(p.under && under)) band(p, mid)
            if (!(under && q.under)) band(mid, q)
        }
        for (const [i, row, dir] of [[i0, rows[0], -1], [i1, rows.at(-1), 1]]) {
            if (row.under || Number.isNaN(sp.ground[i * 3 + 1])) continue
            let p = row
            for (const q of runOut(i, row, dir)) { band(p, q); p = q }
        }
    }
    const mesh = new THREE.Mesh(facetGeometry(pos, nrm), material)
    mesh.renderOrder = 1
    mesh.userData.water = { kind: 'stream', key: stream.key }
    return mesh
}

/**
 * WaterRenderer — owns a THREE.Group of pond + stream meshes and rebuilds them for the
 * streamed region. Rebuild is keyed so unchanged features are reused across updates
 * (window-invariant records → stable keys → no per-frame churn).
 */
export class WaterRenderer {
    constructor(water, opts = {}) {
        this.water = water
        this.group = new THREE.Group()
        this.group.name = 'water'
        this.material = makeWaterMaterial(opts.material || {})
        // FEAT-25: one shared cobble bed material for ALL stream bed ribbons (opaque, textured).
        // Textures are procedural (no assets), baked once per page (_cobbleTex). roughness high / metalness 0
        // so wet river rock reads matte under the directional sun. depthWrite defaults on (opaque)
        // so the bed occludes the terrain floor and the transparent water draws over it.
        _cobbleTex ??= makeCobbleTextures()
        this.bedMaterial = new THREE.MeshStandardMaterial({
            map: _cobbleTex.map, normalMap: _cobbleTex.normalMap,
            roughness: 0.95, metalness: 0.0,
            alphaToCoverage: true,   // the built-edge dissolve (sky.js)
        })   // NOTE: the ribbon's triangles wind face DOWN, so front-side culling hides this bed from above. Turned visible
             // (side: BackSide) it is a hard-edged dark band on the bank and a stripe under ponds; the bank reads better bare.
        this._meshes = new Map()   // feature key -> mesh (dedup / reuse); bed ribbons keyed "<key>|bed"
        this._winKey = ''          // BUG-32: chunk-quantized clip window of the current stream meshes
        this._surfaceRev = null    // the road-surface revision the stream meshes were built against
        this._contentGen = -1      // PERF-19.1: water content-generation stamp at the last sync
        this._inPond = (x, z, y) => (water.pondAt(x, z)?.waterLevel ?? -Infinity) > y
        this._surfaceAt = opts.surfaceAt ?? null   // BUG-33: (x, z) → { h: composed surface, blendW: road-carve blend }
    }

    // Ensure meshes exist for every pond/stream overlapping the bbox; drop meshes whose
    // feature left the region. Cheap because feature keys are deterministic + stable.
    // BUG-32: stream ribbons are CLIPPED to the bbox, so their geometry depends on the
    // window — quantizing the window to the 64 m chunk grid keys the rebuild to chunk
    // crossings (a still camera re-syncs for free; driving rebuilds a handful of small
    // strips per crossing, same cadence as terrain chunk streaming). Ponds are compact
    // discs — built whole, reused across windows.
    /**
     * @param {number|string} [surfaceRev] a revision of the ROAD surface the ribbons are suppressed
     *   against (BUG-33) — RoadSystem.surfaceRev(), the network AND the pad carve. Which spans draw is
     *   decided by surfaceAt, so a network that lands after the ribbon was built (the async adopt), or a
     *   POI / camp pad dug or removed (QUAL-41 WORLD-01), must rebuild it — otherwise the old ribbon paints
     *   water over the new causeway or bench, or stays cut where a road or bench has gone.
     */
    sync(minX, minZ, maxX, maxZ, surfaceRev = 0) {
        const winKey = `${Math.floor(minX / 64)},${Math.floor(minZ / 64)},${Math.floor(maxX / 64)},${Math.floor(maxZ / 64)}|${surfaceRev}`
        const moved = winKey !== this._winKey
        // PERF-19.1: early-out when neither the quantized window (+ road revision) nor the water
        // system's discovered content changed since the last sync — the pond/stream enumeration
        // and mesh reconciliation below would reproduce exactly the meshes already present.
        const contentGen = this.water.contentGeneration()
        if (winKey === this._winKey && contentGen === this._contentGen) return
        this._contentGen = contentGen
        if (moved) {
            // BUG-32: both the water ribbon ('stream') and the FEAT-25 cobble bed ('bed') are window-CLIPPED. A new
            // road surface rebuilds them all; a window move only those whose window signature changed (PERF-50: a
            // stream wholly inside the window is never rebuilt while driving). Ponds are window-invariant.
            const revChanged = surfaceRev !== this._surfaceRev
            this._winKey = winKey; this._surfaceRev = surfaceRev
            if (revChanged) for (const [key, mesh] of this._meshes) {
                const kind = mesh.userData.water.kind
                if (kind === 'stream' || kind === 'bed') {
                    this.group.remove(mesh); mesh.geometry.dispose(); this._meshes.delete(key)
                }
            }
        }
        const wanted = new Set()
        for (const pond of this.water.pondsInBBox(minX, minZ, maxX, maxZ)) {
            wanted.add(pond.key)
            if (!this._meshes.has(pond.key)) {
                const m = buildPondMesh(pond, this.material)
                this._meshes.set(pond.key, m); this.group.add(m)
            }
        }
        const bbox = { minX, minZ, maxX, maxZ }
        for (const st of this.water.streamsInBBox(minX, minZ, maxX, maxZ)) {
            wanted.add(st.key)
            // FEAT-25: matching cobble bed ribbon, keyed separately so it shares the _meshes
            // dispose/reuse lifecycle. Same spans as the water → never shows where water is suppressed.
            const bedKey = st.key + '|bed'
            wanted.add(bedKey)
            const win = streamWindowSig(st, bbox)
            if (moved) for (const k of [st.key, bedKey]) {
                const m = this._meshes.get(k)
                if (m && m.userData.water.win !== win) { this.group.remove(m); m.geometry.dispose(); this._meshes.delete(k) }
            }
            const needWater = !this._meshes.has(st.key), needBed = !this._meshes.has(bedKey)
            if (!needWater && !needBed) continue
            perfEvent('water.ribbon')   // PERF-50: commit point — a stream's ribbon/bed (re)builds on this frame
            const sp = streamSpans(st, bbox, this._surfaceAt)   // once, for both
            const bm = buildStreamBedMesh(st, this.bedMaterial, bbox, this._surfaceAt, sp)
            if (needWater) {
                const strip = buildStreamMesh(st, this.material, bbox, this._surfaceAt, sp)
                const m = strip && this._surfaceAt ? buildStreamSheet(st, this.material, sp, strip, bm, this._surfaceAt, this._inPond) : strip
                if (m) { m.userData.water.win = win; this._meshes.set(st.key, m); this.group.add(m) }
            }
            if (needBed) {
                if (bm) { bm.userData.water.win = win; this._meshes.set(bedKey, bm); this.group.add(bm) }
            }
        }
        for (const [key, mesh] of this._meshes) {
            if (!wanted.has(key)) {
                this.group.remove(mesh); mesh.geometry.dispose(); this._meshes.delete(key)
            }
        }
    }

    dispose() {
        for (const mesh of this._meshes.values()) { this.group.remove(mesh); mesh.geometry.dispose() }
        this._meshes.clear(); this.material.dispose()
        // FEAT-25: release the bed material (its cobble textures are module-shared — see _cobbleTex).
        this.bedMaterial.dispose()
    }
}
