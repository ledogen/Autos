// test/cdp-smoke.mjs — INFRA-07: the in-browser behavior gate for the code no other gate imports.
//
// main.js (frame loop, fixed-step accumulator, every mode transition, HUD, debug panel) is glue no
// headless gate reaches: review-2's `_hintAt` ReferenceError threw on every wheel query, froze the
// truck, and every affected gate stayed green (facb92d). This boots the real app in Chrome over
// CDP (Chrome DevTools Protocol — Chrome's remote-control channel), drives it through each mode,
// and fails on ANY console error or uncaught exception, naming the step it happened in.
//
// It starts its OWN Vite dev server on a free port, rooted at THIS checkout — never the :8000 that
// is usually up, because that one may be serving a different worktree than the code under test.
// No Chrome at $CHROME_BIN → SKIP (exit 0), so a box without it stays green.
// Registered as `browser: true` in gates.mjs: run-all only runs it with --browser or CDP_SMOKE=1.
//
// USAGE: node test/cdp-smoke.mjs [--headed]
// INFRA-21: a FAILED step (a throw or a console error) leaves wip/smoke/fail-<step>-<time>/ (git-invisible) with
// screenshot.png + state.json (mode, mission, visible HUD text, last 30 console lines, URL), taken before Chrome is torn down.
// SMOKE_FORCE_FAIL=<step> makes that step throw after it ran: the way to test the snapshot (SMOKE_STEPS=boot,story).

import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { cpus, loadavg } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHROME, launchChrome, connect, sleep, freezeProbe, freePort, startVite } from './lib/cdp.mjs'
import { ECONOMY_PARAMS } from '../src/economy.js'
import { DAY_PARAMS } from '../src/day.js'
import { summarize, parseLines, report } from '../tools/run-log-summary.mjs'   // the runlog step reads its real log back
import { TUTORIAL, FIRING_CAM } from '../data/tutorial.js'   // FEAT-184: the tutorial seed's world (DEC-402)
import { FIRING, PHONE } from '../data/dialogue.js'   // FEAT-288 P8: the firing's cards, framed, to count what was shown
import { DialogueSystem } from '../src/dialogue.js'
import { SHOP_TYPES } from '../src/shop-stock.js'   // FEAT-104: the brake at any of these opens its shop screen

// FEAT-394 (DEC-700): a shop with live offers opens on a Shop / Jobs chooser; this presses its Shop (or Service & parts) button when it is up.
const SHOP_IN = 'document.querySelector("#svc-screen [data-act=shop]")?.click()'
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
if (!existsSync(CHROME)) { console.log(`SKIP (no Chrome at ${CHROME})`); process.exit(0) }

const [HTTP, CDP] = [await freePort(), await freePort()]

const vite = await startVite(ROOT, HTTP, 15000)

// INFRA-08: every wall-clock ceiling in here is a HANG GUARD, never a speed test, and a loaded box (other lanes'
// suites, the owner's game on the same machine) runs the page slower — the region warm on a contended pool, the
// sim in slow motion. The 2026-11-05 landing smokes failed on exactly that, never on code. So every ceiling
// stretches by how slow the box is right now: the boot step's own time over an idle boot, or the 1-min load
// average per core if that climbs higher later. The boot is the right yardstick because it is built the way a
// story load is, a slice per rendered frame (a 13 s boot went with a 4.1× story load), so it also feels the GPU.
// The load average alone cannot: with the owner's game on the GPU the page drew 12–14 fps and booted 17× idle
// at 1.8/core. An idle box keeps the base ceilings; past TOO_SLOW× the run stops at boot (an hour-long smoke
// speaks for nothing).
const BOOT_IDLE_S = 3.5, TOO_SLOW = 10   // this Mac's idle boot: 3.3–3.5 s
let bootX = 0, peakX = 1   // bootX: 0 until the boot step has measured it · peakX: the summary line's worst stretch
const stretch = () => { const x = bootX ? Math.max(1, bootX, loadavg()[0] / cpus().length) : 1; peakX = Math.max(peakX, x); return x }
// Poll fn until it returns truthy (resolves with that value) or ms × stretch() elapse (resolves null).
async function until (fn, ms, every = 100) {
  const t0 = performance.now()
  for (let x = stretch(); performance.now() - t0 < ms * x; x = Math.max(x, stretch())) { const v = await fn(); if (v) return v; await sleep(every) }
  return null
}

const { cleanup } = launchChrome('about:blank', { port: CDP, headed: process.argv.includes('--headed') })
const client = await connect({ port: CDP })
// SMOKE_THROTTLE=4 (or SMOKE_CPU_THROTTLE): this Chrome runs its page 4× slower (CDP Emulation) — a loaded machine's
// timing, repeatably, without loading the machine. For chasing load-only flakes; a landing never sets it. INFRA-15:
// the full smoke passes at 4×.
const THROTTLE = +(process.env.SMOKE_THROTTLE ?? process.env.SMOKE_CPU_THROTTLE ?? 0)
if (THROTTLE > 1) await client.cmd('Emulation.setCPUThrottlingRate', { rate: THROTTLE })

// Every console error / uncaught exception, tagged with the step that was running.
let step = 'boot'
const errors = [], warns = [], recent = []   // warns: reported, never failed (BUG-344: Direct3D's shader warnings); recent: the last 30 console lines of any type (INFRA-21 snapshot)
client.on('Runtime.consoleAPICalled', p => {
  recent.push(`${p.type}: ${p.args.map(a => a.value ?? a.description ?? a.type).join(' ')}`.slice(0, 300)); if (recent.length > 30) recent.shift()
  if (p.type === 'error') errors.push({ step, msg: p.args.map(a => a.value ?? a.description ?? a.type).join(' ') })
  if (p.type === 'warning') warns.push(recent.at(-1))
})
client.on('Runtime.exceptionThrown', p => {
  const d = p.exceptionDetails
  errors.push({ step, msg: d.exception?.description ?? d.text })
})

const js = async expr => {
  // A CDP timeout names the call that hung — "Runtime.evaluate after 60000 ms" alone does not say where.
  const r = await client.evalJS(expr).catch(e => { throw new Error(`${e.message} — in: ${expr.replace(/\s+/g, ' ').slice(0, 120)}`) })
  if (r.err) throw new Error(`eval ${expr.slice(0, 60)}: ${r.err}`)
  return r.val
}
async function key (k, down, { shift = false } = {}) {
  const code = k.length === 1 && /[a-z]/i.test(k) ? `Key${k.toUpperCase()}` : ({ ' ': 'Space', '`': 'Backquote' })[k] ?? k
  await client.cmd('Input.dispatchKeyEvent', {
    type: down ? 'keyDown' : 'keyUp', key: shift && k.length === 1 ? k.toUpperCase() : k, code,
    modifiers: shift ? 8 : 0,   // CDP modifier bit 8 = Shift windowsVirtualKeyCode: k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0,
  })
}
// Wait until the page has rendered ≥ n frames AND ≥ ms has passed (5 s cap: never hang the run).
const frames = async (n, ms) => {
  await js(`window.__frOk = false; { let k = 0; const t0 = performance.now()
    const f = () => (++k >= ${n} && performance.now() - t0 >= ${ms}) ? (window.__frOk = true) : requestAnimationFrame(f)
    requestAnimationFrame(f) }`)
  await until(() => js('window.__frOk'), 5000, 30)
}
// Held for ≥ 2 RENDERED frames, not a wall-clock 60 ms: key state is POLLED (vehicle.js keys[], read
// per physics step), so under load (another lane's suite) a 60 ms tap fell wholly between two frames
// and never happened — the brake/park flakes in service, offer and save. A player's tap is ~6 frames.
const tap = async (k, opts) => { await key(k, true, opts); await frames(2, 60); await key(k, false, opts) }
// INFRA-08: wait on the SIM, not the wall. Under load main.js abandons its catch-up debt and the sim runs in
// slow motion, so 8 s of wall-clock W bought 24.8 m. Poll fn until truthy (resolves with it) or the sim has
// run s seconds (resolves null). A sim that stops stepping for 10 s (× stretch) is a hang and fails right
// there, not at a ceiling — so only wait on the sim where it should be running.
async function untilSim (fn, s) {
  const t0 = await js('window.__simT()')
  let last = t0, seen = performance.now()
  for (;;) {
    const v = await fn(); if (v) return v
    const t = await js('window.__simT()')
    if (t - t0 >= s) return null
    if (t > last) { last = t; seen = performance.now() }
    check(performance.now() - seen < 10000 * stretch(), `the sim stopped stepping, ${(t - t0).toFixed(2)} of ${s} sim-s in`)
    await sleep(50)
  }
}
const simFor = s => untilSim(() => false, s)
// Teleport and wait for the SEAT, not a fixed sleep: the reseat awaits a network build, which under
// load outlasted 2.5 s — it then latched park after the step had already toggled the brake.
// Where a player parks at a giver (in-page, given a POI record): its marker — or, when the marker's own
// model reaches over it, the first point toward the road a truck-sized circle clears, inside the 10 m
// reach. Measured 2026-11-01: seated ON the farm's marker at (-936.5, 668.6) the truck starts inside the
// barn and is thrown out at 21 m/s, on main as on any branch; the save step stalled whenever the clock
// happened to post that farm's freight (it rolled 70–88 m off the pad, never taking the offer).
// A POI with a PARK box (FEAT-178: the shop's lift; ASSET-74: the store's lot; FEAT-318: every other giver's shoulder
// strip, `park.strip`) answers the brake only inside it: seat
// where a tow would (poi.js towSeat — its center, along its long side), heading included. Callers spread this LAST.
const PAD_SEAT = `((q) => { const P = window.__poi(), y = (q.y ?? 0) + 0.8
  if (q.park) { const s = window.__towSeat(q); return { x: s.x, z: s.z, h: s.heading } }
  const dx = q.roadX - q.x, dz = q.roadZ - q.z, L = Math.hypot(dx, dz) || 1
  for (let t = 0; t <= Math.min(9, L); t += 0.5) {
    const x = q.x + dx / L * t, z = q.z + dz / L * t
    if (!P.queryContact(x, y, z, 3)) return { x, z }
  }
  return { x: q.x, z: q.z } })`
const seat = async (x, z, h) => {
  await js(`window.__seated = false; window.__teleport(${x}, ${z}, ${h}).then(() => { window.__seated = true })`)
  check(await until(() => js('window.__seated'), 30000, 250), `teleport to (${x.toFixed(0)}, ${z.toFixed(0)}) never seated`)
  await simFor(1)   // the 0.5 m drop lands
}
// Park the way the owner does: hold Space (the handbrake — never reverse throttle, as S is past rest)
// until roughly at rest, then tap to latch. `fresh` first RELEASES a latched brake so the page sees a
// new parked EDGE (its park trigger is a ~10 Hz poll on that edge). A bare release-then-tap lost
// both ways under load: the truck rolled off the shop's slope (2.2 m/s, 7 m) before the re-tap, too
// fast to latch.
// At speed, the service brake (S) sheds it first: the handbrake is rear-wheels only, and on a steep
// descent a locked rear axle slides at an equilibrium speed instead of stopping (measured: 6.2 m/s
// after 30 s of Space on the papers step's road, and 15 → 23 m/s on seed 6's spawn hill). S lets go
// at 1.2 m/s — above REV_THRESHOLD (0.56 m/s, below it S is reverse) and under PARK_SPEED (1.39 m/s),
// so the Space press that follows latches the park brake (all four wheels) at once.
const park = async (fresh = false) => {
  if (fresh && await js('window.__vs.parked')) { await tap(' '); await frames(4, 250) }
  if (await js('window.__vs.velocity.length() > 1.2')) {
    await key('s', true)
    await until(() => js('window.__vs.velocity.length() < 1.2'), 15000)
    await key('s', false)
  }
  await key(' ', true)
  await frames(4, 250)
  await until(() => js('window.__vs.velocity.length() < 0.5'), 30000)
  await key(' ', false); await frames(2, 60)
  if (!await js('window.__vs.parked')) await tap(' ')
}
const hold = async (k, s) => { await key(k, true); await simFor(s); await key(k, false) }   // s SIM seconds
// BUG-118: way off the tutorial's line (45 m for 2 s, paper-route.js RR_PARAMS), the GPS re-plans from the truck
// to the same door. It seats the truck ON THE ROAD at the nearest POI 150 m off the line and no nearer the door than
// it is now, so the halfway lesson does not land early. On the road, not the pad: from a pad ~12 m off its road
// (outside every footprint) queryNearest can answer a point up to ~160 m along the road, which the re-plan would
// start from (a road.js D4 issue of its own, reported 11-07; a driver who has strayed is on a road).
const strayCheck = async (what) => {
  const far = await js(`(() => { const g = window.__gps(), e = g.poly.at(-1), v = window.__vs.position
    const d0 = Math.hypot(e.x - v.x, e.z - v.z), dv = q => Math.hypot(q.x - v.x, q.z - v.z)
    const qs = window.__map2d()._getPois().map(q => ({ x: q.roadX, z: q.roadZ, h: Math.atan2(-q.tx, -q.tz) }))
      .filter(q => Math.hypot(e.x - q.x, e.z - q.z) > d0 && g.poly.every(p => Math.hypot(p.x - q.x, p.z - q.z) > 150))
    const q = qs.reduce((a, b) => (!a || dv(b) < dv(a) ? b : a), null)
    window.__g0 = g
    return q ? { ...q, ex: e.x, ez: e.z } : null })()`)
  check(far, `no POI far off the line ${what} to stray to`)
  if (!far) return
  await seat(far.x, far.z, far.h)
  check(await until(() => js('window.__gps() !== window.__g0'), 6000), `way off the line ${what}, the GPS did not re-plan (BUG-118)`)
  const g = await js(`(() => { const p = window.__gps().poly, v = window.__vs.position, nr = window.__roadSys().queryNearest(v.x, v.z, 200)
    return { start: Math.round(Math.hypot(p[0].x - v.x, p[0].z - v.z)), end: Math.round(Math.hypot(p.at(-1).x - ${far.ex}, p.at(-1).z - ${far.ez})),
      seat: [${Math.round(far.x)}, ${Math.round(far.z)}], truck: [Math.round(v.x), Math.round(v.z)], p0: [Math.round(p[0].x), Math.round(p[0].z)],
      road: nr?.point ? Math.round(Math.hypot(nr.point.x - v.x, nr.point.z - v.z)) : null } })()`)
  check(g.start < 20 && g.end < 30, `the re-planned line ${what} does not run from the truck to the same door: ${JSON.stringify(g)}`)
}
// FEAT-170: every new run opens on the firing; holding M a second (the prompt says so) skips it. FEAT-184 (owner,
// 2026-11-14, DEC-152, DEC-159, DEC-299): DEC-874: it lands parked at mom's at 07:00 on day 1, where a played tutorial ends, free will (no job in hand). Wall-clock:
// the hold is a real-time timer, not sim time.
const skipDone = () => js('window.__tutorial().phase === "free" && window.__mission().state === "idle" && window.__day().clockH() > 6.9')
const skipPeek = () => js('JSON.stringify({ tut: window.__tutorial(), ms: window.__mission().state, h: window.__day().clockH() })')
// FEAT-184 (DEC-148): the prompt reads "hold M to skip tutorial"; `confirm` (the first playthrough ever, or a chosen
// tutorial): the first hold only asks "are you sure you want to skip the tutorial", and a second hold skips.
const skipHint = () => js('document.getElementById("skip-hint").textContent')
const skipOpening = async (confirm = false) => {
  check(await until(() => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"'), 3000), 'the run did not open on the firing')
  check(await js('getComputedStyle(document.getElementById("skip-hint")).display !== "none"'), 'no "hold M to skip" prompt over the firing')
  // the keycap carries the pad's glyph too, hence the `.*`
  check(/^hold M.* to skip tutorial$/.test(await skipHint()), `the skip prompt reads "${await skipHint()}" (FEAT-184: "hold M to skip tutorial")`)
  await key('m', true); await sleep(1300); await key('m', false)
  if (confirm) {
    check(await until(async () => /are you sure you want to skip the tutorial/.test(await skipHint()), 2000), `the first hold asked nothing: "${await skipHint()}"`)
    check(await js('window.__tutorial().phase !== "free"'), `the first hold skipped without the confirmation: ${await skipPeek()}`)
    await key('m', true); await sleep(1300); await key('m', false)
  }
  check(await until(skipDone, 8000), `holding M did not skip the tutorial: ${await skipPeek()}`)
}
// FEAT-184 (DEC-148: no setting, no "always skip"): every new run opens on the firing; skip it and read mom's two
// cards, Katie's call and Larry's off.
const skipAndReadLarry = async () => {
  await skipOpening()
  const dlg = () => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"')
  check(await until(dlg, 3000), "no card from mom on a run that skips the tutorial")
  check(/slept on it/.test(await js('document.getElementById("dialogue-panel").textContent')), "mom's line is not the first card on a skipped run (DEC-874)")
  for (let i = 0; i < 24 && (await dlg() || await until(dlg, 600)); i++) { await tap('Enter'); await sleep(250) }
  check(!await dlg(), "the skip's cards did not close after 24 presses")
}
const car = () => js('window.__car()')
// BUG-203: the alerts area (#machine-word) shows "Wrong way. Turn around" right now
const wrongWayUp = () => js('(e => e.style.opacity === "1" && /Wrong way/.test(e.textContent))(document.getElementById("machine-word"))')
// …and a 10 Hz page-side count of the polls it showed while a dialogue card or the intro's card was up (window.__wwOver),
// over the opening: it stops itself when the tutorial's line comes on (FEAT-403: with the key's prompt, after the opening's cards)
const watchWrongWay = () => js(`window.__wwOver = 0; clearInterval(window.__wwWatch); window.__wwWatch = setInterval(() => {
  try { if (window.__gps()) return clearInterval(window.__wwWatch) } catch { return }   // (no GPS yet mid-load)
  const e = document.getElementById('machine-word'), card = getComputedStyle(document.getElementById('dialogue-panel')).display !== 'none'
    || document.getElementById('tut-card').style.display === 'flex'
  if (card && e.style.opacity === '1' && /Wrong way/.test(e.textContent)) window.__wwOver++ }, 100)`)
// The truck's heading (rad, the seat's convention: forward = (−sin h, −cos h)), and a re-seat on the spot facing h.
const heading = () => js('(q => Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)))(window.__vs.quaternion)')
const faceTo = async (h) => { const v = await car()
  await js(`window.__seated = false; window.__teleport(${v.x}, ${v.z}, ${h}).then(() => { window.__seated = true })`)
  check(await until(() => js('window.__seated'), 30000, 250), 'the re-seat on the spot never seated') }
// FEAT-288 P6: the opening's orbit angle (rad, camera.js orbitTheta's convention) read off the camera round the joint
const orbitAt = () => js(`(() => { const q = window.__poi().list().find(q => q.type === 'foodVendor'), c = window.__cam().position
  return Math.atan2(c.x - (q.modelX ?? q.x), c.z - (q.modelZ ?? q.z)) })()`)
const dAng = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
// BUG-203: seated on the nearest road along it, then turned round: one of the two faces against any line along that road,
// so "Wrong way" shows at one of them unless something silences it. Puts the truck back where it stood.
// BUG-332 (DEC-287 "whenever the player is GOING the wrong way"): a parked truck shows no "Wrong way", so each face is driven
// off at a crawl (engine cranked, handbrake off, W held) before the alert is read. A face ends 25 m on (the alert opens at 15), not on the clock: until()
// stretches on a loaded box, and 8 s of throttle drove 40 m from the joint, into mom's call, which silences the alert (FEAT-400).
async function wrongWayEitherWay () {
  const v = await car(), h0 = await heading()
  const r = await js(`(v => { const nr = window.__roadSys().queryNearest(v.x, v.z, 200)
    return nr?.point ? { x: nr.point.x, z: nr.point.z, h: Math.atan2(-nr.tangent.x, -nr.tangent.z) } : null })(window.__vs.position)`)
  check(r, 'no road near the truck to face along')
  let shown = false
  for (const h of [r.h, r.h + Math.PI]) {
    await js(`window.__seated = false; window.__teleport(${r.x}, ${r.z}, ${h}).then(() => { window.__seated = true })`)
    check(await until(() => js('window.__seated'), 30000, 250), 'the seat on the road never seated')
    await crank(); if (await js('window.__vs.parked')) await tap(' ')
    await key('w', true)
    await until(async () => (shown = await wrongWayUp()) || await js(`Math.hypot(window.__vs.position.x - ${r.x}, window.__vs.position.z - ${r.z}) > 25`), 8000)
    await key('w', false)
    if (shown) break
  }
  await js(`window.__seated = false; window.__teleport(${v.x}, ${v.z}, ${h0}).then(() => { window.__seated = true })`)
  check(await until(() => js('window.__seated'), 30000, 250), 'the seat back never seated')
  return shown
}
// A fake pad: navigator.getGamepads stubbed to one standard-mapping pad whose buttons and sticks are
// window.__fp.b / .axes (gamepad.js polls it every frame). padOff hands back the real one. It is polled at rest before anything is
// pressed: a trigger drives only once seen at rest on this page (BUG-189), and a step's reload forgets an earlier step's.
const padOn = async () => { await js(`window.__realPads ??= navigator.getGamepads.bind(navigator)
  window.__fp = { axes: [0, 0, 0, 0], b: new Array(17).fill(0) }
  navigator.getGamepads = () => [{ index: 0, id: 'fake', mapping: 'standard', axes: __fp.axes,
    buttons: __fp.b.map(v => ({ value: v, pressed: v > 0.5, touched: v > 0 })) }]`); await frames(2, 60) }
const padOff = () => js('navigator.getGamepads = window.__realPads')
// A press of pad button i (standard mapping: 0 A · 2 X · 4 LB · 5 RB · 12–15 D-pad ↑ ↓ ← →), held 3 rendered frames.
const btn = async (i) => { await js(`__fp.b[${i}] = 1`); await frames(3, 80); await js(`__fp.b[${i}] = 0`); await frames(2, 60) }
const navFocus = () => js('(e => e && (e.id || e.dataset.track || e.dataset.tab || e.textContent.trim().slice(0, 30)))(document.querySelector(".nav-focus"))')
// Hold I (the ignition key) until the engine catches.
async function crank () {
  if (await js('window.__vs.ignition?.state') === 'running') return
  await key('i', true)
  const ok = await until(() => js('window.__vs.ignition?.state === "running"'), 6000)
  await key('i', false)
  check(ok, `engine never caught (ignition ${await js('window.__vs.ignition?.state')})`)
}
const fin = (...xs) => xs.every(Number.isFinite)
/** FEAT-428: press the D-pad toward the nearest place `find` picks until the map stands on one; false after 40 presses. */
const stepTo = async (find) => {
  for (let i = 0; i < 40; i++) {
    const b = await js(`(() => { const m = window.__map2d(), P = m._places(), o = P.find(q => q.id === m._stepId), c = window.__car(), a = o ?? c
      if (o && (${find})(o)) return 0
      const t = P.filter(${find}).sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0]; if (!t) return -1
      const dx = t.x - a.x, dz = t.z - a.z; return Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 15 : 14) : (dz > 0 ? 13 : 12) })()`)
    if (b <= 0) return b === 0
    await btn(b); await sleep(100)
  }
  return false
}

function check (cond, what) { if (!cond) throw new Error(what) }

// ── Scenarios: run in order, one Chrome session ─────────────────────────────
let home = null
const STEPS = [
  ['menuRace', async () => {
    // BUG-231: the menu is wired while main.js is still evaluating (its top-level awaits), so a click at first paint
    // reached `let`s not yet declared ("Cannot access '_paperSizeIdx' before initialization") and no run started. Click
    // the paper route the moment its handler exists (the page's own console-error watch fails the step on a throw), then
    // require the round to leave idle with the menu gone: the click either waits for the world and starts it, or is ignored and the second works.
    await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html` })
    const click = () => js(`(() => { const mm = document.getElementById('main-menu'); if (!mm) return false
      if (!mm.classList.contains('setup')) { document.getElementById('mm-new')?.click(); if (!mm.classList.contains('setup')) return false }
      const p = [...document.querySelectorAll('#mm-scenario-list button')].find(b => b.textContent.startsWith('the paper route'))   // by name: the list's order moves when a scenario is added
      if (!p) { for (let i = 0; i < 4 && document.getElementById('mm-setup-panel').dataset.mode !== 'scenarios'; i++) document.querySelector('button[data-key=gameMode]').click(); return false }
      p.click(); document.getElementById('so-start')?.click(); return /paper/.test(p.textContent) })()`).catch(() => false)
    check(await until(click, 30000, 2), 'the paper route button never came up on the menu')
    check(await until(() => js('!!window.__paper?.system?.state && window.__paper.system.state !== "idle" && document.getElementById("main-menu").style.display === "none"'), 120000, 250),
      'a paper-route click at first paint started no run (state ' + await js('window.__paper?.system?.state') + ')')
    console.log('  menuRace: a click at first paint raised nothing and the round started')
  }],
  ['hints', async () => {
    // FEAT-395: a first-time hint shows ONCE. Fire it (the settings switch on, a clean per-player store): the toast comes up with its
    // line; reload (the store is localStorage, beside the settings) and fire it again: it does not show, and it is still listed seen.
    // The pause menu's how-to page lists it (the list is hintsSeen, the same call). Runs on its own: SMOKE_STEPS=hints.
    const url = `http://localhost:${HTTP}/index.html`
    await client.cmd('Page.navigate', { url })
    check(await until(() => js('!!window.__hints'), 30000, 100), 'the hints dev handle never came up')
    await js(`localStorage.removeItem('autos-hints/1'); window.__settings.hints = true`)
    await client.cmd('Page.navigate', { url })   // the store was cleared behind the module: reload so it reads the empty store
    check(await until(() => js('!!window.__hints'), 30000, 100), 'no hints handle after the clean reload')
    const on = () => js(`document.getElementById('hint-toast').classList.contains('on')`)
    await js(`window.__hints.fire('offers')`)
    check(await until(on, 3000, 50), 'FEAT-395: the offers hint never showed')
    check(await js(`document.getElementById('hint-toast').textContent`) !== '', 'FEAT-395: the hint toast is empty')
    check(await js(`window.__hints.seen().length`) === 1, 'FEAT-395: the shown hint is not listed as seen')
    await client.cmd('Page.navigate', { url })
    check(await until(() => js('!!window.__hints'), 30000, 100), 'no hints handle after the reload')
    await js(`window.__hints.fire('offers')`); await sleep(500)
    check(!(await on()), 'FEAT-395: the hint showed again after a reload')
    check(await js(`window.__hints.seen().length`) === 1, 'FEAT-395: the seen hint was forgotten by the reload')
    await js(`localStorage.removeItem('autos-hints/1')`)
    console.log('  hints: shown once, not again after a reload')
  }],
  ['kbAudio', async () => {
    // BUG-239: a player who reaches the game by KEYBOARD ONLY (no click, no pad) heard nothing: the unlock listened on
    // `document` in the bubble phase, after the menu's capture handlers had swallowed the key. Real CDP key events (they
    // count as a user gesture), the menu's own keys, no mouse; the one shared AudioContext must come up `running`.
    await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html` })
    check(await until(() => js('!!document.getElementById("main-menu") && !!document.querySelector("#main-menu button")'), 30000, 100), 'the main menu never came up')
    check(await until(() => js(`performance.getEntriesByType('resource').some(r => /\\/src\\/engine-audio\\.js(\\?|$)/.test(r.name))`), 30000, 100), 'engine-audio.js never requested')
    await js(`(async () => { const u = performance.getEntriesByType('resource').map(r => r.name).find(n => /\\/src\\/engine-audio\\.js(\\?|$)/.test(n)); window.__ea = await import(u) })()`)
    check(await until(() => js('!!window.__ea'), 5000, 50), 'engine-audio.js never loaded')
    const state = () => js('window.__ea.getAudioContext(false)?.state ?? "none"')
    console.log('  kbAudio: before any key: ' + await state())
    check(await until(() => js('window.__rsReady === true'), 60000, 250), 'the world never readied')
    await tap('ArrowDown'); await tap('ArrowUp')
    const ok = await until(async () => await state() === 'running', 5000, 100)
    check(ok, `keyboard-only entry left the audio context "${await state()}" (BUG-239)`)
    console.log('  kbAudio: ArrowDown / ArrowUp, no click: the audio context is running')
  }],
  ['boot', async () => {
    // INFRA-08: the boot is the box's speed test (see stretch). Past TOO_SLOW × an idle boot this run cannot
    // speak for the code — it says so now, rather than failing on whichever step the load lands on.
    const t0 = performance.now()
    await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?nomenu=1&seed=6` })
    const ready = await until(() => js('window.__rsReady === true'), TOO_SLOW * BOOT_IDLE_S * 1000, 250)
    const s = (performance.now() - t0) / 1000
    check(ready, `__rsReady never set in ${s.toFixed(0)} s (${TOO_SLOW}× an idle boot, load ${(loadavg()[0] / cpus().length).toFixed(1)}/core): `
      + 'a hang, or a box too loaded to judge the code — rerun alone')
    bootX = s / BOOT_IDLE_S
    console.log('  page ' + await js('innerWidth + "x" + innerHeight + " at device scale " + devicePixelRatio'))   // INFRA-07: a wrapped card or a short page shows here first
    home = await car()
    check(fin(home.x, home.y, home.z), `truck position not finite: ${JSON.stringify(home)}`)
  }],
  ['rockslide', async () => {
    // FEAT-26: the debug trigger on a parked truck. Seat it on the face-side lane of the nearest candidate cut, trigger
    // ("Rock Slide Now"), and the director releases at once (forced + parked): the batch spawns invisible (alphaHash at
    // opacity 0), fades in over 0.5 s, comes down onto the deck, and at least one rock touches the truck (its center
    // inside the truck's footprint grown by its radius) on one of up to three slides.
    const c = await js(`(() => { const p = window.__vs.position, c = window.__rockslide.candidatesNear(p.x, p.z, 1500, 1, 5)[0]
      return c && { x: c.imp.x, z: c.imp.z, h: Math.atan2(-c.c.tx * c.dir, -c.c.tz * c.dir), rel: c.face.rel } })()`)
    check(!!c, 'no rock slide candidate within 1500 m of the seed-6 spawn')
    if (!c) return
    const h0 = await js('(f => Math.atan2(-f.x, -f.z))(new window.__vs.position.constructor(0, 0, -1).applyQuaternion(window.__vs.quaternion))')
    let touched = false, tries = 0, faded = false, onDeck = false, n0 = await js('window.__rockslide.events')
    for (; tries < 3 && !touched; tries++) {
      await seat(c.x, c.z, c.h)
      await js('window.__rockslide.trigger()')
      check(await until(() => js(`window.__rockslide.events > ${n0 + tries}`), 3000), 'the forced slide never released on a parked truck')
      const sl = await js('(s => s && { n: s.bodies.length, op: s.mat.opacity, hash: s.mat.alphaHash })(window.__rockslide.slides.at(-1))')
      check(sl && sl.n >= 5 && sl.n <= 15 && sl.op < 0.5 && sl.hash, `the slide spawned wrong (5–15 rocks, fading from 0, alpha-hashed): ${JSON.stringify(sl)}`)
      await simFor(0.6)
      faded ||= (await js('window.__rockslide.slides.at(-1)?.mat.opacity')) === 1
      for (let k = 0; k < 40 && !touched; k++) {
        await simFor(0.25)
        const q = await js(`(() => { const R = window.__rockslide, vs = window.__vs, e = window.__physicsEngine, sl = R.slides.at(-1)
          const P = new vs.position.constructor(), Q = vs.quaternion.clone(), qi = vs.quaternion.clone().invert(); let hit = false, deck = false
          for (const b of sl?.bodies ?? []) { e.getTransform(b, P, Q); const l = P.clone().sub(vs.position).applyQuaternion(qi)
            hit ||= Math.abs(l.x) < 0.95 + 0.4 && Math.abs(l.z) < 2.6 + 0.4 && Math.abs(l.y) < 1.5
            deck ||= window.__roadSys().sampleRoadTopY(P.x, P.z) != null && Math.abs(P.y - window.__roadSys().sampleRoadTopY(P.x, P.z)) < 1 }
          return { hit, deck } })()`)
        touched ||= q.hit; onDeck ||= q.deck
      }
    }
    check(faded, 'a slide never finished its 0.5 s fade-in')
    check(onDeck, 'no slide rock ever reached the road deck')
    check(touched, 'three slides on a parked truck in the lane and no rock touched it')
    console.log(`  rockslide: candidate at (${c.x.toFixed(0)}, ${c.z.toFixed(0)}), the truck touched on slide ${tries}`)
    // Leave the world as boot did for the steps after: no rocks, the truck back where it booted (seat() moved the spawn
    // to the cut: re-seat at home with its boot heading), then R for fresh parts and tires.
    await js('window.__rockslide.clear()')
    await seat(home.x, home.z, h0)
    await tap('r')
    check(await until(async () => { const q = await car(); return q.v < 0.2 && Math.hypot(q.x - home.x, q.z - home.z) < 5 }, 5000),
      'after the slides, R did not re-seat the truck at the spawn')
  }],
  ['boreCam', async () => {
    let hop = null
    // FEAT-246: seed 6's nomenu spawn is in a bore (a test seed). The right stick swings the chase camera a full turn
    // round the truck; at every sample it must stay INSIDE the bore (nothing of the road group, the lining and crown, or
    // the static solids between truck and camera) and out of the truck. Also times the probe at that pose (makeBoomProbe;
    // GROUP_STATIC | GROUP_ROAD = 24n, the old static-only ray = 8n). ASSET90_SHOTS=1 then steers the truck up against the
    // lining and swings the camera into it: a picture with the old ray, then the new one.
    // BUG-328: the free-roam seat no longer sits in a bore, so seat the truck at seed 6's old one (the story region's
    // centre, inside the bore), facing the way it used to.
    const inBore = () => js('(p => window.__terrain().analyticHeight(p.x, p.z) > p.y + 3)(window.__vs.position)')
    // the teleport also moves the spawn R re-seats at: put both back at the step's end (the reset step checks home)
    hop = !await inBore() && await js(`(q => ({ x: window.__vs.position.x, z: window.__vs.position.z,
      h: Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)) }))(window.__vs.quaternion)`)
    if (hop) {
      await js(`window.__teleport(-45.67, 16.15, Math.atan2(-0.1414, 0.9899))`)
      await until(async () => (await car()).v < 0.2 && await inBore(), 8000)
    }
    const under = await inBore()
    check(under, 'boreCam: could not seat the truck in seed 6\'s bore at (-45.7, 16.2)')
    if (!under) return
    const jsa = async (expr) => (await client.cmd('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: expr })).result?.result?.value
    const setMask = (m) => jsa(`(async () => { const { makeBoomProbe } = await import('/src/camera-boom.js'); const { setCameraBoomProbe } = await import('/src/camera.js')
      setCameraBoomProbe(makeBoomProbe(window.__physicsEngine, (x, z, y) => window.__terrain().analyticHeight(x, z, undefined, y), ${m})) })()`)
    const los = () => js(`(() => { const p = window.__vs.position, c = window.__cam().position, d = c.clone().sub(p), l = d.length()
      return { blocked: !!window.__physicsEngine.castRay(p, d.normalize(), l, { collidesWith: 24n }), boom: +l.toFixed(2) } })()`)
    const probeUs = (m) => jsa(`(async () => { const { makeBoomProbe } = await import('/src/camera-boom.js')
      const pr = makeBoomProbe(window.__physicsEngine, (x, z, y) => window.__terrain().analyticHeight(x, z, undefined, y), ${m})
      const p = window.__vs.position.clone(), c = window.__cam().position.clone(), t = []
      for (let k = 0; k < 21; k++) { const t0 = performance.now(); for (let i = 0; i < 500; i++) pr(p, c); t.push((performance.now() - t0) / 500) }
      return t.sort((a, b) => a - b)[10] * 1000 })()`)
    await frames(60, 2000)   // the boot's camera settles behind the truck first
    const us = await probeUs('24n'), us8 = await probeUs('8n')
    await padOn()
    let minBoom = 1e9
    for (let k = 0; k < 24; k++) {
      await js('__fp.axes[2] = 1'); await frames(3, 100)
      const q = await los(); minBoom = Math.min(minBoom, q.boom)
      check(!q.blocked && q.boom > 1, `the chase camera swung round in the bore is behind the lining or the crown, or in the truck: ${JSON.stringify(q)}`)
    }
    await js('__fp.axes[2] = 0')
    let old = null, now = null
    if (process.env.ASSET90_SHOTS) {
      mkdirSync('wip/asset-90', { recursive: true })
      const shot = async (f) => { await frames(20, 700); writeFileSync(`wip/asset-90/${f}`, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
      await padOff(); await key('d', true); await hold('w', 4); await key('d', false); await hold(' ', 2); await padOn()   // steered into the lining
      await setMask('8n')
      for (let k = 0; k < 60 && !(await los()).blocked; k++) { await js('__fp.axes[2] = 1'); await frames(2, 60) }
      await js('__fp.axes[2] = 0'); await shot('bore-before.png'); old = await los()
      await setMask('24n'); await shot('bore-after.png'); now = await los()
    }
    await padOff(); await frames(10, 300)
    if (hop) { await js(`window.__teleport(${hop.x}, ${hop.z}, ${hop.h})`); await until(async () => (await car()).v < 0.2, 8000) }
    console.log(`  boreCam: a full swing, boom ≥ ${minBoom} m, never behind the lining; probe ${us?.toFixed(1)} us median (static-only ray ${us8?.toFixed(1)} us)`
      + (old ? `; pictures: old ray ${JSON.stringify(old)}, new ${JSON.stringify(now)}` : ''))
  }],
  ['drive', async () => {
    const c0 = await car()
    await hold('w', 8)
    const c1 = await car()
    const moved = Math.hypot(c1.x - c0.x, c1.z - c0.z)
    const fz = await js('[...window.__vs.strutComp]')
    check(moved >= 40, `truck moved ${moved.toFixed(1)} m in 8 sim-s of W (need ≥ 40)`)
    check(fz.every(Number.isFinite), `strut state not finite: ${fz}`)
  }],
  ['reset', async () => {
    await js('window.__damage.setAll(0.5)')   // so "fresh" is a change R made, not the boot state
    await tap('r')
    const c = await until(async () => { const c = await car(); return c.v < 0.2 && Math.hypot(c.x - home.x, c.z - home.z) < 5 && c }, 5000)
    check(c, `R did not re-seat at the spawn: ${JSON.stringify(await car())} vs ${JSON.stringify(home)}`)
    const cond = await js('Object.values(window.__damage.condition)')
    check(cond.every(v => v > 0.99), `free-roam R left the injected 0.5 damage: ${cond.map(v => v.toFixed(2))}`)
  }],
  ['teleport', async () => {
    // A network point ~600 m out: streaming has to build ground there before the truck lands.
    const p = await js(`(() => { const c = window.__car(); let best = null, bd = 1e9
      for (const e of window.__roadSys()._network.values()) for (const q of e.points) {
        const d = Math.abs(Math.hypot(q.x - c.x, q.z - c.z) - 600); if (d < bd) { bd = d; best = { x: q.x, z: q.z } } }
      return best })()`)
    check(p, 'no road network to teleport along')
    await seat(p.x, p.z, 0)
    await simFor(3)
    const a = await car(); await simFor(1); const b = await car()
    const ground = await js(`window.terrain(${b.x}, ${b.z})`)
    check(b.y > ground - 1, `truck below the ground after teleport: y ${b.y.toFixed(1)} vs terrain ${ground.toFixed(1)}`)
    check(Math.abs(b.y - a.y) < 0.5, `truck still falling 5 sim-s after the seat: dy ${(b.y - a.y).toFixed(2)} m/s`)
  }],
  ['autoDrive', async () => {
    // FEAT-293 (DEC-428): the debug panel's Driving AI, from the road point the teleport left the truck on. On, it drives
    // off along the road by itself (nothing pressed); a driving key (D) hands the truck back at once and unticks it.
    const c0 = await car()
    await js('window.__autoDrive.setOn(true)')
    await simFor(10)
    const c1 = await car(), st = await js('({ on: window.__autoDrive.on, status: window.__autoDrive.status })')
    const moved = Math.hypot(c1.x - c0.x, c1.z - c0.z)
    check(st.on && moved >= 40, `the driving AI did not drive: ${moved.toFixed(1)} m in 10 sim-s, ${JSON.stringify(st)}`)
    await tap('d')
    const back = await js('({ on: window.__autoDrive.on, status: window.__autoDrive.status })')
    check(!back.on && /took the wheel/.test(back.status), `a driving key did not hand the truck back: ${JSON.stringify(back)}`)
    console.log(`  autoDrive: ${moved.toFixed(0)} m in 10 sim-s (${st.status}); D handed it back`)
    await park()   // BUG-224: the truck stays ~150 m down the road; the lab and the story run that follow must cope
  }],
  ['map', async () => {
    await tap('m')
    check(await until(() => js('window.__map2d().isOpen() && document.getElementById("map-window").style.display !== "none"'), 2000), 'M did not open the map')
    const mouse = (type, x, y) => client.cmd('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
    await mouse('mousePressed', 600, 400); await mouse('mouseMoved', 700, 450); await mouse('mouseReleased', 700, 450)
    await sleep(200)
    const cur = await js('document.getElementById("map2d").style.cursor')
    check(cur === 'grab', `map cursor stuck at "${cur}" after the drag`)
    await tap('m')
    check(await until(() => js('!window.__map2d().isOpen()'), 2000), 'M did not close the map')
  }],
  ['freecam', async () => {
    // R-11: WASD drives the truck under a flying camera, so turn it while flying — leaving freecam
    // must land behind the truck's NEW heading, not orbit round to it.
    await tap('c', { shift: true })
    await key('w', true); await key('a', true); await sleep(3000); await key('a', false); await key('w', false)
    await tap('c', { shift: true })
    await sleep(1000)
    const off = await js(`(() => { const p = window.__vs.position, q = window.__vs.quaternion, c = window.__cam().position
      const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y))   // body -Z in world
      const bx = c.x - p.x, bz = c.z - p.z                                               // truck → camera
      return Math.acos(Math.max(-1, Math.min(1, -(fx * bx + fz * bz) / Math.hypot(fx, fz) / Math.hypot(bx, bz)))) * 180 / Math.PI })()`)
    check(off < 10, `chase camera ${off.toFixed(0)}° off the truck's tail 1 s after leaving freecam (need < 10°)`)
  }],
  ['settings', async () => {
    // FEAT-41: Controls & Assists opens inside the pause box; Esc steps back to the list, Esc resumes.
    const shown = (id) => js(`getComputedStyle(document.getElementById("${id}")).display !== "none"`)
    await tap('Escape')
    check(await until(() => shown('pause-menu'), 1000), 'Esc did not pause')
    const code = await js('document.getElementById("pm-code").textContent')
    check(code === 'world 6/K', `pause menu shows the world code (got "${code}", want "world 6/K")`)
    await js('document.getElementById("pm-settings").click()')
    check(await shown('mm-settings-panel') && !await shown('pm-resume'), 'settings did not open in the pause box')
    check(await js('document.querySelectorAll("#cs-bindings tr").length') > 10, 'binding chart is empty')
    // FEAT-432: the fps counter row turns the readout on, over the pause box, and off again.
    const fps = () => js('(e => e.getClientRects().length ? e.textContent : "")(document.getElementById("fps-counter"))')
    const fpsRow = () => js('document.querySelector("#mm-settings-panel [data-key=fpsCounter] .sel-next").click()')
    check(await fps() === '', 'the fps counter shows with its setting off')
    await fpsRow()
    check(await until(async () => /^\d+ fps  \d+ ms$/.test(await fps()), 4000), `the fps counter did not come on (shows "${await fps()}")`)
    await fpsRow()
    check(await fps() === '', 'the fps counter did not turn off')
    // PERF-63: the frame rate row reads the rate each cap gives on this display; five steps, back to 60 after.
    const rates = await js(`Array.from({ length: 5 }, () => { const b = document.querySelector("#mm-settings-panel [data-key=frameCap]")
      const s = b.querySelector(".sel-val").textContent.replace(/[◂▸]/g, ""); b.querySelector(".sel-next").click(); return s }).join(" · ")`)
    await js('window.__settings.frameCap = 60')
    check(/^((\d+ fps|display rate)( · |$)){5}$/.test(rates), `the frame rate row reads "${rates}"`)
    console.log(`   frame rate row: ${rates}`)
    // The chart is a sub-page (owner, 2026-10-20): hidden on settings, opened by "bindings", Esc steps back.
    // offsetParent, not display: the chart's own display never changes, its page's does.
    const seen = (id) => js(`document.getElementById("${id}").offsetParent !== null`)
    check(!await seen('cs-bindings'), 'the binding chart shows on the settings page itself')
    await js('document.getElementById("mm-bindings").click()')
    check(await seen('cs-bindings') && !await seen('mm-settings-back'), 'bindings did not open its own page')
    await tap('Escape')
    check(await until(async () => !await seen('cs-bindings') && await seen('mm-settings-back'), 1000), 'Esc did not step back from bindings to settings')
    // FEAT-41 (owner, 2026-10-19): the world preset and the gearbox are pre-game only — never in here.
    check(await js('!document.querySelector("#mm-settings-panel [data-key=gearbox], #mm-settings-panel [data-key=worldPreset]")'),
      'the in-game settings page offers a pre-game choice (gearbox / difficulty)')
    await tap('Escape')
    check(!await shown('mm-settings-panel') && await shown('pm-resume'), 'Esc did not step back to the pause list')
    await tap('Escape')
    check(await until(async () => !await shown('pause-menu'), 1000), 'Esc did not resume')
  }],
  ['lab', async () => {
    await js('document.getElementById("pm-lab").click()')
    await simFor(3)
    check(await js('document.getElementById("pm-lab").textContent') === 'exit testing lab', 'lab did not enter')
    const a = await car(); await simFor(1); const b = await car()
    check(Math.abs(b.y - a.y) < 0.05 && b.y > -1 && b.y < 3, `truck not resting on the lab slab: y ${a.y.toFixed(2)} → ${b.y.toFixed(2)}`)
    // BUG-224: autoDrive left the truck ~150 m from its last seat, so leaving the lab re-seats it behind a network build.
    // While that build ran the sim used to step the truck at the LAB's pose against the real ground (~200 m above it):
    // launched at ~400 m/s, 142 km up, and the engine world it left behind sent the next seat (mom's, in `camp`) NaN.
    // Every frame from the click on, the truck must stay finite and at rest.
    await js(`(() => { window.__b224 = { n: 0, vMax: 0, bad: false }; const t0 = performance.now()
      const f = () => { const v = window.__vs, s = v.velocity.length(), b = window.__b224
        b.n++; b.vMax = Math.max(b.vMax, s); if (![s, v.position.x, v.position.y, v.position.z, ...v.strutComp].every(Number.isFinite)) b.bad = true
        if (performance.now() - t0 < 3000) requestAnimationFrame(f) }
      requestAnimationFrame(f) })()`)
    await js('document.getElementById("pm-lab").click()')
    check(await js('document.getElementById("pm-lab").textContent') === 'testing lab', 'lab did not exit')
    await sleep(3000)
    const b224 = await js('window.__b224')
    check(b224.n > 10 && !b224.bad && b224.vMax < 5, `leaving the lab threw the truck (BUG-224): ${JSON.stringify(b224)}`)
    const c = await car()
    check(c.y > await js(`window.terrain(${c.x}, ${c.z})`) - 1, `truck under the world after leaving the lab: y ${c.y.toFixed(1)}`)
  }],
  ['backtick', async () => {
    // R-13: one gate for the panel and the wireframes — they flip together, and flip back. Free roam: the panel is open
    // there (FEAT-43); storyLock below checks a story run keeps it shut.
    const st = () => js('[document.querySelector(".lil-gui.root").style.display === "none", window.__physWireframes.enabled]')
    const [h0, w0] = await st()
    await tap('`'); const [h1, w1] = await st()
    await tap('`'); const [h2, w2] = await st()
    check(h1 !== h0 && w1 !== w0, `backtick flipped panel ${h0}→${h1}, wireframes ${w0}→${w1} (must flip both)`)
    check(h2 === h0 && w2 === w0, 'second backtick did not restore the panel and wireframes')
  }],
  ['menuModes', async () => {
    // BUG-295: free roam's pause menu has no "story mode" row (the lab and scenarios keep it), and no hole in what is left.
    // BUG-296: the new-game page's mode row (button[data-key=gameMode]) sits at the same rect in every mode, at 1600x900 and
    // 1280x720, Small and Big. MENU_SHOTS=<dir> writes the two pictures. Runs after boot (free roam): SMOKE_STEPS=boot,menuModes.
    for (let i = 0; i < 4 && await js('document.getElementById("pause-menu").style.display !== "flex"'); i++) { await tap('Escape'); await sleep(300) }
    check(await js('document.getElementById("pause-menu").style.display === "flex"'), 'Esc did not pause')
    const rows = await js('[...document.querySelectorAll("#pause-menu button")].filter(b => b.checkVisibility()).map(b => b.id).join(" ")')
    check(rows === 'pm-resume pm-lab pm-howto pm-settings pm-menu', `free roam's pause menu shows "${rows}", want "pm-resume pm-lab pm-howto pm-settings pm-menu" (BUG-295: no pm-story; FEAT-395 how to)`)
    await js('document.getElementById("pm-menu").click()')
    await js('document.getElementById("mm-new").click()')
    const rect = () => js('(() => { const r = document.querySelector("button[data-key=gameMode]").getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(n => +n.toFixed(2)).join(",") })()')
    const modeName = () => js('document.querySelector("[data-key=gameMode] .sel-val").textContent.replace(/[◂▸]/g, "").trim()')
    const shotsDir = process.env.MENU_SHOTS
    if (shotsDir) mkdirSync(shotsDir, { recursive: true })
    for (const [w, h] of [[1600, 900], [1280, 720]]) {
      await client.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
      for (const sc of ['small', 'big']) {
        await js(`__applyUiScale(${sc === 'big' ? 140 : 100})`); await sleep(400)
        const seen = []
        for (let i = 0; i < 4; i++) {
          seen.push([await modeName(), await rect()])
          if (shotsDir && w === 1600 && sc === 'small' && i < 2) writeFileSync(`${shotsDir}/mainmenu-${seen[i][0].replace(/ /g, '-')}-1600.png`, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
          await js('document.querySelector("[data-key=gameMode] .sel-next").click()'); await sleep(150)
        }
        check(seen.length === 4 && seen.every(([, r]) => r === seen[0][1]), `mode row moves with the mode at ${w}x${h} ${sc}: ${JSON.stringify(seen)}`)
        console.log(`  menuModes ${w}x${h} ${sc}: ${seen.map(x => x[0]).join(' / ')} all at ${seen[0][1]}`)
      }
    }
    await client.cmd('Emulation.clearDeviceMetricsOverride')
    await js('__applyUiScale(100)')
  }],
  ['story', async () => {
    // FEAT-41: pm-story opens the run setup page (the seed modal is left with the refusal only).
    await js('document.getElementById("pm-story").click()')
    check(await js('document.getElementById("main-menu").classList.contains("setup")'), 'story did not open the setup page')
    // FEAT-147/170: every run opens on the firing. This flow HOLDS M to skip it — so no first-use card holds the
    // sim under the steps below; the 'opening' step at the end plays it. FEAT-184 (DEC-148): this browser has not played
    // before, so the skip asks for a confirmation first.
    await js('window.__settings.playedBefore = false')
    await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
    // Live = the loading stage is down, the run HUD is up and the region has POIs (__story is ?prof-only).
    const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
    check(await until(() => js(live), 45000, 250), 'story never went live (45 s × load): no run HUD / POIs, or the load stage stayed up')
    // FEAT-184 (DEC-152, DEC-155, DEC-159, DEC-299): the skip lands at 07:00 on day 1, 24 h after the
    // firing, no job in hand, parked at mom's where a played one ends (DEC-874) — then her two cards, Katie's call and Larry's (R-11).
    await skipOpening(true)
    check(await js('window.__settings.playedBefore') === true, 'skipping did not mark this browser as played before (FEAT-184)')
    const dlg = () => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"')
    const a = await js(`(() => { const q = window.__poi().list().find(q => q.type === 'momsHouse'), v = window.__vs.position
      return { d: Math.hypot(v.x - q.x, v.z - q.z), h: window.__day().clockH(), parked: window.__vs.parked } })()`)
    // BUG-135: on the road in front of it (25 m) — never on its pad.
    check(a.d < 25 && Math.abs(a.h - 7) < 0.1 && a.parked, `the skip is not parked at mom's at 07:00 on day 1: ${JSON.stringify(a)}`)
    // FEAT-173: fed from the run's start, with mom's three lunches.
    const food = await js('({ fed: window.__day().snapshot().fedUntilH - window.__day().clockH(), lunch: window.__inv.list().find(e => e.id === "packedLunch")?.n ?? 0 })')
    // BUG-289: the lunches come once, at the opening's end (after the clock's jump to free will), so none is held here to rot.
    check(food.fed > 0 && food.lunch === 0, `the skip is not fed, or holds lunches before the opening ends (FEAT-173, BUG-289): ${JSON.stringify(food)}`)
    check(await js('getComputedStyle(document.getElementById("skip-hint")).display === "none"'), 'the skip prompt outlived the skip')
    check(await until(dlg, 3000), 'no card after the skip (DEC-874: mom, then the calls)')
    const dlgText = () => js('document.getElementById("dialogue-panel").textContent')
    check(/slept on it/.test(await dlgText()), "mom's bridging line is not the first card")
    for (let i = 0; i < 8 && /slept on it|last paycheck|Ring ring ring/.test(await dlgText()); i++) { await tap('Enter'); await sleep(100) }   // DEC-354: Larry's call rings first
    // The owner's word stream (feat120-blip): a card fills a word at a time (the intro's 33 words take ~2.6 s);
    // a press fills it in place, the next turns it.
    const shown = () => js('[...document.querySelectorAll("#dlg-text span")].filter(w => !w.children.length && w.style.visibility !== "hidden").length')
    const all = () => js('[...document.querySelectorAll("#dlg-text span")].filter(w => !w.children.length).length')
    check(await shown() < await all(), `the intro card did not stream in (${await shown()} of ${await all()} words at once)`)
    { const l = await js('window.__inv.list().filter(e => /lunch/i.test(e.id)).map(e => e.id + ":" + e.n).join(",")')
      check(l === 'packedLunch:3', `BUG-289: the run does not open on exactly three fresh packed lunches: ${l}`) }
    await tap('Enter'); await sleep(150)
    check(await shown() === await all(), 'the first press did not fill the card')
    // FEAT-103: the camp's true compass direction — filled in, never the raw token. FEAT-403 (DEC-805): Katie's call names it
    // now, then Larry's; read the first two cards (fill, turn, fill).
    const intro0 = await dlgText()
    await tap('Enter'); await sleep(250); await tap('Enter'); await sleep(150)
    const intro = intro0 + ' ' + await dlgText()
    check(/expedition camp up at the old (north|south)?(east|west)? road/.test(intro) && !intro.includes('{dir}') && !intro.includes('[DIRECTION]'),
      `the intro does not name the camp's direction (or the fill turned the card): "${intro.slice(0, 120)}"`)
    for (let i = 0; i < 16 && await dlg(); i++) { await tap('Enter'); await sleep(250) }   // two presses a card: fill, turn
    check(!await dlg(), 'the intro cards did not close after 16 presses')
    // BUG-135 (owner, 2026-11-07: the skip parked the truck over mom's fire pit, "completely immobilized"): it drives off.
    await crank()
    if (await js('window.__vs.parked')) await tap(' ')
    const c0 = await car(); await hold('w', 5); const c1 = await car(), off = Math.hypot(c1.x - c0.x, c1.z - c0.z)
    check(off > 10, `the truck did not drive off from mom's: ${off.toFixed(1)} m in 5 s of throttle`)
    // BUG-205 follow-up: READOUT_SHOT=1 shoots the top readout with its longest realistic multi-drop line (the format
    // _renderMissionUI writes), the rank tile up, at both UI sizes, into wip/bugs-gfc/.
    if (process.env.READOUT_SHOT) {
      mkdirSync('wip/bugs-gfc', { recursive: true })
      for (const size of ['small', 'big']) {
        await js(`(() => { __applyUiScale(${size === 'big' ? 140 : 100}); const h = document.getElementById('mission-hud'); h.style.display = 'block'
          h.querySelector('.hud-text').textContent = '12.48 km (48.73 km) · stop 2 of 4: Hollis Feed and Seed · due in 6h 30m'
          document.getElementById('rank-timer').style.display = 'block' })()`)
        await frames(10, 300)
        writeFileSync(`wip/bugs-gfc/readout-${size}.png`, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
        console.log('  readout: ' + await js(`JSON.stringify(['mission-hud', 'rank-timer'].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return [id, Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom), getComputedStyle(document.getElementById(id)).display] }))`))
      }
    }
  }],
  ['demolition', async () => {
    const pois = 'window.__map2d()._getPois()'
    const vis = id => js(`document.getElementById("${id}").checkVisibility()`)
    // FEAT-326 (DEC-507): the camp lists no requisition lines any more, so the site code (FEAT-65's site, FEAT-187 halos,
    // FEAT-267 rank bar and tour, FEAT-320 distance line, BUG-212 tour on the map) is driven through a BOARD demolition job,
    // the way the save step takes its freight: a farm's or a work site's, wherever one is live. Then DEC-403: it pays its
    // base a share per target the moment each falls, quoted like a paper's money; past the deadline with targets standing it
    // ends on what the hits paid, no tip. (This step runs right after "story": the board's offers age with the day clock and the later steps use them up.)
    const dj = await js(`(() => { const b = window.__cargo().board, now = window.__day().clockH()
      for (const q of window.__map2d()._getPois()) {
        if (!q.jobs || q.hidden || q.drop || (q.park && !q.park.strip) || q.type === 'expeditionCamp') continue
        const o = b.offers(q.id, now).find(o => b.spec(o)?.family === 'demolition' && !b.spec(o).line)
        if (o) return { h: Math.atan2(-q.tx, -q.tz), id: o.id, type: q.type, ...${PAD_SEAT}(q) }
      }
      return null })()`)
    let took = false
    if (dj) {
      await seat(dj.x, dj.z, dj.h)
      await park(true)
      if (SHOP_TYPES.has(dj.type) && await until(() => vis('svc-screen'), 2000)) await js('document.querySelector("#svc-screen [data-act=jobs]")?.click()')
      if (await until(() => vis('mp-accept'), 2000)) {
        for (let i = 0; i < 8 && await js(`window.__mission().offer?.id !== ${JSON.stringify(dj.id)}`); i++) await js('document.getElementById("mp-next")?.click()')
        if (await js(`window.__mission().offer?.id === ${JSON.stringify(dj.id)} && !document.getElementById("mp-accept").disabled`)) {
          await js('document.getElementById("mp-accept").click()')
          took = !!await until(() => js('window.__site()?.mission === window.__mission().mission'), 5000)
        }
      }
    }
    if (!took) console.log('  demolition: no takeable board demolition offer in this region — the site code is not driven here')
    else {
      const n = await js('window.__mission().mission.targets.length')
      check(await js('window.__cargo().site?.length') === n && n > 2, `the board job's site does not stand from accept (${await js('window.__cargo().site?.length')} of ${n})`)
      // FEAT-320: on the way, short of the site, the job line reads the road distance to it; at the site, the count.
      const away = await js(`(() => { const m = window.__mission().mission, ts = window.__cargo().site
        const i = m.poly.findLastIndex((p, k) => k > 0 && ts.every(t => Math.hypot(p.x - t.x, p.z - t.z) > 400))
        if (i < 0 || i >= m.poly.length - 1) return null
        const a = m.poly[i], b = m.poly[i + 1]; return { x: a.x, z: a.z, h: Math.atan2(-(b.x - a.x), -(b.z - a.z)) } })()`)
      if (away) {
        await seat(away.x, away.z, away.h)
        const hud0 = 'document.getElementById("mission-hud").textContent'
        check(await until(() => js(`/^the .+, [\\d.,]+ (mi|ft)$/.test(${hud0})`), 6000), `FEAT-320: short of the site the job line reads "${await js(hud0)}"`)
        check(!await js('window.__site().arrived'), 'FEAT-320: the site latched arrived 400 m short of it')
        const clk = 'document.getElementById("job-promise").textContent'
        check(await until(() => js(`/starts at first hit/.test(${clk})`), 3000) && !await vis('rank-timer'), `DEC-827: on the drive in the clock row reads "${await js(clk)}"`)
      } else console.log('  demolition: no route point 400 m short of the site — FEAT-320\'s distance line not exercised')
      // Seat on the route's centerline beside the first target: within onM its targets become bodies.
      const at = await js(`(() => { const m = window.__mission().mission, t = window.__cargo().site[0]
        let bi = 0, bd = Infinity
        m.poly.forEach((p, i) => { const d = Math.hypot(p.x - t.x, p.z - t.z); if (d < bd) { bd = d; bi = i } })
        const a = m.poly[Math.max(0, bi - 1)], b = m.poly[Math.min(m.poly.length - 1, bi + 1)]
        return { x: m.poly[bi].x, z: m.poly[bi].z, h: Math.atan2(-(b.x - a.x), -(b.z - a.z)) } })()`)
      await seat(at.x, at.z, at.h)
      const bodies = 'window.__cargo().site.filter(t => t.body != null)'
      check(await until(() => js(`${bodies}.length > 0`), 3000), 'no target near the truck became a body')
      // FEAT-187: beside the site, a cluster's paper-style halo is lit, and the GPS draws no destination circle in the road.
      check(await until(() => js('window.__site().halos?.some(h => h.ring.visible)'), 2000), 'no cluster halo lit beside the site (FEAT-187)')
      check(await js('window.__gps()?.noRing === true'), `the demolition GPS route still carries a destination circle (FEAT-187): ${await js('JSON.stringify(Object.keys(window.__gps() ?? {}))')}`)
      // BUG-212: the map draws the GPS's tour from the truck (the guide's re-plan), never the job's planned route.
      check(await until(() => js('!!window.__site()?.guide.tour && window.__map2d()._getMission()?.poly === window.__site().guide.tour.poly'), 4000),
        'BUG-212: the demolition map line is not the GPS tour')
      await sleep(2000)
      const awake = await js(`${bodies}.filter(t => window.__physicsEngine.isAwake(t.body)).length`)
      check(awake === 0 && await js('window.__cargo().site.every(t => !t.smashed)'), `untouched targets did not stay asleep and standing: ${awake} awake`)
      const w0 = await js('window.__econ.money')
      // Kick one: the engine wakes it, it moves, the poll latches it smashed and pays its share (DEC-403).
      await js(`(() => { const t = ${bodies}[0], p = new (window.__vs.position.constructor)(), q = new (window.__vs.quaternion.constructor)()
        window.__physicsEngine.getTransform(t.body, p, q); window.__physicsEngine.applyImpulse(t.body, { x: 200, y: 100, z: 0 }, p) })()`)
      check(await until(() => js('window.__cargo().site.filter(t => t.smashed).length === 1'), 3000), 'a kicked target did not count smashed')
      // FEAT-267 (DEC-399): the job line counts the site like the paper round ("1 / N smashed"); no hit window.
      const hud = 'document.getElementById("mission-hud").textContent'
      check(await until(() => js(`/1 \\/ \\d+ smashed/.test(${hud})`), 2000), `the job line does not count it: "${await js(hud)}"`)
      check(!/within/.test(await js(hud)), `the job line still shows a hit window: "${await js(hud)}"`)
      check(await until(() => js(`window.__econ.money > ${w0}`), 2000), 'DEC-403: a board demolition target fell and paid nothing')
      const w1 = await js('window.__econ.money'), share = Math.round((w1 - w0) * 100) / 100
      // Arrive with the rest standing: nothing settles, the rank bar shows (a hurried job), and the GPS leg goes BACK to a
      // cluster still standing — the remaining tour from the truck (paper-route.js planGuideJob, re-planned every tourS).
      const end = await js('(() => { const m = window.__mission().mission, a = m.poly.at(-2), b = m.poly.at(-1); return { x: b.x, z: b.z, h: Math.atan2(-(b.x - a.x), -(b.z - a.z)), fx: b.x - a.x, fz: b.z - a.z } })()')
      await seat(end.x, end.z, end.h)
      const legEnd = '(s => s.guide?.leg?.customers?.[0])(window.__site())'
      const behind = `(c => c && (c.x - ${end.x}) * ${end.fx} + (c.z - ${end.z}) * ${end.fz} < 0 && c.members.some(i => !window.__site().targets[i].smashed))(${legEnd})`
      check(await until(() => js(`${behind} && window.__site().gps === window.__site().guide.leg`), 4000),
        `past the end the GPS leg does not turn back to a standing cluster: ${await js(`JSON.stringify(${legEnd} && { x: ${legEnd}.x, z: ${legEnd}.z, members: ${legEnd}.members })`)}`)
      check(await js('window.__site().gps?.noRing === true'), 'the demolition GPS leg carries a destination circle (FEAT-187)')
      check(await js('window.__mission().state') === 'running', `arriving with targets standing settled the job: ${await js('window.__mission().state')}`)
      check(await until(() => js('document.getElementById("rank-timer").checkVisibility()'), 3000), 'no rank bar on the demolition job at its site (DEC-399: hurried)')
      // BUG-204 / FEAT-342: the alerts row ("Wrong way") never sits on the job stack (bottom left in the Roamer HUD), with a fragile load's bars added too.
      const clash = () => js(`(() => { const s = document.getElementById('job-stack').getBoundingClientRect(), w = document.getElementById('machine-word').getBoundingClientRect()
        return w.top < s.bottom && s.top < w.bottom && w.left < s.right && s.left < w.right ? Math.round(s.bottom) + ' / ' + Math.round(w.top) : '' })()`)
      const c204 = [await clash()]
      await js(`document.head.appendChild(Object.assign(document.createElement('style'), { id: 'bug204', textContent: '#job-g { display: flex !important }' }))`)
      await frames(4, 60); c204.push(await clash()); await js(`document.getElementById('bug204').remove()`)
      check(c204.every(c => !c), `the alerts row sits on the job stack (stack bottom / alert top, rank only then + fragile bars): ${JSON.stringify(c204)}`)
      // DEC-403: the second target pays and its hit is quoted; the deadline then passes with the rest standing.
      await js('window.__site().targets.find(t => !t.smashed).smashed = true')
      check(await until(() => js(`window.__econ.money > ${w1}`), 2000), 'DEC-403: the second target paid nothing')
      const ro = 'document.getElementById("throw-readout")'
      check(await until(() => js(`/smashed .*\\+\\$/.test(${ro}.textContent) && ${ro}.checkVisibility()`), 1000),
        `DEC-403: the hit's pay is not quoted: "${await js(`${ro}.textContent`)}"`)
      const w2 = await js('window.__econ.money')
      // (Pulled to now, not slept to: the deadline is hours of game clock, and a skip that long crashes the driver.)
      await js('window.__mission().mission.dueH = window.__day().clockH()')
      check(await until(() => js('window.__mission().mission.expired'), 2000), 'the board demolition job did not expire at its deadline')
      await js('(t => t && (t.smashed = true))(window.__site()?.targets.find(t => !t.smashed))')
      await sleep(400)
      check(await js('window.__econ.money') === w2, 'DEC-403: a target felled past the deadline paid')
      await park(true)
      await js('document.getElementById("job-cancel").click()')
      check(await until(() => js('window.__mission().result?.expired'), 2000), 'signing off the expired demolition job did not end it')
      const txt = await js('document.getElementById("mp-body").textContent')
      check(/no tip/.test(txt) && +(/Smashed\s*(\d+) \/ /.exec(txt)?.[1] ?? 0) >= 2 && txt.includes('$' + (w2 - w0).toFixed(2)) && await js('window.__econ.money') === w2,
        `DEC-403: the expired card does not keep the paid shares: "${txt}" (wallet $${w0} → $${await js('window.__econ.money')})`)
      console.log(`  demolition: board job ${dj.id} (${dj.type}), ${n} targets, $${share} a share, expired on 2 down: "${txt}"`)
      await js('document.getElementById("mp-accept").click()')
      await tap(' ')
      await sleep(300)
    }
  }],
  ['runlog', async () => {
    // FEAT-242 (DEC-358): the run logger, switched on mid-run by its dev handle. The download is intercepted (the anchor
    // click is stubbed, so nothing lands in Downloads): an oil change checked out at the auto shop and a night's sleep
    // must both be in the ONE file "Save log now" downloads (BUG-199: nothing downloads per day), with the header and the 1 s route samples around them.
    await js(`(() => { const A = HTMLAnchorElement.prototype; window.__rlClick = A.click; window.__rlSaved = []
      A.click = function () { if (this.download?.startsWith('autos-run-')) window.__rlSaved.push({ name: this.download, href: this.href }); else window.__rlClick.call(this) } })()`)
    check(await js('window.__runLog.on && window.__runLog.enabled'), 'runlog: a story run is not logging with no toggle touched (DEC-481)')
    const p = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'autoShop' && !q.hidden)
      return q ? { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } : null })()`)
    check(p, 'runlog: no auto shop in this region')
    await seat(p.x, p.z, p.h)
    await simFor(2)
    await park(true)
    const open = () => js('document.getElementById("svc-screen").checkVisibility()')
    check(await until(open, 2000), 'runlog: parking at the auto shop opened no service screen')
    await js(SHOP_IN)   // FEAT-394: with offers up, the card opens on the Shop / Jobs chooser; step into the shelf
    // FEAT-431 (DEC-970): with every slot taken, a tire fitted from the shelf leaves the old one nowhere to go: check out is off and
    // says why; sold from its cart line, it opens. SHOP_ROOM_SHOTS=<dir> writes the two pictures.
    {
      const q = (s) => `document.querySelector('#svc-screen ${s}')`, dir = process.env.SHOP_ROOM_SHOTS
      const pic = async (n) => { if (!dir) return; mkdirSync(dir, { recursive: true }); await sleep(600)
        writeFileSync(`${dir}/${n}.png`, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
      const n0 = await js('window.__inv.slotsUsed()'), money = await js('window.__econ.money')
      await js(`(() => { const v = window.__inv; window.__econ.money = 60; while (v.slotsUsed() < v.slotCap()) v.grant('spareTire', 1, { cond: 0.5 }, 'smoke') })()`)
      await js(q('[data-tab=shop]') + '.click()')
      await js(q('[data-act=node][data-item=tireStandard]') + '.click()')
      await js(q('[data-act=buy][data-socket=tireFL]') + '.click()')
      const foot = () => js(q('.sv-foot') + '.textContent'), shut = () => js(q('[data-act=checkout]') + '.disabled')
      check(await shut() && /No room in inventory: .+\. Sell a part or take something out of the cart\./.test(await foot()), `FEAT-431: a full inventory's tire swap can check out, or says nothing: "${await foot()}"`)
      await pic('no-room')
      await js(q('.sv-warn + [data-act=sellOff]') + '.click()')
      check(!await shut() && !/No room/.test(await foot()), `FEAT-431: the old tire sold, check out is still shut: "${await foot()}"`)
      await pic('room-made')
      await js(q('[data-act=discard]') + '.click()')
      check(await js('window.__inv.slotsUsed() === window.__inv.slotCap() && !window.__inv.pending()'), 'FEAT-431: the cart discarded, the inventory is not as it was')
      await js(`(() => { const v = window.__inv; while (v.slotsUsed() > ${n0}) v.take(v.slotsUsed() - 1); window.__econ.money = ${money} })()`)
    }
    // The oil change's button sits deep in the Maintenance tree; the screen handles clicks by delegation, so a button
    // carrying its data-act is the same press.
    await js(`(() => { window.__damage.set('oil', 0.5); window.__econ.money = 500
      const b = document.createElement('button'); b.dataset.act = 'oil'; document.getElementById('svc-screen').appendChild(b); b.click(); b.remove() })()`)
    check(await until(() => js('[...document.querySelectorAll("#energy-meter .sc-ghost")].every(g => g.checkVisibility())'), 2000), 'FEAT-372: the energy and hunger ghost pointers show with a job in the cart')
    await js('document.querySelector("#svc-screen [data-act=checkout]")?.click()')
    check(await js('window.__econ.money') < 500, 'runlog: the oil change did not check out')
    await tap('Escape')
    await until(async () => !await open(), 2000)
    await js('window.__day().sleep(8, 0.5)')
    check(await js('window.__rlSaved.length') === 0, 'runlog: something downloaded before the save button was pressed')
    await js('void window.__runLog.saveNow()')   // async (IndexedDB): wait for its one download
    await until(() => js('window.__rlSaved.length > 0'), 3000)
    const saved = await js('window.__rlSaved.map(s => s.name)')
    check(saved.length === 1 && /^autos-run-6-[\dT-]+Z\.jsonl$/.test(saved[0]), `runlog: the files downloaded are ${JSON.stringify(saved)}`)
    await js('void (window.__rlText = null, Promise.all(window.__rlSaved.map(s => fetch(s.href).then(r => r.text()))).then(t => { window.__rlText = t.join("") }))')
    check(await until(() => js('window.__rlText !== null'), 3000), 'runlog: the downloaded file could not be read back')
    const got = await js(`(() => { const ev = window.__rlText.trim().split('\\n').map(l => JSON.parse(l))
      const by = (e) => ev.filter(x => x.e === e)
      return { n: ev.length, runStart: by('runStart').length, header: by('header').length, route: by('route').length, buy: by('purchase').map(x => x.lines.map(l => l.label).join()),
        sleep: by('sleep').map(x => x.hours), stamped: ev.filter(x => x.e !== 'part').every(x => x.day != null && x.pos?.length === 3) } })()`)
    check(got.runStart >= 1 && got.header === 0 && got.route >= 2 && got.buy.includes('Oil change') && got.sleep.includes(8) && got.stamped,
      `runlog: the log is missing its header, route samples, the purchase or the sleep: ${JSON.stringify(got)}`)
    // The real one-file log through tools/run-log-summary.mjs (BUG-199's header handling x FEAT-69's SHOP TIME block).
    const { events, bad } = parseLines(await js('window.__rlText')), rep = report(summarize(events), bad)
    check(!bad && /Oil change/.test(rep) && /SHOP TIME[^\n]*\n  day \d+: maintenance (?!0\.00)/.test(rep), `runlog: the summary of the real log lacks the oil change or its shop time:\n${rep}`)
    // FEAT-376 (DEC-659): "Save log now" keeps the parts (the end file stays whole), a save & exit downloads nothing (no step leaves the run; main.js has no download call there), the run's end downloads the whole run once and clears it.
    check(await js('window.__runLog.stored') !== 'nothing stored', 'runlog: "Save log now" emptied the store (FEAT-376: only the run end clears it)')
    const series = await js('window.__runLog.series()')
    check(/^[\dT-]+Z\|6$/.test(series), `runlog: the run's series key is ${series}`)
    await js('window.__autosave(); void 0')
    check(await js('JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /run/i.test(k) && localStorage.getItem(k).includes("\\"runLog\\""))) ?? "{}")?.data?.runLog') === series, 'runlog: the save does not name the log series')
    await js('void window.__runLog.saveNow(true)')
    await until(() => js('window.__rlSaved.length > 1'), 3000)
    check(await until(() => js("window.__runLog.stored === 'nothing stored'"), 5000), 'runlog: the run-end download did not clear the store')   // the clear is async (IndexedDB)
    await js('HTMLAnchorElement.prototype.click = window.__rlClick; delete window.__rlSaved; delete window.__rlText')
  }],
  ['camp', async () => {
    // Mom's doorstep is the one camp face reachable without a zone hunt: pull the brake there (FEAT-318: in her strip).
    const p = await js(`(() => { const m = window.__map2d()._getPois().find(q => q.type === 'momsHouse'); if (!m) return null
      return { h: Math.atan2(-m.tx, -m.tz), ...${PAD_SEAT}(m) } })()`)
    check(p, "no mom's house in the region")
    await seat(p.x, p.z, p.h)
    const panel = () => js('getComputedStyle(document.getElementById("camp-panel")).display !== "none"')
    if (await js('window.__vs.parked')) { await tap(' '); await sleep(400) }   // a teleport seats latched
    await tap(' ')
    check(await until(panel, 2000), "parking at mom's opened no camp panel")
    // FEAT-245: her menu has an inventory button; it opens the inventory, and closing it leaves her menu up.
    mkdirSync('wip/small-1117', { recursive: true })
    const shot = async (n) => writeFileSync(`wip/small-1117/${n}.png`, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
    await sleep(500); await shot('moms-menu')
    check(await js('getComputedStyle(document.getElementById("cp-item")).display !== "none"'), "mom's menu has no inventory button (FEAT-245)")
    await js('document.getElementById("cp-item").click()')
    check(await until(() => js('document.getElementById("inv-screen").classList.contains("open")'), 2000), "mom's inventory button opened no inventory")
    await tap('Tab')
    check(await until(() => js('!document.getElementById("inv-screen").classList.contains("open")'), 2000) && await panel(), "closing the inventory did not return to mom's menu")
    const clock = () => js('document.querySelector("#run-hud .rh-clock").textContent')
    const h0 = await clock(); await sleep(3000)
    check(await clock() === h0, `clock ran while at mom's (FEAT-118 hold): ${h0} → ${await clock()}`)
    await tap('r')   // R-12: R closes the camp before the re-seat
    check(await until(async () => !await panel(), 2000), 'R left the camp panel up')
    // FEAT-194 part 3: the re-seat latches the parking brake, and no time passes while it is latched.
    check(await js('window.__vs.parked'), 'the re-seat after R did not latch the parking brake')
    const h1 = await clock(); await simFor(3)
    check(await clock() === h1, `clock ran with the parking brake latched (FEAT-194): ${h1} → ${await clock()}`)
    await tap(' '); await simFor(3)
    check(await clock() !== h1, 'clock did not resume after R closed the camp and the brake was released')

    // The truck (owner, 2026-10-19): Z always opens the card, and the brake sleeps you in the cab
    // anywhere — straight to the truck face off camping ground, via "sleep in the truck" on a site.
    // q: a centerline point 300 m from mom's, and off: 9 m out to its side — past the 5 m ribbon and the
    // 2.5 m shoulder (owner, 2026-10-20: the cab needs the truck's center off the ribbon).
    const q = await js(`(() => { const m = window.__map2d()._getPois().find(q => q.type === 'momsHouse')
      for (const e of window.__roadSys()._network.values()) for (let i = 0; i + 1 < e.points.length; i++) {
        const q = e.points[i], n = e.points[i + 1]
        if (Math.hypot(q.x - m.x, q.z - m.z) < 300) continue
        const tx = n.x - q.x, tz = n.z - q.z, l = Math.hypot(tx, tz) || 1
        return { x: q.x, z: q.z, ox: q.x + tz / l * 9, oz: q.z - tx / l * 9 } }
      return null })()`)
    check(q, "no road point 300 m from mom's house")
    await seat(q.x, q.z, 0)
    await tap('z')
    const card = () => js('getComputedStyle(document.getElementById("camp-prompt")).display !== "none" && document.getElementById("camp-prompt-text").textContent')
    const text = await until(card, 2000)
    check(text, 'Z opened no camp card')
    if (await js('window.__vs.parked')) { await tap(' '); await sleep(400) }
    await tap(' ')
    await sleep(600)
    if (await panel()) {   // a campable site beside the road: its truck fallback must refuse on the ribbon
      check(await js('document.getElementById("cp-truck").disabled'), 'on the ribbon, the site card still offered the truck')
      await js('document.getElementById("cp-cancel").click()')
    } else check(text.includes('park on the shoulder'), `on the ribbon the card does not say "park on the shoulder" ("${text}")`)
    await seat(q.ox, q.oz, 0)
    const text2 = await until(card, 2000)
    if (await js('window.__vs.parked')) { await tap(' '); await sleep(400) }
    await js('window.__inv.grant("breakfastBurrito")'); await sleep(200)   // food in the bag for the sleep-card check below (FEAT-310 / DEC-479); an inventory change with the card up made Z flaky
    await tap(' ')
    check(await until(panel, 2000), `parking off the ribbon with the card up ("${text2}") opened no camp panel`)
    const title = () => js('document.getElementById("cp-title").textContent')
    if (await title() === 'camp') await js('document.getElementById("cp-truck").click()')
    check(await title() === 'sleep in the truck', `no truck face (title "${await title()}")`)
    await js('document.getElementById("cp-sleep").click()')
    check(await js('document.getElementById("cp-body").textContent.includes("campsites provide more rest")'),
      'the truck sleep face is missing its disclaimer')
    // FEAT-310 (DEC-479): the sleep card does not warn about spoiling food (a fresh breakfast burrito keeps 8 h; sleep 10).
    await js('document.getElementById("cp-hours").value = "10"; document.getElementById("cp-hours").dispatchEvent(new Event("input"))')
    await sleep(300)
    check(!await js('/spoils in/.test(document.getElementById("cp-energy-text").textContent)'), 'FEAT-310: the sleep card warned about spoiling food')
    await js('document.getElementById("cp-hours").value = "6"; document.getElementById("cp-hours").dispatchEvent(new Event("input"))')
    if (process.env.NOTES1121_SHOTS) { mkdirSync('wip/notes-1121', { recursive: true })
      writeFileSync('wip/notes-1121/sleep.png', Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
    await js('document.getElementById("cp-sleep-back").click()')
    // Owner, 2026-10-27: an unmade card keeps the tent up and lit, and Z there closes the card and
    // calls the hunt off — so later parks open nothing.
    const lit = () => js('document.getElementById("camp-row").style.display === "flex" && document.getElementById("camp-icon").classList.contains("on")')
    check(await until(lit, 1000), 'the tent is not up and lit beside the truck face')
    await sleep(500)
    await tap('z')
    check(await until(async () => !await panel(), 2000), 'Z did not close the truck face')
    check(!await lit(), 'Z closed the truck face but left the hunt on')
    await js('window.__inv.consume("breakfastBurrito")')
    // BUG-142 (owner, 2026-11-07: "Camping menu should default to off when you break camp"): "leave", the break-camp
    // button, calls the hunt off too. Armed again while parked, the truck face opens at once (BUG-95).
    await tap('z')
    check(await until(panel, 2000), 'Z while parked did not reopen the truck face')
    await js('document.getElementById("cp-break").click()')
    check(await until(async () => !await panel(), 2000), '"leave" did not close the truck face')
    check(!await lit(), 'breaking camp left the hunt on (BUG-142)')
  }],
  ['campCard', async () => {
    // FEAT-308 (DEC-451): with the hunt on, above the prompt speed the card says whether this is a camping area, and
    // only in one asks to slow down. Driven on a road stretch inside a zone and one clear of every zone.
    // CAMP_SHOTS=1 also takes the owner's look (wip/camp-1119/): those two at speed, slowed in a zone on a site, and
    // FEAT-309's two-sided search: two spots where the site lands across the road from the truck.
    const s = await js(`(() => { const cs = window.__campSys(), pois = window.__poi().list()
      const clearOfPois = (q) => pois.every(p => Math.hypot(p.x - q.x, p.z - q.z) > 120)
      const far = (q) => !cs.zoneAt(q.x, q.z)
      let inZ = null, outZ = null
      for (const e of window.__roadSys()._network.values()) {
        const p = e.points
        for (let i = 0; i + 1 < p.length && !(inZ && outZ); i++) {
          let j = i, d = 0; while (j + 1 < p.length && d < 90) { d += Math.hypot(p[j + 1].x - p[j].x, p[j + 1].z - p[j].z); j++ }
          if (d < 90) break
          const run = p.slice(i, j + 1); if (!run.every(clearOfPois)) continue
          const tx = p[i + 1].x - p[i].x, tz = p[i + 1].z - p[i].z, h = Math.atan2(-tx, -tz)
          if (!inZ && run.every(q => cs.zoneAt(q.x, q.z))) inZ = { x: p[i].x, z: p[i].z, h }
          if (!outZ && run.every(far)) outZ = { x: p[i].x, z: p[i].z, h }
        }
      }
      return { inZ, outZ } })()`)
    check(s.inZ && s.outZ, `no 90 m road stretch inside a camp zone and one clear of them: ${JSON.stringify(s)}`)
    if (!s.inZ || !s.outZ) return
    const SHOTS = !!process.env.CAMP_SHOTS, DIR = 'wip/camp-1119'
    if (SHOTS) mkdirSync(DIR, { recursive: true })
    const snap = async (name, caption) => {
      if (!SHOTS) return
      await js(`(() => { let c = document.getElementById('__cap'); if (!c) { c = document.createElement('div'); c.id = '__cap'; document.body.appendChild(c) }
        c.style.cssText = 'position:fixed;left:0;top:0;right:0;padding:10px 16px;background:rgba(0,0,0,0.75);color:#fff;font:16px monospace;z-index:99999'
        c.textContent = ${JSON.stringify(caption)} })()`)
      await frames(4, 120)
      writeFileSync(`${DIR}/${name}.png`, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
      await js(`document.getElementById('__cap')?.remove()`)
    }
    const text = () => js('getComputedStyle(document.getElementById("camp-prompt")).display !== "none" && document.getElementById("camp-prompt-text").textContent')
    const kph = () => js('window.__vs.velocity.length() * 3.6')
    const atSpeed = async (q, name, label) => {
      await seat(q.x, q.z, q.h)
      await crank()
      if (!await js('document.getElementById("camp-icon").classList.contains("on")')) await tap('z')
      if (await js('window.__vs.parked')) await tap(' ')   // a teleport seats latched
      await key('w', true)
      const fast = await untilSim(async () => await kph() > 26, 15)
      await sleep(400)   // the 10 Hz poll
      const t = await text()
      await snap(name, `${label}: ${(await kph()).toFixed(0)} km/h, card "${t}"`)
      await key('w', false)
      check(fast, `${label}: the truck never passed 26 km/h`)
      return t
    }
    const tIn = await atSpeed(s.inZ, '1-fast-in-zone', 'FEAT-308 in a camping area at speed')
    check(tIn && tIn.includes('camping area') && tIn.includes('slow down'), `in a camping area at speed the card does not ask to slow down: "${tIn}"`)
    const tOut = await atSpeed(s.outZ, '2-fast-no-zone', 'FEAT-308 outside every camping area at speed')
    check(tOut === 'no camping here', `outside the camping areas at speed the card is not "no camping here": "${tOut}"`)
    if (SHOTS) {
      // Truck spots in its own lane (3 m off the centerline) inside zones, each side: the first with a good site on its
      // own side (slowed, from the chase cam), then two ≥ 300 m apart whose site is across the road (FEAT-309), from above.
      const spots = await js(`(() => { const cs = window.__campSys(), pois = window.__poi().list(), P = cs._P(), reach = cs.reachM()
        let slow = null; const across = [], tm = { one: 0, two: 0, n: 0 }
        for (const e of window.__roadSys()._network.values()) for (let i = 0; i + 1 < e.points.length; i += 3) {
          const q = e.points[i], n = e.points[i + 1]
          if (!cs.zoneAt(q.x, q.z) || pois.some(p => Math.hypot(p.x - q.x, p.z - q.z) < 120)) continue
          const tx = n.x - q.x, tz = n.z - q.z, l = Math.hypot(tx, tz) || 1
          for (const sd of [1, -1]) {
            const x = q.x + tz / l * 3 * sd, z = q.z - tx / l * 3 * sd
            cs._eval = null; let t = performance.now(); const ev = cs.evaluate(x, z); tm.two += performance.now() - t
            const nr = cs.nearRoadInfo(x, z); t = performance.now(); cs._gradeSide(nr, P, reach); tm.one += performance.now() - t; tm.n++
            if (!ev.flat || !ev.pad || ev.vibe < 0.3) continue
            const rec = { x, z, h: Math.atan2(-tx, -tz), px: ev.pad.x, pz: ev.pad.z, vibe: ev.vibe }
            if (!slow && ev.pad.nx * nr.nx + ev.pad.nz * nr.nz > 0) slow = rec
            if (ev.pad.nx * nr.nx + ev.pad.nz * nr.nz < 0 && across.every(a => Math.hypot(a.x - x, a.z - z) > 300)) {
              const own = cs._gradeSide(nr, P, reach)
              across.push({ ...rec, own: own.best ? +own.best.vibe.toFixed(2) : null })
            }
          }
          if (slow && across.length >= 2 && tm.n >= 60) return { slow, across, tm }
        }
        return { slow, across, tm } })()`)
      console.log(`  campCard: ms per grade in the page over ${spots.tm.n} spots: one ray ${(spots.tm.one / spots.tm.n).toFixed(2)}, both sides ${(spots.tm.two / spots.tm.n).toFixed(2)}`)
      check(spots.slow && spots.across.length >= 2, `CAMP_SHOTS: no slowed site or no two across-the-road sites: ${JSON.stringify(spots)}`)
      // Hunt off while seating (a teleport seats latched, and that park edge would open a card), brake off, hunt on.
      const seatHunting = async (a) => {
        if (await js('document.getElementById("camp-icon").classList.contains("on")')) await tap('z')
        await seat(a.x, a.z, a.h)
        if (await js('window.__vs.parked')) await tap(' ')
        await tap('z')
        await sleep(800)
      }
      if (spots.slow) {
        await seatHunting(spots.slow)
        await snap('3-slowed-in-zone', `FEAT-308 slowed in a camping area: card "${await text()}"`)
      }
      for (const [k, a] of spots.across.slice(0, 2).entries()) {
        await seatHunting(a)
        const t = await text()
        await js(`(() => { const p = window.__vs.position, mx = (p.x + ${a.px}) / 2, mz = (p.z + ${a.pz}) / 2
          const dx = Math.sin(${a.h}), dz = Math.cos(${a.h}), cx = mx + dx * 22, cz = mz + dz * 22, cy = p.y + 26
          window.__view(cx, cy, cz, Math.atan2(cx - mx, cz - mz), -Math.atan2(cy - p.y, 22)) })()`)
        await frames(20, 1500)
        await snap(`${4 + k}-across-${k + 1}`, `FEAT-309 site across the road: vibe ${a.vibe.toFixed(2)}; the truck's own side alone: ${a.own == null ? 'no site' : a.own.toFixed(2)}; card "${t}"`)
      }
    }
    await seat(s.outZ.x, s.outZ.z, s.outZ.h)   // a teleport drops the freecam
    if (await js('document.getElementById("camp-icon").classList.contains("on")')) await tap('z')
  }],
  ['boltons', async () => {
    // FEAT-204: the roof rack, bull bar and light bar fitted straight onto the truck (window.__parts, no shop, no
    // inventory row): each model in the scene and shown, the light bar's rack-mount model only with the rack (DEC-340,
    // swapped live both ways), the rack's +4 slots, the light bar's longer head beams on high beam only (DEC-373). Back to stock at
    // the end, lamps as found. The newRun step fits them too and checks a new run clears them. Runs after story:
    // SMOKE_STEPS=boot,story,boltons. FEAT204_SHOTS=1 also takes the day / night pictures into wip/feat-204-wire/
    // (it moves the run clock: run it on its own).
    const fit = (id) => js(`(window.__parts.fit('${id}'), true)`)
    const shown = (stem) => js(`(() => { let o = window.sky.scene.getObjectByName('mod:${stem}'); if (!o) return false
      for (; o; o = o.parent) if (!o.visible) return false; return true })()`)
    const models = ['mod-roof-rack', 'mod-bull-bar', 'mod-light-bar-rack', 'mod-light-bar-solo']
    const state = async () => { const r = {}; for (const m of models) r[m] = await shown(m); return JSON.stringify(r) }
    const want = async (on) => until(async () => { for (const m of models) if (await shown(m) !== on.includes(m)) return false; return true }, 8000)
    check(await js('window.__inv.slotCap()') === 8, 'the stock truck does not have 8 slots')
    await fit('lightBar')
    check(await want(['mod-light-bar-solo']), `the light bar alone does not show the solo bar: ${await state()}`)
    await fit('roofRack')
    check(await want(['mod-roof-rack', 'mod-light-bar-rack']), `rack + light bar do not show the rack-mount bar: ${await state()}`)
    await fit('bullBar')
    const all = ['mod-roof-rack', 'mod-light-bar-rack', 'mod-bull-bar']
    check(await want(all), `the three bolt-ons are not all shown: ${await state()}`)
    check(await js('window.__inv.slotCap()') === 12, `the roof rack did not raise the slot cap to 12 (${await js('window.__inv.slotCap()')})`)
    await fit('roofRackNone')
    check(await want(['mod-light-bar-solo', 'mod-bull-bar']), `the rack off did not swap back to the solo bar: ${await state()}`)
    check(await js('window.__inv.slotCap()') === 8, 'the rack off did not take its slots away')
    await fit('roofRack')
    check(await want(all), `the rack back on did not swap to the rack-mount bar: ${await state()}`)
    // The head spots (the two with a cookie map) reach headlightReach × their base range with the bar on.
    const heads = () => js(`JSON.stringify((() => { const r = []; window.sky.scene.traverse(o => { if (o.isSpotLight && o.map) r.push({ d: +o.distance.toFixed(1), on: o.intensity > 1e-4 }) }); return r })())`)
    const lit = async () => JSON.parse(await heads()).every(h => h.on)
    for (let i = 0; i < 3 && !await lit(); i++) { await tap('l'); await frames(3, 100) }
    // DEC-373 (FEAT-204): the bar burns on HIGH beam only. Low beam: the same range with or without it; high: × 1.47.
    const withAndWithout = async () => { const a = JSON.parse(await heads()); await fit('lightBarNone'); await frames(3, 100)
      const b = JSON.parse(await heads()); await fit('lightBar'); await frames(3, 100); return [a, b] }
    const reflectorsLit = () => js(`(() => { let n = 0; window.sky.scene.getObjectByName('mod:mod-light-bar-rack').traverse(o => { if (o.isMesh && /LightBarReflector/.test(o.material.name) && o.material.emissiveIntensity > 0) n++ }); return n > 0 })()`)
    const [lowBar, lowBare] = await withAndWithout()
    check(lowBar.length === 2 && lowBar.every((h, i) => h.on && h.d === lowBare[i].d), `the light bar changed the LOW beams (DEC-373: high only): ${JSON.stringify({ lowBar, lowBare })}`)
    check(!await reflectorsLit(), 'the light bar\'s reflectors burn on low beam (DEC-373: high only)')
    await tap('l'); await frames(3, 100)   // low → high
    const [barred, bare] = await withAndWithout()
    console.log(`  boltons: high-beam head spots with the bar ${JSON.stringify(barred)} · without ${JSON.stringify(bare)}`)
    check(barred.length === 2 && barred.every((h, i) => h.on && Math.abs(h.d / bare[i].d - 1.47) < 0.01), `the light bar did not lengthen the high beams: ${JSON.stringify({ barred, bare })}`)
    check(await reflectorsLit(), 'the light bar\'s reflectors are dark on high beam')
    await tap('l'); await frames(3, 100); await tap('l'); await frames(3, 100)   // high → off → low, as before the check
    if (process.env.FEAT204_SHOTS) {
      mkdirSync('wip/feat-204-wire', { recursive: true })
      const snap = async (f) => { await frames(20, 1500); writeFileSync(`wip/feat-204-wire/${f}`, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
      const toHour = (h) => js(`window.__day().advanceMinutes(Math.round((((${h} - window.__day().clockH()) % 24 + 24) % 24) * 60))`)
      // Front-left three-quarter view, 7 m out, eye 2.2 m up, aimed at the cab.
      const look = (side, back, up) => js(`(() => { const p = window.__vs.position, q = window.__vs.quaternion
        const r = (x, z) => { const c = 1 - 2 * (q.y * q.y + q.z * q.z), s = 2 * (q.x * q.z + q.w * q.y), c2 = 2 * (q.x * q.z - q.w * q.y), c3 = 1 - 2 * (q.x * q.x + q.y * q.y); return [x * c + z * s, x * c2 + z * c3] }
        const [ox, oz] = r(${side}, ${back}), cx = p.x + ox, cy = p.y + ${up}, cz = p.z + oz, dx = p.x - cx, dy = p.y + 0.4 - cy, dz = p.z - cz
        window.__view(cx, cy, cz, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))) })()`)
      for (let i = 0; i < 3 && await lit(); i++) { await tap('l'); await frames(3, 100) }
      await toHour(12); await look(4.5, -6, 2.4); await snap('day-front.png')
      await look(4.5, 5.5, 2.6); await snap('day-rear.png')
      await toHour(23)
      for (let i = 0; i < 3 && !await lit(); i++) { await tap('l'); await frames(3, 100) }
      await look(0, 9, 6); await snap('night-bar.png')
      await fit('lightBarNone'); await snap('night-nobar.png'); await fit('lightBar')
    }
    // FEAT-231 (DEC-352): the bed mat and the bedliner show in the bed only while owned; the liner covers the mat.
    // FEAT231_SHOTS=1 takes the pictures into wip/feat-231-looks/ (from above the bed).
    const bedShown = (n) => js(`(() => { let o = window.sky.scene.getObjectByName('${n}'); if (!o) return false
      for (; o; o = o.parent) if (!o.visible) return false; return true })()`)
    const bedLook = async (mat, liner, why) => check(await until(async () => await bedShown('bed-mat') === mat && await bedShown('bed-liner') === liner, 8000), why)
    const shot = async (f) => { if (!process.env.FEAT231_SHOTS) return; mkdirSync('wip/feat-231-looks', { recursive: true })
      await js(`(() => { const p = window.__vs.position, q = window.__vs.quaternion
        const c = 1 - 2 * (q.y * q.y + q.z * q.z), s = 2 * (q.x * q.z + q.w * q.y), c2 = 2 * (q.x * q.z - q.w * q.y), c3 = 1 - 2 * (q.x * q.x + q.y * q.y)
        const r = (x, z) => [x * c + z * s, x * c2 + z * c3], [ox, oz] = r(0, 3.4), cx = p.x + ox, cy = p.y + 2.6, cz = p.z + oz
        const [tx, tz] = r(0, 1.5), dx = p.x + tx - cx, dy = p.y + 0.1 - cy, dz = p.z + tz - cz
        window.__view(cx, cy, cz, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))) })()`)
      await frames(20, 1500); writeFileSync(`wip/feat-231-looks/${f}`, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
    await bedLook(false, false, 'a bare bed shows a mat or a liner'); await shot('bare.png')
    await js(`window.__inv.grant('rubberBedMat')`)
    await bedLook(true, false, 'the owned mat does not show alone'); await shot('mat.png')
    await js(`window.__inv.grant('bedliner')`)
    await bedLook(false, true, 'mat + liner owned does not show the liner alone (it covers the mat)'); await shot('liner.png')
    if (process.env.FEAT231_SHOTS) { await js(`(() => { const d = window.__debris, k = Object.keys(d._types).find(n => /barrel|drum|crate/i.test(n)) || Object.keys(d._types)[0]
        const p = window.__vs.position, q = window.__vs.quaternion, c = 1 - 2 * (q.y * q.y + q.z * q.z), s = 2 * (q.x * q.z + q.w * q.y), c2 = 2 * (q.x * q.z - q.w * q.y), c3 = 1 - 2 * (q.x * q.x + q.y * q.y)
        d.spawn(k, { x: p.x + 1.5 * s, y: p.y + 0.8, z: p.z + 1.5 * c3 }, { x: 0, y: 0, z: 0 }, { pinned: true, noDamage: true }) })()`); await frames(120, 1500); await shot('liner-load.png'); await js('window.__debris.clear()') }
    for (const id of ['rubberBedMat', 'bedliner']) await js(`window.__inv.consume('${id}')`)
    await bedLook(false, false, 'the mat / liner still show with neither owned')
    for (let i = 0; i < 3 && await lit(); i++) { await tap('l'); await frames(3, 100) }
    for (const id of ['roofRackNone', 'bullBarNone', 'lightBarNone']) await fit(id)
    check(await want([]), `stock again, yet a bolt-on still shows: ${await state()}`)
    check(await js('window.__inv.slotCap()') === 8 && await js('window.__openMenus().length') === 0, 'the step left the slot cap raised or a menu open')
  }],
  ['inventory', async () => {
    // FEAT-122 / FEAT-350: Tab opens it driving too (DEC-578; only eating works moving); Tab toggles the screen and Esc closes it. The grid draws every slot, and the run starts with
    // the Pack holding the bedroll.
    const open = () => js('document.getElementById("inv-screen").classList.contains("open")')
    check(await js('!!document.querySelector("#park-zone #inv-icon") && !!document.querySelector("#park-zone #dmg-icon")'),
      'inventory + damage icons are not both inside the park zone')
    if (await js('window.__vs.parked')) { await tap(' '); await sleep(400) }
    await tap('Tab'); await sleep(300)
    check(await open(), 'FEAT-350 (DEC-578): Tab did not open the inventory while not parked')
    check(await js('document.getElementById("park-zone").classList.contains("locked")'), 'park zone (the damage screen) not locked while unparked')
    check(await js('document.getElementById("inv-icon").classList.contains("ready")'), 'the inventory icon is not inked while unparked')
    // The window's own keys leave the drive keys alone: W still throttles with it open, a tool stays refused.
    await key('w', true); await sleep(400)
    check(await js('window.__vs.throttle') > 0.5, `W did not throttle with the inventory open: ${await js('window.__vs.throttle')}`)
    await key('w', false)
    await tap('Escape'); await sleep(200)
    check(!await open(), 'Esc left the inventory open (unparked)')
    await tap(' ')
    check(await until(() => js('window.__vs.parked'), 1000), 'Space did not park')
    await tap('Tab')
    check(await until(open, 1000), 'Tab opened no inventory screen while parked')
    const slots = await js('document.querySelectorAll("#inv-screen .is-grid .inv-slot").length')
    check(slots === 8, `grid shows ${slots} slots, want 8`)
    check(await js('document.querySelector("#inv-screen .inv-slot[data-slot=\'0\'] .sl-name")?.textContent') === 'Pack',
      'slot 1 does not hold the starting Pack')
    await tap('Tab')
    check(await until(async () => !await open(), 1000), 'second Tab left the inventory open')
    await tap('Tab'); await until(open, 1000)
    await tap('Escape')
    check(await until(async () => !await open(), 1000), 'Esc left the inventory open')
    // Parking at the spawn can open mom's camp face, which holds the truck — R closes it (R-12).
    const camp = () => js('getComputedStyle(document.getElementById("camp-panel")).display !== "none"')
    if (await camp()) { await tap('r'); check(await until(async () => !await camp(), 2000), 'R left the camp panel up') }
  }],
  ['freshBar', async () => {
    // FEAT-230 slice 2 / FEAT-310 (DEC-479): a chili dog's thumbnail reads the time until it spoils, as text, no bar, and the
    // time shortens as the clock runs (2 h of its 16: 16h 00m → 14h 00m). Runs after inventory: SMOKE_STEPS=boot,story,inventory,freshBar.
    // Leaves no row, no screen open, and the energy as it found it.
    const open = () => js('document.getElementById("inv-screen").classList.contains("open")')
    const wasParked = await js('window.__vs.parked')
    if (!wasParked) { await tap(' '); check(await until(() => js('window.__vs.parked'), 1000), 'Space did not park') }
    await js(`window.__inv.grant('chiliDog')`)
    await sleep(100)   // a fixed step: the fresh clock seats the new unit
    const tm = () => js(`(() => { const i = window.__inv.list().findIndex(r => r.id === 'chiliDog')
      const s = document.querySelector('#inv-screen .inv-slot[data-slot="' + i + '"]')
      return { t: s?.querySelector('.sl-spoil')?.textContent ?? null, bar: !!s?.querySelector('.sl-fresh') } })()`)
    await tap('Tab'); check(await until(open, 1000), 'Tab opened no inventory screen while parked')
    const b0 = await tm()
    check(b0.t && /^15h 5\dm$|^16h 00m$/.test(b0.t) && !b0.bar, `a new chili dog's thumbnail reads ${JSON.stringify(b0)}, not its ~16 h and no bar`)
    check(await js(`document.querySelector('#inv-screen .inv-slot[data-slot="0"] .sl-spoil') === null`), 'the Pack shows a spoil time')
    await tap('Escape'); await until(async () => !await open(), 1000)
    const e0 = await js('window.__day().energyH()')
    await js('window.__day().advanceMinutes(120)')
    await sleep(100)
    await tap('Tab'); await until(open, 1000)
    const b1 = await tm()
    check(b1.t && /^13h 5\dm$|^14h 0\dm$/.test(b1.t), `after 2 h the thumbnail reads "${b1.t}", not ~14 h`)
    await sleep(200)
    if (process.env.NOTES1121_SHOTS) { mkdirSync('wip/notes-1121', { recursive: true }); await js(`document.getElementById('inv-tip').style.display = 'none'`)
      writeFileSync('wip/notes-1121/inv.png', Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
    // FEAT-310 (DEC-449): the selected food's line reads its time to spoil — 14 h of the chili dog's 16 are left.
    const ci = await js(`window.__inv.list().findIndex(r => r.id === 'chiliDog')`)
    await js(`document.querySelector('#inv-screen .inv-slot[data-slot="${ci}"]').click()`)
    check(await until(() => js(`/spoils in 14h 0\\dm/.test(document.querySelector('#inv-screen .st-cond')?.textContent ?? '')`), 1500),
      `FEAT-310: the chili dog line reads "${await js(`document.querySelector('#inv-screen .st-cond')?.textContent`)}", not 14 h to spoil`)
    if (process.env.NOTES1119_SHOTS) { mkdirSync('wip/notes-1119b', { recursive: true }); await sleep(300)
      writeFileSync('wip/notes-1119b/timer.png', Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
    await tap('Escape')
    // FEAT-306 / FEAT-387 (DEC-680): past its 16 h the chili dog is not deleted: it becomes one more "Rotten food", which cannot be eaten.
    const rotN = () => js(`window.__inv.list().filter(r => r.id === 'rottenFood').reduce((k, r) => k + r.n, 0)`)
    const r0 = await rotN()
    await js(`window.__inv.amend(window.__inv.list().findIndex(r => r.id === 'chiliDog'), { ages: [15.9] })`)   // 0.1 h from its 16
    await js('window.__day().advanceMinutes(30)'); await sleep(200)
    check(await rotN() >= r0 + 1 && await js(`window.__inv.list().some(r => r.id === 'rottenFood' && r.name === 'Rotten food' && !r.usable) && !window.__inv.list().some(r => r.id === 'chiliDog')`),
      'FEAT-387: the spoiled chili dog did not become one more Rotten food in the inventory')
    await tap('Tab'); await until(open, 1000)
    const ri = await js(`window.__inv.list().findIndex(r => r.id === 'rottenFood')`)
    await js(`document.querySelector('#inv-screen .inv-slot[data-slot="${ri}"]').click()`); await sleep(300)
    await js(`document.getElementById('inv-tip').style.display = 'none'`)   // the pack's hover tip, left by the click
    if (process.env.NOTES1119_SHOTS) writeFileSync('wip/notes-1119b/rotten.png', Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
    await tap('Escape')
    check(await until(async () => !await open(), 1000), 'Esc left the inventory open')
    const r1 = await rotN()   // take back the chili dog's one unit of rot; any other food that rotted in the 30 min stays
    await js(`(() => { const i = window.__inv.list().findIndex(r => r.id === 'rottenFood'), n = window.__inv.list()[i].n
      if (n > 1) window.__inv.amend(i, { n: n - 1 }); else window.__inv.remove(i); window.__day().setEnergy(${e0}) })()`)
    check(!await js(`window.__inv.list().some(r => /chiliDog/i.test(r.id))`) && await rotN() === r1 - 1, 'the chili dog row (or its rot) is left behind')
    if (!wasParked) await tap(' ')
    const camp = () => js('getComputedStyle(document.getElementById("camp-panel")).display !== "none"')
    if (await camp()) { await tap('r'); check(await until(async () => !await camp(), 2000), 'R left the camp panel up') }
    console.log(`  freshBar: thumbnail time ${b0.t} → ${b1.t} after 2 h, no bar`)
  }],
  ['campGear', async () => {
    // FEAT-66: what is packed is what stands at camp. A pad at the truck, a packed tent → the tent
    // loads at its slot, beside the starter bedroll (ASSET-78); repacking while the camp is up re-dresses it (tent out, awning in); hiding
    // clears it. Leaves the inventory as it found it.
    const names = () => js('window.__campGear.root.children.filter(c => c.children.length).map(c => c.name).join()')
    const pack = (id) => js(`(() => { const i = window.__inv; i.grant('${id}'); return i.packItem(i.list().findIndex(r => r.id === '${id}')) })()`)
    const unpack = (id) => js(`(() => { const i = window.__inv; i.unpackItem(i.equippedIndex(), i.packed().indexOf('${id}'))
      return i.consume('${id}') })()`)   // not drop(): since FEAT-143 that lays it behind the tailgate
    check(await pack('tent'), 'the tent did not pack')
    await js(`(() => { const c = window.__car(); window.__campGear.show({ x: c.x, z: c.z, tx: 1, tz: 0, nx: 0, nz: 1 },
      window.__inv.packed(), () => c.y) })()`)
    check(await until(async () => await names() === 'model:bedroll,model:tent', 5000), `a packed tent is not at camp (got "${await names()}")`)
    check(await unpack('tent') && await pack('awning'), 'could not swap the tent for the awning')
    check(await until(async () => await names() === 'model:bedroll,model:awning', 5000), `repacking at camp did not re-dress it (got "${await names()}")`)
    await js('window.__campGear.hide()')
    check(await js('window.__campGear.root.children.length') === 0, 'hide left gear on the pad')
    check(await unpack('awning'), 'could not put the awning back')
    // FEAT-155: a camp up (the debug panel's shortcut runs the real _enterCampScene) hides the truck's gauge
    // cluster, and breaking it brings the cluster back.
    const cluster = () => js('getComputedStyle(document.getElementById("cluster")).display')
    await js(`[...document.querySelectorAll('.lil-gui .controller')].find(c => c.textContent.trim() === 'skip to camp dialogue')?.querySelector('button')?.click()`)
    const up = await js('document.body.classList.contains("camp-on")')
    if (up) check(await cluster() === 'none', `the gauge cluster shows at camp (${await cluster()})`)
    else console.log('  campGear: no pad at the truck for the camp shortcut — FEAT-155 check skipped')
    await js('document.getElementById("cp-break")?.click()')
    if (up) check(await until(async () => await cluster() !== 'none', 2000), 'breaking camp did not bring the gauge cluster back')
  }],
  ['cook', async () => {
    // FEAT-230 slice 1 + DEC-310: the camp card's cook button, the kit's +20 % on a meal eaten at camp, and a save
    // with potatoes aboard. Runs after the story step: SMOKE_STEPS=boot,story,cook. Leaves camp broken.
    const day = (e) => js(`window.__day().${e}`)
    const n = (id) => js(`(window.__inv.list().find(r => r.id === '${id}')?.n ?? 0)`)
    const fedLeft = () => js('window.__day().snapshot().fedUntilH - window.__day().clockH()')
    const camp = () => js('getComputedStyle(document.getElementById("camp-panel")).display !== "none"')
    const openCamp = async () => {
      await js(`[...document.querySelectorAll('.lil-gui .controller')].find(c => c.textContent.trim() === 'skip to camp dialogue')?.querySelector('button')?.click()`)
      check(await js('document.body.classList.contains("camp-on")'), 'no camp pad at the truck for the camp shortcut')
    }
    await js(`(() => { const i = window.__inv; i.grant('potato', 2); i.grant('cookingKit'); i.packItem(i.list().findIndex(r => r.id === 'cookingKit')) })()`)
    check(await n('potato') === 2 && await n('potatoCooked') === 0, 'the grant did not leave 2 raw, 0 cooked')
    check(await js('window.__inv.use("potato")') === false, 'a raw potato was eaten')
    await openCamp()
    const cook = () => js('(b => b && b.style.display !== "none" && b.textContent)(document.getElementById("cp-cook"))')
    check(await until(async () => /cook a potato/.test(await cook() || ''), 2000), 'no cook button at camp with a raw potato aboard')
    await sleep(600)   // the camp scene's fade-in; the card is up
    const shot = await client.cmd('Page.captureScreenshot', { format: 'png' })
    mkdirSync('wip/feat-230', { recursive: true }); writeFileSync('wip/feat-230/camp-card.png', Buffer.from(shot.result.data, 'base64'))
    const h0 = await day('clockH()')
    await js('document.getElementById("cp-cook").click()')
    check(await until(async () => await n('potatoCooked') === 1, 5000), 'cooking made no cooked potato')
    await until(async () => !(await js('document.getElementById("camp-fade").classList.contains("on")')), 5000)
    const dh = (await day('clockH()')) - h0
    check(await n('potato') === 1 && await n('potatoCooked') === 1, `raw/cooked after one cook: ${await n('potato')}/${await n('potatoCooked')}`)
    check(Math.abs(dh * 60 - 30) < 0.5, `cooking took ${(dh * 60).toFixed(2)} game min, not 30`)
    // Eating at camp with the kit packed: 4 h × 1.2. The day's standing meal is cleared first (a hold never shortens).
    await js('window.__day()._fedUntilH = window.__day().clockH() - 1')
    check(await js('window.__inv.use("potatoCooked")'), 'the cooked potato could not be eaten')
    const withKit = await fedLeft()
    check(Math.abs(withKit - 4.8) < 0.01, `kit at camp: held ${withKit.toFixed(3)} h, not 4.8`)
    // FEAT-230 slice 3: groceries, cooked with the kit deployed (the kit is packed and the camp card is up). 10 h, no +20 % on top.
    await js(`window.__inv.grant('groceries', 2)`)
    const gcook = () => js('(b => b && b.style.display !== "none" && b.textContent)(document.getElementById("cp-cook-groceries"))')
    check(await until(async () => /cook groceries/.test(await gcook() || ''), 2000), 'no groceries line on the camp card with the kit deployed')
    await sleep(400)
    const gshot = await client.cmd('Page.captureScreenshot', { format: 'png' })
    mkdirSync('wip/groceries', { recursive: true }); writeFileSync('wip/groceries/camp-card.png', Buffer.from(gshot.result.data, 'base64'))
    const g0 = await day('clockH()')
    await js('document.getElementById("cp-cook-groceries").click()')
    check(await until(async () => await n('groceriesCooked') === 1, 5000), 'cooking made no cooked groceries')
    await until(async () => !(await js('document.getElementById("camp-fade").classList.contains("on")')), 5000)
    check(Math.abs(((await day('clockH()')) - g0) * 60 - 30) < 0.5, 'cooking groceries did not take 30 game min')
    check(await n('groceries') === 1, `raw groceries after one cook: ${await n('groceries')}`)
    await js('window.__day()._fedUntilH = window.__day().clockH() - 1')
    check(await js('window.__inv.use("groceriesCooked")'), 'the cooked groceries could not be eaten')
    const gHeld = await fedLeft()
    check(Math.abs(gHeld - 12) < 0.01, `cooked groceries at camp with the kit: held ${gHeld.toFixed(3)} h, not 12 (no x1.2; arc trial: cooked groceries hold 12 h)`)
    // The same meal without the kit packed.
    await js(`(() => { const i = window.__inv; i.unpackItem(i.equippedIndex(), i.packed().indexOf('cookingKit')); i.consume('cookingKit')
      i.grant('potatoCooked'); window.__day()._fedUntilH = window.__day().clockH() - 1 })()`)
    check(await js('window.__inv.use("potatoCooked")'), 'the second cooked potato could not be eaten')
    const noKit = await fedLeft()
    check(Math.abs(noKit - 4) < 0.01, `no kit: held ${noKit.toFixed(3)} h, not 4`)
    // No kit deployed: the camp card offers no groceries line (one bag is still aboard).
    check(await until(async () => !(await gcook()), 2000), 'the camp card offers a groceries line without the cooking kit')
    await js(`window.__inv.consume('groceries')`)   // consumed, not dropped: a dropped bag would sit under "Nearby on the ground" for the tires step
    // And away from camp, with the kit packed again: no bonus.
    await js('document.getElementById("cp-break")?.click()')
    check(await until(async () => !await camp(), 3000), 'break camp left the card up')
    await js(`(() => { const i = window.__inv; i.grant('cookingKit'); i.packItem(i.list().findIndex(r => r.id === 'cookingKit'))
      i.grant('potatoCooked'); window.__day()._fedUntilH = window.__day().clockH() - 1 })()`)
    check(await js('window.__inv.use("potatoCooked")'), 'the third cooked potato could not be eaten')
    const away = await fedLeft()
    check(Math.abs(away - 4) < 0.01, `kit packed but away from camp: held ${away.toFixed(3)} h, not 4`)
    // A save with potatoes aboard: 3 raw, 2 cooked → save & exit → reload → Continue → same counts.
    await js(`window.__inv.grant('potato', 2); window.__inv.grant('potatoCooked', 2)`)
    const have = `${await n('potato')}/${await n('potatoCooked')}`
    check(have === '3/2', `expected 3 raw / 2 cooked before the save, got ${have}`)
    await park()   // save & exit is offered parked only
    check(await until(() => js('window.__vs.velocity.length() < 0.2'), 8000), 'the truck never came to rest')
    for (let i = 0; i < 4 && !await js('document.getElementById("pause-menu").style.display === "flex"'); i++) { await tap('Escape'); await sleep(300) }
    check(await js('!document.getElementById("pm-save").disabled'), `save & exit not offered: "${await js('document.getElementById("pm-save-why").textContent')}"`)
    await js(`(() => { if (window.__rlSaved) return; const A = HTMLAnchorElement.prototype; window.__rlClick = A.click; window.__rlSaved = []
      A.click = function () { if (this.download?.startsWith('autos-run-')) window.__rlSaved.push({ name: this.download, href: this.href }); else window.__rlClick.call(this) } })()`)
    const dl0 = await js('window.__rlSaved.length')
    await js('document.getElementById("pm-save").click()')
    check(await until(() => js('document.getElementById("mm-continue").offsetParent !== null'), 5000), 'no continue button after save & exit')
    // FEAT-376 (DEC-659, superseding DEC-481): save & exit keeps the log with the save and downloads nothing
    await sleep(1500)
    check(await js(`window.__rlSaved.length === ${dl0}`), `save & exit downloaded a run log (DEC-659: the log stays with the save until the run's end): ${await js('window.__rlSaved.length') - dl0}`)
    await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?seed=6` })
    check(await until(() => js('window.__rsReady === true && document.getElementById("mm-continue")?.offsetParent != null'), 30000, 250), 'no continue button after the reload')
    await js('document.getElementById("mm-continue").click()')
    const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
    check(await until(() => js(live), 45000, 250), 'the resumed run never went live')
    const back = `${await n('potato')}/${await n('potatoCooked')}`
    check(back === have, `potatoes across save → reload → Continue: ${have} → ${back}`)
    console.log(`  cook: 2→1 raw, 0→1 cooked, +${(dh * 60).toFixed(1)} min; hold kit ${withKit.toFixed(2)} h / none ${noKit.toFixed(2)} h / away ${away.toFixed(2)} h; save ${have} → ${back}`)
  }],
  ['deadFire', async () => {
    // FEAT-264 + ASSET-90 (DEC-393, DEC-397): a camp sleep over two hours swaps the live fire for the ashes-only model,
    // which smokes; cooking at it relights it; a new camp lights it again. Runs after story: SMOKE_STEPS=boot,story,deadFire.
    // ASSET90_SHOTS=1 also takes the dead fire's smoke (day / dusk / night, wide and close, two frames 1 s apart) and the
    // relit fire into wip/asset-90/.
    const fire = () => js(`(() => { const r = window.sky.scene.getObjectByName('campfire'); if (!r || !r.visible) return null
      const has = (c, m) => { let f = false; c.traverse(o => { if (o.isMesh && [].concat(o.material).some(x => x.name.includes(m))) f = true }); return f }
      return { live: r.children.some(c => c.visible && has(c, 'FireLog')), dead: r.children.some(c => c.visible && has(c, 'FireCinder')) } })()`)
    const openCamp = async () => {
      await js(`[...document.querySelectorAll('.lil-gui .controller')].find(c => c.textContent.trim() === 'skip to camp dialogue')?.querySelector('button')?.click()`)
      check(await js('document.body.classList.contains("camp-on")'), 'no camp pad at the truck for the camp shortcut')
    }
    await openCamp()
    check(await until(async () => (await fire())?.live === true && !(await fire()).dead, 8000), `a fresh camp does not show the live fire: ${JSON.stringify(await fire())}`)
    const shots = !!process.env.ASSET90_SHOTS
    const snap = async (f, settle = 1500) => { if (!shots) return; mkdirSync('wip/asset-90', { recursive: true }); await frames(settle ? 20 : 1, settle)
      writeFileSync(`wip/asset-90/${f}`, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
    const toHour = (h) => js(`window.__day().advanceMinutes(Math.round((((${h} - window.__day().clockH()) % 24 + 24) % 24) * 60))`)
    // wide: 5 m out and 2.6 m up, the truck behind the fire; close: 1.6 m out, 1.0 m up, looking down into the ring
    const look = (d, up, aim = 0.05) => js(`(() => { const p = new window.__vs.position.constructor(); window.sky.scene.getObjectByName('campfire').getWorldPosition(p)
      const v = window.__vs.position, a = Math.atan2(p.x - v.x, p.z - v.z), cx = p.x + Math.sin(a) * ${d}, cz = p.z + Math.cos(a) * ${d}, cy = p.y + ${up}
      const dx = p.x - cx, dy = p.y + ${aim} - cy, dz = p.z - cz
      window.__view(cx, cy, cz, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))) })()`)
    await js(`window.__inv.grant('potato', 1)`)   // for the relight below (DEC-397)
    if (await js('document.getElementById("resume-card").style.display === "flex"')) await tap('F8')   // a resumed run opens frozen (FEAT-42); any key but a bare modifier lifts it
    const shown = (id) => js(`(b => b && getComputedStyle(b).display !== "none")(document.getElementById("${id}"))`)
    const sleepOut = async () => {
      check(await until(() => shown('cp-sleep'), 3000), 'the camp card offers no sleep')
      await js('document.getElementById("cp-sleep").click()')
      await js('document.getElementById("cp-hours").value = "8"; document.getElementById("cp-hours").dispatchEvent(new Event("input"))')
      const h0 = await js('window.__day().clockH()')
      await js('document.getElementById("cp-sleep-go").click()')
      check(await until(async () => (await js('window.__day().clockH()')) > h0 + 2.5, 8000), 'the 8 h camp sleep did not run')
      check(await until(async () => (await fire())?.dead === true && !(await fire()).live, 8000), `after an 8 h camp sleep the fire is not the dead model: ${JSON.stringify(await fire())}`)
    }
    const fadeOver = async () => { await until(async () => !(await js('document.getElementById("camp-fade").classList.contains("on") || document.getElementById("midnight-card").classList.contains("on")')), 8000); await sleep(300) }   // the card ignores clicks until then
    check(!(await shown('cp-light')), 'FEAT-286: a light-the-fire button at a burning fire')
    await sleepOut()
    // DEC-397: the dead fire smokes — puffs of the shared smoke pool alive within 3 m of it, rising above the heap.
    const puffs = () => js(`(() => { const p = new window.__vs.position.constructor(); window.sky.scene.getObjectByName('campfire').getWorldPosition(p)
      let n = 0, top = -1e9; window.sky.scene.traverse(o => { const a = o.geometry?.attributes?.aPos; if (!a) return
        for (let i = 0; i < o.geometry.instanceCount; i++) if (Math.hypot(a.getX(i) - p.x, a.getZ(i) - p.z) < 3) { n++; top = Math.max(top, a.getY(i) - p.y) } })
      return { n, top } })()`)
    check(await until(async () => { const q = await puffs(); return q.n >= 4 && q.top > 0.5 }, 8000), `the dead fire does not smoke: ${JSON.stringify(await puffs())}`)
    if (shots) {
      for (const [h, t] of [[13, 'day'], [19.6, 'dusk'], [23.5, 'night']]) {
        await toHour(h); await until(() => js('!document.getElementById("midnight-card").classList.contains("on")'), 8000)
        await look(5, 1.8, 0.8); await snap(`smoke-${t}-wide-a.png`); await sleep(1000); await snap(`smoke-${t}-wide-b.png`, 0)
        await look(2.2, 0.9, 0.6); await snap(`smoke-${t}-close-a.png`); await sleep(1000); await snap(`smoke-${t}-close-b.png`, 0)
      }
      await toHour(13); await until(() => js('!document.getElementById("midnight-card").classList.contains("on")'), 8000)
      await tap('c', { shift: true })   // back to the camp camera so the card's buttons are live
    }
    // FEAT-286: the light-the-fire button shows at the dead fire, relights it at once (no clock), and goes.
    check(await until(() => shown('cp-light'), 3000), 'FEAT-286: no light-the-fire button at the dead fire')
    await fadeOver()
    const hL = await js('window.__day().clockH()')
    await js('document.getElementById("cp-light").click()')
    check(await until(async () => (await fire())?.live === true && !(await fire()).dead, 2000), `FEAT-286: the light button did not relight the fire: ${JSON.stringify(await fire())}`)
    check(await until(async () => !(await shown('cp-light')), 2000), 'FEAT-286: the light button stayed on a lit fire')
    check(Math.abs((await js('window.__day().clockH()')) - hL) < 0.05, 'FEAT-286: lighting the fire passed time')
    await sleepOut()   // dead again, for the cook's relight
    // DEC-397: the cook buttons show at the dead fire, and a cook relights it at once.
    check(await until(() => shown('cp-cook'), 3000), 'no cook button at the dead fire with a raw potato aboard')
    await fadeOver()
    await js('document.getElementById("cp-cook").click()')
    check(await until(async () => (await fire())?.live === true && !(await fire()).dead, 2000), `cooking at the dead fire did not relight it: ${JSON.stringify(await fire())}`)
    await until(async () => !(await js('document.getElementById("camp-fade").classList.contains("on")')), 5000)
    check(await js('(() => { let l = false; window.sky.scene.traverse(o => { if (o.isPointLight && o.name === "campfire" && o.visible && o.intensity > 1e-4) l = true }); return l })()'), 'the relit fire has no light')
    if (shots) { await look(5, 2.6); await snap('relit-day-wide.png'); await look(1.6, 1.0); await snap('relit-day-close.png'); await tap('c', { shift: true }) }
    await js('document.getElementById("cp-break")?.click()')
    check(await until(async () => !await js('document.body.classList.contains("camp-on")'), 3000), 'break camp left the camp scene up')
    await openCamp()
    check(await until(async () => (await fire())?.live === true && !(await fire()).dead, 4000), `a new camp after the dead one does not relight: ${JSON.stringify(await fire())}`)
    await js('document.getElementById("cp-break")?.click()')
  }],
  ['tires', async () => {
    // SM-3 roadside tire work (owner, 2026-10-22): using the spare or the plug kit opens the damage
    // screen's picker; nothing happens until a tire is picked and the timed button confirmed. The
    // recovery chip lives in the park zone.
    check(await js('!!document.querySelector("#park-zone #recovery-row")'), 'recovery chip is not in the park zone')
    const inv = () => js('document.getElementById("inv-screen").classList.contains("open")')
    const picking = () => js('document.getElementById("dmg-screen").classList.contains("picking")')
    if (!await js('window.__vs.parked')) await tap(' ')
    check(await until(() => js('window.__vs.parked'), 1000), 'Space did not park')
    await js('window.__inv.grant("spareTire"); window.__inv.grant("tirePlugKit"); window.__damage.flat[1] = true')
    const useItem = async (id) => {
      if (!await inv()) { await tap('Tab'); await until(inv, 1000) }
      const i = await js(`window.__inv.list().findIndex(r => r.id === "${id}")`)
      await js(`document.querySelector('#inv-screen .inv-slot[data-slot="${i}"]').click()`)
      await js('document.querySelector("#inv-screen [data-act=use], #inv-screen [data-act=action]").click()')
      check(await until(picking, 1000), `using ${id} opened no tire picker`)
    }
    await useItem('spareTire')
    check(await js('document.querySelectorAll("#dmg-screen .ds-pbtn[data-track]:not(:disabled)").length') === 4, 'the spare cannot go on every corner')
    check(await js('!document.querySelector("#dmg-screen [data-act=pick-do]")'), 'a confirm showed before a tire was picked')
    // FEAT-336 (owner, 2026-11-28; narrows BUG-109 for a tire pick): the D-pad reaches ONLY the picker's
    // tire buttons, and A picks one.
    await padOn()
    const onPart = 'document.querySelector("#dmg-screen .nav-focus")?.matches(".ds-pick .ds-pbtn[data-track^=tire]")'
    for (let i = 0; i < 24 && !await js(onPart); i++) await btn(i < 12 ? 13 : 14)
    const part = await navFocus()
    check(await js(onPart), `the D-pad on the damage screen never reached a tire's picker button (stuck on "${part}")`)
    check(await js(`!!document.querySelector('#dmg-screen .hot[data-track="${part}"]')`), `the D-pad on ${part} lit no hover`)
    await btn(0)
    check(await until(() => js('!!document.querySelector("#dmg-screen [data-act=pick-do]")'), 1000), `A on ${part} picked nothing`)
    await padOff()
    await js('document.querySelector("#dmg-screen .ds-pbtn[data-track=tireFR]").click()')
    await js('document.querySelector("#dmg-screen [data-act=pick-do]").click()')
    check(await until(inv, 1000), 'the picker did not hand back to the inventory')
    check(await js('!window.__damage.flat[1] && window.__inv.list().some(r => r.id === "spareTire" && r.flat)'), 'the spare did not swap onto the flat corner')
    await useItem('tirePlugKit')
    check(await js('document.querySelectorAll("#dmg-screen .ds-pbtn[data-track]:not(:disabled)").length') === 0, 'a plug was offered for a tire holding air')
    await js('document.querySelector("#dmg-screen .ds-pbtn[data-inv]:not(:disabled)").click()')
    await js('document.querySelector("#dmg-screen [data-act=pick-do]").click()')
    check(await js('window.__inv.list().every(r => !r.flat && r.id !== "tirePlugKit")'), 'the plug did not fix the flat spare, or the kit was not spent')
    // Field repairs: zip ties pick a PART (a dented panel), a confirm patches it and spends one use.
    await js('window.__inv.grant("zipTies"); window.__damage.set("armorLeft", 0.4)')
    await useItem('zipTies')
    await js('document.querySelector("#dmg-screen .ds-pbtn[data-track=armorLeft]").click()')
    await js('document.querySelector("#dmg-screen [data-act=pick-do]").click()')
    check(await js('Math.abs(window.__damage.get("armorLeft") - 0.5) < 1e-6 && window.__inv.list().find(r => r.id === "zipTies")?.left === 4'),
      'zip ties did not patch the panel, or no use was spent')
    // The jerry can pours what the tank takes and stays aboard.
    await js('window.__inv.grant("jerryCan"); window.__vs.fuel.gal = 1')
    if (!await inv()) { await tap('Tab'); await until(inv, 1000) }
    await js(`window.__inv.use("jerryCan", window.__inv.list().findIndex(r => r.id === "jerryCan"))`)
    check(await until(() => js('window.__vs.fuel.gal === 6 && window.__inv.list().find(r => r.id === "jerryCan")?.gal === 0'), 1000),
      'the jerry can did not pour into the tank, or did not stay aboard')
    // FEAT-143: a drop goes down behind the tailgate, shows under "Nearby on the ground", and picking it up
    // puts the same entry back — the zip ties keep the 4 uses they had.
    const zt = () => js('window.__inv.list().find(r => r.id === "zipTies")?.left ?? null')
    const ground = '#inv-screen .inv-slot[data-ground]'
    await js('window.__inv.drop(window.__inv.list().findIndex(r => r.id === "zipTies"))')
    check(await zt() === null, 'dropping the zip ties left them in the inventory')
    check(await until(() => js(`!!document.querySelector('${ground}')`), 3000), 'the dropped zip ties are not under "Nearby on the ground"')
    await sleep(1000)   // the model loads, the body lands
    await js(`document.querySelector('${ground}').click()`)
    await js('document.querySelector("#inv-screen [data-act=pick]").click()')
    check(await until(async () => await zt() === 4, 1000), `picking the zip ties up gave back ${await zt()} uses, want 4`)
    check(await js(`!document.querySelector('${ground}')`), 'the picked-up zip ties are still on the ground')
    await tap('Escape')
    check(await until(async () => !await inv(), 1000), 'Esc left the inventory open')
  }],
  ['storyLock', async () => {
    // FEAT-43 (DEC-810): a story run locks the debug panel out — the backtick is inert and the panel stays hidden. Runs
    // after story: SMOKE_STEPS=boot,story,storyLock.
    const st = () => js('[document.querySelector(".lil-gui.root").style.display === "none", window.__physWireframes.enabled]')
    const [h0, w0] = await st()
    await tap('`'); const [h1, w1] = await st()
    check(h0 && h1 && w1 === w0, `story mode's lockout let the backtick through: panel hidden ${h0}→${h1}, wireframes ${w0}→${w1}`)
  }],
  ['uibatch', async () => {
    // FEAT-216 / FEAT-237 / BUG-188 pictures + checks. Runs after story: SMOKE_STEPS=boot,story,uibatch. Pictures: wip/ui-batch/.
    mkdirSync('wip/ui-batch', { recursive: true })
    const snap = async (name) => { const sh = await client.cmd('Page.captureScreenshot', { format: 'png' }); writeFileSync(`wip/ui-batch/${name}.png`, Buffer.from(sh.result.data, 'base64')) }
    const word = () => js('document.getElementById("machine-word").textContent')
    // two criticals: a failed front-left tire and a flat rear-right one stay up and cycle (DEC-327)
    await js('window.__damage.set("tireFL", 0); window.__damage.flat[3] = true')
    await frames(10, 60)
    const w1 = await word(); await snap('alert-1'); await sleep(2200); const w2 = await word(); await snap('alert-2')
    check(w1 !== w2 && /tire/.test(w1 + w2), `two critical alerts did not cycle: "${w1}" / "${w2}"`)
    await sleep(6000)   // past the old 4 s fade: they are still true, so still up
    check(/tire/.test(await word()) && await js('document.getElementById("machine-word").style.opacity') === '1', `a critical alert faded while still true: ${await js('JSON.stringify({ w: document.getElementById("machine-word").textContent, o: document.getElementById("machine-word").style.opacity, t: window.__damage.get("tireFL"), f: window.__damage.flat })')}`)
    await js('window.__damage.setAll(1); window.__damage.flat.fill(false)')
    await frames(10, 60)
    // the fragile G meter: the real markup, the old linear mapping beside the new logarithmic one
    await js(`(async () => {
      const { meterPos, tenPctG, onePctG } = await import('/src/fragile.js')
      const row = { shockFloorG: 1.2, breakG: 7.1, onePctG: 1.555 }, top = row.breakG * 1.2, root = document.getElementById('job-g')
      const clone = root.cloneNode(true); root.after(clone)
      for (const [r, f, label] of [[root, g => 100 * meterPos(g, top), 'log'], [clone, g => 100 * g / top, 'linear (before)']]) {
        r.style.display = 'flex'; r.style.position = 'fixed'; r.style.left = label === 'log' ? '40px' : '200px'; r.style.top = '120px'; r.style.zIndex = 9999
        r.querySelector('.jg-floor').style.bottom = f(onePctG(row)) + '%'; r.querySelector('.jg-break').style.bottom = f(row.breakG) + '%'
        r.querySelector('.jg-ten').style.bottom = f(tenPctG(row)) + '%'
        r.querySelector('.jg-fill:not(.jg-health)').style.transform = 'scaleY(' + f(3) / 100 + ')'; r.querySelector('.jg-health').style.transform = 'scaleY(0.8)'
        r.querySelector('.rt-label').textContent = label
        if (label !== 'log') r.querySelector('.jg-ten').style.display = 'none'
      }
    })()`)
    await frames(5, 60); await snap('g-meter-before-after')
    // BUG-188: at the auto shop with a cart, B shows the message, it hides itself, and a press never hides it early
    const p = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'autoShop' && !q.hidden)
      return q ? { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } : null })()`)
    if (!p) { console.log('  uibatch: no auto shop in this region — cart half skipped'); return }
    await seat(p.x, p.z, p.h); await park(true)
    check(await until(() => js('document.getElementById("svc-screen").checkVisibility()'), 2000), 'no service screen at the shop')
    await js(SHOP_IN)   // FEAT-394: with offers up, the card opens on the Shop / Jobs chooser; step into the shelf
    await js('document.querySelector("#svc-screen [data-tab=shop]")?.click()')
    await js('document.querySelector("#svc-screen [data-act=node][data-slot]")?.click()')
    await js('document.querySelector("#svc-screen .sv-kids [data-act=stow]")?.click()')
    const msg = () => js('/before you leave/.test(document.querySelector("#svc-screen")?.textContent ?? "")')
    check(!await msg(), 'the cart message showed before any B press')
    await tap('Escape'); check(await msg(), 'B with a full cart did not show the message')
    await snap('cart-message')
    await sleep(500); await tap('Escape'); check(await msg(), 'a second B press hid the message')
    await sleep(700); check(await msg(), 'the message hid before 1 s after the last press')
    await sleep(700); check(!await msg(), 'the message did not hide itself')
    await js('document.querySelector("#svc-screen [data-act=discard]")?.click()')
  }],
  ['uiscale', async () => {
    // FEAT-248: the UI size setting (Small = today, Big = a TV). Each screen opens once, then is shot at Small and Big on 1920x1080
    // and 1280x720; at Big NO visible top-level 2D element may leave the viewport. Runs after story: SMOKE_STEPS=boot,story,uiscale.
    // Pictures: wip/ui-1117/<small|big>-<screen>-<w>.png (the contact sheet is composed from them by hand).
    mkdirSync('wip/ui-1117', { recursive: true })
    const VPS = [[1920, 1080], [1280, 720]]
    const each = async (name) => {
      for (const [w, h] of VPS) {
        await client.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
        for (const sc of ['small', 'big']) {
          await js(`__applyUiScale(${sc === 'big' ? 140 : 100})`); await sleep(500)
          const sh = await client.cmd('Page.captureScreenshot', { format: 'png' })
          writeFileSync(`wip/ui-1117/${sc}-${name}-${w}.png`, Buffer.from(sh.result.data, 'base64'))
          if (sc !== 'big') continue
          const out = await js(`Array.from(document.body.children).filter(e => e.tagName !== 'CANVAS' && e.id !== 'hud' && e.id !== 'lab-hud' && e.checkVisibility()
            && getComputedStyle(e).position === 'fixed').map(e => [e.id, e.getBoundingClientRect()])
            .filter(([, r]) => r.width > 0 && r.height > 0 && (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1))
            .map(([id, r]) => id + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round))`)
          check(out.length === 0, `Big ${name} ${w}x${h}: leaves the screen: ${out.join('; ')}`)
        }
      }
      // The card itself (its layer above is the whole window) and the offer's buttons, at the slider's end and on the smallest window.
      for (const [w, h, pct] of [[1280, 720, 160], [1000, 700, 140]]) {
        await client.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
        await js(`__applyUiScale(${pct})`); await sleep(500)
        const out = await js(`['#mission-panel', '#mp-accept', '#mp-decline', '#svc-screen .sv-card', '#inv-screen .is-card', '#dmg-screen .ds-card', '#map-window', '#map-legend']
          .map(q => [q, document.querySelector(q)]).filter(([, e]) => e?.checkVisibility()).map(([q, e]) => [q, e.getBoundingClientRect()])
          .filter(([, r]) => r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
          .map(([q, r]) => q + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round))`)
        check(out.length === 0, `${name} ${w}x${h} at ${pct} %: leaves the window: ${out.join('; ')}`)
      }
      await client.cmd('Emulation.clearDeviceMetricsOverride')
    }
    const vis = id => js(`document.getElementById("${id}").checkVisibility()`)
    const nodePoi = (type) => js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === '${type}' && !q.hidden)
      return q ? { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } : null })()`)
    for (let i = 0; i < 6 && await js('document.getElementById("dialogue-panel").checkVisibility()'); i++) { await tap('Enter'); await sleep(150) }
    await each('hud')
    // the offer card: a farm that has a job up, its jobs button
    const live = await js(`(() => { const b = window.__map2d()._getBoard(); if (!b) return null
      const q = window.__map2d()._getPois().find(q => q.type === 'farm' && !q.hidden && !q.drop && !(q.park && !q.park.strip) && b.view(q.id, 0)?.count > 0)
      return q ? { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } : null })()`)
    if (live) {
      await seat(live.x, live.z, live.h); await park(true)
      if (await until(() => vis('svc-screen'), 2000)) {
        // FEAT-394 (DEC-700): a farm with a job up opens on the chooser — two buttons, Jobs carrying the offer count, no shop tabs yet
        check(await js('!!document.querySelector("#svc-screen [data-act=shop]") && /Jobs \\(\\d+\\)/.test(document.querySelector("#svc-screen [data-act=jobs]")?.textContent ?? "") && !document.querySelector("#svc-screen [data-tab]")'),
          'FEAT-394: a place with offers did not open on the Shop / Jobs chooser')
        // BUG-339: ↓ walks Shop → Jobs → Back on the chooser (the D-pad sends the same arrows). It threw before: no columns there.
        const navAct = () => js('document.querySelector("#svc-screen .nav-focus")?.dataset.act ?? null')
        const seen = [await navAct()]; for (let i = 0; i < 3; i++) { await tap('ArrowDown'); seen.push(await navAct()) }   // the card opens with Shop lit
        check(seen.includes('shop') && seen.includes('jobs'), `BUG-339: the arrows did not move between the chooser's Shop and Jobs buttons (${seen})`)
        await js('document.querySelector("#svc-screen [data-act=jobs]")?.click()')
        if (await until(() => vis('mp-accept'), 2000)) {
          // BUG-325: shoot the LONGEST offer (largest natural height at Big, 1280x720), not whichever is up, so the old code fails every run
          await js('__applyUiScale(140)'); await sleep(300)
          const pager = () => js('(/job (\\d+) of (\\d+)/.exec(document.getElementById("mp-pager").textContent) ?? [0, 1, 1]).slice(1).map(Number)')
          const [, n] = await pager(), hs = []
          for (let i = 0; i < n; i++) {   // one full lap: record each offer's natural height; the lap ends back on the first
            hs.push(await js('document.getElementById("mission-panel").scrollHeight'))
            if (n > 1) { await js('document.getElementById("mp-next").click()'); await sleep(150) }
          }
          const best = hs.indexOf(Math.max(...hs))
          for (let i = 0; i < best; i++) { await js('document.getElementById("mp-next").click()'); await sleep(150) }
          console.log('  uiscale: offer heights ' + hs.join(',') + ' — shooting offer ' + (best + 1) + ' of ' + n)
          await each('offer')
        }
        await tap('Escape'); await sleep(300)   // declining the offers comes back to the chooser (DEC-700)
        check(await js('!!document.querySelector("#svc-screen [data-act=shop]") && document.getElementById("svc-screen").checkVisibility()'), 'FEAT-394: Back from the offers did not return to the chooser')
        await js('document.querySelector("#svc-screen [data-act=shop]")?.click()')   // into the shelf, then Back must land on the chooser, not close
        check(await js('!!document.querySelector("#svc-screen [data-tab]")'), 'FEAT-394: the chooser\'s Shop button did not open the shelf')
        await tap('Escape'); await sleep(200)
        check(await js('!!document.querySelector("#svc-screen [data-act=shop]")'), 'FEAT-394: Back from the shop did not return to the chooser')
        await tap('Escape'); await sleep(200)   // Back from the chooser closes
        check(await js('!document.getElementById("svc-screen").checkVisibility()'), 'FEAT-394: Back from the chooser did not close the card')
        await tap(' '); await sleep(300)
      }
    } else console.log('  uiscale: no farm with an offer — the offer card skipped')
    const shop = await nodePoi('autoShop')
    if (shop) {
      await seat(shop.x, shop.z, shop.h); await park(true)
      check(await until(() => vis('svc-screen'), 2000), 'no service screen at the auto shop')
      // FEAT-394: the chooser shows exactly when there are offers; with none the shelf's tabs are up at once
      check(await js('!!document.querySelector("#svc-screen [data-act=shop]") === !!document.querySelector("#svc-screen [data-act=jobs]") && !!document.querySelector("#svc-screen [data-act=shop]") !== !!document.querySelector("#svc-screen [data-tab]")'), 'FEAT-394: chooser vs shelf mismatch at the auto shop')
    await js(SHOP_IN)   // FEAT-394: with offers up, the card opens on the Shop / Jobs chooser; step into the shelf
      await js('document.querySelector("#svc-screen [data-tab=shop]")?.click()'); await sleep(200)
      await each('shop')
      await js('document.querySelector("#svc-screen [data-tab=maint]")?.click()')
      for (const id of ['twbs', 'tw', 'RR', 'tire']) await js(`document.querySelector('#svc-screen [data-act=node][data-id="${id}"]')?.click()`)
      await each('maint')
      // FEAT-263: Maintenance's first row opens the diagnostic screen; B / Esc closes it and the shop is still there, on the same tab.
      await js('document.querySelector("#svc-screen [data-act=diag]").click()'); await sleep(300)
      check(await js('document.getElementById("dmg-screen").classList.contains("open")'), 'FEAT-263: Vehicle Diagnostics opened no damage screen')
      await each('diagnostics')
      await tap('Escape'); await sleep(300)
      check(await js('!document.getElementById("dmg-screen").classList.contains("open") && document.getElementById("svc-screen").checkVisibility() && !!document.querySelector("#svc-screen [data-act=diag]")'),
        'FEAT-263: closing the diagnostics did not return to Maintenance')
      await tap('Escape'); await sleep(300); await tap(' '); await sleep(300)
    }
    if (await js('window.__vs.parked') === false) await park(true)
    await tap('Tab'); await sleep(300)
    if (await js('document.getElementById("inv-screen").classList.contains("open")')) { await each('inventory'); await tap('Tab') }
    await js('__applyUiScale(100)')
  }],
  ['service', async () => {
    // SM-3: park at an auto shop → the service screen; both tabs render; Esc closes it.
    const p = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'autoShop' && !q.hidden)
      return q ? { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } : null })()`)
    if (!p) { console.log('  service: no auto shop in this region — step skipped'); return }
    // BUG-313 (DEC-051): a fetch whose pickup is this shop (a stranded motorist's spare, data/offers.js). The one brake pull hands
    // the item over AND opens the shop; it once ate the pull, and the "get back to" line covered the shop for 4 s.
    { const plan = await js(`(() => { const M = window.__mission(), P = window.__poi().list()
        const shop = P.find(q => q.type === 'autoShop' && !q.hidden), giver = P.find(q => q.id !== shop.id && q.type === 'gasStation') ?? P.find(q => q.id !== shop.id)
        const m = M.planOffer(giver, { rng: Math.random, dest: { kind: 'poi', pick: 0, pois: [shop], fetch: true, strict: true } })
        if (!m) return null
        M.enterFromPoi(giver, [{ id: 'bug313' }], () => m); M.accept()
        return { state: M.state, pickup: m.legs?.[0]?.poiId === shop.id } })()`)
      if (!plan) console.log('  service: BUG-313 — no fetch route to the shop planned, check skipped')
      else {
        check(plan.pickup, `BUG-313: the planned fetch's pickup is not the shop: ${JSON.stringify(plan)}`)
        await seat(p.x, p.z, p.h)   // far from the giver: out of the start zone, the job runs
        check(await until(() => js('window.__mission().state === "running"'), 5000), `BUG-313: the fetch never ran: ${await js('window.__mission().state')}`)
        await frames(10, 300)
        // The seat's own latch may already be the pull (the truck lands parked in the spot); if not, pull once.
        if (await js('window.__mission().leg') === 0) await park(true)
        check(await until(() => js('window.__mission().leg === 1 && document.getElementById("svc-screen").checkVisibility()'), 5000),   // HAND_BEAT_S of the message first
          `BUG-313: one pull at a pickup that is a shop: ${await js(`JSON.stringify({ leg: window.__mission().leg, state: window.__mission().state, shop: document.getElementById('svc-screen').checkVisibility(), prompt: document.getElementById('poi-prompt')?.textContent.trim().slice(0, 60) })`)}`)
        if (process.env.BUG313_SHOTS) { mkdirSync(process.env.BUG313_SHOTS, { recursive: true }); await sleep(500)
          writeFileSync(`${process.env.BUG313_SHOTS}/pickup-shop.png`, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
        console.log(`  service: BUG-313 — the pickup at the shop handed over (leg 1, ${await js('window.__mission().state')}) and the shop opened on the same pull`)
        await tap('Escape'); await sleep(300)
        await js('window.__mission().cancel(); window.__mission().exit?.()')
        check(await until(() => js('!window.__mission().isOnJob()'), 3000), 'BUG-313: the test fetch did not cancel')
        await key(' ', false); await tap(' '); await sleep(300)   // brake off, for the shop's own fresh pull below
      } }
    await seat(p.x, p.z, p.h)
    await park(true)
    const open = () => js('document.getElementById("svc-screen").checkVisibility()')
    check(await until(open, 2000), `parking at the auto shop opened no service screen: ${JSON.stringify(await js(`(() => { const c = window.__car()
      return { parked: window.__vs.parked, v: +c.v.toFixed(2), d: +Math.hypot(c.x - ${p.x}, c.z - ${p.z}).toFixed(1), prompt: document.getElementById('poi-prompt')?.textContent.trim().slice(0, 80),
        promptShown: document.getElementById('poi-prompt')?.style.display, mission: window.__mission().state } })()`))}`)
    await js(SHOP_IN)   // FEAT-394: step past the Shop / Jobs chooser when offers are up
    // FEAT-178: parked on the service station's lift, the view snaps to the bay's inside corner — the model's camera eye.
    await frames(3, 80)
    const camOff = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'autoShop' && !q.hidden), c = q.camera
      if (!c) return null
      const cs = Math.cos(q.modelYaw), sn = Math.sin(q.modelYaw), [ex, ey, ez] = c.eye, p = window.__cam().position
      return Math.hypot(p.x - (q.modelX + ex * cs + ez * sn), p.y - (q.baseY + ey), p.z - (q.modelZ - ex * sn + ez * cs)) })()`)
    check(camOff !== null && camOff < 0.3, `the service view is not the bay's camera corner (${camOff?.toFixed(2)} m off its eye)`)
    // …and the truck stands on its wheels there: the seat once sampled the road's sideways-extrapolated grade under the
    // lift (up to 1 m below the floor) and the truck was launched onto its roof (world 2764955649/K).
    const upY = await js('(q => 1 - 2 * (q.x * q.x + q.z * q.z))(window.__vs.quaternion)')
    check(upY > 0.99, `the truck is not upright on the lift (up.y ${upY.toFixed(3)})`)
    // FEAT-167: no HUD behind the shop.
    check(await js('!document.getElementById("hud-dock").checkVisibility({ visibilityProperty: true })'), 'the HUD shows behind the service screen')
    // FEAT-212: Maintenance is a tree, one item open per level — Tires, Wheels… → Tires and Wheels → Rear right → Tire
    // shows its swap; selecting the top level again collapses everything.
    await js('window.__damage.flat[3] = true; document.querySelector("#svc-screen [data-tab=maint]")?.click()')   // FEAT-244: a flat on RR, drawn
    for (const id of ['twbs', 'tw', 'RR', 'tire']) await js(`document.querySelector('#svc-screen [data-act=node][data-id="${id}"]')?.click()`)
    check(await js('/Swap with inventory/.test(document.querySelector("#svc-screen .sv-kids .sv-kids .sv-kids .sv-kids")?.textContent ?? "")'),
      'Maintenance: the rear-right tire opened no swap')
    // FEAT-244: the flat tire is the failing band at every level down to it: category, group, corner, the tire row.
    const red = await js(`['twbs', 'tw', 'RR', 'tire'].map(id => getComputedStyle(document.querySelector('#svc-screen [data-act=node][data-id="' + id + '"] .sv-name')).color)`)
    mkdirSync('wip/small-1117', { recursive: true })
    writeFileSync('wip/small-1117/repair-flat.png', Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
    check(red.every(c => c === 'rgb(196, 48, 42)'), /* FEAT-342: the Roamer failing band is road red (--r-red) */ `FEAT-244: a flat rear-right tire is not red at every level: ${JSON.stringify(red)}`)
    await js('window.__damage.flat[3] = false; document.querySelector("#svc-screen [data-tab=maint]")?.click()')
    // FEAT-213: an open part's (i) button shows the owner's text, names colored.
    for (const id of ['brakes']) await js(`document.querySelector('#svc-screen [data-act=node][data-id="${id}"]')?.click()`)
    await js('document.querySelector("#svc-screen [data-act=info]")?.click()')
    check(await js('/below 50% they get weaker/.test(document.querySelector("#svc-screen .sv-info")?.textContent ?? "") && !!document.querySelector("#svc-screen .sv-info .info-part")'),
      'Maintenance: the (i) on Brakes showed no info text')
    await js('document.querySelector("#svc-screen [data-act=node][data-id=twbs]")?.click()')
    check(await js('!document.querySelector("#svc-screen .sv-kids")'), 'Maintenance: selecting the top level again left items open')
    // …and the keys (the pad's D-pad and A arrive as the same keys, menu-nav.js): ↓ walks the list in order, Enter opens.
    const focusId = () => js('document.querySelector("#svc-screen .nav-focus")?.dataset.id ?? null')
    for (let i = 0; i < 6 && await focusId() !== 'twbs'; i++) await tap('ArrowDown')
    await tap('Enter')
    check(await js('!!document.querySelector("#svc-screen [data-act=node][data-id=twbs].on")'), 'Maintenance: ↓ and Enter did not open the first section')
    // The Shop tab is the shop's shelf, one row per item (FEAT-212), and My Items.
    await js(SHOP_IN)   // FEAT-394: step past the Shop / Jobs chooser when offers are up
    await js('document.querySelector("#svc-screen [data-tab=shop]")?.click()')
    check(await js('/For sale/i.test(document.querySelector("#svc-screen").textContent) && /My items/i.test(document.querySelector("#svc-screen").textContent)'),
      'the Parts Shop tab shows no shelf')
    // BUG-355 (DEC-165): the wallet and the tabs stay in view with the list at its end, and ↑ walks back to the list's very top.
    { const at = () => js(`(() => { const b = document.querySelector('#svc-screen .sv-body'), r = document.querySelector('#svc-screen .sv-wallet').getBoundingClientRect()
        return { top: b.scrollTop, max: b.scrollHeight - b.clientHeight, wallet: !b.querySelector('.sv-wallet, .sv-tab') && r.top >= 0 && r.bottom <= b.getBoundingClientRect().top + 5 } })()`)
      for (let i = 0; i < 40; i++) await js('window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown" }))')
      const end = await at()
      for (let i = 0; i < 40; i++) await js('window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", code: "ArrowUp" }))')
      const top = await at()
      check(end.max > 0 && end.top > 0 && end.wallet && top.top === 0 && top.wallet, `BUG-355: the shop's list at its end ${JSON.stringify(end)}, walked back up ${JSON.stringify(top)}`) }
    // BUG-109: the pad's LB / RB step the tabs, wrapping at the ends.
    const tabOn = () => js('document.querySelector("#svc-screen [data-act=tab].on")?.dataset.tab')
    await padOn()
    const t0 = await tabOn(); await btn(5); const t1 = await tabOn(); await btn(4)
    check(t1 && t1 !== t0 && await tabOn() === t0, `RB then LB on the service screen: tab ${t0} → ${t1} → ${await tabOn()}`)
    await padOff()
    // FEAT-212: the cart. A corner swap queues: the truck shows it at once, the wallet waits. With work in the cart Esc
    // and the brake both ask (check out or discard) and the brake holds; discard puts the corners back and lets it go.
    // FR is pinned too (a new game starts with one old front tire, FEAT-201), and an item already open is left open
    // (selecting it again would close it: the key walk above leaves the first section open).
    // FEAT-254: the Shop tab wakes with a highlighted shelf row, which previews on the truck; leaving the tab lifts the preview a
    // frame later and restores the snapshot taken BEFORE a poke. So leave the tab, let the frames run, then poke.
    await js('document.querySelector("#svc-screen [data-tab=maint]")?.click()')
    await frames(3, 50)
    await js('window.__damage.set("tireFL", 0.5); window.__damage.set("tireFR", 1)')
    for (const id of ['twbs', 'tw', 'FL', 'corner']) await js(`(e => e && !e.classList.contains('on') && e.click())(document.querySelector('#svc-screen [data-act=node][data-id="${id}"]'))`)
    const cm0 = await js('window.__econ.money')
    await js(`document.querySelector('#svc-screen [data-act=swap][data-a="0"][data-b="1"]')?.click()`)
    const corners = () => js('[window.__damage.get("tireFL"), window.__damage.get("tireFR")].map(v => +v.toFixed(3)).join()')   // rounded: the tires wear a hair while the bay runs
    const cartLines = () => js('document.querySelectorAll("#svc-screen [data-act=unqueue]").length')
    check(await cartLines() === 1 && await corners() === '1,0.5' && await js('window.__econ.money') === cm0,
      `the corner swap did not queue on the cart (lines ${await cartLines()}, corners ${await corners()}, $${cm0} → $${await js('window.__econ.money')})`)
    await tap('Escape')
    check(await open() && /Check out or discard/.test(await js('document.querySelector("#svc-screen").textContent')), 'Esc with a full cart did not ask')
    await tap(' ')
    await frames(3, 50)
    check(await open() && await js('window.__vs.parked'), 'the brake let go of a truck with a full cart')
    await js('document.querySelector("#svc-screen [data-act=discard]").click()')
    check(await until(async () => !await open(), 1000) && await corners() === '0.5,1' && !await js('window.__vs.parked') && await js('window.__econ.money') === cm0,
      `discard did not put the corners back and let the truck go (corners ${await corners()}, parked ${await js('window.__vs.parked')})`)
    await js('window.__damage.set("tireFL", 1)')
    await sleep(300)
  }],
  ['store', async () => {
    // FEAT-104: park at a general store → its shop, buy only: the Shop tab alone (no My Vehicle, no My Items),
    // coffee on the list; a buy takes its listed price off the wallet and lands in the inventory, the clock
    // holds while the shop is open, and Esc closes it.
    const p = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'generalStore' && !q.hidden)
      return q ? { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } : null })()`)
    if (!p) { console.log('  store: no general store in this region — step skipped'); return }
    await seat(p.x, p.z, p.h)
    await park(true)
    const open = () => js('document.getElementById("svc-screen").checkVisibility()')
    check(await until(open, 2000), `parking at the general store opened no shop (prompt "${await js('document.getElementById("poi-prompt")?.textContent.trim()')}")`)
    await js(SHOP_IN)   // FEAT-394: step past the Shop / Jobs chooser when offers are up
    const txt = await js('document.querySelector("#svc-screen").textContent')
    check(/Coffee/.test(txt) && !/My Vehicle|My items|Parts Shop/.test(txt), `the store's shop reads: "${txt.slice(0, 200)}"`)
    // FEAT-121: the camp-gear rows are on the shelf; picture in wip/camp-gear-shelf/
    check(['Blanket', 'Air mattress', 'Sleeping pad', 'Sleeping bag'].every(n => txt.includes(n)), `the store's shelf lacks the camp gear: "${txt.slice(0, 300)}"`)
    mkdirSync('wip/camp-gear-shelf', { recursive: true })
    writeFileSync('wip/camp-gear-shelf/general-store-shelf.png', Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
    await js('window.__econ.money = 50')
    // DEC-970: a shop checks out only what fits, and the steps before this one fill the truck: leave it three free slots
    // (the coffee and the blanket here, the food of the farm and vendor steps).
    const gone = await js(`(() => { const I = window.__inv, out = []; while (I.slotCap() - I.slotsUsed() < 3) out.push(I.remove(I.slotsUsed() - 1).id); return out })()`)
    if (gone.length) console.log(`  store: the truck was full; dropped ${gone.join(', ')}`)
    await js('document.querySelector("#svc-screen [data-tab=shop]")?.click()')   // repaints with the new wallet
    const coffees = () => js('window.__inv.list().filter(r => r.id === "coffee").reduce((a, r) => a + r.n, 0)')
    const row = 'Array.from(document.querySelectorAll("#svc-screen [data-act=node][data-slot]")).find(r => /Coffee/.test(r.textContent))'
    const price = await js(`+${row}.querySelector(".sv-each").textContent.replace(/[^0-9.]/g, "")`)   // FEAT-212: the closed row's price
    const [m0, n0, h0] = [await js('window.__econ.money'), await coffees(), await js('window.__day().clockH()')]
    await js(`${row}.click()`)   // FEAT-196: select the row, then its options show
    await js('document.querySelector("#svc-screen .sv-kids [data-act=stow]").click()')
    check(await coffees() === n0 + 1 && await js('window.__econ.money') === m0, 'a coffee in the cart is not in the inventory yet, or is already paid for')   // FEAT-212
    await js('document.querySelector("#svc-screen [data-act=checkout]").click()')
    const [m1, n1] = [await js('window.__econ.money'), await coffees()]
    check(price > 0 && Math.abs(m0 - m1 - price) < 0.005, `buying a coffee listed at $${price} took $${(m0 - m1).toFixed(2)}`)
    check(n1 === n0 + 1, `buying a coffee left ${n1} coffees (had ${n0})`)
    // FEAT-396 (DEC-715): the shopkeeper answers a paid cart beside the shop screen, by name (a pleasantry each, once a run: the demolition step's purchase had the first).
    const word = () => js('document.getElementById("dialogue-panel").checkVisibility() ? document.getElementById("dlg-speaker").textContent + ": " + document.getElementById("dlg-text").textContent : ""')
    check(await until(async () => /^\S.*: (Pleasure doing business with you|Thanks, kid\. Come again)\.$/.test(await word()), 3000), `the coffee brought no word from the shopkeeper: "${await word()}"`)
    check(await until(async () => await word() === '', 8000), `the shopkeeper's card did not leave by itself: "${await word()}"`)
    // FEAT-403 slice 12 (DEC-805): a camp item paid for at checkout ticks "get better camping gear"
    const blanket = 'Array.from(document.querySelectorAll("#svc-screen [data-act=node][data-slot]")).find(r => /Blanket/.test(r.textContent))'
    await js(`${blanket}.click()`); await js('document.querySelector("#svc-screen .sv-kids [data-act=stow]").click()')
    check(await js('!window.__econ.goals.camp'), 'FEAT-403: a camp item in the cart ticked its goal before checkout')
    await js('document.querySelector("#svc-screen [data-act=checkout]").click()')
    check(await js('window.__econ.goals.camp === true'), `FEAT-403: the blanket's checkout did not tick camp: ${await js('JSON.stringify(window.__econ.goals)')}`)
    await sleep(1000)
    check(await js('window.__day().clockH()') === h0, 'the clock ran while the shop was open')
    await tap('Escape')
    if (await open()) await tap('Escape')   // offers up: the first Esc is back to the chooser
    check(await until(async () => !await open(), 1000), 'Esc left the shop open')
    { await sleep(300)   // FEAT-403 slice 12: the run HUD's four goal lines under the deed goal, the camp one struck
      const g = await js('({ goal: document.querySelector("#run-hud .rh-deeds")?.textContent, lines: [...document.querySelectorAll("#run-hud .rh-goals > *")].map(e => e.tagName + ":" + e.textContent) })')
      if (!/^get \d+ good deeds/.test(g.goal ?? '')) console.log(`  store: goal line "${g.goal}" is not the deed beat — goals list not checked`)
      else check(g.lines.length === 4 && g.lines.includes('S:\u2713 get better camping gear'),
        `FEAT-403: the goals list reads ${JSON.stringify(g.lines)}`) }
    // Parked on the pad with the shop shut, the prompt also says how to leave (the brake only reopens the shop).
    const leave = () => js('document.getElementById("poi-prompt").checkVisibility() && document.getElementById("poi-prompt").textContent')
    check(await until(async () => /drive off/.test(await leave() || ''), 1500), `parked at the shut store, the prompt says no way off: "${await leave()}"`)
    await tap(' ')   // brake off: the next step parks fresh
    await sleep(300)
  }],
  ['farm', async () => {
    // FEAT-230 slice 3: a farm sells for the first time (groceries, $5). Parking at one opens the same buy screen as the
    // general store, its jobs a button inside it ("go to jobs", FEAT-197) that appears only while the farm has an offer up.
    // A farm with NO offer: the shop, no jobs button. A farm WITH one: the button, the farm's own offer card, accept, a mission.
    // Pictures: wip/groceries/farm-shop.png (no offer), farm-shop-jobs.png (the jobs button).
    const vis = id => js(`document.getElementById("${id}").checkVisibility()`)
    const find = (want) => js(`(() => { const b = window.__map2d()._getBoard(); if (!b) return null
      const q = window.__map2d()._getPois().find(q => q.type === 'farm' && !q.hidden && !q.drop && !(q.park && !q.park.strip) && ((b.view(q.id, 0)?.count > 0) === ${want}))
      return q ? { h: Math.atan2(-q.tx, -q.tz), id: q.id, ...${PAD_SEAT}(q) } : null })()`)
    const shot = async (f) => { await sleep(600); const r = await client.cmd('Page.captureScreenshot', { format: 'png' }); mkdirSync('wip/groceries', { recursive: true }); writeFileSync(`wip/groceries/${f}`, Buffer.from(r.result.data, 'base64')) }
    const leave = async () => { await tap('Escape'); await until(async () => !await vis('svc-screen'), 1500); await tap(' '); await sleep(300) }
    const bare = await find(false)
    if (bare) {
      await seat(bare.x, bare.z, bare.h); await park(true)
      check(await until(() => vis('svc-screen'), 2000), 'parking at a farm with no offer opened no shop')
      const txt = await js('document.querySelector("#svc-screen").textContent')
      check(/Groceries/.test(txt) && !/My Vehicle|Parts Shop/.test(txt), `the farm's shop reads: "${txt.slice(0, 200)}"`)
      check(await js('!document.querySelector("#svc-screen [data-act=jobs]")'), 'a farm with no offer shows a dead Jobs button')
      await shot('farm-shop.png')
      await leave()
    } else console.log('  farm: no farm without an offer — the no-offer half skipped')
    const live = await find(true)
    if (!live) { console.log('  farm: no farm with an offer up — the jobs half skipped'); return }
    await seat(live.x, live.z, live.h); await park(true)
    check(await until(() => vis('svc-screen'), 2000), 'parking at a farm with an offer opened no shop')
    check(await js('!!document.querySelector("#svc-screen [data-act=jobs]") && !document.querySelector("#svc-screen [data-tab=jobs]")'), 'the farm shop has no top Jobs button although an offer is up (or still has a Jobs tab)')   // FEAT-252
    await shot('farm-shop-jobs.png')
    await js('document.querySelector("#svc-screen [data-act=jobs]").click()')
    check(await until(() => vis('mp-accept'), 2000), "the farm's jobs button did not bring up the farm's own offer card")
    await js('document.getElementById("mp-accept").click()')
    // FEAT-342: the job block is hidden while the shop it was accepted from is still open, so read the mission, not the block's visibility.
    check(await until(async () => await js('window.__mission().state === "staging"') && await js('document.querySelector("#mission-hud .hud-text").textContent.trim()'), 5000), 'accepting the farm offer started no mission')
    console.log(`  farm: shop, jobs button, offer card, accepted → mission ${await js('window.__mission().state')}`)
    await js('document.getElementById("job-cancel").click()'); await js('document.getElementById("job-cancel").click()')   // abandon: two clicks (the confirm)
    check(await until(async () => !await js('window.__mission().isOnJob()'), 3000), 'abandoning the farm job did not end it')
    await js('window.__mission().exit()')   // the abandoned job's result card hides every POI prompt: close it for the steps that follow
  }],
  ['vendor', async () => {
    // FEAT-232: the food vendor's shop — the burger on its shelf and the dinner meal's "Eat here" line (paid, 30 min, holds
    // hunger 8 h, never stowed; a discarded cart eats and charges nothing), then a burger (8 h) and gummy worms (2 h) eaten
    // from the inventory. Runs after story: SMOKE_STEPS=boot,story,vendor. Picture: wip/feat-232/vendor-shop.png.
    const park1 = async (type) => {
      const p = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === '${type}' && !q.hidden)
        return q ? { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } : null })()`)
      if (!p) return false
      await seat(p.x, p.z, p.h); await park(true)
      return await until(() => js('document.getElementById("svc-screen").checkVisibility()'), 2000)
    }
    const leave = async () => { await tap('Escape'); await sleep(300); await tap(' '); await sleep(300) }
    const row = (re) => `Array.from(document.querySelectorAll("#svc-screen [data-act=node][data-slot]")).find(r => /${re}/.test(r.textContent))`
    const day = (e) => js(`window.__day().${e}`)
    const held = async () => (await day('_fedUntilH')) - (await day('clockH()'))
    const n = (id) => js(`window.__inv.list().filter(r => r.id === "${id}").reduce((a, r) => a + r.n, 0)`)
    const money = () => js('window.__econ.money')
    const click = (sel) => js(`document.querySelector('${sel}').click()`)
    if (!await park1('foodVendor')) { console.log('  vendor: no food vendor in this region — step skipped'); return }
    await js('window.__econ.money = 50')
    await js(SHOP_IN)   // FEAT-394: step past the Shop / Jobs chooser when offers are up
    await click('#svc-screen [data-tab=shop]')
    const txt = await js('document.querySelector("#svc-screen").textContent')
    check(/Burger/.test(txt) && /Dinner meal/.test(txt), 'the food vendor lists no burger and dinner meal')
    await js(`${row('Dinner meal')}.click()`)
    await sleep(300)
    const shot = await client.cmd('Page.captureScreenshot', { format: 'png' })
    mkdirSync('wip/feat-232', { recursive: true }); writeFileSync('wip/feat-232/vendor-shop.png', Buffer.from(shot.result.data, 'base64'))
    const [m0, i0, h0] = [await money(), await js('window.__inv.list().length'), await day('clockH()')]
    const fed0 = await day('_fedUntilH')
    await click('#svc-screen .sv-kids [data-act=eat]')
    check(await money() === m0 && await day('_fedUntilH') === fed0, 'a dinner meal in the cart was paid or eaten before checkout')
    await click('#svc-screen [data-act=discard]')
    check(await money() === m0 && await day('_fedUntilH') === fed0 && await day('clockH()') === h0, 'a discarded dinner meal charged, ate or ran the clock')
    await js('window.__day()._fedUntilH = window.__day().clockH() - 1')
    await js(`${row('Dinner meal')}.click()`); await sleep(200)
    // FEAT-373: the price is the shop's (item price x the day tier), so take it from the row, not a pinned $4
    const dinnerPrice = +(await js(`(${row('Dinner meal')}.textContent.match(/[$]([0-9.]+)/) || [])[1]`))
    await click('#svc-screen .sv-kids [data-act=eat]')
    await click('#svc-screen [data-act=checkout]')
    await sleep(300)
    const dh = (await day('clockH()')) - h0
    check(dinnerPrice > 0 && Math.abs(m0 - await money() - dinnerPrice) < 0.005, `the dinner meal took $${(m0 - await money()).toFixed(2)}, not its listed $${dinnerPrice}`)
    check(Math.abs(dh - 0.5) < 0.02, `the dinner meal ran ${(dh * 60).toFixed(1)} min, not 30`)
    check(Math.abs(await held() - 8) < 0.02, `the dinner meal holds hunger ${(await held()).toFixed(2)} h, not 8`)
    check(await js('window.__inv.list().length') === i0, 'the dinner meal was stowed in the inventory')
    await js('window.__econ.money = 50')
    await js(SHOP_IN)   // FEAT-394: step past the Shop / Jobs chooser when offers are up
    await click('#svc-screen [data-tab=shop]')
    // After the full run's earlier steps every slot is taken (a bought item would wait on the swap prompt): free the potatoes' slots.
    for (const id of ['potatoCooked', 'potato']) await js(`(() => { const i = window.__inv.list().findIndex(r => r.id === '${id}'); if (i >= 0) window.__inv.drop(i) })()`)
    await js(`${row('Burger')}.click()`); await sleep(200)
    await click('#svc-screen .sv-kids [data-act=stow]')
    await click('#svc-screen [data-act=checkout]')
    check(await n('burger') === 1, `the burger bought at the vendor is not in the inventory (${await js('JSON.stringify([window.__inv.list().map(r => r.id + "x" + r.n), window.__inv.pending])')})`)
    await leave()
    await js('window.__day()._fedUntilH = window.__day().clockH() - 1')
    check(await js('window.__inv.use("burger")') && Math.abs(await held() - 8) < 0.02, `the burger holds ${(await held()).toFixed(2)} h, not 8`)
    if (!await park1('gasStation')) { console.log('  vendor: no gas station storefront — snack half skipped'); return }
    await js('window.__econ.money = 50')
    await js(SHOP_IN)   // FEAT-394: step past the Shop / Jobs chooser when offers are up
    await click('#svc-screen [data-tab=shop]')
    await js(`${row('Gummy worms')}.click()`); await sleep(200)
    await click('#svc-screen .sv-kids [data-act=stow]')
    await click('#svc-screen [data-act=checkout]')
    check(await n('gummyWorms') === 1, 'the gummy worms bought at the gas station are not in the inventory')
    await leave()
    await js('window.__day()._fedUntilH = window.__day().clockH() - 1')
    check(await js('window.__inv.use("gummyWorms")') && Math.abs(await held() - 2) < 0.02, `the gummy worms hold ${(await held()).toFixed(2)} h, not 2`)
  }],
  ['expedition', async () => {
    // FEAT-326 (DEC-507..511, 523, 527..530): the camp is open to everyone for its shop and bed; the boss run is taken THERE with
    // six good deeds, through the preparation card (src/boss-prep.js), shown at any hour; it starts at 21:18 − par − the slide
    // allowances (an earlier take skips the clock to it with energy frozen, a later one shows the card with no "go") and
    // issues 18 charges. The nine-km boss road is not driven here (test/boss-slide-proof.mjs does,
    // and fires _bossComplete at the cut-off party).
    const pois = 'window.__map2d()._getPois()'
    const camp = await js(`(() => { const q = ${pois}.find(q => q.type === 'expeditionCamp')
      return q ? { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } : null })()`)
    check(camp, 'no expedition camp in the region')
    const prompt = () => js('document.getElementById("poi-prompt").checkVisibility() && document.getElementById("poi-prompt").textContent')
    const vis = id => js(`document.getElementById("${id}").checkVisibility()`)
    const hour = () => js('window.__day().hour()')
    // FEAT-437: from the sixth deed the goal heads the list's place in the run block: first "visit", and once the camp has been seen, "join"
    const callIs = (want) => until(async () => await js('document.querySelector("#run-hud .rh-call")?.textContent') === want, 2000)
    await js(`window.__econ.goals.crew = false; window.__econ.halfPoints = ${2 * ECONOMY_PARAMS.campDeeds}`)
    check(await callIs('visit the expedition camp'), `six deeds, camp not seen: the run block's call reads "${await js('document.querySelector("#run-hud .rh-call")?.textContent')}"`)
    await js('window.__econ.halfPoints = 0')
    await seat(camp.x, camp.z, camp.h)
    // The seat sets the parking brake, and coming from a step that left it off that is a pull: the camp's card opens at once
    // and there is no prompt to read. Leave the card and let the brake go, then read it.
    if (await until(() => vis('cp-shop'), 1000)) await js('document.getElementById("cp-break").click()')
    if (await js('window.__vs.parked')) { await tap(' '); await until(() => js('!window.__vs.parked'), 2000) }
    let pr = await until(prompt, 2000) || ''
    check(/shop or rest/.test(pr) && !/take the run/.test(pr), `the camp's prompt before six deeds: "${pr}"`)
    await seat(camp.x, camp.z, camp.h)   // the pad is a slope: the truck may already be rolling too fast for a tap to hold it
    if (!await until(() => vis('cp-shop'), 1000)) await park(true)
    check(await until(() => vis('cp-shop'), 3000), 'parking at the camp with no deeds opened no card with a shelf')
    check(!await vis('cp-boss') && !await vis('mp-accept'), 'the camp card offered a run before six good deeds')
    await js('document.getElementById("cp-break").click()')   // leave
    await sleep(500)
    await js(`window.__econ.halfPoints = ${2 * ECONOMY_PARAMS.campDeeds}; window.__day()._hour = 12`)
    await tap(' '); await sleep(400); await tap(' ')
    check(await until(() => vis('cp-boss'), 3000), `${ECONOMY_PARAMS.campDeeds} deeds: the camp card offers no run`)
    check(await callIs('join the expedition party'), `six deeds, camp seen: the run block's call reads "${await js('document.querySelector("#run-hud .rh-call")?.textContent')}"`)
    await js('document.getElementById("cp-boss").click()')   // DEC-529: the card at any hour, with the window spelled out and no "go"
    check(await until(() => vis('cp-prep-back'), 2000) && !await vis('cp-prep-go'), 'at noon (after the start hour) the preparation card did not open without its "go"')
    const noon = await js('document.getElementById("cp-body").textContent')
    check(/come back between midnight and/.test(noon) && /power/.test(noon) && /tank/.test(noon), `the noon card lacks the window, power or fuel line: "${noon.slice(0, 200)}"`)
    await js('document.getElementById("cp-prep-back").click()'); await sleep(300)
    await js('document.getElementById("cp-break").click()')   // leave; back at 05:00 the run can be taken
    await sleep(500)
    await js('window.__day()._hour = 5')
    await tap(' '); await sleep(400); await tap(' ')
    check(await until(() => js('document.getElementById("cp-boss").checkVisibility() && !document.getElementById("cp-boss").disabled'), 3000), 'the run stayed refused at 05:00')
    await js('document.getElementById("cp-boss").click()')
    check(await until(() => vis('cp-prep-go'), 2000), 'the run button opened no preparation card')
    const prep = await js('document.getElementById("cp-body").textContent')
    check(/charges/.test(prep), `the preparation card lists no charges line: "${prep.slice(0, 120)}"`)
    await js('document.getElementById("cp-prep-back").click()')
    check(await until(() => vis('cp-boss'), 2000) && !await js('window.__bossRun.taken'), '"not yet" did not return to the camp card untaken')
    await js('document.getElementById("cp-boss").click()')
    await until(() => vis('cp-prep-go'), 2000)
    const e0 = await js('window.__day().energyH()'), startH = await js('window.__bossRun.clock.startH')
    await js('document.getElementById("cp-prep-go").click()')
    check(await until(() => js('window.__bossRun.taken === true'), 6000), 'go took no run')
    check(await js('window.__bossSlide.charges') === 18, `the run issued ${await js('window.__bossSlide.charges')} charges, not 18`)
    check(Math.abs(await hour() - startH) < 0.05 && startH > 5 && startH < 21.3, `the run started at ${(await hour()).toFixed(2)}, not its derived ${startH?.toFixed(2)} (DEC-527)`)
    check(Math.abs(await js('window.__day().energyH()') - e0) < 0.05, `the wait to the start hour ran energy ${e0.toFixed(2)} → ${(await js('window.__day().energyH()')).toFixed(2)} h (DEC-529: frozen)`)
    check(Math.abs(await js('window.__bossRun.deadlineH - window.__day().clockH() + window.__day().hour()') - 21.3) < 0.01, 'the attempt does not end at 21:18 (DEC-527)')
    // DEC-528: the road left at the top, the charges in the mission terms box.
    check(await until(() => js('/to the cut-off party/.test(document.getElementById("mission-hud").textContent) && document.getElementById("mission-hud").checkVisibility()'), 2000), 'no distance-left line at the top during the attempt')
    check(await until(() => js('/Charges\\s*18/.test(document.getElementById("job-promise").textContent)'), 2000), `no Charges row in the terms box: "${await js('document.getElementById("job-promise").textContent')}"`)
    // A reload mid-attempt ends it aloud, back at the camp at 22:00 (owner, 2026-12-22: no restoring it, no save scumming).
    await js('window.__autosave()')
    await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?seed=6` })
    check(await until(() => js('window.__rsReady === true && document.getElementById("mm-continue")?.offsetParent != null'), 30000, 250), 'mid-attempt reload: no continue button')
    await js('document.getElementById("mm-continue").click()')
    check(await until(() => js('!!window.__bossRun && document.getElementById("resume-card").style.display === "flex"'), 60000, 250), 'mid-attempt reload: the run never resumed')
    await tap('F8')
    check(await until(() => js('(e => e.checkVisibility() && /the run is off/.test(e.textContent))(document.getElementById("say-toast"))'), 10000, 50), 'mid-attempt reload: nothing said the attempt was over')
    check(Math.abs(await hour() - 22) < 0.1 && !await js('window.__bossRun.taken'), `mid-attempt reload: ${(await hour()).toFixed(2)} h, not a failed attempt at 22:00`)
    check(await js('!document.getElementById("camp-fade").classList.contains("on")'), 'mid-attempt reload: the line was said under the black')
    await sleep(1000)
    // Stand the run down for the steps after (its nightfall would fail it and teleport the truck to the camp mid-step): the
    // test-side mirror of _bossFail without its teleport (taken off, the barrier row back, the charges spent).
    await js('(b => { b.taken = false; b.deadlineH = null; window.__bossSlide.charges = 0; window.__poi().closeBossGate(b.gate) })(window.__bossRun)')
    await js('window.__day()._hour = 12')
    await sleep(500)
    // DEC-533: a teleport disarms the edge return (a look, not a bounce), but being on the way out re-arms it, so a truck at the
    // camp that goes past the boss road's barrier untaken is always returned (the owner's 11-28 drive went 1.2 km up it).
    await seat(camp.x, camp.z, camp.h)
    check(await until(() => js('window.__edgeArmed()'), 2000), 'seated at the camp (on the way out), the edge return stayed disarmed')
  }],
  ['toasts', async () => {
    // BUG-297: an alert toast never shows over an open window (it is UNDER them: index.html z-index) and never meets the HUD dock
    // (it sits below it, --dock-b). Forces every strip toast on, then at 1600x900 Small and 1280x720 Big with nothing open / the
    // diagnostics / the map open, samples each toast with elementFromPoint: the toast must not be the TOPMOST thing at any point
    // inside an open window's box, and its rectangle must not meet #hud-dock. SMOKE_STEPS=boot,story,toasts (a STORY run: its dock holds the energy / hunger / money blocks). TOAST_LOG=1 prints the table.
    const IDS = ['spawn-toast', 'ignition-hint', 'reset-countdown', 'machine-word', 'stranded-hint']
    const measure = () => js(`(() => { const WIN = ['dmg-screen', 'inv-screen', 'svc-screen', 'map-window', 'mission-panel', 'dialogue-panel', 'pause-menu']
        .map(i => document.getElementById(i)).filter(e => e && e.checkVisibility())
      const dock = document.getElementById('hud-dock').getBoundingClientRect(), out = []
      for (const id of ${JSON.stringify(IDS)}) { const e = document.getElementById(id); e.textContent ||= 'x'; e.style.opacity = '1'; e.style.pointerEvents = 'auto'
        const r = e.getBoundingClientRect(); let over = 0
        for (let x = r.left + 2; x < r.right; x += 8) for (let y = r.top + 2; y < r.bottom; y += 6) {
          const top = document.elementFromPoint(x, y)
          if ((top === e || e.contains(top)) && WIN.some(w => { const b = w.getBoundingClientRect(); return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom })) over++ }
        out.push({ id, over, dock: !(r.right < dock.left || r.left > dock.right || r.bottom < dock.top || r.top > dock.bottom), dockPx: Math.max(0, Math.min(r.bottom, dock.bottom) - Math.max(r.top, dock.top)), dockBottom: Math.round(dock.bottom), wins: WIN.map(w => w.id).join('+') || 'none' })
        e.style.opacity = ''; e.style.pointerEvents = '' }
      return out })()`)
    // The Esc handler returns early while the pointer is locked (it is the browser's lock-release, main.js ~10628), so a tap can
    // miss in the headless browser: retry up to 3 times while a menu is still open (the feature closes fine; the key was eaten).
    const closeWin = async open => { for (let i = 0; i < 3; i++) { await tap(open === 'diag' ? 'Escape' : 'm'); await sleep(300); if (!(await js('window.__openMenus().length'))) return } }
    await park()   // the diagnostics (V) open only with the truck parked
    const rows = [], bad = []
    for (const [w, h, sc] of [[1600, 900, 'small'], [1280, 720, 'big']]) {
      await client.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
      await js(`__applyUiScale(${sc === 'big' ? 140 : 100})`); await sleep(500)
      if (process.env.TOAST_NODOCK) await js("document.body.style.removeProperty('--dock-b')")   // the BEFORE: the toasts as they sat without the dock offset
      for (const open of ['none', 'diag', 'map']) {
        if (open === 'diag') await tap('v')
        if (open === 'map') await tap('m')
        await sleep(400)
        if (open !== 'none') check(await js(open === 'diag' ? 'document.getElementById("dmg-screen").classList.contains("open")' : 'window.__map2d().isOpen()'), `${open} did not open at ${w}x${h}`)
        if (process.env.TOAST_SHOTS) {   // TOAST_SHOTS=<dir>: the before/after pictures, toasts forced on
          await js(`for (const id of ${JSON.stringify(IDS)}) { const e = document.getElementById(id); e.textContent ||= 'the rear shocks are badly worn'; e.style.opacity = '1' }`); await sleep(1200)
          const sh = await client.cmd('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(process.env.TOAST_SHOTS, `${open}-${w}.png`), Buffer.from(sh.result.data, 'base64'))
        }
        for (const m of await measure()) {
          rows.push(`${w}x${h} ${sc} ${open}: ${m.id} over-window=${m.over} dock=${m.dock} dockOverlapPx=${m.dockPx} dockBottom=${m.dockBottom}`)
          if (m.over !== 0 || m.dock) bad.push(`BUG-297 ${w}x${h} ${sc} ${open}: toast ${m.id} shows over ${m.wins} or meets the dock (over=${m.over} dock=${m.dock})`)
        }
        await closeWin(open)
        await sleep(300)
      }
    }
    // BUG-297 (DEC-607): a toast fired with a window open is QUEUED (not visible), and shows, in the order fired, when the last window closes.
    const T = id => js(`(() => { const e = document.getElementById('${id}'); return e.style.opacity === '1' && getComputedStyle(e).visibility === 'visible' })()`)
    await client.cmd('Emulation.clearDeviceMetricsOverride'); await js('__applyUiScale(100)'); await sleep(300)
    const shot = async n => { if (!process.env.TOAST_SHOTS) return; const sh = await client.cmd('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(process.env.TOAST_SHOTS, n + '.png'), Buffer.from(sh.result.data, 'base64')) }
        for (const open of ['diag', 'map']) {
      await tap(open === 'diag' ? 'v' : 'm'); await sleep(400)
      await js('window.__toasts.spawn(); window.__toasts.ignition()'); await sleep(300)
      check(!await T('spawn-toast') && !await T('ignition-hint'), `BUG-297: a toast is visible with ${open} open`)
      await shot(`queued-under-${open}`)
      check(JSON.stringify(await js('window.__toasts.queued()')) === '["spawn-toast","ignition-hint"]', `BUG-297: the queue under ${open} is not [spawn, ignition] in order`)
      await closeWin(open); await sleep(500)
      await until(async () => await T('spawn-toast') && await T('ignition-hint'), 2500)   // the flush rides a frame: a loaded box can be slow to draw one
      await shot(`queued-after-${open}`)
      check(await T('spawn-toast') && await T('ignition-hint') && !(await js('window.__toasts.queued()')).length, `BUG-297: the queued toasts did not show after ${open} closed: ${JSON.stringify(await js(`({ menus: window.__openMenus(), q: window.__toasts.queued(), pause: getComputedStyle(document.getElementById('pause-menu')).display, winOpen: document.body.classList.contains('win-open'), op: ['spawn-toast','ignition-hint'].map(i => document.getElementById(i).style.opacity) })`))}`)
      await sleep(3400)   // let them run their hold out
    }
    if (process.env.TOAST_LOG) console.log(rows.join('\n'))
    check(!bad.length, `${bad.length} of ${rows.length}: ${bad[0]}`)
    await client.cmd('Emulation.clearDeviceMetricsOverride'); await js('__applyUiScale(100)')
    console.log(`  toasts: ${rows.length} samples, none over a window or the dock`)
  }],
  ['towCard', async () => {
    // BUG-293: the Recovery card opened from the side menu must not overlap the menu column or the job card, with and without a job
    // held, at 1600x900 and Big 1280x720. TOW_SHOTS=<dir> writes the pictures. Runs after story: SMOKE_STEPS=boot,story,towCard.
    const held = () => js('["countdown", "loading", "staging", "running"].includes(window.__mission().state)')
    const rects = () => js(`(() => { const R = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] }
      const vis = e => e && e.checkVisibility() && e.getBoundingClientRect().width > 0
      const rc = document.getElementById('recovery-card'); const c = R(rc)
      const others = ['hud-icons', 'jb-panel', 'job-cancel', 'camp-prompt'].map(id => document.getElementById(id)).filter(vis)
        .concat([...document.querySelectorAll('#park-zone .hud-row, #hud-icons .hud-row')].filter(vis)).filter(e => !e.contains(rc) && !rc.contains(e))
      return others.map(e => { const o = R(e); return { id: e.id || e.className, w: Math.min(c[2], o[2]) - Math.max(c[0], o[0]), h: Math.min(c[3], o[3]) - Math.max(c[1], o[1]) } })
        .filter(o => o.w > 0.5 && o.h > 0.5) })()`)
    const over = []
    // The tow row hides on any POI's ground (_atPoi), and the full run arrives here parked at the expedition camp: stand 150 m off first.
    if (await js('document.getElementById("recovery-row").style.display !== "flex"')) {
      const p = await js('({ x: window.__vs.position.x + 150, z: window.__vs.position.z, h: 0 })')
      await seat(p.x, p.z, p.h)
    }
    for (const hasJob of [false, true]) {
      if (hasJob) {
        await js('window.__mission().enter()')
        check(await until(() => js('window.__mission().state === "offer"'), 10000), 'the quick job never reached its offer')
        await js('document.getElementById("mp-accept").click()')
        check(await until(held, 10000), 'accepting the quick job held nothing')
      }
      await park()
      check(await js('window.__vs.parked'), 'the truck did not park')
      for (const [w, h, sc] of [[1600, 900, 'small'], [1280, 720, 'big']]) {
        await client.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
        await js(`__applyUiScale(${sc === 'big' ? 140 : 100})`)
        for (const list of ['hud-list', 'hud-menu-on']) {
          await js(`document.body.classList.add('${list}')`)
          await js('document.getElementById("recovery-icon").click()')
          check(await until(() => js('document.getElementById("recovery-card").checkVisibility()'), 3000), 'the Recovery card did not open')
          await sleep(400)
          const tag = `${hasJob ? 'job' : 'nojob'}-${w}-${list}`
          if (process.env.TOW_SHOTS) { mkdirSync(process.env.TOW_SHOTS, { recursive: true })
            writeFileSync(`${process.env.TOW_SHOTS}/${tag}.png`, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
          const bad = await rects()
          console.log(`  towCard ${tag}: overlaps ${JSON.stringify(bad.map(o => `${o.id} ${Math.round(o.w)}x${Math.round(o.h)}`))}`)
          if (bad.length) over.push(`${tag}: ${bad.map(o => `${o.id} ${Math.round(o.w)}x${Math.round(o.h)}`).join(', ')}`)
          await js('document.getElementById("recovery-icon").click()')
          await js(`document.body.classList.remove('${list}')`)
        }
      }
    }
    await client.cmd('Emulation.clearDeviceMetricsOverride', {})
    await js('__applyUiScale(100)')
    check(over.length === 0, `BUG-293: the Recovery card overlaps: ${over.join(' | ')}`)
    await js('document.getElementById("job-cancel").click()'); await js('document.getElementById("job-cancel").click()')
    await js('window.__mission().exit()')
  }],
  ['campJob', async () => {
    // BUG-291 (DEC-051: a job is player state): with a job in hand the expedition camp still shows its prompt and its card
    // (bed, shelf, fire). The card must not offer the boss run on top of the held job, and the job stays held throughout.
    // Needs the deeds from the 'expedition' step above (halfPoints at the camp threshold).
    const camp = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'expeditionCamp')
      return q ? { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } : null })()`)
    check(camp, 'no expedition camp in the region')
    const vis = id => js(`document.getElementById("${id}").checkVisibility()`)
    const held = () => js('["countdown", "loading", "staging", "running"].includes(window.__mission().state)')
    await js(`window.__econ.halfPoints = ${2 * ECONOMY_PARAMS.campDeeds}`)
    await js('window.__mission().enter()')   // the Quick Job: a mission of its own, no board
    check(await until(() => js('window.__mission().state === "offer"'), 10000), 'the quick job never reached its offer')
    await js('document.getElementById("mp-accept").click()')
    check(await until(held, 10000), `accepting the quick job left the mission in "${await js('window.__mission().state')}"`)
    await seat(camp.x, camp.z, camp.h)
    check(await held(), 'the teleport to the camp dropped the held job')
    const pr = await until(() => js('document.getElementById("poi-prompt").checkVisibility() && document.getElementById("poi-prompt").textContent'), 2000) || ''
    check(/shop or rest/.test(pr) && !/take the run/.test(pr), `the camp's prompt with a job held: "${pr}"`)
    if (await js('window.__vs.parked')) { await tap(' '); await sleep(400) }
    await tap(' ')
    check(await until(() => vis('cp-shop'), 3000), 'parking at the camp with a job held opened no camp card')
    check(!await vis('cp-boss') && !await vis('mp-accept'), 'the camp card offered a run or a second job while one was held')
    check(await held(), 'opening the camp card dropped the held job')
    await js('document.getElementById("cp-break").click()')   // leave
    await sleep(500)
    await js('document.getElementById("job-cancel").click()'); await js('document.getElementById("job-cancel").click()')   // abandon: two clicks (the confirm)
    check(await until(async () => !await js('window.__mission().isOnJob()'), 3000), 'abandoning the quick job did not end it')
    await js('window.__mission().exit()')
  }],
  // FEAT-65: the camp's own demolition line (the requisition is open from the step above). Taken at the
  // camp it starts there (no approach); its targets stand as models along the route's last km; near
  // the truck they are bodies, ASLEEP until touched; a kicked one counts smashed on the HUD. Slice 2:
  // arriving at the site's end with targets standing settles nothing; FEAT-267: the rank bar shows, the GPS
  // leg turns back to a standing cluster and moves on as each falls, and the last one down settles the
  // line wherever the truck is, lettered on time.
  // FEAT-154: a road out of the area. Full throttle at its barricade row: the loose barricades get
  // smashed aside, past the fade line the screen goes black, and the truck comes back on a road inside
  // the return radius facing in, with every barricade back where it stood.
  ['edge', async () => {
    // DEC-509 / FEAT-326: the fade leaves the open exit, the camp leg and the boss road alone (sparedOnWay, 25 m), so the row under test
    // is the first one on none of them: a CLOSED exit's.
    const P = await js(`(() => { const p = window.__poi(), w = window.__bossWorld, c = p._built
      const near = (way, x, z) => { const s = way?.seg; if (!s) return false
        for (let i = 0; i < s.length; i += 4) { const ax = s[i], az = s[i + 1], dx = s[i + 2] - ax, dz = s[i + 3] - az, L2 = dx * dx + dz * dz
          const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0
          if (Math.hypot(ax + dx * t - x, az + dz * t - z) <= 30) return true } return false }
      const b = p.barricades().find(b => !near(w?.way, b.x, b.z) && !near(w?.wayBoss, b.x, b.z) && !near(w?.bulge, b.x, b.z))
      return { b, c } })()`)
    // Steps share one session and build on each other (INFRA-15): the rows exist only in the run the "story" step starts.
    check(P.b, 'no barricade row: the edge step needs the run the "story" step starts — SMOKE_STEPS=boot,story,edge')
    const f = { x: -Math.sin(P.b.yaw), z: -Math.cos(P.b.yaw) }   // the striped face: back into the area
    // A row far off is plain models; near the truck its three barricades are loose bodies (main.js).
    const row = `window.__debris._live.filter(r => r.kind === "roadBarrier" && Math.hypot(r.mesh.position.x - ${P.b.x}, r.mesh.position.z - ${P.b.z}) < 8)`
    check(await js(`${row}.length`) === 0, 'a row 2 km from the truck already has bodies (they would fall through the world)')
    await seat(P.b.x + f.x * 150, P.b.z + f.z * 150, Math.atan2(f.x, f.z))   // first OUTSIDE the bodies' 120 m, to let the ground stream (INFRA-15)
    await simFor(5)
    // On the road's centerline: P.b is the row's first barricade, 3.56 m off it here, and from there the truck, unsteered at full throttle, has its
    // outer wheels on a gravel road's rolled-off edge (DEC-901), where the spinning rear walks downhill. This step is about the fade.
    const mid = await js(`(() => { const R = window.__roadSys(), x = ${P.b.x + f.x * 30}, z = ${P.b.z + f.z * 30}, nr = R._resolveRoadSurface(x, z)
      if (!nr) return { x, z }
      const lat = (x - nr.point.x) * nr.tangent.z - (z - nr.point.z) * nr.tangent.x
      return { x: x - lat * nr.tangent.z, z: z + lat * nr.tangent.x } })()`)
    await seat(mid.x, mid.z, Math.atan2(f.x, f.z))   // 30 m inside, nose at the row
    check(await until(() => js(`(window.__edgeRow = ${row}).length === 3`), 2000), `the row near the truck has ${await js(`${row}.length`)} bodies, want 3`)
    await simFor(1)   // settled on the deck
    const pos = 'window.__edgeRow.map(r => r.mesh.position.toArray())'
    const before = await js(pos)
    await crank()
    if (await js('window.__vs.parked')) await tap(' ')
    const black = 'document.getElementById("camp-fade").classList.contains("on")'
    // Moved is latched in-page, every rendered frame: the fade stands the row again EDGE_FADE_S (wall) after it goes
    // black, and under load the poll below saw black only after that, reading a row already back (INFRA-15).
    await js(`window.__edgeMoved = false; { const rows = window.__edgeRow, b0 = ${JSON.stringify(before)}
      const f = () => { if (rows.some((r, i) => Math.hypot(r.mesh.position.x - b0[i][0], r.mesh.position.z - b0[i][2]) > 0.5)) window.__edgeMoved = true
        else if (rows.every(r => window.__debris._live.includes(r))) requestAnimationFrame(f) }
      requestAnimationFrame(f) }`)
    await key('w', true)
    const went = await untilSim(() => js(black), 20)
    const smashed = went && await js('window.__edgeMoved')
    await key('w', false)
    check(went, `the edge never faded: the truck at ${(await js(`Math.hypot(window.__car().x - ${P.c.x}, window.__car().z - ${P.c.z})`)).toFixed(0)} m`)
    check(smashed, 'the truck reached the fade line without moving a barricade')
    check(await until(async () => !await js(black), 5000, 100), 'the screen stayed black')
    const back = await js(`(() => { const p = window.__car(), q = window.__vs.quaternion
      const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y))   // the truck's nose, (0, 0, -1) rotated
      return { r: Math.hypot(p.x - ${P.c.x}, p.z - ${P.c.z}), inward: (${P.c.x} - p.x) * fx + (${P.c.z} - p.z) * fz } })()`)
    check(back.r <= P.c.r - 100 - 9 && back.inward > 0, `came back at ${back.r.toFixed(0)} m, ${back.inward > 0 ? 'facing in' : 'facing OUT'}`)
    // The row stands again as models and the 10 Hz poll makes it bodies once more, dropped 1 cm onto the deck: read
    // it the way `before` was — three bodies, then a sim second to settle (INFRA-08: under load the respawn lags the
    // fade, and a read a wall second after it caught the new bodies mid-settle, 5–7 cm off; idle reads 0.0 cm).
    await until(() => js(`${row}.length === 3`), 2000)
    const after = await js(`${row}.map(r => r.mesh.position.toArray())`)
    const off = after.length === 3 ? Math.max(...after.map((p, i) => Math.hypot(p[0] - before[i][0], p[1] - before[i][1], p[2] - before[i][2]))) : Infinity
    // 15 cm, not 5: a 1 cm drop onto the sloped deck rocks to rest a few cm from where it landed, and under load that
    // landing is not repeatable — Box3D orders contacts by body creation, and streaming creates terrain/prop bodies in
    // another order (measured 11-06 at 6×: the first row's rest scatters 1–2 cm run to run, the reset row lands 1–6 cm
    // from it, both at rest 3 sim-s later; idle, 0.0 cm). Not reset at all is meters: a knock is > 0.5 m above.
    check(off < 0.15, `the barricades are not back: ${after.length}/3, worst ${off.toFixed(2)} m off · Δxyz ${JSON.stringify(after.map((p, i) => p.map((v, k) => +(v - before[i][k]).toFixed(2))))}`)
    console.log(`  edge: smashed through, back at ${back.r.toFixed(0)} m facing in, the row reset (worst ${(off * 100).toFixed(1)} cm)`)
  }],
  ['papers', async () => {
    // FEAT-141: Larry's round — any N of the customers against a deadline, the size chosen among the
    // unlocked rungs. Unlock the 7, park at Larry's, read his briefing, and walk the size row.
    const larry = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'larrysHouse')
      return q ? { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } : null })()`)   // FEAT-318: his strip
    if (!larry) { console.log('  papers: no Larry in this region — step skipped'); return }
    await js('window.__paper.runPaper.tier = 1')
    await seat(larry.x, larry.z, larry.h)
    const state = () => js('window.__paper.system.state')
    // Releasing the brake on Larry's pad can let the truck roll before it latches again; while the
    // prompt still asks for the brake, pull it again.
    for (let i = 0; i < 3 && await state() === 'idle'; i++) {
      await park(true)
      await until(async () => await state() !== 'idle', 1500)
    }
    const dlg = () => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"')
    for (let i = 0; i < 20 && await state() !== 'offer'; i++) { if (await dlg()) await tap('Enter'); await sleep(300) }
    check(await until(async () => await state() === 'offer', 5000), `Larry offered no round: state ${await state()} · ${JSON.stringify(await js(`(() => {
      const q = window.__map2d()._getPois().find(q => q.type === 'larrysHouse'), c = window.__car(), b = window.__map2d()._getBoard()
      return { prompt: document.getElementById('poi-prompt').textContent.slice(0, 80), parked: window.__vs.parked, mission: window.__mission().state,
               d: Math.hypot(c.x - q.x, c.z - q.z).toFixed(1), slot: b?.status(q.id), park: !!q.park, drop: !!q.drop } })()`))}`)
    const view = () => js(`(() => { const p = window.__paper.system
      return { n: p.route?.customers.length, sizes: [...document.querySelectorAll('#pp-sizes button')].map(b => b.textContent + (b.classList.contains('on') ? '*' : '')).join(' '),
               deadline: /time limit/i.test(document.getElementById('pp-body').textContent) } })()`)
    const top = await view()
    check(top.n === 7 && top.sizes === '4 7*' && top.deadline, `Larry's offer: ${JSON.stringify(top)} — want 7 customers, sizes "4 7*" and a time limit`)   // BUG-134: the ladder 4 / 7 / 9 / 11
    // FEAT-133: a card's first D-pad / arrow press lands on its main action, not the size row above it.
    await tap('ArrowDown')
    check(await js('document.querySelector("#paper-panel .nav-focus")?.id') === 'pp-accept',
      `the first arrow press on Larry's card highlighted "${await js('document.querySelector("#paper-panel .nav-focus")?.textContent')}", not "start the route"`)
    await js('document.querySelector("#pp-sizes button[data-size=\'0\']").click()')
    const small = await view()
    check(small.n === 4 && small.sizes === '4* 7', `picking the 4: ${JSON.stringify(small)}`)
    console.log(`  papers: Larry offers ${top.sizes.replace('*', '')} — plotted ${top.n}, then ${small.n}`)
    // FEAT-133 on a LIVE round (until now only with throwReady forced): take the 4, leave Larry's
    // circle, get rolling on a fake pad, aim with the right stick and TAP RB — a paper leaves the truck.
    await js('document.getElementById("pp-accept").click()')
    check(await until(async () => await state() === 'staging', 2000), `accepting did not stage the round: ${await state()}`)
    const out = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'larrysHouse')
      return { x: q.roadX + q.tx * 40, z: q.roadZ + q.tz * 40, h: Math.atan2(-q.tx, -q.tz) } })()`)
    await seat(out.x, out.z, out.h)
    await crank()
    await padOn()
    await js('__fp.b[7] = 0.7')   // RT: rolling past the 5 mph throw floor
    check(await untilSim(() => js('window.__vs.velocity.length() > 3'), 8), `the fake pad did not get the truck rolling: ${(await js('window.__vs.velocity.length()')).toFixed(1)} m/s`)
    check(await until(async () => await state() === 'running', 3000), `leaving Larry's circle did not start the round: ${await state()}`)
    // FEAT-311: the top line leads with the road distance to the next house, the last house's in parentheses.
    const ppHud = () => js('document.querySelector("#paper-hud .hud-text").textContent')
    check(await until(async () => /^[\d.,]+ (mi|ft) \([\d.,]+ (mi|ft)\) · 0 \/ 4 delivered/.test(await ppHud()), 2000),
      `the running round's top line shows no "next house (last house)" distance: "${await ppHud()}"`)
    if (process.env.PAPER_SHOT) writeFileSync(process.env.PAPER_SHOT, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 })).result.data, 'base64'))
    console.log(`  papers: the top line reads "${(await ppHud()).trim()}"`)
    const stock0 = await js('window.__paper.system.stock()')
    await js('__fp.axes[2] = 0.7'); await frames(4, 150)          // aim: the right stick
    // A TAP of RB: pressed for ONE pad poll and let go in-page on the next frame. gamepad.js times the tap in
    // WALL ms (throwTapMs 200) and a longer press becomes the handbrake — under load, 3 frames + 80 ms + a CDP
    // round trip ran past it and no paper flew (INFRA-08). The poll's rAF callback (requestAnimationFrame, the
    // browser's once-per-frame hook) was queued in the last frame, ahead of this one, so it sees the press first.
    await js('__fp.b[5] = 1; requestAnimationFrame(() => { __fp.b[5] = 0 })')
    check(await until(async () => await js('window.__paper.system.stock()') === stock0 - 1, 2000),
      `an RB tap while aiming on a live round threw no paper: stock ${stock0} → ${await js('window.__paper.system.stock()')}`)
    await js('__fp.b[7] = 0; __fp.axes[2] = 0'); await frames(2, 60)
    // FEAT-277: the paper is an engine body now — it must come to rest and be scored (in flight back to 0,
    // a read-out shown) within maxFlightS of sim time, never hang in the air.
    check(await untilSim(() => js('window.__paper.system.run.inFlight === 0'), 10),
      `the thrown paper never came to rest: ${await js('window.__paper.system.run.inFlight')} still in flight after 10 s`)
    check(await js('document.getElementById("throw-readout").style.display') === 'block', 'a paper came to rest and no throw read-out showed')
    console.log(`  papers: a pad RB tap threw a paper on the live round (stock ${stock0} → ${stock0 - 1}); it came to rest and scored`)
    // BUG-354: the same throw from the cockpit view (C twice): the reticle comes up, a paper leaves, and the view is still the cockpit.
    await tap('c'); await tap('c')
    await js('__fp.b[7] = 0.7')
    check(await untilSim(() => js('window.__vs.velocity.length() > 3'), 8), 'the truck did not get rolling again for the cockpit throw')
    await js('__fp.axes[2] = 0.7'); await frames(4, 150)
    check(await js('document.getElementById("aim-reticle").style.display') === 'block', 'the cockpit view showed no aim reticle with the right stick over')
    await js('__fp.b[5] = 1; requestAnimationFrame(() => { __fp.b[5] = 0 })')
    check(await until(async () => await js('window.__paper.system.stock()') === stock0 - 2, 2000),
      `an RB tap in the cockpit view threw no paper: stock ${await js('window.__paper.system.stock()')} (want ${stock0 - 2})`)
    await js('__fp.b[7] = 0; __fp.axes[2] = 0'); await frames(2, 60)
    check(await untilSim(() => js('window.__paper.system.run.inFlight === 0'), 10), 'the paper thrown from the cockpit never came to rest')
    check(await js('document.getElementById("cluster").style.visibility') === 'hidden', 'the throw left the cockpit view')
    console.log('  papers: and one from the cockpit view')
    // BUG-354 × FEAT-436: and one while REVERSING, the head round at the back window. The aimed look holds while the paper flies
    // (sampled every frame in the page), then the head goes back to the rear view, not to the road ahead.
    const headYaw = `(() => { const c = window.__cam(), d = c.position.clone().set(0, 0, -1).applyQuaternion(window.__vs.quaternion.clone().invert().multiply(c.quaternion))
      return Math.atan2(-d.x, -d.z) * 180 / Math.PI })()`
    await js('__fp.b[6] = 0.7')
    check(await untilSim(() => js(`${headYaw} < -150`), 15), `backing up in the cockpit did not turn the head to the back: ${(await js(headYaw)).toFixed(0)} deg at ${(await js('window.__vs.velocity.length()')).toFixed(1)} m/s`)
    await js('__fp.b[6] = 0.35; __fp.axes[2] = -0.7')   // the stick brings the look in from the back
    check(await untilSim(() => js(`${headYaw} > -125`), 5), `the stick did not turn the look while reversing: ${(await js(headYaw)).toFixed(0)} deg`)
    await js(`__fp.axes[2] = 0; __fp.b[5] = 1; window.__revYaw = []; requestAnimationFrame(() => { __fp.b[5] = 0; const f = () => {
      const n = window.__paper.system.run.inFlight; if (n) window.__revYaw.push(${headYaw}); if (n || !window.__revYaw.length) requestAnimationFrame(f) }; f() })`)
    check(await until(async () => await js('window.__paper.system.stock()') === stock0 - 3, 2000),
      `an RB tap while reversing in the cockpit threw no paper: stock ${await js('window.__paper.system.stock()')} (want ${stock0 - 3})`)
    check(await untilSim(() => js('window.__paper.system.run.inFlight === 0'), 10), 'the paper thrown while reversing never came to rest')
    const [yLo, yHi, yN] = await js('[Math.min(...__revYaw), Math.max(...__revYaw), __revYaw.length]')
    check(yN > 5 && yHi - yLo < 8 && yLo > -140, `the aimed look did not hold while the paper flew in reverse: ${yLo.toFixed(0)} to ${yHi.toFixed(0)} deg over ${yN} frames`)
    check(await untilSim(() => js(`${headYaw} < -150`), 5), `after the throw the head did not go back to the rear view: ${(await js(headYaw)).toFixed(0)} deg, parked ${await js('window.__vs.parked')}, ${(await js('window.__vs.velocity.length()')).toFixed(1)} m/s`)
    await js('__fp.b[6] = 0'); await frames(2, 60)
    console.log(`  papers: and one while reversing: the look held at ${yLo.toFixed(0)} to ${yHi.toFixed(0)} deg for ${yN} frames, then went back to the rear view`)
    await tap('c')   // back to the chase
    // Put the round down: parked, two clicks of the abandon button, then continue off the card.
    await park()
    // The abandon button reads "parked" off the ~10 Hz HUD poll; a click right after the latch can
    // land before the poll has seen it, so the two clicks are retried until the round ends.
    for (let i = 0; i < 4 && await state() !== 'done'; i++) {
      await frames(4, 250)
      await js('document.getElementById("job-cancel").click()'); await js('document.getElementById("job-cancel").click()')
      await until(async () => await state() === 'done', 600)
    }
    check(await state() === 'done', `abandoning did not end the round: ${await state()} · ${JSON.stringify(await js(`(() => { const b = document.getElementById('job-cancel')
      return { parked: window.__vs.parked, v: +window.__vs.velocity.length().toFixed(2), label: b.textContent, armed: b.classList.contains('armed'), hud: b.parentElement?.id, shown: b.style.display } })()`))}`)
    // BUG-109: a RESULT card lets the pad drive through it — A / X shift, LB clutch, RB handbrake — until
    // the D-pad puts its highlight on it; then A presses continue.
    await js('window.__padKeys = []; addEventListener("keydown", e => window.__padKeys?.push(e.key), true)')
    for (const i of [0, 2, 4]) await btn(i)
    const sent = await js('window.__padKeys.join(" ")')
    check(sent === 'e q Shift' && await state() === 'done', `A, X, LB on the result card sent "${sent}" (want "e q Shift"), round ${await state()}`)
    await btn(5); const rb1 = await js('window.__vs.parked'); await btn(5)
    check(!rb1 && await until(() => js('window.__vs.parked'), 1000), `RB on the result card did not work the handbrake: parked → ${rb1} → ${await js('window.__vs.parked')}`)
    await btn(13)
    check(await navFocus() === 'pp-accept', `the D-pad on the result card highlighted "${await navFocus()}", not continue`)
    await btn(0)
    check(await until(async () => await state() === 'idle', 2000), `A on the highlighted continue left the round card up: ${await state()}`)
    await js('window.__padKeys = null')
    await padOff()
    console.log('  papers: the result card drove through on the pad (A/X/LB/RB), then D-pad + A continued')
    await js('window.__paper.runPaper.tier = 0')
    await tap(' ')   // brake off: the next step parks fresh
    await sleep(300)
  }],
  // BUG-219 (DEC-337): parked at a giver with its offer card up over the map, Q / E flip the offers (the keyboard twins of LB / RB)
  // and pad X does nothing. The legend sits in the sheet's top-right corner there and everywhere, clear of the card. Runs after
  // story: SMOKE_STEPS=boot,story,mapGiver. Pictures with MAPGIVER_SHOTS=<dir>: giver-1600.png, giver-big-1280.png, map-1600.png.
  ['mapGiver', async () => {
    const p = await js(`(() => { const b = window.__map2d()._getBoard(); if (!b) return null
      const q = window.__map2d()._getPois().find(q => q.jobs && !q.hidden && !q.drop && !(q.park && !q.park.strip) && q.type !== 'expeditionCamp'
        && b.status(q.id)?.family === 'delivery' && b.view(q.id, 0)?.count > 0)
      return q ? { h: Math.atan2(-q.tx, -q.tz), type: q.type, ...${PAD_SEAT}(q) } : null })()`)
    if (!p) { console.log('  mapGiver: no plain delivery giver with a live offer — step skipped'); return }
    const vis = id => js(`document.getElementById("${id}").checkVisibility()`)
    const shot = async (f) => { if (!process.env.MAPGIVER_SHOTS) return; mkdirSync(process.env.MAPGIVER_SHOTS, { recursive: true }); await frames(10, 400)
      writeFileSync(`${process.env.MAPGIVER_SHOTS}/${f}`, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
    await seat(p.x, p.z, p.h)
    await park(true)
    if (SHOP_TYPES.has(p.type)) { check(await until(() => vis('svc-screen'), 2000), `parking at the ${p.type} opened no shop screen`); await js('document.querySelector("#svc-screen [data-act=jobs]")?.click()') }
    check(await until(() => vis('mp-accept'), 2000), `parking at the ${p.type} pad opened no offer`)
    if (!await js('window.__map2d().isOpen()')) await js('document.getElementById("mp-map").click()')   // DEC-573: the card's go to map
    check(await until(() => js('window.__map2d().isOpen()'), 2000), 'the card\'s go to map did not open the map')
    // the next frame puts map-open on the body, which moves the card off the legend's corner: read the layout after it, not before
    check(await until(() => js('document.body.classList.contains("map-open")'), 2000), 'the open map never marked the page map-open')
    const geo = () => js(`(() => { const r = id => { const b = document.getElementById(id).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height } }
      return { open: window.__map2d().isOpen(), win: r('map-window'), legend: r('map-legend'), sheet: r('map2d'), card: r('mission-panel'),
        idx: window.__mission().offerIdx, n: window.__mission().offers.length } })()`)
    const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b
    const inside = (a, b) => a.l >= b.l - 1 && a.r <= b.r + 1 && a.t >= b.t - 1 && a.b <= b.b + 1
    const state = async (what, clear = true) => {
      const g = await geo()
      check(g.open, `${what}: the map is not open behind the offer card`)
      check(g.win.w - g.sheet.w < 4, `${what}: the sheet does not fill the map window (${g.sheet.w} of ${g.win.w} px)`)
      check(inside(g.legend, g.sheet), `${what}: the legend leaves the sheet ${JSON.stringify([g.legend, g.sheet])}`)
      check(!clear || !hit(g.legend, g.card), `${what}: the legend overlaps the offer card ${JSON.stringify([g.legend, g.card])}`)
      return g
    }
    const g0 = await state('1600x900')
    await shot('giver-1600.png')
    // Q / E flip the offers (two offers needed to see it).
    if (g0.n > 1) {
      await tap('e'); check(await until(async () => (await geo()).idx !== g0.idx, 1500), 'E did not flip the giver\'s offer')
      await tap('q'); check(await until(async () => (await geo()).idx === g0.idx, 1500), 'Q did not flip the offer back')
    } else console.log('  mapGiver: the giver has one offer; Q / E flipping unchecked this run')
    await padOn(); await btn(2)
    const g1 = await geo()
    check(g1.idx === g0.idx, `pad X changed the offer at the giver: ${g0.idx} → ${g1.idx}`)
    // The legend's controls rows list only what answers here.
    check(await js('window.__map2d()._controlRows().every(([l]) => l !== "waypoint" && l !== "places")'), 'the legend lists a control the card state does not answer')
    // A window resize inside the state: the layout holds, at Small and at Big.
    await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false })
    await js(`__applyUiScale(140)`); await sleep(600)
    await state('1280x720 Big', false)   // the card is 870 px wide there and covers the sheet: the legend sits under it, in the map
    await shot('giver-big-1280.png')
    await js(`__applyUiScale(100)`); await client.cmd('Emulation.clearDeviceMetricsOverride'); await sleep(600)
    await state('back at 1600x900')
    // Leave: back out of the card; the map's own controls are back when it shows again, the layout the same.
    await js('document.getElementById("mp-decline").click()')
    check(await until(async () => !(await vis('mp-accept')), 2000), 'the card did not close')
    if (!await js('window.__map2d().isOpen()')) await tap('m')
    check(await until(() => js('window.__map2d().isOpen()'), 2000), 'the map would not open after leaving the giver')
    await sleep(400)
    await state('after leaving the giver', false)
    check(await js('window.__map2d()._controlRows().some(([l]) => l === "waypoint")'), 'the normal controls rows did not come back')
    await shot('map-1600.png')
    await js('window.__map2d().hide()')
    await tap('Shift')   // the pad had the last say: a trusted key hands the controls back
  }],
  ['offer', async () => {
    // A plain delivery giver (no bed-over-drop or park-box rule) with a live offer: seat the truck on
    // its pad (q.x/z — the solid model stands off it at modelX/Z), pull the brake, accept, drive.
    const p = await js(`(() => { const b = window.__map2d()._getBoard(); if (!b) return null
      const q = window.__map2d()._getPois().find(q => q.jobs && !q.hidden && !q.drop && !(q.park && !q.park.strip) && q.type !== 'expeditionCamp'
        && b.status(q.id)?.family === 'delivery' && b.view(q.id, 0)?.count > 0)
      return q ? { rx: q.roadX, rz: q.roadZ, h: Math.atan2(-q.tx, -q.tz), id: q.id, type: q.type, ...${PAD_SEAT}(q) } : null })()`)
    if (!p) { console.log('  offer: no plain delivery giver with a live offer — step skipped'); return }
    await seat(p.x, p.z, p.h)
    await park(true)
    // checkVisibility, not the element's own display: while the job is still planning the button
    // has no display of its own but its #mp-actions row is hidden, and a click there is lost.
    const vis = id => js(`document.getElementById("${id}").checkVisibility()`)
    // SM-3: an auto shop's brake opens the service center (FEAT-104: a storefront's, its shop); its jobs button hands
    // over to the offer.
    if (SHOP_TYPES.has(p.type)) {
      check(await until(() => vis('svc-screen'), 2000), `parking at the ${p.type} opened no shop screen`)
      await js('document.querySelector("#svc-screen [data-act=jobs]")?.click()')
    }
    check(await until(() => vis('mp-accept'), 2000), `parking at the ${p.type} pad opened no offer`)
    // FEAT-435: the 10 Hz poll leaves the menu cursor on the card's own facts alone (it rewrote the body and wiped it off).
    await until(() => js('!!document.querySelector("#mp-body .jc-row")'), 5000); await sleep(400)
    await js('(window.__jcRow = document.querySelector("#mp-body .jc-row"))?.classList.add("nav-focus")'); await sleep(400)
    check(await js('window.__jcRow?.isConnected && window.__jcRow.classList.contains("nav-focus")'), 'the poll rewrote the offer card under the menu cursor')
    await js('window.__jcRow?.classList.remove("nav-focus")')
    // BUG-187: the player's own map (M) shuts the parked card; the card comes back on the next brake pull.
    await js('window.__map2d().hide()')   // the offer opened the map as its backdrop; M below is then an OPEN
    await tap('m')
    check(await until(async () => !await vis('mp-accept') && await js('window.__map2d().isOpen()'), 2000), 'M at the POI left the offer card up over the map')
    if (process.env.SMOKE_SHOT) writeFileSync(process.env.SMOKE_SHOT, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
    await tap('m')
    await tap(' '); await sleep(1500); await park()   // the 10 Hz poll sees the unparked frame, then the new pull
    if (SHOP_TYPES.has(p.type)) {
      check(await until(() => vis('svc-screen'), 3000), `parking again at the ${p.type} opened no shop screen`)
      await js('document.querySelector("#svc-screen [data-act=jobs]")?.click()')
    }
    check(await until(() => vis('mp-accept'), 2000), `the offer card did not come back on the next brake pull after the map (mission ${await js('window.__mission().state')}, parked ${await js('window.__vs.parked')}, map ${await js('window.__map2d().isOpen()')})`)
    await js('document.getElementById("mp-accept").click()')
    const hudText = () => js('document.querySelector("#mission-hud .hud-text").textContent.trim()')
    check(await until(async () => await vis('job-block') && await hudText(), 5000), /* FEAT-342: a fresh job opens the block on its details sheet, so the block is the thing to see */ `no mission HUD after accept: ${JSON.stringify(await js('[document.getElementById("mission-hud").style.display, document.getElementById("mission-hud").textContent.trim(), document.getElementById("mission-panel")?.style.display, document.getElementById("mission-panel")?.textContent.trim().slice(0, 200)]'))}`)
    check(await vis('job-cancel'), 'abandon-job button not shown on a job')
    const staged = await hudText()
    // Pull away from the road beside the pad, facing along it: the pad itself is boxed in by the
    // shop and its yard clutter, which pinned the truck at full throttle.
    await seat(p.rx, p.rz, p.h)
    await crank()   // story seats the truck with the engine OFF (FEAT-33)
    if (await js('window.__vs.parked')) await tap(' ')   // and latched
    // BUG-248: 4 s, then stop. The hold steers nothing, and seed 6's road bends ~50 m out: 6 s left it at 17.5 m/s
    // 2.5 m off the centerline, and the truck then coasted unbraked (the promise-box ticks below are wall-clock) ~20 m
    // into the scenery at 19 m/s. Every run crashed (front armor −0.2, fronts −0.06); the bad ones wrote off a wheel
    // or two, and the save step then could not reach 5 m/s. 4 s is ~30 m, 28 m from the marker (start zone 25 m).
    const c0 = await car(); await hold('w', 4); const c1 = await car()
    await park()
    const moved = Math.hypot(c1.x - c0.x, c1.z - c0.z)
    check(moved > 15, `truck moved ${moved.toFixed(0)} m on the job (need > 15)`)
    check(await until(async () => await hudText() !== staged, 3000), `job never started: HUD still "${staged}" after ${moved.toFixed(0)} m`)
    console.log(`  offer: ${p.type} job running after ${moved.toFixed(0)} m — HUD "${await hudText()}"`)
    check(await vis('mission-hud'), 'mission HUD vanished mid-job')
    // BUG-245: the running courier job's promise box ticks without moving — over 5 clock ticks the box and its rows keep their
    // rectangles and the very same elements (the box is no longer rebuilt every second).
    check(await js('getComputedStyle(document.getElementById("job-promise")).display !== "none"'), 'BUG-245: a running board job shows no promise box')
    { const rects = 'JSON.stringify([document.getElementById("job-promise"), ...document.querySelectorAll("#job-promise .jp-row")].map(r => { const b = r.getBoundingClientRect(); return [b.left, b.top, b.width] }))'
      const clock0 = await js('document.querySelector("#job-promise .jp-text")?.textContent')
      await js('window.__jpRow = document.querySelector("#job-promise .jp-row")')
      const r0 = await js(rects); let same = true
      for (let i = 0; i < 5; i++) { await sleep(1100); same = same && await js(rects) === r0 && await js('window.__jpRow === document.querySelector("#job-promise .jp-row")') }
      check(same, `BUG-245: the promise box moved or was rebuilt over 5 ticks (${r0})`)
      console.log(`  promise box: held still over 5 ticks (first row "${clock0}", rects ${r0})`) }
  }],
  // FEAT-42: the rolling run save. (1) save & exit → a real reload → continue puts the run back,
  // paused, with the offer step's courier job still in hand (part 2). (2) The crash: take a freight
  // job, kill the page mid-drive with no save & exit at all → continue resumes the truck at the speed
  // it had, the strapped load still in the bed, held in the pause menu until it is closed.
  ['save', async () => {
    const jobNow = () => js(`(() => { const ms = window.__mission(), m = ms.mission
      return { id: m?.offerId ?? null, state: ms.state, ex: m?.end.x, ez: m?.end.z, par: m?.par } })()`)
    const job0 = await jobNow()
    check(job0.id && job0.state === 'running', `the offer step left no running board job: ${JSON.stringify(job0)}`)
    // BUG-286: saved beside a standing road sign, 0.15 m of air to its post: the resume once slid the truck 1.9 m off it. A slow
    // machine's offer step stopped there by chance, so every run stands there now.
    // The game's own seat puts it on the deck along the road (a sign's yaw is the road's tangent), slid clear of the board; the rest
    // is a slide of a meter or two in the truck's own ground plane, which stays on the deck.
    const tee = await js(`(() => { const p = window.__vs.position, d = s => Math.hypot(s.x - p.x, s.z - p.z)
      const n = window.__roadSigns().filter(s => s.key === 'signTee').sort((a, b) => d(a) - d(b))[0]
      return n && d(n) < 200 ? { x: n.x, z: n.z, yaw: n.yaw, fx: Math.sin(n.yaw), fz: Math.cos(n.yaw) } : null })()`)
    check(tee, 'no T sign within 200 m of where the offer step stopped')
    await seat(tee.x - tee.fx + tee.fz * 1.09, tee.z - tee.fz - tee.fx * 1.09, tee.yaw + Math.PI)
    // Where the post stands from the truck, along its nose and to its right (m).
    const post = () => js(`(() => { const v = window.__vs, f = v.position.clone().set(0, 0, -1).applyQuaternion(v.quaternion), l = Math.hypot(f.x, f.z), fx = f.x / l, fz = f.z / l
      const dx = ${tee.x} - v.position.x, dz = ${tee.z} - v.position.z
      return { ahead: dx * fx + dz * fz, right: dz * fx - dx * fz, v: v.velocity.length(), parked: v.parked } })()`)
    const off = await post()
    check(Math.hypot(off.ahead - 1, off.right - 1.09) < 4, `the seat landed too far from the T sign to slide beside it: ${JSON.stringify(off)}`)
    await js(`(() => { const v = window.__vs, p = v.position, ax = (x, z) => p.clone().set(x, 0, z).applyQuaternion(v.quaternion)
      const f = ax(0, -1), r = ax(1, 0)
      p.addScaledVector(f, ${off.ahead - 1}).addScaledVector(r, ${off.right - 1.09}); p.y += 0.1 })()`)
    await simFor(1)
    await park()   // the offer step parks it now (BUG-248); this re-latches
    check(await until(() => js('window.__vs.velocity.length() < 0.2'), 8000),
      `the truck never came to rest beside the T sign: ${JSON.stringify(await post())}`)
    const by = await post()
    check(by.parked && Math.abs(by.ahead - 1) < 0.3 && by.right > 0.92 && by.right < 1.3, `the truck is not parked beside the T sign: ${JSON.stringify(by)}`)
    check(JSON.stringify(await jobNow()) === JSON.stringify(job0), `the job changed on the way to the T sign: ${JSON.stringify(job0)} → ${JSON.stringify(await jobNow())}`)
    console.log(`  save: parked with the T sign's post ${by.ahead.toFixed(2)} m ahead, ${by.right.toFixed(2)} m to the right`)
    await js('window.__econ.money = 123.45')
    const cost = await js(`(() => { let ok = 0; const t = performance.now(); for (let i = 0; i < 20; i++) ok += window.__autosave()
      return { ok, ms: (performance.now() - t) / 20, kb: localStorage.getItem("autos-run/1").length / 1024 } })()`)
    check(cost.ok === 20, `only ${cost.ok}/20 autosaves wrote`)
    console.log(`  autosave: ${cost.ms.toFixed(2)} ms per write, ${cost.kb.toFixed(1)} KB`)
    // Esc steps back out of any card first, then pauses.
    for (let i = 0; i < 4 && !await js('document.getElementById("pause-menu").style.display === "flex"'); i++) { await tap('Escape'); await sleep(300) }
    check(await js('document.getElementById("pause-menu").style.display === "flex"'), 'Esc did not pause')
    check(await js('!document.getElementById("pm-save").disabled && document.getElementById("pm-save").offsetParent !== null'),
      `save & exit not offered: "${await js('document.getElementById("pm-save-why").textContent')}"`)
    const before = await js(`({ p: window.__car(), h: window.__day().clockH(), cond: window.__damage.get("armorLeft"), inv: window.__inv.list().length })`)
    const roster = () => js('({ tut: window.__tutorial().phase, ids: window.__poi().list().map(q => q.id) })')
    const roster0 = await roster()
    await js('document.getElementById("pm-save").click()')
    check(await until(() => js('document.getElementById("mm-continue").offsetParent !== null'), 5000), 'no continue button after save & exit')
    // The warning lives on the new-game page beside story's start (02c92535), so it is shown/hidden by style, not visibility here.
    check(await js('(n => n.style.visibility !== "hidden" && n.previousElementSibling.id === "su-start")(document.getElementById("mm-save-note"))'), 'with a run saved, no save warning beside story\'s start')
    const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
    const paused = 'document.getElementById("resume-card").style.display === "flex"'
    const resume = async (what) => {
      await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?seed=6` })
      check(await until(() => js('window.__rsReady === true && document.getElementById("mm-continue")?.offsetParent != null'), 30000, 250),
        `${what}: no continue button after the reload`)
      // What the dying page actually wrote (pagehide), read before continue can rewrite it.
      const saved = await js(`(() => { const d = JSON.parse(localStorage.getItem("autos-run/1")).data
        return { p: { x: d.pose.p[0], z: d.pose.p[2] }, v: Math.hypot(...d.motion.v) } })()`)
      await js('document.getElementById("mm-continue").click()')
      check(await until(() => js(live), 45000, 250), `${what}: the resumed run never went live (45 s × load)`)
      check(await until(() => js(paused), 2000), `${what}: the resumed run did not open paused`)
      return saved
    }
    await resume('save & exit')
    check(await js('getComputedStyle(document.getElementById("dialogue-panel")).display === "none"'), 'the run intro replayed on resume')
    const after = await js(`({ p: window.__car(), h: window.__day().clockH(), cond: window.__damage.get("armorLeft"), inv: window.__inv.list().length, money: window.__econ.money })`)
    const dm = Math.hypot(after.p.x - before.p.x, after.p.z - before.p.z)
    check(dm < 0.02, `resumed ${dm.toFixed(3)} m from where it was saved`)
    check(after.money === 123.45, `wallet ${after.money}, saved 123.45`)
    check(after.h >= before.h && after.h - before.h < 0.1, `clock ${before.h.toFixed(3)} h → ${after.h.toFixed(3)} h`)
    check(after.cond === before.cond && after.inv === before.inv, `truck/kit changed: ${JSON.stringify(before)} → ${JSON.stringify(after)}`)
    console.log(`  save & exit: resumed at ${dm.toFixed(2)} m, clock +${((after.h - before.h) * 60).toFixed(1)} game min`)
    // BUG-152: the board's history is keyed on POI ids, so the resumed session must site the SAME roster. A re-sited one
    // dropped the board's events (it once brought mom's retired casserole back 'live' over the skip's 'done'). One resume
    // cannot catch a 1-in-10 race; this pins the contract, and the run-soak's resume check is the statistical net.
    const roster1 = await roster()
    const lost = roster0.ids.filter(id => !roster1.ids.includes(id)).length
    check(!lost && roster1.ids.length === roster0.ids.length,
      `the POI roster changed across the resume: ${lost} of ${roster0.ids.length} ids gone (${roster0.ids.length} → ${roster1.ids.length})`)
    check(roster1.tut === roster0.tut, `the tutorial went '${roster0.tut}' → '${roster1.tut}' across the resume`)
    const job1 = await jobNow()
    check(JSON.stringify(job1) === JSON.stringify(job0), `the courier job did not survive the save: ${JSON.stringify(job0)} → ${JSON.stringify(job1)}`)
    console.log(`  save & exit: courier job ${job1.id} still ${job1.state}`)
    // A strapped load for the crash: put the courier down (test-only; its slot stays taken) and take
    // a freight offer wherever one is live, the way the offer step takes its job.
    await tap('Shift')
    check(await js(paused), 'a bare modifier ended the resume card')
    await tap('w')
    check(await until(async () => !await js(paused), 1000), 'a key did not end the resume card')
    await js('window.__mission().exit()')
    const fr = await js(`(() => { const b = window.__cargo().board, now = window.__day().clockH()
      for (const q of window.__map2d()._getPois()) {
        if (!q.jobs || q.hidden || q.drop || (q.park && !q.park.strip) || q.type === 'expeditionCamp') continue
        const o = b.offers(q.id, now).find(o => b.spec(o)?.family === 'freight')
        if (o) return { rx: q.roadX, rz: q.roadZ, h: Math.atan2(-q.tx, -q.tz), id: o.id, type: q.type, ...${PAD_SEAT}(q) }
      }
      return null })()`)
    let load = null
    if (fr) {
      await seat(fr.x, fr.z, fr.h)
      await park(true)
      const vis = id => js(`document.getElementById("${id}").checkVisibility()`)
      if (SHOP_TYPES.has(fr.type) && await until(() => vis('svc-screen'), 2000)) await js('document.querySelector("#svc-screen [data-act=jobs]")?.click()')
      if (await until(() => vis('mp-accept'), 2000)) {
        for (let i = 0; i < 8 && await js(`window.__mission().offer?.id !== ${JSON.stringify(fr.id)}`); i++) await js('document.getElementById("mp-next")?.click()')
        if (await js(`window.__mission().offer?.id === ${JSON.stringify(fr.id)} && !document.getElementById("mp-accept").disabled`)) {
          await js('document.getElementById("mp-accept").click()')
          load = await until(() => js('window.__cargo().freight?.key'), 5000) && await js('window.__cargo().freight')
        }
      }
    }
    if (!load) console.log(`  save: no takeable freight offer in this region — crash runs with the courier's empty bed`)
    else {
      check(await js('window.__mission().isOnJob()'), 'the freight job is not in hand after accept')
      await seat(fr.rx, fr.rz, fr.h)   // off the pad: its yard clutter pins a truck at full throttle
      console.log(`  save: freight ${load.key} strapped from ${fr.type}`)
    }
    const jobF = await jobNow()
    // (2) the crash. Drive off, and kill the page with the throttle still down.
    await crank()
    if (await js('window.__vs.parked')) await tap(' ')
    // Throttle until it is MOVING, not for a fixed 4 s: under load the sim runs slower than the wall
    // clock (frames past MAX_FRAME_TIME), and 4 s once bought only 1.3 m/s.
    await key('w', true); await until(() => js('window.__vs.velocity.length() > 5'), 30000)
    const kill = await js('({ v: window.__vs.velocity.length(), p: window.__car() })')
    check(kill.v > 3, `the truck was not moving when the page was killed (${kill.v.toFixed(1)} m/s at (${kill.p.x.toFixed(1)}, ${kill.p.z.toFixed(1)})${load ? `, ${load.key} from ${fr.type}` : ', no freight'}): ${JSON.stringify(await js('({ parked: window.__vs.parked, ign: window.__vs.ignition?.state, card: document.getElementById("resume-card").style.display, pause: document.getElementById("pause-menu").style.display })'))}`)
    // Compare against what the page SAVED, not the kill read: W stays down through the reload and the
    // pagehide write lands after it — under load ~0.8 s / 5.7 m later, which failed a correct resume.
    const saved = await resume('crash')
    await key('w', false)
    check(saved.v > 3, `the crash save caught the truck at ${saved.v.toFixed(1)} m/s (killed at ${kill.v.toFixed(1)})`)
    const held = await js('({ v: window.__vs.velocity.length(), p: window.__car() })')
    const dk = Math.hypot(held.p.x - saved.p.x, held.p.z - saved.p.z)
    check(Math.abs(held.v - saved.v) < 2 && dk < 3, `crash resume: ${held.v.toFixed(1)} m/s ${dk.toFixed(1)} m from the save (${saved.v.toFixed(1)} m/s)`)
    if (load) {
      const jobC = await jobNow(), loadC = await until(() => js('window.__cargo().freight?.key'), 5000) && await js('window.__cargo().freight')
      check(jobC.id === jobF.id && jobC.ex === jobF.ex && jobC.par === jobF.par, `the freight job did not survive the crash: ${JSON.stringify(jobF)} → ${JSON.stringify(jobC)}`)
      check(loadC?.key === load.key, `the strapped load did not survive the crash: ${JSON.stringify(load)} → ${JSON.stringify(loadC)}`)
      console.log(`  crash: freight job ${jobC.id} ${jobC.state}, ${loadC.key} back in the bed`)
    }
    await sleep(1000)
    const still = await js('window.__car()')
    check(Math.hypot(still.x - held.p.x, still.z - held.p.z) < 0.05, 'the resume card did not hold the sim')
    await key('w', true)
    check(!await js(paused), 'W did not end the resume card')
    await simFor(1)
    await key('w', false)
    const rolled = await js('window.__car()')
    check(Math.hypot(rolled.x - held.p.x, rolled.z - held.p.z) > 1, 'the key that ended the resume card did not hand the moving truck back')
    console.log(`  crash: killed at ${kill.v.toFixed(1)} m/s, saved at ${saved.v.toFixed(1)}, resumed at ${held.v.toFixed(1)} m/s ${dk.toFixed(2)} m from the save`)
  }],
  // FEAT-62: the paper-route scenario runs in story mode under a guard and must never touch the player's run
  // (orchestrator, 2026-11-06): save this run, play the scenario — a crash and a restart in it — quit to the
  // menu, and Continue still resumes the run, byte-identical in the slot until then.
  ['paperScenario', async () => {
    const slot = () => js('localStorage.getItem("autos-run/1")')
    await park()
    check(await until(() => js('window.__vs.velocity.length() < 0.2'), 8000), 'paper scenario: the run never came to rest to save')
    const money0 = await js('window.__econ.money')
    for (let i = 0; i < 4 && !await js('document.getElementById("pause-menu").style.display === "flex"'); i++) { await tap('Escape'); await sleep(300) }
    await js('document.getElementById("pm-save").click()')
    check(await until(() => js('document.getElementById("mm-continue").offsetParent !== null'), 5000), 'paper scenario: no continue button after save & exit')
    const before = await slot()
    const pose = JSON.parse(before).data.pose.p
    // From the real menu: new game → mode "scenarios" → the paper route.
    await js('document.getElementById("mm-new").click()')
    await js('document.querySelector(\'button.mm-sel[data-key="gameMode"]\').click()')
    const pick = await js(`(() => { const b = [...document.querySelectorAll('#mm-scenario-list button')].find(b => b.textContent.startsWith('the paper route'))
      if (b) { b.click(); document.querySelector('#mm-scn-opts button[data-key="customers"]').click(); document.getElementById('so-start').click() } return !!b })()`)   // FEAT-366: customers 4 -> 7
    check(pick, 'paper scenario: not on the scenarios page')
    const state = () => js('window.__paper.system.state')
    const dlg = () => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"')
    const offered = async (what, ms) => {
      // until(): a hang guard that stretches with the box's load, as every wait here does (this one was a raw 60 s: a world load at ×3.2 took 46 s)
      const ok = await until(async () => { if (await state() === 'offer') return true; if (await dlg()) await tap('Enter') }, ms, 300)
      check(ok, `paper scenario ${what}: Larry offered no round (state ${await state()})`)
    }
    await offered('entry', 60000)
    const at = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'larrysHouse'), c = window.__car()
      return { d: Math.hypot(c.x - q.x, c.z - q.z), sizes: getComputedStyle(document.getElementById('pp-sizes')).display, size: window.__paper.system.sizeIdx,
               deadline: /time limit/.test(document.getElementById('pp-body').textContent), decline: document.getElementById('pp-decline').style.display } })()`)
    check(at.d < 40, `paper scenario: seated ${at.d.toFixed(0)} m from Larry's`)
    check(at.sizes === 'none' && at.size === 1 && !at.deadline && at.decline === 'none', `paper scenario offer: ${JSON.stringify(at)} — want the options page's 7 customers (rung 1) and no size picker (FEAT-366), no time limit, no decline`)
    check(await js('window.__autosave()') === false, 'paper scenario: the autosave wrote')
    check(await slot() === before, 'paper scenario: the run save changed on entry')
    // A fatal crash: the scenario's card, never the run's end.
    await js('window.__damage.fatalImpact = { kmh: 99 }')
    check(await until(() => js('document.getElementById("scenario-panel").style.display === "block"'), 5000), 'paper scenario: a crash showed no scenario card')
    check(await js('document.getElementById("run-end").style.display !== "block"'), 'paper scenario: a crash reached the run-end card')
    check(await slot() === before, 'paper scenario: the crash touched the run save')
    await js('document.getElementById("sp-restart").click()')
    await offered('restart', 20000)
    check(!await dlg(), 'paper scenario: the briefing replayed on restart')
    check(await slot() === before, 'paper scenario: the restart touched the run save')
    // The result card and the per-rung board: a finished 4-customer round (a B, 3:20 against par 4:10).
    await js(`(() => { const p = window.__paper.system
      p.result = { customers: 4, delivered: 4, letter: 'B', elapsed: 200, par: 250 }; p.state = 'done'; p._onChange() })()`)
    const card = await js(`({ shown: document.getElementById('scenario-panel').style.display, title: document.getElementById('sp-title').textContent,
      body: document.getElementById('sp-body').textContent, board: localStorage.getItem('autos-scenario-times/1:paper-90:4') })`)
    check(card.shown === 'block' && /4 customers/.test(card.title) && /3:20/.test(card.body) && /B\s+par 4:10/.test(card.body) && JSON.parse(card.board ?? '[]')[0]?.elapsed === 200,
      `paper scenario result card: ${JSON.stringify(card)}`)
    check(await slot() === before, 'paper scenario: the result touched the run save')
    await js('document.getElementById("sp-restart").click()')
    await offered('restart after a result', 20000)
    // Out through the pause menu, then Continue resumes the run that was saved.
    for (let i = 0; i < 4 && !await js('document.getElementById("pause-menu").style.display === "flex"'); i++) { await tap('Escape'); await sleep(300) }
    await js('document.getElementById("pm-menu").click()')
    check(await until(() => js('document.getElementById("mm-continue").offsetParent !== null'), 10000), 'paper scenario: no continue button back at the menu')
    check(await slot() === before, 'paper scenario: the run save is not byte-identical after the scenario')
    await js('document.getElementById("mm-continue").click()')
    const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
    check(await until(() => js(live), 45000, 250), 'paper scenario: Continue never went live')
    const c = await js('window.__car()')
    const dm = Math.hypot(c.x - pose[0], c.z - pose[2])
    check(dm < 0.5 && await js('window.__econ.money') === money0, `paper scenario: Continue resumed ${dm.toFixed(2)} m from the saved run, wallet ${await js('window.__econ.money')} (saved ${money0})`)
    if (await js('document.getElementById("resume-card").style.display === "flex"')) await tap('w')   // hand the run back, as the save step leaves it
    console.log(`  paper scenario: Larry's offer "${at.sizes}", crash → card → restart, the run save untouched, Continue resumed at ${dm.toFixed(2)} m`)
  }],
  // FEAT-146: every way a run ends reaches the one summary card, deletes the run save, and the card's
  // button goes back to the main menu. The towel on this run, then a fresh run for each of the others.
  ['endings', async () => {
    const card = () => js('document.getElementById("run-end").style.display === "block" && document.getElementById("re-title").textContent')
    const saved = () => js('localStorage.getItem("autos-run/1") !== null')
    await js(`(() => { if (window.__rlSaved) return; const A = HTMLAnchorElement.prototype; window.__rlClick = A.click; window.__rlSaved = []
      A.click = function () { if (this.download?.startsWith('autos-run-')) window.__rlSaved.push({ name: this.download, href: this.href }); else window.__rlClick.call(this) } })()`)
    const ended = async (want, why) => {
      const t = await until(card, 5000)
      check(t && want.test(t), `the run-end card reads "${t}", want ${want}`)
      const body = await js('document.getElementById("re-body").textContent')
      if (why) check(why.test(body), `${t}: the card does not say why (FEAT-160), want ${why}: "${body.slice(0, 200)}"`)
      check(/playtime\s*\d+h \d\dm/.test(body) && /jobs completed/.test(body) && /wallet/.test(body) && /truck/.test(body),
        `${t}: the summary is missing rows: "${body.slice(0, 200)}"`)
      await sleep(1500)   // past an autosave tick
      check(!await saved(), `${t}: the run save outlived the run`)
      const dl0 = await js('window.__rlSaved.length')
      await js('document.getElementById("re-menu").click()')
      check(await until(() => js(`window.__rlSaved.length === ${dl0 + 1}`), 4000), `${t}: the run log did not download exactly one file at the card's button (DEC-481): ${await js('window.__rlSaved.length - ' + dl0)}`)
      check(await until(() => js('document.getElementById("main-menu").style.display === "flex"'), 3000), `${t}: no main menu after the card`)
      check(await js('document.getElementById("mm-continue").offsetParent === null'), `${t}: "continue" offers an ended run`)
      check(await js('document.getElementById("mm-save-note").style.visibility === "hidden"'), `${t}: the save warning outlived the save`)
      check(await js('!document.querySelector("canvas").style.filter'), `${t}: the world stayed black and white`)
      check(await js('window.__stage._orbit.yaw === 0 && window.__stage._orbit.pitch === 0'), `${t}: the menu truck kept the last orbit (BUG-109: back to the resting shot)`)
      console.log(`  endings: "${t}" — ${body.replace(/\s+/g, ' ').slice(0, 100)}`)
    }
    const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
    let menuSeen = false
    const newRun = async () => {
      // FEAT-156 (once): the root is continue (only with a save) · new game · settings (FEAT-184, DEC-160: no tutorial), and the
      // new-game page's mode row swaps what is below it — opening on story, never remembered.
      if (!menuSeen) {
        menuSeen = true
        const rootItems = await js('[...document.querySelectorAll("#mm-root button")].filter(b => b.offsetParent !== null).map(b => b.textContent.trim()).join(" · ")')
        check(rootItems === 'new game · settings', `main menu root reads "${rootItems}", want "new game · settings"`)
      }
      await js('document.getElementById("mm-new").click()')
      const modeView = () => js(`(() => { const v = id => document.getElementById(id).offsetParent !== null && document.getElementById(id).checkVisibility({ visibilityProperty: true })
        return { mode: document.querySelector('[data-key=gameMode] .sel-val').textContent.replace(/[◂▸]/g, '').trim(),
                 start: v('su-start'), world: v('su-seed'), list: v('mm-scenario-list') && document.querySelectorAll('#mm-scenario-list button').length } })()`)
      const steps = []
      for (let i = 0; i < 5; i++) {
        steps.push(await modeView())
        if (i < 4) await js('document.querySelector("[data-key=gameMode] .sel-next").click()')
      }
      const want = [['story', true, true, false], ['scenarios', false, false, true], ['free roam', true, true, false], ['testing lab', true, false, false], ['story', true, true, false]]
      check(steps.every((v, i) => v.mode === want[i][0] && v.start === want[i][1] && v.world === want[i][2] && !!v.list === want[i][3]),
        `new-game mode row: ${JSON.stringify(steps)}`)
      await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
      check(await until(() => js(live), 45000, 250), 'a new run never went live (45 s × load)')
      await skipAndReadLarry()   // FEAT-184: played before (the story step's skip), so one hold
      check(await until(saved, 3000), 'the new run wrote no save to end')
    }
    const playedS = () => js('JSON.parse(localStorage.getItem("autos-run/1")).data.playedS')
    // The towel: a confirm card (owner, 2026-10-31) — back restores the menu, end ends the run.
    for (let i = 0; i < 4 && await js('document.getElementById("pause-menu").style.display !== "flex"'); i++) { await tap('Escape'); await sleep(300) }
    check(await js('document.getElementById("pm-towel").offsetParent !== null'), 'no "give up" in a story run\'s pause menu')
    // BUG-109: on the pad — the D-pad walks to the towel, A opens its card, the D-pad walks to back, A.
    await padOn()
    const padTo = async (id) => { for (let i = 0; i < 12 && await navFocus() !== id; i++) await btn(13); check(await navFocus() === id, `the D-pad never reached #${id} (stuck on "${await navFocus()}")`); await btn(0) }
    await padTo('pm-towel')
    check(!await card(), 'one press of the towel ended the run')
    check(await until(() => js('document.getElementById("towel-card").style.display === "flex"'), 1000), 'A on the towel opened no confirm card')
    await padTo('tc-back')
    check(await until(() => js('document.getElementById("towel-card").style.display !== "flex" && document.getElementById("pause-menu").style.display === "flex"'), 1000), 'back did not restore the pause menu')
    // FEAT-217 (wggu): the run's state does not outlive it. Free cam left up 300 m away; giving up, then a new run, starts in chase.
    await js('(() => { const v = window.__vs.position; window.__view(v.x + 300, v.y + 20, v.z, 0, 0) })()')
    await js('document.getElementById("pm-towel").click(); document.getElementById("tc-end").click()')
    await ended(/gave up/)
    // BUG-109: the right stick orbits the menu truck (and the next return to the menu re-centers it: ended()).
    await js('__fp.axes[2] = 1'); await frames(10, 300); await js('__fp.axes[2] = 0')
    check(await js('Math.abs(window.__stage._orbit.yaw) > 0.1'), `the right stick did not orbit the menu truck: yaw ${await js('window.__stage._orbit.yaw')}`)
    await padOff()
    // The crash: black and white at once, the card after the beat. First, the playtime counts (the save
    // carries it, a second at a time) and stops while paused.
    await newRun()
    check(await js('(() => { const v = window.__vs.position, c = window.__cam().position; return Math.hypot(c.x - v.x, c.z - v.z) < 30 })()'), 'FEAT-217: a new run after a give-up started in the last run\'s free cam')
    check(await js('!document.getElementById("pump-display").classList.contains("on")'), 'FEAT-217: a pump UI outlived the run')
    const p0 = await playedS(); await sleep(3000); const p1 = await playedS()
    check(p1 - p0 > 1.5 && p1 - p0 < 4.5, `playtime counted ${(p1 - p0).toFixed(1)} s of a 3 s drive`)
    await tap('Escape'); await sleep(1300)   // a whole save tick inside the pause before the first read
    const q0 = await playedS(); await sleep(2500); const q1 = await playedS()
    check(q1 - q0 < 0.2, `playtime counted ${(q1 - q0).toFixed(1)} s behind the pause menu`)
    await tap('Escape'); await sleep(300)
    await js('window.__damage.fatalImpact = { region: "front", v: 40, mph: 90, armor: 0.3 }')
    check(await until(() => js('/grayscale/.test(document.querySelector("canvas").style.filter)'), 1000), 'a fatal hit did not turn the world black and white')
    check(!await card(), 'the crash card skipped the beat')
    await ended(/died/, /hit at 90 mph — front · at 30 % armor the front could take 48 mph; fresh it takes 65/)
    // DEC-475: death off — the same fatal hit is a lost life (DEC-001): no card, the run goes on, every part at 25 % or more.
    await js('window.__settings.ruleDeath = "off"')
    await newRun()
    await js("window.__damage.set('engine', 0.05); window.__damage.fatalImpact = { region: 'front', v: 40, mph: 90, armor: 0.3 }")
    await sleep(2500)
    check(!await card() && await js(`window.__damage.fatalImpact === null && window.__damage.get('engine') >= 0.25 && ${live}`),
      `DEC-475: death off — a fatal hit ended the run or left the truck as it was: ${JSON.stringify(await js("({ fatal: window.__damage.fatalImpact, engine: window.__damage.get('engine') })"))}`)
    await js('window.__settings.ruleDeath = "on"')
    await js('document.getElementById("pm-towel").click(); document.getElementById("tc-end").click()')
    await ended(/gave up/)
    // Broke down (FEAT-162): an empty tank, no gas can — the Recovery card offers the tows while there
    // is money; at $0 the run ends by itself once the truck has sat still a few seconds.
    await newRun()
    // 60 m down the camp's road, away from its barricades: out of every POI's ring, inside the wall.
    const away = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'expeditionCamp'), b = window.__poi().barricades()[1]
      const ux = q.roadX - b.x, uz = q.roadZ - b.z, l = Math.hypot(ux, uz)
      return { x: q.roadX + ux / l * 60, z: q.roadZ + uz / l * 60, h: Math.atan2(-ux, -uz) } })()`)
    await seat(away.x, away.z, away.h)
    // DEC-486: Classic has no free tow — a run's first tow is charged like any other.
    await js('window.__econ.money = 1000')
    await park(true); await tap('x')
    check(await until(() => js('!!document.querySelector("#recovery-card [data-act=towShop]:not([disabled])")'), 3000), 'DEC-475: no shop tow on the Recovery card')
    await js('document.querySelector("#recovery-card [data-act=towShop]").click()')
    check(await until(() => js('/\\$[1-9]/.test(document.querySelector("#recovery-card [data-act=towGo]")?.textContent)'), 2000),
      `DEC-486: Classic's first tow shows no price: "${await js('document.getElementById("recovery-card").textContent')}"`)
    await js('document.querySelector("#recovery-card [data-act=towGo]").click()')
    check(await until(() => js('window.__econ.money < 1000 && document.getElementById("svc-screen").checkVisibility()'), 8000), 'DEC-486: the tow was free or never reached the shop')
    await tap('Escape'); await sleep(300)
    await seat(away.x, away.z, away.h)
    await js(`(() => { const inv = window.__inv; for (const r of [...inv.list()].reverse()) if (r.id === 'emergencyGas' || r.gal > 0.05) inv.drop(r.index)
      window.__econ.money = 1000 })()`)
    await crank()
    // FEAT-162 P3: worn below the line, the engine says so.
    await js("window.__damage.set('engine', 0.1)")
    check(await until(() => js('/the engine is knocking/.test(document.getElementById("machine-word").textContent)'), 2000),
      `no "the engine is knocking" at 10 %: "${await js('document.getElementById("machine-word").textContent')}"`)
    await js('window.__vs.fuel.gal = 0')   // the running engine's next step finds it empty: dry, stalled
    check(await until(() => js('window.__vs.fuel.dry'), 3000), 'the emptied tank never ran dry')
    await park(true)
    // FEAT-172: stuck with money for the tow, the truck says so and points at it — until the card opens.
    const hint = () => js('getComputedStyle(document.getElementById("stranded-hint")).opacity === "1" && document.getElementById("stranded-hint").textContent')
    check(await until(async () => /out of fuel — .*to call a tow/.test(await hint()), 2000),
      `no stranded hint on a dry truck with money: "${await js('document.getElementById("stranded-hint").textContent')}"`)
    await tap('x')
    check(await until(async () => !await hint(), 2000), 'the stranded hint stayed up over the open Recovery card')
    check(await until(() => js('!!document.querySelector("#recovery-card [data-act=towFuel]:not([disabled])")'), 3000),
      `no fuel tow on the Recovery card: "${await js('document.getElementById("recovery-card").textContent')}"`)
    // FEAT-307 (DEC-450): a tow is asked for twice. The tow button only opens the confirm (price, time, tow / back); nothing
    // is spent until the second press, and back returns to the list.
    { const m0 = await js('window.__econ.money')
      await js('document.querySelector("#recovery-card [data-act=towFuel]").click()')
      check(await until(() => js('!!document.querySelector("#recovery-card [data-act=towGo]") && /\\$/.test(document.querySelector("#recovery-card [data-act=towGo]").textContent)'), 2000),
        `FEAT-307: the tow button showed no confirm: "${await js('document.getElementById("recovery-card").textContent')}"`)
      check(await js('window.__econ.money') === m0, 'FEAT-307: asking for the tow already spent the money')
      if (process.env.NOTES1119_SHOTS) { mkdirSync('wip/notes-1119b', { recursive: true }); await sleep(400)
        writeFileSync('wip/notes-1119b/tow-key.png', Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
        await padOn(); await btn(13); await sleep(400)   // the pad: D-pad down lands the focus ring on a button
        writeFileSync('wip/notes-1119b/tow-pad.png', Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); await padOff() }
      await js('document.querySelector("#recovery-card [data-act=towBack]").click()')
      check(await until(() => js('!!document.querySelector("#recovery-card [data-act=towFuel]")'), 2000), 'FEAT-307: back did not return to the tow list') }
    // DEC-479: the tire service is asked for twice too. A flat tire makes the card offer it; the button opens the confirm
    // (service, price, time, call / back); nothing is spent until "call", and back returns to the list.
    { const m0 = await js('window.__econ.money')
      await js('window.__damage.flat[0] = true')
      check(await until(() => js('!!document.querySelector("#recovery-card [data-act=tireService]:not([disabled])")'), 3000),
        `DEC-479: no tire service on the Recovery card: "${await js('document.getElementById("recovery-card").textContent')}"`)
      await js('document.querySelector("#recovery-card [data-act=tireService]").click()')
      check(await until(() => js('/call the tire service/.test(document.querySelector("#recovery-card [data-act=towGo]")?.textContent ?? "")'), 2000),
        `DEC-479: the tire service button showed no confirm: "${await js('document.getElementById("recovery-card").textContent')}"`)
      check(await js('window.__econ.money') === m0, 'DEC-479: asking for the tire service already spent the money')
      if (process.env.NOTES1121_SHOTS) { mkdirSync('wip/notes-1121', { recursive: true }); await sleep(400)
        writeFileSync('wip/notes-1121/tire-key.png', Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
        await padOn(); await btn(13); await sleep(400)
        writeFileSync('wip/notes-1121/tire-pad.png', Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); await padOff() }
      await js('document.querySelector("#recovery-card [data-act=towBack]").click()')
      check(await until(() => js('!!document.querySelector("#recovery-card [data-act=tireService]")'), 2000), 'DEC-479: back did not return to the list')
      await js('window.__damage.flat[0] = false') }
    // FEAT-370 (DEC-654): dry, the card also offers the fuel delivery, cheaper than both tows; asked for twice, it fills the
    // tank where the truck stands. FEAT370_SHOTS=<dir> writes the list, the confirm and the card after.
    { const shots = process.env.FEAT370_SHOTS, snap = async f => { if (!shots) return; mkdirSync(shots, { recursive: true }); await sleep(400)
        writeFileSync(`${shots}/${f}.png`, Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
      const price = a => js(`(() => { const t = document.querySelector('#recovery-card [data-act=${a}]')?.textContent ?? ''; const m = t.match(/\\$([\\d,.]+)/); return m ? +m[1].replace(/,/g, '') : null })()`)
      check(await until(() => js('!!document.querySelector("#recovery-card [data-act=fuelDelivery]:not([disabled])")'), 3000),
        `FEAT-370: no fuel delivery on the Recovery card: "${await js('document.getElementById("recovery-card").textContent')}"`)
      const pd = await price('fuelDelivery'), pf = await price('towFuel'), ps = await price('towShop')
      check(pd > 0 && pd < pf && (ps === null || pd < ps), `FEAT-370: the delivery ($${pd}) is not under both tows ($${pf}, $${ps})`)
      await snap('card-dry')
      const m0 = await js('window.__econ.money'), p0 = await js('window.__car()')
      await js('document.querySelector("#recovery-card [data-act=fuelDelivery]").click()')
      check(await until(() => js('/call the fuel delivery/.test(document.querySelector("#recovery-card [data-act=towGo]")?.textContent ?? "")'), 2000),
        `FEAT-370: the delivery button showed no confirm: "${await js('document.getElementById("recovery-card").textContent')}"`)
      check(await js('window.__econ.money') === m0, 'FEAT-370: asking for the delivery already spent the money')
      await snap('confirm')
      await js('document.querySelector("#recovery-card [data-act=towGo]").click()')
      check(await until(() => js(`window.__vs.fuel.gal > 16 && !window.__vs.fuel.dry && window.__econ.money < ${m0}`), 3000),
        `FEAT-370: the delivery did not fill the tank or charge: ${await js('JSON.stringify({ gal: window.__vs.fuel.gal, dry: window.__vs.fuel.dry, money: window.__econ.money })')}`)
      const p1 = await js('window.__car()'), moved = Math.hypot(p1.x - p0.x, p1.z - p0.z)
      check(moved < 1, `FEAT-370: the delivery moved the truck ${moved.toFixed(1)} m`)
      console.log(`  endings: fuel delivery $${pd} (tows $${pf} / $${ps}), paid $${(m0 - await js('window.__econ.money')).toFixed(2)}, tank ${(await js('window.__vs.fuel.gal')).toFixed(1)} gal, moved ${moved.toFixed(2)} m`)
      if (shots) { await tap('x'); await sleep(600); await snap('card-after'); await tap('x') }
      await js('window.__vs.fuel.gal = 0; window.__vs.fuel.dry = true')   // dry again for the rest of the step
      await tap('x')
      check(await until(() => js('!!document.querySelector("#recovery-card [data-act=towFuel]")'), 3000), 'FEAT-370: dry again, the card did not reopen') }
    // BUG-113: pad B is the general back on the Recovery card too — it closes the card, it does not pause.
    await padOn(); await btn(1); await padOff()
    check(await until(() => js('document.getElementById("recovery-card").style.display === "none"'), 2000), 'pad B left the Recovery card open (BUG-113)')
    check(await js('document.getElementById("pause-menu").style.display !== "flex"'), 'pad B on the Recovery card opened the pause menu (BUG-113)')
    await tap('x')
    check(await until(() => js('!!document.querySelector("#recovery-card [data-act=towFuel]")'), 3000), 'X did not reopen the Recovery card after B closed it')
    check(!await card(), 'a dry truck with money for a tow ended the run')
    await js('window.__econ.money = 0')
    await ended(/broke down/, /out of fuel — (the (fuel delivery|tow) was \$[\d,.]+|no tow could reach you), you had \$0\b/)
    // FEAT-172: giving up while stranded is breaking down — a seized engine, then the towel.
    await newRun()
    await js("window.__damage.set('engine', 0); window.__econ.money = 1000")   // stuck, and the tow is affordable
    check(await until(() => js('window.__vs.engineHealth <= 0'), 2000), 'a 0 % engine never reached the truck')
    await js('document.getElementById("pm-towel").click(); document.getElementById("tc-end").click()')
    await ended(/broke down/, /the engine seized — (the tow was \$[\d,.]+, and you gave up|no tow could reach you, you had)/)
    // The win (FEAT-326, DEC-507): the boss run is the final mission, so the truck reaching the cut-off party is the win. The
    // test hook is the dev handle window.__bossComplete (what _bossTick calls at the party); no driving loop.
    // DEC-536: EVERY win asks: "keep playing" (a full tank, the run goes on, the save kept) or "end run" (the save
    // discarded, the main menu). Two wins: the first keeps playing (then the towel), the second ends the run.
    const winCard = async (tag) => {
      const et = await until(card, 5000)
      check(et && /beat the alpha/.test(et) && await js('document.getElementById("re-keep").offsetParent !== null && document.getElementById("re-end").offsetParent !== null && document.getElementById("re-menu").offsetParent === null'),
        `${tag}: the win card does not offer "keep playing" and "end run" ("${et}")`)
      await sleep(1500)   // past an autosave tick
      check(await saved() && await js('JSON.parse(localStorage.getItem("autos-run/1")).data.endlessWon === true'), `${tag}: the win discarded the save (or lost the flag) before the choice`)
    }
    await newRun()
    await js('window.__bossComplete()')
    await winCard('keep playing')
    check(/difficulty\s*(classic|casual|zen|damage)/.test(await js('document.getElementById("re-body").textContent')), 'the win summary does not name the run\'s rules')
    await js('window.__vs.fuel.gal = 3')
    await js('document.getElementById("re-keep").click()')
    await sleep(1500)
    check(await js(`document.getElementById("run-end").style.display !== "block" && ${live}`), '"keep playing" did not hand the run back (or the card came back)')
    check(await js('window.__vs.fuel.gal > 16'), `"keep playing" did not fill the tank: ${await js('window.__vs.fuel.gal')} gal`)
    check(await js('window.__bossRun.done === true'), 'the boss run is not stood down after the win')
    await js('document.getElementById("pm-towel").click(); document.getElementById("tc-end").click()')
    await ended(/gave up/)
    await newRun()
    await js('window.__bossComplete()')
    await winCard('end run')
    const dl0 = await js('window.__rlSaved.length')
    await js('document.getElementById("re-end").click()')
    check(await until(() => js(`window.__rlSaved.length === ${dl0 + 1}`), 4000), '"end run": the run log did not download exactly one file (DEC-481)')
    check(await until(() => js('document.getElementById("main-menu").style.display === "flex"'), 3000) && !await saved(), '"end run": no main menu, or the save outlived the run')
  }],
  ['menuWin', async () => {
    // BUG-318: after a win the menu world (FEAT-365, the pinned seed: a plain URL) shows the boss's kit in the bed (the owner's
    // easter egg), drops none of its bed rocks onto it, and the parked truck holds still; the next game starts without the kit.
    await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html` })
    const mw = () => js('window.__menuWorld?.()')
    check(await until(async () => (await mw())?.shown, 120000, 250), 'the menu world never showed')
    await js(`(() => { const A = HTMLAnchorElement.prototype, click = A.click   // the run log's download at "end run" (as the endings step)
      A.click = function () { if (!this.download?.startsWith('autos-run-')) click.call(this) } })()`)
    await js('window.__settings.playedBefore = true')   // one hold skips the tutorial offer
    await js('document.getElementById("mm-new").click()')
    await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
    const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on")'
    check(await until(() => js(live), 45000, 250), 'the run never went live (45 s × load)')
    await skipAndReadLarry()
    await js('window.__bossLoad()')   // what taking the boss run straps
    check(await until(() => js('window.__cargo().freight?.key === "expeditionLoad"'), 5000), 'the boss load never strapped')
    await js('window.__bossComplete()')
    check(await until(() => js('document.getElementById("run-end").style.display === "block"'), 5000), 'no win card')
    await js('document.getElementById("re-end").click()')
    check(await until(async () => (await mw())?.shown, 120000, 250), 'the menu world never came back after the win')
    check(await js('window.__cargo().freight?.key === "expeditionLoad"'), 'the kit did not ride into the menu after the win (the owner keeps it)')
    // What the owner saw is the truck moving while the show holds it parked. The show moves it on purpose only in its first
    // seconds (the 0.46 m drop onto the lift rock, the settle), all vertical; so: the truck must still stand where the show
    // found it (a seat mid-show moved it ~1 km and handed it back running, BUG-318), and be dead still from 10 s to 20 s.
    const showT = async () => (await mw())?.show?.t ?? 0
    check(await until(async () => await showT() > 10, 60000, 250), 'the menu show never ran 10 s')   // past every rock's slot (2.2 + 20 × 0.2 s)
    const s = await mw()
    check(s.show.rocks === 0, `the show dropped ${s.show.rocks} rocks onto the kit`)
    const a = await js('window.__car()')
    check(await until(async () => await showT() > 20, 60000, 250), 'the menu show stalled')
    const b = await js('window.__car()'), moved = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) * 1000
    const off = Math.hypot(b.x - s.show.x0, b.z - s.show.z0), fromPlace = Math.hypot(b.x - s.place.x, b.z - s.place.z)
    check(off < 0.25, `the truck stands ${off.toFixed(2)} m (plan) from where the show began with it (want < 0.25: no seat mid-show; the show ${fromPlace.toFixed(0)} m from the place, ${moved.toFixed(1)} mm in 10 s)`)
    check(fromPlace < 30, `the show runs ${fromPlace.toFixed(0)} m from the menu place (want < 30: the show began on the menu seat)`)
    check(moved < 2, `the menu truck moved ${moved.toFixed(1)} mm over 10 s of the show with the kit aboard (want < 2)`)
    await js('document.getElementById("mm-new").click()')
    await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
    check(await until(() => js('document.getElementById("main-menu").style.display === "none"'), 10000), 'the next game never left the menu')
    check(await js('!window.__cargo().freight'), 'the next game started with the kit strapped in')
    console.log(`  menuWin: the kit rode into the menu, no rocks on it, the show ${fromPlace.toFixed(1)} m from the place, the truck ${off.toFixed(3)} m off its start, moved ${moved.toFixed(2)} mm in 10 s; gone at the next start`)
  }],
  ['opening', async () => {
    // FEAT-147: a new run starts PARKED AT THE BURGER JOINT, the firing's cards over a slow orbit of it with the sim held.
    // FEAT-184 (DEC-147): the intro ends on a card, play the tutorial or skip it. A later run (this browser played before,
    // the story step's skip) on seed 6: "play" loads the tutorial seed (DEC-157), the firing day's stops in DEC-835's order
    // (the station by work: its pump, then its store; mom's, Larry's, a camping area, the trouble on the way home, her bed),
    // the morning's breakfast with the last paycheck, and the run's own seed 6 loaded back at its mom's (DEC-158).
    await js('document.getElementById("mm-new").click()')
    await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
    const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
    check(await until(() => js(live), 45000, 250), 'the opening run never went live (45 s × load)')
    const world = () => js('window.__worldCode().split("/")[0]')
    check(await world() === '6', `the run is not on seed 6: world ${await world()}`)
    const tut = () => js('window.__tutorial()')
    const speaker = () => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none" && document.getElementById("dlg-speaker").textContent')
    // FEAT-170 stage 4: mom's lessons queue up and hold the sim (and every key) while they are up — read off
    // whatever comes (a card that waits for an action, DEC-359, is left up for the caller to do), waiting a beat for a queued one to appear. Returns the speakers' card count.
    const said = []   // every card readCards read, as "speaker: text" (DEC-345: the calls are checked by their words)
    const saidAny = re => said.some(t => re.test(t))
    const readCards = async (beatMs = 800, stopAt = null) => {   // stopAt: leave that speaker's card up, unread
      let n = 0
      for (let i = 0; i < 40; i++) {
        if (!await speaker()) { await sleep(beatMs); if (!await speaker()) return n }
        if (stopAt && await speaker() === stopAt) return n
        if (await js('window.__tutorial().live')) {   // FEAT-403 (DEC-804): it turns by itself — recorded as each passes, no press
          for (let k = 0; k < 160 && await js('window.__tutorial().live'); k++) {
            const w = `${await speaker()}: ${await js('document.getElementById("dlg-text")?.textContent ?? ""')}`; if (!w.startsWith('false: ') && w !== said[said.length - 1]) said.push(w)   // closed between the two reads: no card
            await sleep(250) }
          check(!await js('window.__tutorial().live'), 'a live card never turned'); continue }
        if (await js('window.__tutorial().until')) { await sleep(1500)   // typed out, then recorded once
          const w = `${await speaker()}: ${await js('document.getElementById("dlg-text")?.textContent ?? ""')}`; if (w !== said[said.length - 1]) said.push(w)
          return n }   // DEC-359: a card that waits for an action stays up (the game runs under it); the caller does the action, which clears it
        // A press on a card still streaming in only fills it (main.js `_dlgFill`), so the same card can be read twice:
        // it counts, and is recorded, once.
        const line = `${await speaker()}: ${await js('document.getElementById("dlg-text")?.textContent ?? ""')}`
        if (line === said[said.length - 1]) { await tap('Enter'); await sleep(200); continue }
        said.push(line)
        // CARD_SHOTS=<dir>: a screenshot of every card read, for a look at new lines' layout (UI-STYLE)
        if (process.env.CARD_SHOTS) { mkdirSync(process.env.CARD_SHOTS, { recursive: true })
          for (let t = null, k = 0; k < 20; k++) { const u = await js('document.getElementById("dlg-text")?.innerHTML'); if (u === t) break; t = u; await sleep(400) }   // typed out
          writeFileSync(join(process.env.CARD_SHOTS, `${String(said.length).padStart(2, '0')}.png`), Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
          writeFileSync(join(process.env.CARD_SHOTS, 'said.json'), JSON.stringify(said, null, 1)) }
        n++; await tap('Enter'); await sleep(200)
      }
      throw new Error('cards never stopped coming')
    }
    // GATE_SHOTS=<dir>: a screenshot of each FEAT-288 lesson's ringed state (the P3a look sheet)
    const gateShot = async (name) => { if (!process.env.GATE_SHOTS) return; mkdirSync(process.env.GATE_SHOTS, { recursive: true })
      const was = await js('window.__settings.uiScale')
      for (const sc of ['small', 'big']) {   // FEAT-248: both UI sizes
        await js(`__applyUiScale(${sc === 'big' ? 140 : 100})`); await sleep(400)
        writeFileSync(join(process.env.GATE_SHOTS, `${name}-${sc}.png`), Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
      await js(`__applyUiScale(${was})`) }
    // FEAT-305 look sheet: one frame as it stands (no UI-size pass), and a gateShot with the pad's halves showing
    const shot = async (name) => { if (!process.env.GATE_SHOTS) return; mkdirSync(process.env.GATE_SHOTS, { recursive: true })
      writeFileSync(join(process.env.GATE_SHOTS, `${name}.png`), Buffer.from((await client.cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
    const padShot = async (name) => { if (!process.env.GATE_SHOTS) return
      const was = await js('document.body.classList.contains("pad-on")')
      await js('document.body.classList.add("pad-on")'); await gateShot(name); if (!was) await js('document.body.classList.remove("pad-on")') }
    // DEC-320: the firing opens on Katie's call, wrapping up as Billy arrives; then the manager.
    // FEAT-403 (DEC-800): every run opens on the manager's line alone.
    check(await until(async () => await speaker() === 'The manager', 3000), `the run did not open on the manager's line (speaker "${await speaker()}")`)
    // FEAT-288 P8 (DEC-426 Q2): every card shown from here, with the slide it came with — the copy leaving (.dlg-ghost's
    // 'dlg-out') and the live panel's 'dlg-in', each as the side it moves by (-1 left, +1 right, 0 none) — and a sequence's
    // end as { end, out }. Read off the page's own animations; nothing in src/ records it.
    // The slides are pinned ON: a machine whose OS asks for reduced motion (the Windows PC) shows no slide, and none is recorded.
    await client.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
    await js(`(() => { const R = window.__dlgRec = [], p = document.getElementById('dialogue-panel')
      const sgn = (a) => !a ? 0 : a.effect.getKeyframes().some(k => /^(calc\\()?-/.test(k.translate ?? '')) ? -1 : 1
      // the live panel's slide is read as it is STARTED: a press in the same task lands it (finish) before this observer runs
      let enter = 0, animate = p.animate.bind(p)
      p.animate = (kf, o) => { if (o?.id === 'dlg-in') enter = kf.some(k => /^(calc\\()?-/.test(k.translate ?? '')) ? -1 : 1; return animate(kf, o) }
      new MutationObserver(recs => {
        let out = 0, card = false
        for (const r of recs) {
          for (const n of r.addedNodes) if (n.classList?.contains('dlg-ghost')) out = sgn(n.getAnimations().find(a => a.id === 'dlg-out'))
          card ||= r.target.id === 'dlg-text' }
        if (card) R.push({ sp: document.getElementById('dlg-speaker').textContent, tx: document.getElementById('dlg-text').textContent, out, in: enter }), enter = 0
        else if (out) R.push({ end: true, out })
      }).observe(p.parentNode, { childList: true, subtree: true }) })()`)
    const at = () => js(`(() => { const q = window.__poi().list().find(q => q.type === 'foodVendor'), v = window.__vs.position, c = window.__cam().position
      // FEAT-318: the truck starts in the joint's shoulder strip, ~8 m from the camera's ring, so the orbit is read off its
      // aim point (the model, FIRING_CAM.lift up), not off the truck.
      return { truck: Math.hypot(v.x - q.x, v.z - q.z), cam: Math.hypot(c.x - v.x, c.z - v.z), orbit: Math.hypot(c.x - q.modelX, c.y - q.baseY - ${FIRING_CAM.lift}, c.z - q.modelZ), h: window.__day().clockH() } })()`)
    const a = await at(); await sleep(1000); const b = await at()
    // BUG-315 (DEC-673): the joint's pad may be set back (up to 8 m) and angled, so its strip is no longer within 8 m of the
    // pad's centre: the truck must stand in the strip itself (FEAT-318's park box, 1 m slack), wherever the pad is.
    const inStrip = (await client.cmd('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(async () => { const { overDropZone } = await import('/src/poi.js'), q = window.__poi().list().find(q => q.type === 'foodVendor'), v = window.__vs.position
      return !!q.park && overDropZone(q, v.x, v.z, 1, q.park) })()` })).result?.result?.value
    check(inStrip, `the truck is not in the burger joint's parking strip (${a.truck.toFixed(1)} m from its pad's centre)`)
    check(Math.abs(b.orbit - FIRING_CAM.radius) < 2, `the camera is ${b.orbit.toFixed(1)} m from the joint's aim point, want ${FIRING_CAM.radius} — not on its orbit`)
    check(b.h === a.h, `the day clock ran under the firing (${a.h} → ${b.h})`)
    await watchWrongWay()   // BUG-203: counted from here to the line coming on (FEAT-403: the key's prompt)
    // FEAT-288 P6 (FIRING_CAM, data/tutorial.js): the orbit turns on its own (0.05 rad/s); the right stick and a RIGHT drag
    // turn it by hand without turning the card; resumeS (3 s) after the last touch it turns on its own again, from there.
    { const card = () => js('document.getElementById("dlg-text").textContent')
      const o0 = await orbitAt(); await sleep(1500); const o1 = await orbitAt()
      check(dAng(o0, o1) > 0.02, `the firing's orbit did not turn on its own: ${dAng(o0, o1).toFixed(3)} rad in 1.5 s`)
      const t0 = await card(); await padOn()
      await js('__fp.axes[2] = 1'); await sleep(600); await js('__fp.axes[2] = 0'); await sleep(1000)   // the camera's 5/s follow settles
      const o2 = await orbitAt()
      check(dAng(o1, o2) < -0.3, `the right stick did not turn the firing's orbit: ${dAng(o1, o2).toFixed(3)} rad`)
      await sleep(1000); const o3 = await orbitAt()
      check(Math.abs(dAng(o2, o3)) < 0.01, `the orbit turned again under 3 s after the stick let go: ${dAng(o2, o3).toFixed(3)} rad`)
      await sleep(3000); const o4 = await orbitAt(); await sleep(1000); const o5 = await orbitAt()
      check(dAng(o4, o5) > 0.02, `the orbit did not resume 3 s after the stick let go: ${dAng(o4, o5).toFixed(3)} rad/s`)
      await padOff()
      const mouse = (type, x, y) => client.cmd('Input.dispatchMouseEvent', { type, x, y, button: 'right', buttons: type === 'mouseReleased' ? 0 : 2, clickCount: 1 })
      await mouse('mouseMoved', 300, 200); await mouse('mousePressed', 300, 200)
      for (let i = 1; i <= 10; i++) { await mouse('mouseMoved', 300 + 20 * i, 200); await sleep(30) }
      await mouse('mouseReleased', 500, 200); await sleep(500)
      const o6 = await orbitAt()
      check(dAng(o5, o6) < -0.3, `a right drag did not turn the firing's orbit: ${dAng(o5, o6).toFixed(3)} rad`)
      check(await card() === t0 && await speaker() === 'The manager', `the stick or the right drag turned the firing's card ("${t0}" → "${await card()}")`)
      check(!await js('window.__gps()'), `BUG-203: the GPS has a line under the firing: ${JSON.stringify(await js('window.__tutorial()'))}`) }
    // DEC-299: about 07:00; FEAT-184 (DEC-159): day −1, so a played tutorial enters free will on day 0
    check(Math.abs(a.h + 17) < 0.1, `the firing is not at 07:00 on day 0 (clockH ${a.h})`)
    // BUG-136: the days before the clock's zero; the HUD read day 0 as "Day 0, -6 am".
    const hudClock = () => js('document.querySelector("#run-hud .rh-clock")?.textContent')
    check(await until(async () => await hudClock() === 'Day 0, 7:00 am', 3000), `the HUD clock at the firing reads "${await hudClock()}", want "Day 0, 7:00 am" (BUG-136)`)
    // FEAT-288 P8 / FEAT-305: the manager's card (DEC-800: the firing's only one) turns on a press and leaves by the right.
    // (The press-mid-slide check rode Katie's card → the manager; with one card there is no change of speaker here.)
    for (let i = 0; i < 6 && await speaker(); i++) { await tap('Enter'); await sleep(200) }
    { const R = await js('window.__dlgRec'), cards = R.filter(r => !r.end), want = new DialogueSystem(PHONE)._frame(FIRING)
      check(want.length === 1 && want[0].speaker === 'The manager' && cards.length === 0, `DEC-800: the firing is not the manager's one card: ${JSON.stringify(R)}`)
      check(R.at(-1)?.end && R.at(-1).out === 1, `FEAT-305: the manager's card did not leave by the right: ${JSON.stringify(R.at(-1))}`) }
    // The card: up, the sim held under it; "play" on seed 6 loads the tutorial seed with seed 6 to come back to.
    check(await until(() => js('document.getElementById("tut-card").style.display === "flex"'), 3000), `the firing did not end on the tutorial card: ${JSON.stringify(await tut())}`)
    check((await tut()).phase === 'card', `the card is up but the tutorial reads ${JSON.stringify(await tut())}`)
    { const h0 = await js('window.__day().clockH()'), c0 = await car(); await sleep(800)
      const c1 = await car(); check(await js('window.__day().clockH()') === h0 && Math.hypot(c1.x - c0.x, c1.z - c0.z) < 0.01, 'the sim ran under the tutorial card') }
    await js('document.getElementById("tc-play").click()')
    check(await until(async () => await js(live) && await world() === TUTORIAL.seed, 60000, 250), `"play" did not load the tutorial seed (world ${await world()}, ${JSON.stringify(await tut())})`)
    check((await tut()).returnSeed === '6', `the tutorial's world does not carry seed 6 back: ${JSON.stringify(await tut())}`)
    check(await js('window.__inv.list().find(r => r.id === "spareTire")?.flat === true'), 'FEAT-400: the spare is not flat from the tutorial\'s start (it read "holding air" before the staged flat)')
    check(Math.abs(await js('window.__day().clockH()') + 17) < 0.1, `the tutorial's day is not 07:00 on day 0 (clockH ${await js('window.__day().clockH()')})`)
    // DEC-160: the tutorial saves as part of the run, the way back in it.
    check(await until(() => js('window.__autosave()'), 3000) && await js('JSON.parse(localStorage.getItem("autos-run/1")).data.returnSeed') === '6',
      'the tutorial did not save with its way back to seed 6')
    // FEAT-403 (DEC-775): no card after "play": the key's System prompt is up at once, and the line is on (the start arrow's
    // job, DEC-297, is a truck facing the wrong way); the key caught, the pedals' prompt replaces it.
    const toastUp = (id) => js(`getComputedStyle(document.getElementById('${id}')).opacity === '1'`)
    await sleep(1500)
    check(!await speaker(), `a card played before the first control (speaker "${await speaker()}")`)
    check(await until(() => toastUp('ignition-hint'), 3000), 'DEC-775: no start-the-truck prompt after "play"')
    check(await until(() => js('!!window.__gps()'), 5000), 'DEC-775: the line to the station is not on with the key\'s prompt')
    await crank()
    check(await until(() => toastUp('drive-hint'), 3000), 'DEC-775: no pedals prompt once the key caught')
    check(await until(async () => (await at()).cam < 9, 3000), 'the camera never came back to the truck')
    // BUG-203: never "Wrong way" while an opening card was up; the line works: turned against it, the alert shows
    check(!await js('window.__wwOver'), `BUG-203: "Wrong way" showed over the opening's cards (${await js('window.__wwOver')} polls)`)
    check(await wrongWayEitherWay(), 'BUG-203: no "Wrong way" with the truck turned against the tutorial\'s line')
    await crank()   // a re-seat leaves the engine off
    // FEAT-229: the FIRING DAY — no job (free will is after the paycheck), the HUD and the GPS to mom's first.
    const eve = () => js(`(() => ({ s: window.__mission().state, tut: window.__tutorial().phase, gps: !!window.__gps(),
      hud: getComputedStyle(document.getElementById('mission-hud')).display !== 'none' && document.getElementById('mission-hud').textContent.trim() }))()`)
    const e0 = await eve()
    check(e0.s === 'idle' && e0.tut === 'day', `the firing day is not job-free: ${JSON.stringify(e0)}`)
    // DEC-835: the tank starts near empty and the line goes to the station from the start.
    check(/gas station/.test(e0.hud) &&   // DEC-852: 'the gas station, [dist]'
      await js('window.__vs.fuel.gal < 0.2 * 16.5') && await js('window.__econ.money') === 0,
      `the day does not open on the gas station's line, a near-empty tank and an empty wallet ("${e0.hud}", ${await js('window.__vs.fuel.gal.toFixed(2)')} gal, $${await js('window.__econ.money')})`)
    check(await until(async () => (await eve()).gps, 5000), 'the GPS has no way to the gas station')
    check((await tut()).stop === 'pump' && await js('window.__worstDay().pumpsShut'), `DEC-804: before her call the pump is not the stop, or it is open without her $3: ${JSON.stringify(await tut())}`)
    // BUG-135: the played run's start, the joint's lay-by, drives off too. FEAT-403 (DEC-775): that is the first drive —
    // TUT_PARAMS.callM (40 m) from the joint Billy is on the phone to mom: live cards, no ring (he called her), the truck
    // driving on under them, each turning on its own (no press); she stays on the line to the store. FEAT-288 P8: under reduced motion
    // (the browser's "avoid motion" setting) nothing slides.
    if (await js('window.__vs.parked')) await tap(' ')
    await client.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    const rec0 = await js('window.__dlgRec.length')
    { const c0 = await car(); await hold('w', 5); const c1 = await car(), d = Math.hypot(c1.x - c0.x, c1.z - c0.z)
      check(d > 10, `the truck did not drive off from the burger joint: ${d.toFixed(1)} m in 5 s of throttle`) }
    const fromJoint = () => js('(() => { const q = window.__poi().list().find(q => q.type === "foodVendor"), v = window.__vs.position; return Math.hypot(v.x - q.x, v.z - q.z) })()')
    for (let i = 0; i < 8 && !await speaker() && await fromJoint() < 45; i++) await hold('w', 1)
    check(await until(async () => await speaker() === 'Mom', 5000), `DEC-775: no call to mom once rolling (${(await fromJoint()).toFixed(0)} m from the joint)`)
    { const p0 = await car(); await hold('w', 1); const p1 = await car()
      check(Math.hypot(p1.x - p0.x, p1.z - p0.z) > 1 && await speaker() === 'Mom', 'DEC-775: mom\'s live card held the truck (or turned under a second)') }
    // DEC-777, DEC-835: the gas is in the same call, and her $3 lands in the wallet on the card that names it, not before.
    const call = []
    let paidAt = -1
    for (let i = 0, quiet = 0; i < 320 && quiet < 8; i++) {   // ≤ 80 s: the call turns on its reading time (~25 s); 2 s of no card ends them
      if (!await speaker()) { quiet++; await sleep(250); continue }
      quiet = 0
      const line = `${await speaker()}: ${await js('document.getElementById("dlg-text").textContent')}`
      if (line !== call.at(-1)) call.push(line)
      if (paidAt < 0 && await js('window.__econ.money') > 0) paidAt = call.length - 1
      await sleep(250) }
    await client.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
    check(!await speaker(), `DEC-775: mom's call did not play out on their own: ${JSON.stringify(call)}`)
    check(/^Mom: He what/.test(call[0] ?? '') && /plumb outta gas/.test(call[2] ?? '') && /three dollars.*bag of peanuts/.test(call[3] ?? '') && call.length === 4,
      `DEC-835: mom's one call is not "he what", come by, "plumb outta gas", the money for both (no ring, no click): ${JSON.stringify(call)}`)
    { const m = await js('window.__econ.money'); check(m >= 4 && m <= 6 && m === Math.round(m), `DEC-835: her call's money is not $3 of gas and the peanuts' price in whole dollars: $${m}`) }
    check(paidAt === 3, `DEC-777: her money did not land on the card that names it (card ${paidAt}, $${await js('window.__econ.money')})`)
    check((await tut()).stop === 'pump' && !await js('window.__worstDay().pumpsShut'), `DEC-804: her $3 in hand, the station is not the stop or its pump is shut: ${JSON.stringify(await tut())}`)
    { const R = (await js('window.__dlgRec')).slice(rec0)
      check(R.some(r => r.sp === 'Mom') && R.every(r => !r.out && !r.in), `P8: under reduced motion a card slid (or mom's call never showed): ${JSON.stringify(R.slice(0, 4))}`) }
    const evePeek = () => js('JSON.stringify({ tut: window.__tutorial().phase, h: window.__day().clockH(), dlg: getComputedStyle(document.getElementById("dialogue-panel")).display })')
    const evening = () => js('window.__tutorial().phase === "day"')
    check(await evening(), `the evening ended before the map taps: ${await evePeek()}`)
    // Stage 2: M is the skip's hold now, but a TAP still opens the map (on the release) and closes it.
    // M is heard on its key events, not polled per step, so tap it as a player does (~100 ms of wall time): tap()'s two
    // RENDERED frames ran past the 1 s hold behind the map's first build, and the second tap armed the skip instead.
    const tapM = async () => { await key('m', true); await sleep(100); await key('m', false) }
    await tapM()
    check(await until(() => js('window.__map2d().isOpen()'), 2000), `a tap of M in the evening did not open the map: ${await evePeek()}`)
    check(await evening(), `the first tap of M skipped the evening: ${await evePeek()}`)
    await tapM()
    check(await until(() => js('!window.__map2d().isOpen()'), 2000), `a tap of M in the evening did not close the map: ${await evePeek()}`)
    check(await evening(), `a tap of M skipped the evening: ${await js('JSON.stringify({ tut: window.__tutorial().phase, wd: window.__worstDay(), h: window.__day().clockH(), dlg: document.getElementById("dlg-text")?.textContent.slice(0, 60), map: window.__map2d().isOpen() })')}`)
    // Stage 3, the safe drive: the clock holds on the way home, and off the road R puts the truck back on it.
    const h0 = await js('window.__day().clockH()'); await simFor(2)
    check(await js('window.__worstDay().held'), 'the tutorial does not hold the truck: a crash would cost damage (FEAT-184, DEC-151)')
    check(await js('window.__day().clockH()') === h0, `the clock ran on the evening's drive (${h0} → ${await js('window.__day().clockH()')})`)
    const lat = (x, z) => `(() => { const q = window.__roadSys().queryNearest(${x}, ${z}, 200); return q?.point ? Math.hypot(q.point.x - ${x}, q.point.z - ${z}) : 999 })()`
    // BUG-256: both spots (off the road here, the shoulder below) are the flattest point within 300 m of the joint at a given
    // distance from the road — graded under 1.5 % (under the rolling resistance, so a truck with the brake off stays put),
    // clear of hard props within 6 m, 90 m from every place — on a 2 m grid centered on the joint (~1 s). The old off-road
    // pick was the first point 25–45 m beside the road wherever the 5 s of W had left the truck (wall time, so it varied run
    // to run); some picks sat on a slope that rolled the truck, brake off, 38 m down into the 10 m band DEC-219 keeps safe
    // (6.2 m from the centerline), so no reset came. The game was right; the fixture was not.
    const flatSpot = (lo, hi) => js(`(() => { const v = window.__poi().list().find(p => p.type === 'foodVendor'), H = window.terrain; let best = null
      for (let dx = -300; dx <= 300; dx += 2) for (let dz = -300; dz <= 300; dz += 2) { const x = v.x + dx, z = v.z + dz
        const g = Math.hypot(H(x + 1, z) - H(x - 1, z), H(x, z + 1) - H(x, z - 1)) / 2
        if (g >= 0.015 || g < 1e-9 || (best && g >= best.g)) continue   // g === 0: height not streamed in yet (3590618618 read a flat 0 at a 35 % slope), not a flat spot
        const q = window.__roadSys().queryNearest(x, z, 100), lt = q?.point ? Math.hypot(q.point.x - x, q.point.z - z) : 0
        if (lt < ${lo} || lt > ${hi} || window.__poi().list().some(p => Math.hypot(p.x - x, p.z - z) < 90)) continue
        if (!window.__props()?.queryProps(x, H(x, z) + 1, z, 6).length) best = { x, z, g } }
      return best })()`)
    // FEAT-217: past the 20 m no-reset radius of every place (TUT_PARAMS.safeNearPoiM, DEC-281), and 20–45 m from the road
    // (5+ m past the 15 m where the countdown starts)
    const off = await flatSpot(20, 45)
    check(off, 'no off-road spot beside the joint')
    await seat(off.x, off.z, 0)
    // DEC-321: no reset is taught — off the road the HUD names no key; R still works, untaught.
    await simFor(0.5)
    check(!/puts you back/.test((await eve()).hud), `off the road, the tutorial's HUD still teaches a reset ("${(await eve()).hud}")`)
    await readCards(300)   // a lesson landing here would take the R
    await tap('r')
    check(await until(async () => { const v = await car(); return await js(lat(v.x, v.z)) < 5 }, 8000), 'R in the evening did not put the truck back on the road')
    check(await until(async () => !/off the road/.test((await eve()).hud), 2000), 'the HUD still says off the road on the road')
    // FEAT-184 (DEC-151): off the road with the brake off, the evening puts the truck back on it by itself.
    await seat(off.x, off.z, 0); await readCards(300)
    if (await js('window.__vs.parked')) await tap(' ')
    check(await until(() => js('document.getElementById("reset-countdown").style.opacity === "1" && /back on it in \\d/.test(document.getElementById("reset-countdown").textContent)'), 3000), 'FEAT-217: off the road, no reset countdown showed')
    // The reset counts 4 s of PLAY time (_playedS: real frame seconds while live, each frame clamped to 0.25 s), not wall
    // time, so a loaded box under 4 fps accrues it slower than the clock: poll long (a pass costs nothing extra).
    check(await until(async () => { const v = await car(); return await js(lat(v.x, v.z)) < 5 }, 45000), `off the road with the brake off, the evening did not put the truck back on it: ${await js(`(() => { const v = window.__vs.position
      return JSON.stringify({ lat: window.__campSys().nearRoadInfo(v.x, v.z).lateral.toFixed(1), fromSeat: Math.hypot(v.x - ${off.x}, v.z - ${off.z}).toFixed(1), kmh: (window.__vs.velocity.length() * 3.6).toFixed(1), parked: window.__vs.parked, tut: window.__tutorial().phase }) })()`)}`)
    await strayCheck('in the evening')
    // FEAT-217 (of3s, DEC-219): the shoulder (≤ 10 m past the road's side) is safe to sit on with the brake off — no countdown, no reset.
    // BUG-173 (DEC-230): the spot is the flattest point within 300 m that is on the shoulder (11–14 m from the centerline:
    // all four wheels past the road mesh and its 2.5 m shoulder, inside DEC-219's 15 m), graded under 1.5 % (under the
    // rolling resistance, so a truck with the brake off stays put), clear of hard props within 6 m, and 90 m from every
    // place. The old pick (the first ±9 m point beside the joint) sat on a 13–35 % cross-slope 2.3 m from a trunk: the
    // truck perched or rolled, by frame timing. The old tutorial seed 822480141 had no such point within 250 m along the joint's road.
    // The check below is unchanged. FEAT-229 (DEC-402): on 1872706826 the only such spot within 400 m is one ~10 m patch
    // 264 m north of the joint, so the search centers on the joint (not wherever R left the truck) on a 2 m grid (the 4 m
    // one stepped over the 3 m band; ~1 s).
    const sh = await flatSpot(11, 14)
    check(sh, 'FEAT-217: no shoulder spot found')
    await seat(sh.x, sh.z, 0); await readCards(300)
    if (await js('window.__vs.parked')) await tap(' ')
    await sleep(9000)   // > the 4 s of play it takes off the road
    { const v = await car(), d = await js(lat(v.x, v.z)), cd = await js('document.getElementById("reset-countdown").style.opacity')
      check(d > 5.5 && cd !== "1", `FEAT-217: the truck was reset (or counted down) on the shoulder: ${d.toFixed(1)} m off the road, ${Math.hypot(v.x - sh.x, v.z - sh.z).toFixed(1)} m from its seat, countdown "${cd}", parked ${await js('window.__vs.parked')}`) }
    // FEAT-229 (DEC-304), DEC-835: THE FIRING DAY's stops in turn: the station by work (her $3 at the pump, then the peanuts from
    // a storefront bay, the pumps shut), mom's door (her hand-over, DEC-305), the pack, Larry's, a camp made in the camping area
    // (DEC-304/308), Katie's talk at 17:00 (DEC-324), then the worst day on the way home: the flat, V, the spare that's flat too,
    // the recovery menu's free tow to the auto shop, a patch there, the night's headlights, and her bed. Each stop stamps the clock.
    const wd = () => js('window.__worstDay()')
    const tp = async (x, z, h) => {   // not seat(): its settle waits on the sim, and a lesson landing holds it
      await js(`window.__seated = false; window.__teleport(${x}, ${z}, ${h}).then(() => { window.__seated = true })`)
      check(await until(() => js('window.__seated'), 30000, 250), `the teleport to (${x.toFixed(0)}, ${z.toFixed(0)}) never seated`)
      await readCards(); await simFor(1)
    }
    const clock = () => js('window.__day().clockH()')
    const stamped = async (h, what) => check(await until(async () => Math.abs(await clock() - (h - 24)) < 0.6, 15000),   // FEAT-403 (DEC-778): it runs up, 2 h a second
      `${what}: the clock is not stamped ${h}:00 on day 0 (clockH ${await clock()})`)
    console.log(`  firing day: ${JSON.stringify(await wd())}`)
    // FEAT-403 (DEC-776): the first stop is the station nearest the joint, her $3 already in the wallet (her call).
    const pz = await js(`(() => { const q = window.__poi().list().find(q => q.id === window.__worstDay().pump.id); return window.__towSeat(q) })()`)
    await tp(pz.x, pz.z, pz.heading); await park(true)
    check(await until(() => js('document.getElementById("pump-display").classList.contains("on")'), 3000), "the station: parking at its pump opened no pump")
    // FEAT-184 (DEC-151) → DEC-719: mom makes you put her $3 of gas in, the same fuel for every player whatever her job paid —
    // the brake does not let go before (her card says so), and the pump stops at the $3.
    const gal0 = await js('window.__vs.fuel.gal'), pm0 = await js('window.__econ.money')
    const price = Number((await js('document.getElementById("pd-price").textContent')).replace('$', ''))
    await hold('f', 1); await tap(' '); await readCards()
    check(await js('document.getElementById("pump-display").classList.contains("on") && !window.__worstDay().pump.done'),
      `the brake let go at the pump short of her $3: ${JSON.stringify(await wd())}, $${await js('window.__econ.money')}`)
    await hold('f', 12)   // past the $3 at any flow: the pump stops there itself
    await sleep(300); await gateShot('17-pump-pay'); await padShot('17-pump-pay-pad')   // FEAT-305 item 7: the handbrake's key
    await tap(' ')
    check(await until(async () => (await wd()).pump.done, 3000), `filling up did not end the station's beat: ${JSON.stringify(await wd())}`)
    { const gal = await js('window.__vs.fuel.gal') - gal0, paid = pm0 - await js('window.__econ.money')
      check(Math.abs(paid - 3) < 0.01 && Math.abs(gal - 3 / price) < 0.05, `DEC-719: the fill-up did not buy exactly $3 of fuel (${(3 / price).toFixed(2)} gal at $${price}): $${paid.toFixed(2)}, ${gal.toFixed(2)} gal`) }
    check(await until(async () => (await tut()).stop === 'snack', 3000), `the fill-up did not send the day on to the store: ${JSON.stringify(await tut())}`)
    check(await js('window.__worstDay().pumpsShut'), 'DEC-801: the tank filled, the pumps stayed open')
    const waits = () => js('window.__tutorial().until')
    const wpt = () => js('window.__tutorial().wpt')   // the player's own pin: since P4 the map draws the leg's (her station) too
    // ringed: the gate marks on a 100 ms paint (tut-gate.js), so a card just turned, or a screen just re-rendered, is read
    // within a second, not on the instant
    const hi = (q) => until(() => js(`!!document.querySelector(${JSON.stringify(q)})?.classList.contains('tut-hi')`), 1000)
    // DEC-835: the same station's store, a bag of peanuts on her money; mom is still on the line.
    const gs = await js(`(() => { const q = window.__poi().list().find(q => q.id === window.__worstDay().pump.id), s = window.__towSeat({ ...q, pumpZones: null })   // its storefront bays, not the pump
      return { x: s.x, z: s.z, h: s.heading } })()`)
    await js(`window.__seated = false; window.__teleport(${gs.x}, ${gs.z}, ${gs.h}).then(() => { window.__seated = true })`)
    check(await until(() => js('window.__seated'), 30000, 250), 'the teleport to the gas station never seated')
    await readCards()
    check(saidAny(/^Mom: There you go\. Now pull up to the store/), `the tank paid for, mom did not send you over to the store: ${JSON.stringify(said.slice(-3))}`)
    check(await js('window.__worstDay().pumpsShut'), `the snack stop left the pumps open (DEC-323): ${JSON.stringify(await wd())}`)
    const shopUp = () => js('document.getElementById("svc-screen").checkVisibility()')
    if (!await shopUp()) { await simFor(1); await park(true) }
    check(await until(shopUp, 3000), `parked at the gas station for the snack, no shop: ${JSON.stringify(await tut())}`)
    // FEAT-288 P3b, the shop beat (DEC-422: "how to select an item, how to check out"): mom, still on the line.
    check(await until(async () => await waits() === 'cart', 3000), `the shop open, mom's shop card did not come: ${JSON.stringify(await tut())}`)
    await readCards()
    check(/^Mom: Pick the peanuts/.test(said.at(-1)) && said.at(-2) !== 'Phone: Ring ring ring', `the shop card is not mom's held call: ${JSON.stringify(said.slice(-3))}`)
    await js(SHOP_IN)   // FEAT-394: step past the Shop / Jobs chooser when offers are up
    await js('document.querySelector("#svc-screen [data-tab=shop]")?.click()')
    await sleep(300)   // FEAT-394: the shelf renders on the chooser click; the gate paints its locks on its 100 ms poll
    const nut = 'document.querySelector("#svc-screen .sv-line[data-item=bagOfPeanuts]")'
    check(await js(`!!${nut}`), `the gas station sells no peanuts: "${(await js('document.querySelector("#svc-screen").textContent')).slice(0, 200)}"`)
    // DEC-356: the shelf's own guard keeps her money (any other row "mom's money is for the peanuts", a second bag "one bag
    // will do", their buttons off). Her cards lock those rows before a click can reach them, so the guard is read off the
    // hook here and after check out; the shop renders it as the row's why line with its buttons off (service-screen.js).
    const snackLock = (id) => js(`window.__worstDay().snackLock(${JSON.stringify(id)})`)
    { const other = await js('document.querySelector("#svc-screen .sv-line[data-item]:not([data-item=bagOfPeanuts])")?.dataset.item ?? null')
      check(await snackLock('bagOfPeanuts') === null && (!other || /mom.s money is for the peanuts/.test(await snackLock(other))),
        `DEC-356 at the snack stop: the peanuts ${await snackLock('bagOfPeanuts')}, ${other} ${other && await snackLock(other)}`) }
    // the wrong row: locked (DEC-356's guard is the shop's own; her card refuses the click outright)
    { const other = 'document.querySelector("#svc-screen .sv-line[data-item]:not([data-item=bagOfPeanuts])")'
      if (await js(`!!${other}`)) { await js(`${other}.click()`)
        check(await js(`${other}.classList.contains("tut-locked") && !${other}.classList.contains("on")`), 'the shop card: another shelf row opened') } }
    check(await hi('#svc-screen .sv-line[data-item="bagOfPeanuts"]'), 'the shop card: the peanuts row is not ringed')
    await gateShot('14-shop-peanuts')
    await padOn()   // the fake pad: the D-pad walks the peanuts row and its add to cart alone, A presses
    // DEC-443 (FEAT-305): the highlight goes anywhere on the card; A on a wrong row does nothing, A on the right one acts
    const walk = []
    let inert = null
    for (let i = 0; i < 24 && await waits() === 'cart'; i++) {
      const f = await js(`(e => !e ? 'none' : e.dataset.act === 'stow' ? 'stow' : e.matches('.sv-line[data-item=bagOfPeanuts]:not(.on)') ? 'row' : (e.classList.contains('tut-locked') ? 'locked:' : 'other:') + (e.dataset.act ?? e.dataset.item ?? e.textContent.trim().slice(0, 20)))(document.querySelector('#svc-screen .nav-focus'))`)
      walk.push(f)
      if (f.startsWith('locked:') && inert === null) {   // A on it: the shop stays open, the card still waits, nothing opened
        const shelf = () => js('document.getElementById("svc-screen").textContent.length')
        const s0 = await shelf(); await btn(0); await sleep(250)
        inert = await shopUp() && await waits() === 'cart' && await shelf() === s0
      }
      await btn(f === 'row' || f === 'stow' ? 0 : 13)
    }
    await padOff()
    check(await until(async () => await waits() === 'bought', 3000), `the pad did not put the peanuts in the cart: ${JSON.stringify({ tut: await tut(), f: await navFocus(), walk })}`)
    check(inert === true, `DEC-443: the highlight never reached a locked element of the shop, or A on it did something (${inert}): ${JSON.stringify(walk)}`)
    check(await hi('#svc-screen [data-act="checkout"]'), 'the check out card: check out is not ringed')
    await gateShot('15-shop-checkout')
    await js('document.querySelector("#svc-screen [data-act=discard]").click()')   // the mouse: discard is refused
    check(await js('!!document.querySelector("#svc-screen [data-act=discard]")') && await waits() === 'bought', 'the check out card: discard emptied the cart')
    await js('document.querySelector("#svc-screen [data-act=checkout]").click()')
    check(await until(async () => (await tut()).stop === 'mom' && await waits() === 'shopshut', 3000), `checking out did not buy the peanuts and turn her card: ${JSON.stringify(await tut())}`)
    check(await js('window.__worstDay().pumpsShut'), 'DEC-801: the peanuts bought, the pumps opened')
    check(await snackLock('bagOfPeanuts') === 'one bag will do', `DEC-356: the peanuts bought, the shelf sells a second bag (${await snackLock('bagOfPeanuts')})`)
    // her send-off: leave, and only leave (a second bag: DEC-356's guard, checked below; here the row is locked too). The
    // click is refused at once (tut-gate.js computes it); the marks follow on the gate's 100 ms paint of the re-rendered shelf.
    await js(`${nut}.click()`)
    check(!await js(`${nut}.classList.contains("on")`), "mom's send-off: the peanuts row opened")
    check(await until(async () => await js(`${nut}.classList.contains("tut-locked")`) && await hi('#svc-screen [data-act="close"]'), 1000),
      `mom's send-off: the shelf is not locked, or back is not ringed: ${JSON.stringify(await js(`({ locked: ${nut}.classList.contains("tut-locked"), close: !!document.querySelector('#svc-screen [data-act="close"]'), hi: [...document.querySelectorAll("#svc-screen .tut-hi")].map(e => e.dataset.act ?? e.className) })`))}`)
    await gateShot('16-shop-leave')
    await readCards()
    await tap('Escape')
    // FEAT-394 (DEC-700): with offers up, Back from the shelf lands on the Shop / Jobs chooser; a second Back closes the card
    if (await until(() => js('!!document.querySelector("#svc-screen [data-act=shop]")'), 1000)) await tap('Escape')
    check(await until(async () => !await shopUp(), 2000), 'Escape did not close the gas station shop')
    // her send-off clears on the HUD poll (10 Hz): read on before it has, readCards stops at it as a card that waits
    check(await until(async () => await waits() !== 'shopshut', 2000), "the shop closed, mom's send-off card stayed up")
    await readCards()
    check(saidAny(/^Mom: That's everything\. Now come on home\./) && !saidAny(/^Katie: /), `her send-off, and no Katie yet: ${JSON.stringify(said.slice(-3))}`)
    { const m = await js('window.__econ.money'); check(m >= 0 && m < 1, `the peanuts did not leave just the bag's change: $${m}`) }
    // Mom's door: parked there, her hand-over (the owner's line).
    const mom = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'momsHouse')
      return { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } })()`)
    await js(`window.__seated = false; window.__teleport(${mom.x}, ${mom.z}, ${mom.h}).then(() => { window.__seated = true })`)
    check(await until(() => js('window.__seated'), 30000, 250), "the teleport to mom's never seated")
    await gateShot('p4-1-mom-ring')   // FEAT-288 P4: her parking ring (the look sheet)
    // The parking lesson lands near hers; read up to her hand-over, parking when no card is up.
    const handover = () => js('/Your uncle Larry left his pack here/.test(document.getElementById("dlg-text")?.textContent ?? "")')   // FEAT-395 (DEC-713)
    let heard = false
    for (let i = 0; i < 40 && (await speaker() || (await tut()).stop === 'mom'); i++) {
      if (await speaker()) { heard ||= await handover(); await tap('Enter'); await sleep(200) }
      else { await sleep(800); if (!await speaker() && (await tut()).stop === 'mom') { await park(true); await sleep(800) } }
    }
    await readCards()   // the stop can flip to 'pack' a beat before her card shows: then it is read here
    check((heard || saidAny(/^Mom: Your uncle Larry left his pack here/)) && (await tut()).stop === 'pack', `parked at mom's door, no hand-over in the owner's words: ${JSON.stringify(await tut())}`)
    check(!await js('getComputedStyle(document.getElementById("camp-panel")).display !== "none"'), "her door offered her bed in the morning (DEC-308)")
    await stamped(8, "mom's hand-over")
    // DEC-305 (DEC-238's errand): the pack lands by her steps; parked beside it, G loads it; parked at Larry's, he gives it you.
    check(await until(async () => !!(await tut()).pack, 3000), `mom's toss put no pack on the ground: ${JSON.stringify(await tut())}`)
    await readCards()   // the pick-up lesson
    await gateShot('p5-pickup-card')   // FEAT-305 item 2: 'Park' in the key color
    // FEAT-288 P5: the pick-up lesson's step names the pack, so the tossed pack wears the quest mark (beam + white pulse).
    check(await until(() => js('!!window.__questMark()'), 3000), `the tossed pack wears no quest mark (card up: ${JSON.stringify(await tut())})`)
    const pk = (await tut()).pack, mq = await js(`(() => { const q = window.__poi().list().find(q => q.type === 'momsHouse'); return { x: q.roadX, z: q.roadZ } })()`)
    // the truck 3 m out from the pack toward the road, nose on the pack (FEAT-288 P5: its mark in the chase view)
    const toRoad = Math.atan2(mq.x - pk.x, mq.z - pk.z)
    await js(`window.__seated = false; window.__teleport(${pk.x + 3 * Math.sin(toRoad)}, ${pk.z + 3 * Math.cos(toRoad)}, ${toRoad}).then(() => { window.__seated = true })`)
    check(await until(() => js('window.__seated'), 30000, 250), 'the teleport to the pack never seated')
    await simFor(2); await park(true)
    check(await until(async () => (m => m?.onScreen && m.lit)(await js('window.__questMark()')), 3000), `beside the pack its quest mark is not in view and pulsing: ${JSON.stringify(await js('window.__questMark()'))}`)
    await tap('g')
    check(await until(async () => (await tut()).stop === 'offer', 3000), `G beside the pack did not load it: ${JSON.stringify(await tut())}`)
    check(await until(async () => !await js('window.__questMark()'), 1000), 'the pack loaded, its quest mark stayed up')
    // FEAT-395 part 1 (DEC-713): parked by her steps, her job's card opens with her card on it, which waits for the accept
    // (only accept acts); taken, the day goes on to Larry's with the job in hand (her line on dropping one comes on the road).
    check(await until(() => js("window.__mission().state === 'offer' && !!window.__mission().offer?.fixed"), 5000),
      `the pack loaded, her job's card did not open: ${await js('window.__mission().state')}, ${JSON.stringify(await tut())}`)
    await readCards()
    check(saidAny(/^Mom: If you want to maximize your reward, watch the clock/) && await js('window.__tutorial().until') === 'accepted',
      `her job's card came without her clock-and-rank card waiting on the accept: ${JSON.stringify(said.slice(-2))}`)
    await js('document.getElementById("mp-decline").click()')   // forced: a decline only puts the same card back
    check(await until(() => js("window.__mission().state === 'offer'"), 3000), `declining her job did not bring its card back: ${await js('window.__mission().state')}`)
    await js('document.getElementById("mp-accept").click()')
    check(await until(() => js('window.__mission().isOnJob() && window.__mission().mission.noFail'), 3000), `accept did not take her job: ${await js('window.__mission().state')}`)
    await readCards()
    check(await until(async () => (await tut()).stop === 'larry', 3000), `her job taken, the day did not go on to Larry's: ${JSON.stringify(await tut())}`)
    check(await until(async () => (await eve()).gps, 3000), `the pack loaded, no GPS to Larry's: ${JSON.stringify(await eve())}`)
    const lq = await js(`(() => { const q = window.__poi().list().find(q => q.type === 'larrysHouse'); return { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } })()`)
    await js(`window.__seated = false; window.__teleport(${lq.x}, ${lq.z}, ${lq.h}).then(() => { window.__seated = true })`)
    check(await until(() => js('window.__seated'), 30000, 250), "the teleport to Larry's never seated")
    // FEAT-395: her job delivers on arrival — its result card, paid off TUT_JOB.pay by the rank (a teleport is an S) — then Larry.
    await readCards()   // the details lesson, if the run began before the seat (it clears with the job)
    check(await until(() => js("window.__mission().state === 'done'"), 8000), `her job did not deliver at Larry's: ${await js('window.__mission().state')}`)
    const tip = await js('window.__mission().result?.payout ?? 0')
    check(tip >= 2 && tip <= 6 && await js('window.__econ.money') >= tip, `her job paid $${tip} (TUT_JOB.pay is $2-$6, FEAT-403)`)
    await js('document.getElementById("mp-accept").click()')   // continue
    // The truck seats latched, which counts as parked: his hand-over may open a beat after the seat (as the joint's paycheck).
    await readCards(800, 'Uncle Larry')
    if (await speaker() !== 'Uncle Larry') { await simFor(1); await park(true) }
    check(await until(async () => await speaker() === 'Uncle Larry', 5000), `parked at Larry's with his pack, no hand-over (speaker "${await speaker()}", ${JSON.stringify(await tut())})`)
    await readCards()
    check((await tut()).stop === 'camp' && await js("window.__inv.list().some(r => r.id === 'pack')"), `Larry's hand-over did not leave the pack on board and send the day to the picnic: ${JSON.stringify(await tut())}`)
    await stamped(10, "Larry's")
    // FEAT-288 P3b, DEC-835, the map beat: Larry teaches it himself, each card waiting for its action, the wrong one refused;
    // the fake pad and the keyboard each take a turn.
    check(await waits() === 'map' && !await js('window.__map2d().isOpen()') && /^Uncle Larry: There's always work/.test(said.at(-1)), `Larry's cards did not stop on "open up your map": ${JSON.stringify([await tut(), said.at(-1)])}`)
    check(!await js('document.getElementById("skip-hint").checkVisibility()'), 'DEC-835: "hold M to skip" is up beside "open up your map: M"')
    await gateShot('10-map-card'); await padShot('10-map-card-pad')   // FEAT-305 item 6: the pad's ◂ Back
    await padOn(); await js('__fp.b[8] = 1'); await frames(2, 60); await js('__fp.b[8] = 0'); await frames(2, 60)   // View, a tap (a hold is the skip)
    check(await until(async () => await waits() === 'shelf', 3000) && await js('window.__map2d().isOpen()'), `the pad's View did not open the map and turn his card: ${JSON.stringify(await tut())}`)
    await gateShot('11-map-shelf-card')
    await padOff(); await tap('n'); await sleep(300)
    check(!await wpt(), 'N dropped a waypoint before his waypoint card (the gate)')
    // FEAT-428: the D-pad steps from place to place; a shop's card up turns the lesson.
    await padOn(); await btn(13)
    check(await js('window.__map2d()._stepId'), 'the D-pad stepped to no place')
    check(await stepTo('q => q.id !== "next" && window.__map2d()._getBoard().view(q.id, 0)?.sells'), 'the D-pad reached no shop')
    check(await until(async () => await waits() === 'mapshut', 5000), `a shop's shelf up did not turn his card: ${JSON.stringify(await tut())}`)
    check(await stepTo('q => q.id === "next"'), 'the D-pad did not reach the ranch')
    await gateShot('12-map-waypoint-card')
    await btn(3)   // the pad's Y: the waypoint, on the place stepped to
    check(await until(wpt, 3000), `the pad's Y on the ranch did not drop the waypoint: ${JSON.stringify({ at: await js('window.__map2d()._stepId'), tut: await tut() })}`)
    await padOff(); await tap('m')   // the keyboard closes it
    check(await until(async () => !await js('window.__map2d().isOpen()') && !await speaker(), 3000), `M did not close the map and end his map beat: ${JSON.stringify(await tut())}`)
    check(await until(async () => !await wpt(), 2000), 'DEC-835: the practice waypoint outlived the map')
    check(said.filter(t => /^Uncle Larry: /.test(t)).length <= 5 && !saidAny(/^Katie: /), `Larry's is not his five cards alone: ${JSON.stringify(said.filter(t => /^(Uncle Larry|Katie): /.test(t)))}`)
    // DEC-345, DEC-835: rolling, 300 m out of Larry's, Katie rings about the picnic: live cards, over the drive.
    { const r = await js(`(() => { const p = window.__map2d()._getWaypoint()?.poly ?? []; let d = 0
        for (let i = 1; i < p.length - 1; i++) { d += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z); if (d > 320) return { x: p[i].x, z: p[i].z, h: Math.atan2(-(p[i + 1].x - p[i].x), -(p[i + 1].z - p[i].z)) } }
        return null })()`)
      check(r, "Larry's cards over, no line on the map to the camping area")
      await tp(r.x, r.z, r.h); await crank(); if (await js('window.__vs.parked')) await tap(' ')
      await hold('w', 1.5)
      check(await until(async () => /Phone|Katie/.test(await speaker()), 5000), `rolling out of Larry's, Katie never rang (speaker "${await speaker()}", ${JSON.stringify(await tut())})`)
      await park(true); await readCards()
      check(saidAny(/^Phone: Ring ring ring/) && saidAny(/^Katie: .*picnic out at the old McGill ranch.*peanuts/), `no picnic call from Katie in the owner's words, with the peanuts: ${JSON.stringify(said.slice(-4))}`) }
    // DEC-346: the camping area, the old McGill ranch — the waypoint already on its door and the HUD's
    // guiding text; at the waypoint Katie calls (DEC-345) and walks you through it: Z looks for a site (the vibe bar's card),
    // a re-park asks, "make camp" makes it (no sleep on offer, DEC-308; the snack's card), the peanuts eaten in camp bring
    // her talk (DEC-347) and the 17:00 stamp; then break camp.
    const ranch = await js('({ w: window.__map2d()._getWaypoint(), d: window.__tutorial().camp })')
    check(ranch.w && ranch.d && Math.hypot(ranch.w.x - ranch.d.x, ranch.w.z - ranch.d.z) < 1 && ranch.w.poly?.length > 1,   // FEAT-288 P4: and its line
      `Larry's cards over, no waypoint or no line on the camping area: ${JSON.stringify({ ...ranch, w: ranch.w && { ...ranch.w, poly: ranch.w.poly?.length } })}`)
    check(/McGill ranch/.test((await eve()).hud),   // DEC-852: place, distance: one line
      `the drive to the camping area does not read "<dist> - the old McGill ranch" ("${(await eve()).hud}")`)
    const door = await js(`(() => { const d = window.__tutorial().camp, nr = window.__roadSys().queryNearest(d.x, d.z, 30)
      return { x: nr.point.x, z: nr.point.z, h: Math.atan2(-nr.tangent.x, -nr.tangent.z) } })()`)
    await js(`window.__seated = false; window.__teleport(${door.x}, ${door.z}, ${door.h}).then(() => { window.__seated = true })`)
    check(await until(() => js('window.__seated'), 30000, 250), 'the teleport to the waypoint never seated')
    check(await until(() => js('/Ring ring ring|already there/.test(document.getElementById("dlg-text")?.textContent ?? "")'), 5000), `at the waypoint, no call from Katie: ${JSON.stringify(await tut())}`)
    await readCards()
    check(saidAny(/^Katie: .*Hold B and select the camping menu to look for a campsite, then drive slowly down the road\. Anything flat enough will do!$/)
      && said[said.length - 1] !== 'Katie: click', `Katie's camp instruction is not the owner's words, or she hung up before the hunt (DEC-355): ${JSON.stringify(said.slice(-3))}`)
    check(saidAny(/^Katie: You're already there\? I'll just pull over where I see your truck\./),
      `Katie's arrival call is not the owner's words: ${JSON.stringify(said.slice(-3))}`)
    check(!await js('window.__map2d()._getWaypoint()'), 'arrived, the waypoint stayed on the map')
    await simFor(0.5)
    // Graded from the road, as the prompt grades (camp.js evaluate). A pick graded before its chunk streamed in can read
    // otherwise once the truck is there, so each is re-graded from the seat and the next taken if it no longer holds.
    const sites = await js(`(() => { const C = window.__campSys(), R = window.__roadSys(), d = window.__tutorial().camp, out = []
      for (let r = 0; r <= 300 && out.length < 6; r += 12) for (let a = 0; a < 6.28 && out.length < 6; a += r ? 12 / r : 7) {
        const nr = R.queryNearest(d.x + r * Math.cos(a), d.z + r * Math.sin(a), 30); if (!nr?.point) continue
        if (out.some(o => Math.hypot(o.x - nr.point.x, o.z - nr.point.z) < 25)) continue
        const g = C.evaluate(nr.point.x, nr.point.z)
        if (g.inZone && g.withinTether && g.flat && g.pad) out.push({ x: nr.point.x, z: nr.point.z, h: Math.atan2(-nr.tangent.x, -nr.tangent.z) }) }
      return out })()`)
    check(sites.length, `no campsite in the camping area at ${JSON.stringify((await tut()).camp)}`)
    const holds = () => js('(() => { const v = window.__vs.position, g = window.__campSys().evaluate(v.x, v.z); return g.inZone && g.withinTether && g.flat && !!g.pad })()')
    let site = null
    for (const c of sites) { await tp(c.x, c.z, c.h); if (await holds()) { site = c; break } }
    check(site, `no campsite in the camping area holds once the truck is there: ${JSON.stringify(sites)}`)
    const campPanel = () => js('getComputedStyle(document.getElementById("camp-panel")).display !== "none"')
    const shown = id => js(`getComputedStyle(document.getElementById("${id}")).display !== "none"`)
    check(await until(() => js('document.getElementById("camp-row")?.style.display === "flex"'), 3000), 'no tent at the camping area')
    await tap('z')
    check(await until(() => js('/That.s the vibe/.test(document.getElementById("dlg-text")?.textContent ?? "")'), 5000), 'looking for a campsite, Katie did not explain the vibe bar')
    await readCards()
    check(said[said.length - 1] === 'Katie: click', `the vibe cards did not hang up Katie's call (DEC-354): ${JSON.stringify(said.slice(-2))}`)
    const makeUp = async () => await campPanel() && await shown('cp-make')
    for (let i = 0; i < 4 && !await makeUp(); i++) { await park(true); await until(makeUp, 1500) }   // the re-park the hunt asks for
    if (!await makeUp()) console.log('  camp: ' + await js(`JSON.stringify((() => { const v = window.__vs.position, g = window.__campSys().evaluate(v.x, v.z)
      return { site: ${JSON.stringify(site)}, v: [v.x, v.z], parked: window.__vs.parked, speed: window.__vs.velocity.length(), inZone: g.inZone, tether: g.withinTether, flat: g.flat, pad: !!g.pad, lateral: g.lateral,
        row: document.getElementById("camp-row")?.style.display, rowText: document.getElementById("camp-row")?.textContent.trim().slice(0, 80), panel: document.getElementById("camp-panel").style.display } })())`))
    check(await makeUp(), `Z and a park at the campsite opened no "make camp": ${JSON.stringify(await tut())}`)
    check(!await shown('cp-truck'), 'the camping area offers the truck as a bed (DEC-308)')
    await js('document.getElementById("cp-make").click()')
    check(await until(() => shown('cp-break'), 6000), 'making camp did not make it')
    check(await until(() => js('/break out that snack: select inventory and eat the peanuts/.test(document.getElementById("dlg-text")?.textContent ?? "")'), 5000), 'camp made, Katie did not send you to the inventory for the snack (DEC-355)')
    check(!await js('!!window.__map2d()._getWaypoint()') && !/McGill/.test((await eve()).hud || ''), 'camped, the ranch pin or its line is still up (DEC-356)')
    await readCards()
    check(!await shown('cp-sleep'), 'the camp offers sleep on the firing day (DEC-308)')
    await js('document.getElementById("cp-item").click()')   // FEAT-305: eaten from the inventory she names, left open
    check(await until(() => js('document.getElementById("inv-screen").classList.contains("open")'), 1000), "the camp card's inventory button opened no inventory")
    check(await js("window.__inv.use('bagOfPeanuts')"), 'the peanuts could not be eaten')
    check(await until(() => js('/now that you don.t have a job/.test(document.getElementById("dlg-text")?.textContent ?? "")'), 5000), `eating in camp brought no call from Katie: ${JSON.stringify(await tut())}`)
    check(!await js('document.getElementById("inv-screen").classList.contains("open")'), "FEAT-305: the inventory is still open under Katie's talk")
    await stamped(17, "Katie's call")
    check(await js('!/\\{dir\\}|\\{deeds\\}/.test(document.getElementById("dialogue-panel").textContent)'), "Katie's call left a fill unfilled")
    // FEAT-288 P3a: under Katie's talk the camp card is locked (break camp refused: a press-any-key card locks what lies under
    // it), and the pad's B turns a press-any-key card without opening the B menu (DEC-422: "press any key should override
    // holding B for the B menu"). Her first card is read here (recorded as readCards would), then turned by B.
    await sleep(1500)   // typed out (a press on a card still streaming in only fills it), and the gate's 10 Hz paint
    await js('document.getElementById("cp-break").click()'); await sleep(300)
    check(await campPanel() && await shown('cp-break') && await js('document.getElementById("cp-break").classList.contains("tut-locked")'),
      `FEAT-288: break camp was not locked under Katie's talk (camp ${await campPanel()}, locked ${await js('document.getElementById("cp-break").classList.contains("tut-locked")')})`)
    await gateShot('5-katie-talk')
    { const card = () => js('document.getElementById("dlg-text").textContent'), t0 = await card()
      said.push(`${await speaker()}: ${t0}`)
      await padOn(); await js('__fp.b[1] = 1'); await frames(4, 80)
      const menu = await js('document.body.classList.contains("hud-menu-on")')
      await js('__fp.b[1] = 0'); await frames(3, 80); await padOff(); await sleep(300)
      check(!menu && await card() !== t0, `FEAT-288: the pad's B did not turn Katie's card (menu opened ${menu}, card "${(await card()).slice(0, 40)}")`) }
    check(await readCards() === 2, "Katie's talk is not her three cards (DEC-835)")   // the first was turned by B above
    { const w = said.findLastIndex(t => /now that you don.t have a job/.test(t))
      check(said[w].startsWith("Katie: So what are you gonna do now that you don't have a job? I hear there's an expedition camp") && saidAny(/new supply route/) && saidAny(/^Katie: They'd take anyone with \d+ good deeds/) && said[w - 1] !== 'Phone: Ring ring ring' && !said.slice(w).includes('Katie: click'),
        `Katie's talk at the camp is not in person (no "Hey, it's me.", no ring, no click, DEC-355): ${JSON.stringify(said.slice(w - 1, w + 1))}`) }
    if (await js('document.getElementById("inv-screen").classList.contains("open")')) await tap('Escape')
    // BUG-189: in camp no menu hint to start the truck, and no pedal latches. W held in camp: no hint; focus lost with W
    // down: W is up (vehicle.js blur). A pad whose trigger reads half-pressed before its first report (the standard
    // mapping's axis at 0): no throttle until the trigger has been seen at rest, then it drives.
    { const hint = () => js('document.getElementById("ignition-hint").style.opacity')
      await key('w', true); await simFor(0.5)
      check(await hint() !== '1', 'BUG-189: in camp, W raised the "start the truck" hint')
      await js('window.dispatchEvent(new Event("blur"))'); await simFor(0.5)
      check(await js('window.__vs.throttle') === 0, `BUG-189: focus lost with W down, the throttle stayed ${await js('window.__vs.throttle')}`)
      await key('w', false)
      await padOn(); await btn(4)   // LB (the clutch, inert here) puts the pad in charge
      await js('__fp.b[7] = 0.5; window.dispatchEvent(Object.assign(new Event("gamepadconnected"), { gamepad: { index: 0 } }))'); await simFor(0.5)
      check(await js('window.__vs.throttle') === 0 && await hint() !== '1', `BUG-189: a trigger never seen at rest drove: throttle ${await js('window.__vs.throttle')}, hint ${await hint()}`)
      await js('__fp.b[7] = 0'); await simFor(0.2); await js('__fp.b[7] = 1'); await simFor(0.3)
      check(await js('window.__vs.throttle') > 0.5, `BUG-189: the trigger seen at rest then pressed did not drive: ${await js('window.__vs.throttle')}`)
      await js('__fp.b[7] = 0'); await simFor(0.3); await padOff() }
    await js('document.getElementById("cp-break").click()')
    check(await until(async () => !await campPanel(), 3000), 'break camp did not close the camp')
    check((await tut()).stop === 'home', `Katie's call did not send the day home: ${JSON.stringify(await tut())}`)
    await crank(); await readCards()   // making camp turned the key off
    console.log('  worst day: halfway')
    // Halfway home: a road point at 40 % of the crow distance from mom's, once the home leg is measured.
    await simFor(0.5)
    // FEAT-288 P4 (DEC-422): the leg home is on the map, a pin on her door and the GPS's line to it.
    { const w = await js(`(() => { const w = window.__map2d()._getWaypoint(), q = window.__map2d()._getPois().find(q => q.type === 'momsHouse')
        return w && { d: Math.hypot(w.x - q.x, w.z - q.z), n: w.poly?.length ?? 0 } })()`)
      check(w && w.d < 60 && w.n > 1, `FEAT-288: the drive home shows no pin by mom's or no line on the map: ${JSON.stringify(w)}`) }
    if (process.env.GATE_SHOTS) { await tap('m'); await sleep(2500); await gateShot('p4-2-map-home'); await tap('m'); await sleep(500) }
    const half = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'momsHouse'), v = window.__vs.position
      const x = q.x + (v.x - q.x) * 0.4, z = q.z + (v.z - q.z) * 0.4, nr = window.__roadSys().queryNearest(x, z, 400)
      return nr?.point ? { x: nr.point.x, z: nr.point.z, h: Math.atan2(-nr.tangent.x, -nr.tangent.z) } : null })()`)
    check(half, 'no road halfway home')
    await tp(half.x, half.z, half.h)
    await simFor(1)
    check(!(await wd()).flat, 'FEAT-424: the flat went off under a truck at rest')
    await crank(); if (await js('window.__vs.parked')) await tap(' ')
    await hold('w', 3)
    check(await until(async () => (await wd()).flat && await js('window.__damage.flat.includes(true)'), 3000), `halfway home, no flat: ${JSON.stringify(await wd())}`)
    // DEC-835: the most worn tire is the one that pops, whichever corner that is on this run's truck, and the cards name it.
    const CC = ['FL', 'FR', 'RL', 'RR'], fc = await js('window.__damage.flat.indexOf(true)'), C = CC[fc], word = ['front left', 'front right', 'rear left', 'rear right'][fc], rest = JSON.stringify(CC.filter(c => c !== C))
    { const cond = await js('["FL", "FR", "RL", "RR"].map(c => window.__damage.get("tire" + c))'); check(cond[fc] < 0.5 && cond[fc] === Math.min(...cond), `DEC-835: the ${word} popped, not the most worn tire under half: ${JSON.stringify(cond)}`) }
    console.log('  worst day: the flat')
    await park(true)
    // FEAT-217 (DEC-271/272): the line says pull over, and the accelerator is cut — W neither drives nor lets the brake go.
    // BUG-340: a blink in flight opens under a card that holds the sim (it froze shut: the whole screen black at mom's door)
    await js('window.__day()._beginBlink(100, 100, 100, false)')
    check(await until(() => js('window.__day().eyelidFactor() === 0 && !window.__day()._blink'), 3000), 'BUG-340: a blink froze under a held card')
    await readCards()   // the flat's card holds the sim
    check(/pull over and check your tire/.test((await eve()).hud), `after the flat the HUD does not say pull over ("${(await eve()).hud}")`)
    await hold('w', 1)
    check(await js('window.__vs.parked && window.__vs.throttle === 0'), `after the flat W still drove: parked ${await js('window.__vs.parked')}, throttle ${await js('window.__vs.throttle')}`)
    await readCards()   // up to the flat's card: it waits for V (DEC-359)
    check(await js('window.__tutorial().until') === 'damage', `the flat's card does not wait for V: ${JSON.stringify(await js('window.__tutorial()'))}`)
    await js('window.__inv.use("spareTire")'); await sleep(300)   // DEC-359: tire work before V is locked (silent)
    check(await js('!document.getElementById("dmg-screen").classList.contains("picking")'), 'the spare picker opened before the damage screen was looked at (DEC-359)')
    // FEAT-288 P2 (src/tut-gate.js): the flat's card is a gate step — V is its lesson and every other locked action is
    // refused: Tab, and a real mouse click on the inventory icon, open nothing; the V icon wears the ring, the inventory
    // icon is dimmed. The mark is read on screen (checkVisibility), as a player sees it.
    const gateMarks = () => js(`JSON.stringify({ inv: document.getElementById("inv-screen").classList.contains("open"),
      hi: [...document.querySelectorAll(".tut-hi")].filter(e => e.checkVisibility()).map(e => e.id || e.className.split(" ")[0]),
      locked: [...document.querySelectorAll(".tut-locked")].map(e => e.id).filter(Boolean) })`)
    await sleep(300)   // the gate's 10 Hz paint
    await tap('Tab'); await sleep(300)
    { const r = await js('(() => { const b = document.getElementById("inv-icon").getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } })()')
      for (const type of ['mousePressed', 'mouseReleased']) await client.cmd('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 })
      await sleep(300)
      const g = JSON.parse(await gateMarks())
      check(!g.inv, `FEAT-288: at the flat, Tab or a click on the inventory icon opened the inventory (locked): ${JSON.stringify(g)}`)
      check(g.hi.includes('dmg-icon') && g.locked.includes('inv-icon'), `FEAT-288: at the flat the V icon is not ringed on screen, or the inventory icon not dimmed: ${JSON.stringify(g)}`) }
    await tap('v'); await readCards()   // FEAT-403 (DEC-781): the condition screen's one card — fit the spare right there
    check(await js('window.__tutorial().until') === 'spare', `the damage card does not wait for the spare: ${JSON.stringify(await js('window.__tutorial()'))}`)
    await sleep(300)
    // On the condition screen a real click on "Swap two wheels" opens no picker, Tab opens no inventory, and the flat
    // corner's row and "Fit the spare" are ringed.
    { const r = await js('(() => { const b = document.querySelector("#dmg-screen .ds-swap").getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } })()')
      for (const type of ['mousePressed', 'mouseReleased']) await client.cmd('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 })
      await sleep(300)   // FEAT-424: Tab opens the inventory here now, where the spare can be fitted too
      const g = await js(`({ picking: document.getElementById("dmg-screen").classList.contains("picking"), open: document.getElementById("dmg-screen").classList.contains("open"),
        inv: document.getElementById("inv-screen").classList.contains("open"), swapLocked: document.querySelector("#dmg-screen .ds-swap").classList.contains("tut-locked"),
        hi: [...document.querySelectorAll("#dmg-screen .tut-hi")].map(e => e.dataset.track ?? e.dataset.act) })`)
      check(!g.picking && g.open && !g.inv && g.swapLocked && g.hi.includes('tire' + C) && g.hi.includes('spare'),
        `FEAT-403: the condition screen is not locked to the lesson (swap refused, the ${word} and "Fit the spare" ringed): ${JSON.stringify(g)}`)
      check(await js(`document.getElementById("dlg-text").textContent.includes("${word}")`), `DEC-835: the card does not name the ${word}`) }
    await gateShot('1-diagnostics')
    { const r = await js('(() => { const b = document.querySelector("#dmg-screen [data-act=spare]").getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } })()')
      for (const type of ['mousePressed', 'mouseReleased']) await client.cmd('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 }) }
    check(await until(() => js('document.getElementById("dmg-screen").classList.contains("picking")'), 1000), '"Fit the spare" opened no tire picker')
    await gateShot('3-spare-picker')
    // FEAT-305 (owner: "allows you to put the spare on the wrong corner"): only the flat corner takes it
    { const g = await js(`(() => { const d = document.getElementById("dmg-screen")
        for (const c of ${rest}) d.querySelector(".ds-pbtn[data-track=tire" + c + "]").click()
        return { on: d.querySelector(".ds-pbtn.on")?.dataset.track ?? null, act: !!d.querySelector("[data-act=pick-do]"),
          off: ${rest}.every(c => d.querySelector(".ds-pbtn[data-track=tire" + c + "]").disabled), fl: !d.querySelector(".ds-pbtn[data-track=tire${C}]").disabled } })()`)
      check(!g.on && !g.act && g.off && g.fl, `FEAT-305: the spare's picker took a corner that is not the flat one: ${JSON.stringify(g)}`) }
    await js(`document.querySelector("#dmg-screen .ds-pbtn[data-track=tire${C}]").click()`)
    await js('document.querySelector("#dmg-screen [data-act=pick-do]").click()'); await readCards()   // the spare: flat too (waits for X)
    check(await js('window.__tutorial().until') === 'recovery', `the spare's card does not wait for the recovery menu: ${JSON.stringify(await js('window.__tutorial()'))}`)
    await tap('Escape')   // the spare's picker; closing it reopens the inventory (parked)
    if (await until(() => js('document.getElementById("inv-screen").classList.contains("open")'), 1000)) await tap('Escape')
    console.log('  worst day: the tow')
    await tap('x')
    check(await until(() => js('!!document.querySelector("#recovery-card button[data-act=towShop]:not([disabled])")'), 2000), 'the recovery menu offers no tow to a shop')
    await sleep(300)   // FEAT-288 P3a: of the recovery menu only the tow to the shop is live (and ringed)
    { const g = await js(`[...document.querySelectorAll("#recovery-card button[data-act]")].map(b => b.dataset.act + (b.classList.contains("tut-locked") ? ":locked" : "") + (b.classList.contains("tut-hi") ? ":hi" : ""))`)
      check(g.every(a => a.startsWith('towShop') ? a === 'towShop:hi' : a.endsWith(':locked')), `FEAT-288: the tow menu is not the shop's tow alone: ${JSON.stringify(g)}`) }
    await gateShot('4-tow')
    // BUG-178: a 4 s state trace (20 Hz) from the click, printed only if the shop never opens.
    await js(`window.__towTrace = []; (() => { const t0 = performance.now(), id = setInterval(() => { const p = window.__vs.position, q = window.__poi().nearest(p.x, p.z), pe = document.getElementById("poi-prompt")
      window.__towTrace.push([Math.round(performance.now() - t0), window.__vs.parked, +p.x.toFixed(1), +p.z.toFixed(1), q && q.type, q && +Math.hypot(q.x - p.x, q.z - p.z).toFixed(1), window.__mission()?.state, window.__story?.()?.isEntering(),
        document.getElementById("svc-screen").checkVisibility(), window.__tutorial().phase, pe.style.display, pe.textContent.slice(0, 40), +window.__day().clockH().toFixed(2), document.getElementById("inv-screen")?.classList.contains("open"), document.getElementById("recovery-card")?.checkVisibility(), document.getElementById("svc-screen").className, document.getElementById("pump-display").classList.contains("on")])
      if (window.__towTrace.length > 80) clearInterval(id) }, 50) })()`)
    await js('document.querySelector("#recovery-card button[data-act=towShop]").click()')
    await js('document.querySelector("#recovery-card button[data-act=towGo]").click()')   // FEAT-307: the confirm (the lesson's allow list names it)
    // The shop opens on the parked edge after the tow's reseat, which awaits the seat like a teleport: seat()'s ceiling.
    check(await until(() => js('document.getElementById("svc-screen").checkVisibility()'), 30000), `the tow did not land at an open shop: ${await js(`JSON.stringify({ parked: window.__vs.parked,
      v: +window.__vs.velocity.length().toFixed(2), card: document.getElementById("dialogue-panel").checkVisibility() && document.getElementById("dlg-speaker").textContent,
      shop: (() => { const p = window.__vs.position, q = window.__poi().list().filter(q => q.type === 'autoShop').sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0], s = q && window.__towSeat(q)
        return s && { fromSeat: +Math.hypot(p.x - s.x, p.z - s.z).toFixed(1), fromMarker: +Math.hypot(p.x - q.x, p.z - q.z).toFixed(1) } })(), h: window.__day().clockH(), trace: window.__towTrace })`)}`)
    check((await wd()).towed, 'the tow was not counted (the night beat)')
    console.log('  worst day: the shop')
    await readCards()   // the shop's cards, up to mom's patch lesson (FEAT-305), which waits for the patch's check out
    check(await js('window.__tutorial().until') === 'patched', `FEAT-305: the shop's card does not wait for the patch: ${JSON.stringify(await js('window.__tutorial()'))}`)
    const m0 = await js('window.__econ.money')
    // DEC-443: the Shop tab is browsable under it, but a tire for the flat corner does not buy (the wrong option does nothing)
    await js(SHOP_IN)   // FEAT-394: step past the Shop / Jobs chooser when offers are up
    await js('document.querySelector("#svc-screen [data-tab=shop]")?.click()')
    const fit = `document.querySelector("#svc-screen button[data-act=buy][data-socket=tire${C}]:not([disabled])")`
    // FEAT-196: a shelf row's options show only while it is selected — select each in turn until one fits that corner.
    await js(`(() => { const lines = () => [...document.querySelectorAll("#svc-screen button[data-act=node][data-slot]")]
      for (let i = 0; i < lines().length && !${fit}; i++) lines()[i].click() })()`)
    if (await js(`!!${fit}`)) { await js(`${fit}.click()`); await sleep(200)
      check(await js('!document.querySelector("#svc-screen [data-act=checkout]") && window.__tutorial().until === "patched"'), 'DEC-443: under the patch lesson a tire bought on the Shop tab') }   // (an open tire row previews it on the truck: the flat reads fixed until the row closes)
    // the lesson's path: Maintenance, then each row ringed in turn down to the flat corner's patch, then check out
    const ringed = () => js('[...document.querySelectorAll("#svc-screen .tut-hi")].map(e => e.dataset.id ?? e.dataset.tab ?? e.dataset.act)')
    const path = []
    for (const q of ['[data-tab=maint]', '.sv-line[data-d="0"][data-id=twbs]', '.sv-line[data-d="1"][data-id=tw]', `.sv-line[data-d="2"][data-id=${C}]`,
      `.sv-line[data-id=${C}].on + .sv-kids > .sv-line[data-id=tire]`, `[data-act=patch][data-track=tire${C}]`]) {
      await sleep(250); path.push((await ringed()).join('+'))
      if (path.length === 4) { await gateShot('18-shop-patch-path'); await padShot('18-shop-patch-path-pad') }   // the ring on the corner, the highlight elsewhere
      const before = (await ringed()).join('+'), why = async () => JSON.stringify({ path, tab: await js('document.querySelector("#svc-screen .sv-tab.on")?.dataset.tab'), ringed: before, tut: await js('window.__tutorial()') })
      check(await js(`!!document.querySelector('#svc-screen ${q}')`), `BUG-336: the lesson's next row ${q} is missing: ${await why()}`)
      await js(`document.querySelector('#svc-screen ${q}').click()`)
      // BUG-336: wait on the real state (the ring moves on), never a sleep; a click that did not take fails HERE, naming the tab and the step
      check(await until(async () => (await ringed()).join('+') !== before, 3000, 50), `BUG-336: the click on ${q} did not move the ring: ${await why()}`)
    }
    await sleep(250); path.push((await ringed()).join('+'))
    await gateShot('19-shop-patch')
    check(path.join() === `maint,twbs,tw,${C},tire,patch,checkout`, `FEAT-305: the patch lesson does not ring one next row at a time: ${path.join()}`)
    const lightsUp = () => js('/headlights/.test(document.getElementById("dlg-text")?.textContent ?? "") && document.getElementById("dialogue-panel").checkVisibility()')
    check(await until(() => js(`!window.__damage.flat[${fc}]`), 2000) && !await lightsUp() && await js('window.__tutorial().until') === 'patched',
      "FEAT-305: the patch in the cart: the flat is not fixed, or the lesson moved on before the check-out")
    await js('document.querySelector("#svc-screen [data-act=checkout]").click()')   // FEAT-212: the cart
    // BUG-253: the card turns on the HUD poll and its ring lands on the gate's next 100 ms paint, so wait for both
    check(await until(async () => await js('window.__tutorial().until') === 'svcshop' && (await ringed()).join() === 'shop', 3000),
      `FEAT-305: checked out, mom does not point at the Shop tab: ${JSON.stringify({ tut: await js('window.__tutorial()'), ringed: await ringed() })}`)
    await gateShot('20-shop-tab-rb'); await padShot('20-shop-tab-rb-pad')
    await tap('e')   // the keyboard's tab step (the pad's RB)
    check(await until(async () => await lightsUp() && await js('document.getElementById("svc-screen").checkVisibility()'), 3000),
      `FEAT-288 P4 (DEC-422): the tire's check-out put no headlights card up in the shop (it waited for the shift): ${await js('JSON.stringify({ tut: window.__tutorial(), dlg: document.getElementById("dlg-text")?.textContent.slice(0, 60), shop: document.getElementById("svc-screen").checkVisibility(), flat: window.__damage.flat, wd: window.__worstDay() })')}`)
    check(await js('window.__econ.money') === m0, `the tire was not on mom (FEAT-184): $${m0} → $${await js('window.__econ.money')}`)
    console.log(`  the fix: energy ${(await js('window.__day().energyH()')).toFixed(2)} h before (${await js('window.__day().stage()')})`)
    await tap('Escape'); await tap(' ')   // out of the shop, off the brake: the night drive, under the lights' card
    await readCards()   // up to the lights' card, which waits for L (DEC-359)
    check(await js('window.__tutorial().until') === 'lights', `the headlights card does not wait for L: ${JSON.stringify(await js('window.__tutorial()'))}`)
    await tap('l')   // it clears on the lights, on the HUD poll (BUG-253: read on before it does and her next card is left up, holding the blink)
    await until(async () => await js('window.__tutorial().until') !== 'lights', 2000); await readCards()   // her slow-down card follows
    // DEC-357: the tire fixed, the driver is SLEEPY, and blinks on the held clock's drive (day.js blinkOnly).
    check(await js('window.__day().stage()') === 'sleepy', `the tire fixed, the driver is not sleepy (DEC-357): ${await js('window.__day().energyH()')} h`)
    { const h1 = await clock(); await js('window.__day()._nextBlinkH = 1e-4')
      const ok = await until(() => js('!!window.__day()._blink'), 2000) && await clock() === h1
      check(ok, ok || `DEC-357: no blink on the sleepy night drive, or the clock ran: clock ${h1} → ${await clock()} ${await js('JSON.stringify({ parked: window.__vs.parked, stage: window.__day().stage(), next: window.__day()._nextBlinkH, tut: window.__tutorial(), dlg: document.getElementById("dlg-text")?.textContent })')}`) }
    // Parked at hers: home safe (DEC-325), her hunger line, her sleep card, the timer preset to wake at 07:00 on
    // day 0 — and sleeping ends the firing day.
    // Not seat(): its settle waits on the sim, and the lessons that land on arrival hold it — read them first.
    await js(`window.__seated = false; window.__teleport(${mom.x}, ${mom.z}, ${mom.h}).then(() => { window.__seated = true })`)
    check(await until(() => js('window.__seated'), 30000, 250), "the teleport to mom's never seated")
    // FEAT-184: the flat's lessons were read on the way. The truck seats latched, and after the tow that counts as a pull:
    // her sleep card (and its lessons) may already be open on arrival — then no second park, whose Space would turn them.
    const panel = () => js('getComputedStyle(document.getElementById("camp-panel")).display !== "none"')
    let lessons = await readCards()
    if (await js('window.__tutorial().until') === 'park') { await simFor(1); await park(true); lessons += await readCards() }   // DEC-359: her park card waits for the full stop + handbrake
    if (!await panel()) { await simFor(1); await park(true) }   // the 0.5 m drop lands, then a fresh pull
    check(await until(panel, 3000), "parking at mom's that night opened no sleep card")
    lessons += await readCards()
    check(lessons >= 2, `no welcome and no parked clock at hers (${lessons} read)`)
    check(await until(async () => await clock() >= -2.51, 15000), `her door that night did not stamp 21:30 (clockH ${await clock()})`)   // DEC-778: it runs up
    check(saidAny(/^Mom: .*Set your alarm clock for 6:30 am/), `mom's sleep card does not say to set the alarm clock (DEC-357): ${JSON.stringify(said.slice(-3))}`)
    // FEAT-288 P3a (DEC-422/426 Q4): no packed lunch before breakfast; under her sleep card (it waits for the night) "leave" is
    // locked and sleep is ringed.
    check(await js('window.__inv.list().filter(e => e.id === "packedLunch").length') === 0, `FEAT-288: packed lunches in the bag before breakfast: ${await js('JSON.stringify(window.__inv.list().map(e => e.id))')}`)
    check(await js('window.__tutorial().until') === 'slept', `mom's sleep card does not wait for the night: ${JSON.stringify(await js('window.__tutorial()'))}`)
    await sleep(300)
    check(await js('document.getElementById("cp-break").classList.contains("tut-locked") && document.getElementById("cp-sleep").classList.contains("tut-hi")'),
      `FEAT-288: under mom's sleep card "leave" is not locked or sleep not ringed: ${await js('JSON.stringify(["cp-break", "cp-sleep"].map(id => document.getElementById(id).className))')}`)
    await gateShot('6-mom-sleep-card')
    // "leave" is locked here, so Space is no way out — and it may not let the brake go under the card (PC playtest 8: her breakfast never came).
    await tap(' '); await simFor(0.3)
    check(await panel() && await js('window.__vs.parked'), "Space under mom's sleep card let the parking brake go")
    await js('document.getElementById("cp-sleep").click()')
    const want = await js('Math.round(6.5 - window.__day().clockH())')   // 06:30 on day 1 is clockH 6.5 (DEC-357's alarm)
    { const bed = await clock()   // DEC-426 (Q1): Sleep is grayed until the slider reads the alarm; a click on it then sleeps nothing
      await js(`document.getElementById("cp-hours").value = "${want + 1}"; document.getElementById("cp-hours").dispatchEvent(new Event("input"))`)
      await js('document.getElementById("cp-sleep-go").click()'); await sleep(800)
      await gateShot('7-sleep-greyed')
      check(await clock() === bed && await js('document.getElementById("cp-sleep-go").disabled'),
        `the tutorial's night took another wake time than the alarm, or Sleep is not greyed (DEC-426): clockH ${await clock()}, disabled ${await js('document.getElementById("cp-sleep-go").disabled')}`) }
    await js(`document.getElementById("cp-hours").value = "${want}"; document.getElementById("cp-hours").dispatchEvent(new Event("input"))`)
    check(!await js('document.getElementById("cp-sleep-go").disabled'), 'DEC-426: Sleep stays greyed with the slider on 06:30')
    await gateShot('8-sleep-0630')
    await js('document.getElementById("cp-sleep-go").click()')
    check(await until(() => js('window.__day().clockH() >= 6.49'), 6000), `the night did not reach 06:30 (clockH ${await js('window.__day().clockH()')})`)
    check(Math.abs(await js('window.__day().clockH()') - 6.5) < 0.02, `the evening's night did not wake at 06:30 sharp on day 1 (clockH ${await js('window.__day().clockH()')})`)
    check(await js('getComputedStyle(document.getElementById("cp-sleep")).display === "none"'), "the tutorial's night slept, mom's card still offers sleep")
    check(await js('!(document.getElementById("camp-fade").classList.contains("on") && document.getElementById("camp-panel").checkVisibility({ visibilityProperty: true }))'), 'the camp card can be pressed behind the night\'s black')
    check(!await js('document.getElementById("midnight-card").classList.contains("on")'), "the tutorial's night dropped the midnight overlay")
    const e1 = await eve()
    check(e1.tut === 'morning' && !e1.gps, `waking did not end the firing day, or a line leads away from her table (DEC-835): ${JSON.stringify(e1)}`)
    // The morning (DEC-835): breakfast, then the last paycheck from mom's hand. FEAT-184 stage 5: breakfast is the
    // player's to eat now (her card asks for a packed lunch). FEAT-229: the day's stamps are lived hours (energy and hunger
    // pay for them), so the driver may wake hungry; the lunch she asks for feeds him.
    const stage = () => js('document.getElementById("hm-strip").querySelector("b:nth-child(" + ([...document.getElementById("hm-strip").children].findIndex(c => c.getBoundingClientRect().left <= document.querySelector("#hm-view .sc-arrow").getBoundingClientRect().left && c.getBoundingClientRect().right > document.querySelector("#hm-view .sc-arrow").getBoundingClientRect().left) + 1) + ")")?.textContent')   // FEAT-198, FEAT-342: hunger's word is the cell under its arrow
    await readCards()   // up to her breakfast card, which waits for a lunch eaten (DEC-359)
    // (her breakfast card clears itself the moment a lunch is gone: DEC-359). DEC-426 (Q4): she hands over four, you leave with three.
    check(await js('window.__inv.list().filter(e => e.id === "packedLunch").reduce((k, e) => k + e.n, 0)') === 4, `FEAT-288: mom did not hand over four lunches at breakfast: ${await js('JSON.stringify(window.__inv.list().filter(e => e.id === "packedLunch"))')}`)
    check(await js('window.__econ.money') === 10, `DEC-802, DEC-835: "a little extra spending money" did not bring the wallet to $10: $${await js('window.__econ.money')}`)
    // read seconds after the wake: the clock may not run up to the meal's 07:00 under her card, before the meal
    check(Math.abs(await clock() - 6.5) < 1e-6, `DEC-357: breakfast not eaten yet, the clock left the 06:30 alarm (clockH ${await clock()})`)
    // FEAT-288 P3a: mom's card's inventory button opens the bag; of it only a packed lunch is live and ringed
    await js('document.getElementById("cp-item").click()')
    check(await until(() => js('document.getElementById("inv-screen").classList.contains("open")'), 1000), "FEAT-288: the inventory button on mom's card opened nothing at breakfast")
    await sleep(300)
    { const g = await js(`[...document.querySelectorAll("#inv-screen .inv-slot[data-id]")].map(e => e.dataset.id + (e.classList.contains("tut-locked") ? ":locked" : "") + (e.classList.contains("tut-hi") ? ":hi" : ""))`)
      check(g.length && g.every(a => a.startsWith('packedLunch') ? a === 'packedLunch:hi' : a.endsWith(':locked')), `FEAT-288: the bag at breakfast is not the lunches alone: ${JSON.stringify(g)}`) }
    await gateShot('9-breakfast')
    await tap('Escape')
    check(await js('window.__inv.use("packedLunch")'), 'no packed lunch for breakfast')
    check(await js('window.__inv.list().filter(e => e.id === "packedLunch").reduce((k, e) => k + e.n, 0)') === 3, 'FEAT-288: breakfast did not leave three packed lunches')
    check(await until(async () => /Your last paycheck came/.test(await js('document.getElementById("dlg-text").textContent')) && await speaker() === 'Mom', 5000), `breakfast eaten, no paycheck from mom's hand (speaker "${await speaker()}", ${JSON.stringify(await tut())})`)
    check(await until(async () => !/hungry/.test(await stage()), 1000), `breakfast did not feed the driver ("${await stage()}")`)
    check(await until(async () => Math.abs(await clock() - 7) < 1e-6, 3000), `breakfast eaten, the clock did not run up to 07:00 (clockH ${await clock()})`)
    // reading it ends the tutorial: seed 6 loaded back (DEC-158) at its mom's, 07:00 on day 0 (DEC-159, DEC-299).
    const cash0 = await js('window.__econ.money')
    await readCards()
    check(await until(async () => await js(live) && await world() === '6', 60000, 250), `the paycheck did not load seed 6 back (world ${await world()}, ${JSON.stringify(await tut())})`)
    const back = await js(`(() => { const q = window.__poi().list().find(q => q.type === 'momsHouse'), v = window.__vs.position
      return { d: Math.hypot(v.x - q.x, v.z - q.z), h: window.__day().clockH(), money: window.__econ.money, tut: window.__tutorial() } })()`)
    check(back.d < 25 && Math.abs(back.h - 7) < 0.1 && back.tut.phase === 'free' && back.tut.returnSeed === null,
      `seed 6 is not back at its mom's at 07:00 on day 1 in free will: ${JSON.stringify(back)}`)
    check(back.money > cash0, `the last paycheck did not land: $${cash0} → $${back.money}`)
    check(await until(async () => await speaker() === 'Phone', 5000), `no Larry's call ringing after the paycheck (speaker "${await speaker()}")`)
    const larryHeld = !await js('window.__tutorial().live')
    await readCards()
    check(saidAny(/^Uncle Larry: .*find yourself some work/) && said[said.length - 1] === 'Uncle Larry: click', `Larry's call after a played tutorial is not DEC-326's, rung and hung up: ${JSON.stringify(said.slice(-3))}`)
    check(!larryHeld, "DEC-835: Larry's last call holds the truck: it is not read on the move")
    // FEAT-148: midnight drops its overlay over the road, then clears it (every clock path counts). Day 0 → 1 is the run's
    // first midnight, adopted silently; day 1 → 2 is the first the overlay marks.
    const toMidnight = '{ const d = window.__day(); d.advanceMinutes((24 - (d.clockH() % 24 + 24) % 24) * 60 + 1) }'
    await js(toMidnight); await sleep(500); await js(toMidnight)
    const mn = () => js('document.getElementById("midnight-card").classList.contains("on") && document.getElementById("mn-main").textContent')
    check(await until(async () => await mn() === 'Supplies are drying up', 1500), `midnight showed no overlay ("${await mn()}")`)
    check(await until(async () => !await mn(), 6000), 'the midnight overlay never cleared')
    // FEAT-169: that jump was past the run's first meal — the meter says hungry, in words; a chili dog
    // from the inventory feeds the driver.
    // (Skipped while hunger is switched off — DAY_PARAMS.hungerOn, off for the 2026-11-06 playtest.)
    if (DAY_PARAMS.hungerOn) {
      check(await until(async () => /^hungry$/.test(await stage()), 1000), `the hunger line does not say hungry ("${await stage()}")`)
      await js('window.__inv.grant("chiliDog"); window.__inv.use("chiliDog")')
      check(await until(async () => !/hungry/.test(await stage()), 1000), `a chili dog did not feed the driver ("${await stage()}")`)
    }
  }],
  ['skipMenus', async () => {
    // BUG-183 (owner, 2026-11-16: skipped mid-pump, "the fuel dialogue was still open and I was able to continue pumping"):
    // a played tutorial on the tutorial seed, skipped from inside each menu that can be up in it. Nothing may be left
    // open (main.js's menu list, __openMenus, and each menu's own DOM), the pump may not pump on, and the wallet and the
    // tank are a clean skip's. One new run per case. Runs alone: SMOKE_STEPS=boot,skipMenus.
    const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
    const speaker = () => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none" && document.getElementById("dlg-speaker").textContent')
    const readCards = async (beatMs = 800) => {
      for (let i = 0; i < 40; i++) {
        if (!await speaker()) { await sleep(beatMs); if (!await speaker()) return }
        if (await js('window.__tutorial().live')) { check(await until(() => js('!window.__tutorial().live'), 40000), 'a live card never turned'); continue }   // FEAT-403: mom's call turns by itself
        const u = await js('window.__tutorial().until')   // DEC-359: a card that waits for an action is left up (the skip below ends it)
        if (u) return
        await tap('Enter'); await sleep(200)
      }
      throw new Error(`cards never stopped coming: ${await speaker()}: ${await js('document.getElementById("dlg-text")?.textContent')} ${await js('JSON.stringify({ ign: window.__vs.ignition?.state, t: window.__tutorial(), q: window.__mission().state })')}`)
    }
    const tp = async (x, z, h) => {
      await js(`window.__seated = false; window.__teleport(${x}, ${z}, ${h}).then(() => { window.__seated = true })`)
      check(await until(() => js('window.__seated'), 30000, 250), `the teleport to (${x.toFixed(0)}, ${z.toFixed(0)}) never seated`)
      await readCards(); await simFor(1)
    }
    const seatAt = async (pick) => {   // a tow's seat at the POI `pick` (an in-page expression) names
      const s = await js(`(() => { const q = ${pick}; return q ? window.__towSeat(q) : null })()`)
      check(s, `no POI for ${pick}`)
      await tp(s.x, s.z, s.heading); await park(true); await readCards()
    }
    const nearest = type => `window.__poi().list().filter(q => q.type === '${type}').sort((a, b) => { const v = window.__vs.position
      return Math.hypot(a.x - v.x, a.z - v.z) - Math.hypot(b.x - v.x, b.z - v.z) })[0]`
    // FEAT-403 (DEC-776): the day's first stop — out of the lot (the teleport) mom's live call puts the $3 in,
    // then a fresh pull at the station's pump opens it and her $3 goes in; the stop moves on to the store.
    const fillUp = async () => {
      const pz = await js(`(() => { const q = window.__poi().list().find(q => q.id === window.__worstDay().pump.id); return window.__towSeat(q) })()`)
      await tp(pz.x, pz.z, pz.heading)
      check(await until(async () => (await js('window.__tutorial()')).stop === 'pump' && await js('window.__econ.money') >= 3, 60000, 250),
        `fill-up: her call never paid the $3: ${JSON.stringify(await js('window.__tutorial()'))}`)
      await readCards(); await park(true)
      check(await until(() => js('document.getElementById("pump-display").classList.contains("on")'), 3000), 'fill-up: a fresh pull at the station opened no pump')
      await readCards(); await hold('f', 12); await tap(' ')
      check(await until(() => js('window.__worstDay().pump.done'), 3000) && await until(async () => (await js('window.__tutorial()')).stop === 'snack', 3000),
        `fill-up: her $3 in, the day did not move on to the store: ${JSON.stringify(await js('window.__tutorial()'))}`)
    }
    const opened = () => js(`JSON.stringify({ list: window.__openMenus?.() ?? [], pump: document.getElementById("pump-display").classList.contains("on"),
      svc: document.getElementById("svc-screen").checkVisibility(), inv: document.getElementById("inv-screen").classList.contains("open"),
      dmg: document.getElementById("dmg-screen").classList.contains("open"), rc: document.getElementById("recovery-card").checkVisibility(),
      map: window.__map2d().isOpen(), camp: document.getElementById("camp-panel").style.display === "block" })`)
    // Each case opens its menu and returns true when the skip may honestly cost money (a pump that is not the worst day's).
    // Mom's sleep card is not a case: her door offers nothing until the firing day's errands are done (DEC-308), and the
    // skip closed her card before BUG-183 too; the menu list closes it now like the rest.
    const CASES = {
      clean: null,
      pump: async () => {
        // The wallet starts empty: out of the lot (the teleport), mom's live call puts the $3 in
        // (DEC-777) — and the skip must take her money back too (a clean skip's wallet below).
        const ms = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'momsHouse')
          return { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } })()`)
        await tp(ms.x, ms.z, ms.h); await park(true); await readCards()
        check(await until(async () => await js('window.__econ.money') > 0, 40000), `mom's call put no money in the wallet: ${JSON.stringify(await js('window.__tutorial()'))}`)
        await readCards()
        const due = await js('window.__worstDay().pump?.id ?? null')   // the tutorial station's pump, when there is one
        await seatAt(due ? `window.__poi().list().find(q => q.id === ${JSON.stringify(due)})` : nearest('gasStation'))
        check(await until(() => js('document.getElementById("pump-display").classList.contains("on")'), 3000), 'parking at a pump opened no pump')
        await readCards()
        const g0 = await js('window.__vs.fuel.gal'); await hold('f', 1)
        check(await js(`window.__vs.fuel.gal > ${g0} + 0.1`), 'F at the pump pumped nothing')
        if (!due) console.log('  skipMenus: no station due on the worst day — the pump case pays its counter, wallet not compared')
        return !due
      },
      shop: async () => {
        await seatAt(nearest('autoShop'))
        check(await until(() => js('document.getElementById("svc-screen").checkVisibility()'), 3000), 'parking at the auto shop opened no service screen')
        await readCards()
        // something in the cart, so the skip's close takes the discard path (FEAT-212): the wallet below proves no charge
        await js(SHOP_IN)   // FEAT-394: step past the Shop / Jobs chooser when offers are up
        await js('document.querySelector("#svc-screen [data-tab=shop]")?.click()')
        await js(`(() => { const lines = () => [...document.querySelectorAll("#svc-screen button[data-act=node][data-slot]")], buy = () => document.querySelector("#svc-screen button[data-act=buy]:not([disabled])")
          for (let i = 0; i < lines().length && !buy(); i++) lines()[i].click(); buy()?.click() })()`)
        console.log(`  skipMenus shop: cart ${await js('document.querySelector("#svc-screen [data-act=checkout]") ? "filled" : "empty"')}`)
      },
      // FEAT-288 P2: between lessons the tutorial's base lock refuses V, Tab and X (src/tut-gate.js), so those three cases
      // prove the refusal here and, after the skip, that nothing stays locked (below).
      damage: async () => {
        await tap('v')
        check(!await until(() => js('document.getElementById("dmg-screen").classList.contains("open")'), 1000), 'FEAT-288: V opened the damage screen between lessons (base lock)')
      },
      inventory: async () => {
        await tap('Tab')
        check(!await until(() => js('document.getElementById("inv-screen").classList.contains("open")'), 1000), 'FEAT-288: Tab opened the inventory between lessons (base lock)')
      },
      map: async () => {
        await key('m', true); await sleep(100); await key('m', false)
        check(await until(() => js('window.__map2d().isOpen()'), 2000), 'a tap of M opened no map')
      },
      // FEAT-288 P5: parked at mom's door, the pack tossed and quest-marked; after the skip (below) the mark is gone.
      pack: async () => {
        await fillUp(); await js('window.__inv.grant("bagOfPeanuts")')   // her hand-over (and the pack) waits for the fill-up and the peanuts
        const m = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'momsHouse'); return { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } })()`)
        await tp(m.x, m.z, m.h)
        for (let i = 0; i < 30 && !await js('!!window.__tutorial().pack'); i++) {
          if (await speaker()) { await tap('Enter'); await sleep(200) } else { await park(true); await sleep(800) }
        }
        check(await until(() => js('!!window.__questMark()'), 3000), `pack: the tossed pack wears no quest mark: ${JSON.stringify(await js('window.__tutorial()'))}`)
      },
      recovery: async () => {
        // the chip hides in a place's ring: a road point well clear of every POI
        const r = await js(`(() => { const v = window.__vs.position, P = window.__poi().list()
          for (let d = 150; d <= 600; d += 50) for (let a = 0; a < 6.28; a += 0.4) {
            const nr = window.__roadSys().queryNearest(v.x + d * Math.cos(a), v.z + d * Math.sin(a), 100)
            if (nr?.point && !P.some(q => Math.hypot(q.x - nr.point.x, q.z - nr.point.z) < 80)) return { x: nr.point.x, z: nr.point.z, h: Math.atan2(-nr.tangent.x, -nr.tangent.z) } }
          return null })()`)
        check(r, 'no road clear of every POI near the joint')
        await tp(r.x, r.z, r.h); await park(true); await readCards()
        await tap('x'); await readCards()
        check(!await until(() => js('document.getElementById("recovery-card").checkVisibility()'), 1000), 'FEAT-288: X opened the recovery menu between lessons (base lock)')
      },
    }
    let clean = null
    for (const [name, open] of Object.entries(CASES)) {
      await js('document.getElementById("pm-menu").click()')   // out of the last run (or free roam) to the main menu
      await js('document.getElementById("mm-new").click()')
      await js(`document.getElementById("su-seed").value = "${TUTORIAL.seed}"; document.getElementById("su-start").click()`)   // data/tutorial.js
      check(await until(() => js(live), 45000, 250), `${name}: the tutorial run never went live`)
      for (let i = 0; i < 12 && !await js('document.getElementById("tut-card").style.display === "flex"'); i++) { await tap('Enter'); await sleep(250) }
      check(await until(() => js('document.getElementById("tut-card").style.display === "flex"'), 3000), `${name}: the firing did not end on the tutorial card`)
      await js('document.getElementById("tc-play").click()')
      // FEAT-403 (DEC-775): "play" opens on no card — the key's prompt; mom's call is live once the truck is out of the lot
      check(await until(() => js('getComputedStyle(document.getElementById("ignition-hint")).opacity === "1"'), 5000), `${name}: "play" did not show the key's prompt (FEAT-403)`)
      await readCards()
      const pays = open ? await open() : false
      const before = await opened()
      // a played tutorial asks once more (DEC-148): two holds
      for (let i = 0; i < 2 && await js('window.__tutorial().phase !== "free"'); i++) { await key('m', true); await sleep(1300); await key('m', false); await sleep(300) }
      check(await until(() => js('/slept on it/.test(document.getElementById("dialogue-panel").textContent)'), 8000), `${name}: the skip did not reach mom's line: ${JSON.stringify(await js('window.__tutorial()'))}`)
      const got = { money: await js('window.__econ.money'), gal: +(await js('window.__vs.fuel.gal')).toFixed(3) }
      await readCards()
      await sleep(3000)   // past a settled pump's 2.5 s receipt
      const after = await opened(), a = JSON.parse(after)
      console.log(`  skipMenus ${name}: open ${before} → ${after} · $${got.money} · ${got.gal} gal`)
      check(!a.list.length && !Object.entries(a).some(([k, v]) => k !== 'list' && v), `${name}: the skip left a menu open: ${after}`)
      // FEAT-288 P2 / BUG-183: the skip leaves nothing locked or ringed, and the key the base lock refused works again
      check(!await js('window.__questMark()'), `${name}: the skip left the quest mark up (FEAT-288 P5)`)
      check(!await js('document.querySelectorAll(".tut-locked, .tut-hi").length'), `${name}: the skip left the tutorial gate's marks: ${await js('[...document.querySelectorAll(".tut-locked, .tut-hi")].map(e => e.id || e.className).join(", ")')}`)
      if (name === 'damage') {
        if (!await js('window.__vs.parked')) await park(true)
        await tap('v')
        check(await until(() => js('document.getElementById("dmg-screen").classList.contains("open")'), 2000), 'FEAT-288: after the skip, V still opened no damage screen (left locked)')
        await tap('Escape')
      }
      if (await js('window.__vs.parked')) {
        const g0 = await js('window.__vs.fuel.gal'); await hold('f', 1)
        check(await js(`window.__vs.fuel.gal <= ${g0} + 1e-6`), `${name}: F still pumps after the skip`)
      }
      if (!clean) clean = got
      else if (!pays) check(got.money === clean.money && Math.abs(got.gal - clean.gal) < 0.01, `${name}: the skip's wallet and tank differ from a clean skip's: ${JSON.stringify(got)} vs ${JSON.stringify(clean)}`)
    }
    // FEAT-288 P6 / BUG-203: a skip at three moments of the opening — mid-orbit, the stick just let go; on the intro's card;
    // under the key's prompt after "play" (FEAT-403: was mom's ring) — leaves the camera on the truck, nothing locked or ringed, and the GPS on its normal path: a
    // waypoint's line shows, and turned against it "Wrong way" does (no alert left silenced).
    for (const at of ['orbit', 'card', 'call']) {
      await js('document.getElementById("pm-menu").click()')
      await js('document.getElementById("mm-new").click()')
      await js(`document.getElementById("su-seed").value = "${TUTORIAL.seed}"; document.getElementById("su-start").click()`)
      check(await until(() => js(live), 45000, 250), `skip at the ${at}: the tutorial run never went live`)
      check(await until(async () => await speaker() === 'The manager', 5000), `skip at the ${at}: the run did not open on the firing`)
      if (at === 'orbit') { await padOn(); await js('__fp.axes[2] = 1'); await sleep(400); await js('__fp.axes[2] = 0'); await padOff() }
      else {
        for (let i = 0; i < 12 && !await js('document.getElementById("tut-card").style.display === "flex"'); i++) { await tap('Enter'); await sleep(250) }
        if (at === 'call') {
          await js('document.getElementById("tc-play").click()')
          check(await until(() => js('getComputedStyle(document.getElementById("ignition-hint")).opacity === "1"'), 5000), `skip at the ${at}: "play" did not show the key's prompt (FEAT-403)`)
        }
      }
      for (let i = 0; i < 2 && await js('window.__tutorial().phase !== "free"'); i++) { await key('m', true); await sleep(1300); await key('m', false); await sleep(300) }
      check(await until(skipDone, 8000), `skip at the ${at}: holding M did not skip: ${await skipPeek()}`)
      await readCards(); await sleep(1000)
      const v = await car(), c = await js('(p => ({ x: p.x, z: p.z }))(window.__cam().position)')
      check(Math.hypot(c.x - v.x, c.z - v.z) < 9, `skip at the ${at}: the camera is ${Math.hypot(c.x - v.x, c.z - v.z).toFixed(1)} m off the truck (left on the orbit)`)
      check(!await js('document.querySelectorAll(".tut-locked, .tut-hi").length'), `skip at the ${at}: the tutorial gate's marks stayed`)
      // Not mom's: the skip parks there (DEC-874), and a pin within 28 m is one already arrived at.
      const pin = await js(`(() => { const v = window.__vs.position, d = q => Math.hypot(q.x - v.x, q.z - v.z)
        const q = window.__map2d()._getPois().filter(q => !q.hidden && d(q) > 500).sort((a, b) => d(a) - d(b))[0]; return { x: q.x, z: q.z } })()`)
      check(await js(`window.__map2d()._onWaypoint({ x: ${pin.x}, z: ${pin.z} })`) && await until(() => js('!!window.__gps()'), 3000), `skip at the ${at}: a waypoint drew no line`)
      check(await wrongWayEitherWay(), `skip at the ${at}: no "Wrong way" turned against a waypoint's line (left silenced)`)
      await js('window.__map2d()._onWaypoint(null)')
    }
  }],
  ['newRun', async () => {
    // BUG-184 (owner, 2026-11-16: gave up with a destroyed wheel, a new game with the tutorial played — sparks and the
    // rim's grind on a healthy tire, and the map flashed the last world): a run wrecks the rear-right wheel down to its
    // rim and opens its map, gives up, and each next start — the tutorial played, skipped, free roam — must hand over a
    // whole truck (the damage model AND the rim signal the sparks and the grind read) and a map whose first frame is its
    // own world. Runs alone: SMOKE_STEPS=boot,newRun.
    const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
    const truck = () => js(`JSON.stringify({ wheel: +window.__damage.get('wheelRR').toFixed(2), tire: +window.__damage.get('tireRR').toFixed(2),
      flat: window.__damage.flat[3], collapsed: window.__damage.collapsed(3), rim: !!window.__vs.rimOnRoad?.[3],
      alert: document.getElementById('dmg-icon')?.classList.contains('on') ?? null,
      boltons: ['roofRack', 'bullBar', 'lightBar'].filter(k => !window.__parts.fitted(k).endsWith('None')).length, slots: window.__inv.slotCap() })`)
    const whole = s => { const t = JSON.parse(s); return !t.flat && !t.collapsed && !t.rim && !t.alert && t.wheel > 0 && t.tire > 0 && t.boltons === 0 && t.slots === 8 }
    // The map's first frame on open: show() then one render(). A sheet rebuilt in slices (a budget, not Infinity) blits
    // the bitmap it already holds until it is done, which after a world change is the last world's. The window's size is
    // held (_sizeStale), as a player's is: a resize wipes the bitmap, and headless the map's width moves between opens.
    const mapFirst = (held = true) => js(`(() => { const m = window.__map2d(), step = m._stepBackground; let budget = Infinity
      m._stepBackground = b => { budget = b; return step.call(m, b) }
      if (${held}) m._sizeStale = () => false
      try { m.show(); m.render() } finally { m._stepBackground = step; delete m._sizeStale; m.hide() }
      return budget === Infinity || m.__fresh === true })()`)
    // PERF-52: the loading screen's preload() may already have built the new world's sheet whole, so the first open
    // then blits it in slices. "Its own" = a whole build has run since the last _buildRoad (the world change).
    await js(`(() => { const m = window.__map2d(), build = m._buildRoad, step = m._stepBackground
      m._buildRoad = function () { m.__fresh = false; return build.apply(m, arguments) }
      m._stepBackground = function (b) { const r = step.apply(m, arguments); if (b === Infinity) m.__fresh = true; return r } })()`)
    const toMenu = async () => {
      for (let i = 0; i < 4 && await js('document.getElementById("pause-menu").style.display !== "flex"'); i++) { await tap('Escape'); await sleep(300) }
      await js('document.getElementById("pm-towel").click(); document.getElementById("tc-end").click()')
      check(await until(() => js('document.getElementById("run-end").style.display === "block"'), 5000), 'the give-up ended nothing')
      await js('document.getElementById("re-menu").click()')
      check(await until(() => js('document.getElementById("main-menu").style.display === "flex"'), 3000), 'no main menu after the give-up')
    }
    const wreck = async () => {
      await js('window.__settings.playedBefore = true')   // one hold skips (the confirmation is the story step's)
      await js('document.getElementById("pm-menu").click()')
      await js('document.getElementById("mm-new").click()')
      await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
      check(await until(() => js(live), 45000, 250), 'the wrecked run never went live')
      await skipAndReadLarry()
      await js("['roofRack', 'bullBar', 'lightBar'].forEach(id => window.__parts.fit(id))")   // FEAT-204: bolt-ons die with the run
      await js(`window.__damage.set('tireRR', 0); window.__damage.set('wheelRR', 0); window.__damage.flat[3] = true
        document.getElementById('dmg-icon').classList.add('on')`)   // the damage alert, unread
      await simFor(0.5)
      check(await js('!!window.__vs.rimOnRoad?.[3]'), `the wreck is not on its rim: ${await truck()}`)
      await mapFirst(false)   // the map's sheet now holds this world
      await toMenu()
    }
    const newGame = async (seed) => {
      await js('document.getElementById("mm-new").click()')
      await js(`document.getElementById("su-seed").value = "${seed}"; document.getElementById("su-start").click()`)
    }
    const starts = {
      played: async () => {
        await newGame(7)
        check(await until(() => js(live), 45000, 250), 'played: the run never went live')
        for (let i = 0; i < 12 && !await js('document.getElementById("tut-card").style.display === "flex"'); i++) { await tap('Enter'); await sleep(250) }
        await js('document.getElementById("tc-play").click()')   // the tutorial seed loads (DEC-157)
        check(await until(async () => await js(live) && await js('getComputedStyle(document.getElementById("ignition-hint")).opacity === "1"'), 45000, 250), 'played: no key\'s prompt on the tutorial seed (FEAT-403, DEC-775)')
        for (let i = 0; i < 40 && await js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"'); i++) { await tap('Enter'); await sleep(250) }
      },
      skipped: async () => { await newGame(7); check(await until(() => js(live), 45000, 250), 'skipped: the run never went live'); await skipAndReadLarry() },
      freeRoam: async () => {
        await js('document.getElementById("mm-new").click()')
        for (let i = 0; i < 4 && !/free roam/.test(await js('document.querySelector("[data-key=gameMode] .sel-val").textContent')); i++) await js('document.querySelector("[data-key=gameMode] .sel-next").click()')
        await js('document.getElementById("su-seed").value = "7"; document.getElementById("su-start").click()')
        check(await until(() => js('getComputedStyle(document.getElementById("main-menu")).display === "none" && !document.body.classList.contains("stage-on")'), 45000, 250), 'free roam never went live')
      },
    }
    for (const [name, start] of Object.entries(starts)) {
      await wreck()
      await start()
      await simFor(0.5)   // a step of the new run's own: a held step (the tutorial) publishes too
      const t = await truck(), map = await mapFirst()
      console.log(`  newRun ${name}: truck ${t} · map's first frame its own: ${map}`)
      check(whole(t), `${name}: the last run's wreck came along: ${t}`)
      check(map, `${name}: the map's first frame is the last world's sheet`)
    }
  }],
  ['pad', async () => {
    // FEAT-125 pad audit (2026-11-06): a run end to end on the pad alone — every screen the other steps drive with
    // clicks and keys, here by buttons only (Spare's BUG-109 steps already drive the damage screen, the shop's tabs,
    // the paper route, the give-up card and the menu truck). gamepad.js replays buttons as the keys the screens take.
    await padOn()
    const hold = async (i, ms) => { await js(`__fp.b[${i}] = 1`); await sleep(ms); await frames(2, 30); await js(`__fp.b[${i}] = 0`); await frames(3, 80) }
    // Walk one way; back on an item it has already been on, step right instead. In a narrow window mom's card wraps to "leave, sleep,
    // inventory" over "open map", and down alone goes leave, open map, leave: sleep is a press to the right of leave (DEC-856).
    const padTo = async (id, dir = 13, n = 12) => {
      const seen = new Set()
      for (let i = 0; i < n; i++) { const at = await navFocus(); if (at === id) break; await btn(seen.has(at) ? 15 : dir); if (at) seen.add(at) }
      check(await navFocus() === id, `the D-pad never reached #${id} (on "${await navFocus()}")`)
    }
    const dlg = () => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"')
    const readCards = async () => { for (let i = 0; i < 40; i++) { if (!await dlg()) { await sleep(800); if (!await dlg()) return } await btn(0); await sleep(150) } throw new Error('the cards never stopped coming (A)') }
    // Park as a pad player does: LT to a crawl, RB held to rest, a tap to latch.
    const padPark = async () => {
      if (await js('window.__vs.parked')) { await btn(5); await frames(4, 200) }
      if (await js('window.__vs.velocity.length() > 1.2')) { await js('__fp.b[6] = 1'); await until(() => js('window.__vs.velocity.length() < 1.2'), 15000); await js('__fp.b[6] = 0') }
      await js('__fp.b[5] = 1'); await until(() => js('window.__vs.velocity.length() < 0.4'), 15000); await frames(2, 60); await js('__fp.b[5] = 0'); await frames(3, 100)
      if (!await js('window.__vs.parked')) await btn(5)
      check(await js('window.__vs.parked'), 'the pad could not park the truck (LT, RB held, RB tap)')
    }
    // Not seat(): lessons that land on arrival hold the sim, so its settle would wait on nothing — read them, then settle.
    const seatRead = async (x, z, h) => {
      await js(`window.__seated = false; window.__teleport(${x}, ${z}, ${h}).then(() => { window.__seated = true })`)
      check(await until(() => js('window.__seated'), 30000, 250), `teleport to (${x.toFixed(0)}, ${z.toFixed(0)}) never seated`)
      await readCards(); await simFor(1)
    }
    const seatPoi = async (test) => { const p = await js(`(() => { const q = window.__map2d()._getPois().find(${test}); return { h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) } })()`); await seatRead(p.x, p.z, p.h) }

    // The run the opening step left: Start → pause → give up → its confirm → the summary → the main menu.
    await js('window.__settings.playedBefore = true')   // FEAT-184: one View hold skips (the confirmation is the story step's)
    const inRun = await js('getComputedStyle(document.getElementById("run-hud")).display !== "none"')
    if (!inRun) await js('document.getElementById("pm-story").click()')   // SMOKE_STEPS=boot,pad: free roam, no run to end — the setup page
    else {
    await btn(9)
    check(await until(() => js('document.getElementById("pause-menu").style.display === "flex"'), 2000), 'Start did not pause')
    await padTo('pm-towel'); await btn(0)
    check(await until(() => js('document.getElementById("towel-card").style.display === "flex"'), 2000), 'A on "give up" opened no confirm')
    // BUG-119: the confirm DRAWS its highlight (it had no .nav-focus style: the D-pad moved an invisible one)…
    check(await js(`(() => { const [a, b] = document.querySelectorAll('#towel-card button'), bg = el => getComputedStyle(el).backgroundColor
      return a.classList.contains('nav-focus') !== b.classList.contains('nav-focus') && bg(a) !== bg(b) })()`), 'the give-up confirm draws no highlight (BUG-119)')
    // …and B is its back: the pause menu alone (it opened the menu OVER the card, and the pad kept driving the card).
    await btn(1)
    check(await until(() => js('document.getElementById("towel-card").style.display !== "flex" && document.getElementById("pause-menu").style.display === "flex"'), 2000),
      'B on the give-up confirm did not step back to the pause menu alone (BUG-119)')
    await padTo('pm-towel'); await btn(0)
    check(await until(() => js('document.getElementById("towel-card").style.display === "flex"'), 2000), 'A on "give up" opened no confirm the second time')
    await padTo('tc-end'); await btn(0)
    check(await until(() => js('document.getElementById("run-end").style.display === "block"'), 3000), 'the give-up confirm ended nothing')
    await padTo('re-menu'); await btn(0)
    check(await until(() => js('document.getElementById("main-menu").style.display === "flex"'), 3000), 'A on the summary did not reach the main menu')
    }
    // A new story run from the menu, the seed left blank (a pad cannot type one: blank is Random).
    if (inRun) { await padTo('mm-new'); await btn(0) }
    // SMOKE_PAD_SEED=<seed>: repeat a failed pad step's world (its world code's number) — a development aid.
    if (process.env.SMOKE_PAD_SEED) await js(`document.getElementById("su-seed").value = ${JSON.stringify(process.env.SMOKE_PAD_SEED)}`)
    await padTo('su-start', 12, 40); await btn(0)   // UP: start heads the page; DEC-475's rows put it past 12 downs
    const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
    check(await until(() => js(live), 45000, 250), 'the pad\'s new run never went live')
    if (process.env.SMOKE_PAD_SEED) console.log(`  pad: world ${await js('window.__worldCode?.()')}`)
    // The firing: A fills a card, A turns it; View held skips the opening (FEAT-170, pad.skipHold).
    check(await until(dlg, 3000), 'the pad\'s run did not open on the firing')
    const txt = () => js('document.getElementById("dlg-text").textContent.slice(0, 40)')
    const t0 = await txt(); await btn(0); await btn(0); await sleep(200)
    check(!await dlg() || await txt() !== t0, 'A did not turn the firing\'s card')
    // FEAT-184 (DEC-147): the firing ends on the card; the D-pad to "play", A — a random seed, so the tutorial seed loads
    // (DEC-157).
    for (let i = 0; i < 12 && await js('document.getElementById("tut-card").style.display !== "flex"'); i++) { await btn(0); await sleep(150) }
    check(await js('document.getElementById("tut-card").style.display === "flex"'), 'the pad never reached the tutorial card')
    check(await navFocus() === 'tc-skip', `FEAT-289: the tutorial card does not open on skip (on "${await navFocus()}")`)
    await padTo('tc-play'); await btn(0)   // deliberately the tutorial: the D-pad steps down from skip
    check(await until(async () => await js(live) && await js('window.__worldCode().split("/")[0]') === TUTORIAL.seed, 60000, 250),
      `A on "play" did not load the tutorial seed: ${JSON.stringify(await js('window.__tutorial()'))}`)
    // FEAT-403 (DEC-775): no card after "play": the key's System prompt first, and on the pad it reads the pad's button.
    const capOf = (id) => js(`(el => JSON.stringify([...el.querySelectorAll('.k > span')].filter(s => getComputedStyle(s).display !== 'none').map(s => s.textContent)))(document.getElementById('${id}'))`)
    const toastUp = (id) => js(`getComputedStyle(document.getElementById('${id}')).opacity === '1'`)
    check(await until(() => toastUp('ignition-hint'), 3000) && await capOf('ignition-hint') === '["Y"]', `the key's prompt does not read the pad's Y: ${await capOf('ignition-hint')}`)
    for (let i = 0; i < 4 && await js('window.__vs.ignition?.state !== "running"'); i++) await hold(3, 2000)   // Y, the ignition
    // FEAT-174: the pedals' prompt names one input's keys, for the device driving, and swaps live: one keyboard press (Shift
    // alone: hands the keyboard control) re-reads it.
    check(await until(() => toastUp('drive-hint'), 3000), 'no pedals prompt once the pad turned the key')
    const onPad = await capOf('drive-hint')
    await key('Shift', true); await frames(3, 80); await key('Shift', false); await frames(3, 80)
    const onKb = await capOf('drive-hint')
    check(onPad === '["RT","LT","left stick","RB"]' && onKb === '["W","S","A","D","Space"]', `the pedals prompt does not name one input's keys, live: pad ${onPad}, keyboard ${onKb}`)
    // A chosen tutorial asks once more (DEC-148): View held twice. The skip on the tutorial seed loads the run's own world back.
    await hold(8, 1400); await sleep(300); await hold(8, 1400)
    check(await until(async () => await skipDone() && await js(live), 60000, 250), `holding View did not skip the opening: ${await skipPeek()}`)
    // The glyphs: the pad drove last, so every keycap reads its button.
    check(await js('document.body.classList.contains("pad-on")'), 'body.pad-on is off while the pad drives')
    // The B menu's "abandon job": its LAST row (FEAT-342, DEC-557), never the pre-selection (no B tap can arm it); ↓ walks to
    // it and stops there (no wrap), the release arms it, and armed it IS the pre-selection: one B press confirms (BUG-120).
    // Driven at the giver below, on a job taken there.
    const pick = async () => {
      await js('__fp.b[1] = 1'); await frames(4, 200)
      const first = await js('document.querySelector(".menu-sel")?.id')
      for (let i = 0; i < 8 && await js('document.querySelector(".menu-sel")?.id') !== 'job-cancel'; i++) await btn(13)
      await btn(13)   // one more: the list stops at its end
      const r = { first, sel: await js('document.querySelector(".menu-sel")?.id') }
      await js('__fp.b[1] = 0'); await frames(4, 200)
      return r
    }
    // FEAT-184: the skip lands at the run's own mom's (DEC-874) — her two cards, then the calls, and A reads them off.
    check(await until(dlg, 5000), 'no card from mom after the View skip')
    await readCards()
    // The inventory through the B menu (its first entry), parked on an open road — at a POI, mom's door included, its
    // card or pump owns the brake and the park zone's icons are off the menu by design. The quick-slot numbers are
    // keyboard-only, so they hide.
    const open = await js(`(() => { const pois = window.__map2d()._getPois()   // the map's list: mom's house included
      for (const e of window.__roadSys()._network.values()) for (const q of e.points)
        if (Math.hypot(q.x, q.z) < 1200 && pois.every(o => Math.hypot(o.x - q.x, o.z - q.z) > 150)) return { x: q.x, z: q.z }
      return null })()`)
    check(open, 'no open road 150 m from every POI')
    await seatRead(open.x, open.z, 0); await padPark()
    const modes = (await client.cmd('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(async () => {
      const m = await import(performance.getEntriesByType("resource").map(r => r.name).find(n => /\\/src\\/gamepad\\.js(\\?|$)/.test(n)))
      const p = m.pad; return JSON.stringify({ menu: p.menuActive(), card: p.cardActive(), map: p.mapActive(), pump: p.pumpActive(), skip: p.skipHold(), hud: !!p.hudMenu, active: p.active, gp: navigator.getGamepads()[0]?.id,
        before: ["inv-screen","dmg-screen","svc-screen"].filter(i => document.getElementById(i)?.classList.contains("open")).concat(["camp-panel","mission-panel","paper-panel","scenario-panel","recovery-card"].filter(i => document.getElementById(i)?.style.display === "block")).map(i => i + ": " + document.getElementById(i).innerText.replace(/\\s+/g, " ").slice(0, 100)) }) })()` })).result.result.value
    await js('__fp.b[1] = 1'); await frames(4, 200)
    const menu = modes + await js('JSON.stringify({ on: document.body.classList.contains("hud-menu-on"), sel: document.querySelector(".menu-sel")?.id, zone: document.getElementById("park-zone").className, parked: window.__vs.parked, icons: [...document.querySelectorAll("#hud-icons .hud-icon")].map(e => e.id + (e.offsetParent ? "" : "·hidden")), dlg: getComputedStyle(document.getElementById("dialogue-panel")).display, cards: ["inv-screen","dmg-screen","svc-screen"].filter(i => document.getElementById(i)?.classList.contains("open")).concat(["camp-panel","mission-panel","paper-panel","scenario-panel","recovery-card"].filter(i => document.getElementById(i)?.style.display === "block")).map(i => i + ": " + document.getElementById(i).innerText.replace(/\\s+/g, " ").slice(0, 80)) })')
    // DEC-579: the pre-selection is "Close menu", in the middle of the list, and Inventory is one D-pad UP from it: B held, up once, B let go.
    for (let i = 0; i < 6 && await js('document.querySelector(".menu-sel")?.id') !== 'inv-icon'; i++) { await js('__fp.b[12] = 1'); await frames(3, 80); await js('__fp.b[12] = 0'); await frames(2, 60) }
    await js('__fp.b[1] = 0'); await frames(4, 250)
    check(await until(() => js('document.getElementById("inv-screen").classList.contains("open")'), 2000), `B held, D-pad to the inventory row, B let go did not open the inventory: ${menu}`)
    check(await js('[...document.querySelectorAll("#inv-screen .inv-slot .keycap")].every(k => getComputedStyle(k).display === "none")'), 'the inventory shows quick-slot keys while the pad drives')
    await btn(1); check(await until(() => js('!document.getElementById("inv-screen").classList.contains("open")'), 2000), 'B did not close the inventory')
    // The map (View tap), FEAT-428: the D-pad steps to a giver (the map centers on it and its card shows), LB / RB page
    // its offers, X does nothing, the first B lets go of the place with the map still open, the second closes it.
    await btn(8)
    check(await until(() => js('window.__map2d().isOpen()'), 2000), 'a View tap did not open the map')
    // Not a shop (SHOP_TYPES: its brake opens the shop screen; the jobs are a button in it, FEAT-104) nor Larry's (the paper route):
    // the flake that hit A, Spare and B was a random world whose busiest giver was a shop. Nor a giver with pump zones:
    // parked there the brake opens the pump (world 1505891932, prompt "to use the pump"). Nor a haul giver (BUG-157):
    // its offers open with the BED over its drop zone (FEAT-88, main.js _inPoiSpot), which PAD_SEAT does not seat
    // (world 3397198020: the firewood yard, seated 5.5 m off its marker, answered nothing).
    const giver = await js(`(() => { const m = window.__map2d(), b = m._getBoard()
      return m._getPois().filter(q => !q.hidden && b.status(q.id)?.source && !${JSON.stringify(['larrysHouse', ...SHOP_TYPES])}.includes(q.type) && !q.pumpZones?.length && !q.drop).map(q => ({ id: q.id, x: q.x, z: q.z, n: b.view(q.id, 0)?.count ?? 0 })).sort((a, b) => b.n - a.n)[0] })()`)
    // The paging needs two offers; the rest of the step needs one. A random world can have no plain giver with two at
    // this point (2927182058/K, 11-08: the busiest had one, on main before and after that day's merges) — page there
    // only when it can, and say so when it can't.
    check(giver?.n > 0, `no giver with an offer: ${JSON.stringify(giver)}`)
    check(await stepTo(`q => q.id === ${JSON.stringify(giver.id)}`), `the D-pad never reached the giver (${await js('window.__map2d()._stepId')})`)
    const hov = () => js('window.__map2d()._hoverPoi === ' + JSON.stringify(giver.id) + ' && window.__map2d()._hoverIdx')
    check(await until(async () => await hov() === 0, 1000), `the step did not show the giver's card (${await js('window.__map2d()._hoverPoi')})`)
    // FEAT-239 (DEC-337): the shoulders flip the cards as at a POI.
    if (giver.n > 1) { await btn(5); check(await hov() === 1, 'RB did not page the giver\'s offers'); await btn(4); check(await hov() === 0, 'LB did not page back') }
    else console.log(`  pad: no plain giver with two offers in ${await js('window.__worldCode?.()')}; LB / RB paging unchecked this run`)
    await btn(2); check(await hov() === 0, 'X did something on the map')
    await btn(1); check(await js('window.__map2d().isOpen() && window.__map2d()._stepId === null'), 'the first B did not let go of the place with the map still open')
    await btn(1); check(await until(() => js('!window.__map2d().isOpen()'), 2000), 'the second B did not close the map')
    // At the giver, a LONG RB press: the offer card opens under it, and the brake must stay latched (FEAT-125: the
    // card layout re-sent RB's Space, so the park latched and let go).
    await seatPoi(`q => q.id === ${JSON.stringify(giver.id)}`)
    // The seat lands parked and its reseat lets the next poll answer that brake, so the offer may be up already (under
    // load it raced the presses below): decline it, let go of the brake, and give the 10 Hz poll time to see that.
    const offerUp = () => js('document.getElementById("mission-panel").style.display === "block"')
    if (await until(offerUp, 1500)) { await padTo('mp-decline'); await btn(0); await until(async () => !await offerUp(), 2000) }
    if (await js('window.__vs.parked')) await btn(5)
    check(await until(() => js('!window.__vs.parked'), 2000), 'RB did not let go of the brake at the giver')
    await frames(6, 300)
    // A miss under heavy load (main, load 10–14, world 1994461851/K; 6/6 pass there at CPU throttle 1–12): log every Space
    // down/up during the press, so the next one shows whether a second Space edge (the latch toggles on each) came.
    await js(`window.__spaceLog = []; window.__spaceSpy ??= (e => { if (e.key === ' ') __spaceLog.push(e.type.slice(3) + '@' + (performance.now() | 0)) })
      addEventListener('keydown', __spaceSpy, true); addEventListener('keyup', __spaceSpy, true)`)
    await hold(5, 450)
    if (!await js('window.__vs.parked')) check(false, 'a long RB at the giver latched the brake and let it go again (the card opened under the press): '
      + await js(`JSON.stringify({ space: __spaceLog, hb: __vs.handbrake, v: +__vs.velocity.length().toFixed(2), mission: window.__mission().state,
        offerUp: document.getElementById('mission-panel').style.display === 'block', map: window.__map2d().isOpen(),
        open: [...document.querySelectorAll('.open, [style*="display: block"]')].map(e => e.id).filter(Boolean).slice(0, 8) })`))
    // The flake (A, Spare and B under load): say what the park trigger saw, so the next miss names its cause.
    if (!await until(offerUp, 6000)) check(false, 'parking at the giver opened no offer card: ' + await js(`JSON.stringify((() => {
      const v = __vs, q = window.__map2d()._getPois().find(p => p.id === ${JSON.stringify(giver.id)}), m = window.__mission()
      return { parked: v.parked, hb: v.handbrake, v: +v.velocity.length().toFixed(2), m: m.state, onJob: m.isOnJob(),
        offers: window.__map2d()._getBoard().view(q.id, 0)?.count ?? 0, d: +Math.hypot(q.x - v.position.x, q.z - v.position.z).toFixed(1),
        prompt: document.getElementById('poi-prompt')?.innerText.slice(0, 60), promptShown: document.getElementById('poi-prompt')?.style.display === 'block', hudMenu: document.body.classList.contains('hud-menu-on'),
        open: [...document.querySelectorAll('.open, [style*="display: block"], [style*="display: flex"]')].map(e => e.id).filter(Boolean).slice(0, 8) }
    })())`))
    // Take it (A on accept), then put it down through the B menu: the abandon entry, armed, confirmed, and its result card.
    await padTo('mp-accept'); await btn(0)
    check(await until(() => js('window.__mission().isOnJob() && document.getElementById("job-cancel").style.display !== "none"'), 3000), 'A on accept took no job with an abandon button')
    // FEAT-342 (DEC-557): no B + ↑ shortcut is printed any more (the keyboard's J is a keyboard-only cap); armed, the keycap reads plain B (the confirm).
    const padCap = () => js('[...document.querySelectorAll("#job-cancel .kc-pad")].map(e => e.textContent).join("")')
    check(await padCap() === '' && !await js('!!document.querySelector("#hud-b-hint .bh-abandon, #hud-menu-label")'), `a B + ↑ abandon is still printed (keycap "${await padCap()}")`)
    const a1 = await pick()
    check(a1.first === 'close-icon' && a1.sel === 'job-cancel', `the B menu's list: Close menu is the start (DEC-570, DEC-579), abandon last and the end holds: ${JSON.stringify(a1)}`)
    // DEC-579 + DEC-588: the list's drawn order, top to bottom, and EVERY row is always there (Camp and Tow grayed, not hidden), so with a job in
    // hand Down from Close is always Camp, Tow, abandon and Up is Inventory, Truck, Job details, wherever the truck stands.
    { const ord = await js(`[...document.querySelectorAll('#hud-icons .hud-icon, #hud-icons #job-cancel')].filter(e => e.offsetParent !== null || e.id === 'job-cancel')
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(e => e.id).join(' ')`)
      check(ord === 'lights-icon jobdet-icon dmg-icon inv-icon close-icon camp-icon recovery-icon job-cancel', `the side menu's order is not DEC-579/588/806's: ${ord}`) }
    // DEC-792 (narrows DEC-574): armed, the row prints only its A confirm keycap, no back glyph; B and Esc still never confirm.
    check(/abandon/.test(await js('document.getElementById("job-cancel").textContent')) && await js(`document.getElementById("job-cancel").classList.contains("armed")`), `picking "abandon job" did not arm it: "${await js('document.getElementById("job-cancel").textContent')}" class "${await js('document.getElementById("job-cancel").className')}"`)
    check(/A/.test(await padCap()) && !/B/.test(await padCap()), `armed, the abandon does not print only its A confirm glyph, DEC-792 (keycaps "${await padCap()}")`)
    await btn(0)
    check(await until(() => js('window.__mission().state === "done"'), 3000), 'A on the armed abandon did not abandon the job')
    await btn(13); await btn(0)
    check(await until(() => js('!window.__mission().isActive()'), 2000), 'A on the abandoned job\'s result card left it up')
    // The pump: LT held pumps (DEC-467), RB lets go of the brake and pays.
    const pz = (await client.cmd('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(async () => {
      const m = await import(performance.getEntriesByType("resource").map(r => r.name).find(n => n.includes("/src/poi.js")))
      return m.towSeat(window.__poi().list().find(q => q.pumpZones?.length)) })()` })).result.result.value
    await js('window.__vs.fuel.gal = 4')
    await seatRead(pz.x, pz.z, pz.heading); await padPark()
    check(await until(() => js('document.getElementById("pump-display").classList.contains("on")'), 3000), 'parking at the pump on the pad opened no pump')
    const g0 = await js('window.__vs.fuel.gal'), m0 = await js('window.__econ.money')
    await hold(6, 2500)
    const g1 = await js('window.__vs.fuel.gal')
    check(g1 - g0 > 1, `LT held 2.5 s pumped ${(g1 - g0).toFixed(2)} gal`)
    // BUG-237: the map shuts every menu through its own close, and the pump's close is the checkout; so M (and the pad's
    // View, a tap) does not open the map over an open pump: the pump stays up and the wallet is untouched.
    await key('m', true); await sleep(100); await key('m', false); await sleep(300)
    await btn(8); await sleep(300)
    check(!await js('window.__map2d().isOpen()') && await js('document.getElementById("pump-display").classList.contains("on")') && await js('window.__openMenus().includes("pump")') && await js('window.__econ.money') === m0,
      `BUG-237: M / View at an open pump: ${JSON.stringify(await js('({ map: window.__map2d().isOpen(), menus: window.__openMenus(), money: window.__econ.money })'))} (money was ${m0})`)
    await btn(5)
    check(await until(() => js(`window.__econ.money < ${m0} - 0.01`), 2000), 'RB at the pump did not pay')
    // Mom's doorstep: its camp card on the D-pad, the sleep timer's slider on ←/→, B back out of both.
    await seatPoi("q => q.type === 'momsHouse'"); await padPark(); await readCards()
    check(await until(() => js('document.getElementById("camp-panel").style.display === "block"'), 3000), 'parking at mom\'s on the pad opened no card')
    await padTo('cp-sleep'); await btn(0); await padTo('cp-hours')
    const h0 = await js('+document.getElementById("cp-hours").value'); await btn(15)
    // > h0, not h0 + 1: a slow page holds btn()'s 3 frames past the D-pad's 400 ms auto-repeat, which steps it again.
    check(await until(() => js(`+document.getElementById("cp-hours").value > ${h0}`), 2000), 'D-pad → did not step the sleep slider')
    await btn(1); await btn(1)
    check(await until(() => js('document.getElementById("camp-panel").style.display !== "block"'), 2000), 'B twice did not back out of the camp card')
    // FEAT-294 (DEC-431): Ventura Highway at the story's parked screens. A is the handbrake (park: A held to rest, A tap),
    // B is back on every screen, and after it the gas lets the parking brake go and rolls the truck away. At the pump LT
    // pumps (DEC-467) and the gas pays. The giver's offer, the shop and mom's card; the free-roam screens are test/pad-e2e.mjs's.
    await js(`(async () => { const m = await import(performance.getEntriesByType("resource").map(r => r.name).find(n => /\\/src\\/gamepad\\.js(\\?|$)/.test(n))); m.PAD_PARAMS.padLayout = 'Ventura Highway' })()`)
    const vhPark = async () => {
      if (await js('window.__vs.parked')) { await btn(0); await frames(4, 200) }
      if (await js('window.__vs.velocity.length() > 1.2')) { await js('__fp.b[6] = 1'); await until(() => js('window.__vs.velocity.length() < 1.2'), 15000); await js('__fp.b[6] = 0') }
      await js('__fp.b[0] = 1'); await until(() => js('window.__vs.velocity.length() < 0.4'), 15000); await frames(2, 60); await js('__fp.b[0] = 0'); await frames(3, 100)
      if (!await js('window.__vs.parked')) await btn(0)
      check(await js('window.__vs.parked'), 'Ventura Highway: the pad could not park the truck (LT, A held, A tap)')
    }
    // The gas lets the latch and the lock go (the handbrake off). Rolling is not asked: a giver's seat can face its
    // building (world 4044776284/K: let go, 0 m/s against the wall); mom's door and pad-e2e show the truck moving.
    // The seat lands latched and its reseat may answer the brake itself (the shop or the pump already open: there A is
    // the screen's, and A, A walked into the shop's jobs and took one, worlds 2899767923/K, 1014917537/K). Otherwise let go
    // and set it again at once (A, A) rather than roll out of the park box to a full stop.
    const vhRepark = async () => { if (!await js('window.__vs.parked')) return vhPark(); await btn(0); await btn(0)
      check(await until(() => js('window.__vs.parked'), 1000), 'Ventura Highway: A, A did not re-set the parking brake') }
    const rollOff = async (what) => {
      // BUG-249: only gas that can drive lets the brake go, and a story seat (the teleport) hands over a dead truck
      // (FEAT-33). A player who drove here has it running; the test starts it first: Y held until it catches.
      if (await js('window.__vs.ignition?.state !== "running"')) {
        await hold(3, 2000)
        check(await until(() => js('window.__vs.ignition?.state === "running"'), 4000), `Ventura Highway, ${what}: Y did not start the engine (${await js('window.__vs.ignition?.state')})`)
      }
      await js('__fp.b[7] = 0.6')
      const ok = await until(() => js('!window.__vs.parked && !window.__vs.handbrake'), 4000)
      const v = await js('window.__vs.velocity.length().toFixed(2)')
      await js('__fp.b[7] = 0'); await frames(3, 100)
      check(ok, `Ventura Highway, ${what}: the gas did not let the brake go (parked ${await js('window.__vs.parked')}, handbrake ${await js('window.__vs.handbrake')}, ignition ${await js('window.__vs.ignition?.state')}, fuel ${await js('window.__vs.fuel?.gal')})`)
      console.log(`  pad: Ventura Highway, ${what}: the gas let the brake go (${v} m/s)`)
    }
    await seatPoi("q => q.type === 'momsHouse'"); await vhPark(); await readCards()
    check(await until(() => js('document.getElementById("camp-panel").style.display === "block"'), 3000), 'Ventura Highway: parking at mom\'s with A opened no card')
    await padTo('cp-sleep'); await btn(0)
    check(await until(() => js('!!document.getElementById("cp-hours")?.offsetParent'), 2000) && await js('window.__vs.parked'), 'Ventura Highway: A on mom\'s "sleep" did not select it (or let the brake go)')
    await btn(1); await btn(1)
    check(await until(() => js('document.getElementById("camp-panel").style.display !== "block"'), 2000) && await js('window.__vs.parked'), 'Ventura Highway: B twice did not back out of mom\'s card, parked')
    await rollOff("mom's card")
    // The giver (its offers may be spent by the job above): A places the card's highlight, B declines, the gas rolls.
    const vhGiver = await js(`(() => { const m = window.__map2d(), b = m._getBoard()
      return m._getPois().find(q => !q.hidden && b.status(q.id)?.source && !${JSON.stringify(['larrysHouse', ...SHOP_TYPES])}.includes(q.type) && !q.pumpZones?.length && !q.drop && (b.view(q.id, 0)?.count ?? 0) > 0)?.id ?? null })()`)
    if (vhGiver) {
      await seatPoi(`q => q.id === ${JSON.stringify(vhGiver)}`)
      if (await until(offerUp, 1500)) { await btn(1); await until(async () => !await offerUp(), 2000) }
      await vhPark()
      check(await until(offerUp, 6000), 'Ventura Highway: parking at a giver with A opened no offer card')
      await btn(0)
      check(await offerUp() && await js('window.__vs.parked && !window.__mission().isOnJob()'), 'Ventura Highway: A on the offer card took a job or let the brake go (its first press places the highlight)')
      await btn(1)
      check(await until(async () => !await offerUp(), 2000) && await js('window.__vs.parked'), 'Ventura Highway: B did not decline the offer, parked')
      await rollOff('the offer card')
    } else console.log(`  pad: no giver with an offer left in ${await js('window.__worldCode?.()')}; Ventura Highway's offer card unchecked this run`)
    // The shop (an auto shop's lift): B closes it, the gas rolls.
    const svcUp = () => js('document.getElementById("svc-screen").checkVisibility()')
    await seatPoi(`q => q.type === 'autoShop' && !q.hidden`); await readCards(); if (!await until(svcUp, 1500)) { await vhRepark(); await readCards() }
    check(await until(svcUp, 3000), 'Ventura Highway: parking at the auto shop with A opened no shop: ' + await js(`JSON.stringify({ parked: __vs.parked,
      prompt: document.getElementById('poi-prompt')?.innerText.slice(0, 60), clock: document.querySelector('#run-hud .rh-clock')?.textContent,
      open: [...document.querySelectorAll('.open, [style*="display: block"]')].map(e => e.id).filter(Boolean).slice(0, 8) })`))
    await btn(1)
    check(await until(async () => !await svcUp(), 2000) && await js('window.__vs.parked'), 'Ventura Highway: B did not close the shop, parked')
    await rollOff('the shop')
    // The pump: LT held pumps; the gas pays and rolls (the pump is not a card: no B needed, the gas is its way out).
    await js('window.__vs.fuel.gal = 4')
    const pumpOn = () => js('document.getElementById("pump-display").classList.contains("on")')
    await seatRead(pz.x, pz.z, pz.heading); if (!await until(pumpOn, 1500)) await vhRepark()
    check(await until(pumpOn, 3000), 'Ventura Highway: parking at the pump with A opened no pump')
    const vg0 = await js('window.__vs.fuel.gal'), vm0 = await js('window.__econ.money')
    await hold(6, 2500)
    check(await js('window.__vs.fuel.gal') - vg0 > 1, 'Ventura Highway: LT held 2.5 s at the pump did not pump')
    await rollOff('the pump')
    check(await until(() => js(`window.__econ.money < ${vm0} - 0.01`), 2000), 'Ventura Highway: the gas at the pump did not pay')
    await js(`(async () => { const m = await import(performance.getEntriesByType("resource").map(r => r.name).find(n => /\\/src\\/gamepad\\.js(\\?|$)/.test(n))); m.PAD_PARAMS.padLayout = 'Professor' })()`)
    await padOff()
  }],
]

const times = []
let failed = null
// SMOKE_STEPS=boot,pad runs only those steps (a development aid; a landing runs them all).
const ONLY = process.env.SMOKE_STEPS?.split(',')
for (const [name, fn] of STEPS) {
  if (ONLY && !ONLY.includes(name)) continue
  step = name
  const t0 = performance.now()
  // A step on a random world (the pad step's blank seed box) names it, so a miss can be replayed (Lane A, 2026-11-06).
  try { await fn(); if (process.env.SMOKE_FORCE_FAIL === name) throw new Error('forced failure (SMOKE_FORCE_FAIL)') } catch (e) {
    failed = { step: name, msg: `${e.message} · ${await js('window.__worldCode?.()').catch(() => 'world code unreadable')}` }
    if (/CDP timeout/.test(e.message)) console.log(await freezeProbe(client))
  }
  times.push(`${name} ${((performance.now() - t0) / 1000).toFixed(1)}s`)
  if (failed || errors.length) break
}
// INFRA-21: best effort, short deadlines: a dead page (CDP timeout, a slept Mac) must not become a second failure or a hang.
if (failed || errors.length) {
  const name = failed?.step ?? errors[0].step, dir = join(ROOT, 'wip/smoke', `fail-${name}-${new Date().toISOString().replace(/[:.]/g, '-')}`)
  const snap = async (expr) => (await client.cmd('Runtime.evaluate', { expression: expr, returnByValue: true }, { timeoutMs: 4000 })).result?.result?.value
  try {
    mkdirSync(dir, { recursive: true })
    const state = await snap(`(() => { const t = f => { try { return f() } catch (e) { return 'unreadable: ' + e.message } }
      return { url: location.href, world: t(() => window.__worldCode?.()), parked: t(() => window.__vs.parked), mission: t(() => window.__mission().state),
        tutorial: t(() => window.__tutorial().phase), clockH: t(() => window.__day().clockH()),
        visible: t(() => Object.fromEntries(['main-menu', 'run-hud', 'poi-prompt', 'dialogue-panel', 'svc-screen', 'pump-display'].map(id => [id, document.getElementById(id)])
          .filter(([, e]) => e?.checkVisibility()).map(([id, e]) => [id, e.innerText.slice(0, 400)]))) } })()`).catch(e => ({ unreadable: e.message }))
    writeFileSync(join(dir, 'state.json'), JSON.stringify({ step: name, failure: failed?.msg ?? errors[0].msg, ...state, console: recent }, null, 2))
    const shot = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 8000 }).catch(() => null)
    if (shot?.result?.data) writeFileSync(join(dir, 'screenshot.png'), Buffer.from(shot.result.data, 'base64'))
    console.log(`  failure snapshot: ${dir}`)
  } catch (e) { console.log(`  failure snapshot not taken: ${e.message}`) }
}
client.close(); cleanup(); vite.kill()

console.log(`console warnings: ${warns.length}${warns.length ? ', ' + warns.filter(w => w.includes('X4000')).length + ' with X4000; first: ' + warns[0].replace(/\s+/g, ' ').slice(0, 200) : ''}`)
console.log(`steps: ${times.join(' · ')} · ceilings stretched up to ×${peakX.toFixed(1)} (boot ×${bootX.toFixed(1)} idle)`)
if (errors.length) {
  console.log(`FAIL: ${errors.length} console error(s); first in step "${errors[0].step}":\n  ${errors[0].msg}`)
  process.exit(1)
}
if (failed) { console.log(`FAIL in step "${failed.step}": ${failed.msg}`); process.exit(1) }
console.log(`PASS: ${times.length} steps${ONLY ? " of " + STEPS.length + " (SMOKE_STEPS)" : ""}, zero console errors`)
process.exit(0)
