// test/dist-assets.mjs — deploy-manifest gate.
//
// Every runtime asset fetched BY URL (the GLBs) is invisible to the bundler, so
// vite.config.js's copyRuntimeAssets plugin is the only thing that puts it in dist/. That list
// silently drifted once already: models added after FEAT-60 were never added to it, so they 404'd
// in the DEPLOYED build only and rendered as model-service.js's pink-cube fallback. Dev never
// caught it — the Vite dev server serves the whole project root regardless of the plugin.
//
// This gate closes the loop WITHOUT running a build: for every model URL the registries declare,
// assert (a) the file exists on disk and (b) the copy plugin's rule actually covers it. The rule is
// "everything in RUNTIME_ASSETS, plus every *.glb in assets/models/", so (b) also means asserting
// the plugin still enumerates the directory rather than reverting to a hand-kept allowlist.
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PROP_MODELS } from '../data/prop-models.js'
import { VEHICLE_MODELS } from '../data/vehicle-models.js'
import { ITEMS } from '../data/items.js'
import * as DIALOGUE from '../data/dialogue.js'
import { PEOPLE, FIGURES, AT_POI } from '../data/people.js'
import { whoAt, figureKey } from '../src/people.js'
import { CAST, POOL_N, portraitUrl, figureFor } from '../src/portraits.js'
import { POI_ROSTER, YARD_POOLS, MAILBOX_POOL, ROUTE_HOUSE_POOL } from '../src/poi.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const cfg = readFileSync(join(ROOT, 'vite.config.js'), 'utf8')

let failed = 0
const fail = (msg) => { console.error(`[FAIL] ${msg}`); failed++ }

// (b) the plugin must enumerate assets/models/ — an allowlist is the drift bug, by construction.
const globs = /readdirSync\(resolve\(root, 'assets\/models'\)\)/.test(cfg)
if (!globs) {
  fail("vite.config.js no longer enumerates assets/models/ — a hand-kept .glb allowlist WILL drift " +
       'and ship pink cubes to Pages. Keep the readdirSync glob.')
}

