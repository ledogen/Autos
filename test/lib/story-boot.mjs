// test/lib/story-boot.mjs — the boot shared by the unattended story harnesses: test/playtest-bench.mjs (PERF-40) and
// test/autoplay.mjs (FEAT-390). Vite on a checkout, the page helpers over CDP, and a story run taken from the main menu
// to a seated, running truck at 07:00 day 0 (the tutorial skipped). Moved here from playtest-bench.mjs as is: the
// bench's sequence and timings are unchanged. Not a gate.
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sleep } from './cdp.mjs'

const SRC = join(dirname(fileURLToPath(import.meta.url)), '../../src')

export const freePort = () => new Promise(r => { const s = createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)) }) })
export const until = async (fn, ms, every = 200) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn().catch(() => null); if (v) return v; await sleep(every) } return null }
export const git = (dir, ...a) => { try { return execFileSync('git', ['-C', dir, ...a]).toString().trim() } catch { return '?' } }

/** Vite on `dir` at a free port (`preview`: its built dist/ instead of the dev server); resolves { port, proc } once it serves, null if it never does (20 s). */
export async function startVite (dir, preview = false) {
  const port = await freePort()
  const proc = spawn(process.execPath, [join(dir, 'node_modules/vite/bin/vite.js'), ...(preview ? ['preview'] : []), '--port', String(port), '--strictPort'], { cwd: dir, stdio: 'ignore' })
  if (!await until(() => fetch(`http://localhost:${port}/`).then(r => r.ok), 20000)) { try { proc.kill() } catch {} return null }
  return { port, proc }
}

// src/autopilot.js as a base64 module for `import('data:text/javascript;base64,…')` in the page: the harness's own copy, so
// an A/B drives both builds the same. A data: URL has no base to resolve a relative import against, so every relative import
// is inlined the same way, recursively (autopilot → clutch-assist, suspension, tire, drivetrain → data/transmissions, ignition).
const inlineModule = (file) => readFileSync(file, 'utf8').replace(/from '(\.{1,2}\/[^']+)'/g, (_, rel) =>
  `from 'data:text/javascript;base64,${Buffer.from(inlineModule(join(dirname(file), rel))).toString('base64')}'`)
export const autopilotB64 = () => Buffer.from(inlineModule(join(SRC, 'autopilot.js'))).toString('base64')

/** The page helpers on a connected client: js (evaluate, by value, awaited), key (down/up), tap. */
export function pageCtl (client) {
  const js = async e => { const m = await client.cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (m.result?.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails).slice(0, 400)); return m.result?.result?.value }
  const key = (k, down) => client.cmd('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', key: k, code: k === ' ' ? 'Space' : k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: k === ' ' ? 32 : k === 'Enter' ? 13 : k.toUpperCase().charCodeAt(0) })
  const tap = async k => { await key(k, true); await sleep(150); await key(k, false) }
  return { js, key, tap }
}

/** Main menu → Story → `seed` → live (HUD up, the region's POIs placed), then the host's audio clock checked. Throws. */
export async function goLive (client, { js }, { port, seed, query = '' }) {
  await client.cmd('Page.navigate', { url: `http://localhost:${port}/index.html?prof=1${query}` })
  if (!await until(() => js('!!document.getElementById("pm-story") && window.__rsReady === true'), 90000)) throw new Error('the menu never came up')
  await js('document.getElementById("pm-story").click()')
  await js(`document.getElementById("su-seed").value = "${seed}"; document.getElementById("su-start").click()`)
  const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
  if (!await until(() => js(live), 180000)) throw new Error('story never went live')
  // PERF-47: the host's audio output must be pulling samples. When CoreAudio wedges (2026-11-13: afplay hung too) a
  // running AudioContext's clock stands still, every per-frame setTargetAtTime piles onto its param's timeline, and
  // main-thread ms/s climbs ~2 ms/s per second of session: a cost of the host, not the build. F24 is a key the game
  // ignores; it gives the fresh context the user activation it needs to run.
  for (const type of ['keyDown', 'keyUp']) await client.cmd('Input.dispatchKeyEvent', { type, key: 'F24', code: 'F24', windowsVirtualKeyCode: 135 })
  const audioS = await js(`(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), c = new AudioContext()
    await Promise.race([c.resume(), wait(1000)]); const t = c.currentTime; await wait(1000); const d = c.currentTime - t; c.close(); return d })()`)
  if (!(audioS > 0.5)) throw new Error(`the host's audio clock is stalled (${(audioS ?? 0).toFixed(3)} s per 1 s wall): restart coreaudiod, then rerun`)
}

