// FEAT-241 contact sheet (rainy-day script, not a gate): node test/feat241-sheet.mjs [--out=<dir>]
// Starts its own Vite on this checkout, boots free roam (?nomenu=1&seed=6, test seed) and screenshots the chase view of the
// truck once per factory paint (data/factory-paints.js) -> <out>/<id>.png. Default out: wip/feat-241/ of the main checkout.
// Run it through the Chrome queue: tools/chrome-slot.sh node test/feat241-sheet.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'
import { FACTORY_PAINTS } from '../data/factory-paints.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const out = arg('out', '/Users/ledogen/CodeShit/CarGame/wip/feat-241')
const HTTP = +arg('http', 8241), CDP = +arg('cdp', 9241)
mkdirSync(out, { recursive: true })
const until = async (f, ms, every = 250) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(every) } return false }

const vite = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(HTTP), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
process.on('exit', () => { try { vite.kill() } catch {} })
if (!await until(() => fetch(`http://localhost:${HTTP}/`).then(r => r.ok, () => false), 20000, 200)) { console.error('FAIL: vite never served'); process.exit(1) }

const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1280,720' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?nomenu=1&seed=6` })
if (!await until(() => js('window.__rsReady === true'), 180000)) { console.error('FAIL: world never ready'); cleanup(); process.exit(1) }
await client.cmd('Page.bringToFront')
await sleep(3000)
for (const p of FACTORY_PAINTS) {
  await js(`window.__bodyColor(${JSON.stringify(p.hex)})`)
  await sleep(1200)
  const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 })
  writeFileSync(join(out, `${p.id}.png`), Buffer.from(s.result.data, 'base64'))
  console.log(`${p.id} ${p.name} (${p.code}) ${p.hex}`)
}
cleanup(); vite.kill(); process.exit(0)
