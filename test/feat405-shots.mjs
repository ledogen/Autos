// FEAT-405 look: the cards the owner is asked about (.planning/dives/FEAT-405-cards.html). Not a gate. One command from the worktree root:
//   node test/feat405-shots.mjs [--out=<dir>] [--seed=6] [--fake-audio]
// Boots the real app, then builds each card's HTML with the REAL builders (job-card.js, the rank chip) into the real panels, so the
// stylesheet and tokens are the game's. Writes <out>/result-rank.png, job-modifier.png, failure-destroyed.png, failure-hud.png, sleep-warn.png.
import { mkdirSync } from 'node:fs'
import { launchChrome, connect, sleep, screenshot, freePort } from './lib/cdp.mjs'
import { startVite, pageCtl, goLive, skipOpening } from './lib/story-boot.mjs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const OUT = arg('out', new URL('../wip/FEAT-405', import.meta.url).pathname), SEED = arg('seed', '6')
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
  await shot('failure-destroyed', panel("j._abandonedCard({ elapsed: 154, payout: 0, cargo: { kind: 'fragile', health: 0 } })"))
  await shot('failure-hud', `(() => { const p = document.getElementById('mission-panel'); p.style.display = 'none'; const h = document.getElementById('mission-hud'); h.style.display = 'block'; h.classList.add('mh-bad'); document.querySelector('#mission-hud .hud-text').textContent = 'OUT OF TIME · park, press J to sign off (no pay)' })()`)
  await shot('job-modifier', panel("'<div class=\"jc-mods\">' + j._expand('<b class=\"jc-mod-name\">GENEROUS</b>', 'Generous: tips run higher on this job.', '?') + '</div>'"))
  // The real camp card's sleep face (cp-truck -> cp-sleep, as cdp-smoke does), shown directly; the warning line is forced on, its condition is _syncSleepRow's.
  await shot('sleep-warn', `(() => { document.getElementById('mission-panel').style.display = 'none'; document.getElementById('camp-panel').style.display = 'block'
    document.getElementById('cp-truck')?.click(); document.getElementById('cp-sleep')?.click(); document.getElementById('cp-job-warn').style.display = 'block' })()`)
  console.log(`FEAT-405 shots in ${OUT}${bad ? ` · ${bad} step(s) failed` : ''}`)
  if (bad) process.exitCode = 1
} finally { cleanup(); try { v.proc.kill() } catch {} }
