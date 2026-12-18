// FEAT-414 gate: the guidance looks. Pure node (no GPU), so it pins what can break without a browser:
//   1. every shader anchor wind-trail.js replaces exists in this three's Lambert source (a three upgrade that renames
//      one would silently drop the near fade or the strand, and the game would just draw the old way);
//   2. the trail ribbons are finite and their trail coordinate is in range;
//   3. every drawn glyph geometry is finite.
import * as THREE from 'three'
import { check, done } from './lib/check.mjs'
import { WIND, patchGuide, patchCurtain, trailRibbon } from '../src/wind-trail.js'
import { GpsSystem } from '../src/gps.js'

const LIB = THREE.ShaderLib.lambert
const expand = (src) => src.replace(/#include <(\w+)>/g, (_, k) => THREE.ShaderChunk[k] ?? '')
for (const [name, patch, marks] of [
  ['guide', patchGuide, ['vTrail = aTrail', 'windStrand(vTrail)', 'diffuseColor.a *= vColor.r']],
  ['curtain', patchCurtain, ['vCurtain = vec2', 'windCurtain(vCurtain)']],
]) {
  const m = patch(new THREE.MeshLambertMaterial())
  const sh = { uniforms: {}, vertexShader: LIB.vertexShader, fragmentShader: LIB.fragmentShader }
  m.onBeforeCompile(sh)
  const src = sh.vertexShader + sh.fragmentShader
  check(`${name}: every patch anchor found`, marks.every(k => src.includes(k)), marks.filter(k => !src.includes(k)).join(', '))
  check(`${name}: uniform is the shared clock`, sh.uniforms.uTime === WIND.uTime)
  // the varyings the patch reads are declared by the chunks it lands after
  const frag = expand(sh.fragmentShader)
  check(`${name}: vViewPosition is declared in the fragment`, /varying vec3 vViewPosition/.test(frag))
  if (name === 'curtain') check('curtain: vAlphaMapUv is written before the patch reads it', expand(sh.vertexShader).indexOf('vAlphaMapUv =') < expand(sh.vertexShader).indexOf('vCurtain = vec2'))
}

const g = trailRibbon([{ pts: [new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(2, 0, 1)], normal: new THREE.Vector3(0, 1, 0), w: 0.3, seed: 0.2 }])
const P = g.attributes.position.array, T = g.attributes.aTrail.array
check('ribbon: positions finite', P.every(Number.isFinite))
check('ribbon: 2 verts per point, 2 tris per span', g.attributes.position.count === 6 && g.index.count === 12)
check('ribbon: along-coordinate runs 0..1', T[2] === 0 && Math.abs(T[T.length - 2] - 1) < 1e-6)

const gps = new GpsSystem(new THREE.Scene(), { getRoute: () => null, getCar: () => ({ x: 0, z: 0 }) })
const geos = [gps._chev, gps._arrow, gps._startArrow, gps._ring, gps._objArrow].map(o => o.geometry)
check('every drawn geometry is finite', geos.every(q => q.attributes.position.array.every(Number.isFinite)))
check('every glyph carries a trail coordinate', geos.every(q => q.attributes.aTrail))
done()
