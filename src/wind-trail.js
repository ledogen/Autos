/**
 * src/wind-trail.js — FEAT-414: the WIND look. Thin ribbons with comets of light running along them: "currents in the
 * wind, swoopy magical trails ... an effect we can later use for spirit interactions in the world" (owner, 2026-12-17).
 * No texture (ART-STYLE rule 1): the streak is maths on a per-vertex trail coordinate, so any curve becomes a trail by
 * running it through `trailRibbon` and drawing it with a `patchGuide` material.
 *
 * Also home to the camera-near fade every guidance glyph shares (owner: "fade out when the camera is near (3m?)"). It
 * runs per FRAGMENT on the interpolated view position, not per object, so a camera inside the junction board sees
 * the part around its lens vanish instead of a screen-filling slab (the art pass's cyan flood, frames 0050-0051).
 *
 * THE SWITCH IS A UNIFORM. `WIND.uWind` (0 = the flat look, 1 = wind) is read by every material patched here, so
 * flipping looks never compiles a program: the program set is fixed from load (FEAT-414 budget). `WIND.uTime` is
 * advanced once a frame by main.js.
 */

import * as THREE from 'three'

export const WIND = { uWind: { value: 0 }, uTime: { value: 0 } }

export const NEAR_GONE_M = 1.5   // m from the camera: a guidance fragment is fully gone inside this
export const NEAR_FULL_M = 3.0   // m: fully drawn beyond this (the owner's 3 m)
const PERIOD_M  = 6.0    // m between comets on a strand
const SPEED     = 4.0    // m/s the comets run along a strand
const BASE      = 0.18   // the strand's own faint line between comets, × the material's opacity
// The zone curtains (FEAT-415): strands rising up the wall, leaning as they go.
const CURTAIN_SPACING = 1.2    // m between strands round the curtain
const CURTAIN_TWIST   = 0.35   // strand spacings a strand leans per m of height
const CURTAIN_W       = 0.10   // the strand's half-width as a share of its spacing
const CURTAIN_RISE    = 1.5    // m/s the comets climb
const CURTAIN_PERIOD  = 3.0    // m between comets up a strand
const CURTAIN_GAIN    = 2.6    // lifts the curtain's 0.28 opacity to a visible line where a strand is

const f = (x) => x.toFixed(4)
const COMMON = `
uniform float uWind;
uniform float uTime;
float windHash (float n) { return fract(sin(n * 12.9898) * 43758.5453); }
// One comet per period: a long tail rising to a bright head, then a sharp front. p in [0, 1).
float windComet (float p) { return p * p * p * (1.0 - smoothstep(0.92, 1.0, p)); }
float windNear (vec3 viewPos) { return smoothstep(${f(NEAR_GONE_M)}, ${f(NEAR_FULL_M)}, length(viewPos)); }
`

/**
 * Patch a MeshLambertMaterial into a guidance material: near fade always, instance colour (.r) as an alpha fade, and
 * the wind strand when WIND.uWind is 1 (reads the `aTrail` attribute `trailRibbon` writes; a flat-look geometry has
 * none, which reads as zeros and is multiplied away by uWind = 0).
 */
export function patchGuide (m) {
  m.onBeforeCompile = guideCompile
  return m
}
function guideCompile (sh) {
  sh.uniforms.uWind = WIND.uWind
  sh.uniforms.uTime = WIND.uTime
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 aTrail;\nvarying vec4 vTrail;')
    .replace('#include <uv_vertex>', `#include <uv_vertex>
  vTrail = aTrail;
  #ifdef USE_INSTANCING
  vTrail.w += dot(instanceMatrix[3].xz, vec2(0.031, 0.017));   // each chevron's comets out of step with the next
  #endif`)
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>${COMMON}varying vec4 vTrail;
float windStrand (vec4 tr) {   // tr = (m along the strand, 0..1 across, 0..1 along, phase)
  float core = 1.0 - smoothstep(0.35, 1.0, abs(tr.y * 2.0 - 1.0));
  float ends = smoothstep(0.0, 0.15, tr.z) * (1.0 - smoothstep(0.8, 1.0, tr.z));
  float p = fract((tr.x - uTime * ${f(SPEED)}) / ${f(PERIOD_M)} + tr.w);
  return core * ends * (${f(BASE)} + ${f(1 - BASE)} * windComet(p));
}`)
    .replace('#include <color_fragment>', `#ifdef USE_COLOR
  diffuseColor.a *= vColor.r;   // the chevrons' distance fade rides the instance colour
  #endif
  diffuseColor.a *= windNear(vViewPosition) * mix(1.0, windStrand(vTrail), uWind);
  if (diffuseColor.a < 0.01) discard;   // the flat look writes depth: a faded fragment must not hide what is behind it`)
}

