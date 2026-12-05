// FEAT-365 picture driver (rainy-day script, not a gate): node test/feat365-shots.mjs [--out=<dir>] [--http=<port>] [--cdp=<port>] [--skip-places]
// Each step runs on its own: a failure is a HIT with its evidence, the next step still runs, and the exit is 1 at the end.
// Starts its own Vite on this checkout. For each candidate menu place (data/menu-places.js, ?menuplace=<row>; NO ?seed=, which would
// keep the link's world instead of the menu world, DEC-483) at 1600x900 it waits up to 90 s for the menu WORLD to show (the dev handle
// window.__menuWorld().shown, DEC-637: the real world at the pinned seed, truck at the place, fixed camera; on a timeout it prints the
// handle's state, body classes and the last 40 console lines) and takes the main page, the new-game page (mode scenarios) and the
// settings page; row 0 also at 1280x720 with UI size 140 %. Then free roam (?seed=roamer&nomenu=1, seated on the open road by place 0,
// midday): a driving picture with the HUD (W held ~3 s; asserts no story-only HUD piece shows: run HUD, camp / tow rows, energy), the
// B menu held, the pause card (Esc), the testing lab (pause → testing lab), back to the main menu from pause (the menu world must show
// again within 90 s, state printed on a timeout) and a new free-roam game straight after (must reach driving, the menu show gone:
// no show state, no pinned debris).
// Every visit reads the COMPUTED styles of every VISIBLE element (and its ::before/::after) in the page, minus developer chrome (#hud,
// #dmg-hud, lil-gui, stats.js), and fails loudly on any colour of the retired dark "System/Autos" set (DEC-637: everything is paper).
// Default out: wip/feat-365/ of the main checkout; this run's old pictures there are deleted first.
import { mkdirSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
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
const SKIP_PLACES = args.includes('--skip-places')   // a rerun keeps the ten place pictures and starts at free roam
mkdirSync(out, { recursive: true })
// This run's pictures only: a stale one from an earlier run must never pass for a new one.
for (const f of readdirSync(out)) if ((SKIP_PLACES ? /^(freeroam|pause|lab|backmenu|newgame)-.*\.png$/ : /^(place\d+|freeroam|pause|lab|backmenu|newgame)-.*\.png$/).test(f)) rmSync(join(out, f))

const step = s => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const until = async (f, ms, every = 250) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(every) } return false }

step(`vite on :${HTTP}`)
const vite = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(HTTP), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
process.on('exit', () => { try { vite.kill() } catch {} })
if (!await until(() => fetch(`http://localhost:${HTTP}/`).then(r => r.ok, () => false), 20000, 200)) { console.error('FAIL: vite never served'); process.exit(1) }

const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
// The last 40 console lines and uncaught exceptions, printed when a wait times out.
const recent = []
const keep = s => { recent.push(s.slice(0, 300)); if (recent.length > 40) recent.shift() }
client.on('Runtime.consoleAPICalled', p => keep(`${p.type}: ${p.args.map(a => a.value ?? a.description ?? a.type).join(' ')}`))
client.on('Runtime.exceptionThrown', p => keep(`EXCEPTION: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`))
const evidence = async tag => {
  console.error(`    ${tag}: evidence`)
  const st = await client.evalJS(`JSON.stringify({ body: document.body.className, rsReady: window.__rsReady ?? null,
    menuWorld: typeof window.__menuWorld === 'function' ? (() => { try { return window.__menuWorld() } catch (e) { return 'threw: ' + e.message } })() : 'no __menuWorld handle',
    stageActive: window.__stage ? window.__stage.isActive() : null })`)
  console.error(`      state ${st.err ?? st.val}`)
  for (const l of recent) console.error(`      | ${l}`)
}
const shot = async name => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 }); writeFileSync(join(out, name), Buffer.from(s.result.data, 'base64')); step(`  wrote ${name}`) }
const key = async (k, vk, type) => { for (const t of type ? [type] : ['keyDown', 'keyUp']) await client.cmd('Input.dispatchKeyEvent', { type: t, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: vk }) }
const size = async (w, h, zoom) => {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await js(`document.documentElement.style.setProperty('--ui-zoom', '${zoom}'); ${zoom >= 1.3 ? 'document.documentElement.dataset.uiScale = "big"' : 'delete document.documentElement.dataset.uiScale'}`)
}

