// tools/pc-test-runner.mjs — INFRA-01 (DEC-735): the Windows PC's overnight gate queue. Runs on the PC, no Claude involved.
//
// Windows Task Scheduler starts it every hour from 02:05. Each start:
//   1. exits at once outside 02:00–18:00 (the PC is the owner's 18:00–02:00, DEC-731; unless <state>/free-until is later: DEC-761), while a perf run is live (a perf run
//      always runs ALONE), or while the previous start is still running;
//   2. takes the bundles tools/pc-test.sh Taildropped (`tailscale file get`);
//   3. for each one, oldest first: fetches it, checks it out in its own worktree, `npm ci` when package-lock changed, runs
//      `node test/run-all.mjs --all`, and Taildrops the log back to the Mac. It re-checks the hours and perf before each job.
//
// A PERF RUN on the PC waits while <state>/running.lock exists (test/AUTOPLAY.md says so).
// State lives OUTSIDE the repo, beside this checkout: ../autos-pc-test/{in,done,logs,wt}. The Mac's network name is
// $AUTOS_MAC or the file ../autos-pc-test/mac-host (never committed: public repo).
//
// Install (once, from this checkout on the PC):
//   schtasks /Create /F /TN "Autos pc-test" /SC HOURLY /ST 02:05 /TR "node <this checkout>\tools\pc-test-runner.mjs"
// Dry check on any machine: `node tools/pc-test-runner.mjs --check` prints what a start would do and exits.

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, renameSync, statSync, rmSync, openSync, closeSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const S = path.resolve(ROOT, '..', 'autos-pc-test')
const [IN, DONE, LOGS, WT] = ['in', 'done', 'logs', 'wt'].map(d => path.join(S, d))
const LOCK = path.join(S, 'running.lock')
const CHECK = process.argv.includes('--check')
const WIN = process.platform === 'win32'
// What a perf run looks like in the process list: the autoplay / bench / view-cost / profiling harnesses and the smoke.
const PERF = /autoplay|playtest-bench|perf\d+-view-cost|perf\d+-shots|profile\.mjs|cdp-smoke|pad-e2e/

export const inHours = (d = new Date()) => d.getHours() >= 2 && d.getHours() < 18
// DEC-761: the owner may free the evening — <state>/free-until holds an ISO time; before it, hours do not block.
const freeUntil = () => { try { return Date.parse(readFileSync(path.join(S, 'free-until'), 'utf8').trim()) || 0 } catch { return 0 } }
// Only NODE processes count: Chromium apps (Discord) carry --autoplay-policy on their command line, which matched /autoplay/
// and kept every job blocked.
export const perfLive = (cmdLines) => cmdLines.some(c => /node(\.exe)?["' ]/i.test(c) && PERF.test(c) && !c.includes('pc-test-runner'))
export const bundleName = (f) => { const m = /^(.+)@([0-9a-f]{7,40})\.bundle$/.exec(f); return m && { name: m[1], sha: m[2] } }

function cmdLines () {
  const out = WIN
    ? execFileSync('powershell', ['-NoProfile', '-Command', '(Get-CimInstance Win32_Process).CommandLine'], { encoding: 'utf8' })
    : execFileSync('ps', ['-axo', 'command'], { encoding: 'utf8' })
  return out.split(/\r?\n/).filter(Boolean)
}
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const git = (args, cwd = ROOT) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const mac = () => process.env.AUTOS_MAC || (existsSync(path.join(S, 'mac-host')) ? readFileSync(path.join(S, 'mac-host'), 'utf8').trim() : '')

function blocked () {
  if (!inHours() && Date.now() >= freeUntil()) return 'outside 02:00–18:00'
  if (perfLive(cmdLines())) return 'a perf run is live'
  return null
}

function runOne (file) {
  const { name, sha } = bundleName(file)
  const bundle = path.join(IN, file), log = path.join(LOGS, `${name}@${sha}.log`)
  const fd = openSync(log, 'w')
  const say = (s) => writeFileSync(fd, s + '\n')
  try {
    git(['fetch', '-q', 'origin', 'main'])                                   // the bundle's prerequisite commits
    git(['fetch', '-q', bundle, '+refs/pc-test/*:refs/pc-test/*'])
    if (!existsSync(WT)) git(['worktree', 'add', '--detach', WT, sha])
    else { git(['checkout', '-q', '--force', '--detach', sha], WT); git(['clean', '-qfd', '-e', 'node_modules'], WT) }
    const lockHash = createHash('sha1').update(readFileSync(path.join(WT, 'package-lock.json'))).digest('hex')
    const stamp = path.join(S, 'npm-lock.sha1')
    if (!existsSync(path.join(WT, 'node_modules')) || (existsSync(stamp) ? readFileSync(stamp, 'utf8') : '') !== lockHash) {
      say('npm ci …')
      const r = spawnSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: WT, stdio: ['ignore', fd, fd], shell: WIN })
      if (r.status !== 0) throw new Error(`npm ci exited ${r.status}`)
      writeFileSync(stamp, lockHash)
    }
    say(`run-all --all at ${name}@${sha}, ${new Date().toISOString()}`)
    const r = spawnSync(process.execPath, ['test/run-all.mjs', '--all'], { cwd: WT, stdio: ['ignore', fd, fd] })
    say(`exit ${r.status}, ${new Date().toISOString()}`)
  } catch (e) {
    say(`PC-TEST ERROR: ${e.message}\n${e.stderr ?? ''}`)
  } finally { closeSync(fd) }
  renameSync(bundle, path.join(DONE, file))
  const to = mac()
  if (to) spawnSync('tailscale', ['file', 'cp', log, `${to}:`], { stdio: 'ignore' })
}

function main () {
  const why = blocked()
  if (CHECK) { console.log(`state ${S} · ${why ?? 'would run'} · queued: ${existsSync(IN) ? readdirSync(IN).filter(bundleName).join(', ') || 'none' : 'none'}`); return }
  if (why) return
  for (const d of [IN, DONE, LOGS]) mkdirSync(d, { recursive: true })
  if (existsSync(LOCK) && alive(+readFileSync(LOCK, 'utf8'))) return     // the previous hourly start is still running
  writeFileSync(LOCK, String(process.pid))
  try {
    spawnSync('tailscale', ['file', 'get', '--conflict=rename', IN], { stdio: 'ignore' })
    // The Tailscale tray app auto-saves Taildrops to Downloads, so `file get` finds nothing: sweep our bundles from there.
    const dl = path.join(homedir(), 'Downloads')
    if (existsSync(dl)) for (const f of readdirSync(dl).filter(bundleName)) renameSync(path.join(dl, f), path.join(IN, f))
    const queue = () => readdirSync(IN).filter(bundleName).sort((a, b) => statSync(path.join(IN, a)).mtimeMs - statSync(path.join(IN, b)).mtimeMs)
    for (let q = queue(); q.length && !blocked(); q = queue()) runOne(q[0])
  } finally { rmSync(LOCK, { force: true }) }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
