// PERF-50 browser check: after story mode's warm-up, does play still compile shader programs?
// A program compiled mid-drive is a hitch (44–53 ms on this Mac, often 100–500 ms through D3D's shader compiler on
// Windows). This boots the real game (its own Vite, this checkout, headless Chrome), starts a story run, waits until
// the program count has settled (boot prewarm + the late lamp sweep done), then tours: every tunnel span within reach
// (outside the portal, then inside), the nearest POIs, then night: the lamps cycled, braking and reversing, and the
// same places again. Every stop records the programs first compiled there, by material name and count.
// PASS = no program after the warm-up. A rainy-day browser script, NOT a gate (DEC-630: lanes never run Chrome).
//   node test/shader-warm-check.mjs [--seed=<n>] [--headed] [--out=<dir>] [--pois=12] [--tunnels=6]
// Output: <out>/shader-warm-<seed>.json (default out: ../CarGame/wip/perf-50/shader-warm, or wip/perf-50/shader-warm).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHROME, launchChrome, connect, sleep } from './lib/cdp.mjs'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const SEED = arg('seed', String(1 + Math.floor(Math.random() * 2 ** 31)))   // no default seed: random unless pinned
const MAIN_WIP = resolve(ROOT, '../CarGame/wip')
const OUT = arg('out', join(existsSync(MAIN_WIP) ? MAIN_WIP : join(ROOT, 'wip'), 'perf-50/shader-warm'))
const N_POI = +arg('pois', 12), N_TUN = +arg('tunnels', 6)
if (!existsSync(CHROME)) { console.log(`SKIP (no Chrome at ${CHROME})`); process.exit(0) }

const freePort = () => new Promise(r => { const s = createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)) }) })
const [HTTP, CDP] = [await freePort(), await freePort()]
const vite = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(HTTP), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
process.on('exit', () => { try { vite.kill() } catch {} })
async function until (fn, ms, every = 200) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await sleep(every) } return null }
if (!await until(() => fetch(`http://localhost:${HTTP}/`).then(r => r.ok, () => false), 20000)) { console.error('FAIL: vite never served'); process.exit(1) }

launchChrome('about:blank', { port: CDP, headed: process.argv.includes('--headed') })
const client = await connect({ port: CDP, cmdTimeoutMs: 120000 })
await client.cmd('Runtime.enable')
const errors = []
client.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text))
const js = async e => { const m = await client.cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (m.result?.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails).slice(0, 400)); return m.result?.result?.value }
const key = (k, down) => client.cmd('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', key: k, code: k === ' ' ? 'Space' : k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: k === ' ' ? 32 : k === 'Enter' ? 13 : k.toUpperCase().charCodeAt(0) })
const tap = async k => { await key(k, true); await sleep(150); await key(k, false) }
const hold = async (k, ms) => { await key(k, true); await sleep(ms); await key(k, false) }

// Programs seen so far, by name|cacheKey (a variant is a new key under the same name).
// Most materials are unnamed, so the label falls back to the key's shader id and its customProgramCacheKey (its last field).
const PROGS = `(() => (window.__renderer().info.programs ?? []).map(p => { const k = p.cacheKey.split(',')
  return [p.name || k[0] + (k.at(-1) ? ':' + k.at(-1).slice(0, 40) : ''), p.cacheKey] }))()`
const seen = new Set()
const fresh = async () => { const n = []; for (const [label, k] of await js(PROGS)) if (!seen.has(k)) { seen.add(k); n.push(label) } return n }
const byName = a => Object.entries(a.reduce((m, k) => (m[k] = (m[k] ?? 0) + 1, m), {})).map(([k, v]) => `${k}×${v}`).join(', ')
const streamed = () => until(() => js('(T => T._pendingWorker.size === 0 && T._pendingQueue.length === 0)(window.__terrain())'), 30000, 500)

