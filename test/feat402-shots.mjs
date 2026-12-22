// test/feat402-shots.mjs — FEAT-402 look frames (BROWSER JOB, not a gate; the orchestrator runs it, DEC-630).
//
// Frames of the sky-fill probe (brick 1, with BUG-333's billboards) and the truck's contact shadow (brick 3), at the
// same seed, spot and hours on any checkout, so a before (main) and an after (this branch) line up file for file:
//   fill-<h>-near.png    behind the truck (walls, the truck's sides, the near trees)
//   fill-<h>-vista.png   30 m back, 45 m up (the 3D ↔ billboard swap, BUG-333)
//   contact-<h>-off.png / contact-<h>-on.png   contact shadow off / on, HUD hidden, camera 5 m off the truck's side at
//                        wheel height on the SUN's side (so at 07:30 / 19:00 the sun shadow falls behind the truck and
//                        the contact shadow is the only darkening under the near sills); its opacity and size printed.
//                        Only where the build has one (the scene object `contact-shadow`).
//
//   node test/feat402-shots.mjs [--app=<checkout to serve, default this one>] [--tag=<folder name>] [--seed=2654449719]
//     [--contact-only]   the contact frames alone (07:30, 12, 19)
// Output: ~/CodeShit/CarGame/wip/feat-402/shots-<tag>/ (tag defaults to the served checkout's folder name).
import { homedir } from 'node:os'
import { join, basename, resolve } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '')
const APP = resolve(arg('app', ROOT).replace(/^~/, homedir())), SEED = arg('seed', '2654449719')
const OUT = join(homedir(), 'CodeShit/CarGame/wip/feat-402', `shots-${arg('tag', basename(APP))}`)
const CONTACT_ONLY = process.argv.includes('--contact-only')
const HOURS = CONTACT_ONLY ? [7.5, 12, 19] : [7.5, 12, 17, 19]
const { launchChrome, connect, sleep, freePort, startVite, until } = await import(`${ROOT}/test/lib/cdp.mjs`)
mkdirSync(OUT, { recursive: true })

const [HTTP, CDP] = [await freePort(), await freePort()]
await startVite(APP, HTTP, 20000)
launchChrome('about:blank', { port: CDP, windowSize: '1045,613', extraArgs: ['--force-device-scale-factor=2'] })   // the owner's 2090×1226 canvas
const client = await connect({ port: CDP, cmdTimeoutMs: 120000 })
const js = async e => { const m = await client.cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })
  const x = m.result?.exceptionDetails
  if (x) throw new Error(`${x.exception?.description ?? x.text} — in: ${e.slice(0, 120)}`)
  return m.result?.result?.value }
const shot = async (name) => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${OUT}/${name}.png`, Buffer.from(s.result?.data ?? s.data, 'base64')); console.log(`  ${name}.png`) }

await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?nomenu=1&prof=1&seed=${SEED}` })
if (!await until(() => js(`window.__rsReady === true && !!window.__vs && !!window.sky`), 120000, 1000)) { console.error('FAIL: the world never got ready'); process.exit(1) }
await sleep(6000)   // the truck settles on its springs
const sp = await js(`(() => { const v = window.__vs, q = v.quaternion; const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y)); return { x: v.position.x, y: v.position.y, z: v.position.z, h: Math.atan2(-fx, -fz) } })()`)
// The camera at `dist` along yaw h (from the truck), looking back along it at the truck.
const place = (h, dist, up, pitch) => js(`window.__view(${sp.x + Math.sin(h) * dist}, ${sp.y + up}, ${sp.z + Math.cos(h) * dist}, ${h}, ${pitch})`)
const settle = async () => { let last = -1, still = 0; for (let i = 0; i < 40 && still < 3; i++) { const c = (await js(`window.__world()`)).chunks; still = c === last ? still + 1 : 0; last = c; await sleep(1000) } }
const hasCS = await js(`!!window.sky.scene.getObjectByName('contact-shadow')`)
console.log(`serving ${APP} · seed ${SEED} · contact shadow ${hasCS ? 'present' : 'absent'} → ${OUT}`)
// Hide every page element except the canvas and its ancestors (the cluster, the strip, toasts). Shots only.
const hud = (hide) => js(`(() => { const c = document.querySelector('canvas'); for (const el of document.body.querySelectorAll('*'))
  if (el !== c && !el.contains(c)) el.style.visibility = ${hide} ? 'hidden' : '' })()`)
for (const h of HOURS) {
  await js(`window.sky.setTimeOfDay(${h})`); await sleep(1500)
  if (!CONTACT_ONLY) {
    await place(sp.h, 7, 2.6, -0.18); await settle(); await shot(`fill-${h}-near`)
    await place(sp.h, 30, 45, -0.45); await settle(); await shot(`fill-${h}-vista`)
  }
  if (hasCS) {
    // The truck's side nearer the sun's azimuth (camera yaw convention: the camera sits at the truck + dist·(sin, cos)).
    const sunYaw = await js(`Math.atan2(window.sky.sunDirection.x, window.sky.sunDirection.z)`)
    const side = [sp.h + Math.PI / 2, sp.h - Math.PI / 2].sort((a, b) => Math.cos(b - sunYaw) - Math.cos(a - sunYaw))[0]
    await hud(true)
    await place(side, 5, -0.3, -0.04); await sleep(2000)   // the truck's origin is its CG: −0.3 m is about wheel-hub height
    for (const on of [false, true]) {
      await js(`window.sky.scene.getObjectByName('contact-shadow').userData.params.enabled = ${on}`); await sleep(1500)
      await shot(`contact-${h}-${on ? 'on' : 'off'}`)
    }
    const cs = await js(`(() => { const m = window.sky.scene.getObjectByName('contact-shadow'), e = m.matrix.elements
      return { opacity: +m.material.opacity.toFixed(3), set: m.userData.params.opacity, w: +Math.hypot(e[0], e[1], e[2]).toFixed(2), l: +Math.hypot(e[8], e[9], e[10]).toFixed(2) } })()`)
    console.log(`  contact shadow at ${h} h: opacity ${cs.opacity} (set ${cs.set}, × wheels loaded), ${cs.w} m wide × ${cs.l} m long, soft from 45 % of each half-extent`)
    await hud(false)
  }
}
client.close(); process.exit(0)
