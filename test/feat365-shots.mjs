// FEAT-365 picture driver (rainy-day script, not a gate): node test/feat365-shots.mjs [--out=<dir>] [--http=<port>] [--cdp=<port>]
// Starts its own Vite on this checkout. For each candidate menu place (data/menu-places.js, ?menuplace=<row>) at 1600x900 it takes the main
// page, the new-game page (mode scenarios) and the settings page; then the main page once at 1280x720 with UI size 140 %, and the pause card
// once (free roam via ?nomenu=1, Esc). Every visit reads the COMPUTED styles of every element (and its ::before/::after) under the menu
// containers and fails loudly if any still carries a System green or the old dark backgrounds; it also fails if the 3D stage still has the
// old void colour. Default out: wip/feat-365/ of the main checkout.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'
import { MENU_PLACES } from '../data/menu-places.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const out = arg('out', '/Users/ledogen/CodeShit/CarGame/wip/feat-365')
const HTTP = +arg('http', 8365), CDP = +arg('cdp', 9365)
mkdirSync(out, { recursive: true })

const step = s => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const until = async (f, ms, every = 250) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(every) } return false }

step(`vite on :${HTTP}`)
const vite = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(HTTP), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
process.on('exit', () => { try { vite.kill() } catch {} })
if (!await until(() => fetch(`http://localhost:${HTTP}/`).then(r => r.ok, () => false), 20000, 200)) { console.error('FAIL: vite never served'); process.exit(1) }

