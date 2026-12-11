// tools/autoplay-summary.mjs — FEAT-390: merge autoplay sessions (test/autoplay.mjs) into per-world and per-10-km rates.
//
//   node tools/autoplay-summary.mjs perf-runs/autoplay-*            every world under those folders
//   node tools/autoplay-summary.mjs perf-runs/autoplay-X/123 --json  one world, the merged table as JSON too
//
// A world folder is one with a summary.json (events.jsonl beside it). Rates are per 10 km driven. Perf is averaged over
// SOLO worlds only (a world run beside another harness shares the machine: its events count, its frame times do not).
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2), dirs = args.filter(a => !a.startsWith('--'))
if (!dirs.length) { console.error('usage: node tools/autoplay-summary.mjs <autoplay folder | world folder>… [--json]'); process.exit(2) }
const worlds = []
const walk = (d, depth = 0) => {
  if (existsSync(join(d, 'summary.json'))) { worlds.push(d); return }
  if (depth < 2) for (const f of readdirSync(d)) if (statSync(join(d, f)).isDirectory()) walk(join(d, f), depth + 1)
}
for (const d of dirs) walk(d)
if (!worlds.length) { console.error('no summary.json under ' + dirs.join(' ')); process.exit(1) }

const rows = worlds.map(d => {
  const s = JSON.parse(readFileSync(join(d, 'summary.json'), 'utf8'))
  const ev = existsSync(join(d, 'events.jsonl')) ? readFileSync(join(d, 'events.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []
  // A surprise within 25 m of an earlier one in the same world is the same site. Data from after the arc dedup (events with
  // `route`) is already clean; older data (the 15 m grid) is collapsed here.
  const kept = []; let dropped = 0
  const evs = ev.filter(e => {
    if (e.rec !== 'surprise' || e.route != null) return true
    if (kept.some(k => Math.hypot(k.x - e.x, k.z - e.z) < 25)) { dropped++; return false }
    kept.push(e); return true
  })
  if (args.includes('--solo')) s.solo = true   // old data: the first night's solo check read false on its own caffeinate wrapper
  return { d, s, ev: evs, dropped, rawSurprises: ev.filter(e => e.rec === 'surprise').length }
})
const kinds = [...new Set(rows.flatMap(r => r.ev.map(e => `${e.rec}.${e.kind}`)))].sort()
const per10 = (n, km) => km > 0 ? +(n / km * 10).toFixed(2) : null
const f = (v, w = 7) => String(v ?? '–').padStart(w)

console.log(`${rows.length} world(s) · surprise repeats within 25 m collapsed: ${rows.reduce((a, r) => a + r.dropped, 0)} of ${rows.reduce((a, r) => a + r.rawSurprises, 0)}\n`)
console.log('seed'.padEnd(11) + f('km') + f('km/h') + f('solo', 6) + f('tows', 6) + f('reseat', 7) + f('fps') + f('p99') + f('h≥100') + '  per 10 km: ' + kinds.join(' · '))
const tot = { km: 0, driveS: 0, n: {}, tows: 0, reseats: 0 }
for (const { s, ev } of rows) {
  const n = {}; for (const e of ev) n[`${e.rec}.${e.kind}`] = (n[`${e.rec}.${e.kind}`] ?? 0) + 1
  for (const k in n) tot.n[k] = (tot.n[k] ?? 0) + n[k]
  tot.km += s.km; tot.driveS += s.driveS ?? 0; tot.tows += s.tows ?? 0; tot.reseats += s.reseats ?? 0
  console.log(String(s.seed).padEnd(11) + f(s.km) + f(s.meanKmh) + f(s.solo == null ? '?' : s.solo ? 'yes' : 'no', 6) + f(s.tows, 6) + f(s.reseats, 7) + f(s.perf?.fps) + f(s.perf?.p99) + f(s.perf?.hitch100)
    + '  ' + kinds.map(k => `${k.split('.')[1]} ${per10(n[k] ?? 0, s.km) ?? '–'}`).join(' · '))
}
const solo = rows.filter(r => r.s.solo && r.s.perf), mean = a => a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : null
const worldDmg = rows.reduce((a, r) => a + r.ev.filter(e => e.rec === 'damage' && e.world).length, 0)
const merged = {
  worlds: rows.length, km: +tot.km.toFixed(1), meanKmh: tot.driveS ? +(tot.km * 1000 / tot.driveS * 3.6).toFixed(1) : null,
  per10km: Object.fromEntries(kinds.map(k => [k, per10(tot.n[k] ?? 0, tot.km)])), worldDamagePer10km: per10(worldDmg, tot.km),
  towsPer10km: per10(tot.tows, tot.km), reseatsPer10km: per10(tot.reseats, tot.km),
  perfSolo: { worlds: solo.length, fps: mean(solo.map(r => r.s.perf.fps)), p99: mean(solo.map(r => r.s.perf.p99)), hitch100PerH: mean(solo.map(r => r.s.perf.hitch100 / (r.s.wallS / 3600))) },
  grade: { over12sPerKm: mean(rows.map(r => r.s.grade?.sPerKm?.over12).filter(x => x != null)), steepest200m: rows.map(r => r.s.grade?.steepest200m?.pct).reduce((a, b) => Math.abs(b) > Math.abs(a) ? b : a, 0) },
  pace: Object.fromEntries(['power', 'cruise', 'corner', 'sight', 'ahead'].map(k => [k, mean(rows.map(r => r.s.pace?.[k]).filter(x => x != null))])),
  surprises: { unfairPer10km: per10(rows.reduce((a, r) => a + r.ev.filter(e => e.rec === 'surprise' && e.kind !== 'blind' && e.kind !== 'junction').length, 0), tot.km), assessed: rows.reduce((a, r) => a + (r.s.surprises?.assessed ?? 0), 0), worstG: Math.max(0, ...rows.map(r => r.s.surprises?.worstG ?? 0)) },
  workload: { reversalsPerKm: mean(rows.map(r => r.s.workload?.reversalsPerKm).filter(x => x != null)), brakesPerKm: mean(rows.map(r => r.s.workload?.brakesPerKm).filter(x => x != null)), nearLimitPct: mean(rows.map(r => r.s.workload?.nearLimitPct).filter(x => x != null)) },
}
const mach = rows.filter(r => r.s.machine).map(r => `${r.s.seed}: load ≤ ${r.s.machine.loadMax}, other harness ≤ ${r.s.machine.harnessMax}, other chrome ≤ ${r.s.machine.chromeMax}, other node ≤ ${r.s.machine.nodeMax}`)
if (mach.length) console.log(`machine (per-poll maxima): ${mach.join(' · ')}`)
const off = [...new Set(rows.flatMap(r => r.s.off ?? []))]
if (off.length) console.log(`\nrecorders off on some worlds: ${off.join(' · ')}`)
console.log(`\nall: ${merged.km} km at ${merged.meanKmh} km/h · per 10 km: ${Object.entries(merged.per10km).map(([k, v]) => `${k} ${v}`).join(' · ')} · world-signal damage ${merged.worldDamagePer10km} · tows ${merged.towsPer10km} · reseats ${merged.reseatsPer10km}`)
console.log(`perf (${solo.length} solo worlds): ${merged.perfSolo.fps} fps, p99 ${merged.perfSolo.p99} ms, ${merged.perfSolo.hitch100PerH} hitches ≥ 100 ms per hour`)
console.log(`grade: ${merged.grade.over12sPerKm} s/km over 12 %, steepest 200 m ${merged.grade.steepest200m} % · workload: ${merged.workload.reversalsPerKm} reversals/km, ${merged.workload.brakesPerKm} brakes/km, ${merged.workload.nearLimitPct} % near the grip limit`)
console.log(`pace, % of driving time held by: ${Object.entries(merged.pace).map(([k, v]) => `${k} ${v}`).join(' · ')} · surprises: ${merged.surprises.unfairPer10km} unfair per 10 km (of ${merged.surprises.assessed} bends), worst ${merged.surprises.worstG} g`)
if (args.includes('--json')) console.log(JSON.stringify(merged, null, 1))
