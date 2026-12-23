// test/world-sweep.mjs — many random seeds, one question each: would this story world break a player's run?
// Rainy-day tool, NOT a gate. Pure node, no browser, no dependency; Windows and macOS.
//
//   node test/world-sweep.mjs --seeds=300 --out=sweep.jsonl          300 random seeds (printed), cores − 2 at a time
//   node test/world-sweep.mjs --from-file=seeds.txt | --seed=<s>     a list (one seed per line) | one seed
//     --jobs=K       worker processes (one process per seed, so a crash or a hang costs that seed alone)
//     --timeout=20   minutes before a seed is stopped and recorded as `sweep: timeout`
//
// --out is APPENDED to, one JSON line per finished seed: { seed, played, rerolls, ms, buildMs, ok, fails: [{check, detail}], info }.
// `played` is the world the player really gets: a seed the game refuses (validateArea, or no boss road: main.js
// onSeedRejected) is swapped for rerollSeed's, as the game does; only four refusals in a row is a failure.
//
// Two halves, one road build per seed:
//   GATES  the story gates that take a seed, run as they are (GATES below), their FAIL lines collected (`<gate>: <label>`).
//   WORLD  the region built in main.js onRegionLive's order (POIs → boss world → route houses → board → camp zones), then
//          the checks named `world: …` below, which no gate makes for an arbitrary seed.
// A gate's "the ruler sees the bug" self-test judges the gate, not the seed, and is left out.
import { spawn } from 'node:child_process'
import { appendFileSync, readFileSync, writeSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import { parseWorldSeed, rerollSeed } from '../src/seed.js'

const arg = (k) => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3)
if (arg('one') != null) await child(arg('one')); else await sweep()

