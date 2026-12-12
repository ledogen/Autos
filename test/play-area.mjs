// GATE (run-all, HEAVY — test:all / desktop only, NEVER npm test): node test/play-area.mjs
//
// BUG-56 workstream D — CAN A STORY RUN START AT ALL?
//
// The owner's third bar, 2026-08-27: settings exist under which NO seed can start a story run, so
// prove a playable, fully connected area is generatable, and run that proof whenever terrain or
// router settings change. That is why this gate runs on settings changes and not on every commit:
// it is minutes per seed, because it routes 144 km2 of world.
//
// THE PLAY AREA, owner-specified: a 3x3 grid of SQUARE tiles 4000 m on a side. Nine regions,
// 12 km x 12 km, one per story region, roughly equal area each.
//
// FIVE FIXED SEEDS, fixed on purpose: a regression has to be attributable, and the numbers have to
// compare across commits. The world is infinite and procedural and there is no standard seed set,
// so these five are this gate's own instrument, nothing more.
//
// The checks live in src/world-validate.js, NOT here, because the game runs the identical routine
// on the player's own seed once at new-game (workstream C's reroll) and the two must not drift.
// GATING: zero condemned edges · zero node-pin violations. Pieces are REPORTED (BUG-85, 2026-10-15:
// a wall split never refuses a seed, so it does not fail this bar either).
// REPORTED: the grade histogram, the ladder rungs, and per-tile road length — a region with no
// road in it is a region with no missions, which is worth seeing even though it is not a failure.
// The square area and these reports live HERE, not in world-validate.js: the game builds only discs
// and never read them (QUAL-40 ROAD-02).

import * as THREE from 'three'
import { RoadSystem } from '../src/road.js'
import { parseWorldSeed } from '../src/seed.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { validateArea } from '../src/world-validate.js'

const STORY_TILE_M = 4000    // m — one tile of the gate's grid, square
const STORY_GRID   = 3       // 3x3 tiles => 12 km x 12 km, 144 km2
const HALF_EXTENT  = STORY_TILE_M * STORY_GRID / 2
// The square as a validateArea area (see discArea in world-validate.js for the shape).
const gridArea = {
  pieceInset: 0,
  within(c, inset) {
    const h = Math.max(0, HALF_EXTENT - inset)
    return (p) => Math.abs(p.x - c.x) <= h && Math.abs(p.z - c.z) <= h
  },
}

// The runs with a point in the square — the same set validateArea counts.
function areaRuns(road, c) {
  const inArea = gridArea.within(c, 0), runs = []
  for (const [, e] of road._network) {
    if (!e.cellA || !e.cellB || !(e.points?.length > 1)) continue
    if (e.points.some(inArea)) runs.push(e)
  }
  return runs
}

// Grade histogram, REPORT ONLY: |Δy| over a 20 m chord every 4 m of every run.
function gradeReport(road, runs) {
  const STEP = 4, HALF = 10
  const g = { n: 0, over20: 0, over24: 0, over30: 0, worst: 0 }
  for (const e of runs) {
    const cum = e.polyCum, pts = e.points, L = cum[cum.length - 1]
    const yAt = (s) => {
      if (s <= 0) return pts[0].y
      if (s >= L) return pts[pts.length - 1].y
      let lo = 0, hi = cum.length - 1
      while (lo + 1 < hi) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m }
      const u = (s - cum[lo]) / Math.max(1e-9, cum[lo + 1] - cum[lo])
      return pts[lo].y + (pts[lo + 1].y - pts[lo].y) * u
    }
    for (let s = 0; s <= L; s += STEP) {
      const a = Math.max(0, s - HALF), b = Math.min(L, s + HALF)
      if (b - a < 1e-6) continue
      const gr = Math.abs(yAt(b) - yAt(a)) / (b - a)
      g.n++
      if (gr > 0.20) g.over20++
      if (gr > 0.24) g.over24++
      if (gr > 0.30) g.over30++
      if (gr > g.worst) g.worst = gr
    }
  }
  const rung = road._v2Rung || [0, 0, 0, 0], n = Math.max(1, g.n)
  return { over20: g.over20 / n, over24: g.over24 / n, over30: g.over30 / n, worst: g.worst,
           rungCap: rung[0], rungFine: rung[1], rungRelief: rung[2], rungCeiling: rung[3],
           reroutes: road._v2Reroutes || 0 }
}

