// FEAT-326 slice 9 (rainy-day, not a gate): the boss world over many random seeds. Each seed runs
// `boss-slide-proof.mjs --boss=<seed> --drives=0 --straight=1` in its own process and appends ONE JSON line to --out
// (seed, wall s, the proof's STRAIGHT + RESULT, its FAIL lines). Resumable: seeds already in --out are skipped, so
// start it detached and run it again after a crash.
// Run: nohup node test/boss-census.mjs --out=<file.jsonl> [--n=44] [--key=9] [--seeds=a,b] [--jobs=2] > <log> 2>&1 &
import { spawn } from 'node:child_process'
import fs from 'node:fs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const OUT = arg('out', 'boss-census.jsonl'), JOBS = +arg('jobs', 2)
// The seed list: --seeds, else --n seeds from a fixed-key mulberry32 (the same list every time, never seed 6).
let seeds = arg('seeds', null)?.split(',')
if (!seeds) {
  let a = +arg('key', 9) >>> 0
  const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return (t ^ (t >>> 14)) >>> 0 }
  seeds = Array.from({ length: +arg('n', 44) }, rnd).filter(s => s !== 6).map(String)
}
const done = new Set(fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).seed) : [])
const todo = seeds.filter(s => !done.has(s))
console.log(`census: ${seeds.length} seeds, ${done.size} done, ${todo.length} to run, ${JOBS} at a time → ${OUT}`)

const one = (seed) => new Promise(res => {
  const t0 = Date.now(), p = spawn(process.execPath, ['test/boss-slide-proof.mjs', `--boss=${seed}`, '--drives=0', '--straight=1'], { stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { out += d })
  p.on('close', code => {
    const line = (tag) => { const m = out.match(new RegExp(`^${tag} (\\{.*\\})$`, 'm')); try { return m && JSON.parse(m[1]) } catch { return null } }
    const region = out.match(/region built (\d+) s/)?.[1]
    const rec = { seed, code, wallS: +((Date.now() - t0) / 1000).toFixed(1), regionS: region && +region, straight: line('STRAIGHT'), result: line('RESULT'),
      fails: out.split('\n').filter(l => /^\s*FAIL /.test(l)).map(l => l.trim()), err: code && !line('RESULT') ? out.split('\n').slice(-6).join('\n') : undefined }
    fs.appendFileSync(OUT, JSON.stringify(rec) + '\n')
    console.log(`${seed}: code ${code}, ${rec.wallS} s, ${rec.result?.fail ?? `boss ${rec.result?.bossKm} km, ${rec.fails.length} FAIL`}`)
    res()
  })
})
const q = [...todo]
await Promise.all(Array.from({ length: JOBS }, async () => { while (q.length) await one(q.shift()) }))
console.log('census done')
