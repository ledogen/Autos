// FEAT-410 / BUG-334: the System feedback lines (DEC-765, DEC-767) — numbers in, exact words out.
import { check, done } from './lib/check.mjs'
import { damageLine, knockLine, rankGapLine, rankAxisLine, careLine, deedMoveLine, ITEM_LOST, towLine, morningLine, skipLine, rotLines, clockText, closedRoadLine } from '../src/feedback-lines.js'
import { readFileSync } from 'node:fs'
import { EconomySystem } from '../src/economy.js'
import { gradeRun } from '../src/par.js'
import { bearingWord } from '../src/units.js'

check('DEC-823: the damage line reads "−20 % damage · −$2.48", and there is none without a dock', damageLine(20, 2.48).join(' · ') === '−20 % damage · −$2.48' && damageLine(0, 0) === null)
{ const k = { from: 0.945, to: 0.495, mps: 26.8, landing: false }, l = [knockLine("grandma's vase", k), knockLine('a crate of eggs', { ...k, landing: true, mps: 0 }), knockLine('a framed painting, crated', { ...k, to: 0 }), damageLine(30, 2.5, k)[0]].join('|')
  check('FEAT-400: a hard knock names the load, the speed and the loss, on the toast and on the result card',
    l === "Grandma's vase took a hard knock at 60 mph: 94% → 49%.|The crate of eggs took a hard landing: 94% → 49%.|The framed painting took a hard knock at 60 mph and broke.|−30 % damage (worst knock: 94% → 49% at 60 mph)", l) }
{
  check('FEAT-400: a letter earned by weight or count says so when the clock says another; silent when they agree or the job ranks on time',
    rankAxisLine('freight', 'B', 'C') === 'B for the weight, C on time' && rankAxisLine('haul', 'A', 'B') === 'A for the bundles delivered, B on time'
    && rankAxisLine('freight', 'B', 'B') === null && rankAxisLine(null, 'B', 'C') === null)
  const T = { S: 0.6, A: 0.7, B: 0.8, C: 1 }, gaps = [95.5, 81, 65, 60, 260].map(e => rankGapLine(gradeRun(e, 100, T).next)).join('|')
  check('FEAT-400: the gap to the next better rank, off the thresholds that lettered it; none at S',
    gaps === '16 s off a B|1 s off a B|5 s off an S||2 min 40 s off a C', gaps)
  check('FEAT-400: a fragile load says so at 100 % only, never on another job',
    careLine(1).join() === 'Delivered without a scratch,' && careLine(0.999) === null && careLine(undefined) === null)
  check('care bonus: one line, the praise and the money at 100 %, "Handled with care" under it, none when docked',
    careLine(1, 0.86).join(' · ') === 'Delivered without a scratch · +$0.86' && careLine(0.99, 0.86).join(' · ') === 'Handled with care · +$0.86' && careLine(0.8, 0) === null)
  check('DEC-848: the deed row says why the condition moved it, and nothing when it did not',
    [deedMoveLine('C', 1, 1), deedMoveLine('D', 0.93, 1), deedMoveLine('A', 0.4, -1), deedMoveLine('B', 1)].join('|') === 'C, and not a scratch on it|D, and handled with care|the load arrived badly knocked about|')
  const src = (f) => readFileSync(new URL(`../src/${f}.js`, import.meta.url), 'utf8'), main = src('main'), hud = src('run-hud')
  check('FEAT-400: both result cards print the gap, a haul or freight card does not',
    main.includes("_missionKind(m.mission) ? '' : _rankGap(r.next)") && main.split('_rankGap(r.next)').length === 3 && main.includes('care: careLine(r.health, r.care)')
    && main.includes('deedWhy: deedMoveLine(r.letter, r.health, r.deedMove)') && src('mission').includes('this.result.deedMove = s.deedMove'))
  { const fn = (parked) => Function('vehicleState', 'keycap', `return ${main.match(/const _brakeFirst = (.*)/)[1]}`)({ parked }, () => '[Space]')
    check('FEAT-400: at a place, parked with its card shut: the keys to press, never "release the handbrake, then park"',
      fn(true)('boss<br>park [Space] for service') === 'boss<br>tap [Space] twice for service' && fn(false)('park [Space] for service') === 'park [Space] for service'
      && fn(true)('no work here right now') === 'no work here right now' && !main.includes('release the handbrake, then') && /if \(!vehicleState\.parked\) _prevParkedForPoi = false/.test(main)) }
  check('FEAT-400: one wording for a lost item, on the bar and on the card',
    ITEM_LOST === 'Optional item lost' && hud.includes('f.lost ? ITEM_LOST') && main.includes('data-miss>${ITEM_LOST}') && !hud.includes('Bonus lost'))
}
{
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), main = read('src/main.js'), hud = read('src/run-hud.js'), css = read('index.html')
  check('FEAT-400: the rank clock says it is real time (Due in, above it, is game time)', hud.includes("padStart(2, '0')} real time` }]")
    && hud.includes("earns === 'pay' && b.letter === 'S' ? 'top'") && !/ tip - |'full'/.test(hud)   // DEC-872: the range holds the tip, so no clock names one
    && (main.match(/_jobDueText && `\$\{_jobDueText\} game time`/g) ?? []).length === 2)
  check('one clock: the sleep card and mom\'s alarm read as the HUD does, a count stops at its goal, a price keeps its label',
    main.includes('wake ${clockText(wh)}`') && main.includes('_alarmText = () => clockText(') && main.includes('formatDeeds(Math.min(half, 2 * ECONOMY_PARAMS.campDeeds))')
    && main.split('_RC_PRICE(o)}`').length === 5 && !/· \$\{format[^`]*— \$/.test(main.slice(main.indexOf('const _RC_LABEL'), main.indexOf('let _rcAsk'))))
  check('the job in hand lists no yard stock', main.includes('/^(Available for|New stock in|Time limit|Stock)$/'))
  check('the offer flip is named only where there are two', main.includes("if (missionSystem.offers.length > 1) hintFire('offers')") && read('src/map2d.js').includes('this._hoverLocked() > 1 ?'))
  check('FEAT-400: the fragile line says what falls, not "dock"', main.includes("d.pct ? 'next cut' : 'pay drops'} below ") && !main.includes('next dock'))
  check('FEAT-400: a D has no "speed" tip', main.includes("row(letter === 'D' ? 'Tip' : 'Speed tip'") && main.includes('letter: r.letter, offBooks'))
  check('FEAT-400: one tree is not "1 trees"', main.includes("tree${st.site.trees === 1 ? '' : 's'}</span>"))
  check('FEAT-400: the smash / landing readout sits on a card', css.slice(css.indexOf('#throw-readout {')).split('}')[0].includes('background: var(--card-bg)'))
  check('FEAT-400: a place is told apart by its compass direction', bearingWord(0, -5) === 'north' && bearingWord(5, 5) === 'southeast' && bearingWord(-5, -5) === 'northwest')
  check('FEAT-400: main.js imports the compass word it fills {dir} with', /^import \{[^}]*\bbearingWord\b/m.test(main))
  // FEAT-437: the four goals and nothing after them; from the sixth deed the call heads the list's place, over what is left of the four
  const at = main.indexOf('const GOALS = '), run = (goals, offer, goal = 'GO', tut = false) => new Function('runEconomy', '_tutDrive', 'goal', 'offer',
    main.slice(at, main.indexOf('let _campWas')) + '; return _goalsHtml(goal, offer)')({ goals }, () => tut, goal, offer).replace(/(<[^>]+>)+/g, '|')
  const four = { eat: true, camp: true, tires: true, truck: true }
  check('FEAT-437: all four done: four ticked rows, no fifth', run(four, 'deeds') === '|✓ buy something to eat|✓ get better camping gear|✓ get better tires|✓ upgrade the truck|', run(four, 'deeds'))
  check('FEAT-437: six deeds, all done: the call alone (crew visited or not)', run(four, 'offer') === '|GO|' && run({ ...four, crew: true }, 'offer') === '|GO|')
  check('FEAT-437: six deeds, one left: the call, then that row', run({ ...four, camp: false }, 'offer') === '|GO|· get better camping gear|')
  check('FEAT-437: the run taken: the goal alone', run({}, 'taken') === '|GO|')
  // …said once as the sixth deed lands, and never because another run was left at 'deeds': the reset at a run's exit and entry forgets it
  const poll = main.match(/^  if \(_campWas === 'deeds'.*\n.*/m)[0], reset = main.match(/^function _resetRunLocals \(\) \{[\s\S]*?^\}/m)[0].match(/_campWas = null/)?.[0] ?? ''
  const said = (...offers) => new Function('offers', 'ECONOMY_PARAMS', 'goal', `let _campWas = null, n = 0; const _say = () => { n++ }\nfor (const offer of offers) { if (offer === 'LEFT') { ${reset}; continue }\n${poll} }\nreturn n`)(offers, { campDeeds: 6 }, 'GO')
  check('FEAT-437: the sixth deed is said once', said('deeds', 'offer', 'offer') === 1)
  check('FEAT-437: a run left at fewer deeds, then one continued past six: nothing said', said('deeds', 'LEFT', 'offer') === 0)
  check('FEAT-437: nothing in the tutorial, nor once the party is reached', run({}, 'deeds', 'GO', true) === '' && run({}, 'done', null) === '')
}
check('FEAT-400: a closed road says so in the camp\'s words, and the boss road\'s row says who opens it',
  [closedRoadLine(false, false, 6), closedRoadLine(true, false, 6), closedRoadLine(true, true, 6)].join('|') === "Road closed. The way out is with the expedition: 6 good deeds and you're in."
    + "|Road closed. The expedition opens it for their driver: 6 good deeds and you're in.|Road closed. The expedition opens it when you take their run.")
check('FEAT-400: once a run each, off the seen set the save carries', /!dialogueSystem\.has\(said\)\) \{\n\s+dialogueSystem\.restoreSeen\(\[said\]\)\n\s+_say\(closedRoadLine\(row\.boss/.test(readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')))
check('tow bill', towLine(1.9312, 13.2, 2 / 3) === 'Towed 1.2 mi · $13.20 · 40 min', towLine(1.9312, 13.2, 2 / 3))
check('free tow', towLine(1.9312, 0, 3).includes('free'))
check('clock text', clockText(6.5) === '6:30 am' && clockText(24 + 12.08) === '12:05 pm' && clockText(-0.5) === '11:30 pm')
check('morning', morningLine(8, 30.5, 'rested') === 'Slept 8h 00m · woke 6:30 am · rested', morningLine(8, 30.5, 'rested'))
check('skip: afternoon', skipLine(12, 279 / 60) === 'You spent the afternoon · 4h 39m passed', skipLine(12, 279 / 60))
check('skip: short is silent', skipLine(12, 0.5) === null)
{
  const w = new Set(), row = (id, h) => ({ id, name: id, spoilH: h })
  check('rot: warns once on crossing', rotLines([row('peanuts', 1.5), row('milk', 30)], w).join() === 'peanuts spoils in 1h 30m' && rotLines([row('peanuts', 1.4)], w).length === 0)
  check('rot: safe again re-arms', rotLines([row('peanuts', 9)], w).length === 0 && rotLines([row('peanuts', 1)], w).length === 1)
}
{
  const eco = new EconomySystem({ getDay: () => 1 }); eco.start()
  const t = eco.terms(), r = { par: 180, ratio: 0.95, letter: 'C' }
  const m = { terms: t, fragile: { tier: 'sturdy' }, distance: 0 }
  const whole = eco.settle({ ...r, health: 1 }, m), hurt = eco.settle({ ...r, health: 0.5 }, m)
  check('BUG-334 / DEC-823: undamaged docks nothing; under every line docks 40 % of base + tip', whole.dock === 0 && hurt.dockPct === 40 && Math.abs(hurt.dock - 0.4 * (whole.base + whole.tip)) < 0.006, `${whole.payout} ${hurt.dock}`)
}
{
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
  const say = main.match(/function _say \([^)]*\) \{[^\n]*/)?.[0] ?? ''
  check('transient: the lines ride #say-toast (_flash), never the critical alert strip', /say-toast/.test(say) && /_flash/.test(say) && !/_alerts/.test(say), say)
  check('transient: #say-toast is queued while a window is open', /\['spawn-toast', 'say-toast'/.test(main))
}
done()
