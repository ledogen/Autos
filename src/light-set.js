/**
 * src/light-set.js — which lamps and point lights are in the world's scene, and what a dark one costs (BUG-344, DEC-895).
 *
 * three.js writes the NUMBER of lights of each kind into every lit material's shader program, so a count not built before
 * rebuilds every material in view inside one frame: 3.5 to 3.8 s on Windows (Direct3D's compiler). So the counts are kept to
 * two: nothing lit (by day, as if the lights did not exist), or, as soon as ANY of them is lit, all of them. A dark one in
 * the second state costs a compare: installLightSkip() has the shader step over a light whose color is zero.
 *
 * main.js switches them right before it draws (switchLights) and builds every state behind the loading screen (_lampSweepStep).
 * Gate: test/light-states.mjs.
 */
import * as THREE from 'three'

/**
 * The kinds of light that come and go TOGETHER. The other setting is ['isSpotLight']: the six truck lamps together, while the
 * station's light and the camp fire's are in the scene only while lit (DEC-300's cut-off): four states, not two. It is the
 * one to take if a driver runs the skipped lights all the same.
 */
export const LIGHT_SET = ['isSpotLight', 'isPointLight']

const inSet = (l, set) => set.some(k => l[k])

/** Puts `lights` in or out of the scene for this frame, by their intensities. */
export function switchLights (lights, set = LIGHT_SET) {
  const lit = l => l.intensity > 1e-4, any = lights.some(lit)
  for (const l of lights) l.visible = inSet(l, set) ? any : lit(l)
}

/** Every state switchLights can reach, one of each count: the lights in the scene in it. */
export function lightStates (lights, set = LIGHT_SET) {
  const all = lights.filter(l => inSet(l, set)), rest = lights.filter(l => !inSet(l, set))
  return [[], ...Array.from({ length: rest.length + 1 }, (_, n) => [...all, ...rest.slice(0, n)])]
}

/**
 * Builds the programs of one state, synchronously, so no rendered frame ever sees the borrowed lights. With `part` (anything
 * with the scene's traverse()) it only issues the compile of those objects, which never waits on the driver; without, it
 * DRAWS the whole scene, once the programs are ready (BUG-186). BUG-175: a program's first draw still has the driver build
 * its pipeline, 150 ms for the first headlights, so that happens here too: into one scissored pixel of the canvas (the same
 * framebuffer, so the same pipelines), which the next frame overwrites.
 */
export function buildLightState (lights, state, renderer, scene, camera, part = null) {
  const was = lights.map(l => l.visible)
  for (const l of lights) l.visible = state.includes(l)
  renderer.compile(part ?? scene, camera, scene)   // before a draw too: it sets this state's counts BEFORE the shadow pass, whose depth programs are keyed on them (three sets them after it)
  if (!part) {
    renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1)
    renderer.render(scene, camera)
    renderer.setScissorTest(false)
  }
  lights.forEach((l, k) => { l.visible = was[k] })
}

/**
 * Patches three's lights chunk so a spot or point light whose color is zero is stepped over (three r184 shades it all the
 * same): one test round all the lights of a kind, one round each. Both read uniforms, so a whole draw takes one side.
 *
 * Nothing inside the test may need screen derivatives, or Direct3D's compiler runs both sides: the headlights' cookie is
 * read at mip 0, and its coordinate is worked out in the fragment shader instead of arriving as a varying. The varying stays
 * for spots that cast a shadow (the debug panel's switch), whose lookup is three's own.
 *
 * Runs once, before any lit material compiles (main.js, with shadow-fade.js's patches).
 */
export function installLightSkip () {
  const C = THREE.ShaderChunk, out = {}
  if (C.lights_fragment_begin.includes('spotsOn')) return   // already patched
  let missed = null
  const edit = (name, a, b) => {
    const s = out[name] ?? C[name]
    if (!s.includes(a)) missed = `${name}: ${a}`
    out[name] = s.replace(a, b)
  }
  for (const [k, N] of [['point', 'NUM_POINT_LIGHTS'], ['spot', 'NUM_SPOT_LIGHTS']]) {
    const loop = `#pragma unroll_loop_start\n\tfor ( int i = 0; i < ${N}; i ++ ) {`, end = '\t}\n\t#pragma unroll_loop_end\n'
    edit('lights_fragment_begin', loop, `vec3 ${k}sOn = vec3( 0.0 );
	${loop}
		${k}sOn += ${k}Lights[ i ].color;
${end}	if ( ${k}sOn != vec3( 0.0 ) ) {
	${loop}`)
    const from = `${k}Light = ${k}Lights[ i ];`, s = out.lights_fragment_begin, at = s.indexOf(from), to = s.indexOf(end, at)
    if (at < 0 || to < 0) { missed = `lights_fragment_begin: the ${k} loop`; break }
    out.lights_fragment_begin = s.slice(0, at) + from + `\n\t\tif ( ${k}Light.color != vec3( 0.0 ) ) {` + s.slice(at + from.length, to) + '\t\t}\n' + end + '\t}\n' + s.slice(to + end.length)
  }
  edit('lights_fragment_begin', 'spotLightCoord = vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w;',
    'vec4 cookieAt = spotLightMatrix[ i ] * vec4( geometryPosition * mat3( viewMatrix ) + cameraPosition, 1.0 );\n\t\t\tspotLightCoord = cookieAt.xyz / cookieAt.w;')
  edit('lights_fragment_begin', 'texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy )', 'textureLod( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy, 0.0 )')
  const coords = '#if NUM_SPOT_LIGHT_COORDS > 0', cast = '#if NUM_SPOT_LIGHT_SHADOWS > 0'
  edit('shadowmap_pars_vertex', coords, cast)
  edit('shadowmap_vertex', coords, cast)
  edit('shadowmap_pars_fragment', coords, `${coords}\n\n\tuniform mat4 spotLightMatrix[ NUM_SPOT_LIGHT_COORDS ];\n\n#endif\n\n${cast}`)
  // A three.js upgrade changed a chunk: loud in the console and red in the gate, soft in play (dark lights cost their full shading).
  if (missed) { console.warn('[light-set] the lights chunk changed shape, dark lights are not skipped:', missed); return }
  Object.assign(C, out)
}
