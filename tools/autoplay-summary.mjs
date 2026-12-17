// tools/autoplay-summary.mjs — FEAT-390: merge autoplay sessions (test/autoplay.mjs) into per-world and per-10-km rates.
//
//   node tools/autoplay-summary.mjs perf-runs/autoplay-*            every world under those folders
//   node tools/autoplay-summary.mjs perf-runs/autoplay-X/123 --json  one world, the merged table as JSON too
//
// A world folder is one with a summary.json (events.jsonl beside it). Rates are per 10 km driven. Perf is averaged over
// SOLO worlds only (a world run beside another harness shares the machine: its events count, its frame times do not).
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2), dirs = args.filter(a => !a.startsWith('--'))
const opt = k => { const a = args.find(x => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : null }
if (!dirs.length) { console.error('usage: node tools/autoplay-summary.mjs <autoplay folder | world folder>… [--json] [--compare=<older run folder>] [--report] [--audit=<rec.kind | kind>]'); process.exit(2) }
const load = (dirList) => {
  const worlds = []
  const walk = (d, depth = 0) => {
    if (existsSync(join(d, 'summary.json'))) { worlds.push(d); return }
    if (depth < 2) for (const f of readdirSync(d)) if (statSync(join(d, f)).isDirectory()) walk(join(d, f), depth + 1)
  }
  for (const d of dirList) walk(d)
  if (!worlds.length) { console.error('no summary.json under ' + dirList.join(' ')); process.exit(1) }
  return worlds.map(d => {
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
}
const rows = load(dirs)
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

// ── FEAT-393: the loop's three outputs ──────────────────────────────────────────────────────────────────────────────────
// time/par: the pooled ratios of every stretch (stretches.jsonl per world, else the worlds' own summary.timePar); null = an old
// run, recorded before the par recorder existed (never a zero).
const S_RANK = 0.652
const q = (a, p) => { const v = [...a].sort((x, y) => x - y); return v.length ? v[Math.min(v.length - 1, Math.floor(p * v.length))] : null }
const timePar = rs => {
  const ratios = rs.flatMap(r => existsSync(join(r.d, 'stretches.jsonl')) ? readFileSync(join(r.d, 'stretches.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).ratio) : [])
  if (ratios.length) return { n: ratios.length, median: +q(ratios, 0.5).toFixed(3), p10: +q(ratios, 0.1).toFixed(3), p90: +q(ratios, 0.9).toFixed(3), sShare: +(ratios.filter(x => x <= S_RANK).length / ratios.length).toFixed(3) }
  const t = rs.map(r => r.s.timePar).filter(Boolean)
  return t.length ? { n: t.reduce((a, x) => a + x.stretches, 0), median: mean(t.map(x => x.median)), p10: mean(t.map(x => x.p10)), p90: mean(t.map(x => x.p90)), sShare: mean(t.map(x => x.sShare)) } : null
}
const driverName = rs => [...new Set(rs.map(r => r.s.driver ? (r.s.driver.name === 'pace' ? `pace ×${r.s.driver.pace}` : `${r.s.driver.name} (skill ${r.s.driver.skill}, pace ${r.s.driver.pace})`) : r.s.pace != null && typeof r.s.pace === 'number' ? `pace ×${r.s.pace}` : '?'))].join(' + ')
const stats = rs => {
  const km = rs.reduce((a, r) => a + r.s.km, 0), driveS = rs.reduce((a, r) => a + (r.s.driveS ?? 0), 0)
  const n = {}; for (const r of rs) for (const e of r.ev) n[`${e.rec}.${e.kind}`] = (n[`${e.rec}.${e.kind}`] ?? 0) + 1
  return { driver: driverName(rs), worlds: rs.length, km: +km.toFixed(1), kmh: driveS ? +(km * 1000 / driveS * 3.6).toFixed(1) : null, tp: timePar(rs), n,
    tows: per10(rs.reduce((a, r) => a + (r.s.tows ?? 0), 0), km), reseats: per10(rs.reduce((a, r) => a + (r.s.reseats ?? 0), 0), km),
    off: per10(n['undrivable.offPavement'] ?? 0, km), per10: Object.fromEntries(Object.entries(n).map(([k, v]) => [k, per10(v, km)])) }
}

if (opt('compare')) {
  const A = stats(rows), B = stats(load([opt('compare')]))   // A = this run, B = the older one
  const d = (a, b) => a == null || b == null ? '–' : (a - b >= 0 ? '+' : '') + +(a - b).toFixed(2)
  console.log(`\ncompare: this ${dirs.join(' ')} (${A.driver}, ${A.worlds} world(s), ${A.km} km)  vs  older ${opt('compare')} (${B.driver}, ${B.worlds} world(s), ${B.km} km)`)
  console.log('metric'.padEnd(34) + 'this'.padStart(9) + 'older'.padStart(9) + 'delta'.padStart(9))
  const line = (name, a, b) => console.log(name.padEnd(34) + f(a, 9) + f(b, 9) + f(d(a, b), 9))
  line('km/h (driving)', A.kmh, B.kmh)
  if (!A.tp || !B.tp) console.log(`time/par: ${!A.tp ? 'this run has' : 'the older run has'} NO par data (recorded before the FEAT-393 par recorder)${A.tp || B.tp ? '; the other: median ' + (A.tp ?? B.tp).median + ', S-share ' + (A.tp ?? B.tp).sShare : ''}`)
  else for (const k of ['median', 'p10', 'p90', 'sShare']) line(`time/par ${k}`, A.tp[k], B.tp[k])
  line('tows per 10 km', A.tows, B.tows); line('reseats per 10 km', A.reseats, B.reseats); line('off-pavement per 10 km', A.off, B.off)
  console.log('events per 10 km, by kind:')
  for (const k of [...new Set([...Object.keys(A.per10), ...Object.keys(B.per10)])].sort()) line('  ' + k, A.per10[k] ?? 0, B.per10[k] ?? 0)
}

// The places the driver could not drive or drove badly through: every undrivable event, every unfair or blind surprise, and every
// damage line with the world signal. Ranked by what measures them (needG, dmg), else in the order they happened.
const isWorldEvent = e => e.rec === 'undrivable' || (e.rec === 'surprise' && e.kind !== 'junction') || (e.rec === 'damage' && e.world)
const rank = e => (e.needG ?? 0) * 10 + (e.dmg ?? 0) * 100
const paths = (r, e) => ({ capture: e.capture && typeof e.capture === 'string' ? join(r.d, e.capture) : null, shot: e.shot ? join(r.d, e.shot) : null, trail: typeof e.trail === 'string' ? join(r.d, 'trails', e.trail.replace(/^trails\//, '')) : null })
const place = (r, e) => ({ seed: r.s.seed, x: e.x, z: e.z, kind: `${e.rec}.${e.kind}`, km: e.km, ...paths(r, e), why: e.why ?? e.cause ?? e.shape ?? '' })

const auditKind = opt('audit')
if (auditKind) {
  const all = rows.flatMap(r => r.ev.filter(e => `${e.rec}.${e.kind}` === auditKind || e.kind === auditKind).map(e => ({ r, e })))
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]] }   // Fisher–Yates
  console.log(`\naudit ${auditKind}: ${Math.min(20, all.length)} of ${all.length} events, random. Mark each TRUE (it happened) or FALSE (a false alarm) against its screenshot / trail / capture.`)
  all.slice(0, 20).forEach(({ r, e }, i) => { const p = place(r, e); console.log(`${String(i + 1).padStart(2)}. seed ${p.seed} x ${p.x} z ${p.z} km ${p.km} ${p.kind} ${p.why}\n      shot ${p.shot ?? '–'}\n      trail ${p.trail ?? '–'}\n      capture ${p.capture ?? '–'}`) })
  if (!all.length) console.log('no events of that kind; kinds present: ' + kinds.join(' '))
}

if (args.includes('--report')) {
  const A = stats(rows), root = dirs.length === 1 ? dirs[0] : null
  if (!root) { console.error('--report needs ONE run folder'); process.exit(2) }
  const out = [`# Autoplay cycle report — ${root}`, '', `Generated by \`tools/autoplay-summary.mjs --report\` (FEAT-393). The numbers are filled in; the findings under each heading are for the cycle's author.`, '']
  out.push('## Driver', '', `- driver: ${A.driver} · ${A.worlds} world(s), ${A.km} km at ${A.kmh} km/h (driving)`,
    A.tp ? `- time/par over ${A.tp.n} stretches of 1 km: median ${A.tp.median}, p10 ${A.tp.p10}, p90 ${A.tp.p90}; at S (≤ ${S_RANK}): ${(A.tp.sShare * 100).toFixed(0)} % (DEC-685)` : '- time/par: NO par data in this run (recorded before the par recorder)',
    `- tows ${A.tows} · reseats ${A.reseats} · off-pavement ${A.off} per 10 km`,
    `- pace, % of driving time held by: ${Object.entries(merged.pace).map(([k, v]) => `${k} ${v}`).join(' · ')}`, '', 'Findings → FEAT-388 follow-ups:', '', '- ', '')
  out.push('## Logging', '', `- events per 10 km: ${Object.entries(A.per10).map(([k, v]) => `${k} ${v}`).join(' · ')}`,
    `- audit each kind with \`node tools/autoplay-summary.mjs ${root} --audit=<kind>\` (20 random events, mark true / false); kinds: ${kinds.join(' ')}`,
    '- recorders off on some worlds: ' + (off.join(' · ') || 'none'), '', 'False alarms and missed events → fixes in test/lib/autoplay-rec.mjs:', '', '- ', '')
  out.push('## World', '', 'Top 10 places per event kind (ranked by needG / damage, else the order they happened). Findings recur or are severe → the owner\'s world deep dive.', '')
  for (const k of kinds) {
    const evs = rows.flatMap(r => r.ev.filter(e => `${e.rec}.${e.kind}` === k && isWorldEvent(e)).map(e => ({ r, e }))).sort((a, b) => rank(b.e) - rank(a.e))
    if (!evs.length) continue
    out.push(`### ${k} (${evs.length})`, '', '| seed | x | z | kind | capture | screenshot |', '|---|---|---|---|---|---|')
    for (const { r, e } of evs.slice(0, 10)) { const p = place(r, e); out.push(`| ${p.seed} | ${p.x} | ${p.z} | ${p.kind} | ${p.capture ?? '–'} | ${p.shot ?? '–'} |`) }
    out.push('')
  }
  writeFileSync(join(root, 'REPORT.md'), out.join('\n'))
  console.log(`\nwrote ${join(root, 'REPORT.md')}`)
}
