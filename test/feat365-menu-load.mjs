// FEAT-365 cold-load timing (rainy-day script, not a gate): node test/feat365-menu-load.mjs [--runs=3] [--http=8366] [--cdp=9366] [--url=<page url>]
// Owner 2026-12-06: "it takes a hot second to load these". Boots the app COLD (a fresh Chrome profile each run, so an empty HTTP cache),
// bare menu URL (the pinned menu world, DEC-637/639; no ?seed=), ?hitch=1 so src/perf.js prints its perfMark lines, and prints the time
// from navigation start to each mark, then the split:
//   module load   nav -> 'init: before TerrainSystem' (fetch + parse + evaluate main.js and everything it imports)
//   engine init   'before physics engine' -> 'physics engine ready' (Box3D WASM fetch, compile, instantiate)
//   systems       'physics engine ready' -> 'systems created' -> 'spawn reseated'
//   first frame   'synchronous bootstrap done' -> 'first animate frame' (the stage's frame; boot splash lifts)
//   menu world    first frame -> window.__menuWorld().shown (pinned-seed build: terrain, roads, props, then the truck show)
// Times are node-side wall clock from Page.navigate (CDP latency, a few ms), marks come from the console. Also printed per run: the
// browser's own FCP, the .wasm resource timing, and every perfMark line seen. Default URL is this checkout's Vite DEV server (unbundled,
// slower than the build); pass --url=http://localhost:<port>/ after `npm run build && npx vite preview` to time the shipped bundle.
import { spawn } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const RUNS = +arg('runs', 3), HTTP = +arg('http', 8366), CDP = +arg('cdp', 9366)
let url = arg('url', null)
const until = async (f, ms, every = 50) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(every) } return false }

let vite = null
if (!url) {
  vite = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(HTTP), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
  process.on('exit', () => { try { vite.kill() } catch {} })
  if (!await until(() => fetch(`http://localhost:${HTTP}/`).then(r => r.ok, () => false), 20000, 200)) { console.error('FAIL: vite never served'); process.exit(1) }
  await fetch(`http://localhost:${HTTP}/index.html`).then(r => r.text())   // vite's own dependency pre-bundle happens once, off the clock
  url = `http://localhost:${HTTP}/index.html`
}
url += (url.includes('?') ? '&' : '?') + 'hitch=1'

const rows = []
for (let run = 1; run <= RUNS; run++) {
  const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
  try {
    const client = await connect({ port: CDP })
    const marks = []; let t0 = 0
    client.on('Runtime.consoleAPICalled', p => {
      const s = p.args.map(a => a.value ?? '').join(' ')
      if (s.startsWith('[perf @')) marks.push({ t: Date.now() - t0, s: s.replace(/^\[perf @\d+ms\] /, '') })
    })
    t0 = Date.now()
    await client.cmd('Page.navigate', { url })
    let shownAt = null
    const ok = await until(async () => {
      const r = await client.evalJS('window.__menuWorld ? window.__menuWorld().shown : false')
      if (r.val) shownAt = Date.now() - t0
      return !!r.val
    }, 120000)
    const extra = (await client.evalJS(`JSON.stringify({
      fcp: performance.getEntriesByType('paint').find(e => e.name === 'first-contentful-paint')?.startTime ?? null,
      wasm: performance.getEntriesByType('resource').filter(e => /\\.wasm/.test(e.name)).map(e => ({ n: e.name.split('/').pop(), start: Math.round(e.startTime), dur: Math.round(e.duration) })),
      nRes: performance.getEntriesByType('resource').length })`)).val
    const at = re => marks.find(m => re.test(m.s))?.t ?? null
    const T = { terrain: at(/before TerrainSystem/), engA: at(/before physics engine/), engB: at(/physics engine ready/), sys: at(/systems created/),
      seat: at(/spawn reseated/), boot: at(/bootstrap done/), frame: at(/first animate frame/), shown: ok ? shownAt : null }
    const d = (a, b) => a == null || b == null ? 'n/a' : `${b - a} ms`
    console.log(`\n=== run ${run}/${RUNS} ${ok ? '' : '(menu world NEVER SHOWN in 120 s)'} ===`)
    console.log(`  module load   nav -> before TerrainSystem : ${d(0, T.terrain)}`)
    console.log(`  engine init   physics engine (WASM)       : ${d(T.engA, T.engB)}`)
    console.log(`  systems       engine ready -> reseated    : ${d(T.engB, T.seat)}`)
    console.log(`  first frame   bootstrap -> first animate  : ${d(T.boot, T.frame)}   (nav -> first frame ${d(0, T.frame)})`)
    console.log(`  menu world    first frame -> shown        : ${d(T.frame, T.shown)}`)
    console.log(`  TOTAL         nav -> menu scene visible   : ${d(0, T.shown)}`)
    console.log(`  browser: ${extra}`)
    for (const m of marks) console.log(`    @${String(m.t).padStart(6)} ms  ${m.s}`)
    rows.push(T.shown)
  } finally { cleanup() }
  await sleep(1500)
}
const ok = rows.filter(x => x != null).sort((a, b) => a - b)
console.log(`\nnav -> menu scene visible, ${RUNS} cold runs: ${rows.map(x => x ?? 'FAIL').join(' / ')} ms; median ${ok.length ? ok[Math.floor(ok.length / 2)] : 'n/a'} ms`)
process.exit(ok.length === RUNS ? 0 : 1)
