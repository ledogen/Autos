// test/rank-timer.mjs — FEAT-87 live rank timer gate.
//
// Pins the math behind the in-run rank bar (src/rank-timer.js) and the two presentation rules
// that are BINDING on it (DESIGN.md SM-INV-3 as amended 2026-08-17; FEAT-87 rulings 2026-09-25):
//
//   1. The band line-up IS the contract: S·A·B·C·D contiguous from 0, each line at the FROZEN
//      threshold × par (so the bar and gradeRun can never disagree about where a letter lapses),
//      D open-ended, degenerate par → no layout.
//   2. The offer's gate maps to the line where that letter LAPSES (gate X earned at X-or-better,
//      economy.js bonusEarned): S→S/A, A→A/B, B→B/C, C→C/D; no gate → no marker; D never a gate.
//   3. The beats fire ONCE, on the crossing step — the bonus gate ("bonus lost") and the C/D line
//      ("too slow") — whatever the step size, and never when the clock stands still.
//   6. tapeX (FEAT-342, DEC-555): the scrollers' shared geometry — equal cells, piecewise linear, the open last cell stops mid-cell.
//   4. NO DIGITS ON THE SURFACE. The DOM driver in main.js never calls formatTime and never
//      writes a time string — the module hands out seconds for the strip's geometry only.
//   5. rank-timer.js imports nothing (pure; headless by construction).
//
// Pure node: no THREE, no worldgen, no DOM.
import { RANK_ORDER, RANK_TIMER_PARAMS, rankBarMode, deedPips, pipCells, pipLayout, rankTimerLayout, rankTimerFrame, tapeX, heartbeatStep } from '../src/rank-timer.js'
import { computePar, gradeRun, RANK_THRESHOLDS_DEFAULT } from '../src/par.js'
import { bonusEarned, EconomySystem, splitPayout, deedsFor, dockLines } from '../src/economy.js'
import { MissionSystem } from '../src/mission.js'
import { sitePar } from '../src/demolition.js'
import { readFileSync } from 'node:fs'

let fails = 0
const check = (label, ok, detail = '') => {
  console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
  if (!ok) fails++
}
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps
const P = RANK_TIMER_PARAMS
const T = RANK_THRESHOLDS_DEFAULT
const PAR = 180   // the measured day-1 average (economy.js)

// ── 1. the line-up is the contract ───────────────────────────────────────────────────────────
{
  const L = rankTimerLayout(PAR, T, null)
  check('bands run S→D in order', L.bands.map(b => b.letter).join('') === RANK_ORDER.join('') && RANK_ORDER.join('') === 'SABCD')
  check('bands are contiguous from 0', L.bands[0].t0 === 0 && L.bands.every((b, i) => i === 0 || near(b.t0, L.bands[i - 1].t1)))
  check('each line sits at threshold × par',
    near(L.bands[0].t1, T.S * PAR) && near(L.bands[1].t1, T.A * PAR) && near(L.bands[2].t1, T.B * PAR) && near(L.bands[3].t1, T.C * PAR))
  check('D is open-ended', L.bands[4].t1 === Infinity)
  check('the C/D line is par itself (C === 1.0, economy gate)', near(L.slowT, PAR))
  // The bar's letter and gradeRun's letter agree at every second — the one thing that must never drift.
  let agree = true
  for (let e = 0; e <= 1.3 * PAR; e += 0.25) {
    const f = rankTimerFrame(L, e, e - 0.25)
    if (f.letter !== gradeRun(e, PAR, T).letter) { agree = false; break }
  }
  check('band under the pointer === gradeRun letter at every quarter-second', agree)
  // Frozen thresholds, not the day-1 default: a tighter late-day contract moves the lines.
  const tight = { S: 0.70, A: 0.74, B: 0.78, C: 1.00 }
  const Lt = rankTimerLayout(PAR, tight, null)
  check('uses the thresholds handed in (frozen at accept), not the default', near(Lt.bands[0].t1, 0.70 * PAR) && near(Lt.bands[2].t1, 0.78 * PAR))
  check('degenerate par → null layout', rankTimerLayout(0, T) === null && rankTimerLayout(NaN, T) === null && rankTimerLayout(-5, T) === null)
  check('missing thresholds → null layout', rankTimerLayout(PAR, null) === null)
  check('null layout → hidden frame', !rankTimerFrame(null, 10, 9).shown)
}