// The retired dark set, as computed values: the old :root tokens (surfaces rgba(0,0,0,.6/.7/.86), lines #3a4450 #4a5a6a #55606b
// #8fa2b4, text #e6ecf2 #cfd6dd #8a939c #6a7a88, System green #00ff88 and its hover #b6ffd9, story blue #7fc2ff, key #ffcf3c, money
// #8ce99a, accept #5ad06a/#b6f0be, bad #ff5a4e/#ff8a7a) and the old menu grounds #05070a / rgba(4,7,10,a).
const SCAN = `(() => {
  const RGB = ['0, 255, 136', '182, 255, 217', '5, 7, 10', '4, 7, 10', '58, 68, 80', '74, 90, 106', '85, 96, 107', '143, 162, 180',
    '230, 236, 242', '207, 214, 221', '138, 147, 156', '106, 122, 136', '127, 194, 255', '255, 207, 60', '140, 233, 154',
    '90, 208, 106', '182, 240, 190', '255, 90, 78', '255, 138, 122']
  const BAD = [...RGB.map(c => new RegExp('rgba?\\\\(' + c + '\\\\b')), /rgba\\(0, 0, 0, 0\\.(6|7|86)\\)/]
  const PROPS = ['color', 'backgroundColor', 'backgroundImage', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor',
    'outlineColor', 'textShadow', 'fill', 'stroke']
  const DEV = '#hud, #dmg-hud, .lil-gui, div[style*="z-index: 10000"]'
  const hits = []
  let n = 0
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest(DEV) || el.tagName === 'CANVAS' || el.tagName === 'SCRIPT') continue
    if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue   // not drawn
    for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(el, pseudo)
      if (pseudo && cs.content === 'none') continue
      n++
      for (const p of PROPS) {
        const v = cs[p]
        if (v && BAD.some(re => re.test(v))) hits.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
          (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).join('.') : '') + (pseudo || '') + ' ' + p + ' = ' + v.slice(0, 90))
      }
    }
  }
  const st = window.__stage
  return { hits, n, roamer: document.body.classList.contains('roamer'), stage: st ? st.scene.background?.getHexString() : null }
})()`

let bad = 0
const scan = async tag => {
  const r = await js(SCAN)
  console.log(`  ${tag}: scanned ${r.n} visible boxes; body.roamer ${r.roamer}; stage background ${r.stage}; dark-set hits ${r.hits.length}`)
  for (const h of r.hits) console.error(`    HIT ${h}`)
  if (r.hits.length || !r.roamer || r.stage === '0a0d11') bad++
  return r
}

// One step: a throw inside is a HIT (with the evidence), counted, and the run goes on to the next step.
const stage = async (tag, f) => {
  try { await f() } catch (e) { console.error(`    HIT ${tag}: ${e.message}`); await evidence(tag).catch(() => {}); bad++ }
}