// ── the parent: a pool of one-seed processes ────────────────────────────────────────────────────────────────────────
async function sweep () {
  const num = (k, d) => { const v = arg(k) == null ? d : +arg(k); if (!(v > 0)) { console.error(`--${k} wants a number above 0`); process.exit(2) } return v }
  const rand = () => String((Math.random() * 0x100000000) >>> 0)   // main.js _resolveSeed's blank seed
  const seeds = arg('seed') != null ? [arg('seed')]
    : arg('from-file') != null ? readFileSync(arg('from-file'), 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
      : Array.from({ length: Math.floor(num('seeds', 12)) }, rand)
  const jobs = Math.max(1, Math.floor(num('jobs', Math.max(1, availableParallelism() - 2)))), limitMs = num('timeout', 20) * 60000, out = arg('out')
  if (out) appendFileSync(out, '')   // a bad path fails now, not after the first seed
  console.log(`world-sweep: ${seeds.length} seeds, ${jobs} at a time${out ? ` → ${out}` : ''}\n${seeds.join(' ')}\n`)
  const recs = [], queue = [...seeds], t0 = Date.now()
  const one = (seed) => new Promise(res => {
    const t = Date.now(), p = spawn(process.execPath, [fileURLToPath(import.meta.url), `--one=${seed}`], { stdio: ['ignore', 'pipe', 'pipe'] })
    let so = '', se = '', late = false
    p.stdout.on('data', d => { so += d }); p.stderr.on('data', d => { se = (se + d).slice(-4000) })
    const timer = setTimeout(() => { late = true; p.kill() }, limitMs)
    p.on('error', e => { se += e.message })
    p.on('close', code => {
      clearTimeout(timer)
      let rec = null
      try { rec = JSON.parse(so.trim().split('\n').at(-1)) } catch { /* no record: made below */ }
      rec ??= { seed, ok: false, fails: [{ check: late ? 'sweep: timeout' : 'sweep: crashed', detail: late ? `over ${limitMs / 60000} min` : `exit ${code}: ${se.trim().slice(-600)}` }] }
      rec.ms = Date.now() - t
      recs.push(rec)
      if (out) appendFileSync(out, JSON.stringify(rec) + '\n')
      console.log(`[${recs.length}/${seeds.length}] ${seed}${rec.rerolls ? ` → ${rec.played}` : ''}  ${(rec.ms / 1000).toFixed(0)} s  ${rec.ok ? 'ok' : rec.fails.map(f => `${f.check} (${f.detail})`).join(' | ').slice(0, 400)}`)
      res()
    })
  })
  await Promise.all(Array.from({ length: Math.min(jobs, seeds.length) }, async () => { while (queue.length) await one(queue.shift()) }))
  const by = new Map()
  for (const r of recs) for (const c of new Set(r.fails.map(f => f.check))) by.set(c, [...(by.get(c) ?? []), r.seed])
  const sec = recs.map(r => r.ms / 1000).sort((a, b) => a - b)
  console.log(`\n${recs.length} seeds, ${recs.filter(r => r.ok).length} clean, ${recs.filter(r => r.rerolls).length} re-rolled by the game · s per seed: median ${sec[sec.length >> 1]?.toFixed(0)}, worst ${sec.at(-1)?.toFixed(0)} · ${((Date.now() - t0) / 60000).toFixed(1)} min`)
  for (const [c, s] of [...by].sort((a, b) => b[1].length - a[1].length)) console.log(`  ${String(s.length).padStart(4)}  ${c}\n        ${s.slice(0, 5).join(' ')}`)
  if (!by.size) console.log('  no check failed')
}

// ── the child: one seed, one JSON line on stdout ────────────────────────────────────────────────────────────────────
async function child (asked) {
  const exit = process.exit, argv = process.argv
  const fails = [], lines = []
  let info = {}
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) console[k] = (...a) => { lines.push(a.map(String).join(' ')) }
  const fail = (check, detail = '') => { fails.push({ check, detail: String(detail).slice(0, 500) }) }

  // [file, its seed argument, true for a FAIL line that is no fault of the world a player gets]. camp-reach first: it
  // reads the road half only. expedition-camp's requisition checks are dropped: a run with a boss road never opens the
  // requisition (main.js, FEAT-326 slice 5), and a seed without one is refused. Its striped-face check too: a row on a road
  // running along the wall failed at 3° past square (2809057952), a look.
  const GATES = [
    ['camp-reach', s => `--seeds=${s}`],
    ['poi-headroom', s => `--seed=${s}`],
    ['poi-driveway', s => `--seed=${s}`],
    ['landing-clear', s => s, l => /^the ruler sees/.test(l)],
    ['story-start-clear', s => s],
    ['expedition-camp', s => s, l => /\blines?\b|requisition|the band|striped face/.test(l.split('  ')[0])],
  ]
  const runGate = async ([name, args, skip], s) => {
    lines.length = 0
    let code = 0
    process.argv = [argv[0], name, args(s)]
    process.exit = (c = 0) => { throw { gateExit: c } }   // ends the gate, not the seed (story-region-gates.mjs)
    try { await import(`./${name}.mjs?seed=${s}`) } catch (e) {
      if (e?.gateExit === undefined) fail(`${name}: threw`, e?.stack ?? e); else code = e.gateExit
    } finally { process.exit = exit; process.argv = argv }
    const bad = lines.map(l => /^\s*(?:\[FAIL\]\s*|FAIL (?=seed ))(.*)$/.exec(l)?.[1]).filter(Boolean)
    for (const l of bad) {
      if (skip?.(l)) continue
      // The label without its numbers, brackets and detail, so one check has one name over all seeds.
      const drive = name === 'poi-driveway' && /^seed \S+ .*?: (.*)$/.exec(l)
      const label = (drive ? drive[1] : l.split('  ')[0]).replace(/\([^)]*\)/g, '').replace(/[-−]?\d+(\.\d+)?/g, '#').replace(/\s+/g, ' ').trim()
      fail(`${name}: ${label}`, l)
    }
    if (code && !bad.length) fail(`${name}: exit ${code}`, lines.slice(-3).join(' / '))
  }

  const { shareRegions, buildRoadRegion } = await import('./lib/story-region.mjs')
  shareRegions()
  // The parsed number, as text: the same world (parseWorldSeed), and no gate's own argument syntax can trip on it.
  let s = String(parseWorldSeed(asked)), rerolls = 0, buildMs = 0
  const refusals = []
  for (; ; rerolls++, s = rerollSeed(s)) {
    fails.length = 0; info = {}
    let refused = null
    try {
      const t = Date.now(), reg = buildRoadRegion(s)
      buildMs = Date.now() - t
      if (!Number.isFinite(reg.C.x)) fail('world: the spawn finds a road', 'no road within the probe')
      else if (!reg.rep.playable) refused = `components ${reg.rep.components}, condemned ${reg.rep.condemned.length}`
      else {
        for (const g of GATES) await runGate(g, s)
        refused = await worldChecks(reg, { fail, info })
      }
    } catch (e) { fail('world: generation throws', e?.stack ?? e) }
    if (!refused) break
    refusals.push(`${s}: ${refused}`)
    if (rerolls === 3) { fails.length = 0; fail('world: the game accepts the seed or one of its three re-rolls', refusals.join('; ')); break }   // main.js SEED_REROLLS
  }
  if (refusals.length) info.refused = refusals
  writeSync(1, '\n' + JSON.stringify({ seed: asked, played: s, rerolls, buildMs, ok: !fails.length, fails, info }) + '\n')
  exit(0)
}