// ── 2. the gate marks where that letter lapses ───────────────────────────────────────────────
{
  for (const g of ['S', 'A', 'B', 'C']) {
    const L = rankTimerLayout(PAR, T, g)
    check(`gate ${g} sits at the ${g} band's end`, near(L.gateT, T[g] * PAR))
    // Just before the line the letter still earns the bonus; just after it does not.
    const before = gradeRun(L.gateT - 0.01, PAR, T).letter, after = gradeRun(L.gateT + 0.01, PAR, T).letter
    check(`gate ${g}: bonus earned just before the marker, lost just after (bonusEarned)`, bonusEarned(before, g) && !bonusEarned(after, g))
  }
  check('no gate → no marker', rankTimerLayout(PAR, T, null).gateT === null && rankTimerLayout(PAR, T).gateT === null)
  check('D is never a gate → no marker', rankTimerLayout(PAR, T, 'D').gateT === null)
}

// ── 3b. not on screen until it matters (owner, 2026-10-01) ───────────────────────────────────
{
  const L = rankTimerLayout(PAR, T, 'S')
  const sLine = T.S * PAR
  check('hidden at the start of the job', !rankTimerFrame(L, 0, 0).shown)
  check('hidden just further than appearS from the S/A line', !rankTimerFrame(L, sLine - P.appearS - 0.01, 0).shown)
  check('shown exactly appearS before the S/A line', rankTimerFrame(L, sLine - P.appearS, 0).shown)
  check('…and stays shown through A, C and D to the end of the job',
    rankTimerFrame(L, sLine + 1, sLine).shown && rankTimerFrame(L, PAR - 1, PAR - 2).shown && rankTimerFrame(L, 3 * PAR, 3 * PAR - 1).shown)
  check('a job whose S band is shorter than appearS shows from the start', rankTimerFrame(rankTimerLayout(15, T, null), 0, 0).shown)
}

// ── 4. the beats fire once, on the crossing step ─────────────────────────────────────────────
{
  const L = rankTimerLayout(PAR, T, 'A')
  for (const dt of [1 / 60, 0.25, 3]) {
    let lost = 0, slow = 0, prev = 0
    for (let e = dt; e <= 1.5 * PAR; e += dt) {
      const f = rankTimerFrame(L, e, prev)
      lost += f.lost ? 1 : 0; slow += f.slow ? 1 : 0
      prev = e
    }
    check(`sweep at dt=${dt}s: "bonus lost" fires exactly once`, lost === 1, `fired ${lost}×`)
    check(`sweep at dt=${dt}s: "too slow" fires exactly once`, slow === 1, `fired ${slow}×`)
  }
  const f0 = rankTimerFrame(L, L.gateT + 1, L.gateT + 1)
  check('a standing clock (prev === elapsed) never fires a beat', !f0.lost && !f0.slow)
  const fx = rankTimerFrame(L, L.gateT, L.gateT - 0.1)
  check('landing exactly on the line is NOT a crossing — on the line is still the better letter (gradeRun <=)', !fx.lost && fx.letter === 'A')
  const fy = rankTimerFrame(L, L.gateT + 1e-9, L.gateT)
  check('…and the first step past it is', fy.lost && fy.letter === 'B')
  const Lno = rankTimerLayout(PAR, T, null)
  let lostNo = 0
  for (let e = 1; e <= 1.5 * PAR; e += 1) lostNo += rankTimerFrame(Lno, e, e - 1).lost ? 1 : 0
  check('no gate → "bonus lost" never fires', lostNo === 0)
  // Gate C coincides with the C/D line: both beats fire on the same step (the driver shows one
  // word; "bonus lost" wins — see main.js).
  const Lc = rankTimerLayout(PAR, T, 'C')
  const fc = rankTimerFrame(Lc, PAR + 0.01, PAR)
  check('gate C: the bonus and the slow beat land on the same step', fc.lost && fc.slow)
}