/**
 * FEAT-415: patch a zone curtain material (main.js `_ringMat`: an open unit cylinder or box, alpha-ramped, scaled per
 * mesh). Flat look: untouched. Wind look: the wall becomes strands rising round it, with the near fade.
 */
export function patchCurtain (m) {
  m.onBeforeCompile = curtainCompile
  return m
}
function curtainCompile (sh) {
  sh.uniforms.uWind = WIND.uWind
  sh.uniforms.uTime = WIND.uTime
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vCurtain;')
    .replace('#include <project_vertex>', `#include <project_vertex>
  {   // (strands round the wall, metres up it): the mesh scale gives the real perimeter and height
    float sx = length(modelMatrix[0].xyz), sy = length(modelMatrix[1].xyz), sz = length(modelMatrix[2].xyz);
    float per = 6.2831853 * length(position.xz) * 0.5 * (sx + sz);   // ponytail: a box reads ~11% long; fine for a pattern
    vCurtain = vec2(vAlphaMapUv.x * max(1.0, floor(per / ${f(CURTAIN_SPACING)} + 0.5)), vAlphaMapUv.y * sy);
  }`)
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>${COMMON}varying vec2 vCurtain;
float windCurtain (vec2 c) {
  float a = c.x + c.y * ${f(CURTAIN_TWIST)};
  float line = 1.0 - smoothstep(${f(CURTAIN_W)}, ${f(CURTAIN_W * 2.5)}, abs(fract(a) - 0.5) * 2.0);
  float p = fract((c.y - uTime * ${f(CURTAIN_RISE)}) / ${f(CURTAIN_PERIOD)} + windHash(floor(a)));
  return line * (${f(BASE)} + ${f(1 - BASE)} * windComet(p)) * ${f(CURTAIN_GAIN)};
}`)
    .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
  diffuseColor.a *= mix(1.0, windCurtain(vCurtain) * windNear(vViewPosition), uWind);`)
}

/**
 * Ribbons along curves. strands: [{ pts: Vector3[], normal: Vector3 | (p) => Vector3, w, seed }]. `normal` is the
 * plane the ribbon lies in (up for a glyph on the road, radial for one wrapped round a cylinder). The width swells in
 * the middle and thins to 40 % at the ends, a brush stroke. Writes position, normal and aTrail (see windStrand).
 */
export function trailRibbon (strands) {
  const pos = [], nor = [], tr = [], idx = []
  const t = new THREE.Vector3(), n = new THREE.Vector3(), side = new THREE.Vector3()
  for (const { pts, normal, w, seed = 0 } of strands) {
    const cum = [0]
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]))
    const len = cum.at(-1) || 1, base = pos.length / 3
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], u = cum[i] / len
      t.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize()
      n.copy(typeof normal === 'function' ? normal(p) : normal)
      side.crossVectors(t, n).normalize().multiplyScalar(w / 2 * (0.4 + 0.6 * Math.sin(Math.PI * u)))
      for (const s of [-1, 1]) {
        pos.push(p.x + side.x * s, p.y + side.y * s, p.z + side.z * s)
        nor.push(n.x, n.y, n.z)
        tr.push(cum[i], s < 0 ? 0 : 1, u, seed)
      }
      if (i) { const a = base + 2 * (i - 1); idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('aTrail', new THREE.Float32BufferAttribute(tr, 4))
  g.setIndex(idx)
  return g
}