const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
const shot = async name => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 }); writeFileSync(join(out, name), Buffer.from(s.result.data, 'base64')); step(`  wrote ${name}`) }
const key = async (k, vk) => { for (const type of ['keyDown', 'keyUp']) await client.cmd('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: vk }) }
const size = async (w, h, zoom) => {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await js(`document.documentElement.style.setProperty('--ui-zoom', '${zoom}'); ${zoom >= 1.3 ? 'document.documentElement.dataset.uiScale = "big"' : 'delete document.documentElement.dataset.uiScale'}`)
}

// The old look, as computed values: System green #00ff88 and its hover tint #b6ffd9; the dark grounds #05070a (splash), rgba(4,7,10,a)
// (menu scrim, load caption) and the dark token surfaces rgba(0,0,0,.6/.7/.86).
const SCAN = `(() => {
  const BAD = [/rgba?\\(0, 255, 136\\b/, /rgba?\\(182, 255, 217\\b/, /rgba?\\(5, 7, 10\\b/, /rgba?\\(4, 7, 10\\b/, /rgba\\(0, 0, 0, 0\\.(6|7|86)\\)/]
  const PROPS = ['color', 'backgroundColor', 'backgroundImage', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor',
    'outlineColor', 'textShadow', 'fill', 'stroke']
  const hits = [], counts = {}
  for (const id of ['boot-loading', 'main-menu', 'story-seed-modal', 'load-caption', 'pause-menu']) {
    const root = document.getElementById(id); if (!root) continue
    counts[id] = 0
    for (const el of [root, ...root.querySelectorAll('*')]) for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(el, pseudo)
      if (pseudo && cs.content === 'none') continue
      counts[id]++
      for (const p of PROPS) {
        const v = cs[p]
        if (v && BAD.some(re => re.test(v))) hits.push(id + ' ' + el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
          (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).join('.') : '') + (pseudo || '') + ' ' + p + ' = ' + v.slice(0, 90))
      }
    }
  }
  const st = window.__stage
  const stage = st ? { place: st._place, background: st.scene.background ? st.scene.background.getHexString() : null, fog: st.scene.fog ? st.scene.fog.color.getHexString() : null } : null
  return { hits, counts, stage }
})()`

let bad = 0
const scan = async tag => {
  const r = await js(SCAN)
  console.log(`  ${tag}: scanned ${Object.entries(r.counts).map(([k, n]) => `${k} ${n}`).join(', ')}; old-look hits ${r.hits.length}` +
    (r.stage ? `; stage background ${r.stage.background}, fog ${r.stage.fog}` : ''))
  for (const h of r.hits) console.error(`    HIT ${h}`)
  if (r.stage && (r.stage.background === '0a0d11' || r.stage.fog === '0a0d11')) { console.error(`    HIT stage still the black void`); bad++ }
  if (r.hits.length) bad++
  return r
}
const openMenu = async url => {
  await client.cmd('Page.navigate', { url })
  if (!await until(() => js('(() => { const b = document.getElementById("mm-new"); return !!b && !!b.offsetParent })()'), 120000)) throw new Error('main menu never showed')
  await client.cmd('Page.bringToFront')
  // The menu's handlers are wired while main.js is still evaluating (BUG-231): wait for the world, then retry clicks until the page shows.
  step('  wait for the world (__rsReady)')
  if (!await until(() => js('window.__rsReady === true'), 180000)) throw new Error('world never ready')
}

for (let row = 0; row < MENU_PLACES.length; row++) {
  const p = MENU_PLACES[row], tag = `place${row}`
  step(`${tag}: seed "${p.seed}" (${p.x}, ${p.z}) heading ${p.heading} hour ${p.hour}: ${p.note}`)
  await openMenu(`http://localhost:${HTTP}/index.html?seed=6&menuplace=${row}`)
  await size(1600, 900, 1)
  await sleep(1500)   // the rocks are in by ~6 s after the stage starts; this is long past that, the wait covers the resize
  step(`${tag}: main page`)
  await shot(`${tag}-1600x900-main.png`)
  await scan(`${tag} main`)

  step(`${tag}: new game page, mode scenarios`)
  if (!await until(() => js('(() => { const b = document.getElementById("su-back"); if (b.offsetParent) return true; document.getElementById("mm-new").click(); return false })()'), 60000, 300)) throw new Error(`${tag}: new game page never opened`)
  for (let i = 0; i < 6 && !await js('document.getElementById("mm-setup-panel").dataset.mode === "scenarios"'); i++) {
    await js('document.querySelector("#mm-setup-panel [data-key=gameMode]").click()'); await sleep(300)
  }
  if (!await until(() => js('document.querySelectorAll("#mm-scenario-list button").length > 0'), 10000)) throw new Error(`${tag}: scenario list never showed`)
  await js('document.getElementById("main-menu").scrollTop = 0')
  await sleep(500)
  await shot(`${tag}-1600x900-newgame.png`)
  await scan(`${tag} new game`)
  await js('document.getElementById("su-back").click()')
  await sleep(300)

  step(`${tag}: settings page`)
  if (!await until(() => js('(() => { const b = document.getElementById("mm-settings-back"); if (b.offsetParent) return true; document.getElementById("mm-settings").click(); return false })()'), 30000, 300)) throw new Error(`${tag}: settings page never opened`)
  await sleep(500)
  await shot(`${tag}-1600x900-settings.png`)
  await scan(`${tag} settings`)
  await js('document.getElementById("mm-settings-back").click()')
  await sleep(300)

  if (row === 0) {
    step(`${tag}: main page at 1280x720, UI size 140 %`)
    await size(1280, 720, 1.4)
    await sleep(800)
    await shot(`${tag}-1280x720-140pct-main.png`)
    await scan(`${tag} main 140 %`)
  }
}

step('pause card: free roam (?nomenu=1), Esc')
await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?seed=6&nomenu=1` })
await client.cmd('Page.bringToFront')
if (!await until(() => js('window.__rsReady === true'), 180000)) throw new Error('free roam never ready')
await size(1600, 900, 1)
await sleep(1000)
if (!await until(async () => { if (await js('document.getElementById("pause-menu").style.display === "flex"')) return true; await key('Escape', 27); return false }, 20000, 600)) throw new Error('pause card never opened')
await sleep(500)
await shot('pause-1600x900.png')
await scan('pause')

cleanup?.()
try { vite.kill() } catch {}
if (bad) { console.error(`FEAT-365 FAIL: ${bad} visit(s) still show the old look (see HIT lines)`); process.exit(1) }
console.log(`FEAT-365 PASS: no System green, no old dark ground, stage not the void; pictures in ${out}`)
process.exit(0)