for (let row = 0; row < (SKIP_PLACES ? 0 : MENU_PLACES.length); row++) await stage(`place${row}`, async () => {
  const p = MENU_PLACES[row], tag = `place${row}`
  step(`${tag}: seed "${p.seed}" (${p.x}, ${p.z}) heading ${p.heading} hour ${p.hour}: ${p.note}`)
  await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?menuplace=${row}` })
  await client.cmd('Page.bringToFront')
  await size(1600, 900, 1)
  recent.length = 0
  step('  wait for the menu world (__menuWorld().shown, 90 s)')
  if (!await until(() => js('typeof window.__menuWorld === "function" && window.__menuWorld().shown'), 90000)) throw new Error('the menu world never showed')
  await sleep(4000)   // the terrain ring and props finish streaming round the seat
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
})

// Free roam on the menu seed, put on the open road beside place 0 at midday (free roam's sky stands at 12:00): the paper HUD
// reads only in daylight, out of a tunnel (the old ?seed=6 spawn sat in a bore).
await stage('free roam driving', async () => {
step('free roam (?seed=roamer&nomenu=1): on the open road by place 0, driving with the HUD, the B menu, the pause card, the lab')
await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?seed=roamer&nomenu=1` })
await client.cmd('Page.bringToFront')
recent.length = 0
if (!await until(() => js('window.__rsReady === true'), 180000)) throw new Error('free roam never ready')
await size(1600, 900, 1)
const P0 = MENU_PLACES[0]
// The smoke's seat (test/cdp-smoke.mjs): window.__teleport returns the seat's promise; __seated flips when it lands.
const road = await js(`(() => { const n = window.__roadSys().queryNearest(${P0.x}, ${P0.z}, 40); if (!n) return null
  const h = Math.atan2(-n.tangent.x, -n.tangent.z); window.__seated = false; window.__teleport(n.point.x, n.point.z, h, 0.3).then(() => { window.__seated = true })
  return { x: n.point.x, z: n.point.z, h } })()`)
if (!road) throw new Error(`no road within 40 m of place 0 (${P0.x}, ${P0.z})`)
if (!await until(() => js('window.__seated === true'), 60000)) throw new Error('the road seat never landed')
const ck = (v) => Math.floor(v / 64)
if (!await until(() => js(`window.__world().hasGround(${ck(road.x)}, ${ck(road.z)}) && window.__world().hasProps(${ck(road.x)}, ${ck(road.z)})`), 60000)) console.error('    note: the ground or props round the road seat never reported streamed')
await sleep(3000)
const bore = await js(`(() => { const c = window.__car(); return window.__roadSys().boreShadeAt(c.x, c.y, c.z) })()`)
console.log(`  free roam: seated on the road at (${road.x.toFixed(0)}, ${road.z.toFixed(0)}); bore shade ${bore} (1 = open air)`)
if (bore < 0.99) { console.error('    HIT free roam seat is in a bore: the HUD picture would be dark'); bad++ }
await key('w', 87, 'keyDown')
await sleep(3000)
await shot('freeroam-1600x900-driving.png')
await key('w', 87, 'keyUp')
await scan('free roam driving')
// Paper is a look, not story mode (DEC-637): the run HUD (deeds, wallet, clock), the camp / tow rows and energy are a story run's.
const storyOnly = await js(`['run-hud', 'camp-row', 'recovery-row', 'energy-meter'].filter(id => { const el = document.getElementById(id); return el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' })`)
console.log(`  free roam: story-only HUD pieces visible: ${storyOnly.length ? storyOnly.join(', ') : 'none'}`)
if (storyOnly.length) { console.error(`    HIT free roam shows story HUD: ${storyOnly.join(', ')}`); bad++ }
})

await stage('B menu', async () => {
// Outside a story run only the PAD's B opens the list (the keyboard's B and the mouse's hover are the story job block's, main.js
// _roamerHome, as before DEC-637). The picture is the LOOK of the open list: the class hud-menu.js's open() sets (body.hud-menu-on);
// the walk itself is test/pad-e2e.mjs's.
step('free roam: the B menu list (body.hud-menu-on, the pad\'s open look)')
await sleep(1500)
await js('document.body.classList.add("hud-menu-on")')
await sleep(500)
await shot('freeroam-1600x900-bmenu.png')
await scan('free roam B menu')
await js('document.body.classList.remove("hud-menu-on")')
await sleep(300)
})

const openPause = async () => {
  if (!await until(async () => { if (await js('document.getElementById("pause-menu").style.display === "flex"')) return true; await key('Escape', 27); return false }, 20000, 600)) throw new Error('pause card never opened')
  await sleep(500)
}
await stage('pause', async () => {
await openPause()
await shot('pause-1600x900.png')
await scan('pause')
})