/** The world as main.js onRegionLive builds it, and the checks no gate makes per seed. Returns why the game refuses it, or null. */
async function worldChecks ({ seed, C, road, rep }, { fail, info }) {
  const { RANGER_PARAMS: P } = await import('../data/ranger.js')
  const { SOURCES, BONUS_LEG_MIN_M } = await import('../data/offers.js')
  const { WaterSystem } = await import('../src/water.js')
  const { PoiSystem, POI_PARAMS, POI_ROSTER, dropZoneWorld } = await import('../src/poi.js')
  const { MissionSystem, REGION_MARGIN, buildGraphAdj, graphDijkstra } = await import('../src/mission.js')
  const { OfferBoard } = await import('../src/offer-board.js')
  const { CampSystem } = await import('../src/camp.js')
  const { REGION_RADIUS_M: R } = await import('../src/story.js')
  const { buildBossWorld } = await import('../src/boss-slide.js')
  const { planTour, customersForTier, PAPER_PARAMS } = await import('../src/paper-route.js')
  const { mulberry32 } = await import('../src/seed.js')
  const { makeTerrainHeadless } = await import('./lib/terrain-headless.mjs')
  const GAL_PER_KM = 0.29   // test/budget-recount.mjs ASSUME.galPerKm: 15 mpg × fuelBurnScale 7
  // The deck's hard ceiling is 38 % (DEC-409) and the owner left the known stretches near it (DEC-697), so only past it is
  // a fault; the 2 % is this chord's play. info.steepestPct has every seed's worst.
  const STEEP = 0.40
  // Demolition comes at ~3.2 jobs a seed in five days, so chance alone leaves about 1 seed in 25 with none by then (6 of 300);
  // in 15 days it is under 1 in 10,000, so a family still missing there is not on the board at all.
  const FAMILY_DAYS = 15, NO_ROUTE_MAX = 0.05

  const at = (p) => `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`
  const inWall = (p) => Math.hypot(p.x - C.x, p.z - C.z) <= R - REGION_MARGIN
  const group = (name, fn) => { try { fn() } catch (e) { fail(`world: ${name} throws`, e?.stack ?? e) } }   // one broken group hides no other
  // Water and the stream carve, wired as main.js wires them (test/pad-wall-census.mjs's copy).
  const water = new WaterSystem(seed, P, makeTerrainHeadless(seed, P, null).rawHeightWorld)
  const k = water.k, reach = k.streamWidth * Math.max(k.widthFlatScale ?? 1, 1) + k.streamBankWidth
  const terrain = makeTerrainHeadless(seed, P, road, {
    streamsNear: (x0, z0, x1, z1) => water.streamsInBBox(x0, z0, x1, z1), maxReach: () => reach,
    sampleAt: (x, z, st, raw) => water.streamCarveSample(x, z, st ?? water.streamsInBBox(x - 512, z - 512, x + 512, z + 512), raw),
  })
  const poi = new PoiSystem({ getRoad: () => road, getWater: () => water, getTerrain: () => terrain, getSeed: () => seed, getParams: () => P })
  poi.build(C, R, rep.mainNodes)

  group('road', () => {   // the region's own roads, before the boss world adds its own
    const nan = [], wet = [], steep = []
    for (const [key, e] of road._network) {
      if (!(e.points?.length > 1) || !e.points.some(inWall)) continue
      const L = e.polyCum.at(-1), o = e.arcOrigin ?? 0, y = (d) => road.runProfile(d - o, key).gradeY
      const bore = (d) => (e.tunnelSpans ?? []).some(t => d >= t.s0 - 5 && d <= t.s1 + 5)
      if (!Number.isFinite(L) || !e.points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))) { nan.push(key); continue }
      let g = 0, gAt = 0, w = 0, wAt = 0, bad = false
      for (let d = 0; d <= L && !bad; d += 5) {
        const p = road.runPointAt(key, d), h = y(d)
        if (!Number.isFinite(h)) { bad = true; break }
        if (!inWall(p)) continue
        if (d + 10 <= L) { const q = Math.abs(y(d + 10) - h) / 10; if (q > g) { g = q; gAt = d } }
        if (!bore(d)) { const deep = water.waterSurfaceY(p.x, p.z) - h; if (deep > w) { w = deep; wAt = d } }
      }
      if (bad) nan.push(key)
      if (w > 0) wet.push(`${at(road.runPointAt(key, wAt))} ${w.toFixed(2)} m deep`)
      if (g > STEEP) steep.push(`${at(road.runPointAt(key, gAt))} ${(g * 100).toFixed(0)} %`)
      info.steepestPct = Math.max(info.steepestPct ?? 0, +(g * 100).toFixed(1))
    }
    if (nan.length) fail('world: every road is finite numbers', nan.join(', '))
    if (wet.length) fail('world: no road runs under pond water', wet.join(', '))
    if (steep.length) fail('world: no 10 m of road is past the 38 % grade ceiling', steep.join(', '))
  })

  // main.js _buildBossWorld: no camp leg or no boss road refuses the seed. A throw here ends the seed (generation throws).
  const isWet = (x, z) => { const h = water.streamChannelAt(x, z); return !!(h?.inChannel || h?.inBank) || !!water.isRoadNoGo(x, z) }
  const bw = buildBossWorld({ road, pois: poi, center: C, R, nodes: rep.mainNodes, isWet, rawH: terrain.rawHeightWorld, heightAt: terrain.analyticHeight })
  if (!bw?.leg || !bw.boss) return 'no boss road'
  poi.buildHouses(C, R, rep.mainNodes)

  const list = poi.list(), of = (t) => list.filter(q => q.type === t), joint = of('foodVendor')[0], final = of('expeditionCamp')[0]
  group('place', () => {
    const missing = [...new Set([...POI_ROSTER.map(r => r.type), 'expeditionCamp'])].filter(t => !of(t).length)
    if (missing.length) fail('world: every kind of place exists', missing.join(', '))
    // story-poi.mjs § 5's reject rules, which that gate holds on seed 6 only.
    const wet = [], cut = []
    for (const q of list) {
      if (water.isRoadNoGo(q.x, q.z) || water.streamChannelAt(q.x, q.z)?.inChannel) wet.push(`${q.type} ${at(q)}`)
      const cap = (q.setback ?? 0) > 0 ? POI_PARAMS.poiSetbackMaxCutFill : POI_PARAMS.poiMaxCutFill
      if (q.type !== 'cutOffParty' && q.cut > cap + 1e-9) cut.push(`${q.type} ${at(q)} ${q.cut.toFixed(1)} m > ${cap} m`)
    }
    if (wet.length) fail('world: no place stands in water', wet.join(', '))
    if (cut.length) fail('world: every pad is inside its earthwork limit', cut.join(', '))
  })

  const region = { x: C.x, z: C.z, r: R, nodes: rep.mainNodes }
  const ms = new MissionSystem({ getRoad: () => road, getCar: () => C, getSeed: () => seed, getRegion: () => region, teleport () {}, setMapOpen () {}, onChange () {} })
  group('reach', () => {
    if (!joint) return   // reported above
    const lost = []
    let pump = Infinity
    // The boss world puts the camp and the cut-off party outside the wall the job planner stops at, so those two are
    // sought over every road there is.
    const { adj } = buildGraphAdj(road.networkGraph()), key = road.networkGraph().key
    const { dist } = graphDijkstra(adj, key(joint.aId))
    for (const q of list) {
      if (q === joint) continue
      if (q === final || q.type === 'cutOffParty') {
        if (!dist.has(key(q.aId)) && !dist.has(key(q.bId))) lost.push(`${q.type} ${at(q)}`)
        continue
      }
      // An any-length drive from the start, the planner's own (test/tutorial-seed.mjs's `to`).
      const m = ms.planOffer(joint, { rng: mulberry32(1), dest: { kind: 'poi', pois: [q], strict: true, anyLeg: true, nearest: true } })
      if (!m || !Number.isFinite(m.distance) || !Number.isFinite(m.par)) { lost.push(`${q.type} ${at(q)}`); continue }
      if (q.pumpZones?.length) pump = Math.min(pump, m.distance / 1000)
    }
    if (lost.length) fail('world: every place is reachable by road from the start', lost.join(', '))
    const range = P.fuelTankGal * P.fuelStartFrac / GAL_PER_KM
    if (!(pump <= range)) fail('world: a pump is inside the starting fuel\'s range', `${pump.toFixed(1)} km > ${range.toFixed(0)} km`)
    info.pumpKm = +pump.toFixed(2)
  })

  group('jobs', () => {
    const board = new OfferBoard({ seed, pois: list, nowH: 6 })
    // main.js _planOne: the route and its floor.
    const plan = (o) => board.planDistinct(o, (x, exclude) => ms.planOffer(list.find(q => q.id === x.poiId),
      { rng: board.routeRng(x), dest: board.destWish(x, list, exclude), minM: board.spec(x).bonus ? BONUS_LEG_MIN_M : 0 }))
    const got = {}, noRoute = [], badPar = [], seen = new Set()
    const families = [...new Set(list.flatMap(q => SOURCES[q.type]?.families ?? []))].filter(f => f !== 'papers'), missing = () => families.filter(f => !got[f])
    // Five days of every offer; past them, up to FAMILY_DAYS, only the offers of a family not yet seen.
    for (let t = 6; t < 6 + 24 * 5 || (missing().length && t < 6 + 24 * FAMILY_DAYS); t += 4) for (const id of board.sources()) for (const o of board.offers(id, t)) {
      if (seen.has(o.id) || board.spec(o).family === 'papers' || (t >= 6 + 24 * 5 && !missing().includes(board.spec(o).family))) continue
      seen.add(o.id)
      const m = plan(o), sp = board.spec(o), what = `${list.find(q => q.id === id).type} ${sp.thingId}`   // spec after plan: BUG-88 may cycle the thing
      if (!m) noRoute.push(what)
      else if (!(m.par > 0 && m.par < Infinity && m.distance > 0)) badPar.push(`${what} par ${m.par}`)
      else got[sp.family] = (got[sp.family] ?? 0) + 1
    }
    info.jobs = got; info.noRoute = `${noRoute.length}/${seen.size}`
    if (missing().length) fail(`world: every job family is on the board within ${FAMILY_DAYS} days`, missing().join(', '))
    // An offer with no route is HIDDEN, never shown (main.js _takeableOffers, held by test/run-lifecycle.mjs), so one is no
    // fault: 12 of 38,838 on 300 seeds, all a stranded motorist's or a doctor's short-range jobs. Many would empty the board.
    if (noRoute.length > NO_ROUTE_MAX * seen.size) fail(`world: at most ${100 * NO_ROUTE_MAX} % of the board's jobs have no route`, `${noRoute.length} of ${seen.size}: ${[...new Set(noRoute)].join(', ')}`)
    if (badPar.length) fail('world: every job has a finite par', badPar.join(', '))
  })

  group('paper round', () => {
    const larry = of('larrysHouse')[0]
    if (!larry) return   // reported above
    const bad = PAPER_PARAMS.tiers.map((_, i) => i).filter(i => !(planTour(road, larry, poi.customers(i), customersForTier(i), region, REGION_MARGIN)?.par > 0))
    if (bad.length) fail('world: Larry\'s paper round plans at every size', `sizes ${bad.map(i => customersForTier(i)).join(', ')}`)
  })

  group('camping', () => {
    const mom = of('momsHouse')[0]
    const camp = new CampSystem({ getRoad: () => road, getSeed: () => seed, getParams: () => P, getTerrain: () => terrain, getWater: () => water, treesNear: () => 0 })
    camp.build(C, R, mom?.park ? dropZoneWorld(mom, mom.park) : null)
    const zones = camp.growAreas(rep.mainNodes, inWall)
    // The game's own site search (evaluate) from every fourth point of each zone's road; the first flat site settles a zone.
    const flat = zones.filter(z => z.lines.some(l => l.some((p, i) => i % 4 === 0 && camp.evaluate(p.x, p.z).flat)))
    info.campZones = `${flat.length}/${zones.length} with flat ground`
    if (!flat.length) fail('world: a camp zone has flat ground for a camp', `${zones.length} zones, none`)
  })
  return null
}
