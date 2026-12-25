// GATE (BUG-344, DEC-895): the world's lamps and point lights come and go together, so a drive has two light states and a load builds both.
//
// three.js keys a lit material's shader program on the NUMBER of lights of each kind in the scene. A count that was not
// compiled at load recompiles every material in view inside one frame: 3.5 to 3.8 s on Windows, "right as I exit the tunnel".
// src/light-set.js keeps the counts to nothing or all eight (or, its other setting, the lamps together and the point lights
// one by one: four). This runs its switch over every combination of lit lights under both settings, holds every spot and point
// light src/ makes to that list, and checks that three's lights chunk still takes the patch that makes a dark light cheap.
//
//   node test/light-states.mjs
import { readFileSync, readdirSync } from 'node:fs'
import * as THREE from 'three'
import { LIGHT_SET, switchLights, lightStates, installLightSkip } from '../src/light-set.js'
import { installShadowEdgeFade, installNearShadowCoupling } from '../src/shadow-fade.js'
import { CampfireFx } from '../src/campfire.js'

let fails = 0
const check = (label, ok, detail = '') => { console.log(`  ${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`); if (!ok) fails++ }

// The six lamps, the camp fire's light and the station's, as main.js lists them.
const lights = [...Array.from({ length: 6 }, () => new THREE.SpotLight()), new THREE.PointLight(), new THREE.PointLight()]
const count = on => `${on.filter(l => l.isSpotLight).length}+${on.filter(l => l.isPointLight).length}`
for (const [set, want] of [[['isSpotLight', 'isPointLight'], '0+0 6+2'], [['isSpotLight'], '0+0 6+0 6+1 6+2']]) {
  const built = lightStates(lights, set).map(count), seen = new Set()
  let wrong = 0
  for (let m = 0; m < 256; m++) {
    lights.forEach((l, k) => { l.intensity = m >> k & 1 ? 0.2 : 0 })
    switchLights(lights, set)
    seen.add(count(lights.filter(l => l.visible)))
    if (lights.some(l => l.intensity && !l.visible) || (!m && lights.some(l => l.visible))) wrong++
  }
  check(`${set.join(' + ')} together: every combination of lit lights is one of ${want}, and all of those are built`, built.join(' ') === want && [...seen].sort().join(' ') === want, `built ${built}, seen ${[...seen]}`)
  check('...a lit light is always in the scene, and none is when nothing is lit', !wrong, `${wrong} of 256`)
}
check('the lamps are in the set that goes together', LIGHT_SET.includes('isSpotLight'))