// ── 5. tapeX: the scrollers' shared geometry ─────────────────────────────────────────────────
{
  const B = [0, 10, 30, 40, 100], W = 80   // four cells; the last is open-ended
  check('tapeX: before the start and at it is the left edge', tapeX(-5, B, W) === 0 && tapeX(0, B, W) === 0)
  check('tapeX: each boundary lands on a cell edge', tapeX(10, B, W) === W && tapeX(30, B, W) === 2 * W && tapeX(40, B, W) === 3 * W)
  check('tapeX: piecewise linear — a long state takes one cell, so the arrow creeps slower across it', near(tapeX(5, B, W), W / 2) && near(tapeX(20, B, W), 1.5 * W))
  check('tapeX: the open last cell stops mid-cell, at its end boundary and beyond', near(tapeX(100, B, W), 3.5 * W) && near(tapeX(1e6, B, W), 3.5 * W) && near(tapeX(70, B, W), 3.25 * W))
  const L = rankTimerLayout(PAR, T, 'B')
  check('rank tape: S/A line on the first edge, C/D line on the fourth, the arrow stops mid-D', near(tapeX(T.S * PAR, L.tape, W), W) && near(tapeX(PAR, L.tape, W), 4 * W) && near(tapeX(10 * PAR, L.tape, W), 4.5 * W))
  check('rank tape: the gate mark is the B/C edge', near(tapeX(L.gateT, L.tape, W), 3 * W))
}

