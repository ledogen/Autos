// FEAT-365 zero-visual-change proof (rainy-day script, not a gate; a BROWSER JOB, DEC-630):
//   node test/feat365-style-diff.mjs <label> [--compare=<other label>] [--out=<dir>] [--http=<port>] [--cdp=<port>]
//   node test/feat365-style-diff.mjs <label> --no-boot --compare=<other label>      (compare two existing dumps, no browser)
// Six scenes (menu, free roam driving, free roam pause, a story run live, and an offer card open at UI size Small and at Big, both at
// 1280x720; the dump of an OLD commit needs this script run from the new checkout with --no-boot off against that tree), EACH in its own fresh Chrome (a dead socket in one never
// reaches the next; the boot steps are test/feat365-shots.mjs's). Per scene, in the page: getComputedStyle of every element under body
// that has an id, with animations and transitions off, reduced to the properties that differ from a bare element of the same tag (an
// iframe's default); the result is read back in chunks of 25 elements (one huge string killed the CDP socket). Written to
// <out>/<label>.json (default out: wip/feat-365/style-diff/ of the main checkout).
// A scene that fails or comes back with < MIN_EL elements is a FAILURE: exit 1, never a dump that reads as "none". --compare refuses
// (exit 2) when either side lacks a scene, else prints each scene / #id / property (before -> after) and exits 1 on any difference.
// Time-driven values (a clock text's width, a scroller tape) can differ by themselves: dump the same commit twice and compare for the noise floor.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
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
// The last four open a card with the sequences test/cdp-smoke.mjs uses (its helpers are copied below as s*): offer = the "uiscale" step, inventory =
// the "inventory" step (Tab, unparked), camp = the "camp" step (brake at mom's house), damage-pick = the "tires" step (the spare's tire picker).
const SCENES = ['menu', 'freeroam-driving', 'freeroam-pause', 'story-run', 'offer-small', 'offer-big', 'inventory', 'camp-card', 'damage-pick']
const MIN_EL = 50   // the page has hundreds of ids; fewer means the dump read a dead or blank page
if (!label) { console.error('usage: node test/feat365-style-diff.mjs <label> [--compare=<other label>] [--no-boot]'); process.exit(2) }
mkdirSync(out, { recursive: true })
const step = s => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const until = async (f, ms, every = 250) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(every) } return false }

// Runs in the page: leaves the reduced dump in window.__sd (an array of [key, {prop: value}]) and returns its length.
const DUMP = `(() => {
  const st = document.createElement('style'); st.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }'; document.head.appendChild(st)
  const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;left:-9999px;top:0;width:800px;height:600px;border:0'; document.body.appendChild(fr)
  const refs = {}
  const ref = tag => refs[tag] ??= (() => { const e = fr.contentDocument.createElement(tag); fr.contentDocument.body.appendChild(e); const cs = fr.contentWindow.getComputedStyle(e), o = {}
    for (let i = 0; i < cs.length; i++) o[cs[i]] = cs.getPropertyValue(cs[i]); return o })()
  const seen = {}, res = []
  for (const el of document.body.querySelectorAll('[id]')) {
    if (el === fr) continue
    let k = '#' + el.id; if (seen[k]) k += '~' + (++seen[k]); else seen[k] = 1
    const r = ref(el.tagName.toLowerCase()), cs = getComputedStyle(el), o = {}
    for (let i = 0; i < cs.length; i++) { const v = cs.getPropertyValue(cs[i]); if (v !== r[cs[i]]) o[cs[i]] = v }
    res.push([k, o])
  }
  // Elements WITHOUT an id inside an open card / panel, keyed by their DOM path from the card's id ("#mission-panel>div:nth-child(2)>span:nth-child(1)").
  const ROOTS = ['mission-panel', 'paper-panel', 'camp-panel', 'inv-screen', 'dmg-screen', 'svc-screen', 'pause-menu', 'map-window', 'hud-dock',
    'job-block', 'main-menu', 'towel-card', 'tut-card', 'pump-display', 'recovery-card', 'dialogue-panel', 'run-end', 'scenario-panel', 'lab-panel', 'story-seed-modal']
  for (const rid of ROOTS) {
    const root = document.getElementById(rid)
    if (!root || !root.checkVisibility()) continue
    for (const el of root.querySelectorAll('*')) {
      if (el.id || !el.checkVisibility()) continue
      const parts = []
      for (let n = el; n && n !== root; n = n.parentElement) parts.unshift(n.tagName.toLowerCase() + ':nth-child(' + (Array.prototype.indexOf.call(n.parentElement.children, n) + 1) + ')')
      const r = ref(el.tagName.toLowerCase()), cs = getComputedStyle(el), o = {}
      for (let i = 0; i < cs.length; i++) { const v = cs.getPropertyValue(cs[i]); if (v !== r[cs[i]]) o[cs[i]] = v }
      res.push(['#' + rid + '>' + parts.join('>'), o])
    }
  }
  fr.remove(); st.remove()
  window.__sd = res
  return res.length
})()`