// Every light that can come and go is in main.js's LIGHTS, and only light-set.js says who is in the scene.
const src = f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')
const files = readdirSync(new URL('../src', import.meta.url), { recursive: true }).map(f => f.replaceAll('\\', '/')).filter(f => f.endsWith('.js') && f !== 'stage.js')   // the menu stage is a scene of its own
const made = files.flatMap(f => [...src(f).matchAll(/new (?:THREE\.)?(\w+Light)\(/g)].map(m => `${f} ${m[1]}`)).sort()
const known = ['campfire.js PointLight', 'main.js DirectionalLight', 'main.js DirectionalLight', 'main.js HemisphereLight', 'main.js PointLight', 'vehicle-model.js SpotLight', 'vehicle-model.js SpotLight', 'vehicle-model.js SpotLight']
check("src/ makes no light but the sun's two, the sky's and the eight", made.join() === known.join(), made.join(', '))
const vm = src('vehicle-model.js'), main = src('main.js')
check('the eight are the list main.js switches', main.includes('const LIGHTS = [...lamps, campfire.light, _poiLight], LIGHT_STATES = lightStates(LIGHTS)') && vm.includes('const lamps = [...headlightSpots, ...tailSpots, ...reverseSpots]'))
check('...right before the frame is drawn', /switchLights\(LIGHTS\)\n\s*renderer\.render\(scene, camera\)/.test(main))
const switched = files.filter(f => f !== 'light-set.js').flatMap(f => [...src(f).matchAll(/^.*(?:[lL]ight|Spots?(?:\[\w+\])?|\b(?:sun|sunFar|ambient))\.visible = .*$/gm)].map(m => `${f}: ${m[0].trim()}`))
check('nothing else takes a light in or out', !switched.length, switched.join('; '))
process.on('unhandledRejection', () => {})   // the fire's model, which node has no server for
const camp = new THREE.Group(), fire = new CampfireFx(camp), dark = []
for (const [what, act, lit] of [['before a camp', () => {}, false], ['lit', () => fire.show(3, 1, 5), true], ['burnt out', () => fire.setDead(true), false], ['relit', () => fire.setDead(false), true], ['gone', () => fire.hide(), false]]) {
  act(); fire.update(0.016, 1)
  if (fire.light.intensity > 0 !== lit || fire.light.parent !== camp) dark.push(what)
}
check("the camp fire's light is never inside a hidden group, and is dark whenever no fire burns", !dark.length, dark.join(', '))
fire.show(3, 1, 5); fire.update(0.016, 1)
const at = fire.light.position
check('...and hangs over the flames', Math.hypot(at.x - 3, at.z - 5) < 0.2 && at.y > 1.2 && at.y < 1.7, JSON.stringify(at))
const glbs = readdirSync(new URL('../assets/models', import.meta.url)).filter(f => f.endsWith('.glb')).filter(f => { const b = readFileSync(new URL('../assets/models/' + f, import.meta.url)); return b.toString('utf8', 20, 20 + b.readUInt32LE(12)).includes('KHR_lights_punctual') })
check('no model brings a light of its own', !glbs.length, glbs.join(', '))

// The patch, on the chunks as main.js leaves them. A three.js upgrade that moves the text turns this red.
const warned = [], warn = console.warn
console.warn = (...a) => warned.push(a.join(' '))
installShadowEdgeFade({ fadeStart: 0.82 }); installNearShadowCoupling(); installLightSkip()
console.warn = warn
const LFB = THREE.ShaderChunk.lights_fragment_begin, inside = LFB.slice(LFB.indexOf('if ( spotsOn'), LFB.indexOf('NUM_DIR_LIGHTS'))
check("three's lights chunk takes the patch: a dark light is stepped over", !warned.length && ['pointsOn', 'spotsOn', 'pointLight.color', 'spotLight.color'].every(s => LFB.includes(`if ( ${s} != vec3( 0.0 ) ) {`)), warned.join('; '))
check('...with no lookup inside the test that needs screen derivatives (Direct3D would run both sides)', inside.includes('textureLod( spotLightMap') && !/texture2D|vSpotLightCoord\[ i \]\.xyz/.test(inside))
check('...the braces close', LFB.split('{').length === LFB.split('}').length)
check('...before any material compiles, and the clouds read the chunk after', main.indexOf('installLightSkip()\n') > 0 && main.indexOf('installLightSkip()\n') < main.indexOf('createVehicleModel(scene') && src('clouds.js').includes('const skyFill = () =>'))
check('a load holds its screen until the shaders are built', /isGroundReady: .*_shadersWarm\(\)/.test(main))

// The bound: a frame that issued a whole state (~50 programs) lost a button press on the PC's menu. What a frame may add is what the driver has room for.
const cap = n => +main.match(new RegExp(`${n} = \\{ flying: (\\d+)`))?.[1]
check('the sweep keeps at most 16 programs at the driver behind a loading screen, 1 on the menu and in play', cap('SWEEP_LOAD') <= 16 && cap('SWEEP_PLAY') === 1, `${cap('SWEEP_LOAD')}, ${cap('SWEEP_PLAY')}`)
check('...and every program it issues counts against that', main.includes('flying < most && _sweepIssue(_lampSweepI, most - flying, ms)') && main.includes('progs.length - n0 < most') && !/compileAsync|renderer\.compile\(/.test(files.filter(f => !['light-set.js', 'exposure.js'].includes(f))   /* the meter's own one program, at boot */
  .map(src).join('').replace(/\/\/.*/g, '')))
check('...and a state is drawn only when none is still at the driver', /else if \(!flying && /.test(main))
check('a load asks for the first stream, bore and driveway too, and for all three faces of a terrain chunk', ['waterRenderer?.material', 'waterRenderer?.bedMaterial', 'terrainSystem?.boreFloorMaterial', 'terrainBake?.chunkMaterials()'].every(m => main.slice(main.indexOf('function _standIns')).split('scene.add(_standInGroup')[0].includes(m)))

// Every kind of material in the shipped .glbs has a stand-in at the load, so a job's cargo, which loads in play, builds no shader there.
const { MODEL_KINDS, kindMaterials } = await import('../src/model-service.js')
const { PROP_MODELS } = await import('../data/prop-models.js')
const missing = new Set()
for (const url of new Set(Object.values(PROP_MODELS).map(m => m.url))) {
  const b = readFileSync(new URL('../' + url, import.meta.url)), g = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)))
  for (const p of (g.meshes ?? []).flatMap(m => m.primitives)) {
    const m = g.materials?.[p.material] ?? {}, pbr = m.pbrMetallicRoughness ?? {}, col = p.attributes.COLOR_0
    const kind = (m.doubleSided ? '2' : '') + (m.alphaMode === 'BLEND' ? 'b' : '') + (pbr.baseColorTexture ? 'm' : '') + (col !== undefined ? 'c' : '')
    const odd = [m.alphaMode === 'MASK' && 'cut-out', m.normalTexture && 'normal map', pbr.metallicRoughnessTexture && 'roughness map', m.emissiveTexture && 'emissive map',
      p.attributes.NORMAL === undefined && 'no normals', p.attributes.TANGENT !== undefined && 'tangents', col !== undefined && g.accessors[col].type !== 'VEC3' && 'vertex alpha',
      ...Object.keys(m.extensions ?? {})].filter(Boolean)
    if (odd.length || !MODEL_KINDS.includes(kind)) missing.add(`${url}: ${m.name} is "${kind}" ${odd}`)
  }
}
check(`every material of the shipped models is one of the ${MODEL_KINDS.length} kinds a load builds`, !missing.size, [...missing].slice(0, 5).join('; '))
check('...and the load stands in for them and for the parcels in the bed', kindMaterials().length === MODEL_KINDS.length && /_bootWarm = new[^}]*\.\.\.kindMaterials\(\), parcelMat\]/.test(main))

if (fails) { console.log(`\nlight-states: ${fails} FAIL`); process.exit(1) }
console.log('\nlight-states: all ok')
