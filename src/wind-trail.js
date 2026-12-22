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
 * `WIND.uTime` is advanced once a frame by main.js. The wind look is the only look (owner, 2026-12-17, DEC-753).
 */

import * as THREE from 'three'

// uTruck / uTruckFwd: the drawn truck's centre and unit forward, world (main.js, every frame): the curtains clear the view
// of it (windTruck).
export const WIND = { uTime: { value: 0 }, uTruck: { value: new THREE.Vector3() }, uTruckFwd: { value: new THREE.Vector3(0, 0, -1) } }

export const NEAR_GONE_M = 1.5   // m from the camera: a guidance fragment is fully gone inside this
export const NEAR_FULL_M = 3.0   // m: fully drawn beyond this (the owner's 3 m)
// A zone curtain is 4 m tall and the player parks INSIDE it, so at 3 m its strands still sliced the frame (audit
// 2026-12-22). It fades over a longer reach than a road glyph, and out of the way of the truck (windTruck).
const CURTAIN_GONE_M = 3.5, CURTAIN_FULL_M = 6.5   // m from the camera
const TRUCK_GONE_M   = 1.1, TRUCK_FULL_M   = 1.7   // m from the truck's long axis (its half-width is 0.9)
const PERIOD_M  = 6.0    // m between comets on a strand
const SPEED     = 4.0    // m/s the comets run along a strand
const BASE      = 0.18   // the curtains' faint line between comets
const STRAND_BASE = 0.55 // the arrows' own line between comets (was 0.18: "a lot more visible", owner 2026-12-17)
const COMET_GAIN  = 1.8  // arrow comets: a wider, brighter head (the cubic alone peaked at 0.78 and was dim for most of the strand)
// The zone curtains (FEAT-415): strands rising up the wall, leaning as they go.
const CURTAIN_SPACING = 1.2    // m between strands round the curtain
const CURTAIN_TWIST   = 0.35   // strand spacings a strand leans per m of height
const CURTAIN_W       = 0.10   // the strand's half-width as a share of its spacing
const CURTAIN_RISE    = 1.5    // m/s the comets climb
const CURTAIN_PERIOD  = 3.0    // m between comets up a strand
const CURTAIN_GAIN    = 2.6    // lifts the curtain's 0.28 opacity to a visible line where a strand is

const f = (x) => x.toFixed(4)
const COMMON = `
uniform float uTime;
float windHash (float n) { return fract(sin(n * 12.9898) * 43758.5453); }
// One comet per period: a long tail rising to a bright head, then a sharp front. p in [0, 1).
float windComet (float p) { return p * p * p * (1.0 - smoothstep(0.92, 1.0, p)); }
float windNear (vec3 viewPos) { return smoothstep(${f(NEAR_GONE_M)}, ${f(NEAR_FULL_M)}, length(viewPos)); }
`

/**
 * Patch a MeshLambertMaterial into a guidance material: near fade always, instance colour (.r) as an alpha fade, and
 * the wind strand (reads the `aTrail` attribute `trailRibbon` writes).
 */
export function patchGuide (m) {
  m.onBeforeCompile = guideCompile
  return m
}
function guideCompile (sh) {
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
  float core = 1.0 - smoothstep(0.55, 1.0, abs(tr.y * 2.0 - 1.0));
  float ends = smoothstep(0.0, 0.15, tr.z) * (1.0 - smoothstep(0.8, 1.0, tr.z));
  float p = fract((tr.x - uTime * ${f(SPEED)}) / ${f(PERIOD_M)} + tr.w);
  return core * ends * (${f(STRAND_BASE)} + ${f(1 - STRAND_BASE)} * min(1.0, windComet(p) * ${f(COMET_GAIN)}));
}`)
    .replace('#include <color_fragment>', `#ifdef USE_COLOR
  diffuseColor.a *= vColor.r;   // the chevrons' distance fade rides the instance colour
  #endif
  diffuseColor.a *= windNear(vViewPosition) * windStrand(vTrail);
  if (diffuseColor.a < 0.01) discard;`)
}

/**
 * FEAT-415: patch a zone curtain material (main.js `_ringMat`: an open unit cylinder or box, alpha-ramped, scaled per
 * mesh). The wall becomes strands rising round it, with the near fade; the zone keeps its own colour.
 */
export function patchCurtain (m) {
  m.onBeforeCompile = curtainCompile
  return m
}
function curtainCompile (sh) {
  sh.uniforms.uTime = WIND.uTime
  sh.uniforms.uTruck = WIND.uTruck
  sh.uniforms.uTruckFwd = WIND.uTruckFwd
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
uniform vec3 uTruck, uTruckFwd;
// 0 where a strand would cross the truck on screen: the fragment's sight line passes within TRUCK_GONE_M of the truck
// and the fragment is in front of it or in it. Strands beyond the truck stay (the body hides them by depth).
float windTruck (vec3 frag) {   // view space, the camera at 0
  float d = length(frag), a = 1.0;
  for (int i = -1; i <= 1; i++) {   // three spheres along the truck cover its 4.7 m
    vec3 truck = (viewMatrix * vec4(uTruck + uTruckFwd * (1.5 * float(i)), 1.0)).xyz;
    float t = dot(truck, frag / d);
    float beyond = smoothstep(t, t + ${f(TRUCK_GONE_M)}, d);
    a = min(a, max(beyond, smoothstep(${f(TRUCK_GONE_M)}, ${f(TRUCK_FULL_M)}, length(truck - frag / d * t))));
  }
  return a;
}
float windCurtain (vec2 c) {
  float a = c.x + c.y * ${f(CURTAIN_TWIST)};
  float line = 1.0 - smoothstep(${f(CURTAIN_W)}, ${f(CURTAIN_W * 2.5)}, abs(fract(a) - 0.5) * 2.0);
  float p = fract((c.y - uTime * ${f(CURTAIN_RISE)}) / ${f(CURTAIN_PERIOD)} + windHash(floor(a)));
  return line * (${f(BASE)} + ${f(1 - BASE)} * windComet(p)) * ${f(CURTAIN_GAIN)};
}`)
    .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
  diffuseColor.a *= windCurtain(vCurtain) * windTruck(-vViewPosition)
    * smoothstep(${f(CURTAIN_GONE_M)}, ${f(CURTAIN_FULL_M)}, length(vViewPosition));`)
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
