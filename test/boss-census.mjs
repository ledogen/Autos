// FEAT-326 slice 9 (rainy-day, not a gate): the boss world over many random seeds. Each seed runs
// `boss-slide-proof.mjs --boss=<seed> --drives=0 --straight=1` in its own process and appends ONE JSON line to --out
// (seed, wall s, the proof's STRAIGHT + RESULT, its FAIL lines). Resumable: seeds already in --out are skipped, so
// start it detached and run it again after a crash.
// Run: nohup node test/boss-census.mjs --out=<file.jsonl> [--n=44] [--key=9] [--seeds=a,b] [--jobs=2] > <log> 2>&1 &
import { spawn } from 'node:child_process'
import fs from 'node:fs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const OUT = arg('out', 'boss-census.jsonl'), JOBS = +arg('jobs', 2)
// --table: the census as failure rates per category, each story road against the same seed's region roads.
if (arg('table', null)) {
  const recs = fs.readFileSync(arg('table'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
  const ok = recs.filter(r => r.result && !r.result.fail), n = recs.length, q = (a, f) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(f * b.length))] }
  const vs = (story, reg) => story > reg && `${story}/${reg}`
  const cat = {
    'no boss world': r => !r.result || !!r.result.fail,
    'sites < 5': r => r.result.sites < 5,
    'a site fails as built': r => r.result.holds < r.result.sites,
    'kinks > 0': r => r.result.defects.leg.kinks + r.result.defects.boss.kinks > 0,
    'min radius < region − 0.5 m': r => Math.min(r.result.defects.leg.minR, r.result.defects.boss.minR) < r.result.defects.region.minR - 0.5 && `${Math.min(r.result.defects.leg.minR, r.result.defects.boss.minR)}/${r.result.defects.region.minR}`,
    'grade > region max': r => vs(Math.max(r.result.gradeLeg ?? r.result.grade, r.result.gradeBoss ?? r.result.grade), r.result.gradeReg ?? Infinity),
    'grade step > region max': r => vs(Math.max(r.result.defects.leg.gradeStepMax, r.result.defects.boss.gradeStepMax), r.result.defects.region.gradeStepMax),
    'camber step > region max': r => vs(Math.max(r.result.defects.leg.camberStepMax, r.result.defects.boss.camberStepMax), r.result.defects.region.camberStepMax),
    'join angle > region max': r => r.result.defects.region.joinMax != null && vs(Math.max(r.result.defects.leg.joinMax, r.result.defects.boss.joinMax), r.result.defects.region.joinMax),
    'straight > region max': r => !!r.straight && vs(Math.max(r.straight.leg, r.straight.boss), r.straight.regMax),
    'bore > region max': r => !!r.straight && vs(Math.max(r.straight.boreLeg, r.straight.boreBoss), r.straight.boreReg),
    'row on the way out': r => r.result.onWay > 0,
    'way out returned by fade/wall': r => r.result.wayOutReturns > 0,
    'open exit not crossing the line': r => !(r.result.openCross > 0),
    'any proof FAIL line': r => r.fails.length > 0,
  }
  console.log(`${n} seeds, ${ok.length} with a boss world (story / region where a value is shown)`)
  for (const [name, f] of Object.entries(cat)) {
    const pool = name === 'no boss world' ? recs : ok, bad = pool.map(r => { try { return [r, f(r)] } catch { return [r, false] } }).filter(x => x[1])
    console.log(`  ${name.padEnd(32)} ${String(bad.length).padStart(3)} / ${pool.length}  ${bad.map(([r, v]) => typeof v === 'string' ? `${r.seed} (${v})` : r.seed).join(' ')}`)
  }
  const ms = ok.map(r => r.result.ms / 1000), wh = recs.map(r => r.result?.ms / 1000).filter(Number.isFinite)
  console.log(`  boss world build s p50 / p90 / max ${[0.5, 0.9, 1].map(f => q(ms, f)?.toFixed(1)).join(' / ')} (all seeds incl. failures max ${Math.max(...wh).toFixed(1)}, ${recs.find(r => r.result?.ms / 1000 === Math.max(...wh))?.seed})`)
  console.log(`  leg km ${[0, 0.5, 1].map(f => q(ok.map(r => r.result.legKm), f)).join(' / ')} · boss km ${[0, 0.5, 1].map(f => q(ok.map(r => r.result.bossKm), f)).join(' / ')} (min / p50 / max)`)
  process.exit(0)
}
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
