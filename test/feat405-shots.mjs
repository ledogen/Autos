// FEAT-405 look: the cards the owner is asked about (.planning/dives/FEAT-405-cards.html). Not a gate. One command from the worktree root:
//   node test/feat405-shots.mjs [--out=<dir>] [--seed=6] [--fake-audio]
// Boots the real app, then builds each card's HTML with the REAL builders (job-card.js, the rank chip) into the real panels, so the
// stylesheet and tokens are the game's. Writes <out>/result-rank.png, failure-j-armed.png, job-modifier.png, failure-destroyed.png, failure-hud.png, sleep-warn.png.
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { launchChrome, connect, sleep, screenshot, freePort } from './lib/cdp.mjs'
import { until, startVite, pageCtl, goLive, skipOpening } from './lib/story-boot.mjs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const OUT = arg('out', homedir() + '/CodeShit/CarGame/wip/FEAT-405'), SEED = arg('seed', '6')
mkdirSync(OUT, { recursive: true })

const v = await startVite(process.cwd())
if (!v) throw new Error('vite never came up')
const cdp = await freePort()
const { cleanup } = launchChrome('about:blank', { port: cdp, windowSize: '1600,900', extraArgs: process.argv.includes('--fake-audio') ? ['--disable-audio-output'] : [] })
let bad = 0
try {
  const client = await connect({ port: cdp, cmdTimeoutMs: 120000 })
  const ctl = pageCtl(client), { js } = ctl
  await goLive(client, ctl, { port: v.port, seed: SEED })
  await skipOpening(ctl)
  const shot = async (name, setup) => {
    try { await js(setup); await sleep(400); await screenshot(client, `${OUT}/${name}.png`) } catch (e) { bad++; console.log(`${name}: ${e.message}`) }
  }
  const panel = (html, title = 'job done') => `(async () => { const j = await import('/src/job-card.js'); const p = document.getElementById('mission-panel')
    p.style.display = 'block'; p.querySelector('.mp-title').textContent = ${JSON.stringify(title)}; p.querySelector('#mp-body').innerHTML = ${html}; document.getElementById('mission-hud').style.display = 'none' })()`
  await shot('result-rank', panel("j._rankChip('A') + '<span class=\"mp-big\">2:13.4</span><br><span class=\"mp-dim\">Pay</span> <span class=\"mp-pay\">$9.40</span>'"))
  await shot('failure-destroyed', panel("j._abandonedCard({ elapsed: 154, payout: 0, cargo: { kind: 'fragile', health: 0 } })", 'job failed'))   // DEC-791: heading + body; Continue only
  // DEC-792: the armed J button, as _syncJobCancel/the click handler would write it (strapped: names the 1 h cost)
  await shot('failure-j-armed', `(async () => { const k = await import('/src/park-badge.js'); const h = document.getElementById('mission-hud'); h.style.display = 'block'; document.getElementById('mission-panel').style.display = 'none'
    const b = document.getElementById('job-cancel'); h.appendChild(b); b.style.display = ''; b.classList.add('armed'); b.innerHTML = k.keycap('J', 'A') + 'abandon job · 1 h' })()`)
  await shot('failure-hud', `(async () => { const k = await import('/src/park-badge.js'); const p = document.getElementById('mission-panel'); p.style.display = 'none'; const h = document.getElementById('mission-hud'); h.style.display = 'block'; h.classList.add('mh-bad'); document.querySelector('#mission-hud .hud-text').innerHTML = 'OUT OF TIME · ' + k.endJobPrompt('sign off', 'Mission expired') + ' (no pay)' })()`)
  await shot('job-modifier', panel("'<div class=\"jc-mods\">' + j._expand('<b class=\"jc-mod-name\">GENEROUS</b>', 'Generous: tips run higher on this job.', '?') + '</div>'"))
  // The real camp card's sleep face, opened the game's way (cdp-smoke's camp step): off the ribbon, Z for the card, the brake to park,
  // cp-truck -> cp-sleep. Only then is the warning line forced on (its condition is _syncSleepRow's).
  try {
    const q = await js(`(() => { const m = window.__map2d()._getPois().find(q => q.type === 'momsHouse')
      for (const e of window.__roadSys()._network.values()) for (let i = 0; i + 1 < e.points.length; i++) {
        const q = e.points[i], n = e.points[i + 1]
        if (Math.hypot(q.x - m.x, q.z - m.z) < 300) continue
        const tx = n.x - q.x, tz = n.z - q.z, l = Math.hypot(tx, tz) || 1
        return { x: q.x + tz / l * 9, z: q.z - tx / l * 9 } }
      return null })()`)
    await js(`document.getElementById('mission-panel').style.display = ''`)   // undo the card shots' inline display
    await js(`window.__seated = false; window.__teleport(${q.x}, ${q.z}, 0).then(() => { window.__seated = true })`)
    await until(() => js('window.__seated'), 30000); await sleep(1500)
    await sleep(1500)   // the 0.5 m drop lands (cdp-smoke's simFor(1))
    if (await js('window.__vs.parked')) { await ctl.tap(' '); await sleep(600) }   // Z while latched opens the card at once (BUG-95) and hides the hunt prompt
    await until(() => js('document.getElementById("camp-row").style.display === "flex"'), 3000)   // Z is ignored until the 10 Hz poll shows the tent
    await ctl.tap('z')
    // cdp-smoke waits for Z's camp prompt before the brake: the park edge is polled, and Z's card is what arms the camp panel.
    const prompt = await until(() => js('getComputedStyle(document.getElementById("camp-prompt")).display !== "none"'), 3000)
    if (await js('window.__vs.parked')) { await ctl.tap(' '); await sleep(400) }
    await ctl.tap(' ')
    const open = await until(() => js('getComputedStyle(document.getElementById("camp-panel")).display !== "none"'), 3000)
    if (!open) throw new Error('no camp panel · ' + JSON.stringify(await js(`({ prompt: ${!!prompt}, row: document.getElementById('camp-row').style.display, campPanel: document.getElementById('camp-panel').style.display, tut: window.__tutorial().phase, ms: window.__mission().state, parked: window.__vs.parked, seated: window.__seated, shown: ['mission-panel','dialogue-panel','paper-panel','scenario-panel','recovery-card'].filter(i => document.getElementById(i)?.style.display === 'block') })`)))
    if (await js('document.getElementById("cp-title").textContent') === 'camp') await js('document.getElementById("cp-truck").click()')
    await js('document.getElementById("cp-sleep").click()'); await sleep(400)
    await js(`document.getElementById('cp-job-warn').style.display = 'block'`)
    await screenshot(client, `${OUT}/sleep-warn.png`)
  } catch (e) { bad++; console.log(`sleep-warn: ${e.message}`) }
  console.log(`FEAT-405 shots in ${OUT}${bad ? ` · ${bad} step(s) failed` : ''}`)
  if (bad) process.exitCode = 1
} finally { cleanup(); try { v.proc.kill() } catch {} }