await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html` })
if (!await until(() => js('!!document.getElementById("pm-story") && window.__rsReady === true'), 120000)) throw new Error('the menu never came up')
await js('document.getElementById("pm-story").click()')
await js(`document.getElementById("su-seed").value = "${SEED}"; document.getElementById("su-start").click()`)
const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
if (!await until(() => js(live), 180000)) throw new Error('story never went live')
const dlg = () => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"')
const closeDialogues = async () => { for (let i = 0; i < 30 && await dlg(); i++) { await tap('Enter'); await sleep(300) } }
await closeDialogues()
const tut = '(e => !!e && getComputedStyle(e).display !== "none")(document.getElementById("tut-card"))'
for (let i = 0; i < 5 && await js(tut); i++) { await js('document.getElementById("tc-skip").click()'); await sleep(1000) }
await closeDialogues()

// Warm-up done = the count has not moved for 10 s and every program reports ready (the late sweep included).
let last = -1, still = 0
await until(async () => { const n = await js('(R => R.info.programs.every(p => p.isReady()) ? R.info.programs.length : -1)(window.__renderer())'); still = n >= 0 && n === last ? still + 1 : 0; last = n; return still >= 10 }, 180000, 1000)
const warm = await fresh()
console.log(`seed ${SEED}: ${warm.length} programs after the warm-up`)

// The places: tunnel spans (a point 25 m before the portal, then mid-bore) and the nearest POIs, by distance from the truck.
const places = await js(`(() => { const R = window.__roadSys(), c = window.__car(), out = []
  for (const [, e] of R._network) for (const sp of e.tunnelSpans ?? []) {
    const at = s => { let i = 0; while (i < e.polyCum.length - 1 && e.polyCum[i] < s) i++; const p = e.points[i]; return { x: p.x, z: p.z } }
    const a = at(Math.max(0, sp.s0 - 25)), m = at((sp.s0 + sp.s1) / 2)
    out.push({ what: 'tunnel', x: a.x, z: a.z, d: Math.hypot(a.x - c.x, a.z - c.z), inside: m })
  }
  const t = out.sort((p, q) => p.d - q.d).slice(0, ${N_TUN})
  const pois = window.__poi().list().filter(q => !q.hidden && q.roadX != null).map(q => ({ what: 'poi ' + q.modelKey, x: q.roadX, z: q.roadZ, d: Math.hypot(q.roadX - c.x, q.roadZ - c.z) }))
  return t.concat(pois.sort((p, q) => p.d - q.d).slice(0, ${N_POI})) })()`)

const stops = []
const visit = async (label, x, z) => {
  await js(`window.__teleport(${x}, ${z}, 0)`); await streamed(); await sleep(3000)
  const n = await fresh(); stops.push({ label, x: Math.round(x), z: Math.round(z), progs: n })
  console.log(`${n.length ? 'NEW ' : 'ok  '} ${label} (${x.toFixed(0)}, ${z.toFixed(0)})${n.length ? ': ' + byName(n) : ''}`)
}
const tour = async (tag, list) => {
  for (const p of list) {
    await visit(`${tag} ${p.what}`, p.x, p.z)
    if (p.inside) await visit(`${tag} ${p.what} (inside)`, p.inside.x, p.inside.z)
  }
}
await tour('day', places)
// Night: the clock to 22:00, then every lamp the truck has (low, high, off; brake; reverse).
await js(`(D => D.advanceMinutes(Math.round(((22 - D.hour() + 24) % 24) * 60)))(window.__day())`)
await closeDialogues(); await sleep(3000)
for (const [label, act] of [['low beams', () => tap('l')], ['high beams', () => tap('l')], ['brake', () => hold('s', 1500)], ['lamps off', () => tap('l')], ['reverse', () => hold('s', 4000)]]) {
  await act(); await sleep(1500); const n = await fresh(); stops.push({ label: 'night ' + label, progs: n })
  console.log(`${n.length ? 'NEW ' : 'ok  '} night ${label}${n.length ? ': ' + byName(n) : ''}`)
}
await tap('l')   // low beams on for the night tour
await tour('night', places.filter(p => p.what === 'tunnel').slice(0, 2).concat(places.filter(p => p.what !== 'tunnel').slice(0, 4)))

const added = stops.flatMap(s => s.progs)
mkdirSync(OUT, { recursive: true })
const file = join(OUT, `shader-warm-${SEED}.json`)
writeFileSync(file, JSON.stringify({ seed: SEED, warm: warm.length, added: added.length, byName: byName(added), stops, errors }, null, 1))
console.log(`\n${added.length ? 'FAIL' : 'PASS'}: ${added.length} programs compiled after the warm-up${added.length ? ' — ' + byName(added) : ''}`)
if (errors.length) console.log(`${errors.length} page errors (in ${file})`)
console.log(file)
process.exit(added.length ? 1 : 0)
