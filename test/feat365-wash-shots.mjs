// FEAT-365 wash pictures (rainy-day script, not a gate): node test/feat365-wash-shots.mjs [--out=<dir>] [--http=<port>] [--cdp=<port>]
// Starts its own Vite on this checkout and shoots the menu at the picked place (row 0, DEC-639) for each wash option (?menuwash=a|b,
// DEC-641): the main page and the settings page (the widest, rule 3 of B) at 1600x900 and 1280x720, UI size 100 %, the mouse never
// moved (parallax at rest). Out: wash-<a|b>-<w>x<h>-<main|settings>.png in wip/feat-365/ of the main checkout. Exit 1 on any failure.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const out = arg('out', '/Users/ledogen/CodeShit/CarGame/wip/feat-365')
const HTTP = +arg('http', 8366), CDP = +arg('cdp', 9366)
mkdirSync(out, { recursive: true })
const until = async (f, ms, every = 250) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(every) } return false }

const vite = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(HTTP), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
process.on('exit', () => { try { vite.kill() } catch {} })
if (!await until(() => fetch(`http://localhost:${HTTP}/`).then(r => r.ok, () => false), 20000, 200)) { console.error('FAIL: vite never served'); process.exit(1) }
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
const shot = async name => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 }); writeFileSync(join(out, name), Buffer.from(s.result.data, 'base64')); console.log(`wrote ${name}`) }

let bad = 0
for (const wash of ['a', 'b']) {
  try {
    await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
    await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?menuplace=0&menuwash=${wash}` })
    await client.cmd('Page.bringToFront')
    if (!await until(() => js('typeof window.__menuWorld === "function" && window.__menuWorld().shown'), 90000)) throw new Error('the menu world never showed')
    const got = await js('document.getElementById("main-menu").dataset.wash')
    if (got !== wash) throw new Error(`data-wash is "${got}", want "${wash}"`)
    await sleep(4000)   // the terrain ring and props finish streaming round the seat
    for (const [w, h] of [[1600, 900], [1280, 720]]) {
      await client.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
      await sleep(800)
      await shot(`wash-${wash}-${w}x${h}-main.png`)
      if (!await until(() => js('(() => { const b = document.getElementById("mm-settings-back"); if (b.offsetParent) return true; document.getElementById("mm-settings").click(); return false })()'), 30000, 300)) throw new Error('settings page never opened')
      await sleep(500)
      await shot(`wash-${wash}-${w}x${h}-settings.png`)
      await js('document.getElementById("mm-settings-back").click()')
      await sleep(300)
    }
  } catch (e) { console.error(`HIT wash ${wash}: ${e.message}`); bad++ }
}
cleanup?.()
console.log(bad ? `FAIL: ${bad} wash(es) failed` : 'PASS: wash pictures written')
process.exit(bad ? 1 : 0)