// ── 6. no digits on the surface; pure module ──────────────────────────────────────────────
{
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
  const hud = readFileSync(new URL('../src/run-hud.js', import.meta.url), 'utf8')   // QUAL-38 step 5: the driver moved out of main.js
  const start = hud.indexOf('function _rankTimerSource')
  const end = hud.length   // _updateRankTimer is the last function in run-hud.js
  check('the rank timer driver exists in run-hud.js', start > 0 && end > start)
  const block = hud.slice(start, end)
  // QUAL-36 (DEC-399 superseding DEC-178; DEC-181): demolition (targets) is hurried — never in the calm set.
  // FEAT-361 (DEC-626, DEC-628): haul and freight get the tip-only bar (no marks), whoever the giver. DEC-822: fragile (strapped, so it
  // carries a cargoKg) ranks on time and gets the courier's full bar.
  const imp = ['impatient']
  const bar = [['haul plain', { bundles: 8 }, 'tip'], ['haul impatient', { bundles: 8, traits: imp }, 'tip'],
    ['fragile plain', { fragile: {}, cargoKg: 40 }, 'full'], ['freight plain', { cargoKg: 400 }, 'tip'],
    ['fragile impatient', { fragile: {}, cargoKg: 40, traits: imp }, 'full'], ['freight impatient', { cargoKg: 400, traits: imp }, 'tip'],
    ['courier', {}, 'full'], ['courier impatient', { traits: imp }, 'full'], ['demolition', { targets: [1] }, 'full']]
  for (const [n, j, want] of bar) check(`rankBarMode: ${n} -> ${want}`, rankBarMode(j) === want, String(rankBarMode(j)))
  const poi = { fromPoi: true }
  check('DEC-822: the deed pips ride the bar where its letter earns the deed: courier, fragile, demolition, +1/2; not haul, freight, off the books, a requisition line, a test job',
    [poi, { ...poi, fragile: {}, cargoKg: 40 }, { ...poi, targets: [1] }, { ...poi, deeds: 'extraHalf' }].every(deedPips)
      && ![{ ...poi, bundles: 8 }, { ...poi, cargoKg: 400 }, { ...poi, deeds: 'none' }, { ...poi, line: 'fuel' }, {}].some(deedPips))
  {
    // every place the tape can stand (the arrow mid-window, x 0 to 4.5 cells), at run-hud.js's cell and window
    const W = 251, CELL = 79, full = { whole: 60, half: 74 }, bad = []; let both = 0, words = 0
    for (const cells of [{ whole: 3, half: 4 }, { whole: 4, half: 5 }, { whole: 0, half: 4 }, { whole: 0, half: 0 }]) for (let x = 0; x <= 4.5 * CELL; x += 0.5) {
      const at = pipLayout(cells, W / 2 - x, CELL, W), say = (m) => bad.push(`${cells.whole}/${cells.half} x ${x} ${m}`)
      for (const k in at) {
        const p = at[k], line = W / 2 - x + cells[k] * CELL, seen = line >= 13 && line <= W - 2
        if (!cells[k] ? p : seen !== !!p?.tick) say(`${k} drawn off its line`)
        if (p?.tick && (p.right !== line || p.right - (p.label ? full[k] : 13) < 0)) say(`${k} cut`)
        if (p && !p.tick) { words++; if (!p.text.startsWith(`${RANK_ORDER[cells[k] - 1]} or better: `) || line <= W - 2) say(`${k} words`) }
      }
      if (at.whole && at.half) { both++; if (at.half.right - full.half < at.whole.right || !at.whole.tick) say('overlap') }
    }
    check('the deed pips: each drawn only on its own line while that line is in view, never cut or overlapping, cared for and smashed too', bad.length === 0 && both > 0 && words > 0, bad.slice(0, 5).join('; '))
    const s = pipLayout({ whole: 3, half: 4 }, W / 2, CELL, W), c = pipLayout({ whole: 4, half: 5 }, W / 2 - 2.5 * CELL, CELL, W)
    check('FEAT-400: at the start of S the strip says "B or better: 1 deed" and no half; cared for, 1 deed ends the C cell and 1/2 the D cell',
      s.whole.text === 'B or better: 1 deed' && !s.half && c.whole.right === W / 2 + 1.5 * CELL && !c.half
        && pipLayout({ whole: 4, half: 5 }, W / 2 - 4 * CELL, CELL, W).half.right === W / 2 + CELL, JSON.stringify([s, c]))
  }
  {
    // DEC-848: the pips read the result card's own rule (economy.js deedsFor) at the load's condition now
    const lines = dockLines('fragile', 2), at = (h, ls = lines) => { const c = pipCells(l => deedsFor(l, h, ls)); return `${c.whole}/${c.half}` }
    check('DEC-848: a whole deed to the B line by the letter, to the C line cared for, none smashed; a half to the C line, in D too cared for, none destroyed',
      at(1, null) === '3/4' && at(1) === '4/5' && at((lines[0] + lines.at(-1)) / 2) === '3/4' && at(lines.at(-1) - 0.01) === '0/4' && at(0) === '0/0', [at(1), at(0.01), at(0)].join())
    check('DEC-848: the bar hands pipCells deedsFor, the job\'s dock lines and the live condition; a pip past its line is struck, one not on offer is off the bar',
      /missionDockLines\(src\.job\), health = lines \? _cargoHealth\(src\.job\)/.test(block) && /pipCells\(l => deedsFor\(l, health, lines\)\)/.test(block)
        && /_cargoHealth: \(j\) => _freight\?\.mission === j/.test(main) && /toggle\('none', !p\)/.test(block))
  }
  check('the driver takes its mode from rankBarMode; a tip-only bar carries no gate; demolition is hurried',
    /const mode = rankBarMode\(m\.mission\)/.test(block) && /gate: mode === 'tip' \? null/.test(block) && !/targets/.test(block))
  // FEAT-400: the clock is on the card from the start of EVERY job on a clock: papers by rank, haul and freight by the tip alone.
  const promise = hud.slice(hud.indexOf('function _promiseRows'), hud.indexOf('let _jpRoot'))
  check('the clock row covers papers, haul, freight and courier, and goes when the bar shows',
    /_clockRow\(p\.run, p\.run\.elapsed, 'rank'\)/.test(promise) && (promise.match(/_clockRow\(j, m\.rankElapsed\(\), 'pay'\)/g) ?? []).length === 2
    && /_clockRow\(j, m\.rankElapsed\(\), 'rank'\)/.test(promise) && /if \(_rtShown \|\| !_rtLayout/.test(promise))
  check('the driver never calls formatTime (no m:ss on the bar)', !/formatTime\s*\(/.test(block))
  check('the driver never renders seconds as text (no toFixed/Math.round/`remaining` into textContent/innerHTML)',
    !/(textContent|innerHTML)\s*=\s*[^\n]*(toFixed|Math\.round|Math\.floor|remaining|elapsed|\bpar\b)/.test(block))
  check('the driver is called from the frame loop', /_updateRankTimer\(\)\s*\n/.test(main))
  check('the driver gates the DOM on the module\'s `shown` (no second appear rule)', /f\.shown/.test(block) && !/appearS/.test(block.replace(/\/\/[^\n]*/g, '')))
  const mod = readFileSync(new URL('../src/rank-timer.js', import.meta.url), 'utf8')
  check('rank-timer.js imports nothing', !/^\s*import\s/m.test(mod))
  check('all three scrollers use tapeX', (hud.match(/tapeX\(/g) ?? []).length >= 3)
  // BUG-303: a rank missed (the letter under the arrow gets worse) plays the SYNTHESIZED glass break, not the FEAT-345 mug sample.
  check('rank missed calls the synth playGlassBreak on a letter change, never a sample',
    /f\.letter !== _rtLetter\) playGlassBreak\(\)/.test(block) && !/playSample|rank-missed/.test(hud))
  const glass = readFileSync(new URL('../src/glass-audio.js', import.meta.url), 'utf8')
  check('glass-audio.js exports playGlassBreak and holds the synth voices (thunk, pop, crumble, tinkle)',
    /export function playGlassBreak/.test(glass) && /createOscillator/.test(glass) && /GRAINS/.test(glass) && !/playSample/.test(glass))
}

// ── 7. the heartbeat (BUG-303, DEC-627): only in the last escalateS seconds before a line ─────────
{
  const L = rankTimerLayout(PAR, T, 'S')
  const lines = [T.S * PAR, T.A * PAR, T.B * PAR, T.C * PAR]
  const dt = 1 / 60
  let phase = 0, beats = []
  for (let e = dt; e < PAR + 20; e += dt) {
    const f = rankTimerFrame(L, e, e - dt)
    const h = heartbeatStep(phase, f.intensity, dt, f.heavy)
    phase = h.phase
    const ahead = lines.map(t => t - e).find(d => d > 0)   // seconds to the next line, undefined in D
    if (h.beat) beats.push({ e, ahead, level: h.level })
  }
  check('no beat further than escalateS from a line, none in D', beats.length > 0 && beats.every(b => b.ahead !== undefined && b.ahead <= P.escalateS))
  for (const t of lines) {
    const w = beats.filter(b => b.e > t - P.escalateS && b.e <= t)
    check(`heartbeat fires before the ${(t / PAR).toFixed(2)}×par line (${w.length} beats)`, w.length >= 3)
  }
  const before = beats.filter(b => b.e <= lines[0])
  check('level rises toward the line; a light line is half as loud as a heavy one',
    before.at(-1).level > before[0].level && heartbeatStep(0, 1, 0.01, false).level === 0.5 && heartbeatStep(0, 1, 0.01, true).level === 1)
  check('calm resets the phase and is silent', heartbeatStep(5, 0, dt, true).phase === 0 && !heartbeatStep(5, 0, dt, true).beat)
  const hud = readFileSync(new URL('../src/run-hud.js', import.meta.url), 'utf8')
  check('run-hud plays the heartbeat on a beat; no glow or tile returned',
    /if \(hb\.beat\) playHeartbeat\(hb\.level\)/.test(hud) && !/boxShadow|rt-shard|letterBox/.test(hud))
}

// ── 8. DEC-827: a demolition job's rank clock starts at the first target down ─────────────────
{
  // 3 km of flat straight road in four pieces, one driven against its own arc; targets 1200 m to 100 m before the end.
  const g = (s0, s1) => ({ s0, s1, gradeAt: () => 0, centerline: { length: 2000, curvatureAt: () => 0,
    tangentAt: () => ({ x: Math.sign(s1 - s0), z: 0 }), pointAt: s => ({ x: s, z: 0 }) } })
  const segments = [g(0, 1000), g(1000, 500), g(0, 500), g(0, 1000)]
  const targets = [{ u: 699, g: 'b' }, { u: 1200, g: 'a' }, { u: 701, g: 'b' }, { u: 100, g: 'c' }], par = computePar(segments).time, rankPar = sitePar({ segments, targets })
  // from rest to rest over each hop: 1200 -> 700 -> 100, the halt at the middle cluster priced as a paper stop is
  check('DEC-827: the rank par is the oracle over the first cluster to the last alone, a halt at each, never the drive in',
    near(rankPar, computePar([{ ...g(0, 500), stop: true }, g(500, 1100)]).time, 0.1) && rankPar > computePar([g(0, 1100)]).time + 5 && rankPar < par, `${rankPar} of ${par}`)
  const job = () => {
    const eco = new EconomySystem(); eco.start()
    const ms = new MissionSystem({ getRoad: () => null, getCar: () => ({ x: 0, z: 0, heading: 0, speed: 0 }), teleport () {}, setMapOpen () {}, onChange () {},
      onSettle: (r, m) => eco.settle(r, m) })
    ms.mission = { fromPoi: 'p', offerId: 'o', par, rankPar, terms: { payTier: 1, thresholds: { ...T } }, payMult: 1, targets, siteDown: 0, end: { x: 0, z: 0 } }
    ms.state = 'running'
    return ms
  }
  const resumed = (from) => { const ms = job(); ms.resume({ id: 'o' }, ms.mission, JSON.parse(JSON.stringify(from.snapshot()))); ms.mission.siteDown = from.mission.siteDown; return ms }
  const ms = job()
  ms.update(500)   // a drive in slower than the whole job's par
  const early = resumed(ms); early.update(5)
  check('DEC-827: the clock stands at 0 until the first target falls, a resume before it included',
    ms.rankElapsed() === 0 && ms.elapsed === 500 && early.rankElapsed() === 0 && early.elapsed === 505)
  ms.mission.siteDown = 1; ms.update(0); ms.update(10)
  const late = resumed(ms); late.update(0)
  check('DEC-827: from there it runs, and a resume keeps it', ms.rankElapsed() === 10 && late.rankElapsed() === 10)
  late.mission.cleared = true; late.update(0.7 * rankPar - 10)
  const r = late.result, want = splitPayout(par, 0.7, 1, 1, 1, T)
  check('DEC-827: the card grades on the bar\'s own two numbers; base and tip pool stay the whole route\'s',
    r.letter === 'A' && near(r.elapsed, 0.7 * rankPar, 1e-6) && r.par === rankPar && r.base === want.base && r.tip === want.tip, JSON.stringify(r))
  const slow = job(); slow.mission.siteDown = 1; slow.update(0); slow.mission.cleared = true; slow.update(3 * rankPar)
  check('DEC-572: a finished D keeps its 25 % tip however slow the site', slow.result.letter === 'D' && near(slow.result.tip, splitPayout(par, 1.1, 1, 1, 1, T).tip) && slow.result.tip > 0, JSON.stringify(slow.result))
}

{ // PERF-61: the bar's parts come into view mid-drive, and the first blur or gradient on a round shape costs a GPU program compile right there
  const css = readFileSync(new URL('../index.html', import.meta.url), 'utf8').split('\n').filter(l => /^\s*#rank-timer .*(\.rt-gate|\.rt-pip|#rt-)[^{]*\{/.test(l))
  const bad = css.filter(l => /gradient\(|filter:|(box|text)-shadow:/.test(l))
  check('the gate mark and the deed pips are flat fills (no shadow, no gradient, no filter)', css.length >= 5 && !bad.length, bad.join(' | ') || `only ${css.length} rules found`)
}
console.log(fails === 0 ? '\nrank-timer gate: ALL OK' : `\nrank-timer gate: ${fails} FAILURE(S)`)
process.exit(fails === 0 ? 0 : 1)