// Copied verbatim from test/cdp-smoke.mjs (PAD_SEAT) — where a player parks at a giver.
const PAD_SEAT = `((q) => { const P = window.__poi(), y = (q.y ?? 0) + 0.8
  if (q.park) { const s = window.__towSeat(q); return { x: s.x, z: s.z, h: s.heading } }
  const dx = q.roadX - q.x, dz = q.roadZ - q.z, L = Math.hypot(dx, dz) || 1
  for (let t = 0; t <= Math.min(9, L); t += 0.5) {
    const x = q.x + dx / L * t, z = q.z + dz / L * t
    if (!P.queryContact(x, y, z, 3)) return { x, z }
  }
  return { x: q.x, z: q.z } })`

async function runScene (name, i) {
  const { cleanup } = launchChrome('about:blank', { port: CDP + i, windowSize: '1600,900' })
  let client = null
  const recent = []
  try {
    client = await connect({ port: CDP + i })
    client.on('Runtime.consoleAPICalled', p => { recent.push(`${p.type}: ${p.args.map(a => a.value ?? a.description ?? a.type).join(' ')}`.slice(0, 300)); if (recent.length > 20) recent.shift() })
    const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
    // ── the smoke's helpers, copied (key/tap/frames/untilSim/simFor/seat/park) ──
    const skey = async (k, down, { shift = false } = {}) => {
      const code = k.length === 1 && /[a-z]/i.test(k) ? `Key${k.toUpperCase()}` : ({ ' ': 'Space', '`': 'Backquote' })[k] ?? k
      await client.cmd('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', key: shift && k.length === 1 ? k.toUpperCase() : k, code, modifiers: shift ? 8 : 0 })
    }
    const sframes = async (n, ms) => {
      await js(`window.__frOk = false; { let k = 0; const t0 = performance.now()
        const f = () => (++k >= ${n} && performance.now() - t0 >= ${ms}) ? (window.__frOk = true) : requestAnimationFrame(f)
        requestAnimationFrame(f) }`)
      await until(() => js('window.__frOk'), 5000, 30)
    }
    const stap = async k => { await skey(k, true); await sframes(2, 60); await skey(k, false) }
    const untilSim = async (fn, s) => {
      const t0 = await js('window.__simT()')
      let last = t0, seen = Date.now()
      for (;;) {
        const v = await fn(); if (v) return v
        const t = await js('window.__simT()')
        if (t - t0 >= s) return null
        if (t > last) { last = t; seen = Date.now() }
        if (Date.now() - seen > 10000) throw new Error(`the sim stopped stepping, ${(t - t0).toFixed(2)} of ${s} sim-s in`)
        await sleep(50)
      }
    }
    const simFor = s => untilSim(() => false, s)
    const sseat = async (x, z, h) => {
      await js(`window.__seated = false; window.__teleport(${x}, ${z}, ${h}).then(() => { window.__seated = true })`)
      if (!await until(() => js('window.__seated'), 30000, 250)) throw new Error(`teleport to (${x.toFixed(0)}, ${z.toFixed(0)}) never seated`)
      await simFor(1)
    }
    const spark = async (fresh = false) => {
      if (fresh && await js('window.__vs.parked')) { await stap(' '); await sframes(4, 250) }
      if (await js('window.__vs.velocity.length() > 1.2')) {
        await skey('s', true)
        await until(() => js('window.__vs.velocity.length() < 1.2'), 15000)
        await skey('s', false)
      }
      await skey(' ', true)
      await sframes(4, 250)
      await until(() => js('window.__vs.velocity.length() < 0.5'), 30000)
      await skey(' ', false); await sframes(2, 60)
      if (!await js('window.__vs.parked')) await stap(' ')
    }
    const vis = id => js(`document.getElementById("${id}").checkVisibility()`)
    try {
    return await sceneBody(name, client, js, { skey, sframes, stap, simFor, sseat, spark, vis })
    } catch (e) {
      // a failed scene leaves its state next to the log, so the next failure is readable from the file
      try {
        const st = await js(`(() => { const v = window.__vs, p = v?.position
          const pois = (window.__map2d?.()._getPois?.() ?? []).map(q => ({ type: q.type, id: q.id, d: p ? Math.hypot(q.x - p.x, q.z - p.z) : null })).sort((a, b) => a.d - b.d)[0]
          const cards = [...document.querySelectorAll('body > *[id]')].filter(e => e.checkVisibility() && e.tagName !== 'CANVAS').map(e => e.id)
          return { bodyClass: document.body.className, parked: v?.parked ?? null, speed: v ? v.velocity.length() : null, nearestPoi: pois ?? null, visibleCards: cards, simT: window.__simT?.() } })()`)
        writeFileSync(join(out, `${label}-${name}-fail.json`), JSON.stringify({ scene: name, error: e.message, state: st, console: recent }, null, 1))
      } catch (e2) { writeFileSync(join(out, `${label}-${name}-fail.json`), JSON.stringify({ scene: name, error: e.message, stateError: e2.message, console: recent }, null, 1)) }
      throw e
    }
  } finally { try { cleanup() } catch {} }
}