// Explicit entries the plugin lists by hand (today just CREDITS.md). Without the glob those are
// ALL the copy plugin ships, so coverage falls back to the literal list and names each casualty.
const listed = new Set([...cfg.matchAll(/^\s*'([^']+)',$/gm)].map((m) => m[1]))
const covered = (url) => listed.has(url) || (globs && /^assets\/models\/[^/]+\.glb$/.test(url))

// (a) every declared model URL exists and is covered by the copy rule.
const urls = new Map()   // url → declaring keys
for (const [reg, table] of [['PROP_MODELS', PROP_MODELS], ['VEHICLE_MODELS', VEHICLE_MODELS], ['PEOPLE', PEOPLE]]) {
  for (const [key, spec] of Object.entries(table)) {
    if (!spec?.url) continue
    urls.set(spec.url, [...(urls.get(spec.url) ?? []), `${reg}.${key}`])
  }
}
for (const [url, keys] of urls) {
  if (!existsSync(join(ROOT, url))) fail(`${keys.join(', ')} → '${url}' does not exist on disk`)
  else if (!covered(url)) fail(`${keys.join(', ')} → '${url}' is not copied into dist/ by vite.config.js (it will 404 on Pages)`)
}

// FEAT-74: every registry TAG has a consumer — a roster slot's modelPool or a yard pool. A tag nothing
// names is a shipped model the game can never place (the produce stall sat that way for two months).
// ORPHANS are deliberate and say why; delete the line when the consumer lands.
const ORPHANS = {}   // FEAT-50 retired the last one: the gas pump's 'gasPump' tag is the gasPump slot's pool
const named = new Set([...POI_ROSTER.map((s) => s.modelPool), ...Object.values(YARD_POOLS), MAILBOX_POOL, ROUTE_HOUSE_POOL].filter(Boolean))
for (const [key, spec] of Object.entries(PROP_MODELS)) {
  for (const tag of spec?.tags ?? []) {
    if (!named.has(tag) && !ORPHANS[tag]) fail(`PROP_MODELS.${key} carries tag '${tag}', which no roster modelPool or YARD_POOLS names — it can never spawn`)
  }
}
for (const tag of Object.keys(ORPHANS)) {
  if (named.has(tag)) fail(`ORPHANS.${tag} now has a consumer — delete its line`)
}

// Sanity: the directory the glob reads is non-empty and holds the default vehicle. Guards a
// mis-typed path in the plugin silently copying nothing.
const glbs = existsSync(join(ROOT, 'assets/models'))
  ? readdirSync(join(ROOT, 'assets/models')).filter((f) => f.endsWith('.glb'))
  : []
if (!glbs.includes('ranger.glb')) fail('assets/models/ranger.glb (default vehicle) missing from the model directory')

// FEAT-122: every catalog item's thumbnail exists and the plugin enumerates assets/items/.
if (!/readdirSync\(resolve\(root, 'assets\/items'\)\)/.test(cfg)) {
  fail("vite.config.js no longer enumerates assets/items/ — inventory thumbnails will 404 on Pages")
}
for (const [id, it] of Object.entries(ITEMS)) {
  const f = it.thumb ?? id
  if (!existsSync(join(ROOT, `assets/items/${f}.png`))) fail(`ITEMS.${id} has no thumbnail assets/items/${f}.png (render it: assets/models/src/items.py)`)
}

// DEC-832: every speaker in data/dialogue.js has a face of their own on disk, the pool is whole, a name keeps its face, and
// the plugin enumerates assets/portraits/.
if (!/readdirSync\(resolve\(root, 'assets\/portraits'\)\)/.test(cfg)) fail('vite.config.js no longer enumerates assets/portraits/ — faces will 404 on Pages')
const speakers = new Set()
JSON.stringify(DIALOGUE, (k, v) => { if (k === 'speaker') speakers.add(v); return v })
if (speakers.size < 5) fail(`only ${speakers.size} speakers found in data/dialogue.js`)
for (const s of speakers) if (!CAST[s]) fail(`speaker "${s}" (data/dialogue.js) has no portrait of their own (src/portraits.js CAST)`)
const faces = [...Object.keys(CAST).map((n) => portraitUrl(n)), ...['m', 'f'].flatMap((p) => Array.from({ length: POOL_N }, (_, i) => `assets/portraits/${p}${i}.png`))]
for (const f of faces) if (!existsSync(join(ROOT, f))) fail(`${f} is missing (render it: assets/models/src/portraits.py)`)
const hits = new Set(Array.from({ length: 400 }, (_, i) => portraitUrl(`Name ${i}`, i % 2 ? 'male' : 'female')))
if (hits.size !== 2 * POOL_N || [...hits].some((f) => !faces.includes(f))) fail(`the name hash reaches ${hits.size} of the ${2 * POOL_N} pool faces`)
if (portraitUrl('Deb Hadley', 'female') !== 'assets/portraits/f4.png') fail(`the name hash moved: Deb Hadley is now ${portraitUrl('Deb Hadley', 'female')}`)

// DEC-836: every speaker but the ring card's phone, and every pool face, has a figure, and it is the person on the card.
const FIG = /^person-([a-z]+\d?)-(stand|wave|lean|sit|chair)$/
const face = (url) => url.match(/([a-z]+\d?)\.png$/)[1]
const same = (name, sex, pose) => {
  const key = figureFor(name, sex, pose)
  if (!PEOPLE[key]) fail(`${name} (${pose}) → '${key}', which is no figure in data/people.js`)
  else if (key.match(FIG)[1] !== face(portraitUrl(name, sex))) fail(`${name} is ${portraitUrl(name, sex)} on the card and ${key} in the world`)
}
// Whoever speaks in person (a card without `phone`) stands somewhere: data/people.js AT_POI, or a name the offer board gives, or
// Katie, who has the picnic (test/camp-gear.mjs). Whoever only ever calls stands nowhere.
const inPerson = new Set(), there = new Set(Object.values(AT_POI).flat().map((p) => p.name))
JSON.stringify(DIALOGUE, (k, v) => { if (v?.speaker && !v.phone) inPerson.add(v.speaker); return v })
for (const s of inPerson) if (!['Phone', 'Uncle Larry', 'Katie'].includes(s) && !there.has(s)) fail(`${s} speaks in person and stands nowhere (data/people.js AT_POI)`)
for (const s of there) if (!inPerson.has(s)) fail(`${s} stands in the world and is only ever on the phone`)
{ const larry = whoAt({ type: 'larrysHouse', jobs: true }, [{ sex: 'male', first: 'Larry', nick: null, last: null }])   // the offer board's row for him
  if (larry.length !== 1 || figureKey(larry[0]) !== figureFor('Uncle Larry')) fail(`Larry's place has ${larry.map(figureKey)}, not the man on the card`)
  if (whoAt({ type: 'gasPump', jobs: false }, [{ sex: 'male', first: 'Earl' }]).length) fail('a place that posts no work has a giver standing at it') }
for (const n of [...speakers, ...Object.keys(CAST)]) if (n !== 'Phone') for (const pose of ['stand', 'wave', 'sit']) same(n, null, pose)
for (let i = 0; i < 400; i++) for (const sex of ['male', 'female', null]) same(`Name ${i}`, sex, 'wave')
if (figureFor('Phone') !== null) fail('the ring card\'s phone has a figure')
if (figureFor('Katie', null, 'sit') !== 'person-katie-sit') fail(`Katie sits as ${figureFor('Katie', null, 'sit')}`)
for (const f of faces.map(face)) if (f !== 'phone' && !FIGURES[f]?.includes('stand')) fail(`portrait ${f} has no standing figure (assets/models/src/people.py)`)
for (const p of ['m', 'f']) for (let i = 0; i < POOL_N; i++) if (!FIGURES[p + i]?.includes('wave')) fail(`pool face ${p}${i} has no waving figure`)
for (const f of glbs) if (f.startsWith('person-') && !PEOPLE[f.slice(0, -4)]) fail(`${f} is on disk and not in data/people.js`)
for (const [key, spec] of Object.entries(PEOPLE)) {
  if (spec.knockable || !spec.collision?.size) fail(`PEOPLE.${key}: a person is a fixed solid (DEC-836)`)
  if (!existsSync(join(ROOT, spec.url))) continue
  const b = readFileSync(join(ROOT, spec.url)), j = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)))
  const prims = j.meshes.flatMap((m) => m.primitives), box = prims.map((p) => j.accessors[p.attributes.POSITION])
  const tris = prims.reduce((n, p) => n + j.accessors[p.indices].count / 3, 0), low = Math.min(...box.map((a) => a.min[1])), top = Math.max(...box.map((a) => a.max[1]))
  if (tris < 600 || tris > 1500) fail(`${key}: ${tris} triangles, the budget is 600 to 1500`)
  if (j.images?.length) fail(`${key} carries a texture`)
  if (Math.abs(low) > 0.005) fail(`${key} does not stand on the ground (lowest point ${low.toFixed(3)} m)`)
  if (key.endsWith('-stand') && (top < 1.55 || top > 1.95)) fail(`${key} is ${top.toFixed(2)} m tall`)
}

if (failed) {
  console.error(`\n[dist-assets] ${failed} failure(s)`)
  process.exit(1)
}
console.log(`[PASS] dist-assets: ${urls.size} registry model URL(s) exist and are copied into dist/ (${glbs.length} .glb enumerated); ${Object.keys(PEOPLE).length} figures match their portraits`)