await stage('lab', async () => {
step('testing lab (pause → testing lab)')
await openPause()
await js('document.getElementById("pm-lab").click()')
if (!await until(() => js('window.__menuWorld().mode === "lab" && document.getElementById("pause-menu").style.display !== "flex"'), 30000)) throw new Error('the lab never opened')
await sleep(2500)
await shot('lab-1600x900.png')
await scan('lab')
})

// Back to the main menu from pause: the menu world must come back (a rebuild of the menu seed), then a new game straight away.
// From a page that booted into the menu (a ?seed= / ?nomenu link keeps its own world, DEC-483): menu → free roam → pause → menu.
const startFreeRoam = async () => {
  if (!await until(() => js('(() => { const b = document.getElementById("su-back"); if (b.offsetParent) return true; document.getElementById("mm-new").click(); return false })()'), 30000, 300)) throw new Error('new game page never opened')
  for (let i = 0; i < 6 && !await js('document.getElementById("mm-setup-panel").dataset.mode === "freeroam"'); i++) {
    await js('document.querySelector("#mm-setup-panel [data-key=gameMode]").click()'); await sleep(300)
  }
  await js('document.getElementById("su-start").click()')
}
const driving = 'window.__menuWorld().mode === "freeroam" && !window.__menuWorld().menuOpen && !document.body.classList.contains("stage-on") && window.__rsReady === true'
await stage('back to menu', async () => {
step('boot into the menu, start free roam, then back to the main menu from pause (the menu world within 90 s)')
await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?menuplace=0` })
await client.cmd('Page.bringToFront')
await size(1600, 900, 1)
recent.length = 0
if (!await until(() => js('typeof window.__menuWorld === "function" && window.__menuWorld().shown'), 90000)) throw new Error('the menu world never showed at boot')
await startFreeRoam()
if (!await until(() => js(driving), 180000)) throw new Error('the first free roam never reached driving')
await sleep(1500)
await openPause()
recent.length = 0
await js('document.getElementById("pm-menu").click()')
if (!await until(() => js('window.__menuWorld().shown'), 90000)) throw new Error('the menu world never showed again')
await sleep(4000)
await shot('backmenu-1600x900-main.png')
await scan('back to menu')
const sh = await js('window.__menuWorld().show')
console.log(`  back to menu: show ${JSON.stringify(sh)}`)
})

await stage('new game after return', async () => {
step('new game straight after (free roam, random seed): must reach driving')
recent.length = 0
await startFreeRoam()
if (!await until(() => js(driving), 180000)) throw new Error('the new game never reached driving')
{
  await sleep(1500)
  // The show stops and leaves nothing: no show state, no pinned debris (the bed rocks are pinned), the truck's engine running.
  const left = await js('({ show: window.__menuWorld().show, pinned: window.__debris._live.filter(r => r.pinned).length, seed: window.__menuWorld().seed })')
  console.log(`  new game: seed ${left.seed}; show ${JSON.stringify(left.show)}; pinned debris ${left.pinned}`)
  if (left.show || left.pinned) { console.error('    HIT the menu show left something behind'); bad++ }
  await key('w', 87, 'keyDown'); await sleep(2000)
  await shot('newgame-1600x900-driving.png')
  await key('w', 87, 'keyUp')
  await scan('new game driving')
}
})

cleanup?.()
try { vite.kill() } catch {}
if (bad) { console.error(`FEAT-365 FAIL: ${bad} HIT(s): a step that failed, a retired dark colour, no menu world, story HUD in free roam, or no body.roamer (see HIT lines)`); process.exit(1) }
console.log(`FEAT-365 PASS: paper everywhere outside developer chrome, every step ran${SKIP_PLACES ? ' (places skipped)' : ''}; pictures in ${out}`)
process.exit(0)