async function sceneBody (name, client, js, H) {
  const { skey, sframes, stap, simFor, sseat, spark, vis } = H
  {
    const key = async (k, vk, type) => { for (const t of type ? [type] : ['keyDown', 'keyUp']) await client.cmd('Input.dispatchKeyEvent', { type: t, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: vk }) }
    const size = () => client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
    const goto = async q => { await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?${q}` }); await client.cmd('Page.bringToFront') }
    const pauseOpen = () => until(async () => { if (await js('document.getElementById("pause-menu").style.display === "flex"')) return true; await key('Escape', 27); return false }, 20000, 600)
    // shots' free-roam boot: ready, size, seat on the open road by menu place 0 (the smoke's window.__teleport), settle
    const freeRoam = async () => {
      await goto('seed=roamer&nomenu=1')
      if (!await until(() => js('window.__rsReady === true'), 180000)) throw new Error('free roam never ready')
      await size()
      const P0 = MENU_PLACES[1]   // the roamer place (row 0 is on another seed since DEC-646)
      const road = await js(`(() => { const n = window.__roadSys().queryNearest(${P0.x}, ${P0.z}, 40); if (!n) return null
        const h = Math.atan2(-n.tangent.x, -n.tangent.z); window.__seated = false; window.__teleport(n.point.x, n.point.z, h, 0.3).then(() => { window.__seated = true })
        return { x: n.point.x, z: n.point.z } })()`)
      if (!road) throw new Error('no road within 40 m of menu place 0')
      if (!await until(() => js('window.__seated === true'), 60000)) throw new Error('the road seat never landed')
      await sleep(3000)
    }
    if (name === 'menu') {
      await goto('menuplace=0')   // no ?seed=: the menu world (DEC-483)
      await size()
      if (!await until(() => js('typeof window.__menuWorld === "function" && window.__menuWorld().shown'), 90000)) throw new Error('the menu world never showed')
      await sleep(4000)
    } else if (name === 'freeroam-driving') {
      await freeRoam()
      await key('w', 87, 'keyDown'); await sleep(3000); await key('w', 87, 'keyUp')
    } else if (name === 'freeroam-pause') {
      await freeRoam()
      if (!await pauseOpen()) throw new Error('pause card never opened')
      await sleep(500)
    } else {
      await freeRoam()
      await js('window.__settings.playedBefore = false')   // the smoke's trick: no first-use card holds the sim
      if (!await pauseOpen()) throw new Error('pause card never opened')
      await js('document.getElementById("pm-story").click()')
      await sleep(500)
      await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')   // seed 6: the test seed, for repeatability
      if (!await until(() => js('document.body.classList.contains("story-run") && !document.body.classList.contains("stage-on") && getComputedStyle(document.getElementById("run-hud")).display !== "none"'), 180000)) throw new Error('the story run never went live')
      await sleep(3000)
      if (name !== 'story-run') {
        // the smoke's "story" step: the run opens on the firing; HOLD M (twice: the first asks "are you sure", playedBefore is false) skips
        // the tutorial to the burger joint at 07:00, then Larry's cards are pressed away. Without it the tutorial card holds the sim.
        const check = (c, what) => { if (!c) throw new Error(what) }
        const dlg = () => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"')
        check(await until(dlg, 3000), 'the run did not open on the firing')
        await skey('m', true); await sleep(1300); await skey('m', false)
        check(await until(async () => /are you sure you want to skip the tutorial/.test(await js('document.getElementById("skip-hint").textContent')), 2000), 'the first M hold asked no confirmation')
        await skey('m', true); await sleep(1300); await skey('m', false)
        check(await until(() => js('window.__tutorial().phase === "free" && window.__mission().state === "idle" && window.__day().clockH() > 6.9'), 8000), 'holding M did not skip the tutorial')
        check(await until(dlg, 3000), 'no card after the skip (the last check, then Larry)')
        for (let i = 0; i < 24 && (await dlg() || await until(dlg, 600)); i++) { await stap('Enter'); await sleep(250) }
        check(!await dlg(), "the skip's cards did not close after 24 presses")
        // preconditions of every scene below: no open window, the sim stepping
        check(await until(() => js('!document.body.classList.contains("win-open")'), 3000), `a window is still open: body "${await js('document.body.className')}"`)
        { const t0 = await js('window.__simT()'); await sleep(1000)
          check(await js('window.__simT()') > t0 + 0.2, `the sim is not stepping (simT ${t0}); body "${await js('document.body.className')}"`) }
        if (name.startsWith('offer')) {
          // "uiscale": a farm that has a job up, its jobs button; then 1280x720 at the named UI size
          const live = await js(`(() => { const b = window.__map2d()._getBoard(); if (!b) return null
            const q = window.__map2d()._getPois().find(q => q.type === 'farm' && !q.hidden && !q.drop && !(q.park && !q.park.strip) && b.view(q.id, 0)?.count > 0)
            return q ? { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } : null })()`)
          check(live, 'no farm with an offer on this seed')
          await sseat(live.x, live.z, live.h); await spark(true)
          check(await until(() => vis('svc-screen'), 2000), 'the service card never opened')
          await js('document.querySelector("#svc-screen [data-act=jobs]")?.click()')
          check(await until(() => vis('mp-accept'), 2000), 'the offer card never opened')
          await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false })
          await js(`__applyUiScale(${name === 'offer-big' ? 140 : 100})`); await sleep(500)
        } else if (name === 'inventory') {
          // "inventory": Tab while not parked opens it
          if (await js('window.__vs.parked')) { await stap(' '); await sleep(400) }
          await stap('Tab'); await sleep(300)
          check(await js('document.getElementById("inv-screen").classList.contains("open")'), 'Tab did not open the inventory')
        } else if (name === 'camp-card') {
          // "camp": mom's doorstep, brake in her strip
          const p = await js(`(() => { const m = window.__map2d()._getPois().find(q => q.type === 'momsHouse'); if (!m) return null
            return { h: Math.atan2(-m.tx, -m.tz), ...${PAD_SEAT}(m) } })()`)
          check(p, "no mom's house in the region")
          await sseat(p.x, p.z, p.h)
          const panel = () => js('getComputedStyle(document.getElementById("camp-panel")).display !== "none"')
          if (await js('window.__vs.parked')) { await stap(' '); await sleep(400) }
          await stap(' ')
          check(await until(panel, 2000), "parking at mom's opened no camp panel")
          await sleep(500)
        } else if (name === 'damage-pick') {
          // "tires": park, a spare and a plug kit, a flat, use the spare: the tire picker
          const inv = () => js('document.getElementById("inv-screen").classList.contains("open")')
          const picking = () => js('document.getElementById("dmg-screen").classList.contains("picking")')
          if (!await js('window.__vs.parked')) await stap(' ')
          check(await until(() => js('window.__vs.parked'), 1000), 'Space did not park')
          await js('window.__inv.grant("spareTire"); window.__inv.grant("tirePlugKit"); window.__damage.flat[1] = true')
          if (!await inv()) { await stap('Tab'); await until(inv, 1000) }
          const ix = await js('window.__inv.list().findIndex(r => r.id === "spareTire")')
          await js(`document.querySelector('#inv-screen .inv-slot[data-slot="${ix}"]').click()`)
          await js('document.querySelector("#inv-screen [data-act=use], #inv-screen [data-act=action]").click()')
          check(await until(picking, 1000), 'using the spare opened no tire picker')
          await sleep(500)
        }
      }
    }
    const n = await js(DUMP)
    if (!(n >= MIN_EL)) throw new Error(`only ${n} elements with an id (need ${MIN_EL})`)
    const dump = {}
    for (let at = 0; at < n; at += 25) for (const [k, o] of JSON.parse(await js(`JSON.stringify(window.__sd.slice(${at}, ${at + 25}))`))) dump[k] = o
    if (Object.keys(dump).length < MIN_EL) throw new Error('the chunks came back short')
    return dump
  }
}

if (!args.includes('--no-boot')) {
  step(`vite on :${HTTP}`)
  const vite = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(HTTP), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
  process.on('exit', () => { try { vite.kill() } catch {} })
  if (!await until(() => fetch(`http://localhost:${HTTP}/`).then(r => r.ok, () => false), 20000, 200)) { console.error('FAIL: vite never served'); process.exit(1) }
  const scenes = {}
  let failed = 0
  for (const [i, name] of SCENES.entries()) {
    step(name)
    try { scenes[name] = await runScene(name, i); step(`  ${name}: ${Object.keys(scenes[name]).length} elements`) }
    catch (e) { failed++; console.error(`FAIL ${name}: ${e.message}`) }
    await sleep(1500)   // the old Chrome lets go of its port
  }
  writeFileSync(join(out, `${label}.json`), JSON.stringify(scenes))
  step(`wrote ${join(out, label + '.json')} (${Object.keys(scenes).length} of ${SCENES.length} scenes)`)
  if (failed) { console.error(`FAILED: ${failed} scene(s) missing, the dump is partial`); process.exit(1) }
}

if (cmp) {
  const load = l => { try { return JSON.parse(readFileSync(join(out, `${l}.json`), 'utf8')) } catch { return null } }
  const A = load(cmp), B = load(label)   // A = before (the --compare label), B = after (this run)
  const lacking = [[cmp, A], [label, B]].flatMap(([l, d]) => SCENES.filter(s => !d || !d[s] || Object.keys(d[s]).length < MIN_EL).map(s => `${l}:${s}`))
  if (lacking.length) { console.error(`REFUSED: cannot compare, missing or empty: ${lacking.join(', ')}`); process.exit(2) }
  let diffs = 0, pairs = 0
  for (const sc of SCENES) for (const id of new Set([...Object.keys(A[sc]), ...Object.keys(B[sc])])) {
    const a = A[sc][id], b = B[sc][id]
    if (!a || !b) { console.log(`${sc} ${id}: only in ${a ? cmp : label}`); diffs++; continue }
    for (const p of new Set([...Object.keys(a), ...Object.keys(b)])) { pairs++; if (a[p] !== b[p]) { console.log(`${sc} ${id} ${p}: ${a[p] ?? '(default)'} -> ${b[p] ?? '(default)'}`); diffs++ } }
  }
  console.log(diffs ? `STYLE DIFF: ${diffs} differing (${cmp} -> ${label})` : `STYLE DIFF: none over ${SCENES.length} scenes, ${pairs} non-default properties (${cmp} == ${label})`)
  process.exit(diffs ? 1 : 0)
}
process.exit(0)
