// FEAT-365 zero-visual-change proof (rainy-day script, not a gate; a BROWSER JOB, DEC-630):
//   node test/feat365-style-diff.mjs <label> [--compare=<other label>] [--out=<dir>] [--http=<port>] [--cdp=<port>]
//   node test/feat365-style-diff.mjs <label> --no-boot --compare=<other label>      (compare two existing dumps, no browser)
// Boots this checkout (own Vite, headless-style Chrome at 1600x900, the pattern of test/feat365-shots.mjs) and, for four scenes (menu, free
// roam driving, free roam pause, a story run live), dumps getComputedStyle (EVERY property) of every element under body that has an id to
// <out>/<label>.json (default out: wip/feat-365/style-diff/ of the main checkout). Transitions and animations are switched off first so a
// value is its end state, not a frame of a fade. With --compare it prints each differing scene / #id / property (before -> after) and exits 1
// on any. Run at the "before" commit with one label, at the "after" commit with another, compare on the second. Time-driven values (the
// clock text's width, a scroller tape) can differ by themselves: re-run the same commit twice and compare to see that noise floor.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'
import { MENU_PLACES } from '../data/menu-places.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const label = args.find(a => !a.startsWith('--'))
const cmp = arg('compare', null)
const out = arg('out', '/Users/ledogen/CodeShit/CarGame/wip/feat-365/style-diff')
const HTTP = +arg('http', 8367), CDP = +arg('cdp', 9367)
if (!label) { console.error('usage: node test/feat365-style-diff.mjs <label> [--compare=<other label>] [--no-boot]'); process.exit(2) }
mkdirSync(out, { recursive: true })
const step = s => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const until = async (f, ms, every = 250) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(every) } return false }

const DUMP = `(() => {
  const st = document.createElement('style'); st.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }'; document.head.appendChild(st)
  const res = {}
  for (const el of document.body.querySelectorAll('[id]')) {
    let k = '#' + el.id; for (let n = 2; k in res; n++) k = '#' + el.id + '~' + n
    const cs = getComputedStyle(el), o = {}
    for (let i = 0; i < cs.length; i++) o[cs[i]] = cs.getPropertyValue(cs[i])
    res[k] = o
  }
  st.remove()
  return res
})()`

if (!args.includes('--no-boot')) {
  step(`vite on :${HTTP}`)
  const vite = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(HTTP), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
  process.on('exit', () => { try { vite.kill() } catch {} })
  if (!await until(() => fetch(`http://localhost:${HTTP}/`).then(r => r.ok, () => false), 20000, 200)) { console.error('FAIL: vite never served'); process.exit(1) }
  const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
  const client = await connect({ port: CDP })
  const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
  const key = async (k, vk, type) => { for (const t of type ? [type] : ['keyDown', 'keyUp']) await client.cmd('Input.dispatchKeyEvent', { type: t, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: vk }) }
  const goto = async url => { await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?${url}` }); await client.cmd('Page.bringToFront'); await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false }) }

  const scenes = {}
  let failed = 0
  const scene = async (name, f) => {
    step(name)
    try { await f(); scenes[name] = await js(DUMP); step(`  ${name}: ${Object.keys(scenes[name]).length} elements`) }
    catch (e) { failed++; console.error(`FAIL ${name}: ${e.message}`) }
  }

  await scene('menu', async () => {
    await goto('menuplace=0')   // no ?seed=: the menu world (DEC-483)
    if (!await until(() => js('typeof window.__menuWorld === "function" && window.__menuWorld().shown'), 90000)) throw new Error('the menu world never showed')
    await sleep(4000)
  })
  await scene('freeroam-driving', async () => {
    await goto('seed=roamer&nomenu=1')
    if (!await until(() => js('window.__rsReady === true'), 180000)) throw new Error('free roam never ready')
    const P0 = MENU_PLACES[0]
    const road = await js(`(() => { const n = window.__roadSys().queryNearest(${P0.x}, ${P0.z}, 40); if (!n) return null
      const h = Math.atan2(-n.tangent.x, -n.tangent.z); window.__seated = false; window.__teleport(n.point.x, n.point.z, h, 0.3).then(() => { window.__seated = true })
      return { x: n.point.x, z: n.point.z } })()`)
    if (!road) throw new Error('no road within 40 m of menu place 0')
    if (!await until(() => js('window.__seated === true'), 60000)) throw new Error('the road seat never landed')
    await sleep(3000)
    await key('w', 87, 'keyDown'); await sleep(3000); await key('w', 87, 'keyUp')
  })
  await scene('freeroam-pause', async () => {
    if (!await until(async () => { if (await js('document.getElementById("pause-menu").style.display === "flex"')) return true; await key('Escape', 27); return false }, 20000, 600)) throw new Error('pause card never opened')
    await sleep(500)
  })
  await scene('story-run', async () => {
    await js('window.__settings.playedBefore = false')   // the smoke's trick: no first-use card holds the sim
    await js('document.getElementById("pm-story").click()')
    await sleep(500)
    await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')   // seed 6: the test seed, for repeatability
    if (!await until(() => js('document.body.classList.contains("story-run") && !document.body.classList.contains("stage-on") && getComputedStyle(document.getElementById("run-hud")).display !== "none"'), 180000)) throw new Error('the story run never went live')
    await sleep(3000)
  })

  writeFileSync(join(out, `${label}.json`), JSON.stringify(scenes))
  step(`wrote ${join(out, label + '.json')} (${Object.keys(scenes).length} of 4 scenes)`)
  cleanup()
  if (failed) { console.error(`${failed} scene(s) failed: the dump is partial`); if (!cmp) process.exit(1) }
}

if (cmp) {
  const f = l => join(out, `${l}.json`)
  if (!existsSync(f(label)) || !existsSync(f(cmp))) { console.error(`missing dump: ${f(label)} or ${f(cmp)}`); process.exit(1) }
  const A = JSON.parse(readFileSync(f(cmp), 'utf8')), B = JSON.parse(readFileSync(f(label), 'utf8'))   // A = before (the --compare label), B = after (this run)
  let diffs = 0
  for (const sc of new Set([...Object.keys(A), ...Object.keys(B)])) {
    if (!A[sc] || !B[sc]) { console.log(`SCENE ${sc}: only in ${A[sc] ? cmp : label}`); diffs++; continue }
    for (const id of new Set([...Object.keys(A[sc]), ...Object.keys(B[sc])])) {
      const a = A[sc][id], b = B[sc][id]
      if (!a || !b) { console.log(`${sc} ${id}: only in ${a ? cmp : label}`); diffs++; continue }
      for (const p of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[p] !== b[p]) { console.log(`${sc} ${id} ${p}: ${a[p]} -> ${b[p]}`); diffs++ }
    }
  }
  console.log(diffs ? `STYLE DIFF: ${diffs} differing pair(s) (${cmp} -> ${label})` : `STYLE DIFF: none (${cmp} == ${label})`)
  process.exit(diffs ? 1 : 0)
}
process.exit(0)
