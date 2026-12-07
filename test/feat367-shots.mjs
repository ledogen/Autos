// FEAT-367 picture driver (rainy-day script, not a gate): node test/feat367-shots.mjs <base url> --out=<dir> [--cdp=<port>]
// Boots free roam (?seed=6&nomenu=1), fires a mid and a full-severity hit through the module's own entry point
// (import of /src/hit-feedback.js from the page), and screenshots the edge flash at its peak. 1600x900.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'

const args = process.argv.slice(2)
const base = args.find(a => !a.startsWith('--')) ?? 'http://100.111.133.99:3924'
const out = args.find(a => a.startsWith('--out='))?.slice(6) ?? '/Users/ledogen/CodeShit/CarGame/wip/feat-367'
const CDP = +(args.find(a => a.startsWith('--cdp='))?.slice(6) ?? 9394)
mkdirSync(out, { recursive: true })
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
const shot = async name => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 }); writeFileSync(join(out, name), Buffer.from(s.result.data, 'base64')); console.log('wrote', name) }
try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await client.cmd('Page.navigate', { url: `${base}/index.html?seed=6&nomenu=1` })
  await sleep(45000)   // world build + first frames
  for (const [name, sev] of [['calm', 0], ['mid', 0.5], ['full', 1]]) {
    await js(`import('/src/hit-feedback.js').then(m => { m.noteHit(${sev}) })`)
    await sleep(60)    // a few frames in: the flash is near its peak
    await shot(`${name}.png`)
    await sleep(1200)
  }
} finally { cleanup() }