// Per-tile road km: a region with no road in it is a region with no missions.
function tileReport(runs) {
  const tiles = []
  for (let tz = 0; tz < STORY_GRID; tz++) for (let tx = 0; tx < STORY_GRID; tx++) {
    const cx = CENTRE.x + (tx - (STORY_GRID - 1) / 2) * STORY_TILE_M
    const cz = CENTRE.z + (tz - (STORY_GRID - 1) / 2) * STORY_TILE_M
    const h = STORY_TILE_M / 2
    let km = 0
    for (const e of runs) {
      const cum = e.polyCum
      for (let i = 1; i < e.points.length; i++) {
        const p = e.points[i]
        if (Math.abs(p.x - cx) <= h && Math.abs(p.z - cz) <= h) km += (cum[i] - cum[i - 1]) / 1000
      }
    }
    tiles.push({ tx, tz, cx, cz, km })
  }
  return tiles
}

const argv = process.argv.slice(2)
const VERBOSE = argv.includes('--verbose')
const ONLY = (argv.find((a) => a.startsWith('--seed=')) || '').split('=')[1]

const SEEDS = ['6', '3', '7', '20', '11']
const CENTRE = { x: 0, z: 0 }

let fails = 0
console.log(`play-area: ${STORY_GRID}x${STORY_GRID} tiles of ${STORY_TILE_M} m ` +
            `= ${(STORY_GRID * STORY_TILE_M / 1000).toFixed(0)} km square, ` +
            `${((STORY_GRID * STORY_TILE_M / 1000) ** 2).toFixed(0)} km2 · ${SEEDS.length} fixed seeds\n`)

for (const seed of SEEDS) {
  if (ONLY && seed !== ONLY) continue
  const t0 = Date.now()
  const road = new RoadSystem(parseWorldSeed(seed), P)
  road.setRadius(HALF_EXTENT * Math.SQRT2)   // the square's circumradius
  road.update(new THREE.Vector3(CENTRE.x, 0, CENTRE.z))
  const r = validateArea(road, CENTRE, gridArea, P)
  const runs = areaRuns(road, CENTRE)
  r.grade = gradeReport(road, runs)
  r.tiles = tileReport(runs)
  const secs = ((Date.now() - t0) / 1000).toFixed(0)

  const pc = (v) => `${(100 * v).toFixed(2)} %`
  let head = `seed ${seed.padEnd(4)} ${String(r.runs).padStart(4)} runs · ${r.km.toFixed(0).padStart(4)} km · ` +
               `components ${r.components} · condemned ${r.condemned.length} · unpinned ${r.unpinned.length} · ${secs}s` +
               (r.rimIslands ? `  (+${r.rimIslands} rim island${r.rimIslands === 1 ? '' : 's'} not counted)` : '')
  if (r.stranded.length) head += `  · stranded ${r.stranded.map((q) => `${q.km.toFixed(1)} km @ ${q.nearest.toFixed(0)} m`).join(', ')} (report only, BUG-85)`
  if (r.ok) console.log(`  ok   ${head}`)
  else { fails++; console.log(`  FAIL ${head}`) }

  console.log(`         grade — over 20 %: ${pc(r.grade.over20)} · over 24 %: ${pc(r.grade.over24)} · ` +
              `over 30 %: ${pc(r.grade.over30)} · worst ${(100 * r.grade.worst).toFixed(0)} %`)
  console.log(`         rungs — cap ${r.grade.rungCap} · fine ${r.grade.rungFine} · relief ${r.grade.rungRelief} · ` +
              `ceiling ${r.grade.rungCeiling} · re-routed ${r.grade.reroutes}`)
  const empty = r.tiles.filter((t) => t.km < 1)
  console.log(`         tiles — road km per region: ${r.tiles.map((t) => t.km.toFixed(0)).join(' ')}` +
              (empty.length ? `   (${empty.length} with under 1 km)` : ''))
  if (!r.ok || VERBOSE) {
    for (const c of r.condemned.slice(0, 8)) console.log(`         CONDEMNED ${c}`)
    for (const u of r.unpinned.slice(0, 8)) console.log(`         UNPINNED  node ${u.node} spread ${u.spread.toFixed(1)} m`)
  }
}

if (fails) {
  console.log(`\nFAIL — ${fails}/${SEEDS.length} seeds cannot start a story run (BUG-56 D)`)
  process.exit(1)
}
console.log(`\nPASS — every fixed seed generates a fully-solved ${(STORY_GRID * STORY_TILE_M / 1000).toFixed(0)} km play area`)
