// GATE (BUG-343): every light state a drive can reach is one the loading screen compiled.
//
// three.js keys a lit material's shader program on the NUMBER of lights of each kind in the scene. A count that was not
// compiled at load recompiles every material in view inside one frame: 3.5 to 3.8 s on Windows, "right as I exit the tunnel"
// (headlights on, by day: the tails went out of the scene and left two headlights alone, a state nobody warmed).
// This steps the lamps through a drive (mode, brake, reverse, day to night, a tunnel, a dead or flickering lamp) and a
// station and a camp fire coming and going, and holds the counts seen to the warmed ones. It also counts the lights src/
// creates: a new one is a new state, and belongs in WARM_LAMPS / the prewarm's `points` first.
//
//   node test/light-states.mjs
import { readFileSync, readdirSync } from 'node:fs'
import { WARM_LAMPS, lampsShown } from '../src/vehicle-model.js'

let fails = 0
const check = (label, ok, detail = '') => { console.log(`  ${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`); if (!ok) fails++ }
/** What three.js counts: spots, and spots with a map (the headlights). */
const key = ([h, t, r]) => `${2 * (!!h + !!t + !!r)} spots, ${2 * !!h} with a map`

const warm = new Set(WARM_LAMPS.map(key)), seen = new Map()
for (const mode of [0, 1, 2]) for (const brake of [0, 1]) for (const rev of [0, 1]) for (const night of [0, 1e-6, 0.01, 0.5, 1]) for (const lamps of [[1, 1], [0, 1], [1, 0], [0, 0], [0.2, 1]]) {
  // lit, as syncMeshesToState works it out: the brighter of the pair over the threshold; the tails throw nothing by day
  const eps = 1e-4, head = mode > 0 && Math.max(...lamps) * 50 > eps, tail = (brake ? 120 : mode ? 20 : 0) * night > eps
  seen.set(key(lampsShown(head, tail, !!rev)), { mode, brake, rev, night, lamps })
}
const cold = [...seen].filter(([k]) => !warm.has(k))
check(`${seen.size} lamp states over a drive, all of the ${warm.size} warmed`, !cold.length, JSON.stringify(cold))
check('no warmed state is counted twice', warm.size === WARM_LAMPS.length)

const src = f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')
const files = readdirSync(new URL('../src', import.meta.url), { recursive: true }).filter(f => f.endsWith('.js') && f !== 'stage.js')   // the menu stage is a scene of its own
const made = files.flatMap(f => [...src(f).matchAll(/new THREE\.(\w+Light)\(/g)].map(m => `${f.replaceAll('\\', '/')} ${m[1]}`)).sort()
const known = ['campfire.js PointLight', 'main.js DirectionalLight', 'main.js DirectionalLight', 'main.js HemisphereLight', 'main.js PointLight', 'vehicle-model.js SpotLight', 'vehicle-model.js SpotLight', 'vehicle-model.js SpotLight']
check('the lights src/ makes are the ones the prewarm knows', made.join() === known.join(), made.join(', '))
const vm = src('vehicle-model.js'), main = src('main.js')
check('the lamps go in and out through lampsShown only', vm.includes('const shown = lampsShown(lit(headlightSpots), lit(tailSpots), lit(reverseSpots))') && !/(headlight|tail|reverse)Spots\) s\.visible/.test(vm))
check('a load holds its screen until the shaders are built', /isGroundReady: .*_shadersWarm\(\)/.test(main))

if (fails) { console.log(`\nlight-states: ${fails} FAIL`); process.exit(1) }
console.log('\nlight-states: all ok')