/** Close the opening's dialogues (Enter), up to 30. */
export async function closeDialogues ({ js, tap }) {
  const dlg = () => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"')
  for (let i = 0; i < 30 && await dlg(); i++) { await tap('Enter'); await sleep(300) }
}

/** The opening skipped: dialogues closed, the tutorial card skipped, the engine running, the park brake off. Throws. */
export async function skipOpening (ctl) {
  const { js, key, tap } = ctl
  await closeDialogues(ctl)
  // FEAT-184/289: the firing ends on the tutorial card, which holds the sim; a player who skips clicks skip (twice on a
  // fresh profile: "are you sure?"), which lands at 07:00 day 0 with Larry's call to close.
  // PERF-56: a build from before the card (1b4cfd7c) has no #tut-card: nothing to skip.
  const tut = '(e => !!e && getComputedStyle(e).display !== "none")(document.getElementById("tut-card"))'
  for (let i = 0; i < 5 && await js(tut); i++) { await js('document.getElementById("tc-skip").click()'); await sleep(1000) }
  if (await js(tut)) throw new Error('the tutorial card would not skip')
  await sleep(1000)
  await closeDialogues(ctl)
  await sleep(2000)
  if (await js('window.__vs.ignition?.state') !== 'running') { await key('i', true); await until(() => js('window.__vs.ignition?.state === "running"'), 8000); await key('i', false) }
  if (await js('!!window.__vs.parked')) await tap(' ')
}

/**
 * Seat the truck in the nearest live auto shop's park box (its lift: window.__towSeat, as cdp-smoke does) and park it the
 * way cdp-smoke's park() does, so the page sees a fresh parked EDGE (its 10 Hz trigger opens the service screen on it):
 * wait out the teleport's drop, release a latched brake, hold Space to rest, let go, tap to latch if it is not. One re-try
 * (release, park again). Returns the shop's id with the screen up, past the Shop / Jobs chooser (FEAT-394). Throws with
 * the page's state when the screen never opens. FEAT-411's shot scripts use it.
 */
export async function parkAtAutoShop ({ js, key, tap }) {
  const seat = await js(`(() => { const v = window.__vs.position, q = window.__map2d()._getPois().filter(q => q.type === 'autoShop' && !q.hidden)
    .sort((a, b) => Math.hypot(a.x - v.x, a.z - v.z) - Math.hypot(b.x - v.x, b.z - v.z))[0]
    if (!q) return null; const s = window.__towSeat(q); return { id: q.id, x: s.x, z: s.z, h: s.heading } })()`)
  if (!seat) throw new Error('no auto shop in this region')
  await js(`window.__seated = false; window.__teleport(${seat.x}, ${seat.z}, ${seat.h}).then(() => { window.__seated = true })`)
  if (!await until(() => js('window.__seated'), 30000)) throw new Error('teleport never seated')
  const speed = 'window.__vs.velocity.length()'
  await until(() => js(`${speed} < 0.3`), 10000)   // the 0.5 m drop lands and settles
  const open = () => js('document.getElementById("svc-screen").checkVisibility()')
  for (let i = 0; i < 2 && !await open(); i++) {
    if (await js('!!window.__vs.parked')) { await tap(' '); await sleep(400) }   // a fresh edge
    await key(' ', true); await sleep(500)
    await until(() => js(`${speed} < 0.5`), 20000)
    await key(' ', false); await sleep(100)
    if (!await js('!!window.__vs.parked')) await tap(' ')
    await until(open, 5000)
  }
  if (!await open()) {
    const st = await js(`JSON.stringify({ parked: window.__vs.parked, speed: +${speed}.toFixed(2), at: [+window.__vs.position.x.toFixed(1), +window.__vs.position.z.toFixed(1)],
      seat: [${seat.x.toFixed(1)}, ${seat.z.toFixed(1)}], tutorial: window.__tutorial?.().phase, mission: window.__mission?.().state,
      dialogue: getComputedStyle(document.getElementById('dialogue-panel')).display })`)
    throw new Error(`no service screen at the shop ${seat.id}: ${st}`)
  }
  await js('document.querySelector("#svc-screen [data-act=shop]")?.click()')   // FEAT-394: past the Shop / Jobs chooser
  return seat.id
}
